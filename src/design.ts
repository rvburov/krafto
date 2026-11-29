import { icon, type Icon } from './icons';

const palette = [
  ['Фон', '--bg'],
  ['Поверхность', '--surface'],
  ['Сообщение пользователя', '--user-message-bg'],
  ['Основной текст', '--fg'],
  ['Вторичный текст', '--fg-2'],
  ['Зелёный акцент', '--accent'],
  ['Текст на акценте', '--accent-fg']
];

type Theme = 'system' | 'light' | 'dark';

const themeOptions: [Theme, Icon, string][] = [
  ['system', 'desktop', 'Системная'],
  ['light', 'sun', 'Светлая'],
  ['dark', 'moon', 'Тёмная']
];

const buttonStates = [
  ['default', 'Обычное'],
  ['hover', 'Наведение'],
  ['active', 'Нажатие'],
  ['focus', 'Фокус'],
  ['selected', 'Выбрано'],
  ['disabled', 'Недоступно']
];

function buttonPreview(state: string) {
  if (state === 'disabled') {
    return `<button class="design-state-preview design-state-disabled" type="button" aria-label="Недоступная кнопка" disabled>${icon('plus')}</button>`;
  }
  if (state === 'selected') {
    return `<label class="design-state-toggle">
      <input type="checkbox" aria-label="Выбранное состояние" checked>
      <span class="design-state-preview" aria-hidden="true">${icon('check')}${icon('plus')}</span>
    </label>`;
  }
  return `<span class="design-state-preview design-state-${state}" aria-hidden="true">${icon('plus')}</span>`;
}

export function renderDesign(theme: Theme) {
  const colors = getComputedStyle(document.documentElement);
  return `<main class="stage">
    <div class="design-board">
      <header class="design-heading">
        <h1>Дизайн-система</h1>
        <div class="segmented design-theme" role="group" aria-label="Цветовая тема">
          ${themeOptions.map(([choice, glyph, label]) => `<button type="button" data-action="theme-${choice}" aria-pressed="${choice === theme}">${icon(glyph)}${label}</button>`).join('')}
        </div>
      </header>
      <section class="design-card" aria-labelledby="palette-heading">
        <h2 id="palette-heading">Палитра</h2>
        <ul class="design-palette">
          ${palette.map(([name, token]) => `<li class="design-swatch">
            <span class="design-swatch-color" aria-hidden="true" style="background: var(${token})"></span>
            <div><strong>${name}</strong><code>${colors.getPropertyValue(token).trim().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3').toUpperCase()}</code></div>
          </li>`).join('')}
        </ul>
      </section>
      <section class="design-card" aria-labelledby="typography-heading">
        <h2 id="typography-heading">Типографика</h2>
        <ul class="design-type-grid">
          <li><small>Geologica · заголовки</small><p class="design-display-example">Редактор и голос</p></li>
          <li><small>Golos Text · интерфейс и сообщения</small><p>Откройте файл и продолжайте разговор.</p></li>
          <li><small>JetBrains Mono · код</small><code>README.md</code></li>
        </ul>
      </section>
      <div class="design-controls-grid">
        <section class="design-card" aria-labelledby="buttons-heading">
          <h2 id="buttons-heading">Кнопки</h2>
          <div class="design-button-row">
            <div><button class="design-button design-primary" data-action="desktop" type="button">Открыть Desktop</button><small>Основная</small></div>
            <div><button class="design-button design-secondary" data-action="mobile" type="button">Открыть Mobile</button><small>Вторичная</small></div>
            <div><button class="design-button design-icon-button" data-action="desktop" type="button" title="Открыть Desktop" aria-label="Открыть Desktop, кнопка с иконкой">${icon('desktop')}</button><small>С иконкой</small></div>
            <div><span class="icon-button send" aria-hidden="true">${icon('audio')}</span><small>Голос</small></div>
            <div><span class="icon-button send" aria-hidden="true">${icon('arrowUp')}</span><small>Отправка</small></div>
          </div>
          <ul class="design-button-states" aria-label="Состояния кнопок">
            ${buttonStates.map(([state, label]) => `<li>${buttonPreview(state)}<small>${label}</small></li>`).join('')}
          </ul>
        </section>
        <section class="design-card" aria-labelledby="fields-heading">
          <h2 id="fields-heading">Поля</h2>
          <div class="design-fields">
            <div><label for="design-empty">Пустое поле</label><input id="design-empty" type="text" placeholder="Название проекта"></div>
            <div><label for="design-filled">Заполненное поле</label><input id="design-filled" type="text" value="Рабочее пространство"></div>
            <div>
              <label for="design-invalid">Ошибка</label>
              <input id="design-invalid" type="text" value="К" minlength="3" pattern=".{3,}" required aria-describedby="design-field-error">
              <small id="design-field-error">Введите хотя бы три символа.</small>
            </div>
            <div><label for="design-disabled">Недоступное поле</label><input id="design-disabled" type="text" value="Доступ только для чтения" disabled></div>
          </div>
        </section>
      </div>
    </div>
  </main>`;
}
