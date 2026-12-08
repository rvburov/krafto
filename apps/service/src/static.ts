import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { allow, notFound } from './http.js';

const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2']
]);

async function existingPath(path: string) {
  try {
    return await realpath(path);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

async function fileInfo(root: string, path: string) {
  const actual = await existingPath(resolve(root, path));
  if (!actual) return;
  const within = relative(root, actual);
  if (!within || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) return;
  const info = await stat(actual);
  if (info.isFile()) return { path: actual, size: info.size };
}

export async function serveMobile(request: IncomingMessage, response: ServerResponse, directory: string, path: string) {
  allow(request, response, ['GET', 'HEAD']);
  const root = await existingPath(directory);
  if (!root) notFound('Сначала соберите мобильный интерфейс Krafto.');
  const direct = path !== '/' && await fileInfo(root, path.slice(1));
  const acceptsHtml = request.headers.accept?.includes('text/html') ?? false;
  const fallback = path === '/' || (!extname(path) && acceptsHtml);
  const file = direct || (fallback && await fileInfo(root, 'index.html'));
  if (!file) notFound('Страница не найдена.');

  response.writeHead(200, {
    'Content-Type': mimeTypes.get(extname(file.path).toLowerCase()) ?? 'application/octet-stream',
    'Content-Length': file.size,
    'Cache-Control': 'no-cache'
  });
  if (request.method === 'HEAD') {
    response.end();
  } else {
    await pipeline(createReadStream(file.path), response);
  }
}
