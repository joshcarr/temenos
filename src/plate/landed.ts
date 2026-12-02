// "Did it land?": which Plates to ask about, and how an answer is stored.
import type { Plate } from './types';

/** A Plate drawn this recently may still be being written, so it isn't asked about yet. */
export const ASK_AFTER_MS = 4 * 3600_000;
/** Plates drawn within this long of each other were drawn at one sitting. */
const SITTING_MS = 3 * 3600_000;

const askable = (p: Plate, excludeId: string | undefined, now: number) =>
  p.id !== excludeId && !p.landedAsked && !p.fallow && now - Date.parse(p.drawnAt) > ASK_AFTER_MS;

/**
 * The Plates to ask about on one screen: the most recent unasked Plate and any
 * drawn at the same sitting (Yesterday's Dusk then Dawn), in the order drawn.
 * Older unasked Plates are `stale`: they're retired without a question.
 */
export function landedToAsk(plates: Plate[], excludeId: string | undefined, now: Date): { sitting: Plate[]; stale: Plate[] } {
  const open = plates.filter((p) => askable(p, excludeId, now.getTime())).sort((a, b) => Date.parse(a.drawnAt) - Date.parse(b.drawnAt));
  const last = open.at(-1);
  if (!last) return { sitting: [], stale: [] };
  const from = Date.parse(last.drawnAt) - SITTING_MS;
  return { sitting: open.filter((p) => Date.parse(p.drawnAt) >= from), stale: open.filter((p) => Date.parse(p.drawnAt) < from) };
}

/** Record which prompt landed most, or nothing (a skip) when `pick` is undefined. */
export function answerLanded(plate: Plate, pick: number | undefined): Plate {
  const { landed: _, ...rest } = plate;
  return pick === undefined ? { ...rest, landedAsked: true } : { ...rest, landedAsked: true, landed: plate.prompts.map((_, i) => i === pick) };
}
