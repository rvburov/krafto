import type { ApiError, Bootstrap, Chat, Connection, CreateChat, CreateConnection, Message, UpdateChat } from '@krafto/contracts';

import { vscodeBridge, webviewRequest } from './vscode';

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  if (vscodeBridge) return webviewRequest<T>(path, method, body);

  let response: Response;
  try {
    response = await fetch(new URL(`api/${path}`, document.baseURI), {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
  } catch {
    throw new Error('Сервис Krafto недоступен. Проверьте подключение и повторите попытку.');
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ApiError | null;
    throw new Error(payload?.error?.message || `Сервис Krafto вернул ошибку ${response.status}.`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const chatPath = (id: string) => `chats/${encodeURIComponent(id)}`;

export const api = {
  bootstrap: () => request<Bootstrap>('bootstrap'),
  createChat: (data: CreateChat) => request<Chat>('chats', 'POST', data),
  updateChat: (id: string, data: UpdateChat) => request<Chat>(chatPath(id), 'PATCH', data),
  deleteChat: (id: string) => request<void>(chatPath(id), 'DELETE'),
  messages: (id: string) => request<Message[]>(`${chatPath(id)}/messages`),
  sendMessage: (id: string, content: string) => request<Message>(`${chatPath(id)}/messages`, 'POST', { content }),
  createConnection: (data: CreateConnection) => request<Connection>('connections', 'POST', data)
};
