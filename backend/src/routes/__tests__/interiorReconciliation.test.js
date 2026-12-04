const { reconcile } = require('../../../tests/manual/interior-reconciliation.cjs');

test('December invoice reconciliation, period details, pagination and legacy payment gap remain consistent', async () => {
  await reconcile();
});
