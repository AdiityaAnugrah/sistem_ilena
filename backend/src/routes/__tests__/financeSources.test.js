const { fixture, payload, existing } = require('../../../tests/websiteFixture.cjs');
const { models, route, respond } = require('../../../tests/financeFixture.cjs');
const { createInvoiceBasis } = require('../../utils/invoiceBasis');
const { buildFinanceWorkspace } = require('../../utils/financeWorkspace');
const { replayPayment } = require('../../utils/paymentRequest');
const { buildOnlineJournal } = require('../../utils/onlineJournal');
const { Op } = require('sequelize');
const { assertUnposted } = require('../../utils/postedFinance');

test('Lunarea invoices are read from shared offline documents but posted to an isolated revenue account', async () => {
  const m = models();
  const sale = { id: 8, sumber: 'LUNAREA', is_test: 0, faktur: 'NON_FAKTUR', nama_penerima: 'Lunarea fixture', items: [{ subtotal: 125000 }], invoices: [] };
  const invoice = { id: 12, penjualan_offline_id: 8, nomor_invoice: '00048/INV/CBM/11/2026', tanggal: '2026-11-14', ppn_persen: 0, penjualan: sale };
  let requestedSource;
  m.Invoice.findAll = async options => { requestedSource = options.include[0].where.sumber; return [invoice]; };
  const data = await createInvoiceBasis(m).load({ source: 'LUNAREA' });
  expect(requestedSource).toBe('LUNAREA');
  expect(data.documents).toHaveLength(1);
  expect(data.documents[0].sumber).toBe('LUNAREA');
  expect(data.journal[0].lines).toContainEqual({ account_code: '4104', debit: 0, kredit: 125000 });
});

test('the default finance aggregate excludes Lunarea while an explicit Lunarea report includes only Lunarea', async () => {
  const m = models(), sourceCalls = [];
  m.Invoice.findAll = async options => {
    sourceCalls.push(options.include[0].where.sumber);
    return [];
  };
  await createInvoiceBasis(m).load();
  expect(sourceCalls).toEqual(['OFFLINE']);

  sourceCalls.length = 0;
  await createInvoiceBasis(m).load({ source: 'LUNAREA' });
  expect(sourceCalls).toEqual(['LUNAREA']);

  sourceCalls.length = 0;
  await createInvoiceBasis(m).load({ includeLunarea: true });
  expect(sourceCalls).toEqual(['OFFLINE', 'LUNAREA']);
});

test('Lunarea revenue and returns are registered as named chart accounts', async () => {
  const m = models();
  m.ChartOfAccount.findOrCreate = jest.fn(async () => [{}, false]);
  await respond(route('transaksi', m), '/coa');
  const seeded = m.ChartOfAccount.findOrCreate.mock.calls.map(([options]) => options.defaults);
  expect(seeded).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: '4104', name: 'Penjualan Lunarea' }),
    expect.objectContaining({ code: '4204', name: 'Retur Penjualan Lunarea' }),
  ]));
});

test('cancelled sales are excluded from finance reads while document registries can retain their numbers', async () => {
  const m = models(), parentWhere = [];
  m.Invoice.findAll = async options => { parentWhere.push(options.include[0].where); return []; };
  await createInvoiceBasis(m).load({ source: 'OFFLINE' });
  expect(parentWhere[0].status).toEqual({ [Op.ne]: 'DIBATALKAN' });
  await createInvoiceBasis(m).load({ source: 'OFFLINE', includeCancelled: true });
  expect(parentWhere[1].status).toBeUndefined();
});

test('cancelled online transactions retain their document records but emit no finance journal lines', () => {
  const line = (account_code, debit = 0, kredit = 0) => ({ account_code, debit, kredit });
  const sale = { id: 8, status: 'DIBATALKAN', items: [{ subtotal: 500 }] };
  const invoice = { id: 8, penjualan_online_id: 8, tanggal: '2026-12-01', penjualan: sale };
  const payment = { id: 9, penjualan_online_id: 8, tanggal: '2026-12-02', jumlah: 500, penjualan: sale };
  expect(buildOnlineJournal([invoice], [payment], [], line)).toEqual([]);
  expect(buildOnlineJournal([invoice], [payment], [], line, [], { includeCancelled: true }).length).toBeGreaterThan(0);
});

test.each(['OFFLINE', 'LUNAREA'])('%s cancellation keeps the numbered sale row and records the reason', async source => {
  const m = models(); let saved;
  const sale = { id: 55, tipe: 'PENJUALAN', status: 'ACTIVE', update: async values => { saved = values; } };
  m.PenjualanOffline.findByPk = async () => sale;
  const router = route('penjualanOffline', m);
  const layer = router.stack.find(row => row.route?.path === '/:id/status' && row.route.methods.patch);
  const handler = layer.route.stack.at(-1).handle;
  const req = { baseUrl: `/api/penjualan-${source.toLowerCase()}`, params: { id: 55 }, user: { role: 'ADMIN', id: 3 }, body: { status: 'DIBATALKAN', alasan_batal: 'Transaksi dibatalkan' }, ip: 'fixture' };
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(saved).toMatchObject({ status: 'DIBATALKAN', alasan_batal: 'Transaksi dibatalkan', dibatalkan_oleh: 3 });
});

test('Lunarea route keeps TEST users inside test rows and blocks cross-source/production IDs', async () => {
  const m = models(), router = route('penjualanOffline', m);
  const scoped = router.stack.find(layer => layer.route?.path === '/:id').route.stack[0].handle;
  const run = async (role, source, rowSource, rowTest) => {
    m.PenjualanOffline.findOne = async options => options.where.sumber === rowSource && options.where.is_test === rowTest ? { id: 7 } : null;
    const req = { baseUrl: `/api/penjualan-${source.toLowerCase()}`, params: { id: 7 }, user: { role } };
    return new Promise((resolve, reject) => {
      const response = { code: 200, status(code) { this.code = code; return this; }, json() { resolve({ passed: false, code: this.code }); } };
      scoped(req, response, error => error ? reject(error) : resolve({ passed: true, code: response.code }));
    });
  };
  expect(await run('TEST', 'LUNAREA', 'LUNAREA', 1)).toMatchObject({ passed: true });
  expect(await run('TEST', 'LUNAREA', 'LUNAREA', 0)).toMatchObject({ passed: false, code: 404 });
  expect(await run('TEST', 'LUNAREA', 'OFFLINE', 1)).toMatchObject({ passed: false, code: 404 });
  expect(await run('ADMIN', 'LUNAREA', 'LUNAREA', 0)).toMatchObject({ passed: true });
  expect(await run('ADMIN', 'LUNAREA', 'LUNAREA', 1)).toMatchObject({ passed: false, code: 404 });
});

test('Lunarea sale stores selected Faktur VAT and manual product specifications', async () => {
  const m = models(), saved = { parent: null, items: null };
  m.PenjualanOffline.create = async values => { saved.parent = values; return { id: 22 }; };
  m.PenjualanOfflineItem.bulkCreate = async values => { saved.items = values; };
  const router = route('penjualanOffline', m), layer = router.stack.find(row => row.route?.path === '/' && row.route.methods.post);
  const req = { baseUrl: '/api/penjualan-lunarea', params: {}, query: {}, user: { role: 'TEST', id: 5 }, ip: 'fixture', body: {
    tipe: 'PENJUALAN', faktur: 'FAKTUR', ppn_persen: 10, nama_penerima: 'Fixture', no_hp_penerima: '0800', tanggal: '2026-12-14',
    pengirim_detail: 'Alamat kirim', tagihan_detail: 'Alamat tagih', items: [{ nama_barang: 'Meja', kode_barang: 'M-1', varian_nama: 'Walnut',
      deskripsi: '{"dimensi":{"asli":{"panjang":"120","lebar":"60","tinggi":"75","satuan":"cm"}}}', berat_kg: 24, qty: 1, harga_satuan: 500000, diskon: 0 }],
  } };
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await layer.route.stack.at(-1).handle(req, res);
  expect(res.code).toBe(201);
  expect(saved.parent).toMatchObject({ sumber: 'LUNAREA', ppn_persen_default: 10, is_test: 1, pengirim_detail: 'Alamat kirim', tagihan_detail: 'Alamat tagih' });
  expect(saved.items[0]).toMatchObject({ barang_id: null, nama_barang: 'Meja', kode_barang: 'M-1', varian_nama: 'Walnut', berat_kg: 24 });
  expect(saved.items[0].deskripsi).toContain('satuan');
});

test.each(['REVIEW_REQUIRED', '', undefined])('unknown/missing website status %s creates no payment', async status => {
  const f = fixture(); expect((await f.call(payload(status))).code).toBe(422); expect(f.state.payments).toHaveLength(0);
});
test.each(['pending', 'Proses', 'diproses'])('%s is not confirmation of payment', async status => {
  const f = fixture(); expect((await f.call(payload(status))).code).toBe(201); expect(f.state.payments).toHaveLength(0);
});
test('callback uses payment date, not order date; repeated callbacks create no double order/payment/list', async () => {
  const f = fixture(existing()), body = { ...payload('paid'), data_mid: { settlement_time: '2026-11-05 10:00:00' } };
  const responses = await Promise.all(Array.from({ length: 6 }, () => f.call(body)));
  expect(responses.map(row => row.code)).toEqual(Array(6).fill(200));
  expect(f.state.parents).toHaveLength(1); expect(f.state.payments).toHaveLength(1);
  expect(f.state.payments[0].tanggal).toBe('2026-11-05');
  const summary = buildFinanceWorkspace(await createInvoiceBasis(f.m).load({ source: 'ONLINE', to: '2026-10-31' }), { to: '2026-10-31' }).summary;
  expect(summary.gateway).toBe(0);
});
test('concurrent first callbacks create only one parent and one payment', async () => {
  const f = fixture(); const responses = await Promise.all(Array.from({ length: 6 }, () => f.call(payload('paid'))));
  expect(responses.filter(row => row.code === 201)).toHaveLength(1);
  expect(f.state.parents).toHaveLength(1); expect(f.state.payments).toHaveLength(1);
});
test('ambiguous checkout discrepancy rejected before any write', async () => {
  const f = fixture(); expect((await f.call({ ...payload('paid'), total: 90000 })).code).toBe(422);
  expect(f.state.parents).toHaveLength(0); expect(f.state.payments).toHaveLength(0);
});
test('explicit checkout discount reconciles invoice and payment without artificial debt', async () => {
  const f = fixture(); expect((await f.call({ ...payload('paid'), total: 90000, diskon_order: 10000 })).code).toBe(201);
  f.state.invoices.push({ id: 1, penjualan_online_id: 1, nomor_invoice: 'INV', tanggal: '2026-11-05' });
  const report = buildFinanceWorkspace(await createInvoiceBasis(f.m).load({ source: 'ONLINE' }));
  expect(report.summary.billed).toBe(90000); expect(report.summary.receivable).toBe(0);
});
test.each(['post', 'delete'])('posted website cancellation via %s preserves historical data', async method => {
  const f = fixture(existing()); f.state.payments.push({ id: 1, penjualan_online_id: 1, jumlah: 100000, tanggal: '2026-11-01' });
  expect((await f.call(payload('cancelled'), method)).code).toBe(409);
  expect(f.state.payments).toHaveLength(1); expect(f.state.parents).toHaveLength(1); expect(f.state.destroyed).toEqual([]);
});
test('unpaid cancellation retains tombstone and prevents reimport', async () => {
  const f = fixture(existing()); expect((await f.call(payload('cancelled'))).code).toBe(200);
  expect(f.state.parents[0].status).toBe('DIBATALKAN'); expect((await f.call(payload('paid'))).code).toBe(409);
});
test('website deletion does not remove manual orders', async () => {
  const f = fixture({ ...existing(), channel: 'MANUAL' }); expect((await f.call({}, 'delete')).code).toBe(409);
  expect(f.state.parents).toHaveLength(1);
});
test('payment key replays matching payload but rejects key reuse with changed amount', async () => {
  const model = { findOne: async () => ({ id: 9, jumlah: 100000, metode: 'TUNAI' }) };
  expect((await replayPayment(model, {}, 'key', { jumlah: 100000, metode: 'TUNAI' }, {})).id).toBe(9);
  await expect(replayPayment(model, {}, 'key', { jumlah: 90000 }, {})).rejects.toMatchObject({ status: 409 });
});

function paymentFixture(source) {
  const m = models(), paid = [], suffix = source === 'OFFLINE' ? 'Offline' : 'Interior';
  const items = [{ id: 1, qty: 1, harga_satuan: 100000, subtotal: 100000, sudah_kirim: 0 }];
  const parent = { id: 1, tipe: 'PENJUALAN', faktur: 'NON_FAKTUR', pakai_ppn: 0, status: 'ACTIVE', items, returs: [], invoices: [{ id: 1, tanggal: '2026-11-01', ppn_persen: 0 }], update: async () => {} };
  let tail = Promise.resolve();
  m.sequelize.transaction = async () => {
    let release, locked = false; const prior = tail; tail = new Promise(resolve => { release = resolve; });
    return { LOCK: { UPDATE: 'UPDATE' }, acquire: async () => { if (!locked) { await prior; locked = true; } }, commit: async () => release(), rollback: async () => release() };
  };
  m[`Penjualan${suffix}`].findByPk = async (_id, options) => {
    if (options?.lock) await options.transaction.acquire();
    return { ...parent, pembayarans: paid.slice() };
  };
  m[`Penjualan${suffix}Item`].findAll = async () => items;
  m[`Pembayaran${suffix}`].findAll = async () => paid.slice();
  m[`Pembayaran${suffix}`].findOne = async options => paid.find(row => row.request_key === options.where.request_key) || null;
  m[`Pembayaran${suffix}`].create = async values => { const row = { id: paid.length + 1, ...values }; paid.push(row); return row; };
  return { m, paid, router: route(`penjualan${suffix}`, m) };
}
test.each(['OFFLINE', 'INTERIOR'])('%s serializes payment limit checks and inserts', async source => {
  const f = paymentFixture(source), body = { jumlah: 100000, tanggal: '2026-11-01', metode: 'TUNAI', tipe: 'DP' };
  const responses = await Promise.all([respond(f.router, '/:id/pembayaran', {}, body, 'post'), respond(f.router, '/:id/pembayaran', {}, body, 'post')]);
  expect(responses.map(row => row.code).sort()).toEqual([201, 400]); expect(f.paid).toHaveLength(1);
});
test.each(['OFFLINE', 'INTERIOR'])('%s retries with a stable request key return existing payment', async source => {
  const f = paymentFixture(source), body = { jumlah: 40000, tanggal: '2026-11-01', metode: 'TUNAI', tipe: 'DP', request_key: 'test-request-key-0001' };
  const a = await respond(f.router, '/:id/pembayaran', {}, body, 'post'), b = await respond(f.router, '/:id/pembayaran', {}, body, 'post');
  expect(a.code).toBe(201); expect(b.code).toBe(200); expect(b.body.id).toBe(a.body.id); expect(f.paid).toHaveLength(1);
});
test('duplicate source rows never double summary/list while distinct equal-value invoices remain', async () => {
  const m = models(), sale = { id: 1, is_test: 0, tipe: 'PENJUALAN', items: [{ subtotal: 100000 }], nama_penerima: 'Fixture' };
  const invoice = { id: 1, penjualan_offline_id: 1, tanggal: '2026-11-01', penjualan: sale, ppn_persen: 0 };
  m.Invoice.findAll = async () => [invoice, invoice];
  const payment = { id: 1, penjualan_offline_id: 1, tanggal: '2026-11-01', penjualan: sale, metode: 'TUNAI', jumlah: 100000 };
  m.PembayaranOffline.findAll = async () => [payment, payment];
  const data = await createInvoiceBasis(m).load({ source: 'OFFLINE' });
  const report = buildFinanceWorkspace(data, { view: 'kasBank' });
  expect(report.rows).toHaveLength(1); expect(report.summary.cashIn).toBe(100000); expect(report.summary.receivable).toBe(0);
  expect(new Set(report.rows.map(row => row.id)).size).toBe(report.rows.length);
  const doc = { ...data.documents[0], id: 'OTHER-INVOICE' };
  expect(buildFinanceWorkspace({ ...data, documents: [...data.documents, doc] }, { view: 'penjualan' }).rows).toHaveLength(2);
});
test('bank refund credits bank rather than gateway', () => {
  const sale = { id: 1, nama_pelanggan: 'Fixture' }, line = (account_code, debit = 0, kredit = 0) => ({ account_code, debit, kredit });
  const journal = buildOnlineJournal([], [], [{ id: 1, penjualan: sale, tipe: 'PENGEMBALIAN_DANA', tanggal: '2026-11-01', jumlah_refund: 100000, sumber_refund: 'BANK' }], line);
  expect(journal[0].lines.find(row => row.account_code === '1102').kredit).toBe(100000);
  expect(journal[0].lines.some(row => row.account_code === '1106')).toBe(false);
});
test('production source deletion guard rejects issued documents and permits unposted drafts', async () => {
  const m = models(); m.PenjualanInterior.findByPk = async () => ({ id: 1, is_test: 0 });
  m.InvoiceInterior.findOne = async () => ({ id: 1 });
  await expect(assertUnposted(m, 'interior', 1, { LOCK: { UPDATE: 'UPDATE' } })).rejects.toMatchObject({ status: 409 });
  m.InvoiceInterior.findOne = async () => null;
  await expect(assertUnposted(m, 'interior', 1, { LOCK: { UPDATE: 'UPDATE' } })).resolves.toBeUndefined();
});
