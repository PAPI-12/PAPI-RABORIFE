import { createHmac } from 'node:crypto';

/** What every endpoint here needs: who is asking, how often, and plain answers. */

export const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });

export const baseUrl = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

const visitor = (request) =>
  // Vercel sets these itself and overwrites anything a client sends.
  request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

/** Stable per visitor, and meaningless to anyone without the key. */
export const safetyId = (request) =>
  createHmac('sha256', process.env.OPENAI_API_KEY || '').update(visitor(request)).digest('hex').slice(0, 40);

/** Only this site's own pages may spend this site's key. */
const sameSite = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const extra = (process.env.COUNTERPART_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    return new URL(origin).host === (request.headers.get('x-forwarded-host') || request.headers.get('host'));
  } catch {
    return false;
  }
};

const number = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const DAY = 86_400_000;
const windows = new Map();
const spend = (key, limit, ms) => {
  const now = Date.now();
  if (windows.size > 5000) for (const [k, w] of windows) if (w.ends <= now) windows.delete(k);
  let w = windows.get(key);
  if (!w || w.ends <= now) windows.set(key, (w = { count: 0, ends: now + ms }));
  w.count += 1;
  return w.count > limit ? Math.ceil((w.ends - now) / 1000) : 0;
};

/**
 * A Response if the request must be refused, otherwise null.
 *
 * The counters live in this server instance's memory: enough to stop one
 * visitor hammering the endpoint, not a budget. The budget is the monthly
 * limit set on the OpenAI project (see VOICE_AI.md).
 */
export const refuse = (request, kind) => {
  if (!sameSite(request)) return json(403, { error: 'forbidden' });
  if (!process.env.OPENAI_API_KEY) return json(503, { error: 'not_configured' });
  const [each, all] = kind === 'voice'
    ? [number('VOICE_SESSIONS_PER_VISITOR', 6), number('VOICE_SESSIONS_PER_DAY', 150)]
    : [number('CHAT_MESSAGES_PER_VISITOR', 40), number('CHAT_MESSAGES_PER_DAY', 2000)];
  const wait = spend(`${kind}:${visitor(request)}`, each, 600_000) || spend(`${kind}:all`, all, DAY);
  return wait ? json(429, { error: 'busy' }, { 'Retry-After': String(wait) }) : null;
};

/** Tell the log what went wrong upstream; never tell the visitor, never log content. */
export const upstreamFailed = async (where, response) => {
  let code = '';
  try { code = (await response.json())?.error?.code || ''; } catch { /* not JSON */ }
  console.error(`[counterpart] ${where}: OpenAI answered ${response.status} ${code}`);
  return json(502, { error: response.status === 429 ? 'busy' : 'upstream' });
};
