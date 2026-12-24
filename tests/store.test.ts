import { expect, test } from 'vitest';
import { fit, PROGRESS_KEY } from '../src/storage/store';

const big = 'x'.repeat(400);
const save = () => ({
  sandbox: { casa: 'pista' },
  [PROGRESS_KEY]: { a: { stars: [true, true, true], score: 9, best: big, draft: big }, b: { stars: [true, false, false], score: 5, best: big } },
});

test('save pequeno passa intacto', () => { const s = save(); expect(fit(s, 9999)).toBe(s); });
test('descarta fantasmas antes de rascunhos e mantém estrelas e Sandbox', () => {
  const out = fit(save(), 700)!;
  expect(out[PROGRESS_KEY].a.best).toBeUndefined();
  expect(out[PROGRESS_KEY].b.best).toBeUndefined();
  expect(out[PROGRESS_KEY].a.draft).toBe(big);
  expect(out[PROGRESS_KEY].a.stars).toEqual([true, true, true]);
  expect(out.sandbox).toEqual({ casa: 'pista' });
});
test('recusa quando não cabe nem assim', () => expect(fit(save(), 50)).toBeNull());
