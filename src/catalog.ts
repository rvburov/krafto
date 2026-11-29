import { icon, type Icon } from './icons';

type CatalogState = {
  agent: string;
  model: string;
  project: string;
  environment: string;
  usage?: {input: number; output: number};
  usageModel?: string;
};
type Catalog = {title: string; content: string};

const agents = [
  {title: 'Веб-разработчик', glyph: 'terminal', action: 'choose-agent-web', detail: 'Проектирует, редактирует и проверяет интерфейсы.'},
  {title: 'Универсальный агент', glyph: 'model', action: 'choose-agent-general', detail: 'Помогает с текстами, файлами и общими задачами.'}
] as const;

export const modelOptions = [
  {title: 'GPT-5', glyph: 'model', action: 'choose-model-gpt', detail: 'OpenAI'},
  {title: 'GPT-5 mini', glyph: 'model', action: 'choose-model-gpt-mini', detail: 'OpenAI'},
  {title: 'GPT-4.1', glyph: 'model', action: 'choose-model-gpt-4-1', detail: 'OpenAI'},
  {title: 'Claude Sonnet 4.5', glyph: 'model', action: 'choose-model-claude', detail: 'Anthropic'},
  {title: 'Claude Haiku 4.5', glyph: 'model', action: 'choose-model-claude-haiku', detail: 'Anthropic'},
  {title: 'Gemini 2.5 Flash', glyph: 'model', action: 'choose-model-gemini-flash', detail: 'Google'}
] as const;

export const attachmentOptions: readonly {title: string; glyph: Icon; action: string; name: string}[] = [
  {title: 'Файлы', glyph: 'file', action: 'attach-example', name: 'README.md'},
  {title: 'Папки', glyph: 'folder', action: 'attach-folder', name: 'src/'},
  {title: 'Изображения', glyph: 'image', action: 'attach-image', name: 'mockup.png'},
  {title: 'Ссылки', glyph: 'link', action: 'attach-link', name: 'github.com/rvburov/Krafto'}
];

const projects = [
  {title: 'Krafto', glyph: 'folder', action: 'choose-project-krafto', detail: 'Демонстрационный проект · веб-интерфейс'},
  {title: 'Демо-проект', glyph: 'folder', action: 'choose-project-demo', detail: 'Обычный проект с файлами и документацией'}
] as const;

const environments = [
  {title: 'Веб-интерфейс', glyph: 'desktop', action: 'choose-environment-web', detail: 'Работа с HTML, CSS, TypeScript и предпросмотром.'},
  {title: 'Документация', glyph: 'file', action: 'choose-environment-docs', detail: 'Работа с README, спецификациями и заметками.'}
] as const;

function text(value: string) {
  return value.replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[char] ?? char));
}

function action(label: string, actionName: string, glyph: Icon, primary = false) {
  return `<button class="catalog-button${primary ? ' catalog-primary' : ''}" type="button" data-action="${actionName}">${icon(glyph)}${label}</button>`;
}

function options(items: readonly {title: string; glyph: Icon; action: string; detail: string}[], chosen?: string) {
  return `<div class="catalog-choices">${items.map(item => {
    const selected = item.title === chosen;
    return `<button type="button" class="catalog-choice" aria-label="${item.title}" ${chosen === undefined ? '' : `aria-pressed="${selected}"`} data-action="${item.action}">
      <span class="catalog-glyph">${icon(item.glyph)}</span>
      <span><strong>${item.title}</strong><small>${item.detail}</small></span>
      ${icon(selected ? 'check' : 'right')}
    </button>`;
  }).join('')}</div>`;
}

function panel(title: string, glyph: Icon, content: string) {
  return `<section class="catalog-panel"><h3>${icon(glyph)}${title}</h3>${content}</section>`;
}

function facts(entries: [string, string][]) {
  return `<dl class="catalog-facts">${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function rows(items: [Icon, string, string][]) {
  return `<ul class="catalog-rows">${items.map(([glyph, label, detail]) => `<li>
    ${icon(glyph)}<span><strong>${label}</strong><small>${detail}</small></span>
  </li>`).join('')}</ul>`;
}

export function renderCatalog(menu: string, state: CatalogState): Catalog | undefined {
  const project = text(state.project) || 'Проект не подключён';
  switch (menu) {
    case 'reply-menu':
      return {title: 'Действия ответа', content: `<ul class="setup-list">
        <li><button class="setup-list-item" data-action="read-reply">${icon('speaker')}<span><strong>Читать вслух</strong></span></button></li>
        <li><button class="setup-list-item" data-action="branch-reply">${icon('branch')}<span><strong>Ветка в новом чате</strong></span></button></li>
        <li><button class="setup-list-item reply-delete" data-action="delete-reply">${icon('trash')}<span><strong>Удалить ответ</strong></span></button></li>
      </ul>`};
    case 'chat-setup': {
      const settings: {title: string; glyph: Icon; action: string; detail: string}[] = [
        {title: 'Выбрать агента', glyph: 'terminal', action: 'agent-picker', detail: state.agent},
        {title: 'Выбрать модель', glyph: 'model', action: 'model-picker', detail: state.model},
        {title: state.project ? 'Сменить проект' : 'Подключить проект', glyph: 'folder', action: 'connect-project', detail: state.project || 'Проект не подключён'},
        {title: 'Окружение чата', glyph: 'toolbox', action: 'environment', detail: state.environment},
        {title: 'Файлы проекта', glyph: 'folder', action: 'project-files', detail: state.project || 'Демонстрационные файлы'}
      ];
      return {title: 'Настроить среду', content: `<ul class="setup-list">
        ${settings.map(item => `<li><button class="setup-list-item" type="button" data-action="${item.action}" aria-label="${item.title}">
          ${icon(item.glyph)}<span><strong>${item.title}</strong><small>${text(item.detail)}</small></span>
        </button></li>`).join('')}
      </ul>`};
    }
    case 'agents':
      return {title: 'Агенты', content: `
        <div class="catalog-intro"><p>Выбран ${text(state.agent)}.</p>${action('Выбрать агента', 'agent-picker', 'model', true)}</div>
        ${panel('Веб-разработчик', 'terminal', `
          <p>Помогает с интерфейсом от первого макета до проверки в браузере.</p>
          ${facts([['Модель', 'GPT-5 · OpenAI'], ['Среда', 'Веб-интерфейс'], ['Skills', 'Макет интерфейса, проверка в браузере'], ['Инструменты', 'Файлы, терминал, браузер']])}
          <details class="catalog-details"><summary>Инструкция агента</summary><p>Сверься с задачей и файлами проекта. Сохрани работающие сценарии, внеси правки в интерфейс и проверь результат в браузере.</p></details>
        `)}
        <div class="catalog-actions">
          ${action('Импортировать агента', 'agent-import', 'file')}
          ${action('Открыть настройки проекта', 'projects', 'folder')}
        </div>`};
    case 'agent-picker':
      return {title: 'Выбор агента', content: `
        ${options(agents, state.agent)}
        <div class="catalog-actions">${action('Выбрать модель', 'model-picker', 'model')}${action('Импортировать агента', 'agent-import', 'file')}</div>`};
    case 'agent-import':
      return {title: 'Импорт агента', content: `
        ${panel('Конфигурация агента', 'file', `
          <p>Агент объединяет модель, инструкцию, Skills и инструменты. В макете можно посмотреть пример конфигурации.</p>
          <details class="catalog-details"><summary>Пример файла агента</summary><pre>name: Веб-разработчик
model: GPT-5
skills: [ui-review, browser-check]
tools: [files, terminal, browser]</pre></details>`)}
        <form class="catalog-panel" data-demo-form>
          <label class="catalog-field">URL репозитория<input name="repository" type="url" value="https://github.com/rvburov/Krafto" required></label>
          <div class="catalog-actions"><button class="catalog-button" type="submit">${icon('check')}Проверить репозиторий</button></div>
          <p class="catalog-note" role="status" data-form-status></p>
          <div class="catalog-actions" data-import-fallback hidden>${action('Открыть как обычный проект', 'connect-project', 'folder', true)}</div>
        </form>`};
    case 'models':
      return {title: 'Модели', content: `
        <p class="catalog-intro">Модель для текущего чата</p>
        ${options(modelOptions, state.model)}
        <div class="catalog-actions">
          ${action('Подключения по API', 'api', 'plug')}
          ${action('История расхода', 'usage', 'tokens')}
        </div>`};
    case 'model-picker':
      return {title: 'Выбор модели', content: `
        <div class="composer-menu-groups">
          ${Array.from(new Set(modelOptions.map(model => model.detail)), (provider, index) => `
            <section class="composer-menu-group" aria-labelledby="model-provider-${index}">
              <h3 id="model-provider-${index}">${provider}</h3>
              <ul class="model-list">
                ${modelOptions.filter(model => model.detail === provider).map(model => `
                  <li><button type="button" class="model-list-option" data-action="${model.action}" aria-pressed="${state.model === model.title}">${model.title}</button></li>
                `).join('')}
              </ul>
            </section>
          `).join('')}
        </div>`};
    case 'connections':
      return {title: 'Подключения', content: `
        ${rows([
          ['plug', 'API провайдеров моделей', 'OpenAI и Anthropic'],
          ['server', 'MCP и GitHub', 'Доступ к инструментам и репозиториям']
        ])}
        <div class="catalog-actions">${action('Подключения по API', 'api', 'plug')}${action('Подключение GitHub', 'github', 'server')}</div>`};
    case 'api':
      return {title: 'Подключения по API', content: `
        <p class="catalog-intro">Форма демонстрационная. Используйте тестовый ключ.</p>
        <form class="catalog-panel" data-demo-form>
          <label class="catalog-field">Провайдер<select name="provider"><option>OpenAI</option><option>Anthropic</option></select></label>
          <label class="catalog-field">API-ключ<input type="password" name="demo-key" value="demo-api-key" required autocomplete="off"></label>
          <div class="catalog-actions"><button class="catalog-button catalog-primary" type="submit">${icon('check')}Проверить подключение</button></div>
          <p class="catalog-note" role="status" data-form-status></p>
        </form>
        <div class="catalog-actions">${action('Выбрать модель', 'model-picker', 'model')}</div>`};
    case 'usage': {
      const usage = state.usage;
      const format = new Intl.NumberFormat('ru');
      return {title: 'Расход токенов', content: `
        ${panel('Текущий запрос', 'tokens', usage ? facts([
          ['Модель', text(state.usageModel ?? state.model)], ['Входные токены', format.format(usage.input)],
          ['Выходные токены', format.format(usage.output)], ['Всего', format.format(usage.input + usage.output)]
        ]) : '<p>Токены появятся после демонстрационного запроса.</p>')}
        ${panel('История по моделям', 'tokens', `
          <table class="catalog-table"><thead><tr><th>Модель</th><th>Входные</th><th>Выходные</th></tr></thead>
          <tbody><tr><th scope="row">GPT-5</th><td>1 540</td><td>526</td></tr><tr><th scope="row">Claude Sonnet</th><td>680</td><td>291</td></tr></tbody></table>
        `)}
        <p class="catalog-note">Пример расхода в макете.</p>`};
    }
    case 'projects':
      return {title: 'Проекты', content: `
        ${panel('Текущий проект', 'folder', `<p>${project}</p>`)}
        <p class="catalog-intro">Подключите папку или репозиторий, в котором агент сможет менять файлы после подтверждения.</p>
        <div class="catalog-actions">
          ${action('Подключить проект', 'connect-project', 'plus', true)}
          ${action('Подключение GitHub', 'github', 'plug')}
          ${action('Настройки среды', 'environment', 'desktop')}
        </div>`};
    case 'connect-project':
      return {title: 'Подключение проекта', content: `
        <p class="catalog-intro">Выберите один из примеров проекта.</p>
        ${options(projects, state.project)}
        <div class="catalog-actions">${action('Подключение GitHub', 'github', 'plug')}</div>`};
    case 'environment':
      return {title: 'Окружение чата', content: `
        <p class="catalog-intro">Агент читает инструкции и материалы из окружения. Правки сохраняются в рабочем проекте.</p>
        ${options(environments, state.environment)}
        ${panel('Материалы для чтения', 'file', `
          <details class="catalog-details"><summary>Инструкция</summary><p>${state.environment === 'Документация' ? 'Пиши коротко и сверяй примеры с README.' : 'Следуй компонентам Krafto и предлагай правки на согласование.'}</p></details>
          <details class="catalog-details"><summary>Справка и пример</summary><p>${state.environment === 'Документация' ? 'README.md · пример структуры документа' : 'Правила интерфейса · пример подтверждения сохранения'}</p></details>`)}
        <div class="catalog-actions">${action('Открыть проекты', 'projects', 'folder')}${action('Открыть инструменты', 'tools', 'toolbox')}</div>`};
    case 'tools':
      return {title: 'Инструменты и MCP', content: `
        ${rows([
          ['desktop', 'Браузер', 'Просмотр и проверка интерфейса'],
          ['file', 'Файлы проекта', 'Чтение и редактирование файлов'],
          ['terminal', 'Терминал', 'Запуск команд и проверок в среде'],
          ['plug', 'GitHub', 'Работа с репозиторием по выданным разрешениям']
        ])}
        <div class="catalog-actions">${action('Подключение GitHub', 'github', 'plug')}${action('Открыть Skills', 'skills', 'toolbox')}</div>`};
    case 'github':
      return {title: 'Подключение GitHub', content: `
        ${panel('Репозиторий', 'folder', facts([['Проект', project], ['Подключение', 'Демонстрационное']]))}
        ${panel('Пример разрешений', 'shield', rows([
          ['folder', 'Ветки', 'Читать ветки и создавать рабочую ветку'],
          ['file', 'Коммиты', 'Проверять историю и добавлять коммиты в рабочую ветку'],
          ['chat', 'Pull requests', 'Открывать pull request и читать комментарии'],
          ['check', 'GitHub Actions', 'Смотреть результаты проверок и запуски']
        ]))}
        ${panel('Пример работы через GitHub', 'terminal', rows([
          ['folder', 'demo/confirm-save', 'Отдельная ветка'],
          ['file', 'a91f0b2 · Добавить подтверждение сохранения', 'Демонстрационный коммит'],
          ['chat', 'PR #24 · Подтверждение сохранения', 'Открыт для проверки'],
          ['check', 'GitHub Actions · проверки прошли', 'Сборка и проверка типов']
        ]))}
        <div class="catalog-actions">${action('Подключить проект', 'connect-project', 'folder')}</div>`};
    case 'skills':
      return {title: 'Skills', content: `
        ${rows([
          ['palette', 'Макет интерфейса', 'Собирает страницы и состояния компонентов'],
          ['desktop', 'Проверка в браузере', 'Проходит пользовательские сценарии'],
          ['file', 'Документация проекта', 'Сверяет инструкции и примеры в README']
        ])}
        <div class="catalog-actions">${action('Открыть агентов', 'agents', 'model')}</div>`};
    case 'profile':
      return {title: 'Профиль', content: `
        ${panel('Алекс', 'user', facts([['Пространство', 'Личное'], ['Агент', text(state.agent)], ['Модель', text(state.model)]]))}
        <div class="catalog-actions">${action('Настройки', 'settings', 'settings')}</div>`};
    case 'settings':
      return {title: 'Настройки', content: `
        <div class="catalog-choices">
          ${action('Проекты', 'projects', 'folder')}
          ${action('Настройки среды', 'environment', 'terminal')}
          ${action('Агенты', 'agents', 'model')}
          ${action('Модели', 'models', 'model')}
          ${action('Подключения по API', 'api', 'plug')}
          ${action('Расход токенов', 'usage', 'tokens')}
          ${action('Оформление', 'design', 'palette')}
        </div>`};
    case 'attachments':
      return {title: 'Вложения и проект', content: `
        <div class="composer-menu-groups">
          <section class="composer-menu-group" aria-labelledby="attachment-files">
            <h3 id="attachment-files">Добавить</h3>
            <ul class="composer-menu-list">
              ${attachmentOptions.map(item => `<li><button class="composer-menu-item" type="button" data-action="${item.action}">${icon(item.glyph)}<span>${item.title}</span></button></li>`).join('')}
            </ul>
          </section>
          <section class="composer-menu-group" aria-labelledby="attachment-projects">
            <h3 id="attachment-projects">Проекты</h3>
            <ul class="composer-menu-list">
              <li><button class="composer-menu-item" type="button" data-action="connect-project">${icon('folder')}<span>Подключить проект</span></button></li>
              ${state.project ? `<li><button class="composer-menu-item" type="button" data-action="project-files">${icon('file')}<span>Файлы проекта ${project}</span></button></li>` : ''}
            </ul>
          </section>
        </div>`};
    default:
      return undefined;
  }
}
