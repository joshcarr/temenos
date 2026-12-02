// Checks a voiced Plate before it's shown. Any failure means the offline Plate.
import type { Myth } from '../library/parse';
import type { Plate } from '../plate/types';
import type { Voiced } from './prompt';

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();

// The brief says 80 to 150; a few words either side isn't worth a fallback.
const READING_WORDS = [70, 170] as const;
const PROMPT_WORDS = 60;
const TITLE_SKIP = new Set(['the', 'and', 'of', 'in', 'a', 'an', 'to', 'at', 'his', 'her', 'from', 'with', 'new']);

/** Parse the model's reply, tolerating a code fence or text around the JSON. */
export function parseVoiced(text: string): Voiced | undefined {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  try {
    const v = JSON.parse(m[0]);
    const ok = ['reading', 'anchor', 'figure', 'wild'].every((k) => typeof v[k] === 'string');
    return ok ? { reading: v.reading, anchor: v.anchor, figure: v.figure, wild: v.wild } : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the reading names the myth: any distinctive word of its title. */
export function mentionsMyth(reading: string, myth: Myth): boolean {
  const text = ` ${norm(reading)} `;
  return norm(myth.title)
    .split(' ')
    .map((w) => w.replace(/s$/, ''))
    .filter((w) => w.length > 2 && !TITLE_SKIP.has(w))
    .some((w) => text.includes(` ${w}`));
}

/** Problems with a voiced Plate; an empty list means it can be shown. */
export function checkVoiced(v: Voiced, plate: Plate, myth: Myth | undefined, history: Plate[]): string[] {
  const problems: string[] = [];
  const n = words(v.reading);
  if (n < READING_WORDS[0] || n > READING_WORDS[1]) problems.push(`reading is ${n} words`);
  if (myth && !mentionsMyth(v.reading, myth)) problems.push(`reading doesn't name ${myth.title}`);
  if (!plate.fallow) {
    for (const k of ['anchor', 'figure', 'wild'] as const) {
      if (!v[k].trim()) problems.push(`${k} is empty`);
      else if (words(v[k]) > PROMPT_WORDS) problems.push(`${k} is ${words(v[k])} words`);
    }
    const pastWild = new Set(history.flatMap((p) => p.prompts.filter((x) => x.kind === 'wild').map((x) => norm(x.text))));
    if (pastWild.has(norm(v.wild))) problems.push('wild card repeats an earlier one');
  }
  return problems;
}

/** The Plate as shown: voiced text in, threshold and everything else kept. */
export function applyVoiced(plate: Plate, v: Voiced, model: string, at: Date): Plate {
  const text: Record<string, string> = { anchor: v.anchor, figure: v.figure, wild: v.wild };
  return {
    ...plate,
    reading: v.reading.trim(),
    prompts: plate.fallow ? plate.prompts : plate.prompts.map((p) => (p.kind in text ? { ...p, text: text[p.kind].trim() } : p)),
    voiced: { model, at: at.toISOString() },
  };
}
