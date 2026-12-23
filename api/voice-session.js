import { baseUrl, json, refuse, safetyId, upstreamFailed } from './_lib/guard.js';
import { KEYWORDS, voiceInstructions } from './_lib/persona.js';

/**
 * POST /api/voice-session: a temporary credential for one voice conversation.
 *
 * The browser talks to OpenAI directly over WebRTC, so the audio never passes
 * through this site. It does so with this short-lived secret; the real key
 * stays here. The secret lives for a minute because it can open sessions
 * until it expires, and the browser uses it within a second or two.
 */
export async function POST(request) {
  const refused = refuse(request, 'voice');
  if (refused) return refused;

  let response;
  try {
    response = await fetch(`${baseUrl()}/realtime/client_secrets`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
        'OpenAI-Safety-Identifier': safetyId(request),
      },
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: 60 },
        session: {
          type: 'realtime',
          model: process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1',
          instructions: voiceInstructions(),
          output_modalities: ['audio'],
          max_output_tokens: 2000,
          audio: {
            input: {
              noise_reduction: { type: 'far_field' },
              transcription: { model: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-transcribe', keywords: KEYWORDS },
              // Waits for a finished thought, not just a silence, and lets
              // the visitor cut in at any time.
              turn_detection: { type: 'semantic_vad', eagerness: 'auto', create_response: true, interrupt_response: true },
            },
            output: { voice: process.env.OPENAI_REALTIME_VOICE || 'cedar' },
          },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error(`[counterpart] voice: ${error?.name || 'failed'}`);
    return json(502, { error: 'upstream' });
  }
  if (!response.ok) return upstreamFailed('voice', response);

  const secret = await response.json().catch(() => null);
  if (typeof secret?.value !== 'string') return json(502, { error: 'upstream' });
  return json(200, { token: secret.value, url: `${baseUrl()}/realtime/calls` });
}
