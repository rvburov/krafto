import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { Agent, Bootstrap, Capabilities, Category, Chat, Connection, Health, Message, UpdateChat } from '@krafto/contracts';
import { allow, browserAccess, HttpError, invalid, json, notFound, readObject, requestPath, stringField } from './http.js';
import { serveMobile } from './static.js';
import { openStore, type SshConnection } from './store.js';

export interface ServiceOptions {
  dataDirectory: string;
  mobileDirectory: string;
  allowedOrigins?: readonly string[];
}

const categories: Category[] = [{ id: 'coding', name: 'Разработка' }];
const agents: Agent[] = [
  { id: 'codex', name: 'Codex', categoryId: 'coding', status: 'unconfigured' },
  { id: 'claude-code', name: 'Claude Code', categoryId: 'coding', status: 'unconfigured' }
];
const local: Connection = { id: 'local', name: 'Этот компьютер', kind: 'local', status: 'available' };
const capabilities: Capabilities = { chatPersistence: true, agentRuns: false, ssh: false, voice: false };

function currentChat(entries: Chat[], id: string) {
  const entry = entries.find(chat => chat.id === id);
  if (!entry) notFound('Чат не найден.');
  return entry;
}

function validateRouting(fields: UpdateChat, connections: SshConnection[]) {
  if (fields.agentId && !agents.some(agent => agent.id === fields.agentId)) invalid('Агент не найден.');
  if (fields.connectionId && fields.connectionId !== local.id &&
      !connections.some(connection => connection.id === fields.connectionId)) {
    invalid('Подключение не найдено.');
  }
}

function orderedChats(chats: Chat[]) {
  return [...chats].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

function permit(request: IncomingMessage, response: ServerResponse, methods: string[]) {
  if (request.method !== 'OPTIONS') {
    allow(request, response, methods);
    return true;
  }
  const requestedMethod = request.headers['access-control-request-method'];
  if (requestedMethod && !methods.includes(requestedMethod)) {
    throw new HttpError(405, 'method_not_allowed', 'Этот метод не поддерживается.');
  }
  response.writeHead(204, {
    'Access-Control-Allow-Methods': methods.join(', '),
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'
  });
  response.end();
  return false;
}

function sshHost(value: string) {
  const host = value.trim();
  const labels = host.split('.');
  const dns = labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  if (!isIP(host) && !dns) invalid('Укажите имя хоста или IP-адрес без логина, порта и пароля.');
  return host;
}

export async function createKraftoServer(options: ServiceOptions) {
  const store = await openStore(options.dataDirectory);
  const origins = new Set(options.allowedOrigins ?? []);

  async function handle(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    browserAccess(request, response, origins);
    const path = requestPath(request.url);

    if (path === '/api/health') {
      if (!permit(request, response, ['GET'])) return;
      const health: Health = { status: 'ok' };
      json(response, 200, health);
      return;
    }

    if (path === '/api/bootstrap') {
      if (!permit(request, response, ['GET'])) return;
      const state = store.read();
      const bootstrap: Bootstrap = {
        agents, categories, connections: [local, ...state.sshConnections],
        chats: orderedChats(state.chats), capabilities
      };
      json(response, 200, bootstrap);
      return;
    }

    if (path === '/api/capabilities') {
      if (!permit(request, response, ['GET'])) return;
      json(response, 200, capabilities);
      return;
    }

    if (path === '/api/connections') {
      if (!permit(request, response, ['GET', 'POST'])) return;
      if (request.method === 'GET') {
        json(response, 200, [local, ...store.read().sshConnections]);
        return;
      }
      const fields = await readObject(request, ['name', 'host']);
      const connection: SshConnection = {
        id: randomUUID(), name: stringField(fields, 'name', 160).trim(),
        host: sshHost(stringField(fields, 'host', 253)), kind: 'ssh', status: 'unconfigured'
      };
      await store.update(state => state.sshConnections.push(connection));
      json(response, 201, connection);
      return;
    }

    if (path === '/api/chats') {
      if (!permit(request, response, ['GET', 'POST'])) return;
      if (request.method === 'GET') {
        json(response, 200, orderedChats(store.read().chats));
        return;
      }
      const fields = await readObject(request, ['title', 'agentId', 'connectionId']);
      const timestamp = new Date().toISOString();
      const chat: Chat = {
        id: randomUUID(),
        title: stringField(fields, 'title', 160).trim(),
        agentId: stringField(fields, 'agentId', 64),
        connectionId: stringField(fields, 'connectionId', 64),
        createdAt: timestamp, updatedAt: timestamp
      };
      await store.update(state => {
        validateRouting(chat, state.sshConnections);
        state.chats.unshift(chat);
      });
      json(response, 201, chat);
      return;
    }

    const chatId = path.match(/^\/api\/chats\/([^/]+)$/)?.[1];
    if (chatId) {
      if (!permit(request, response, ['GET', 'PATCH', 'DELETE'])) return;
      if (request.method === 'GET') {
        json(response, 200, currentChat(store.read().chats, chatId));
        return;
      }
      if (request.method === 'DELETE') {
        await store.update(state => {
          currentChat(state.chats, chatId);
          state.chats = state.chats.filter(chat => chat.id !== chatId);
          state.messages = state.messages.filter(message => message.chatId !== chatId);
        });
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
        return;
      }
      const fields = await readObject(request, ['title', 'agentId', 'connectionId']);
      if (!Object.keys(fields).length) invalid('Укажите поля чата, которые нужно изменить.');
      const changes: UpdateChat = {};
      if ('title' in fields) changes.title = stringField(fields, 'title', 160).trim();
      if ('agentId' in fields) changes.agentId = stringField(fields, 'agentId', 64);
      if ('connectionId' in fields) changes.connectionId = stringField(fields, 'connectionId', 64);
      const chat = await store.update(state => {
        const current = currentChat(state.chats, chatId);
        validateRouting(changes, state.sshConnections);
        Object.assign(current, changes, { updatedAt: new Date().toISOString() });
        return current;
      });
      json(response, 200, chat);
      return;
    }

    const messageChatId = path.match(/^\/api\/chats\/([^/]+)\/messages$/)?.[1];
    if (messageChatId) {
      if (!permit(request, response, ['GET', 'POST'])) return;
      if (request.method === 'GET') {
        const state = store.read();
        currentChat(state.chats, messageChatId);
        json(response, 200, state.messages.filter(message => message.chatId === messageChatId));
        return;
      }
      const fields = await readObject(request, ['content']);
      const content = stringField(fields, 'content', 100_000);
      const message = await store.update(state => {
        const chat = currentChat(state.chats, messageChatId);
        const createdAt = new Date().toISOString();
        const entry: Message = { id: randomUUID(), chatId: messageChatId, role: 'user', content, createdAt };
        chat.updatedAt = createdAt;
        state.messages.push(entry);
        return entry;
      });
      json(response, 201, message);
      return;
    }

    if (path === '/api' || path.startsWith('/api/')) notFound('Маршрут API не найден.');
    await serveMobile(request, response, options.mobileDirectory, path);
  }

  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (request, response) => {
    void handle(request, response).catch((error: unknown) => {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      if (error instanceof HttpError) {
        if (error.status === 413) response.setHeader('Connection', 'close');
        json(response, error.status, { error: { code: error.code, message: error.message } });
      } else {
        console.error(error);
        json(response, 500, { error: { code: 'internal_error', message: 'Ошибка сервиса Krafto.' } });
      }
      request.resume();
    });
  });
}
