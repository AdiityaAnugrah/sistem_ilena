const path = require('path'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const source = process.env.INTERIOR_SOURCE_ROOT || root;
const { invoiceFixture } = require('../invoiceFixture.cjs');
const html = require(path.join(root, 'backend/src/utils/htmlGenerator'));
function amount(body, label) {
  const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(match => [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cell[1].replace(/<[^>]*>/g, '').trim()));
  const row = rows.find(row => row.length === 2 && row[0] === label);
  return row ? Number(row[1].replace(/[^\d-]/g, '')) : null;
}
async function check() {
  let checked = 0;
  for (const [rate, unit, qty, shipped, assembly, delivery] of [[11, 10005, 3, 3, 0, 0], [10, 10005, 3, 3, 0, 0], [0, 10005, 3, 3, 0, 0], [11, 10005, 10, 3, 1000, 500], [11, 13405, 200, 179, 0, 0]]) {
    let emailedHtml;
    const fixture = invoiceFixture(source, 'dokumen', { imports: {
      '../utils/htmlGenerator': html,
      '../utils/htmlToPdf': { htmlToPdf: async value => { emailedHtml = value; return Buffer.from('fixture'); } },
      '../utils/mailer': { sendDocumentEmail: async () => {} },
    } });
    const item = { id: 1, kode_barang: 'TEST', nama_barang: 'Item', harga_satuan: unit, qty, subtotal: unit * qty };
    const sale = { id: 1, pakai_ppn: rate ? 1 : 0, ppn_persen: rate || null, faktur: rate ? 'FAKTUR' : 'NON_FAKTUR', items: [item], biaya_assembly: assembly, biaya_kirim: delivery };
    const inv = { id: 1, penjualan_interior_id: 1, nomor_invoice: 'INV-TEST', tanggal: '2025-12-29', surat_jalan_ids: '[1]', penjualan: sale };
    fixture.models.InvoiceInterior.findByPk = async () => ({ toJSON: () => inv });
    fixture.models.SuratJalanInterior.findAll = async () => [{ id: 1, penjualan_interior_id: 1, nomor_surat: 'SJ-TEST', items: [{ item, qty_kirim: shipped }] }];
    fixture.models.PenjualanInteriorItem.findAll = async () => [item];
    const print = await fixture.call('get', '/invoice-interior/:id/print');
    assert.equal(print.status, 200);
    const dpp = unit * shipped, grossGoods = Math.round(unit * (1 + rate / 100)) * shipped;
    const costs = Math.round(assembly * shipped / qty) + Math.round(delivery * shipped / qty);
    assert.equal(amount(print.body, rate ? 'DASAR PENGENAAN PAJAK' : 'SUBTOTAL'), dpp);
    assert.equal(amount(print.body, 'TOTAL INVOICE'), grossGoods + costs);
    if (rate) assert.equal(amount(print.body, `PPN ${rate}%`), grossGoods - dpp);
    else assert.equal(amount(print.body, 'PPN 11%'), null);
    const email = await fixture.call('post', '/invoice-interior/:id/email', { email: 'fixture@example.invalid' });
    assert.equal(email.status, 200);
    assert.equal(emailedHtml, print.body);
    assert.equal(fixture.writes.length, 0);
    checked++;
  }
  console.log(`DPP_PRINT cases=${checked} printEmailParity=PASS netExcludesVat=PASS unitRounding=PASS costs=PASS writes=0`);
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check };
