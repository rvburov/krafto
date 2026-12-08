import type { IncomingMessage, ServerResponse } from 'node:http';

const maxBodyBytes = 1024 * 1024;

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function invalid(message: string): never {
  throw new HttpError(400, 'invalid_request', message);
}

export function notFound(message: string): never {
  throw new HttpError(404, 'not_found', message);
}

export function allow(request: IncomingMessage, response: ServerResponse, methods: string[]) {
  if (!methods.includes(request.method ?? '')) {
    response.setHeader('Allow', methods.join(', '));
    throw new HttpError(405, 'method_not_allowed', 'Этот метод не поддерживается.');
  }
}

export function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  response.end(JSON.stringify(value));
}

export function requestPath(target: string | undefined) {
  const raw = target?.split('?', 1)[0];
  if (!raw?.startsWith('/') || /%(?:2f|5c)/i.test(raw)) invalid('Некорректный путь.');
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    invalid('Некорректный путь.');
  }
  if (/[\\\x00-\x1f\x7f]/.test(path) || path.includes('//') || path.split('/').some(segment => segment.startsWith('.'))) {
    invalid('Некорректный путь.');
  }
  return path;
}

function localHost(host: string | undefined): host is string {
  if (!host) return false;
  try {
    const url = new URL(`http://${host}`);
    return url.host.toLowerCase() === host.toLowerCase().replace(/:80$/, '') &&
      (url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname));
  } catch {
    return false;
  }
}

export function browserAccess(request: IncomingMessage, response: ServerResponse, origins: ReadonlySet<string>) {
  const { host, origin } = request.headers;
  if (!localHost(host)) throw new HttpError(403, 'host_denied', 'Сервис доступен через локальный адрес.');
  if (!origin) return;
  if (origin !== `http://${host}` && !origins.has(origin)) {
    throw new HttpError(403, 'origin_denied', 'Источник запроса не разрешён.');
  }
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Origin', origin);
}

export async function readObject(request: IncomingMessage, keys: string[]): Promise<Record<string, unknown>> {
  if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Ожидается Content-Type: application/json.');
  }
  const tooLarge = () => new HttpError(413, 'body_too_large', 'Размер JSON ограничен 1 МиБ.');
  if (Number(request.headers['content-length']) > maxBodyBytes) throw tooLarge();

  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBodyBytes) throw tooLarge();
    chunks.push(buffer);
  }

  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    invalid('Некорректный JSON.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid('Ожидается объект JSON.');
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).some(key => !keys.includes(key))) invalid('В запросе есть неподдерживаемые поля.');
  return fields;
}

export function stringField(fields: Record<string, unknown>, key: string, max: number) {
  const value = fields[key];
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    invalid(`Поле ${key} должно содержать от 1 до ${max} символов.`);
  }
  return value;
}
