/// <reference types="vite/client" />

import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { icon } from './icons';
import './message-content.css';

const markdownTags = [
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'a', 'img', 'pre', 'code',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ol', 'ul', 'li', 'input',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'
];

const svgTags = [
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'title', 'desc', 'defs', 'linearGradient', 'radialGradient', 'stop',
  'marker', 'clipPath'
];

const svgAttributes = [
  'xmlns', 'viewBox', 'width', 'height', 'id', 'x', 'y', 'dx', 'dy', 'x1', 'x2', 'y1', 'y2',
  'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'transform', 'fill', 'fill-rule', 'opacity',
  'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline',
  'gradientTransform', 'gradientUnits', 'offset', 'stop-color', 'stop-opacity', 'marker-start',
  'marker-mid', 'marker-end', 'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY',
  'orient', 'clip-path', 'preserveAspectRatio'
];

const languageLabels: Record<string, string> = {
  html: 'HTML', css: 'CSS', svg: 'SVG', js: 'JavaScript', javascript: 'JavaScript',
  ts: 'TypeScript', typescript: 'TypeScript', json: 'JSON', md: 'Markdown', markdown: 'Markdown'
};

function staticSvg(source: string): string {
  const fragment = DOMPurify.sanitize(source, {
    ALLOWED_TAGS: svgTags,
    ALLOWED_ATTR: svgAttributes,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  });
  const svg = fragment.firstElementChild;
  if (!svg || svg.localName !== 'svg') return '';

  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  for (const element of [svg, ...Array.from(svg.querySelectorAll('*'))]) {
    for (const attr of Array.from(element.attributes)) {
      if (/url\s*\(/i.test(attr.value) && !/^url\(#[a-z0-9_.:-]+\)$/i.test(attr.value)) {
        element.removeAttribute(attr.name);
      }
    }
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.outerHTML);
}

function imageSource(source: string, allowExternal: boolean): string {
  const svg = source.match(/^data:image\/svg\+xml((?:;[^,]*)?),([\s\S]*)$/i);
  if (svg) {
    try {
      const payload = /;base64(?:;|$)/i.test(svg[1])
        ? new TextDecoder().decode(Uint8Array.from(atob(svg[2]), char => char.charCodeAt(0)))
        : decodeURIComponent(svg[2]);
      return staticSvg(payload);
    } catch {
      return '';
    }
  }
  if (/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\r\n]+$/i.test(source)) return source;
  return allowExternal && /^https?:\/\//i.test(source) ? source : '';
}

function decorateImage(image: HTMLImageElement, allowExternal: boolean) {
  const source = imageSource(image.getAttribute('src')?.trim() ?? '', allowExternal);
  if (source) {
    image.setAttribute('src', source);
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
  } else {
    const label = document.createElement('span');
    label.className = 'message-image-unavailable';
    label.textContent = image.alt || 'Изображение недоступно';
    image.replaceWith(label);
  }
}

function previewFrame(html: string, css: string): HTMLIFrameElement {
  const source = document.createElement('template');
  source.innerHTML = html;
  const styles = Array.from(source.content.querySelectorAll('style'), element => element.textContent);
  const content = document.createElement('template');
  content.content.append(DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['base', 'meta', 'link', 'style', 'iframe', 'frame', 'object', 'embed', 'audio', 'video', 'source', 'form'],
    FORBID_ATTR: ['href', 'srcset', 'poster', 'action', 'formaction', 'ping', 'target', 'autofocus'],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  }));
  for (const image of Array.from(content.content.querySelectorAll('img'))) decorateImage(image, false);
  const safeStyles = [...styles, css].join('\n').replace(/<\/style/gi, '<\\/style');
  const frame = document.createElement('iframe');
  frame.className = 'message-preview-frame';
  frame.title = 'Предпросмотр HTML и CSS';
  frame.setAttribute('sandbox', '');
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>body{margin:16px;font:14px/1.5 system-ui,sans-serif;color:#151917;background:#fff;}*,*::before,*::after{box-sizing:border-box;} img{max-width:100%;height:auto;}</style>
    <style>${safeStyles}</style></head><body>${content.innerHTML}</body></html>`;
  return frame;
}

function previewPanel(label: string, content: HTMLElement): HTMLElement {
  const panel = document.createElement('figure');
  panel.className = 'message-preview';
  const title = document.createElement('figcaption');
  title.textContent = label;
  panel.append(title, content);
  return panel;
}

function decorateCode(container: HTMLElement) {
  const blocks = Array.from(container.querySelectorAll('pre > code')).map(element => ({
    pre: element.parentElement!,
    language: (element.className.match(/^language-([a-z0-9_+.-]+)$/i)?.[1] ?? '').toLowerCase(),
    value: element.textContent.replace(/\n$/, '')
  }));
  const stylesheet = blocks.filter(block => block.language === 'css').map(block => block.value).join('\n');
  for (const { pre, language, value } of blocks) {
    const figure = document.createElement('figure');
    figure.className = 'message-code';
    const header = document.createElement('figcaption');
    const label = document.createElement('span');
    label.textContent = Object.hasOwn(languageLabels, language) ? languageLabels[language] : (language || 'Код');
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'icon-button message-code-copy';
    copy.dataset.action = 'copy-code';
    // TextDecoder repairs isolated UTF-16 surrogates before encoding attribute data.
    copy.dataset.code = encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(value)));
    copy.title = 'Скопировать блок кода';
    copy.setAttribute('aria-label', copy.title);
    copy.innerHTML = icon('copy', 16);
    header.append(label, copy);
    pre.replaceWith(figure);
    figure.append(header, pre);

    if (language === 'html') {
      figure.after(previewPanel('Предпросмотр HTML и CSS', previewFrame(value, stylesheet)));
    } else if (language === 'svg') {
      const source = staticSvg(value);
      if (!source) continue;
      const image = document.createElement('img');
      image.alt = 'Диаграмма SVG';
      image.src = source;
      figure.after(previewPanel('Диаграмма', image));
    }
  }
}

export function renderMessage(markdown: string): string {
  const content = document.createElement('div');
  content.className = 'message-content';

  const rendered = marked.parse(markdown, { async: false, gfm: true });
  content.append(DOMPurify.sanitize(rendered, {
    ALLOWED_TAGS: markdownTags,
    ALLOWED_ATTR: ['alt', 'title', 'src', 'href', 'class', 'start', 'align', 'type', 'checked', 'disabled'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  }));

  for (const element of Array.from(content.querySelectorAll('[class]:not(pre > code)'))) element.removeAttribute('class');
  for (const link of Array.from(content.querySelectorAll('a'))) {
    const destination = link.getAttribute('href')?.trim() ?? '';
    if (!/^(?:https?:\/\/|mailto:)/i.test(destination)) {
      link.removeAttribute('href');
      continue;
    }
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  for (const image of Array.from(content.querySelectorAll('img'))) decorateImage(image, true);
  for (const input of Array.from(content.querySelectorAll('input'))) {
    if (input.type === 'checkbox') {
      input.disabled = true;
      input.setAttribute('aria-label', input.checked ? 'Выполнено' : 'Не выполнено');
    } else {
      input.remove();
    }
  }

  for (const table of Array.from(content.querySelectorAll('table'))) {
    const wrapper = document.createElement('div');
    wrapper.className = 'message-table';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', 'Таблица');
    table.replaceWith(wrapper);
    wrapper.append(table);
  }

  decorateCode(content);
  return content.outerHTML;
}
