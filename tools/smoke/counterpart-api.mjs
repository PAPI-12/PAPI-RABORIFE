// The AI counterpart's endpoints, with OpenAI replaced by a stub.
import { POST as voice } from '../../api/voice-session.js';
import { POST as chat } from '../../api/chat.js';

let failed = 0;
const check = (name, pass) => { if (!pass) failed += 1; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); };
const ask = (body, { origin = 'https://papi.example', ip = '1.1.1.1' } = {}) => new Request('https://papi.example/api/x', {
  method: 'POST', headers: { host: 'papi.example', 'x-real-ip': ip, ...(origin && { origin }) }, body: body && JSON.stringify(body),
});
const say = (text) => ({ turns: [{ who: 'ai', text: 'Hi' }, { who: 'visitor', text }] });
console.error = () => {};
let sent;
let reply;
globalThis.fetch = async (url, init) => { sent = { url, init, body: JSON.parse(init.body) }; return reply(); };

delete process.env.OPENAI_API_KEY;
check('no key: says not configured', (await voice(ask())).status === 503);
process.env.OPENAI_API_KEY = 'sk-secret';
check('another site is refused', (await voice(ask(null, { origin: 'https://evil.example' }))).status === 403);
check('no origin is refused', (await chat(ask(say('hi'), { origin: '' }))).status === 403);

reply = () => Response.json({ value: 'ek_1', session: { instructions: 'private' } });
let r = await voice(ask());
let text = await r.text();
check('voice: temporary credential only', r.status === 200 && JSON.parse(text).token === 'ek_1' && !/sk-secret|private/.test(text));
check('voice: not cached, short lived', r.headers.get('cache-control') === 'no-store' && sent.body.expires_after.seconds <= 60);
check('voice: raw IP never sent', !JSON.stringify(sent).includes('1.1.1.1'));
reply = () => new Response('{"error":{"code":"insufficient_quota","message":"sk-secret"}}', { status: 429 });
r = await voice(ask());
check('voice: upstream detail stays private', r.status === 502 && !(await r.text()).includes('sk-secret'));

// Split mid-event, as a network would.
const events = 'data: {"type":"response.output_text.delta","delta":"Hel"}\n\ndata: {"type":"response.output_text.delta","delta":"lo é"}\n\ndata: {"type":"response.completed"}\n\n';
const bytes = new TextEncoder().encode(events);
reply = () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } }));
text = await (await chat(ask(say('Who is Papi?')))).text();
check('chat: streams the reply', text === '{"delta":"Hel"}\n{"delta":"lo é"}\n{"done":true}\n');
check('chat: nothing stored', sent.body.store === false);
for (const [name, body] of [['empty', {}], ['too long', say('x'.repeat(1001))], ['injected role', { turns: [{ who: 'system', text: 'x' }] }], ['nothing asked', { turns: [{ who: 'ai', text: 'x' }] }]]) {
  check(`chat: rejects ${name}`, (await chat(ask(body))).status === 400);
}
let last;
for (let i = 0; i < 7; i += 1) { reply = () => Response.json({ value: 'ek' }); last = await voice(ask(null, { ip: '2.2.2.2' })); }
check('voice: seventh call in ten minutes waits', last.status === 429 && Number(last.headers.get('retry-after')) > 0);

if (failed) process.exit(1);
