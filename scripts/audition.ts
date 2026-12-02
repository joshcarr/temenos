// The M2 audition: voice the same Plates with several models, blind.
//
//   npm run audition -- --dry                   print the prompts for the first Plate, call nothing
//   npm run audition -- --plates 8 --models anthropic/claude-sonnet-5.5,openai/gpt-6.1
//
// Plates are composed by the offline engine from your chart (birth.local.json,
// gitignored; add "home": "<IANA zone>" if you don't live in America/Los_Angeles),
// after simulating four weeks of your real rhythm (Yesterday's Dusk, then Dawn)
// so the decks and the recent-prompt list look like they will on the phone.
// Calls go through OpenRouter. The key comes from OPENROUTER_API_KEY or, in a
// cloud session, is added by the network proxy. Results go to audition/*.local.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { castChart } from '../src/astro/ephemeris';
import { localParts, localToUtc } from '../src/astro/time';
import { composePlate } from '../src/plate/compose';
import type { Plate, Session } from '../src/plate/types';
import { VOICED_SCHEMA, systemPrompt, userPrompt } from '../src/voice/prompt';
import { checkVoiced, parseVoiced } from '../src/voice/validate';
import { loadLibrary } from '../tests/helpers/library';

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const DRY = process.argv.includes('--dry');
const COUNT = Number(arg('plates', '8'));
const MODELS = (arg('models') ?? '').split(',').filter(Boolean);
const OUT = arg('out', 'audition/round1.local.json')!;
const SEED_DAYS = 28;

const lib = loadLibrary();
const birth = JSON.parse(readFileSync('birth.local.json', 'utf8'));
const zone: string = birth.home ?? 'America/Los_Angeles';
const [by, bm, bd] = birth.date.split('-').map(Number);
const [bh, bmin] = birth.time.split(':').map(Number);
const natal = await castChart(localToUtc({ year: by, month: bm, day: bd, hour: bh, minute: bmin }, birth.zone, birth.offsetMinutes), { lat: birth.lat, lon: birth.lon });

const addDays = (k: string, n: number) => new Date(Date.parse(`${k}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const localAt = (k: string, hour: number, minute = 0) => {
  const [y, m, d] = k.split('-').map(Number);
  return localToUtc({ year: y, month: m, day: d, hour, minute }, zone);
};

/** Draw a Plate the way the app does, as if at 7am on `day`. */
async function draw(day: string, session: Session, history: Plate[]): Promise<Plate> {
  const dateKey = session === 'yesterdays-dusk' ? addDays(day, -1) : day;
  const skyAt = session === 'yesterdays-dusk' ? localAt(dateKey, 21) : localAt(day, 7, 5);
  const plate = composePlate({
    lib, sky: await castChart(skyAt), natal, dateKey, weekday: localParts(skyAt, zone).weekday,
    session, redraws: 0, history, settings: { lens: 'auto', voice: 'auto' },
  });
  return { ...plate, drawnAt: (session === 'yesterdays-dusk' ? localAt(day, 7) : localAt(day, 7, 5)).toISOString() };
}

// Four weeks of history, then the Plates you'd draw over the next month. The
// audition takes one per voice, starting with the voices you named, each with a
// different figure, and spreads the lenses evenly across them.
const VOICE_ORDER = ['mountain-hand', 'nun-at-the-sea', 'tavern-mystic', 'howler', 'old-man-at-the-lake', 'grief-walker', 'mythographer', 'pond-walker', 'fairy-tale-reader', 'engraver'];
const LENS_ORDER = ['synchronicity', 'imaginal', 'trickster'] as const;
const today = new Date().toISOString().slice(0, 10);
const history: Plate[] = [];
const candidates: { plate: Plate; history: Plate[] }[] = [];
for (let day = addDays(today, -SEED_DAYS); day < addDays(today, 30); day = addDays(day, 1)) {
  for (const session of ['yesterdays-dusk', 'dawn'] as const) {
    const plate = await draw(day, session, history);
    if (day >= today && !plate.fallow) candidates.push({ plate, history: [...history] });
    history.push(plate);
  }
}
const chosen: { plate: Plate; history: Plate[] }[] = [];
for (const [i, voice] of VOICE_ORDER.entries()) {
  // Alternate Dawn and Yesterday's Dusk, the two you actually draw.
  const fits = (c: (typeof candidates)[number]) => c.plate.voice === voice && !chosen.some((x) => x.plate.figure === c.plate.figure);
  const want = i % 2 ? 'yesterdays-dusk' : 'dawn';
  const c = candidates.find((c) => fits(c) && c.plate.session === want) ?? candidates.find(fits);
  if (c && chosen.length < COUNT) chosen.push(c);
}
chosen.sort((a, b) => (a.plate.drawnAt < b.plate.drawnAt ? -1 : 1));
chosen.forEach((c, i) => {
  // Voiced, the lens is the lens deck's to choose (the offline reading no longer decides it).
  c.plate = { ...c.plate, lens: LENS_ORDER[i % 3] };
});
// The last voice in the order gets a fallow Plate, to see how each model handles a reading on its own.
const fallow = chosen.find((c) => c.plate.voice === VOICE_ORDER[Math.min(COUNT, VOICE_ORDER.length) - 1]) ?? chosen.at(-1)!;
fallow.plate = { ...fallow.plate, fallow: 'one-prompt', prompts: fallow.plate.prompts.filter((p) => p.kind === 'figure') };

const system = systemPrompt(lib);
const jobs = chosen.map(({ plate, history }) => ({ plate, history, user: userPrompt({ plate, lib, natal, history }) }));

if (DRY) {
  console.log(system, '\n\n=====\n\n', jobs[0].user);
  console.log(`\n${jobs.length} Plates:`, jobs.map((j) => `${j.plate.id} ${j.plate.figure}/${j.plate.voice}/${j.plate.lens}${j.plate.fallow ? ' fallow' : ''}`));
  console.log(`about ${Math.round(system.length / 4)} + ${Math.round(jobs[0].user.length / 4)} input tokens per call`);
  process.exit(0);
}
if (!MODELS.length) throw new Error('Name the models: --models a,b,c (OpenRouter ids)');

interface Result { model: string; plate: string; ok: boolean; problems: string[]; ms: number; cost?: number; text?: string; voiced?: ReturnType<typeof parseVoiced>; error?: string }

async function call(model: string, user: string): Promise<{ text: string; cost?: number }> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? 'added-by-proxy'}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_schema', json_schema: { name: 'plate', strict: true, schema: VOICED_SCHEMA } },
      max_tokens: 4000,
      usage: { include: true },
      // Only providers that don't keep or train on prompts.
      provider: { data_collection: 'deny', require_parameters: false },
    }),
  });
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(`${res.status} ${JSON.stringify(body.error ?? body).slice(0, 300)}`);
  return { text: body.choices?.[0]?.message?.content ?? '', cost: body.usage?.cost };
}

async function run(model: string, job: (typeof jobs)[number]): Promise<Result> {
  const t0 = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      const { text, cost } = await call(model, job.user);
      const voiced = parseVoiced(text);
      const myth = job.plate.myth ? lib.myths[job.plate.myth] : undefined;
      const problems = voiced ? checkVoiced(voiced, job.plate, myth, job.history) : ['reply is not the JSON asked for'];
      return { model, plate: job.plate.id, ok: !problems.length, problems, ms: Date.now() - t0, cost, text, voiced };
    } catch (e) {
      if (attempt < 2) { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
      return { model, plate: job.plate.id, ok: false, problems: ['call failed'], ms: Date.now() - t0, error: (e as Error).message };
    }
  }
}

// --only-failed keeps the readings already in OUT and runs just the ones that failed.
const previous: Result[] = process.argv.includes('--only-failed') && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).results : [];
const done = (m: string, id: string) => previous.some((r) => r.ok && r.model === m && r.plate === id);
const tasks = MODELS.flatMap((m) => jobs.filter((j) => !done(m, j.plate.id)).map((j) => () => run(m, j)));
const results: Result[] = previous.filter((r) => done(r.model, r.plate));
// OpenRouter reserves credit for every call in flight, so a few at a time.
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let t = tasks.shift(); t; t = tasks.shift()) {
    const r = await t();
    results.push(r);
    console.log(`${r.ok ? 'ok ' : 'NO '} ${r.model.padEnd(36)} ${r.plate.padEnd(28)} ${(r.ms / 1000).toFixed(1)}s ${r.cost ? `$${r.cost.toFixed(4)}` : ''} ${r.problems.join('; ')} ${r.error ?? ''}`);
  }
}));

mkdirSync('audition', { recursive: true });
writeFileSync(OUT, JSON.stringify({
  at: new Date().toISOString(),
  system,
  plates: jobs.map(({ plate, user }) => ({
    ...plate,
    user,
    mythTitle: plate.myth && lib.myths[plate.myth]?.title,
    voiceName: lib.voices[plate.voice].name,
    figureName: lib.figures[plate.figure].name,
  })),
  results,
}, null, 1));

console.log('\nmodel, passed checks, median seconds, total cost');
for (const m of MODELS) {
  const rs = results.filter((r) => r.model === m);
  const ms = rs.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rs.length / 2)];
  const cost = rs.reduce((s, r) => s + (r.cost ?? 0), 0);
  console.log(`${m.padEnd(36)} ${rs.filter((r) => r.ok).length}/${rs.length}  ${(ms / 1000).toFixed(1)}s  $${cost.toFixed(3)}`);
}
console.log(`\nWrote ${OUT}`);
