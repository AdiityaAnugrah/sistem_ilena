const { collectSJSequences, lowestUnusedSequence } = require('../numberAllocation');

test('reuses the deleted production SJ sequence even when later numbers exist', () => {
  expect(lowestUnusedSequence([1, 2, 60, 61, 63])).toBe(3);
  expect(lowestUnusedSequence(Array.from({ length: 61 }, (_, index) => index + 1).concat(63))).toBe(62);
});

test('allocates after the highest contiguous sequence when there is no gap', () => {
  expect(lowestUnusedSequence([1, 2, 3])).toBe(4);
});

test('collects used SJ serials for only the requested Faktur mode and year', () => {
  expect(collectSJSequences(['0061/SJ/12/2026', 'TEST-0062/SJ/12/2026', '0063/SJ/01/2027'], '', 2026)).toEqual([61]);
  expect(collectSJSequences(['TEST-0061/SJ/12/2026', 'TEST-NF0062/SJ/12/2026'], 'TEST-', 2026)).toEqual([61]);
});
