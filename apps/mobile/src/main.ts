import type { Bootstrap, Chat, CreateChat, Message } from '@krafto/contracts';
import { api } from './api';
import { icon, type Glyph } from './icons';
import { vscodeBridge } from './vscode';
import './style.css';
import './workspace.css';
import './vscode.css';

const tabs = {
  chats: 'Чаты',
  agents: 'Агенты',
  connections: 'Подключения',
  files: 'Файлы'
} as const;
type View = keyof typeof tabs;
type Route = { view: View; chatId: string | null };
type ChatDialog = { kind: 'create' } | { kind: 'edit' | 'delete'; chatId: string };
type DialogState = ChatDialog | { kind: 'connection' };
type InstallPrompt = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const app = document.querySelector<HTMLDivElement>('#app')!;
const dialog = document.querySelector<HTMLDialogElement>('#app-dialog')!;
const embedding = new URLSearchParams(location.search).get('embedded');
const workspace = Boolean(vscodeBridge) || embedding === 'workspace';
if (vscodeBridge) document.documentElement.classList.add('code-oss-chat');
const embedded = embedding === '1' || workspace;
const workspaceDraftsKey = 'krafto.workspace.drafts';
const drafts = new Map<string, string>();
if (workspace) {
  try {
    const saved: unknown = vscodeBridge
      ? vscodeBridge.getState()?.drafts
      : JSON.parse(sessionStorage.getItem(workspaceDraftsKey) ?? '[]');
    if (Array.isArray(saved)) {
      for (const entry of saved) {
        if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
          drafts.set(entry[0], entry[1]);
        }
      }
    }
  } catch {
    // If browser storage is blocked, keep drafts in the current view.
  }
}
const messages = new Map<string, Message[]>();
const messageErrors = new Map<string, string>();
const outgoingErrors = new Map<string, string>();
const loadingMessages = new Set<string>();
const sending = new Set<string>();
const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
let route = readRoute();
let data: Bootstrap | undefined;
let loading = false;
let serviceError = '';
let activeDialog: DialogState | undefined;
let dialogBusy = false;
let installPrompt: InstallPrompt | undefined;
let signalledChatId: string | undefined;

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, char => entities[char]);
const failure = (cause: unknown) => cause instanceof Error ? cause.message : 'Произошла ошибка. Повторите попытку.';

function updateDraft(chatId: string, text = '') {
  if (text) drafts.set(chatId, text);
  else drafts.delete(chatId);
  if (vscodeBridge) saveWebviewState();
  else if (workspace) {
    try {
      sessionStorage.setItem(workspaceDraftsKey, JSON.stringify([...drafts]));
    } catch {
      // Draft entry still works without browser storage.
    }
  }
}

function saveWebviewState() {
  vscodeBridge?.setState({ route, drafts: [...drafts] });
}

function readRoute(): Route {
  const params = new URLSearchParams(location.search);
  const saved = vscodeBridge?.getState()?.route;
  const candidate = vscodeBridge ? saved?.view : params.get('view');
  const view = candidate && Object.hasOwn(tabs, candidate) ? candidate as View : 'chats';
  const chatId = vscodeBridge ? saved?.chatId ?? null : params.get('chat');
  return { view, chatId: view === 'chats' ? chatId : null };
}

function navigate(view: View, chatId: string | null = null, replace = false) {
  route = { view, chatId };
  if (vscodeBridge) saveWebviewState();
  else {
    const url = new URL(location.href);
    if (view === 'chats') url.searchParams.delete('view');
    else url.searchParams.set('view', view);
    if (chatId) url.searchParams.set('chat', chatId);
    else url.searchParams.delete('chat');
    if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null, '', url);
  }
  activateRoute(true);
}

function activateRoute(focus = false) {
  if (dialog.open && !dialogBusy) dialog.close();
  render({ focus });
  const chat = currentChat();
  if (chat && !messages.has(chat.id)) void loadMessages(chat.id);
}

function currentChat() {
  return route.chatId ? data?.chats.find(chat => chat.id === route.chatId) : undefined;
}

function labelFor(chat: Chat) {
  const agent = data?.agents.find(item => item.id === chat.agentId)?.name ?? 'Агент';
  const connection = data?.connections.find(item => item.id === chat.connectionId)?.name ?? 'Подключение';
  return `${agent} · ${connection}`;
}

function iconButton(action: string, label: string, glyph: Glyph, extra = '') {
  return `<button type="button" class="icon-button ${extra}" data-action="${action}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
}

function topbar(chat?: Chat) {
  if (chat) {
    return `<header class="topbar">
      ${iconButton('chat-back', 'К списку чатов', 'left', 'back-button')}
      <div class="topbar-heading"><h1 tabindex="-1">${escape(chat.title)}</h1><p>${escape(labelFor(chat))}</p></div>
      <div class="topbar-tools">${iconButton('edit-chat', 'Настроить чат', 'edit')}</div>
    </header>`;
  }
  if (embedded) return '';
  return `<header class="topbar">
    <div class="brand"><span class="brand-mark">${icon('logo')}</span><span>Krafto</span></div>
    <div class="topbar-tools">${installPrompt ? iconButton('install', 'Установить Krafto', 'install') : ''}</div>
  </header>`;
}

function viewTitle(title: string, action = '') {
  return `<div class="view-title"><h1 tabindex="-1">${title}</h1>${action}</div>`;
}

function notice(message: string, retry: string, label = 'Повторить') {
  return `<div class="notice error" role="alert"><p>${escape(message)}</p><button type="button" class="secondary-button" data-action="${retry}">${label}</button></div>`;
}

function emptyState(glyph: Glyph, title: string, description = '', action = '') {
  return `<div class="empty-state"><span class="empty-icon">${icon(glyph)}</span><h2>${title}</h2>${description ? `<p>${description}</p>` : ''}${action}</div>`;
}

function tabsMarkup() {
  return `<nav class="tabbar" aria-label="Разделы Krafto">${Object.entries(tabs).map(([key, label]) => `
    <button type="button" data-action="view:${key}" ${route.view === key ? 'aria-current="page"' : ''}>${icon(key as Glyph)}<span>${label}</span></button>
  `).join('')}</nav>`;
}

function chatList() {
  const newChat = `<button type="button" class="primary-button" data-action="new-chat" ${loading ? 'disabled' : ''}>${icon('plus')} Новый чат</button>`;
  const items = [...(data?.chats ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return `${viewTitle('Чаты', items.length ? newChat : '')}
    ${route.chatId ? '<p class="notice">Этот чат недоступен.</p>' : ''}
    ${items.length ? `<ul class="chat-list">${items.map(chat => `
      <li><button type="button" class="chat-row" data-action="chat:${escape(chat.id)}" aria-label="${escape(chat.title)}">
        <span class="row-icon">${icon('chats')}</span>
        <span class="row-content"><strong>${escape(chat.title)}</strong><small>${escape(labelFor(chat))}</small></span>
        ${icon('right')}
      </button></li>
    `).join('')}</ul>` : emptyState('chats', 'Чатов пока нет', workspace ? '' : 'Выберите агента и подключение, чтобы создать чат.', newChat)}`;
}

function agentsView() {
  const groups = data?.categories ?? [];
  const agents = data?.agents ?? [];
  return `${viewTitle('Агенты')}
    ${agents.length ? groups.map(category => {
      const items = agents.filter(agent => agent.categoryId === category.id);
      return items.length ? `<section class="record-group"><h2>${escape(category.name)}</h2>
        <div class="record-list">${items.map(agent => `<section class="record">
          <span class="row-icon">${icon('agents')}</span>
          <div class="row-content"><h3>${escape(agent.name)}</h3><p>Настройка требуется</p></div>
        </section>`).join('')}</div></section>` : '';
    }).join('') : emptyState('agents', 'Нет агентов')}`;
}

function connectionsView() {
  return `${viewTitle('Подключения', `<button type="button" class="secondary-button" data-action="new-connection" ${loading ? 'disabled' : ''}>${icon('plus')} SSH</button>`)}
    <div class="record-list">${(data?.connections ?? []).map(connection => `<section class="record">
      <span class="row-icon">${icon(connection.kind)}</span>
      <div class="row-content"><h3>${escape(connection.name)}</h3>
        <p>${connection.kind === 'local' ? 'Локальная среда' : `SSH${connection.host ? ` · ${escape(connection.host)}` : ''}`}</p>
      </div>
      <span class="badge ${connection.status === 'available' ? 'available' : ''}">${connection.status === 'available' ? 'Доступно' : 'Не настроено'}</span>
    </section>`).join('')}</div>`;
}

function ideLink() {
  const params = new URLSearchParams(location.search);
  const gateway = location.pathname.lastIndexOf('/krafto-gateway/');
  const local = /^localhost$|^127\.0\.0\.1$|^\[::1\]$/.test(location.hostname);
  const configured = params.get('ide') || import.meta.env.VITE_KRAFTO_IDE_URL
    || params.get('theia') || import.meta.env.VITE_KRAFTO_THEIA_URL
    || (gateway >= 0 ? location.pathname.slice(0, gateway + 1) : local ? `http://${location.hostname}:3001/` : '');
  if (!configured) return '';
  try {
    const url = new URL(configured, location.href);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function filesView() {
  const url = ideLink();
  return `${viewTitle('Файлы')}
    ${emptyState('files', 'Рабочая область Krafto', 'Файлы и редактор доступны в браузерной или настольной версии Krafto.',
      url ? `<a class="primary-button external-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${icon('external')} Открыть редактор</a>` : '')}`;
}

function messagesView(chat: Chat) {
  const loaded = messages.get(chat.id);
  const error = messageErrors.get(chat.id);
  const list = loaded?.length ? `<ol class="message-list">${loaded.map(message => {
    const timestamp = new Date(message.createdAt);
    const time = Number.isNaN(timestamp.getTime()) ? '' : timeFormat.format(timestamp);
    return `<li class="message"><p>${escape(message.content)}</p>${time ? `<time datetime="${escape(message.createdAt)}">${time}</time>` : ''}</li>`;
  }).join('')}</ol>` : !error && loaded ? emptyState('chats', 'Сообщений пока нет') : '';
  return `<div class="messages" aria-label="Сообщения чата" ${loadingMessages.has(chat.id) ? 'aria-busy="true"' : ''}>
    ${error ? notice(error, 'retry-messages') : ''}${list}
    ${!loaded && !error ? '<p class="quiet-note" role="status">Загружаем сообщения…</p>' : ''}
  </div>`;
}

function composer(chat: Chat) {
  const draft = drafts.get(chat.id) ?? '';
  const busy = sending.has(chat.id);
  const disabled = busy || loadingMessages.has(chat.id) || !messages.has(chat.id) || !draft.trim();
  const error = outgoingErrors.get(chat.id);
  return `<div class="compose">
    ${error ? `<p class="error-text" role="alert">${escape(error)}</p>` : ''}
    ${data?.capabilities.agentRuns === false ? '<p class="quiet-note">Ответы агента ещё не подключены</p>' : ''}
    <form class="composer" aria-label="Отправить сообщение"><label class="sr-only" for="draft">Сообщение</label>
      <textarea id="draft" name="content" rows="1" maxlength="100000" placeholder="Сообщение агенту…" required>${escape(draft)}</textarea>
      <button type="submit" class="send-button icon-button" title="Отправить" aria-label="Отправить" ${disabled ? 'disabled' : ''}>${icon('send')}</button>
    </form>
  </div>`;
}

function render({ focus = false, bottom = false } = {}) {
  const chat = currentChat();
  const scroll = app.querySelector<HTMLElement>('.messages')?.scrollTop ?? 0;
  const sameChat = chat && signalledChatId === chat.id;
  const fieldFocused = sameChat && document.activeElement?.id === 'draft';
  let content: string;
  if (!data) {
    content = viewTitle(tabs[route.view]) + (loading ? '<p class="notice" role="status">Подключаемся к Krafto…</p>' : notice(serviceError, 'retry'));
  } else if (chat) {
    content = messagesView(chat) + composer(chat);
  } else {
    content = { chats: chatList, agents: agentsView, connections: connectionsView, files: filesView }[route.view]();
  }
  app.innerHTML = `<div class="app-frame${embedded ? ' embedded' : ''}${workspace ? ' workspace-embedded' : ''}">${topbar(chat)}
    <main class="view${chat ? ' detail' : ''}" id="main">
      ${data && serviceError ? notice(serviceError, 'retry') : ''}
      ${content}
    </main>${chat || workspace ? '' : tabsMarkup()}
  </div>`;
  const feed = app.querySelector<HTMLElement>('.messages');
  if (feed) feed.scrollTop = bottom || !sameChat ? feed.scrollHeight : scroll;
  signalledChatId = chat?.id;
  if (focus) app.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  else if (fieldFocused) app.querySelector<HTMLTextAreaElement>('#draft')?.focus({ preventScroll: true });
}

async function loadBootstrap() {
  if (loading) return;
  loading = true;
  serviceError = '';
  render();
  try {
    data = await api.bootstrap();
  } catch (cause) {
    serviceError = failure(cause);
  } finally {
    loading = false;
    render();
    const chat = currentChat();
    if (chat && !messages.has(chat.id)) void loadMessages(chat.id);
  }
}

async function loadMessages(id: string) {
  if (loadingMessages.has(id)) return;
  loadingMessages.add(id);
  messageErrors.delete(id);
  if (route.chatId === id) render();
  const first = !messages.has(id);
  try {
    const list = await api.messages(id);
    if (data?.chats.some(chat => chat.id === id)) messages.set(id, list);
  } catch (cause) {
    messageErrors.set(id, failure(cause));
  } finally {
    loadingMessages.delete(id);
    if (route.chatId === id) render({ bottom: first });
  }
}

function addChat(chat: Chat) {
  if (data) data.chats = [...data.chats.filter(item => item.id !== chat.id), chat];
}

async function sendMessage(chat: Chat) {
  const raw = drafts.get(chat.id) ?? '';
  const content = raw.trim();
  if (!content || sending.has(chat.id) || loadingMessages.has(chat.id) || !messages.has(chat.id)) return;
  sending.add(chat.id);
  outgoingErrors.delete(chat.id);
  render();
  try {
    const message = await api.sendMessage(chat.id, content);
    const current = data?.chats.find(item => item.id === chat.id);
    if (current) {
      messages.set(chat.id, [...(messages.get(chat.id) ?? []), message]);
      addChat({ ...current, updatedAt: current.updatedAt > message.createdAt ? current.updatedAt : message.createdAt });
      if (drafts.get(chat.id) === raw) updateDraft(chat.id);
    }
  } catch (cause) {
    outgoingErrors.set(chat.id, failure(cause));
  } finally {
    sending.delete(chat.id);
    if (route.chatId === chat.id) render({ bottom: !outgoingErrors.has(chat.id) });
  }
}

function formFields(chat?: Chat) {
  const choices = (items: { id: string; name: string }[], selected?: string) => items.map(item =>
    `<option value="${escape(item.id)}" ${item.id === selected ? 'selected' : ''}>${escape(item.name)}</option>`
  ).join('');
  return `<label>Название<input name="title" maxlength="160" value="${escape(chat?.title ?? '')}" placeholder="Новый чат" required autofocus></label>
    <label><span id="chat-agent-label">Агент</span><select name="agentId" aria-labelledby="chat-agent-label" required>${choices(data?.agents ?? [], chat?.agentId)}</select></label>
    <label><span id="chat-connection-label">Подключение</span><select name="connectionId" aria-labelledby="chat-connection-label" required>${choices(data?.connections ?? [], chat?.connectionId)}</select></label>`;
}

function openDialog(state: DialogState) {
  if (!data || loading || dialogBusy) return;
  const chat = 'chatId' in state ? data.chats.find(item => item.id === state.chatId) : undefined;
  const title = { create: 'Новый чат', edit: 'Настроить чат', delete: 'Удалить чат', connection: 'Подключение SSH' }[state.kind];
  let fields = '';
  if (state.kind === 'create' || state.kind === 'edit') fields = formFields(chat);
  else if (state.kind === 'delete') fields = `<p>Чат «${escape(chat?.title ?? '')}» и его сообщения будут удалены.</p>`;
  else fields = `<label>Название<input name="name" required maxlength="160" placeholder="Рабочий сервер" autofocus></label>
    <label>Хост<input name="host" required maxlength="253" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="server.example.com"></label>
    <p class="muted">Сохраняется адрес. Параметры SSH настраиваются отдельно.</p>`;
  const submit = { create: 'Создать чат', edit: 'Сохранить', delete: 'Удалить', connection: 'Добавить' }[state.kind];
  activeDialog = state;
  dialog.innerHTML = `<header class="dialog-header"><h2 id="dialog-title">${title}</h2>${iconButton('close-dialog', 'Закрыть', 'close')}</header>
    <form class="dialog-form">${fields}<p class="error-text" data-form-error role="alert" hidden></p>
      <div class="dialog-actions">
        ${state.kind === 'edit' ? '<button type="button" class="danger-button" data-action="delete-chat">Удалить чат</button>' : ''}
        <button type="button" class="secondary-button" data-action="close-dialog">Отмена</button>
        <button type="submit" class="${state.kind === 'delete' ? 'danger-button' : 'primary-button'}">${submit}</button>
      </div>
    </form>`;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector<HTMLElement>('input, button[type="submit"]')?.focus();
}

async function submitDialog(form: HTMLFormElement) {
  const state = activeDialog;
  if (!state || !data || dialogBusy) return;
  const fields = new FormData(form);
  const field = (name: string) => String(fields.get(name) ?? '').trim();
  const error = form.querySelector<HTMLElement>('[data-form-error]')!;
  error.hidden = true;
  dialogBusy = true;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  submit.disabled = true;
  try {
    if (state.kind === 'connection') {
      const connection = await api.createConnection({ name: field('name'), host: field('host') });
      data.connections.push(connection);
      dialog.close();
      render();
    } else if (state.kind === 'delete') {
      await api.deleteChat(state.chatId);
      data.chats = data.chats.filter(chat => chat.id !== state.chatId);
      messages.delete(state.chatId);
      messageErrors.delete(state.chatId);
      updateDraft(state.chatId);
      outgoingErrors.delete(state.chatId);
      dialog.close();
      navigate('chats', null, true);
    } else {
      const content: CreateChat = { title: field('title'), agentId: field('agentId'), connectionId: field('connectionId') };
      if (!content.title) throw new Error('Введите название чата.');
      const chat = state.kind === 'create' ? await api.createChat(content) : await api.updateChat(state.chatId, content);
      addChat(chat);
      dialog.close();
      if (state.kind === 'create') navigate('chats', chat.id);
      else render({ focus: true });
    }
  } catch (cause) {
    error.textContent = failure(cause);
    error.hidden = false;
  } finally {
    dialogBusy = false;
    submit.disabled = false;
  }
}

function updateSend(form: HTMLFormElement, chat: Chat) {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  button.disabled = sending.has(chat.id) || loadingMessages.has(chat.id) || !messages.has(chat.id) || !(drafts.get(chat.id) ?? '').trim();
}

async function install() {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = undefined;
  await prompt.prompt().catch(() => undefined);
  await prompt.userChoice.catch(() => undefined);
  render();
}

app.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-action]') : null;
  if (!button) return;
  const action = button.dataset.action ?? '';
  if (action.startsWith('view:')) navigate(action.slice(5) as View);
  else if (action.startsWith('chat:')) navigate('chats', action.slice(5));
  else if (action === 'chat-back') navigate('chats');
  else if (action === 'new-chat') openDialog({ kind: 'create' });
  else if (action === 'new-connection') openDialog({ kind: 'connection' });
  else if (action === 'retry') void loadBootstrap();
  else if (action === 'retry-messages' && route.chatId) void loadMessages(route.chatId);
  else if (action === 'edit-chat' && route.chatId) openDialog({ kind: 'edit', chatId: route.chatId });
  else if (action === 'install') void install();
});

app.addEventListener('input', event => {
  const field = event.target;
  const chat = currentChat();
  if (!(field instanceof HTMLTextAreaElement) || field.id !== 'draft' || !field.form || !chat) return;
  updateDraft(chat.id, field.value);
  updateSend(field.form, chat);
});

app.addEventListener('submit', event => {
  if (!(event.target instanceof HTMLFormElement) || !event.target.matches('.composer')) return;
  event.preventDefault();
  const chat = currentChat();
  if (chat) void sendMessage(chat);
});

dialog.addEventListener('click', event => {
  const control = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-action]') : null;
  if (dialogBusy || !control) return;
  if (control.dataset.action === 'close-dialog') dialog.close();
  else if (control.dataset.action === 'delete-chat' && activeDialog?.kind === 'edit') {
    openDialog({ kind: 'delete', chatId: activeDialog.chatId });
  }
});
dialog.addEventListener('cancel', event => { if (dialogBusy) event.preventDefault(); });
dialog.addEventListener('close', () => { activeDialog = undefined; });
dialog.addEventListener('submit', event => {
  if (!(event.target instanceof HTMLFormElement)) return;
  event.preventDefault();
  void submitDialog(event.target);
});

window.addEventListener('popstate', () => {
  route = readRoute();
  activateRoute(true);
});

if (!embedded) window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event as InstallPrompt;
  if (!route.chatId) render();
});

if (!vscodeBridge && import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(error => {
    console.warn('Krafto PWA: не удалось зарегистрировать service worker.', error);
  });
}

void loadBootstrap();
