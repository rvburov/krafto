import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Chat, Connection, Message } from '@krafto/contracts';

export type SshConnection = Extract<Connection, {kind: 'ssh'}>;

interface State {
  version: 1;
  chats: Chat[];
  messages: Message[];
  sshConnections: SshConnection[];
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasStrings(entry: unknown, fields: string[]): entry is Record<string, string> {
  return object(entry) && fields.every(field => typeof entry[field] === 'string');
}

function decodeState(json: string): State {
  const state: unknown = JSON.parse(json);
  if (!object(state) || state.version !== 1 ||
      !Array.isArray(state.chats) || !Array.isArray(state.messages) || !Array.isArray(state.sshConnections) ||
      !state.chats.every(chat => hasStrings(chat, ['id', 'title', 'agentId', 'connectionId', 'createdAt', 'updatedAt'])) ||
      !state.messages.every(message => hasStrings(message, ['id', 'chatId', 'content', 'createdAt']) && message.role === 'user') ||
      !state.sshConnections.every(connection => hasStrings(connection, ['id', 'name', 'host']) &&
        connection.kind === 'ssh' && connection.status === 'unconfigured')) {
    throw new Error('Unsupported Krafto data file format');
  }
  return state as unknown as State;
}

async function writeAtomic(path: string, state: State) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(JSON.stringify(state, null, 2) + '\n', 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

export async function openStore(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'state.json');
  let state: State;
  try {
    state = decodeState(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    state = { version: 1, chats: [], messages: [], sshConnections: [] };
  }

  // Changes are serialized; readers see only complete, persisted snapshots.
  let pending = Promise.resolve();
  return {
    read: (): Readonly<State> => state,
    update<T>(change: (draft: State) => T): Promise<T> {
      const result = pending.then(async () => {
        const draft = structuredClone(state);
        const value = change(draft);
        await writeAtomic(path, draft);
        state = draft;
        return value;
      });
      pending = result.then(() => {}, () => {});
      return result;
    }
  };
}
