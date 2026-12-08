export interface Health {
  status: 'ok';
}

export interface Category {
  id: string;
  name: string;
}

export interface Agent {
  id: string;
  name: string;
  categoryId: string;
  status: 'unconfigured';
}

export type Connection =
  | { id: string; name: string; kind: 'local'; status: 'available'; host?: never }
  | { id: string; name: string; kind: 'ssh'; status: 'unconfigured'; host: string };

export interface Chat {
  id: string;
  title: string;
  agentId: string;
  connectionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  chatId: string;
  role: 'user';
  content: string;
  createdAt: string;
}

export interface Capabilities {
  chatPersistence: true;
  agentRuns: false;
  ssh: false;
  voice: false;
}

export interface Bootstrap {
  agents: Agent[];
  categories: Category[];
  connections: Connection[];
  chats: Chat[];
  capabilities: Capabilities;
}

export type CreateChat = Pick<Chat, 'title' | 'agentId' | 'connectionId'>;
export type UpdateChat = Partial<CreateChat>;
export type CreateMessage = Pick<Message, 'content'>;
export type CreateConnection = { name: string; host: string };

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
