const { models, route, invoke, respond } = require('../../../tests/financeFixture.cjs');
const { buildFinanceWorkspace } = require('../../utils/financeWorkspace');
const sale = (id = 1) => ({ id, is_test: 0, faktur: 'FAKTUR', status: 'ACTIVE', nama_customer: `Customer ${id}`,
  nama_penerima: `Customer ${id}`, no_po: `PO-${id}`, pakai_ppn: 1, ppn_persen: 11,
  items: [{ id, qty: 1, harga_satuan: 1000000, subtotal: 1000000 }] });
function prepaid() {
  const m = models(), p = sale();
  m.InvoiceInterior.findAll = async () => [{ id: 1, penjualan_interior_id: 1, tanggal: '2026-11-01', nomor_invoice: 'INV', penjualan: p }];
  m.PembayaranInterior.findAll = async () => [{ id: 1, penjualan_interior_id: 1, tanggal: '2026-10-31', jumlah: 1110000, tipe: 'DP', penjualan: p }];
  return m;
}

test('period sales, opening advance and closing debt stay separate', async () => {
  const m = prepaid(), filters = { from: '2026-11-01', to: '2026-11-30' };
  const r = await invoke(route('keuangan', m), '/workspace', filters);
  expect(r.summary).toMatchObject({ sales: 1000000, tax: 110000, billed: 1110000, receivable: 0,
    advance: 0, advanceOpening: 1110000, advanceIn: 0, advanceUsed: 1110000, unclassified: 1110000 });
  const ar = await invoke(route('piutangUsaha', m), '/rekap', filters);
  expect(r.summary.receivable).toBe(ar.summary.saldoAkhir);
  const journal = await invoke(route('transaksi', m), '/', { ...filters, jenis: 'INVOICE' });
  expect(journal.summary.saldoPiutang).toBe(0);
  expect(journal.summary.totalInvoice).toBe(1110000);
  expect(r.summary.debit).toBe(r.summary.credit);
});

test('unrelated advance does not cancel unpaid customer debt', async () => {
  const m = prepaid(), other = sale(2);
  m.PembayaranInterior.findAll = async () => [{ id: 2, penjualan_interior_id: 2, tanggal: '2026-11-01', jumlah: 1110000, tipe: 'DP', penjualan: other }];
  const journal = await invoke(route('transaksi', m), '/', {});
  expect(journal.summary.saldoPiutang).toBe(1110000);
  const r = await invoke(route('keuangan', m), '/workspace', {view:'uangMuka'});
  expect(r.summary.receivable).toBe(1110000);
  expect(r.summary.advance).toBe(1110000);
});

test('no activity in period does not drop opening AR or create zero-value sales rows', async () => {
  const m = prepaid(); m.PembayaranInterior.findAll = async () => [];
  const r = await invoke(route('keuangan', m), '/workspace', {from:'2026-12-01',to:'2026-12-31',view:'penjualan'});
  expect(r.summary.sales).toBe(0); expect(r.summary.receivable).toBe(1110000);
  expect(r.total).toBe(0);
});

test('bank/gateway transaction views include payout before any invoice', async () => {
  const m = models(), p = sale();
  m.PembayaranOnline.findAll = async () => [{id:1,penjualan_online_id:1,tanggal:'2026-11-01',jumlah:1000000,penjualan:p}];
  m.PencairanOnline.findAll = async () => [{id:1,penjualan_online_id:1,tanggal:'2026-11-02',jumlah_bruto:1000000,jumlah_bersih:900000,biaya:100000,penjualan:p}];
  const r = await invoke(route('keuangan', m), '/workspace', {view:'marketplace',from:'2026-11-01',to:'2026-11-30',limit:1});
  expect(r.summary).toMatchObject({sales:0,bankIn:900000,gateway:0,gatewayIn:1000000,gatewayOut:1000000,gatewayFees:100000,advance:1000000});
  expect(r.total).toBe(2); expect(r.data).toHaveLength(1);
  const all = await invoke(route('keuangan', m), '/workspace', {view:'marketplace',limit:1,all:'true'});
  expect(all.data).toHaveLength(2);
  const cash = await invoke(route('keuangan', m), '/workspace', {view:'kasBank',account:'1102'});
  expect(cash.data).toHaveLength(1); expect(cash.summary.cashIn).toBe(900000);
  expect(cash.summary.cashClosing).toBe(900000);
});

test('account filter scopes cash cards and rows; input is never mutated', () => {
  const data = {documents:[],credits:[],entries:[],journal:[{id:'1',tanggal:'2026-11-01',sumber:'INTERIOR',saleId:1,
    lines:[{account_code:'1109',debit:100,kredit:0},{account_code:'2102',debit:0,kredit:100}]}]};
  const before = JSON.stringify(data);
  const result = buildFinanceWorkspace(data,{view:'kasBank',account:'1102'});
  expect(result.rows).toHaveLength(0);expect(result.summary.cashIn).toBe(0);
  expect(result.summary.unclassified).toBe(100);expect(JSON.stringify(data)).toBe(before);
});

test.each([{from:'2026-02-30'},{from:'2026-11-02',to:'2026-11-01'},{view:'unknown'},{sumber:'OTHER'},{account:'1201'}])('invalid report filters rejected: %j', async filters => {
  expect((await respond(route('keuangan',models()),'/workspace',filters)).code).toBe(400);
});

test('source and TEST partition reach the loader before aggregation', async () => {
  const m=models();m.Invoice.findAll=jest.fn(async()=>[]);
  const router=route('keuangan',m), handler=router.stack.find(layer=>layer.route?.path==='/workspace').route.stack.at(-1).handle;
  const res={json(){return this;},status(){return this;}};
  await handler({query:{sumber:'OFFLINE'},user:{role:'TEST'}},res);
  expect(m.Invoice.findAll.mock.calls[0][0].include[0].where.is_test).toBe(1);
});

test('journal export returns all matching rows rather than the visible page', async () => {
  const m=prepaid();
  const r=await invoke(route('transaksi',m),'/',{limit:1,all:'true'});
  expect(r.data.length).toBe(r.total);expect(r.data.length).toBeGreaterThan(1);
});
