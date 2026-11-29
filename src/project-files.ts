/// <reference types="vite/client" />

import {icon, type Icon} from './icons';
import briefPdf from './project-assets/brief.pdf?inline';
import briefPage from './project-assets/brief-page.png?inline';
import workspaceImage from './project-assets/mockup.png?inline';
import './project-files.css';

const readme = `# Krafto

Чат и редактор в одном рабочем пространстве.

## Материалы

- src/app.ts — сохранение черновиков
- package.json — параметры проекта
- docs/brief.pdf — сценарий демонстрации
- assets/mockup.png — схема рабочей области

Проект содержит примеры файлов для макета.`;

export const changedFile = 'src/app.ts';
const originalContent = `export function saveDraft(text: string): string {
  return text.trim();
}
`;
export const proposedContent = `export function saveDraft(
  text: string,
  confirmed: boolean
): string | null {
  if (!confirmed) return null;
  return text.trim();
}
`;

export const projectFiles: Record<string, string> = {
  'README.md': readme,
  [changedFile]: originalContent,
  'package.json': `{
  "name": "krafto-demo",
  "version": "1.0.0",
  "private": true,
  "type": "module"
}
`,
  'docs/brief.pdf': '',
  'docs/notes.txt': 'Заметки к макету\n\nПокажите изменение перед сохранением.\nПосле принятия вернитесь в тот же чат.\n',
  'assets/mockup.png': ''
};

type ViewState = {
  project: string;
  file: string;
  content: string;
  mode: 'file' | 'diff';
  accepted: boolean;
  voice?: string;
  mobile?: boolean;
  before?: string;
  proposal?: string;
  collapsedDirectories?: ReadonlySet<string>;
};

type FileFormat = {
  label: string;
  short: string;
  preview?: string;
  download?: string;
  alt?: string;
};

const formats: Record<string, FileFormat> = {
  md: {label: 'Markdown', short: 'MD'},
  ts: {label: 'TypeScript', short: 'TS'},
  json: {label: 'JSON', short: '{ }'},
  pdf: {
    label: 'Документ PDF', short: 'PDF', preview: briefPage, download: briefPdf,
    alt: 'Страница PDF «Сценарий демонстрации» с инструкциями по файлам, правкам и голосовому чату'
  },
  png: {
    label: 'Изображение PNG', short: 'PNG', preview: workspaceImage, download: workspaceImage,
    alt: 'Схема макета Krafto с тремя панелями: файлы, чат и редактор'
  }
};

function escapeText(text: string) {
  return text.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char] ?? char);
}

function fileName(path: string) {
  return path.split('/').at(-1) ?? path;
}

function formatFor(file: string): FileFormat {
  return formats[file.split('.').at(-1) ?? ''] ?? {label: 'Текст', short: 'TXT'};
}

function actionButton(label: string, symbol: Icon, action: string, className = '') {
  return `<button type="button" class="icon-button ${className}" data-action="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`;
}

function treeFile(path: string, currentFile: string) {
  const selected = path === currentFile;
  return `<li><button type="button" class="project-file-node" data-action="file-open:${path}" title="${path}" ${selected ? 'aria-current="page"' : ''}>
    ${icon('file')}<span>${fileName(path)}</span><small aria-hidden="true">${formatFor(path).short}</small>
  </button></li>`;
}

function folder(path: string, name: string, children: string, collapsed?: ReadonlySet<string>) {
  return `<li><details data-project-directory="${path}" ${collapsed?.has(path) ? '' : 'open'}>
    <summary>${icon('chevron')}${icon('folder')}<span>${name}</span></summary>
    <ul>${children}</ul>
  </details></li>`;
}

function fileTree(state: ViewState) {
  const item = (path: string) => treeFile(path, state.file);
  const directory = (path: string, children: string) =>
    folder(path, path, children, state.collapsedDirectories);
  const children = [
    item('README.md'),
    item('package.json'),
    directory('src', item(changedFile)),
    directory('docs', item('docs/brief.pdf') + item('docs/notes.txt')),
    directory('assets', item('assets/mockup.png'))
  ].join('');

  return `<nav class="project-tree" aria-label="Файлы проекта"><ul>${folder(
    '.', escapeText(state.project || 'Krafto'), children, state.collapsedDirectories
  )}</ul></nav>`;
}

type DiffLine = {before?: number; after?: number; kind: 'context' | 'remove' | 'add'; text: string};

function compareLines(before: string, after: string): DiffLine[] {
  const left = before.trimEnd().split('\n');
  const right = after.trimEnd().split('\n');
  let start = 0;
  while (start < Math.min(left.length, right.length) && left[start] === right[start]) start++;

  let leftEnd = left.length;
  let rightEnd = right.length;
  while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }

  return [
    ...left.slice(0, start).map((text, index): DiffLine => ({before: index + 1, after: index + 1, kind: 'context', text})),
    ...left.slice(start, leftEnd).map((text, index): DiffLine => ({before: start + index + 1, kind: 'remove', text})),
    ...right.slice(start, rightEnd).map((text, index): DiffLine => ({after: start + index + 1, kind: 'add', text})),
    ...right.slice(rightEnd).map((text, index): DiffLine => ({before: leftEnd + index + 1, after: rightEnd + index + 1, kind: 'context', text}))
  ];
}

function diffViewer(state: ViewState) {
  const base = state.before ?? (state.accepted ? originalContent : state.content);
  const lines = compareLines(base, state.proposal ?? proposedContent);
  const removed = lines.filter(line => line.kind === 'remove').length;
  const added = lines.filter(line => line.kind === 'add').length;
  const signs = {context: ' ', remove: '−', add: '+'};
  return `<section class="project-diff" aria-label="Сравнение версий">
    <div class="diff-summary">
      <div><h2>Подтверждение сохранения</h2><p>Предложение агента для ${changedFile}</p></div>
      <div class="diff-counts"><span class="diff-added">+${added}</span><span class="diff-removed">−${removed}</span></div>
    </div>
    <div class="diff-rows" tabindex="0" aria-label="Строки сравнения">
      ${lines.map(line => `<div class="diff-row diff-${line.kind}">
        <span class="diff-number">${line.before ?? ''}</span><span class="diff-number">${line.after ?? ''}</span>
        <span class="diff-sign">${signs[line.kind]}</span><code>${escapeText(line.text)}</code>
      </div>`).join('')}
    </div>
    <footer class="diff-controls">
      ${state.accepted ? '<strong>Правка принята</strong>' : `<button type="button" data-action="reject-change">${icon('close')} Отклонить</button>
      <button type="button" class="diff-accept" data-action="accept-change">${icon('check')} Принять</button>`}
    </footer>
  </section>`;
}

function preview(file: string, format: FileFormat) {
  return `<figure class="project-preview">
    <img src="${format.preview}" alt="${format.alt}">
    <figcaption>${format.label}${file.endsWith('.pdf') ? ' · страница 1 из 1' : ' · 840 × 530'}
      <a href="${format.download}" download="${fileName(file)}">Скачать</a>
    </figcaption>
  </figure>`;
}

function textEditor(state: ViewState) {
  return `<div class="code-area">
    <div class="line-numbers" aria-hidden="true">${state.content.split('\n').map((_, index) => index + 1).join('\n')}</div>
    <textarea id="file-draft" aria-label="Содержимое ${escapeText(fileName(state.file))}" spellcheck="false" wrap="off" ${state.project ? '' : 'readonly'}>${escapeText(state.content)}</textarea>
  </div>`;
}

export function renderProjectReview(available: boolean) {
  return available ? '<button type="button" data-action="show-diff">Сравнить правки</button>' : '';
}

export function renderProjectFiles(state: ViewState, voiceMarkup: string) {
  const file = state.mode === 'diff' ? changedFile : state.file;
  const format = formatFor(file);
  return `<aside class="editor project-editor" aria-label="Файлы и редактор">
    <header class="editor-header"><span>${icon('folder')}<strong>Файлы проекта</strong></span>${actionButton(state.mobile ? 'Вернуться в чат' : 'Закрыть редактор', 'close', 'file')}</header>
    ${!state.project ? `<div class="project-context"><span>Демо-проект</span><button type="button" data-action="connect-project">${icon('plus')} Подключить</button></div>` : ''}
    ${fileTree({...state, file})}
    <div class="project-editor-tab">
      ${icon('file')}<span title="${escapeText(file)}">${escapeText(file)}</span>
      ${state.mode === 'file' ? `<div class="project-editor-review" data-project-review>${renderProjectReview(Boolean(state.proposal))}</div>` : ''}
    </div>
    ${state.mode === 'diff' ? diffViewer(state) : format.preview ? preview(file, format) : textEditor(state)}
    ${state.mode === 'file' && !format.preview ? `<footer class="editor-footer"><span>${format.label}</span><span>UTF-8</span></footer>` : ''}
    <div class="mobile-editor-voice" data-recorder>${voiceMarkup}</div>
  </aside>`;
}
