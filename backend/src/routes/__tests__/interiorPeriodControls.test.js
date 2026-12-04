const { check } = require('../../../tests/manual/interior-period-controls.cjs');
test('explicit all-period mode, monthly default and invoice pagination are consistent', async () => { await check(); });
