import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { Connect, Plugin } from 'vite';

/**
 * Runs the Vercel functions in api/ under `vite` and `vite preview`, so the
 * AI counterpart works locally exactly as deployed. Every other /api path
 * still goes to the Python service.
 */
const ROUTES = ['voice-session', 'chat'];

const handler = (root: string): Connect.NextHandleFunction => async (req: IncomingMessage, res: ServerResponse, next) => {
  const route = ROUTES.find((r) => req.url?.split('?')[0] === `/api/${r}`);
  if (!route) return next();
  const gone = new AbortController();
  res.on('close', () => gone.abort());
  try {
    const module = await import(pathToFileURL(path.join(root, 'api', `${route}.js`)).href);
    const handle = module[req.method ?? ''] as ((r: Request) => Promise<Response>) | undefined;
    if (!handle) { res.statusCode = 405; res.end(); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, String(v));
    headers.set('x-real-ip', req.socket.remoteAddress ?? 'local');
    const response = await handle(new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
      method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, signal: gone.signal,
    }));
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    if (!response.body) { res.end(); return; }
    Readable.fromWeb(response.body as never).on('error', () => res.end()).pipe(res);
  } catch (error) {
    next(error);
  }
};

export const devApi = (env: Record<string, string>): Plugin => ({
  name: 'counterpart-dev-api',
  configureServer(server) {
    // Server-side only: these never reach `import.meta.env`.
    for (const [k, v] of Object.entries(env)) if (/^(OPENAI|COUNTERPART|VOICE_|CHAT_)/.test(k)) process.env[k] ??= v;
    server.middlewares.use(handler(server.config.root));
  },
  configurePreviewServer(server) {
    for (const [k, v] of Object.entries(env)) if (/^(OPENAI|COUNTERPART|VOICE_|CHAT_)/.test(k)) process.env[k] ??= v;
    server.middlewares.use(handler(server.config.root));
  },
});
