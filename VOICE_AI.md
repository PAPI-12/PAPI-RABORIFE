# The AI counterpart

The conversation in the About page. It uses an open model on free Hugging Face hardware and the visitor's own browser for speech. No paid service, no AI API key.

```
visitor speaks -> browser SpeechRecognition -> text -> Hugging Face Space (Qwen, ZeroGPU) -> text, in pieces -> browser SpeechSynthesis
```

It takes turns; it is not live speech-to-speech. A visitor interrupts by pressing **Interrupt**, not by talking over it.

## Switch it on

You need a Hugging Face account that is over 30 days old with a verified email. No card.

1. At huggingface.co/settings/tokens, create a token of type **Write**. It is only used to upload.
2. In GitHub: this repository, Settings, Secrets and variables, Actions, **New repository secret**. Name `HF_TOKEN`, value the token. Never put it in a file or a chat.
3. In GitHub: Actions, **AI counterpart**, open the latest run, **Re-run all jobs**. It tests the model, creates the Space `papi-ai-counterpart` on ZeroGPU, uploads `space/` and talks to the live result. The log ends with the Space's name.
4. In Vercel: Settings, Environment Variables, add `VITE_COUNTERPART_SPACE` = `your-hf-username/papi-ai-counterpart` (Preview first, then Production). It is an address, not a secret. Redeploy.

By hand instead of steps 1 to 3: create a Space on huggingface.co (Gradio, **ZeroGPU**, Public) and upload everything inside `space/`.

## Teach it

Everything it knows is in `space/knowledge/`, one file per subject. **To add a project**, copy `space/knowledge/projects/_template.md`, rename it and fill it in. Push, and the Space updates itself. Only write what is true: it is told that anything missing is something it does not know. Character and rules are at the top of `space/counterpart.py`.

To link a new project from its answers, add a line to `PROJECTS` in `src/components/counterpart/Talk.tsx`.

## What free means

- **Each visitor gets about 2 minutes of GPU time a day** if not signed in to Hugging Face. It counts only the seconds the model works, but an answer is refused when under 15 seconds remain. The time belongs to the visitor, not to you: many visitors do not use up each other's. People behind one office or phone network can share an address, and so a quota.
- **When it runs out**, the page says so, says when it returns, and offers your email. Nothing is charged.
- **Queues.** Visitors who are not signed in have the lowest priority. The page says when it is waiting, and gives up after 90 seconds.
- **Sleep.** An unused Space goes to sleep. The next visitor wakes it, which can take a few minutes because the 8 GB model is fetched again: free Spaces have no lasting storage. The page says so. Open the page yourself before an important meeting.
- **No promise.** Hugging Face changed its free tier in 2026 and can again.
- **Public.** Anyone can read the Space's code and `knowledge/`, and can talk to it directly. Limits per address: 10 questions a minute, 80 a day.

`tools/space/deploy.py` only ever asks for ZeroGPU and stops if it is refused.

## Browsers

| | Talk | Type |
| --- | --- | --- |
| Chrome, Edge | yes | yes |
| Safari, iPhone | yes, if Siri or Dictation is on | yes |
| Firefox, some privacy browsers | no: it offers typing | yes |

The voice is whichever English one the visitor's device has, so it differs between devices. Browsers do not let a page listen to that voice, so the mouth follows the words being read, not the sound.

## Run it locally

`cd space && pip install gradio spaces -r requirements.txt && python app.py` (needs a good graphics card, or patience), then `VITE_COUNTERPART_SPACE=http://localhost:7860 npm run dev:frontend`.

Tests: `python tools/space/test_counterpart.py` (rules and limits), `python tools/space/ask.py <address>` (a real conversation, with traps), `npm run smoke`.
