const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require(process.env.KRAFTO_PLAYWRIGHT_MODULE || 'playwright-core');

const url = new URL(process.env.KRAFTO_WEB_URL || 'http://127.0.0.1:18080/');
const username = process.env.KRAFTO_HTTP_USERNAME;
const password = process.env.KRAFTO_HTTP_PASSWORD;
const screenshots = process.env.KRAFTO_SCREENSHOT_DIR;
const workspace = process.env.KRAFTO_WORKSPACE_PATH || '/workspace';
const id = randomUUID().slice(0, 12);
const file = `krafto-smoke-${id}.md`;
const proof = `krafto-smoke-${id}.saved`;
const initialLine = `# Krafto smoke ${id}`;
const savedLine = `Saved by Code - OSS ${id}`;
const chatTitle = `Рабочая область Krafto · ${id.slice(0, 4)}`;
const chatMessage = 'Где в рабочей области открыть терминал?';
const shellQuote = value => "'" + value.replaceAll("'", "'\"'\"'") + "'";
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const chatFrameSelector = 'iframe.webview[src*="extensionId=krafto.krafto-chat"]:visible';

function chatFrame(page) {
  return page.frameLocator(chatFrameSelector).frameLocator('iframe#active-frame');
}

function terminalView(page) {
  return page.locator('#terminal .terminal-wrapper:visible').last();
}

async function openTerminal(page, fresh = false) {
  const terminal = terminalView(page);
  if (fresh || !await terminal.isVisible()) {
    if (fresh) {
      const palette = page.locator('.quick-input-widget:visible');
      await page.keyboard.press('F1');
      await palette.locator('.quick-input-box input').fill('>Terminal: Create New Terminal');
      await palette.locator('[data-quick-input-id="workbench.action.terminal.new"]').click();
    } else {
      await page.keyboard.press('Control+Backquote');
    }
    const trust = page.getByRole('button', { name: /Trust (Folder|Workspace).*Continue/ });
    try {
      await trust.waitFor({ timeout: 4000 });
      await trust.click();
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
  }
  await terminal.waitFor();
  return terminal;
}

async function typeInTerminal(page, command, fresh = false) {
  const terminal = await openTerminal(page, fresh);
  const handle = await terminal.elementHandle();
  try {
    await page.waitForFunction(element => {
      const buffer = element.xterm?.buffer.active;
      const line = buffer?.getLine(buffer.baseY + buffer.cursorY)?.translateToString(true);
      return /[$#%]\s*$/.test(line ?? '');
    }, handle, { timeout: 35_000 });
    // Code - OSS's own smoke driver submits input through the Xterm API.
    await handle.evaluate((element, input) => element.xterm.input(input + '\r'), command);
  } catch (error) {
    console.error('Terminal output:', await handle.evaluate(element => {
      const buffer = element.xterm?.buffer.active;
      return buffer && Array.from({ length: Math.min(buffer.length, 40) },
        (_, index) => buffer.getLine(buffer.length - Math.min(buffer.length, 40) + index)?.translateToString(true))
        .filter(Boolean);
    }).catch(() => undefined));
    console.error('Open dialogs:', await page.locator('.monaco-dialog-box:visible').allInnerTexts());
    throw error;
  } finally {
    await handle.dispose();
  }
}

async function openChat(page) {
  const frame = chatFrame(page);
  await page.locator('.monaco-workbench .command-center').waitFor({ timeout: 60_000 });
  await page.locator(chatFrameSelector).waitFor({ timeout: 5_000 }).catch(error => {
    if (error.name !== 'TimeoutError') throw error;
  });
  if (!await page.locator(chatFrameSelector).isVisible()) {
    const palette = page.locator('.quick-input-widget:visible');
    await page.keyboard.press('F1');
    await palette.locator('.quick-input-box input').fill('>Krafto: Открыть чат');
    await palette.locator('[data-quick-input-id="krafto.chat.open"]').click();
  }
  await button(frame, 'Новый чат').or(button(frame, 'Настроить чат')).waitFor({ timeout: 60_000 });
  return frame;
}

async function selectSavedChat(page) {
  const frame = await openChat(page);
  const heading = frame.getByRole('heading', { name: chatTitle, exact: true });
  if (!await heading.isVisible()) {
    await button(frame, chatTitle).click();
  }
  await heading.waitFor();
  return frame;
}

async function verifyLayout(page, editor, explorer, auxiliary) {
  await page.locator('.monaco-workbench.modern-ui.floating-panels').waitFor();
  await page.locator('.part.titlebar .command-center').waitFor();
  await editor.locator('.monaco-editor .minimap canvas:visible').first().waitFor();
  await chatFrame(page).locator('body[data-vscode-theme-name="Krafto Dark"]').waitFor();

  const parts = await Promise.all([explorer, editor, auxiliary].map(part => part.boundingBox()));
  assert.ok(parts.every(Boolean), 'Explorer, editor and chat must be visible together');
  const [left, center, right] = parts;
  assert.ok(left.x + left.width <= center.x + 2, 'Explorer should be left of the editor');
  assert.ok(center.x + center.width <= right.x + 2, 'Chat should be right of the editor');

  const radius = await auxiliary.evaluate(node => parseFloat(getComputedStyle(node).borderTopRightRadius));
  assert.ok(radius > 0, 'Modern UI should round the chat panel');
}

async function main() {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  assert.ok(url.protocol === 'https:' || (url.protocol === 'http:' && loopback),
    'KRAFTO_WEB_URL must use HTTPS or loopback HTTP');
  assert.equal(Boolean(username), Boolean(password), 'Provide both HTTP username and password or neither');

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || process.env.KRAFTO_CHROMIUM_PATH || undefined
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'en-US',
    ignoreHTTPSErrors: process.env.KRAFTO_TEST_INSECURE_TLS === '1',
    ...(username ? { httpCredentials: { username, password, origin: url.origin } } : {})
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  const errors = [];
  const cleanupErrors = [];
  page.on('pageerror', error => errors.push(error.message));
  let hasFile = false;
  let hasChat = false;

  try {
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    assert.equal(response?.status(), 200, 'The workbench must load through the preview gateway');
    const trust = page.getByRole('button', { name: /Yes, I trust the authors|Trust (Folder|Workspace).*Continue/ });
    const explorer = page.locator('[id="workbench.parts.sidebar"] .explorer-folders-view');
    const editor = page.locator('[id="workbench.parts.editor"]');
    const auxiliary = page.locator('[id="workbench.parts.auxiliarybar"]');
    const panel = page.locator('[id="workbench.parts.panel"]');
    await explorer.waitFor({ timeout: 60_000 });
    await trust.waitFor({ timeout: 3_000 }).catch(error => {
      if (error.name !== 'TimeoutError') throw error;
    });
    if (await trust.isVisible()) await trust.click();
    await page.addLocatorHandler(trust, button => button.click());
    await openChat(page);
    await explorer.getByText('README.md', { exact: true }).click();
    await page.removeLocatorHandler(trust);
    await editor.locator('.monaco-editor .view-line').first().waitFor();
    if (await terminalView(page).isVisible()) await page.keyboard.press('Control+Backquote');
    await terminalView(page).waitFor({ state: 'hidden' });

    const fixture = shellQuote(join(workspace, file));
    const proofFile = shellQuote(join(workspace, proof));
    const rows = [initialLine, '', '## Krafto', '', '- Explorer', '- Editor', '- Terminal', '- Chat'];
    await typeInTerminal(page, `printf '%s\\n' ${rows.map(shellQuote).join(' ')} > ${fixture}`, true);
    hasFile = true;
    const fileEntry = explorer.getByText(file, { exact: true });
    await fileEntry.click();
    const initial = editor.locator('.view-line').filter({ hasText: initialLine });
    await initial.waitFor();
    await verifyLayout(page, editor, explorer, auxiliary);
    const [editorBounds, panelBounds] = await Promise.all([editor.boundingBox(), panel.boundingBox()]);
    assert.ok(editorBounds && panelBounds && editorBounds.y + editorBounds.height <= panelBounds.y + 2,
      'The native terminal should open below the editor');

    await initial.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    const nativeEdit = editor.locator('.monaco-editor .native-edit-context:visible').first();
    if (await nativeEdit.isVisible()) {
      await nativeEdit.evaluate((element, value) => {
        const context = element.editContext;
        const start = context.selectionStart;
        context.dispatchEvent(new TextUpdateEvent('textupdate', {
          updateRangeStart: start,
          updateRangeEnd: context.selectionEnd,
          text: value,
          selectionStart: start + value.length,
          selectionEnd: start + value.length
        }));
      }, savedLine);
    } else {
      await page.keyboard.type(savedLine);
    }
    await editor.locator('.view-line').filter({ hasText: savedLine }).waitFor();
    await page.keyboard.press('Control+s');
    await typeInTerminal(page, `for attempt in 1 2 3 4 5; do grep -Fxq -- ${shellQuote(savedLine)} ${fixture} && { : > ${proofFile}; break; }; sleep 1; done`);
    await explorer.getByText(proof, { exact: true }).waitFor();

    const chat = chatFrame(page);
    const back = button(chat, 'К списку чатов');
    if (await back.isVisible()) await back.click();
    await button(chat, 'Новый чат').click();
    await chat.locator('input[name=title]').fill(chatTitle);
    await button(chat, 'Создать чат').click();
    hasChat = true;
    await chat.getByRole('heading', { name: chatTitle, exact: true }).waitFor();
    await chat.locator('textarea#draft').fill(chatMessage);
    await button(chat, 'Отправить').click();
    await chat.locator('.message-list').getByText(chatMessage, { exact: true }).waitFor();

    const api = new URL('/krafto-gateway/api/', url);
    const chatList = await context.request.get(new URL('chats', api).href);
    assert.equal(chatList.status(), 200, 'The PWA gateway should use the shared chat service');
    const savedChat = (await chatList.json()).find(entry => entry.title === chatTitle);
    assert.ok(savedChat, 'The chat created in Code - OSS must be visible through the PWA API');
    const messages = await context.request.get(new URL(`chats/${savedChat.id}/messages`, api).href);
    assert.equal(messages.status(), 200);
    assert.ok((await messages.json()).some(entry => entry.content === chatMessage),
      'The chat message must be stored by the shared service');

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    const previousChat = await selectSavedChat(page);
    await previousChat.locator('.message-list').getByText(chatMessage, { exact: true }).waitFor();
    await fileEntry.click();
    await editor.locator('.view-line').filter({ hasText: savedLine }).waitFor();
    await openTerminal(page);

    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await explorer.getByText('README.md', { exact: true }).click();
      const right = await auxiliary.boundingBox();
      const sash = await page.locator('.monaco-sash.vertical').evaluateAll((elements, x) => {
        const bounds = elements.map(element => element.getBoundingClientRect());
        const match = bounds.find(box => box.height > 100 && Math.abs(box.x + box.width / 2 - x) < 9);
        return match && { x: match.x + match.width / 2, y: match.y + match.height / 2 };
      }, right.x);
      if (sash) {
        await page.mouse.move(sash.x, sash.y);
        await page.mouse.down();
        await page.mouse.move(sash.x - 200, sash.y, { steps: 12 });
        await page.mouse.up();
      }
      await typeInTerminal(page, 'clear && pwd');
      const terminal = await openTerminal(page);
      await terminal.locator('.xterm').waitFor();
      await page.screenshot({ path: join(screenshots, 'Krafto-Code-OSS.png') });
    }

    assert.deepEqual(errors, [], 'Unexpected browser renderer errors');
  } finally {
    if (hasChat) {
      try {
        const chat = await selectSavedChat(page);
        await button(chat, 'Настроить чат').click();
        await button(chat, 'Удалить чат').click();
        await button(chat, 'Удалить').click();
        await chat.getByRole('heading', { name: chatTitle, exact: true }).waitFor({ state: 'hidden' });
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (hasFile) {
      try {
        await typeInTerminal(page, `rm -f -- ${shellQuote(join(workspace, file))} ${shellQuote(join(workspace, proof))}`);
        const explorer = page.locator('[id="workbench.parts.sidebar"] .explorer-folders-view');
        await explorer.getByText(file, { exact: true }).waitFor({ state: 'hidden' });
        await explorer.getByText(proof, { exact: true }).waitFor({ state: 'hidden' });
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    for (const error of cleanupErrors) console.error('Smoke test cleanup:', error);
    await browser.close();
  }

  assert.equal(cleanupErrors.length, 0, 'Smoke test cleanup must finish');
  console.log('Code - OSS smoke passed: Modern UI, Explorer, editor and minimap, terminal, and Krafto chat persistence.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
