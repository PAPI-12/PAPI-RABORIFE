// The counterpart's words on their way to being spoken, and trouble on its way to being explained.
import { build } from 'esbuild';

const load = async (file) => {
  const { outputFiles } = await build({ entryPoints: [file], bundle: true, format: 'esm', write: false, external: ['@gradio/client'], define: { 'import.meta.env.VITE_COUNTERPART_SPACE': '"a/b"' } });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};
const { takeSentences, pickVoice } = await load('src/components/counterpart/speech.ts');
const { problemIn } = await load('src/components/counterpart/space.ts');

let failed = 0;
const check = (name, got, want) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  if (!pass) failed += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `: ${JSON.stringify(got)}`}`);
};

check('waits for a whole sentence', takeSentences('He is a des', 0, false), { said: [], to: 0 });
check('says it once it is whole', takeSentences('He is a designer. He li', 0, false), { said: ['He is a designer.'], to: 18 });
check('says the rest at the end', takeSentences('He is a designer. He lives in Joburg', 18, true).said, ['He lives in Joburg']);
check('keeps numbers together', takeSentences('It scored 4.8 out of 5. Good', 0, true).said, ['It scored 4.8 out of 5.', 'Good']);
check('ignores bare punctuation', takeSentences('... ', 0, true).said, []);
const long = takeSentences(`${'Research and testing, '.repeat(20)}done.`, 0, true).said;
check('splits what Chrome would cut off', long.length > 2 && long.every((s) => s.length <= 181), true);
let streamed = [];
let at = 0;
const whole = 'Papi is a designer in Johannesburg. He works at Bald Agency! What else would you like to know?';
for (let i = 1; i <= whole.length; i += 3) { const r = takeSentences(whole.slice(0, i), at, false); streamed.push(...r.said); at = r.to; }
streamed.push(...takeSentences(whole, at, true).said);
check('nothing lost or said twice while streaming', streamed.join(' '), whole);

const v = (name, lang) => ({ name, lang });
check('prefers a South African man', pickVoice([v('Google US English', 'en-US'), v('Microsoft Luke Online (Natural)', 'en-ZA'), v('Samantha', 'en-US')])?.name, 'Microsoft Luke Online (Natural)');
check('never a novelty voice', pickVoice([v('Zarvox', 'en-US'), v('Samantha', 'en-US')])?.name, 'Samantha');
check('no English voice is allowed for', pickVoice([v('Anna', 'de-DE')]), null);

const say = (m) => { const e = problemIn(m); return [e.problem, e.back ?? null]; };
check('quota, with its reset time', say('You have exceeded your free ZeroGPU quota (15s requested vs. 3s left). Try again in 2:13:00'), ['quota', 'in about 3 hours']);
check('quota, soon', say('You have exceeded your GPU quota. Try again in 0:13:00'), ['quota', 'within the hour']);
check('no GPU free', say('No GPU was available after 60s'), ['busy', null]);
check('asking too fast', say('SLOW_DOWN'), ['busy', null]);
check('a dropped line', say('connection'), ['offline', null]);
check('anything else', say('CUDA error'), ['failed', null]);
console.log(`TOTAL ERRORS: ${failed}`);
process.exit(failed ? 1 : 0);
