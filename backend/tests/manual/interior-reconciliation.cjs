const path = require('path'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { models, route, invoke, respond } = require(path.join(root, 'backend/tests/financeFixture.cjs'));
const { createInvoiceBasis } = require(path.join(root, 'backend/src/utils/invoiceBasis'));
async function reconcile() {
  const a = { id: 42, tanggal: '2025-12-01', no_po: '018/SPK/CVSIP-CVCBM/XI/2025', faktur: 'FAKTUR', pakai_ppn: 1, ppn_persen: 11,
    items: [{ id: 61, qty: 1, harga_satuan: 78300000, subtotal: 78300000 }] };
  const b = { id: 43, tanggal: '2025-12-03', no_po: 'PO/C008/25/11/0002-0004', status: 'COMPLETED', faktur: 'FAKTUR', pakai_ppn: 1, ppn_persen: 11,
    items: [{ id: 62, qty: 100, harga_satuan: 77049, subtotal: 7704900 }, { id: 63, qty: 100, harga_satuan: 42229, subtotal: 4222900 }, { id: 64, qty: 200, harga_satuan: 13405, subtotal: 2681000 }] };
  const m = models();
  m.PenjualanInterior.findAll = async () => [a, b];
  m.PenjualanInterior.findAndCountAll = async () => ({ count: 2, rows: [b, a] });
  m.ProformaInvoice.findAll = async () => [
    { id: 51, penjualan_interior_id: 42, tanggal: '2025-12-01', nomor_sub_invoice: '00017/INV/CBM/12/2025', terms: '[{"tipe":"DP","jumlah":26073900,"persen":30}]', penjualan: a },
    { id: 52, penjualan_interior_id: 43, tanggal: '2025-12-03', nomor_sub_invoice: null, terms: '[{"tipe":"DP","jumlah":4864730,"persen":30}]', penjualan: b },
  ];
  m.InvoiceInterior.findAll = async () => [
    { id: 19, penjualan_interior_id: 43, tanggal: '2025-12-29', surat_jalan_ids: '[66,67,68,69,70,71,72]', penjualan: b },
    { id: 20, penjualan_interior_id: 43, tanggal: '2026-01-15', surat_jalan_ids: '[73,74,76]', penjualan: b },
  ];
  m.SuratJalanInterior.findAll = async () => [[66, 62, 19], [67, 62, 54], [68, 63, 90], [69, 64, 30], [70, 64, 30], [71, 64, 119], [72, 62, 25], [73, 64, 21], [74, 62, 2], [76, 63, 10]]
    .map(([id, itemId, qty]) => ({ id, items: [{ qty_kirim: qty, item: b.items.find(item => item.id === itemId) }] }));
  m.PembayaranInterior.findAll = async () => [
    { id: 49, penjualan_interior_id: 42, tanggal: '2025-12-01', jumlah: 26073900, penjualan: a },
    { id: 52, penjualan_interior_id: 43, tanggal: '2025-12-04', jumlah: 4864730, penjualan: b },
    ...[5986750, 3281180, 2083108].map((jumlah, i) => ({ id: 83 + i, penjualan_interior_id: 43, tanggal: '2025-12-11', jumlah, penjualan: b })),
  ];
  a.pembayarans = [{ jumlah: 86913000 }]; b.pembayarans = [{ jumlah: 16215768 }];
  m.PenjualanInterior.findByPk = async () => b;
  const router = route('penjualanInterior', m, process.env.INTERIOR_SOURCE_ROOT || root);
  const dec = await invoke(router, '/', { tanggal_dari: '2025-12-01', tanggal_sampai: '2025-12-31' });
  assert.equal(dec.summary.totalNilai, 23490000 + 13750907);
  assert.equal(dec.summary.totalPpn, 2583900 + 1512625);
  assert.equal(dec.summary.totalTagihan, 26073900 + 15263532);
  assert.equal(dec.summary.jumlahDokumen, 2);
  assert.equal(dec.summary.jumlahProyekInvoice, 2);
  assert.equal(dec.summary.rincianInvoice.reduce((s,d)=>s+d.dpp,0), dec.summary.totalNilai);
  assert.equal(dec.summary.rincianInvoice.find(d=>d.penjualanId===42).jenis, 'Sub-Invoice');
  assert.equal(dec.data.find(d=>d.id===43).ringkasanPembayaran.sisaTagihan, 32);
  assert.equal(dec.data.find(d=>d.id===43).ringkasanPembayaran.perluRekonsiliasi, true);
  const detail = await invoke(router, '/:id');
  assert.equal(detail.ringkasanPembayaran.sisaTagihan, 32);
  assert.equal(detail.status, 'COMPLETED');
  assert.equal(detail.ringkasanPembayaran.perluRekonsiliasi, true);
  const jan = await invoke(router, '/', { tanggal_dari: '2026-01-01', tanggal_sampai: '2026-01-31' });
  assert.equal(jan.summary.totalNilai, 857893);
  assert.equal(jan.summary.totalTagihan, 952268);
  assert.equal(jan.summary.rincianInvoice.length, 1);
  assert.equal(jan.summary.rincianInvoice[0].dpp, 857893);
  const basis = await createInvoiceBasis(m).load({ source: 'INTERIOR', to: '2026-01-31' });
  assert.equal(basis.balances.get('INTERIOR:43').due, 32);
  for (const amount of [16215800, 16215810]) {
    m.PenjualanInterior.findByPk = async () => ({ ...b, pembayarans: [{ jumlah: amount }] });
    const paid = await invoke(router, '/:id');
    assert.equal(paid.ringkasanPembayaran.sisaTagihan, 0);
    assert.equal(paid.ringkasanPembayaran.perluRekonsiliasi, false);
  }
  const many = models();
  const sales = Array.from({ length: 25 }, (_, i) => ({ id: 100 + i, tanggal: '2025-10-01', pakai_ppn: 0, items: [{ qty: 1, subtotal: 100 }] }));
  many.PenjualanInterior.findAll = async () => sales;
  many.InvoiceInterior.findAll = async () => sales.map(sale => ({ id: sale.id, tanggal: '2025-12-15', nomor_invoice: `INV-${sale.id}`, penjualan_interior_id: sale.id, penjualan: sale }));
  const manyRouter = route('penjualanInterior', many, process.env.INTERIOR_SOURCE_ROOT || root);
  const query = { tanggal_dari: '2025-12-01', tanggal_sampai: '2025-12-31' };
  const first = await invoke(manyRouter, '/', query);
  const second = await invoke(manyRouter, '/', { ...query, invoice_page: 2 });
  assert.equal(first.total, 0); // No projects created in December, but issued invoices still count.
  assert.equal(first.summary.totalNilai, 2500);
  assert.equal(first.summary.jumlahDokumen, 25);
  assert.equal(first.summary.jumlahProyekInvoice, 25);
  assert.equal(first.summary.rincianInvoice.length, 20);
  assert.equal(second.summary.rincianInvoice.length, 5);
  assert.equal(second.summary.totalNilai, first.summary.totalNilai);
  assert.equal(new Set([...first.summary.rincianInvoice, ...second.summary.rincianInvoice].map(d => d.id)).size, 25);
  assert.equal(second.summary.totalPpn, 0);
  const clamped = await invoke(manyRouter, '/', { ...query, invoice_page: 999 });
  assert.equal(clamped.summary.halamanInvoice, 2);
  for (const invoice_page of ['0', '-1', '1.5', 'x', '9007199254740992']) {
    assert.equal((await respond(manyRouter, '/', { ...query, invoice_page })).code, 400);
  }
  const empty = await invoke(manyRouter, '/', { tanggal_dari: '2026-02-01', tanggal_sampai: '2026-02-28' });
  assert.equal(empty.summary.totalNilai, 0);
  assert.equal(empty.summary.rincianInvoice.length, 0);
  assert.equal(empty.summary.totalHalamanInvoice, 1);
  console.log('FIXTURE DecemberDPP=37240907 VAT=4096525 GROSS=41337432 JanuaryDPP=857893 legacyDue=32 status=PASS');
  console.log('DETAILS pagination=25/20/5 bounds=PASS empty=PASS nonVAT=PASS paid=PASS legacyStatusPreserved=PASS');
}
if (require.main === module) reconcile().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { reconcile };
