import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import type { Application } from '@theia/core/shared/express';
import { ContainerModule, injectable } from '@theia/core/shared/inversify';

@injectable()
class KraftoGateway implements BackendApplicationContribution {
    configure(app: Application): void {
        const target = new URL(process.env.KRAFTO_SERVICE_URL || 'http://127.0.0.1:4317');
        if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password
            || target.pathname !== '/' || target.search || target.hash) {
            throw new Error('KRAFTO_SERVICE_URL must be an HTTP(S) origin without credentials or a path.');
        }
        const request = target.protocol === 'https:' ? httpsRequest : httpRequest;

        app.use('/krafto-gateway', (incoming, outgoing) => {
            const origin = incoming.headers.origin;
            const crossSite = ['cross-site', 'same-site'].includes(incoming.get('sec-fetch-site') ?? '');
            const readOnly = ['GET', 'HEAD'].includes(incoming.method);
            if ((!readOnly && crossSite) || (origin && !sameOriginHost(origin, incoming.headers.host, incoming.protocol))) {
                outgoing.status(403).json({ error: 'Запрос должен исходить из рабочей области Krafto.' });
                return;
            }
            if (!incoming.url.startsWith('/') || incoming.url.startsWith('//')) {
                outgoing.status(400).json({ error: 'Некорректный путь.' });
                return;
            }
            const headers: IncomingHttpHeaders = { ...incoming.headers, host: target.host };
            if (origin) {
                headers.origin = target.origin;
            }
            delete headers.referer;
            delete headers.cookie;
            delete headers.authorization;
            delete headers['x-theia-electron-token'];

            // Theia's filesystem contribution parses JSON before this route is reached.
            const parsedJson = !readOnly && incoming.readableEnded && incoming.is('application/json')
                ? JSON.stringify(incoming.body)
                : undefined;
            if (parsedJson !== undefined) {
                headers['content-length'] = String(Buffer.byteLength(parsedJson));
                delete headers['transfer-encoding'];
                delete headers['content-encoding'];
            }
            const upstream = request(target, {
                method: incoming.method,
                path: incoming.url,
                headers
            }, response => {
                const embeddingPolicy = "frame-ancestors 'self' file:";
                const policy = response.headers['content-security-policy'];
                const policies = policy ? [policy, embeddingPolicy].join(', ') : embeddingPolicy;
                outgoing.writeHead(response.statusCode ?? 502, {
                    ...response.headers,
                    'content-security-policy': policies
                });
                response.pipe(outgoing);
            });
            upstream.setTimeout(15_000, () => upstream.destroy(new Error('Krafto service timeout')));
            upstream.on('error', () => {
                if (!outgoing.headersSent) {
                    outgoing.status(502).json({ error: 'Сервис Krafto недоступен.' });
                } else {
                    outgoing.destroy();
                }
            });
            outgoing.once('close', () => {
                if (!outgoing.writableFinished) upstream.destroy();
            });
            if (parsedJson !== undefined) {
                upstream.end(parsedJson);
            } else {
                incoming.pipe(upstream);
            }
        });
    }
}

function sameOriginHost(origin: string, host: string | undefined, protocol: string): boolean {
    try {
        const url = new URL(origin);
        return url.protocol === protocol + ':' && url.host === host;
    } catch {
        return false;
    }
}

export default new ContainerModule(bind => {
    bind(BackendApplicationContribution).to(KraftoGateway).inSingletonScope();
});
