const { interiorInvoicePeriod } = require('../../utils/interiorInvoicePeriod');

test.each([
  ['2026-11-27T03:00:00Z', '2026-11-01', '2026-11-27'],
  ['2025-12-31T18:00:00Z', '2026-01-01', '2026-01-01'],
  ['2028-02-29T10:00:00Z', '2028-02-01', '2028-02-29'],
])('default invoice period follows Jakarta calendar at %s', (now, from, to) => {
  expect(interiorInvoicePeriod({}, new Date(now))).toEqual({ from, to, error: '' });
});

test('explicit invoice range overrides month default; single end date uses its month', () => {
  expect(interiorInvoicePeriod({ from: '2025-10-01', to: '2025-12-31' })).toEqual({ from: '2025-10-01', to: '2025-12-31', error: '' });
  expect(interiorInvoicePeriod({ to: '2026-10-31' })).toEqual({ from: '2026-10-01', to: '2026-10-31', error: '' });
});

test.each([{ from: 'bad' }, { to: '2026-02-30' }, { from: '2026-11-28', to: '2026-11-27' }, { from: '2099-01-01' }])('invalid/resolved reversed range is rejected: %j', range => {
  expect(interiorInvoicePeriod(range, new Date('2026-11-27T00:00:00Z')).error).toBeTruthy();
});
