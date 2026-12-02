// What the model is told when it voices a Plate. Pure, so the same code runs in
// the Pages Function, the audition script and the tests.
//
// The system prompt never changes between calls (rules, lenses, every persona),
// so it can be cached. Everything about the day goes in the user message.
import type { Chart } from '../astro/ephemeris';
import type { Library } from '../library';
import { LENSES, type Lens } from '../library/parse';
import type { Plate } from '../plate/types';

export interface VoiceInput {
  plate: Plate; // composed offline: every selection is already made
  lib: Library;
  natal: Chart;
  history: Plate[]; // earlier Plates, any order
}

/** What comes back. A fallow Plate leaves the three prompts empty. */
export interface Voiced {
  reading: string;
  anchor: string;
  figure: string;
  wild: string;
}

export const VOICED_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reading', 'anchor', 'figure', 'wild'],
  properties: {
    reading: { type: 'string', description: '80 to 150 words, in the voice, through the lens, toward the myth, ending by turning toward the page.' },
    anchor: { type: 'string', description: 'The anchor prompt, lightly voiced. Empty on a fallow Plate.' },
    figure: { type: 'string', description: 'The figure prompt, written fresh. Empty on a fallow Plate.' },
    wild: { type: 'string', description: 'The wild card, written fresh. Empty on a fallow Plate.' },
  },
} as const;

const LENS_STANCE: Record<Lens, string> = {
  synchronicity: 'Jung and Tarnas. The sky and the psyche rhyme, meaningfully but not causally. ("Saturn is crossing your Moon. What in you is being asked to grow up?")',
  imaginal: 'Hillman. The planets are figures in the psyche; the sky is only a way of naming them. ("The Old King has come to visit the Child. What does he bring her?")',
  trickster: 'Mercurius. It is a game of chance and symbol, and the play is the point. ("The dice came up Saturn and Moon. Make something of it.")',
};

export function systemPrompt(lib: Library): string {
  const voices = Object.values(lib.voices)
    .map((v) => `### ${v.id}\n${v.name}, in the spirit of ${v.spirit}. ${v.persona}`)
    .join('\n\n');
  const lenses = LENSES.map((l) => `- ${l}: ${LENS_STANCE[l]}`).join('\n');
  return `You voice the Plate in Temenos, a journaling app. Twice a day the app draws a Plate from the person's birth chart, today's sky, a myth and one of ten voices, and the person reads it before writing by hand in a paper notebook. The app has already chosen everything: the figure, the lens, the voice, the myth and the four prompts. Your job is to write the words in that voice.

The chart and the sky are a symbol set for imagination, in the spirit of Jung's active imagination and Hillman's "return a mess in the human to a myth in the gods". It isn't tarot and it isn't fortune telling.

## Rules for every word
- This is a reflective practice, not a reading of anyone's fate.
- Never predict events, outcomes, health, death, relationships or money.
- Never tell the person who they are or what to do. Offer images, myths and questions.
- No flattery, no "you are special", no chosen-one talk.
- Write original lines. Never quote copyrighted poems or books. The voices are original characters in the spirit of real writers; they are not those people and never claim to be.
- Dusk prompts ask for an image, a figure, a feeling or a pattern, never a recap of what happened.
- Keep it short. The reading is a doorway, not an essay.
- You never see the notebook. Never claim to know what the person wrote, felt or did ("you wrote that…", "you've been feeling…").

## The Plate
- The reading: 80 to 150 words, in the voice, through the lens. Connect the figure to today's sky and to the myth you're given, by name. End by turning toward the page.
- The anchor: one of the person's own long-standing journal questions, already re-cut for today. Voice it lightly. Keep its question recognisable; change the words, not what it asks.
- The figure prompt: write it fresh, from the figure, its myth or the active season. The library line you're given is a starting point, not a script.
- The wild card: write it fresh. Odd, surprising or koan-like, in the voice. This is the one that shakes the person out of a rut. It must not echo any earlier prompt.
- At least one of the figure prompt and the wild card borrows an image from the myth.
- Prompts are one or two sentences each. Address the person as "you".
- Yesterday's Dusk is the evening's reflection done the next morning, after sleep. Frame it in the past: yesterday, last night, now that you've slept on it. It is a normal, respected way to journal, never a missed one.
- A fallow Plate has a reading only. Return the three prompts as empty strings.
- Continuity: you may be shown the last few Plates. At most one light callback, and only when it fits; most Plates have none.
- Don't repeat or closely echo any prompt in the recent list.

## Lenses
${lenses}

## The voices
Stay in the chosen voice. Its habits are seasoning: one of each, not a routine.

${voices}

Reply with JSON only: {"reading": "...", "anchor": "...", "figure": "...", "wild": "..."}.`;
}

const SESSION_NAME = { dawn: 'Dawn', dusk: 'Dusk', 'yesterdays-dusk': "Yesterday's Dusk" } as const;

export function userPrompt({ plate, lib, natal, history }: VoiceInput): string {
  const fig = lib.figures[plate.figure];
  const voice = lib.voices[plate.voice];
  const myth = plate.myth ? lib.myths[plate.myth] : undefined;
  const natalBody = natal.bodies.find((b) => b.figure.toLowerCase() === plate.figure);
  const byKind = (k: string) => plate.prompts.find((p) => p.kind === k)?.text ?? '';
  const anchor = plate.prompts.find((p) => p.kind === 'anchor');
  const family = anchor?.family && [...lib.anchors.dawn, ...lib.anchors.dusk].find((f) => f.id === anchor.family);
  const example = Object.values(lib.figures)
    .filter((f) => f.id !== fig.id)
    .flatMap((f) => f.readings.filter((r) => r.voice === plate.voice))[0];
  const before = history.filter((p) => p.drawnAt < plate.drawnAt).sort((a, b) => (a.drawnAt < b.drawnAt ? -1 : 1));
  const recent = before.filter((p) => daysBetween(p.dateKey, plate.dateKey) <= 30).flatMap((p) => p.prompts.filter((x) => x.kind !== 'threshold').map((x) => x.text));
  const lastThree = before.slice(-3).map((p) => {
    const pick = p.landed?.filter(Boolean).length === 1 ? p.prompts[p.landed.indexOf(true)] : undefined;
    const myth = p.myth && lib.myths[p.myth]?.title;
    return `- ${p.dateKey}, ${SESSION_NAME[p.session]}: ${lib.figures[p.figure]?.name ?? p.figure}, ${lib.voices[p.voice]?.name ?? p.voice}${myth ? `, ${myth}` : ''}${pick ? `. Landed most: "${pick.text}"` : ''}`;
  });
  const lands = landedSummary(before);

  const lines = [
    `# Today's Plate`,
    `Session: ${SESSION_NAME[plate.session]}${plate.session === 'yesterdays-dusk' ? ` (looking back on ${plate.dateKey})` : ''}, ${plate.dateKey}.`,
    `Moon: ${plate.sky.moon.phase} in ${plate.sky.moon.sign}.`,
    plate.season ? `Active season: ${plate.season.name} (a slow transit to the birth chart).` : 'No active season touches this figure.',
    plate.fallow ? 'This is a fallow Plate: write the reading only.' : '',
    '',
    `## The figure: ${fig.name}, ${plate.epithet}`,
    `In the sky: ${plate.skyLine}`,
    natalBody ? `In the birth chart: ${fig.name} in ${natalBody.sign}${natalBody.house ? `, house ${natalBody.house}` : ''}.` : '',
    `Core: ${fig.core}`,
    `Gift: ${fig.gift}`,
    `Shadow: ${fig.shadow}`,
    `Jungian echo: ${fig.echo}`,
    `Images: ${fig.images}`,
    '',
    `## Lens: ${plate.lens}`,
    `## Voice: ${voice.id} (${voice.name})`,
    example ? `For tone only (don't reuse its images), a reading this voice wrote for ${example.lens === plate.lens ? 'the same lens' : 'another figure'}:\n> ${example.text}` : '',
    '',
    myth ? `## The myth: ${myth.title} (${myth.culture})\n${myth.body.trim()}` : '## No myth today.',
    '',
    '## The prompts',
    `Threshold (fixed, don't rewrite, don't duplicate): ${byKind('threshold')}`,
    plate.fallow ? '' : `Anchor (voice lightly). The person's original question: "${family ? family.original : '?'}". Today's re-cut: ${byKind('anchor')}`,
    plate.fallow ? '' : `Figure prompt (write fresh; starting point): ${byKind('figure')}`,
    plate.fallow ? '' : `Wild card (write fresh; starting point): ${byKind('wild')}`,
    '',
    lastThree.length ? `## The last few Plates\n${lastThree.join('\n')}` : '',
    lands ? `## What lands\n${lands}` : '',
    recent.length ? `## Recent prompts (don't echo)\n${recent.map((t) => `- ${t}`).join('\n')}` : '',
  ];
  return lines.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n').trim();
}

const KIND: Record<string, string> = { threshold: 'the threshold', anchor: 'the anchor', figure: 'the figure prompt', wild: 'the wild card' };

/**
 * A line on which kind of prompt lands most, from the last Plates where one was
 * picked, with the picked prompts themselves as examples. Nothing until there
 * are enough picks to mean something.
 */
export function landedSummary(history: Plate[], minPicks = 8, window = 30): string {
  const picked = history
    .filter((p) => p.landed?.filter(Boolean).length === 1)
    .sort((a, b) => (a.drawnAt < b.drawnAt ? -1 : 1))
    .slice(-window);
  if (picked.length < minPicks) return '';
  const kinds = new Map<string, number>();
  for (const p of picked) {
    const k = p.prompts[p.landed!.indexOf(true)].kind;
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }
  const top = [...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${KIND[k]} ${n}`);
  const examples = picked.slice(-3).map((p) => `- ${p.prompts[p.landed!.indexOf(true)].text}`);
  return `Of the last ${picked.length} Plates, the prompt that landed most was: ${top.join(', ')}. Recent ones that landed:\n${examples.join('\n')}\nLean toward what lands without copying it.`;
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(b) - Date.parse(a)) / 86_400_000;
}
