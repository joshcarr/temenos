import { describe, expect, it } from 'vitest';
import { landedFactor } from '../src/plate/compose';
import { answerLanded, landedToAsk } from '../src/plate/landed';
import type { Plate } from '../src/plate/types';

const plate = (id: string, drawnAt: string, extra: Partial<Plate> = {}) =>
  ({ id, dateKey: id.slice(0, 10), session: 'dawn', drawnAt, fallow: false, voice: 'howler', prompts: [{}, {}, {}, {}], ...extra }) as unknown as Plate;

describe('landedToAsk', () => {
  const now = new Date('2026-12-03T16:00:00Z');

  it("asks about Yesterday's Dusk and Dawn together, in the order drawn", () => {
    const plates = [
      plate('2026-12-02:dawn', '2026-12-02T16:10:00Z'),
      plate('2026-12-01:yesterdays-dusk', '2026-12-02T15:50:00Z', { session: 'yesterdays-dusk' }),
    ];
    const { sitting, stale } = landedToAsk(plates, '2026-12-03:dawn', now);
    expect(sitting.map((p) => p.id)).toEqual(['2026-12-01:yesterdays-dusk', '2026-12-02:dawn']);
    expect(stale).toEqual([]);
  });

  it('retires older unasked Plates instead of queueing them', () => {
    const plates = [plate('2026-11-30:dawn', '2026-11-30T16:00:00Z'), plate('2026-12-02:dawn', '2026-12-02T16:00:00Z')];
    const { sitting, stale } = landedToAsk(plates, undefined, now);
    expect(sitting.map((p) => p.id)).toEqual(['2026-12-02:dawn']);
    expect(stale.map((p) => p.id)).toEqual(['2026-11-30:dawn']);
  });

  it("leaves out fallow Plates, answered ones and anything drawn in the last four hours", () => {
    const plates = [
      plate('a', '2026-12-02T16:00:00Z', { fallow: 'copy-image' }),
      plate('b', '2026-12-02T16:00:00Z', { landedAsked: true }),
      plate('c', '2026-12-03T14:00:00Z'),
    ];
    expect(landedToAsk(plates, undefined, now).sitting).toEqual([]);
  });
});

describe('answerLanded', () => {
  it('stores the one that landed most', () => {
    expect(answerLanded(plate('a', 'x'), 2)).toMatchObject({ landedAsked: true, landed: [false, false, true, false] });
  });

  it('stores nothing for a skip', () => {
    const skipped = answerLanded(plate('a', 'x', { landed: [true, true, true, true] }), undefined);
    expect(skipped.landedAsked).toBe(true);
    expect(skipped.landed).toBeUndefined();
  });
});

describe('landedFactor', () => {
  const byVoice = (p: Plate) => p.voice === 'howler';

  it('ignores Plates with nothing marked, which is what Skip used to save', () => {
    const skips = Array.from({ length: 10 }, (_, i) => plate(`s${i}`, 'x', { landedAsked: true, landed: [false, false, false, false] }));
    expect(landedFactor(skips, byVoice)).toBe(1);
  });

  it('still raises a voice whose prompt landed most', () => {
    const picked = answerLanded(plate('a', 'x'), 0);
    expect(landedFactor([picked], byVoice)).toBeGreaterThan(1);
  });
});
