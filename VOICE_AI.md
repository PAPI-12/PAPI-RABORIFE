# The AI counterpart

The voice and text conversation in the About page.

## Switch it on

1. At platform.openai.com, create a project for this site, add billing, set a **monthly budget limit**, and create an API key.
2. In Vercel: Project → Settings → Environment Variables → add `OPENAI_API_KEY`. Do **not** prefix it with `VITE_`; that would publish it.
3. Redeploy. Until then the section shows and says it is not switched on yet.

Locally, put `OPENAI_API_KEY=...` in `.env.local` (git-ignored) and run `npm run dev:frontend`. Browsers only allow the microphone on `https://` or `localhost`.

## Teach it

Everything it knows and how it behaves is in `api/_lib/persona.js`. Anything not written there, it is told to say it does not know.

## Settings (all optional)

| Variable | Default | |
| --- | --- | --- |
| `OPENAI_REALTIME_MODEL` | `gpt-realtime-2.1` | `gpt-realtime-2.1-mini` costs less |
| `OPENAI_REALTIME_VOICE` | `cedar` | `marin` is the other recommended voice |
| `OPENAI_TEXT_MODEL` | `gpt-6-luna` | Typed conversation |
| `OPENAI_TRANSCRIBE_MODEL` | `gpt-transcribe` | The visitor's side of the transcript |
| `VOICE_SESSIONS_PER_VISITOR` / `CHAT_MESSAGES_PER_VISITOR` | 6 / 40 | Per 10 minutes |
| `VOICE_SESSIONS_PER_DAY` / `CHAT_MESSAGES_PER_DAY` | 150 / 2000 | Per server instance |
| `COUNTERPART_ORIGINS` | none | Extra allowed origins, comma separated |

## How it works

- `api/voice-session.js` exchanges the key for a credential that lasts one minute. The browser uses it to open a WebRTC call directly with OpenAI, so audio never touches this site.
- `api/chat.js` streams typed replies, with `store: false`.
- `src/components/counterpart/` is the interface. `LightFace.tsx` is the face; its mouth follows the sound of the reply. Only the invitation and face load with the page.
- The page ends a call after 75 seconds of silence or 10 minutes. Someone who rewrites the page's code can get round that, and can change the settings of their own session, which is why the OpenAI budget limit matters.
