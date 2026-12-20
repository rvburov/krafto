type WebviewState = {
  route: { view: string; chatId: string | null };
  drafts: [string, string][];
};

type VSCodeApi = {
  getState(): WebviewState | undefined;
  setState(state: WebviewState): void;
  postMessage(message: object): void;
};

declare const acquireVsCodeApi: (() => VSCodeApi) | undefined;

export const vscodeBridge = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
const unavailable = 'Сервис Krafto недоступен. Проверьте подключение и повторите попытку.';
const pending = new Map<number, { resolve: (data: unknown) => void; reject: (cause: Error) => void; timer: number }>();
let nextRequest = 0;

if (vscodeBridge) {
  window.addEventListener('message', ({ data }) => {
    if (data?.type !== 'krafto.api.response' || !Number.isSafeInteger(data.id)) return;
    const request = pending.get(data.id);
    if (!request) return;
    window.clearTimeout(request.timer);
    pending.delete(data.id);
    if (data.ok === true) request.resolve(data.data);
    else request.reject(new Error(typeof data.error === 'string' ? data.error : unavailable));
  });
}

export function webviewRequest<T>(path: string, method: string, body?: object): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = ++nextRequest;
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error(unavailable));
    }, 15_000);
    pending.set(id, { resolve: data => resolve(data as T), reject, timer });
    vscodeBridge!.postMessage({ type: 'krafto.api.request', id, path, method, body });
  });
}
