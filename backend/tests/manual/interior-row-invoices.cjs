const path = require('path'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { models, route, invoke } = require('../financeFixture.cjs');
async function check() {
  const m = models(); let scope;
  const sale = id => ({ id, tanggal: '2025-01-01', pakai_ppn: 1, ppn_persen: 11, items: [{ qty: 26, harga_satuan: 100, subtotal: 2600 }] });
  const sales = Array.from({ length: 26 }, (_, i) => sale(i + 1));
  m.PenjualanInterior.findOne = async options => { scope = options.where; return scope.id === 42 && scope.is_test === 0 ? { id: 42 } : null; };
  m.PenjualanInterior.findAll = async () => sales;
  m.InvoiceInterior.findAll = async options => {
    assert.equal(Array.from(options.include[0].where[require(path.join(root, 'backend/node_modules/sequelize')).Op.and][0].id[require(path.join(root, 'backend/node_modules/sequelize')).Op.in]).join(','), '42');
    return sales.map((_, i) => ({ id: i + 1, penjualan_interior_id: 42, penjualan: { ...sale(42) }, tanggal: i === 25 ? '2026-01-15' : '2025-12-15', nomor_invoice: `INV-${i + 1}`, surat_jalan_interior_id: i + 1 }));
  };
  m.SuratJalanInterior.findAll = async () => sales.map((_, i) => ({ id: i + 1, items: [{ qty_kirim: 1, item: sale(42).items[0] }] }));
  const router = route('penjualanInterior', m, process.env.INTERIOR_SOURCE_ROOT || root);
  const handler = router.stack.find(layer => layer.route?.path === '/:id/rincian-invoice' && layer.route.methods.get)?.route.stack.at(-1).handle;
  assert.ok(handler, 'Missing per-sale invoice detail endpoint');
  async function call(id = '42', query = {}, role = 'ADMIN') {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: { id }, query, user: { role } }, res); return res;
  }
  const first = await call('42', { semua_periode: '1' });
  assert.equal(first.code, 200, JSON.stringify(first.body)); assert.equal(first.body.jumlahDokumen, 26);
  assert.equal(first.body.data.length, 20); assert.equal(first.body.totalDpp, 2600);
  const second = await call('42', { semua_periode: '1', page: '2' });
  assert.equal(second.body.data.length, 6); assert.equal(second.body.totalDpp, 2600);
  assert.equal(new Set([...first.body.data, ...second.body.data].map(row => row.id)).size, 26);
  assert.ok(second.body.data.every(row => row.penjualanId === 42));
  const dec = await call('42', { tanggal_dari: '2025-12-01', tanggal_sampai: '2025-12-31' });
  assert.equal(dec.body.jumlahDokumen, 26); assert.equal(dec.body.jumlahDokumenDalamPeriode, 25); assert.equal(dec.body.totalDpp, 2500); assert.equal(dec.body.totalPpn, 275);
  assert.equal((await call('999', { semua_periode: '1' })).code, 404);
  assert.equal((await call('42', { semua_periode: '1' }, 'TEST')).code, 404); assert.equal(scope.is_test, 1);
  for (const query of [{ page: '0' }, { page: 'x' }, { semua_periode: 'bad' }, { semua_periode: '1', tanggal_dari: '2025-01-01' }, { tanggal_dari: 'bad' }]) assert.equal((await call('42', query)).code, 400);
  assert.equal((await call('bad', {})).code, 400);
  m.InvoiceInterior.findAll = async () => [];
  const empty = await call('42', { semua_periode: '1' });
  assert.equal(empty.body.jumlahDokumen, 0); assert.equal(empty.body.totalDpp, 0);
  console.log('ROW_INVOICES scope=42 pagination=20+6 dateFilter=PASS roleIsolation=PASS invalid=PASS empty=PASS totalDpp=2600');
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check };
