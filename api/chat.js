import { baseUrl, json, refuse, safetyId, upstreamFailed } from './_lib/guard.js';
import { textInstructions } from './_lib/persona.js';

const MAX_TURNS = 24;
const MAX_VISITOR = 1000;
const MAX_REPLY = 4000;
const MAX_BODY = 64_000;

/** The conversation so far, or null if it is not one. */
const read = async (request) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  let turns;
  try { turns = JSON.parse(raw)?.turns; } catch { return null; }
  if (!Array.isArray(turns) || !turns.length) return null;
  const input = [];
  for (const turn of turns.slice(-MAX_TURNS)) {
    const text = typeof turn?.text === 'string' ? turn.text.trim() : '';
    if (!text) continue;
    if (turn.who === 'visitor') {
      if (text.length > MAX_VISITOR) return null;
      input.push({ role: 'user', content: text });
    } else if (turn.who === 'ai') input.push({ role: 'assistant', content: text.slice(0, MAX_REPLY) });
    else return null;
  }
  return input.at(-1)?.role === 'user' ? input : null;
};

/**
 * POST /api/chat: the same counterpart, in writing.
 *
 * Answers as lines of JSON while it thinks: {"delta":"..."} as many times as
 * needed, then {"done":true} or {"error":"..."}. Nothing is stored, here or in
 * OpenAI's response history.
 */
export async function POST(request) {
  const refused = refuse(request, 'chat');
  if (refused) return refused;
  const input = await read(request);
  if (!input) return json(400, { error: 'invalid' });

  const stop = new AbortController();
  request.signal?.addEventListener('abort', () => stop.abort());
  const timer = setTimeout(() => stop.abort(), 45_000);

  let upstream;
  try {
    upstream = await fetch(`${baseUrl()}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_TEXT_MODEL || 'gpt-6-luna',
        instructions: textInstructions(),
        input,
        reasoning: { effort: 'low' },
        max_output_tokens: 1500,
        safety_identifier: safetyId(request),
        store: false,
        stream: true,
      }),
      signal: stop.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    console.error(`[counterpart] chat: ${error?.name || 'failed'}`);
    return json(502, { error: 'upstream' });
  }
  if (!upstream.ok || !upstream.body) { clearTimeout(timer); return upstreamFailed('chat', upstream); }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(out) {
      const send = (line) => out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      const decoder = new TextDecoder();
      let pending = '';
      let finished = false;
      try {
        for await (const chunk of upstream.body) {
          pending += decoder.decode(chunk, { stream: true });
          const lines = pending.split('\n');
          pending = lines.pop();
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            const event = JSON.parse(data);
            if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') send({ delta: event.delta });
            else if (event.type === 'response.completed' || event.type === 'response.incomplete') { finished = true; send({ done: true }); }
            else if (event.type === 'response.failed' || event.type === 'error') {
              finished = true;
              console.error(`[counterpart] chat: ${event.response?.error?.code || event.code || event.type}`);
              send({ error: 'upstream' });
            }
          }
        }
        if (!finished) send({ error: 'upstream' });
      } catch {
        // The visitor left, or the line dropped part way through.
        try { if (!finished) send({ error: 'upstream' }); } catch { /* already closed */ }
      } finally {
        clearTimeout(timer);
        try { out.close(); } catch { /* already closed */ }
      }
    },
    cancel() { stop.abort(); clearTimeout(timer); },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
  });
}
