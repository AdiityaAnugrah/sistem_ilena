const { check } = require('../../../tests/manual/interior-dpp.cjs');
test('Interior print and email separate DPP from embedded VAT without changing invoice total', async () => {
  await check();
});
