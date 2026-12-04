const path = require('path'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { models, route, invoke, respond } = require('../financeFixture.cjs');
async function check() {
  const m = models();
  const sales = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, tanggal: '2025-01-01', pakai_ppn: 1, ppn_persen: 11, items: [{ qty: 1, harga_satuan: 100, subtotal: 100 }] }));
  m.PenjualanInterior.findAll = async () => sales;
  m.InvoiceInterior.findAll = async () => sales.map(sale => ({ id: sale.id, penjualan_interior_id: sale.id, penjualan: sale, tanggal: '2025-02-01', nomor_invoice: `INV-${sale.id}` }));
  const r = route('penjualanInterior', m, process.env.INTERIOR_SOURCE_ROOT || root);
  const first = await invoke(r, '/', { semua_periode: '1' });
  assert.equal(first.summary.totalNilai, 2500);
  assert.equal(first.summary.totalPpn, 275);
  assert.equal(first.summary.periodeSemua, true);
  assert.equal(first.summary.rincianInvoice.length, 20);
  const second = await invoke(r, '/', { semua_periode: '1', invoice_page: 2 });
  assert.equal(second.summary.rincianInvoice.length, 5);
  assert.equal(second.summary.totalNilai, 2500);
  assert.equal(first.summary.jumlahDokumen, 25);
  assert.equal(new Set([...first.summary.rincianInvoice, ...second.summary.rincianInvoice].map(row => row.id)).size, 25);
  const filtered = await invoke(r, '/', { tanggal_dari: '2025-02-01', tanggal_sampai: '2025-02-28' });
  assert.equal(filtered.summary.totalNilai, 2500);
  assert.equal(filtered.summary.periodeSemua, false);
  const current = await invoke(r, '/');
  assert.equal(current.summary.totalNilai, 0);
  assert.equal(current.summary.periodeSemua, false);
  assert.equal(current.summary.periodeDari.slice(-2), '01');
  for (const query of [{ semua_periode: 'x' }, { semua_periode: '1', tanggal_dari: '2025-01-01' }, { semua_periode: '1', tanggal_sampai: '2025-12-31' }]) {
    assert.equal((await respond(r, '/', query)).code, 400);
  }
  console.log('PERIOD_CONTROLS allDpp=2500 VAT=275 documents=25 pages=20+5 defaultMonthly=PASS invalid=PASS totalsAllPages=PASS');
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check };
