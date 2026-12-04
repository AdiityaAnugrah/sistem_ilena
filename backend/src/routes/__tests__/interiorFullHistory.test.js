const { check } = require('../../../tests/manual/interior-full-history.cjs');
test('all issued documents remain visible while period accounting stays deduplicated', async () => { await check(); });
