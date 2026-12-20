const vscode = require('vscode');

const viewId = 'krafto.chat';
const chatOpenedKey = 'krafto.chat.opened';
const welcomeOpenedKey = 'krafto.welcome.opened';
const serviceUnavailable = 'Сервис Krafto недоступен. Проверьте подключение и повторите попытку.';
const chatPath = /^chats\/([^/]+)(\/messages)?$/;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const paths = new Map([
  ['bootstrap', ['GET']],
  ['chats', ['POST']],
  ['connections', ['POST']]
]);

function serviceOrigin() {
  const url = new URL(process.env.KRAFTO_SERVICE_URL || 'http://127.0.0.1:4317');
  if (!['http:', 'https:'].includes(url.protocol) || !loopbackHosts.has(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('KRAFTO_SERVICE_URL должен содержать локальный HTTP(S)-адрес сервиса Krafto.');
  }
  return url;
}

function allowedRequest(message) {
  if (typeof message.path !== 'string' || typeof message.method !== 'string') return false;

  const match = chatPath.exec(message.path);
  if (match) {
    try {
      const id = decodeURIComponent(match[1]);
      if (match[0] !== message.path || id.startsWith('.') || /[\/\\\x00-\x1f\x7f]/.test(id)
        || encodeURIComponent(id) !== match[1]) return false;
    } catch {
      return false;
    }
  }
  const methods = match ? (match[2] ? ['GET', 'POST'] : ['PATCH', 'DELETE']) : paths.get(message.path);
  if (!methods?.includes(message.method)) return false;

  if (message.method === 'GET' || message.method === 'DELETE') return message.body === undefined;
  return message.body !== null && typeof message.body === 'object' && !Array.isArray(message.body);
}

async function respond(webview, request) {
  if (request?.type !== 'krafto.api.request' || !Number.isSafeInteger(request.id)) return;

  const reply = result => webview.postMessage({ type: 'krafto.api.response', id: request.id, ...result });
  if (!allowedRequest(request)) {
    await reply({ ok: false, error: 'Этот запрос Krafto не поддерживается.' });
    return;
  }

  let result;
  try {
    const body = request.body === undefined ? undefined : JSON.stringify(request.body);
    const response = await fetch(new URL(`/api/${request.path}`, serviceOrigin()), {
      method: request.method,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body })
    });
    const data = response.status === 204 ? undefined : await response.json();
    result = response.ok
      ? { ok: true, data }
      : { ok: false, error: data?.error?.message || `Сервис Krafto вернул ошибку ${response.status}.` };
  } catch {
    result = { ok: false, error: serviceUnavailable };
  }
  await reply(result);
}

async function renderWebview(webview, media) {
  const index = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(media, 'index.html'))).toString('utf8');
  const module = index.match(/<script\b[^>]*\bsrc="\.\/(assets\/[\w.-]+\.js)"[^>]*>/)?.[1];
  const stylesheets = [...index.matchAll(/<link\b[^>]*\bhref="\.\/(assets\/[\w.-]+\.css)"[^>]*>/g)];
  if (!module || stylesheets.length === 0) throw new Error('Сборка интерфейса чатов неполна.');

  const asset = path => webview.asWebviewUri(vscode.Uri.joinPath(media, path)).toString();
  const csp = [
    "default-src 'none'",
    `script-src ${webview.cspSource}`,
    `style-src ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
    `img-src ${webview.cspSource} data:`,
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ');

  webview.html = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>Чат Krafto</title>
  ${stylesheets.map(([, path]) => `<link rel="stylesheet" href="${asset(path)}">`).join('\n  ')}
</head>
<body>
  <div id="app"></div>
  <dialog id="app-dialog" aria-labelledby="dialog-title"></dialog>
  <script type="module" src="${asset(module)}"></script>
</body>
</html>`;
}

async function openWelcome(context) {
  const file = process.env.KRAFTO_WELCOME_FILE;
  if (!file || context.workspaceState.get(welcomeOpenedKey)) return;

  const welcome = vscode.Uri.file(file);
  if (!vscode.workspace.getWorkspaceFolder(welcome)) return;

  if (!vscode.workspace.isTrusted) {
    const subscription = vscode.workspace.onDidGrantWorkspaceTrust(() => {
      subscription.dispose();
      void openWelcome(context).catch(console.error);
    });
    context.subscriptions.push(subscription);
    return;
  }

  if (!vscode.window.activeTextEditor) {
    try {
      const document = await vscode.workspace.openTextDocument(welcome);
      if (!vscode.window.activeTextEditor) {
        await vscode.window.showTextDocument(document, { preview: false });
      }
    } catch {
      // The managed workspace can be opened without its welcome file.
    }
  }
  await context.workspaceState.update(welcomeOpenedKey, true);
}

async function showInitialLayout(context, openChat) {
  const panelLayoutKey = 'krafto.panel.layoutInitialized';
  if (process.env.KRAFTO_WELCOME_FILE && !context.globalState.get(panelLayoutKey)) {
    await vscode.commands.executeCommand('workbench.action.alignPanelJustify');
    await context.globalState.update(panelLayoutKey, true);
  }
  await openWelcome(context);
  if (context.workspaceState.get(chatOpenedKey)) return;

  await openChat(true);
  await context.workspaceState.update(chatOpenedKey, true);
}

function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const open = (preserveFocus = false) => vscode.commands.executeCommand(`${viewId}.focus`, { preserveFocus });
  const provider = {
    async resolveWebviewView(view) {
      view.webview.options = { enableScripts: true, localResourceRoots: [media] };
      const listener = view.webview.onDidReceiveMessage(request => void respond(view.webview, request).catch(console.error));
      view.onDidDispose(() => listener.dispose());

      try {
        await renderWebview(view.webview, media);
      } catch (error) {
        console.error('Krafto Chat:', error);
        view.webview.html = '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Чат Krafto</title></head><body><p>Не удалось загрузить интерфейс чата Krafto.</p></body></html>';
      }
    }
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(viewId, provider),
    vscode.commands.registerCommand('krafto.chat.open', () => open())
  );

  void showInitialLayout(context, open).catch(console.error);
}

module.exports = { activate };
