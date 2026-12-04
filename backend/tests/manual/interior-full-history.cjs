const path = require('path'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { models, route } = require('../financeFixture.cjs');
async function check() {
  const m = models();
  const sale = { id: 42, is_test: 0, pakai_ppn: 1, ppn_persen: 11, items: [{ qty: 1, harga_satuan: 100, subtotal: 100 }] };
  m.PenjualanInterior.findOne = async () => ({ id: 42 });
  const sub = (id, date, type, percent) => ({ id, penjualan_interior_id: 42, penjualan: sale, nomor_sub_invoice: `SUB-${id}`, tanggal: date, terms: JSON.stringify([{ tipe: type, persen: percent }]) });
  const subs = [sub(1, '2025-12-01', 'DP', 30), sub(2, '2026-01-01', 'TERMIN_1', 65), sub(3, '2026-02-01', 'PELUNASAN_AKHIR', 5)];
  m.ProformaInvoice.findAll = async () => subs;
  m.InvoiceInterior.findAll = async () => [{ id: 1, penjualan_interior_id: 42, penjualan: sale, nomor_invoice: 'INV-1', tanggal: '2026-03-01' }];
  const router = route('penjualanInterior', m, process.env.INTERIOR_SOURCE_ROOT || root);
  const handler = router.stack.find(layer => layer.route?.path === '/:id/rincian-invoice').route.stack.at(-1).handle;
  async function call(query) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: { id: '42' }, query, user: { role: 'ADMIN' } }, res);
    assert.equal(res.code, 200, JSON.stringify(res.body)); return res.body;
  }
  const dec = await call({ tanggal_dari: '2025-12-01', tanggal_sampai: '2025-12-31' });
  assert.equal(dec.jumlahDokumen, 4, 'History must include every issued Invoice/Sub-Invoice, even outside the selected period');
  assert.equal(dec.data.filter(row => row.jenis === 'Sub-Invoice').length, 3);
  assert.equal(dec.data.filter(row => row.jenis === 'Invoice').length, 1);
  assert.equal(dec.totalDpp, 30); assert.equal(dec.totalTagihan, 33);
  assert.equal(dec.data.filter(row => row.statusPerhitungan === 'DILUAR_PERIODE').length, 3);
  const all = await call({ semua_periode: '1' });
  assert.equal(all.jumlahDokumen, 4); assert.equal(all.totalDpp, 100); assert.equal(all.totalTagihan, 111);
  const shipment = all.data.find(row => row.jenis === 'Invoice');
  assert.equal(shipment.total, 111); assert.equal(shipment.totalDiakui, 0);
  assert.equal(shipment.statusPerhitungan, 'SUDAH_TERWAKILI');
  assert.equal(all.data.reduce((sum, row) => sum + row.totalDiakui, 0), all.totalTagihan);
  subs.push(sub(4, '2025-12-02', 'DP', 30));
  const repeated = await call({ semua_periode: '1' });
  assert.equal(repeated.jumlahDokumen, 5); assert.equal(repeated.totalTagihan, 111);
  assert.equal(repeated.data.find(row => row.nomor === 'SUB-4').statusPerhitungan, 'SUDAH_TERWAKILI');
  subs.push({ ...sub(5, '2025-12-03', 'DP', 30), nomor_sub_invoice: null });
  subs.push({ ...sub(6, '2025-12-04', 'DP', 30), terms: 'invalid' });
  const invalid = await call({ semua_periode: '1' });
  assert.equal(invalid.jumlahDokumen, 6); assert.equal(invalid.totalTagihan, 111);
  const review = invalid.data.find(row => row.nomor === 'SUB-6');
  assert.equal(review.statusPerhitungan, 'PERLU_DIPERIKSA'); assert.equal(review.total, null);
  console.log('FULL_HISTORY subInvoices=3 invoices=1 outsidePeriod=3 rawInvoice=111 recognizedInvoice=0 totalUnchanged=111 duplicates=VISIBLE invalid=REVIEW plainProforma=EXCLUDED');
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check };
