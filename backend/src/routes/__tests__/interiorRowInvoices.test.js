const { check } = require('../../../tests/manual/interior-row-invoices.cjs');
test('per-sale invoice detail is scoped, period-aware and paginated', async () => { await check(); });
