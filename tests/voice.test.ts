import { describe, expect, it } from 'vitest';
import { castChart } from '../src/astro/ephemeris';
import { localParts, localToUtc } from '../src/astro/time';
import { composePlate } from '../src/plate/compose';
import { answerLanded } from '../src/plate/landed';
import type { Plate } from '../src/plate/types';
import { landedSummary, systemPrompt, userPrompt } from '../src/voice/prompt';
import { applyVoiced, checkVoiced, mentionsMyth, parseVoiced } from '../src/voice/validate';
import { loadLibrary } from './helpers/library';

const lib = loadLibrary();
// A made-up natal chart; real birth data never lives in the repo.
const natalP = castChart(localToUtc({ year: 1980, month: 3, day: 14, hour: 6, minute: 45 }, 'Europe/London'), { lat: 51.5074, lon: -0.1278 });
const HOME = 'America/Los_Angeles';

async function draw(dateKey: string, history: Plate[] = []) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = localToUtc({ year: y, month: m, day: d, hour: 7, minute: 0 }, HOME);
  const p = composePlate({
    lib, sky: await castChart(utc), natal: await natalP, dateKey, weekday: localParts(utc, HOME).weekday,
    session: 'dawn', redraws: 0, history, settings: { lens: 'auto', voice: 'auto' },
  });
  return { ...p, drawnAt: utc.toISOString(), fallow: false as const };
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('the voicing prompt', () => {
  it('keeps the system prompt the same for every Plate, so it can be cached', () => {
    const s = systemPrompt(lib);
    expect(s).toBe(systemPrompt(lib));
    expect(s).toContain('Never predict events');
    expect(s).toContain('Never claim to know what the person wrote');
    for (const v of Object.values(lib.voices)) expect(s).toContain(`### ${v.id}`);
  });

  it("gives the model the day's figure, voice, lens, myth and prompts", async () => {
    const plate = await draw('2026-12-04');
    const u = userPrompt({ plate, lib, natal: await natalP, history: [] });
    expect(u).toContain(`## Lens: ${plate.lens}`);
    expect(u).toContain(`## Voice: ${plate.voice}`);
    expect(u).toContain(lib.figures[plate.figure].name);
    if (plate.myth) expect(u).toContain(lib.myths[plate.myth].title);
    for (const p of plate.prompts) expect(u).toContain(p.text);
    expect(u).not.toContain('## The last few Plates');
  });

  it('lists recent prompts and the last three Plates', async () => {
    const history: Plate[] = [];
    for (let d = 1; d <= 5; d++) history.push(await draw(`2026-12-0${d}`, history));
    const plate = await draw('2026-12-06', history);
    const u = userPrompt({ plate, lib, natal: await natalP, history });
    expect(u).toContain(history[4].prompts[3].text);
    expect(u.match(/^- 2026-12-0\d, Dawn/gm)).toHaveLength(3);
  });
});

describe('landedSummary', () => {
  it('waits for enough picks, then names the kind that lands most', async () => {
    const plate = await draw('2026-12-01');
    const picks = (n: number, i: number) => Array.from({ length: n }, (_, k) => answerLanded({ ...plate, id: `p${k}${i}`, drawnAt: `2026-11-${10 + k}T15:00:00Z` }, i));
    expect(landedSummary(picks(7, 3))).toBe('');
    const s = landedSummary([...picks(6, 3), ...picks(2, 1)]);
    expect(s).toContain('the wild card 6, the anchor 2');
  });
});

describe('checking a voiced Plate', () => {
  const myth = lib.myths['orpheus'];

  it('reads the JSON even with a fence around it', () => {
    expect(parseVoiced('```json\n{"reading":"r","anchor":"a","figure":"f","wild":"w"}\n```')).toEqual({ reading: 'r', anchor: 'a', figure: 'f', wild: 'w' });
    expect(parseVoiced('no json here')).toBeUndefined();
    expect(parseVoiced('{"reading": 3}')).toBeUndefined();
  });

  it('knows when the reading names the myth', () => {
    expect(mentionsMyth('When Orpheus turned on the stair...', myth)).toBe(true);
    expect(mentionsMyth('A singer went down into the dark.', myth)).toBe(false);
  });

  it('passes a good Plate and names what is wrong with a bad one', async () => {
    const plate = await draw('2026-12-04');
    const good = { reading: `Orpheus ${words(100)}`, anchor: 'a', figure: 'f', wild: 'Something new entirely.' };
    expect(checkVoiced(good, plate, myth, [])).toEqual([]);
    const past = { ...plate, prompts: [{ kind: 'wild' as const, text: 'Something new, entirely!' }] };
    expect(checkVoiced({ ...good, reading: words(40), anchor: '' }, plate, myth, [past])).toEqual([
      'reading is 40 words', "reading doesn't name Orpheus in the Underworld", 'anchor is empty', 'wild card repeats an earlier one',
    ]);
  });

  it('a fallow Plate needs only its reading', async () => {
    const plate = { ...(await draw('2026-12-04')), fallow: 'one-prompt' as const };
    expect(checkVoiced({ reading: `Orpheus ${words(90)}`, anchor: '', figure: '', wild: '' }, plate, myth, [])).toEqual([]);
  });

  it('swaps in the voiced text and keeps the threshold', async () => {
    const plate = await draw('2026-12-04');
    const out = applyVoiced(plate, { reading: ' R ', anchor: 'A', figure: 'F', wild: 'W' }, 'some/model', new Date('2026-12-04T15:00:00Z'));
    expect(out.reading).toBe('R');
    expect(out.prompts.map((p) => p.text)).toEqual([plate.prompts[0].text, 'A', 'F', 'W']);
    expect(out.prompts[1].family).toBe(plate.prompts[1].family);
    expect(out.voiced).toEqual({ model: 'some/model', at: '2026-12-04T15:00:00.000Z' });
  });
});
