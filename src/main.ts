import { icon, type Icon } from './icons';
import { renderDesign } from './design';
import { renderCatalog, modelOptions, attachmentOptions } from './catalog';
import { changedFile, projectFiles, proposedContent, renderProjectFiles, renderProjectReview } from './project-files';
import { renderMessage } from './message-content';
import { demoChats } from './demo-chats';
import './chat-interactions.css';

type View = 'design' | 'desktop' | 'mobile';
type Theme = 'system' | 'light' | 'dark';
type Voice = 'off' | 'listening' | 'speaking';
type Work = {
  id: string;
  kind: 'message' | 'change';
  status: 'running' | 'proposed' | 'accepted' | 'rejected' | 'complete';
  prompt: string;
  response: string;
  final: string;
  time: string;
  base: string;
  proposal: string;
  started: number;
  duration?: string;
  model: string;
  open: boolean;
  voice: boolean;
  deleted?: boolean;
  replaying?: boolean;
  summary?: string;
  steps?: string[];
  files?: string[];
  edited?: boolean;
  usage?: {input: number; output: number};
  project?: string;
};
type Chat = {
  id: string;
  title: string;
  folder: string;
  location: 'Облако' | 'Этот компьютер' | 'Удалённая машина';
  agent: string;
  model: string;
  environment: string;
  project: string;
  file: string;
  mode: 'file' | 'diff';
  draft: string;
  attachment?: {name: string; glyph: Icon};
  voice: Voice;
  dictating?: boolean;
  scroll: number;
  work?: Work;
  messages: Work[];
  reviewWorkId?: string;
  usage?: {input: number; output: number};
  usageModel?: string;
};

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `krafto-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function createChat(title: string, folder: string, location: Chat['location']): Chat {
  return {
    id: makeId(), title, folder, location, agent: 'Универсальный агент', model: 'GPT-5',
    environment: 'Веб-интерфейс', project: '', file: 'README.md', mode: 'file',
    draft: '', voice: 'off', scroll: 0, messages: []
  };
}

const chats: Chat[] = demoChats.map(demo => {
  const item = createChat(demo.title, demo.folder, demo.location);
  item.messages = demo.turns.map((turn, index) => ({
    id: makeId(), kind: 'message', status: 'complete', prompt: turn.prompt, response: turn.response,
    final: '', time: `12:${String(40 + index * 2).padStart(2, '0')}`, base: '', proposal: '', started: 0,
    duration: turn.duration, model: item.model, open: false, voice: false,
    summary: turn.summary, steps: turn.steps, files: turn.files,
    usage: {input: 180 + index * 42, output: 246 + index * 57}
  }));
  item.work = item.messages.at(-1);
  return item;
});
chats.push(createChat('Правка интерфейса', 'Krafto', 'Облако'));
const tabOptions: [View, Icon, string][] = [
  ['design', 'grid', 'Дизайн-система'], ['desktop', 'desktop', 'Desktop'], ['mobile', 'mobile', 'Mobile']
];
const drawers: [string, Icon, string][] = [
  ['Проекты', 'folder', 'projects'], ['Агенты', 'terminal', 'agents'], ['Модели', 'model', 'models'],
  ['Skills', 'toolbox', 'skills'], ['Инструменты и MCP', 'server', 'tools'], ['Подключения', 'plug', 'connections']
];
const profileItems: [string, Icon, string][] = [
  ['Профиль', 'user', 'profile'], ['Настройки', 'settings', 'settings']
];
const defaultPrompt = 'Добавь подтверждение сохранения перед отправкой изменений.';
const proposalText = 'Я прочитал src/app.ts. Добавлю параметр подтверждения и проверку перед сохранением. Посмотрите сравнение, прежде чем принять правку.';
const savedText = 'Сохранил правку в src/app.ts. Теперь для сохранения нужно подтверждение.';
const tokenUsage = {input: 128, output: 74};
const signature = projectFiles[changedFile].split('\n')[0];
const newSignature = proposedContent.slice(0, proposedContent.indexOf('  return text.trim();'));

const app = document.querySelector<HTMLDivElement>('#app')!;
const narrow = matchMedia('(max-width: 1000px)');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeKey = 'krafto.theme';
let theme = readTheme();
const mark = `<span class="mark" aria-hidden="true">${icon('infinity')}</span>`;
const entities: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'};
const escapeText = (value: string) => value.replace(/[&<>"]/g, char => entities[char]);
const projectEdits = new Map<string, Map<string, string>>();
const fileScroll = new Map<string, number>();
const closedDirectories = new Set<string>();
let view: View = 'desktop';
let chat = chats[0];
let renderedChat = chat;
let renderedFile = '';
let desktopSidebar = true;
let desktopEditor = false;
let mobilePanel: 'chat' | 'sidebar' | 'editor' = 'chat';
let grouping: 'folder' | 'location' = 'folder';
let catalog = '';
let catalogOpener = '';
let newChatCount = 0;
let menuChatId = '';
let menuWorkId = '';
let editingMessageId = '';
let messageEditDraft = '';
let toast = '';
let toastTimer = 0;
const stateKey = 'krafto.prototype.v3';

function workById(id = menuWorkId) {
  return chat.messages.find(item => item.id === id) ?? chat.work;
}

function projectWork(subject = chat) {
  const matches = (item: Work) => item.kind === 'change' && item.project === subject.project && !item.deleted;
  return subject.messages.find(item => item.id === subject.reviewWorkId && matches(item)) ?? [...subject.messages].reverse().find(matches);
}

function menuChat() {
  return chats.find(item => item.id === menuChatId) ?? chat;
}

function persistState() {
  try {
    localStorage.setItem(stateKey, JSON.stringify({chats, active: chat.id, edits: [...projectEdits].map(([key, files]) => [key, [...files]])}));
  } catch {
    // The standalone prototype also works when browser storage is unavailable.
  }
}

function restoreState() {
  try {
    const saved = JSON.parse(localStorage.getItem(stateKey) ?? 'null');
    if (!saved || !Array.isArray(saved.chats) || !saved.chats.length) return;
    const restored = saved.chats.filter((item: Chat) => item.id && typeof item.title === 'string' && Array.isArray(item.messages));
    if (!restored.length) return;
    for (const item of restored as Chat[]) {
      item.voice = 'off';
      item.dictating = false;
      for (const work of item.messages) {
        work.replaying = false;
        const example = demoChats.flatMap(demo => demo.turns).find(turn => turn.summary === work.summary);
        if (example && work.kind === 'message') work.steps = [...example.steps];
        if (work.status === 'running') {
          work.status = 'complete';
          work.summary = 'Демонстрация прервана при закрытии страницы';
          work.response ||= 'Отправьте сообщение ещё раз, чтобы продолжить демонстрацию.';
        }
      }
      item.work = item.messages.at(-1);
    }
    chats.splice(0, chats.length, ...restored);
    chat = chats.find(item => item.id === saved.active) ?? chats[0];
    renderedChat = chat;
    if (Array.isArray(saved.edits)) for (const [key, files] of saved.edits) projectEdits.set(key, new Map(files));
  } catch {
    // Invalid or unavailable local storage falls back to the demo conversations.
  }
}

function setToast(message: string) {
  toast = message;
  const status = app.querySelector<HTMLElement>('.app-toast');
  if (status) { status.textContent = message; status.hidden = !message; }
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast = '';
    const current = app.querySelector<HTMLElement>('.app-toast');
    if (current) current.hidden = true;
  }, 4500);
}

function readTheme(): Theme {
  try {
    const stored = localStorage.getItem(themeKey);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage can be disabled for standalone files.
  }
  return 'system';
}

function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
}

function setTheme(choice: Theme) {
  theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(themeKey);
    else localStorage.setItem(themeKey, choice);
  } catch {
    // The setting still applies to the open page.
  }
  applyTheme();
}

function iconButton(label: string, glyph: Icon, action: string, style = '', attributes = '') {
  return `<button type="button" class="icon-button ${style}" data-action="${action}" aria-label="${escapeText(label)}" title="${escapeText(label)}" ${attributes}>${icon(glyph)}</button>`;
}

function compact() {
  return view === 'mobile' || narrow.matches;
}

function projectKey(subject: Chat) {
  return subject.project || 'Krafto · Пример';
}

function contentOf(subject: Chat, file: string) {
  return projectEdits.get(projectKey(subject))?.get(file) ?? projectFiles[file] ?? '';
}

function saveContent(subject: Chat, file: string, content: string) {
  const key = projectKey(subject);
  const edits = projectEdits.get(key) ?? new Map<string, string>();
  edits.set(file, content);
  projectEdits.set(key, edits);
}

function captureScroll() {
  const feed = app.querySelector('.conversation');
  const field = app.querySelector('#file-draft');
  if (feed) renderedChat.scroll = feed.scrollTop;
  if (field && renderedFile) fileScroll.set(renderedFile, field.scrollTop);
}

function topbar() {
  return `<header class="topbar">
    <div class="identity">${mark}<strong>Krafto</strong></div>
    <nav class="segmented" aria-label="Варианты макета">${tabOptions.map(([id, glyph, name]) =>
      `<button data-action="${id}" aria-label="${name}" title="${name}" aria-current="${view === id ? 'page' : 'false'}">${icon(glyph)}<span>${name}</span></button>`
    ).join('')}</nav>
  </header>`;
}

function rail() {
  const label = desktopSidebar ? 'Свернуть список чатов' : 'Открыть список чатов';
  return `<nav class="workspace-rail" aria-label="Боковое меню">
    ${iconButton(label, 'rail', 'desktop-sidebar', 'rail-toggle', `aria-expanded="${desktopSidebar}" aria-controls="chat-sidebar"`)}
    <div class="rail-group">${drawers.map(args => iconButton(...args)).join('')}</div>
    <div class="rail-group rail-bottom">${profileItems.map(args => iconButton(...args)).join('')}</div>
  </nav>`;
}

function sidebar(isCompact: boolean) {
  const groups = new Map<string, {item: Chat; index: number}[]>();
  chats.forEach((item, index) => {
    const name = item[grouping];
    const entries = groups.get(name) ?? [];
    entries.push({item, index});
    groups.set(name, entries);
  });
  const visible = isCompact ? mobilePanel === 'sidebar' : desktopSidebar;
  return `<aside class="sidebar" id="chat-sidebar" aria-label="Список чатов" ${visible ? '' : 'hidden'}>
    <div class="workspace-brand">${icon('chat')}<strong>Чаты</strong><div class="sidebar-tools">
      ${iconButton('Новый чат', 'plus', 'new')}
      ${isCompact ? iconButton('Вернуться в чат', 'close', 'sidebar') : ''}
    </div></div>
    ${isCompact ? `<nav class="mobile-shortcuts" aria-label="Инструменты">${[...drawers, ...profileItems].map(args => iconButton(...args)).join('')}</nav>` : ''}
    <div class="group-bar segmented" role="group" aria-label="Группировка чатов">
      <button data-action="group-folder" aria-pressed="${grouping === 'folder'}">Папки</button>
      <button data-action="group-location" aria-pressed="${grouping === 'location'}">Среды работы</button>
    </div>
    <div class="chat-list">${Array.from(groups, ([name, entries]) => `<section class="chat-group">
      <h2>${icon(grouping === 'folder' ? 'folder' : 'cloud')}${escapeText(name)}</h2>
      ${entries.map(({item, index}) => `<div class="chat-list-row ${chat === item ? 'selected' : ''}"><button class="chat-link" data-action="chat:${index}" aria-label="${escapeText(item.title)}" aria-current="${chat === item}">${icon('chat')}<span><strong>${escapeText(item.title)}</strong><small>${escapeText(grouping === 'folder' ? item.location : item.folder)}</small></span></button>${iconButton(`Действия чата ${item.title}`, 'more', `chat-menu:${item.id}`, 'chat-row-menu', `aria-haspopup="dialog" aria-expanded="${catalog === 'chat-menu' && menuChatId === item.id}"`)}</div>`).join('')}
    </section>`).join('')}</div>
  </aside>`;
}

function voiceButton() {
  return chat.voice === 'off'
    ? iconButton('Начать голосовой разговор', 'mic', 'voice', 'voice-toggle')
    : iconButton('Завершить голосовой разговор', 'stop', 'voice', 'voice-toggle', 'aria-pressed="true"');
}

function dictationButton() {
  return iconButton(chat.dictating ? 'Остановить диктовку' : 'Диктофон', 'mic', 'dictation', 'voice-toggle', `aria-pressed="${Boolean(chat.dictating)}"`);
}

function dictationMarkup() {
  const heights = [3, 5, 4, 7, 3, 8, 4, 6, 3, 5, 9, 4];
  return `<div class="dictation-mode" aria-label="Демонстрация диктовки"><span class="dictation-caption" role="status">Я слушаю</span><div class="dictation-controls">
    ${iconButton('Отменить диктовку', 'close', 'cancel-dictation', 'dictation-cancel')}
    <div class="dictation-wave" aria-hidden="true">${Array.from({length: 64}, (_, index) => `<span style="--bar-height:${heights[index % heights.length]}px;--bar-delay:-${index * 53}ms"></span>`).join('')}</div>
    ${iconButton('Подтвердить диктовку', 'check', 'finish-dictation', 'send dictation-confirm')}
  </div></div>`;
}

function cancelDictation() {
  chat.dictating = false;
  render();
  focusAction('dictation');
}

function finishDictation(subject: Chat) {
  if (!chats.includes(subject) || !subject.dictating) return;
  subject.dictating = false;
  const text = subject.project ? defaultPrompt : 'Покажи пример HTML и CSS.';
  subject.draft += `${subject.draft && !/\s$/.test(subject.draft) ? ' ' : ''}${text}`;
  persistState();
  if (subject !== chat) return;
  render();
  const field = app.querySelector<HTMLTextAreaElement>('#message-draft');
  field?.focus({preventScroll: true});
  setToast('Текст демо-диктовки добавлен в сообщение');
}

function composerPrimary() {
  if (chat.draft.trim()) return iconButton('Отправить сообщение', 'arrowUp', 'send', 'send');
  return iconButton(chat.voice === 'off' ? 'Начать голосовой разговор' : 'Завершить голосовой разговор', 'audio', 'voice', 'send', `aria-pressed="${chat.voice !== 'off'}"`);
}

function updateComposerPrimary() {
  const button = app.querySelector('[data-composer-primary]');
  if (button) button.innerHTML = composerPrimary();
}

function voiceStrip() {
  if (chat.voice === 'off') return '';
  const speaking = chat.voice === 'speaking';
  const pending = projectWork()?.status === 'proposed';
  return `<div class="voice-strip" data-phase="${chat.voice}">
    <span class="voice-signal">${icon('wave')}</span>
    <div class="voice-caption"><strong role="status">${speaking ? 'Говорит' : 'Слушает'}</strong><small>Демонстрационный звонок</small></div>
    ${!speaking && !pending ? '<button class="voice-prompt" data-action="voice-request">Попросить изменить файл</button>' : ''}
  </div>`;
}

function editorVoice() {
  const strip = voiceStrip();
  return `<div class="voice-controls">${strip}${voiceButton()}</div>`;
}

function workSteps(work: Work) {
  if (work.kind !== 'change') return work.steps ?? [
    'Прочитал ваше сообщение и контекст переписки.',
    'Использовал локальные примеры Krafto и подготовил ответ в Markdown.',
    'Внешние источники не запрашивались. Файлы проекта не изменялись.'
  ];
  const steps = [`Прочитал ${changedFile} в проекте «${work.project ?? 'Krafto'}».`];
  if (work.proposal === work.base) return [...steps,
    'Исходная функция saveDraft из демонстрационного сценария не найдена.',
    'Файл оставлен без изменений.'
  ];
  steps.push('Нашёл функцию saveDraft и подготовил параметр confirmed с проверкой перед сохранением.');
  if (work.status === 'accepted') return [...steps,
    'Перед применением сравнил текущий файл с версией, для которой подготовлена правка.',
    `После вашего подтверждения записал изменения в ${changedFile}: без confirmed функция возвращает null.`
  ];
  if (work.status === 'rejected') return [...steps,
    'Предложение отменено. Подготовленная правка не записывалась в файл.'
  ];
  return [...steps,
    'Подготовил сравнение исходной и предложенной версий.',
    'Ожидаю вашего подтверждения. Файл пока не изменён.'
  ];
}

function workMarkup(work: Work) {
  const step = work.status;
  const status = work.summary ?? {running: 'Изучаю запрос и готовлю ответ', proposed: 'Прочитал файл и подготовил изменения', accepted: 'Проверил и сохранил изменения в файле', rejected: 'Предложенные изменения отменены', complete: 'Подготовил ответ на ваш запрос'}[step];
  const steps = workSteps(work);
  return `<details class="work-log" data-work-log="${work.id}" aria-label="Ход работы" ${work.open ? 'open' : ''}>
    <summary class="work-summary">
      <span class="work-summary-title"><span>${escapeText(status)}</span></span>
      <span class="work-summary-meta"><time data-work-elapsed>${work.duration ?? '0,0 с'}</time>${icon('right')}</span>
    </summary>
    <div class="work-body">
      <ol class="work-list">
        ${steps.map(text => `<li><span>${escapeText(text)}</span></li>`).join('')}
      </ol>
    </div>
    <div class="work-complete">${icon(step === 'running' ? 'wave' : 'check')}<span>${step === 'running' ? 'Выполняется' : step === 'proposed' ? 'Ожидает вашего решения' : step === 'rejected' ? 'Отменено' : 'Готово'}</span></div>
    <div class="work-actions">
      ${step === 'proposed' ? `<button class="primary-action" data-action="show-diff:${work.id}">${icon('panel')}Посмотреть изменения</button>` : ''}
      ${step === 'accepted' ? `<button class="secondary-action" data-action="file-open:${changedFile}">${icon('file')}Открыть сохранённый файл</button>` : ''}
    </div>
  </details>`;
}

function replyFiles(work: Work) {
  if (!work.files?.length) return '';
  return `<ul class="reply-files" aria-label="Файлы ответа">${work.files.map(file => `<li><button class="reply-file" data-action="file-open:${escapeText(file)}" aria-label="Открыть файл ${escapeText(file.split('/').pop()!)}" aria-current="${chat.file === file}">${icon('file')}<span>${escapeText(file)}</span></button></li>`).join('')}</ul>`;
}

function replyActions(work: Work) {
  return `<div class="reply-actions" role="group" aria-label="Действия с ответом">
    ${iconButton('Скопировать ответ', 'copy', `copy:${work.id}`)}
    ${iconButton('Поделиться ответом', 'share', `share-reply:${work.id}`)}
    ${iconButton('Повторить ответ', 'retry', `retry-reply:${work.id}`)}
    ${iconButton('Другие действия', 'more', `reply-menu:${work.id}`, '', `aria-haspopup="dialog" aria-expanded="${catalog === 'reply-menu' && menuWorkId === work.id}"`)}
  </div>`;
}

function userMessage(work: Work) {
  const editing = editingMessageId === work.id;
  return `<section class="user-message${editing ? ' is-editing' : ''}" data-user-message="${work.id}">
    ${editing ? `<form class="user-edit" data-edit-message="${work.id}"><textarea aria-label="Изменить сообщение" required>${escapeText(messageEditDraft)}</textarea><div class="user-edit-actions"><button type="button" class="secondary-action" data-action="cancel-message-edit">Отменить</button><button class="primary-action" type="submit">Отправить</button></div></form>` : `<div class="user-message-bubble">${escapeText(work.prompt)}</div>
    <div class="user-message-meta"><time>${work.time}</time>${work.voice ? '<span>Голосом</span>' : ''}${work.edited ? '<span>Изменено</span>' : ''}<div class="user-message-actions">${iconButton('Скопировать сообщение', 'copy', `user-copy:${work.id}`)}${iconButton('Изменить сообщение', 'edit', `user-edit:${work.id}`)}</div></div>`}
  </section>`;
}

function replyExtras(work: Work) {
  if (work.status === 'running') return '';
  const usage = work.usage;
  return replyFiles(work) + (usage ? `<div class="reply-tools">${iconButton('Расход токенов', 'tokens', `usage:${work.id}`)}<span>${usage.input} входных · ${usage.output} выходных токена</span></div>` : '') + replyActions(work);
}

function conversation() {
  return `<div class="conversation-wrap"><div class="conversation" aria-label="Переписка" tabindex="0">
    ${chat.messages.length ? `<div class="chat-feed">
      <div class="today"><span></span>Сегодня<span></span></div>${chat.messages.map(work => `
      ${userMessage(work)}
      ${work.deleted ? '<p class="reply-empty-state">Ответ удалён</p>' : `<article class="reply">
        ${workMarkup(work)}
        <div class="reply-text" data-stream="${work.id}">${renderMessage(work.response)}</div>
        ${work.final ? `<div class="reply-final" data-final="${work.id}">${renderMessage(work.final)}</div>` : ''}
        <div data-reply-extras="${work.id}">${replyExtras(work)}</div>
      </article>`}
      `).join('')}</div>` : '<p class="chat-empty">Что нужно сделать?</p>'}
  </div>${iconButton('К последнему сообщению', 'arrowDown', 'scroll-bottom', 'chat-scroll-bottom', 'hidden')}</div>`;
}

function chatPane(isCompact: boolean) {
  return `<section class="chat" ${isCompact && mobilePanel !== 'chat' ? 'inert' : ''}>
    <header class="chat-header">
      ${isCompact ? iconButton('Список чатов', 'menu', 'sidebar', 'sidebar-toggle') : ''}
      <div class="chat-title"><h1 title="${escapeText(chat.title)}">${escapeText(chat.title)}</h1></div>
      <div class="chat-tools">${iconButton('Действия текущего чата', 'more', 'current-chat-menu', '', 'aria-haspopup="dialog"')}<button type="button" class="icon-button chat-setup" data-action="chat-setup" aria-label="Настроить среду" title="Настроить среду" aria-haspopup="dialog" aria-expanded="${catalog === 'chat-setup'}">${icon('gear', 20)}</button></div>
    </header>
    ${conversation()}
    <div class="compose-area">
      <div class="composer">
        ${chat.dictating ? dictationMarkup() : `<div class="voice-controls" data-voice-chat>${voiceStrip()}</div>
        ${chat.attachment ? `<div class="draft-attachment">${icon(chat.attachment.glyph)}<span>${escapeText(chat.attachment.name)}</span>${iconButton('Убрать вложение', 'close', 'remove-attachment')}</div>` : ''}
        <textarea id="message-draft" aria-label="Сообщение" placeholder="Сообщение агенту…" rows="1">${escapeText(chat.draft)}</textarea>
        <div class="composer-tools">
          ${iconButton('Вложения и проект', 'plus', 'attachments', '', `aria-haspopup="dialog" aria-expanded="${catalog === 'attachments'}"`)}
          <button class="model" data-action="model-picker" aria-label="Выбрать модель" title="${escapeText(chat.model)}" aria-haspopup="dialog" aria-expanded="${catalog === 'model-picker'}">${icon('model')}<span>${escapeText(chat.model)}</span></button>
          <div class="composer-dictation" data-dictation-button>${dictationButton()}</div>
          <div class="composer-primary composer-voice-button" data-composer-primary>${composerPrimary()}</div>
        </div>`}
      </div>
    </div>
  </section>`;
}

function workspace() {
  const isCompact = compact();
  const editorVisible = isCompact ? mobilePanel === 'editor' : desktopEditor;
  const review = projectWork();
  return `<main class="stage"><div class="workspace ${view === 'mobile' ? 'mobile' : ''}">
    ${isCompact ? '' : rail()}${sidebar(isCompact)}
    ${chatPane(isCompact)}
    ${editorVisible ? renderProjectFiles({
      project: chat.project, file: chat.file, content: contentOf(chat, chat.file), mode: chat.mode,
      accepted: review?.status === 'accepted', voice: chat.voice, mobile: isCompact,
      before: review?.base, proposal: review?.status === 'proposed' ? review.proposal : undefined,
      collapsedDirectories: closedDirectories
    }, `<div data-voice-editor>${editorVoice()}</div>`) : ''}
  </div></main>`;
}

function chatCatalog() {
  const subject = menuChat();
  if (catalog === 'chat-menu') return {title: 'Действия чата', content: `<ul class="setup-list">
    ${([['copy', 'Скопировать переписку', 'copy-chat'], ['copy', 'Создать копию', 'duplicate-chat'], ['edit', 'Переименовать', 'rename-chat'], ['trash', 'Удалить чат', 'delete-chat']] as [Icon, string, string][]).map(([glyph, label, action]) => `<li><button class="setup-list-item ${action === 'delete-chat' ? 'reply-delete' : ''}" data-action="${action}">${icon(glyph)}<span><strong>${label}</strong></span></button></li>`).join('')}
  </ul>`};
  if (catalog === 'rename-chat') return {title: 'Переименовать чат', content: `<form class="chat-manage-form" data-rename-chat="${subject.id}"><label>Название чата<input name="title" aria-label="Название чата" value="${escapeText(subject.title)}" maxlength="90" required autofocus></label><div class="catalog-actions"><button class="catalog-button" type="button" data-action="dismiss">Отмена</button><button class="catalog-button catalog-primary" type="submit">Сохранить</button></div></form>`};
  return undefined;
}

function catalogMarkup() {
  const panel = chatCatalog() ?? renderCatalog(catalog, chat);
  if (!panel) return '';
  const setup = catalog === 'chat-setup' || catalog === 'reply-menu' || catalog === 'chat-menu';
  const composer = catalog === 'model-picker' || catalog === 'attachments';
  const variant = setup ? ` setup-menu${catalog === 'reply-menu' ? ' reply-menu' : catalog === 'chat-menu' ? ' chat-menu' : ''}` : composer ? ' composer-menu' : '';
  return `<dialog class="catalog-dialog${variant}" aria-labelledby="catalog-title" ${composer ? 'tabindex="-1" autofocus' : ''}>
    ${setup || composer ? `<h2 class="sr-only" id="catalog-title">${escapeText(panel.title)}</h2>` : `
      <header><div><h2 id="catalog-title">${escapeText(panel.title)}</h2></div>${iconButton('Закрыть меню', 'close', 'dismiss', '', catalog === 'rename-chat' ? '' : 'autofocus')}</header>
    `}
    <div class="catalog-body catalog-content">${panel.content}</div>
  </dialog>`;
}

function positionCatalogMenu() {
  const menu = app.querySelector<HTMLElement>('.setup-menu, .composer-menu');
  if (!menu) return;
  if (menu.matches('.composer-menu')) {
    const composer = app.querySelector('.composer');
    if (!composer) return;
    const anchor = composer.getBoundingClientRect();
    const viewportTop = window.visualViewport?.offsetTop ?? 0;
    const gap = 4;
    menu.style.width = `${anchor.width}px`;
    menu.style.maxHeight = `${Math.max(48, anchor.top - viewportTop - gap - 12)}px`;
    menu.style.left = `${anchor.left}px`;
    menu.style.top = `${Math.max(viewportTop + 12, anchor.top - menu.offsetHeight - gap)}px`;
    return;
  }

  const trigger = menu.matches('.reply-menu, .chat-menu') ? Array.from(app.querySelectorAll<HTMLElement>('[data-action]')).find(item => item.dataset.action === catalogOpener) : app.querySelector('.chat-setup');
  if (!trigger) return;
  const anchor = trigger.getBoundingClientRect();
  const below = anchor.bottom + 6;
  const top = menu.matches('.reply-menu, .chat-menu') && below + menu.offsetHeight > innerHeight - 12 ? Math.max(12, anchor.top - menu.offsetHeight - 6) : below;
  menu.style.maxHeight = `${Math.max(80, innerHeight - top - 12)}px`;
  const left = Math.max(12, Math.min(anchor.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 12));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function render({bottom = false} = {}) {
  captureScroll();
  app.innerHTML = topbar() + (view === 'design' ? renderDesign(theme) : workspace()) + catalogMarkup() + `<div class="app-toast" role="status" ${toast ? '' : 'hidden'}>${escapeText(toast)}</div>`;
  const feed = app.querySelector<HTMLElement>('.conversation');
  if (feed) feed.scrollTop = bottom ? feed.scrollHeight : chat.scroll;
  const editor = app.querySelector<HTMLTextAreaElement>('#file-draft');
  renderedFile = editor ? `${projectKey(chat)}:${chat.file}` : '';
  if (editor) editor.scrollTop = fileScroll.get(renderedFile) ?? 0;
  renderedChat = chat;
  app.querySelector<HTMLDialogElement>('.catalog-dialog')?.showModal();
  positionCatalogMenu();
  updateScrollButton();
  persistState();
}

function updateScrollButton() {
  const feed = app.querySelector('.conversation');
  const button = app.querySelector<HTMLButtonElement>('.chat-scroll-bottom');
  if (feed && button) button.hidden = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 64;
}

function updateVoice() {
  const chatStrip = app.querySelector('[data-voice-chat]');
  const editorStrip = app.querySelector('[data-voice-editor]');
  if (chatStrip) chatStrip.innerHTML = voiceStrip();
  updateComposerPrimary();
  const dictation = app.querySelector('[data-dictation-button]');
  if (dictation) dictation.innerHTML = dictationButton();
  if (editorStrip) editorStrip.innerHTML = editorVoice();
}

function focusAction(action: string, area: ParentNode = app) {
  const controls = Array.from(area.querySelectorAll<HTMLElement>('[data-action]'));
  controls.find(control => control.dataset.action === action && control.getClientRects().length && !control.closest('[inert]'))?.focus({preventScroll: true});
}

function setEditor(open: boolean) {
  if (compact()) mobilePanel = open ? 'editor' : 'chat';
  else desktopEditor = open;
}

function closeCatalog() {
  const previous = catalogOpener;
  catalog = '';
  catalogOpener = '';
  render();
  if (previous) focusAction(previous);
}

function timeLabel() {
  return new Intl.DateTimeFormat('ru', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow'}).format(new Date());
}

function speak(subject: Chat, work: Work, text: string, target: 'response' | 'final', complete: () => void) {
  const words = text.split(/(\s+)/);
  let index = 0;
  const timer = window.setInterval(() => {
    if (!chats.includes(subject) || !subject.messages.includes(work) || work.deleted) {
      window.clearInterval(timer);
      return;
    }

    index = Math.min(index + 4, words.length);
    work[target] = words.slice(0, index).join('');
    if (subject === chat) {
      const output = app.querySelector(`[data-${target === 'response' ? 'stream' : 'final'}="${work.id}"]`);
      if (output) output.innerHTML = renderMessage(work[target]);
      const elapsed = app.querySelector(`[data-work-log="${work.id}"] [data-work-elapsed]`);
      if (elapsed && work.status === 'running') elapsed.textContent = elapsedLabel(work);
      updateScrollButton();
    }
    if (index === words.length) {
      window.clearInterval(timer);
      complete();
    }
  }, 28);
}

function elapsedLabel(work: Work) {
  return `${((performance.now() - work.started) / 1000).toFixed(1).replace('.', ',')} с`;
}

function makeProposal(source: string) {
  const original = signature + '\n';
  return source.includes(original) ? source.replace(original, newSignature) : undefined;
}

function appendWork(subject: Chat, work: Work) {
  subject.messages.push(work);
  subject.work = work;
  subject.usage = undefined;
  subject.draft = '';
  subject.attachment = undefined;
  subject.dictating = false;
  if (/^Новый чат(?: \d+)?$/.test(subject.title)) subject.title = work.prompt.slice(0, 45);
  subject.voice = work.voice ? 'speaking' : 'off';
  render({bottom: true});
}

function finishWork(subject: Chat, work: Work) {
  if (subject.voice === 'speaking') subject.voice = 'listening';
  persistState();
  if (subject !== chat) return;
  updateVoice();
  const log = app.querySelector(`[data-work-log="${work.id}"]`);
  if (log) log.outerHTML = workMarkup(work);
  const extras = app.querySelector(`[data-reply-extras="${work.id}"]`);
  if (extras) extras.innerHTML = replyExtras(work);
  updateScrollButton();
}

function sendMessage(prompt: string, fromVoice: boolean) {
  if (chat.messages.some(work => work.status === 'running' && !work.deleted)) {
    setToast('Дождитесь окончания текущего ответа');
    return;
  }
  const changeRequest = /подтвержден|подтверждён|измени.*файл|изменить.*файл|правк.*файл|сохранени|src\/app\.ts/i.test(prompt);
  if (changeRequest && (chat.project || chat.title === 'Правка интерфейса')) {
    requestChange(prompt, fromVoice);
    return;
  }
  const example = /html|css|компонент|кнопк/i.test(prompt) ? demoChats.find(item => item.title === 'HTML и CSS')?.turns[0]
    : /схем|изображен|картин/i.test(prompt) ? demoChats.find(item => item.title === 'Картинки и схемы')?.turns[0] : undefined;
  const response = example?.response ?? `Принял задачу. В этом макете можно проверить, как выглядит продолжение разговора.\n\n### Что можно попробовать\n\n- **Уточнить запрос** следующим сообщением — предыдущие ответы останутся в переписке.\n- Отредактировать своё сообщение кнопкой с карандашом или скопировать его.\n- Открыть чаты **«HTML и CSS»** и **«Картинки и схемы»**, чтобы посмотреть разные форматы ответа.\n\n> Это демонстрационный ответ без обращения к API.`;
  const subject = chat;
  const work: Work = {
    id: makeId(), kind: 'message', status: 'running', prompt, response: '', final: '', time: timeLabel(),
    base: '', proposal: '', started: performance.now(), model: subject.model, open: true, voice: fromVoice,
    summary: 'Изучаю запрос и подбираю подходящий формат ответа',
    steps: example?.steps ?? [
      'Прочитал ваше сообщение и контекст переписки.',
      'Использовал локальные примеры Krafto и подготовил ответ в Markdown.',
      'Внешние источники не запрашивались. Файлы проекта не изменялись.'
    ], files: example?.files
  };
  appendWork(subject, work);
  speak(subject, work, response, 'response', () => {
    work.status = 'complete';
    work.summary = example?.summary ?? 'Изучил запрос и подготовил ответ с вариантами следующих действий';
    work.duration = elapsedLabel(work);
    work.open = false;
    work.usage = {input: Math.max(1, Math.ceil(prompt.length / 3)), output: Math.ceil(response.length / 3)};
    finishWork(subject, work);
  });
}

function requestChange(prompt: string, fromVoice: boolean) {
  if (!chat.project) {
    catalogOpener = fromVoice ? 'voice-request' : 'send';
    catalog = 'connect-project';
    render();
    return;
  }
  if (projectWork()?.status === 'proposed') {
    setToast('Сначала примите или отклоните предложенную правку');
    return;
  }

  const subject = chat;
  const base = contentOf(subject, changedFile);
  const proposal = makeProposal(base);
  const work: Work = {
    id: makeId(), kind: 'change', files: [changedFile], project: subject.project,
    status: 'running', prompt, response: '', final: '', time: timeLabel(), base,
    proposal: proposal ?? base, started: performance.now(), model: subject.model,
    open: true, voice: fromVoice
  };
  subject.file = changedFile;
  subject.reviewWorkId = work.id;
  appendWork(subject, work);

  const message = proposal ? proposalText : 'В src/app.ts нет исходной функции из сценария. Текущую версию файла оставил без изменений.';
  speak(subject, work, message, 'response', () => {
    work.status = proposal ? 'proposed' : 'rejected';
    work.duration = elapsedLabel(work);
    finishWork(subject, work);
    if (subject !== chat) return;
    const review = app.querySelector('[data-project-review]');
    if (review) review.innerHTML = renderProjectReview(Boolean(proposal));
  });
}

function chooseProject(project: string) {
  if (chat.project === project) return;
  chat.project = project;
  chat.reviewWorkId = undefined;
  chat.usage = undefined;
  chat.mode = 'file';
  chat.file = 'README.md';
  if (chat.voice === 'speaking') chat.voice = 'listening';
  if (!compact()) desktopEditor = true;
}

function applyDecision(accept: boolean) {
  const subject = chat;
  const work = projectWork(subject);
  if (!work || work.status !== 'proposed') return;
  if (accept && contentOf(subject, changedFile) !== work.base) {
    openDiff();
    render();
    return;
  }

  if (accept) {
    saveContent(subject, changedFile, work.proposal);
    subject.usage = tokenUsage;
    subject.usageModel = work.model;
    work.usage = tokenUsage;
  }
  work.status = accept ? 'accepted' : 'rejected';
  work.open = false;
  const final = accept ? savedText : 'Правка отклонена. Файл остался в текущей версии.';
  work.final = final;
  subject.mode = 'file';
  subject.file = changedFile;
  render({bottom: true});
}

function openDiff() {
  const work = projectWork();
  if (!work || work.status !== 'proposed') return;
  const base = contentOf(chat, changedFile);
  const proposal = makeProposal(base);
  if (!proposal) {
    work.status = 'rejected';
    work.final = 'Файл изменился. Предложение устарело и не было сохранено.';
    chat.mode = 'file';
    return;
  }
  work.base = base;
  work.proposal = proposal;
  chat.file = changedFile;
  chat.mode = 'diff';
  setEditor(true);
}

async function copyText(text: string, success = 'Скопировано') {
  if (!text) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.className = 'clipboard-buffer';
    document.body.append(field);
    field.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    field.remove();
  }
  setToast(copied ? success : 'Не удалось скопировать');
}

function copyReply(work = workById(), success = 'Ответ скопирован') {
  if (work) void copyText([work.response, work.final].filter(Boolean).join('\n\n'), success);
}

function replayReply(work: Work | undefined, readAloud = false) {
  const subject = chat;
  if (!work || work.deleted || work.replaying || work.status === 'running') return;
  const response = work.response;
  const previousVoice = subject.voice;
  work.replaying = true;
  work.response = '';
  if (readAloud) subject.voice = 'speaking';
  setToast(readAloud ? 'Демонстрация чтения вслух' : 'Повторяю ответ');
  catalog = '';
  render();
  speak(subject, work, response, 'response', () => {
    work.replaying = false;
    if (readAloud && subject.voice === 'speaking') subject.voice = previousVoice;
    if (subject !== chat) return;
    setToast(readAloud ? 'Демонстрация завершена' : 'Ответ повторён');
    updateVoice();
    persistState();
  });
}

function duplicateChat(subject: Chat, through?: Work) {
  const items = through ? subject.messages.slice(0, subject.messages.indexOf(through) + 1) : subject.messages;
  const messages = structuredClone(items).map(work => ({...work, id: makeId(), open: false, replaying: false, status: work.status === 'running' ? 'complete' as const : work.status}));
  chat = {...subject, id: makeId(), title: `${through ? 'Ветка' : 'Копия'} · ${subject.title}`, messages, work: messages.at(-1), reviewWorkId: undefined, draft: '', attachment: undefined, voice: 'off', dictating: false, scroll: 0};
  chats.push(chat);
  catalog = '';
  catalogOpener = '';
  mobilePanel = 'chat';
  render({bottom: true});
}

app.addEventListener('input', event => {
  const target = event.target;
  if (!(target instanceof HTMLTextAreaElement)) return;
  if (target.id === 'message-draft') {
    chat.draft = target.value;
    updateComposerPrimary();
  }
  if (target.closest('[data-edit-message]')) messageEditDraft = target.value;
  if (target.id === 'file-draft') {
    saveContent(chat, chat.file, target.value);
    const numbers = app.querySelector('.line-numbers');
    if (numbers) numbers.textContent = target.value.split('\n').map((_, index) => index + 1).join('\n');
  }
  persistState();
});

app.addEventListener('scroll', event => {
  const source = event.target;
  if (source instanceof HTMLElement && source.matches('.conversation')) {
    chat.scroll = source.scrollTop;
    updateScrollButton();
  }
  if (source instanceof HTMLTextAreaElement && source.id === 'file-draft') {
    const numbers = source.parentElement?.querySelector('.line-numbers');
    if (numbers) numbers.scrollTop = source.scrollTop;
  }
}, true);

app.addEventListener('toggle', event => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.isConnected) return;
  if (details.matches('[data-work-log]')) {
    const work = chat.messages.find(item => item.id === details.dataset.workLog);
    if (work) { work.open = details.open; persistState(); }
  }
  const directory = details.dataset.projectDirectory;
  if (directory === undefined) return;
  if (details.open) closedDirectories.delete(directory);
  else closedDirectories.add(directory);
}, true);

app.addEventListener('submit', event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.matches('[data-edit-message]')) {
    event.preventDefault();
    const work = chat.messages.find(item => item.id === form.dataset.editMessage);
    const prompt = form.querySelector('textarea')?.value.trim();
    if (!work || !prompt) return;
    work.prompt = prompt;
    work.edited = true;
    editingMessageId = '';
    render();
    focusAction(`user-edit:${work.id}`);
    setToast('Сообщение изменено');
    return;
  }
  if (form.matches('[data-rename-chat]')) {
    event.preventDefault();
    const subject = chats.find(item => item.id === form.dataset.renameChat);
    const title = form.querySelector<HTMLInputElement>('[name="title"]')?.value.trim();
    if (!subject || !title) return;
    subject.title = title;
    closeCatalog();
    setToast('Название чата изменено');
    return;
  }
  if (!form.matches('[data-demo-form]')) return;
  event.preventDefault();
  const status = form.querySelector('[data-form-status]');
  if (!status) return;
  const fallback = form.querySelector<HTMLElement>('[data-import-fallback]');
  if (fallback) {
    status.textContent = 'Демо-проверка: описание агента не найдено.';
    fallback.hidden = false;
  } else {
    const provider = form.querySelector<HTMLSelectElement>('select')?.value;
    status.textContent = `Тестовое подключение ${provider} проверено.`;
  }
});

app.addEventListener('cancel', event => {
  if (!(event.target instanceof HTMLDialogElement)) return;
  event.preventDefault();
  closeCatalog();
}, true);

app.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  if (event.target.matches('.catalog-dialog')) {
    if (event.target.matches('.composer-menu')) {
      const triggers = app.querySelectorAll<HTMLElement>('.composer-tools [data-action="attachments"], .composer-tools [data-action="model-picker"]');
      const trigger = Array.from(triggers).find(button => {
        const box = button.getBoundingClientRect();
        return event.clientX >= box.left && event.clientX <= box.right &&
          event.clientY >= box.top && event.clientY <= box.bottom;
      });
      const action = trigger?.dataset.action;
      if (action && action !== catalog) {
        catalog = action;
        catalogOpener = action;
        render();
        return;
      }
    }
    closeCatalog();
    return;
  }
  const control = event.target.closest<HTMLElement>('[data-action]');
  const action = control?.dataset.action;
  if (!action || !control) return;
  const opener = catalogOpener;
  const fromCatalog = Boolean(control.closest('.catalog-dialog'));
  const selectedModel = modelOptions.find(model => model.action === action);
  const selectedAttachment = attachmentOptions.find(item => item.action === action);
  let next = action;

  if (action === 'dismiss') {
    closeCatalog();
    return;
  }
  if (action.startsWith('user-copy:')) {
    const work = workById(action.slice('user-copy:'.length));
    if (work) void copyText(work.prompt, 'Сообщение скопировано');
    return;
  }
  if (action.startsWith('user-edit:')) {
    const work = workById(action.slice('user-edit:'.length));
    if (!work) return;
    editingMessageId = work.id;
    messageEditDraft = work.prompt;
    render();
    const field = app.querySelector<HTMLTextAreaElement>('.user-edit textarea');
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
    return;
  }
  if (action === 'cancel-message-edit') {
    const previous = editingMessageId;
    editingMessageId = '';
    render();
    focusAction(`user-edit:${previous}`);
    return;
  }
  if (action === 'copy-code') {
    try { void copyText(decodeURIComponent(control.dataset.code ?? ''), 'Код скопирован'); } catch { setToast('Не удалось скопировать код'); }
    return;
  }
  if (action.startsWith('copy:') || action.startsWith('share-reply:')) {
    copyReply(workById(action.slice(action.indexOf(':') + 1)), action.startsWith('share') ? 'Ответ скопирован для отправки' : 'Ответ скопирован');
    return;
  }
  if (action.startsWith('retry-reply:') || action === 'read-reply') {
    replayReply(workById(action === 'read-reply' ? menuWorkId : action.slice('retry-reply:'.length)), action === 'read-reply');
    return;
  }
  if (action.startsWith('reply-menu:')) {
    menuWorkId = action.slice('reply-menu:'.length);
    catalogOpener = action;
    catalog = 'reply-menu';
    render();
    return;
  }
  if (action === 'branch-reply') {
    const work = workById();
    if (work) duplicateChat(chat, work);
    return;
  }
  if (action === 'delete-reply') {
    const work = workById();
    if (work) {
      work.deleted = true;
      if (work.status === 'proposed') work.status = 'rejected';
    }
    chat.usage = undefined;
    if (chat.voice === 'speaking') chat.voice = 'listening';
    closeCatalog();
    return;
  }
  if (action.startsWith('chat-menu:') || action === 'current-chat-menu') {
    menuChatId = action === 'current-chat-menu' ? chat.id : action.slice('chat-menu:'.length);
    catalogOpener = action;
    catalog = 'chat-menu';
    render();
    return;
  }
  if (action === 'copy-chat') {
    const subject = menuChat();
    const text = [`# ${subject.title}`, ...subject.messages.flatMap(work => [`Вы: ${work.prompt}`, ...(!work.deleted ? [`Агент: ${work.response}${work.final ? '\n\n' + work.final : ''}`] : [])])].join('\n\n');
    closeCatalog();
    void copyText(text, 'Переписка скопирована');
    return;
  }
  if (action === 'duplicate-chat') {
    duplicateChat(menuChat());
    setToast('Создана копия чата');
    return;
  }
  if (action === 'rename-chat') {
    catalog = 'rename-chat';
    render();
    return;
  }
  if (action === 'delete-chat') {
    const subject = menuChat();
    const index = chats.indexOf(subject);
    if (index < 0) return;
    chats.splice(index, 1);
    if (!chats.length) chats.push(createChat('Новый чат', 'Krafto', 'Облако'));
    if (chat === subject) chat = chats[Math.min(index, chats.length - 1)];
    catalog = '';
    catalogOpener = '';
    editingMessageId = '';
    render();
    setToast('Чат удалён');
    return;
  }
  if (action === 'scroll-bottom') {
    const feed = app.querySelector('.conversation');
    feed?.scrollTo({top: feed.scrollHeight, behavior: 'smooth'});
    return;
  }
  if (action === 'dictation' || action === 'finish-dictation') {
    if (chat.dictating) finishDictation(chat);
    else {
      chat.dictating = true;
      render();
      focusAction('finish-dictation');
    }
    return;
  }
  if (action === 'cancel-dictation') {
    cancelDictation();
    return;
  }
  if (action === 'voice') {
    chat.voice = chat.voice === 'off' ? chat.messages.some(work => work.status === 'running') ? 'speaking' : 'listening' : 'off';
    updateVoice();
    focusAction('voice');
    return;
  }
  if (action === 'voice-request' || action === 'send') {
    const prompt = chat.draft.trim() || (action === 'voice-request' ? defaultPrompt : '');
    if (prompt) {
      if (action === 'voice-request') requestChange(prompt, true);
      else sendMessage(prompt, chat.voice !== 'off');
    }
    else app.querySelector<HTMLTextAreaElement>('#message-draft')?.focus();
    return;
  }
  if (action === 'accept-change' || action === 'reject-change') {
    applyDecision(action === 'accept-change');
    app.querySelector<HTMLTextAreaElement>('#file-draft')?.focus({preventScroll: true});
    return;
  }
  if (action === 'theme-system' || action === 'theme-light' || action === 'theme-dark') {
    setTheme(action === 'theme-system' ? 'system' : action === 'theme-light' ? 'light' : 'dark');
  } else if (action === 'design' || action === 'desktop' || action === 'mobile') {
    view = action;
    mobilePanel = 'chat';
    catalog = '';
  } else if (action === 'desktop-sidebar') {
    desktopSidebar = !desktopSidebar;
  } else if (action === 'sidebar') {
    mobilePanel = mobilePanel === 'sidebar' ? 'chat' : 'sidebar';
  } else if (action === 'group-folder' || action === 'group-location') {
    grouping = action === 'group-folder' ? 'folder' : 'location';
  } else if (action.startsWith('chat:')) {
    chat = chats[Number(action.slice(5))];
    mobilePanel = 'chat';
    editingMessageId = '';
    if (compact()) next = 'sidebar';
  } else if (action === 'new') {
    newChatCount += 1;
    chat = createChat(newChatCount === 1 ? 'Новый чат' : `Новый чат ${newChatCount}`, chat.folder, chat.location);
    chats.push(chat);
    editingMessageId = '';
    mobilePanel = 'chat';
  } else if (action === 'project-files') {
    catalog = '';
    setEditor(true);
    next = 'file';
  } else if (action === 'file') {
    setEditor(compact() ? mobilePanel !== 'editor' : !desktopEditor);
    next = 'chat-setup';
  } else if (action === 'open-file' || action.startsWith('file-open:')) {
    chat.file = action === 'open-file' ? 'README.md' : action.slice('file-open:'.length);
    chat.mode = 'file';
    catalog = '';
    setEditor(true);
  } else if (action.startsWith('show-diff:')) {
    chat.reviewWorkId = action.slice('show-diff:'.length);
    openDiff();
    next = 'accept-change';
  } else if (action.startsWith('usage:')) {
    const work = workById(action.slice('usage:'.length));
    chat.usage = work?.usage;
    chat.usageModel = work?.model;
    catalogOpener = action;
    catalog = 'usage';
  } else if (action === 'cancel-diff') {
    chat.mode = 'file';
  } else if (action === 'choose-agent-web' || action === 'choose-agent-general') {
    chat.agent = action === 'choose-agent-web' ? 'Веб-разработчик' : 'Универсальный агент';
    if (action === 'choose-agent-web') chat.model = 'GPT-5';
    catalog = '';
  } else if (selectedModel) {
    chat.model = selectedModel.title;
    catalog = '';
  } else if (action === 'choose-project-krafto' || action === 'choose-project-demo') {
    chooseProject(action === 'choose-project-krafto' ? 'Krafto' : 'Демо-проект');
    catalog = '';
  } else if (action === 'choose-environment-web' || action === 'choose-environment-docs') {
    chat.environment = action === 'choose-environment-web' ? 'Веб-интерфейс' : 'Документация';
    catalog = '';
  } else if (selectedAttachment) {
    chat.attachment = {name: selectedAttachment.name, glyph: selectedAttachment.glyph};
    catalog = '';
  } else if (action === 'remove-attachment') {
    chat.attachment = undefined;
    catalog = '';
  } else if (renderCatalog(action, chat)) {
    if (!fromCatalog) catalogOpener = action;
    catalog = action;
  } else {
    return;
  }

  render();
  if (catalog) return;
  if (fromCatalog && opener && action !== 'project-files') next = opener;
  if (action === 'new') app.querySelector<HTMLTextAreaElement>('#message-draft')?.focus({preventScroll: true});
  else focusAction(next);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing &&
      event.target instanceof HTMLTextAreaElement && event.target.id === 'message-draft') {
    event.preventDefault();
    const prompt = chat.draft.trim();
    if (prompt) sendMessage(prompt, chat.voice !== 'off');
    return;
  }
  if (event.key !== 'Escape' || catalog || view === 'design') return;
  if (chat.dictating) {
    event.preventDefault();
    cancelDictation();
    return;
  }
  if (editingMessageId) {
    const previous = editingMessageId;
    editingMessageId = '';
    render();
    focusAction(`user-edit:${previous}`);
    return;
  }
  if (compact() && mobilePanel !== 'chat') {
    const previous = mobilePanel;
    mobilePanel = 'chat';
    render();
    focusAction(previous === 'editor' ? 'chat-setup' : 'sidebar');
  }
});

window.addEventListener('resize', positionCatalogMenu);
window.visualViewport?.addEventListener('resize', positionCatalogMenu);
window.visualViewport?.addEventListener('scroll', positionCatalogMenu);
narrow.addEventListener('change', renderForViewport);
function renderForViewport() {
  mobilePanel = 'chat';
  render();
}
systemDark.addEventListener('change', () => {
  if (theme !== 'system') return;
  applyTheme();
  if (view === 'design') render();
});
applyTheme();
restoreState();
render();
