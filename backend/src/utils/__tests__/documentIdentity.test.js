const { isNonFaktur, documentNumber, documentPresentation } = require('../documentIdentity');
const {
  generateHTMLInvoice, generateHTMLProforma, generateHTMLSubInvoice, generateHTMLSuratJalan,
  generateHTMLSuratPengantar, generateHTMLSuratPengantarInterior,
} = require('../htmlGenerator');
const { invoiceFixture } = require('../../../tests/invoiceFixture.cjs');
const path = require('path');

const sale = faktur => ({ faktur, nama_penerima: 'Customer', nama_customer: 'Customer',
  no_npwp: 'TAX-IDENTITY-123', nama_npwp: 'Tax legal name', nama_pt_npwp: 'Tax legal name',
  items: [{ nama_barang: 'Barang', barang: { nama: 'Barang' }, qty: 2, harga_satuan: 10000, subtotal: 20000 }] });
const data = faktur => ({ nomor_invoice: 'NF0035/INV/CBM/11/2026', nomor_proforma: '0035/PRO-INV/CBM/11/2026',
  nomor_sub_invoice: 'NF0036/INV/ILENA/11/2026', tanggal: '2026-11-01',
  terms: '[{"tipe":"DP","persen":30}]', tipe: 'DP', penjualan: sale(faktur) });

test.each([
  ['Invoice', generateHTMLInvoice, () => ({ ...data('FAKTUR'), penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
  ['Proforma Invoice', generateHTMLProforma, () => ({ ...data('FAKTUR'), penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
  ['Sub-Invoice', generateHTMLSubInvoice, () => ({ ...data('FAKTUR'), penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
  ['Surat Jalan', generateHTMLSuratJalan, () => ({ nomor_surat: '0035/SJ/12/2026', tanggal: '2026-12-01', penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
  ['Surat Pengantar Offline', generateHTMLSuratPengantar, () => ({ nomor_sp: '0035/SP/12/2026', tanggal: '2026-12-01', penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
  ['Surat Pengantar Interior', generateHTMLSuratPengantarInterior, () => ({ nomor_surat: '0035/SP/12/2026', tanggal: '2026-12-01', items: sale('FAKTUR').items, penjualan: { ...sale('FAKTUR'), status: 'DIBATALKAN' } })],
])('%s displays a cancellation watermark without a paid watermark', (_label, render, fixture) => {
  const html = render(fixture());
  expect(html).toContain('aria-label="Dokumen dibatalkan"');
  expect(html).toContain('DIBATALKAN</p>');
  expect(html).not.toContain('<p>LUNAS</p>');
});

test('completed Invoice keeps its LUNAS watermark', () => {
  const html = generateHTMLInvoice({ ...data('FAKTUR'), penjualan: { ...sale('FAKTUR'), status: 'COMPLETED' } });
  expect(html).toContain('<p>LUNAS</p>');
  expect(html).not.toContain('aria-label="Dokumen dibatalkan"');
});

test.each(['NON_FAKTUR', 'NON FAKTUR', 'non-faktur', ' NF '])('explicit NF status: %s', status => {
  expect(isNonFaktur(sale(status))).toBe(true);
  expect(documentNumber('TESTNF0035/INV/cbm/11/2026', sale(status))).toBe('TESTNF0035/INV/11/2026');
});

test('only exact company segments change; stored data and unknown status remain intact', () => {
  const doc = data('NON_FAKTUR');
  const serialized = JSON.stringify(doc);
  expect(documentPresentation(doc).nomor_proforma).toBe('0035/PRO-INV/11/2026');
  expect(JSON.stringify(doc)).toBe(serialized);
  expect(documentNumber('CBM-001/INV/11/2026', doc.penjualan)).toBe('CBM-001/INV/11/2026');
  expect(documentNumber(null, doc.penjualan)).toBeNull();
  expect(documentPresentation(data('FAKTUR')).nomor_invoice).toContain('/CBM/');
  expect(isNonFaktur({ pakai_ppn: 0 })).toBe(false);
});

test.each(['NON_FAKTUR', 'FAKTUR'])('Surat Jalan brand identity follows document type: %s', faktur => {
  const html = generateHTMLSuratJalan({
    nomor_surat: '0035/SJ/CBM/12/2026',
    tanggal: '2026-12-01',
    penjualan: sale(faktur),
  });
  if (faktur === 'NON_FAKTUR') {
    expect(html).not.toContain('CV.CATUR BHAKTI MANDIRI');
    expect(html).not.toContain('Kawasan Industri BSB');
    expect(html).not.toContain('Ilena Furniture');
    expect(html).not.toContain('alt="Logo"');
    expect(html).not.toContain('alt="Stempel"');
  } else {
    expect(html).toContain('CV.CATUR BHAKTI MANDIRI');
    expect(html).toContain('Kawasan Industri BSB');
    expect(html).toContain('Ilena Furniture');
    expect(html).toContain('alt="Logo"');
    expect(html).toContain('alt="Stempel"');
  }
  expect(html).toContain('SURAT JALAN NO. 0035/SJ/CBM/12/2026');
  expect(html).toContain('Customer');
});

test.each(['FAKTUR', 'NON_FAKTUR'])('Lunarea invoice keeps the correct transfer account for %s', faktur => {
  const html = generateHTMLInvoice({ ...data(faktur), penjualan: { ...sale(faktur), sumber: 'LUNAREA' } });
  if (faktur === 'FAKTUR') {
    expect(html).toContain('Bank BRI');
    expect(html).toContain('003401001574304');
    expect(html).toContain('CV Catur Bhakti Mandiri');
    expect(html).not.toContain('BCA 8715898787');
  } else {
    expect(html).toContain('Bank PERMATA');
    expect(html).toContain('Bank PERMATA 4119915657 a.n. EL LIE PURNAMA');
    expect(html).not.toContain('A.c');
    expect(html).toContain('4119915657');
    expect(html).not.toContain('BCA 8715883488');
    expect(html).not.toContain('003401001574304');
  }
});

test.each([
  ['Invoice', generateHTMLInvoice],
  ['Proforma Invoice', generateHTMLProforma],
  ['Sub-Invoice', generateHTMLSubInvoice],
])('%s uses the Permata account for Non-Faktur only', (label, render) => {
  const nfHtml = render(data('NON_FAKTUR'));
  const fakturHtml = render(data('FAKTUR'));
  expect(nfHtml).toContain('Bank PERMATA 4119915657 a.n. EL LIE PURNAMA');
  expect(nfHtml).not.toContain('BCA 8715883488');
  expect(fakturHtml).toContain('BCA 8715898787 a.n. CATUR BHAKTI MANDIRI');
});

test.each([['INV', generateHTMLInvoice], ['SJ', generateHTMLSuratJalan]])('%s NF removes ILENA from product details only', (label, render) => {
  const createDoc = faktur => {
    const product = {
      kode_barang: 'ILENA-KD-01', nama_barang: 'ILENA Sofa', varian_nama: 'ILENA Walnut',
      qty: 1, harga_satuan: 500, subtotal: 500,
    };
    return label === 'INV'
      ? { ...data(faktur), penjualan: { ...sale(faktur), items: [product] } }
      : { nomor_surat: '0035/SJ/CBM/12/2026', tanggal: '2026-12-01', penjualan: { ...sale(faktur), items: [product] } };
  };
  const nfHtml = render(createDoc('NON_FAKTUR'));
  const fakturHtml = render(createDoc('FAKTUR'));
  const productRows = html => html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || html;
  expect(productRows(nfHtml)).not.toContain('ILENA');
  expect(productRows(nfHtml)).toContain('KD-01');
  expect(productRows(nfHtml)).toContain('SOFA');
  expect(productRows(fakturHtml)).toContain('ILENA-KD-01');
  expect(productRows(fakturHtml)).toContain('ILENA SOFA');
});

test('Lunarea invoice prints manual variant, cm dimensions, and kg weight', () => {
  const html = generateHTMLInvoice({ ...data('FAKTUR'), penjualan: { ...sale('FAKTUR'), sumber: 'LUNAREA', items: [{
    nama_barang: 'Meja', kode_barang: 'M-1', varian_nama: 'Walnut', deskripsi: JSON.stringify({ dimensi: { asli: { panjang: '120', lebar: '60', tinggi: '75', satuan: 'cm' } } }),
    berat_kg: 24, qty: 1, harga_satuan: 500000, subtotal: 500000,
  }] } });
  expect(html).toContain('(WALNUT)');
  expect(html).toContain('Ukuran: 120 x 60 x 75 cm');
  expect(html).toContain('Berat: 24 kg');
});

describe.each([generateHTMLInvoice, generateHTMLProforma, generateHTMLSubInvoice])('%p identity rendering', render => {
  test('NF has neutral header and number, no tax identity; customer and amount survive', () => {
    const html = render(data('NON_FAKTUR'));
    for (const text of ['/CBM/', '/ILENA/', 'CV.CATUR BHAKTI MANDIRI', 'Kawasan Industri BSB',
      'alt="Logo"', 'TAX-IDENTITY-123', 'Tax legal name', 'Ilena Furniture', 'NPWP/NIK', 'NIK/NPWP']) {
      expect(html).not.toContain(text);
    }
    expect(html).toContain('Customer');
    expect(html).toContain(render === generateHTMLSubInvoice ? 'Rp 6.000' : 'Rp 20.000');
  });
  test('Faktur retains company header, logo, document number and tax identity', () => {
    const html = render(data('FAKTUR'));
    expect(html).toContain('CV.CATUR BHAKTI MANDIRI');
    expect(html).toContain('alt="Logo"');
    expect(html).toContain('TAX-IDENTITY-123');
    expect(html).toContain('Ilena Furniture');
  });
});

test.each(['NON_FAKTUR', 'FAKTUR'])('Proforma/Sub email metadata uses presentation number: %s', async faktur => {
  const sent = [];
  const f = invoiceFixture(path.resolve(__dirname, '../../../..'), 'dokumen', {
    numbered: true, imports: {
      '../utils/htmlGenerator': { generateHTMLProforma, generateHTMLSubInvoice },
      '../utils/htmlToPdf': { htmlToPdf: async () => Buffer.from('test-pdf') },
      '../utils/mailer': { sendDocumentEmail: async message => sent.push(message) },
    },
  });
  Object.assign(f.proforma, data(faktur));
  for (const url of ['/proforma/:id/email', '/proforma/:id/sub-invoice/email']) {
    const result = await f.call('post', url, { email: 'fixture@example.test' });
    expect(result.status).toBe(200);
  }
  expect(sent).toHaveLength(2);
  for (const message of sent) {
    expect(message.unbranded).toBe(faktur === 'NON_FAKTUR');
    expect(message.nomor.includes('/CBM/') || message.nomor.includes('/ILENA/')).toBe(faktur === 'FAKTUR');
    expect(message.subject).toContain(message.nomor);
    expect(message.pdfFilename).toContain(message.nomor.replace(/\//g, '-'));
  }
});

test('NF document email omits branded body and logo attachment, Faktur keeps both', async () => {
  const { sendDocumentEmail, transporter } = require('../mailer');
  const send = jest.spyOn(transporter, 'sendMail').mockResolvedValue({});
  try {
    for (const unbranded of [true, false]) {
      await sendDocumentEmail({ to: 'fixture@example.test', subject: 'Test', tipeLabel: 'Invoice',
        nomor: '0035/INV/11/2026', pdfBuffer: Buffer.from('test-pdf'), unbranded });
      const message = send.mock.calls.at(-1)[0];
      expect(message.html.includes('Catur Bhakti Mandiri')).toBe(!unbranded);
      expect(message.html.includes('Kawasan Industri BSB')).toBe(!unbranded);
      expect(message.attachments.some(attachment => attachment.cid === 'company_logo')).toBe(!unbranded);
      expect(message.attachments.some(attachment => attachment.contentType === 'application/pdf')).toBe(true);
    }
  } finally { send.mockRestore(); }
});

test.each(['NON_FAKTUR', 'FAKTUR'])('Offline/Online/Interior invoice print and email: %s', async faktur => {
  const sent = [];
  const f = invoiceFixture(path.resolve(__dirname, '../../../..'), 'dokumen', {
    imports: {
      '../utils/htmlGenerator': { generateHTMLInvoice },
      '../utils/htmlToPdf': { htmlToPdf: async () => Buffer.from('test-pdf') },
      '../utils/mailer': { sendDocumentEmail: async message => sent.push(message) },
    },
  });
  const doc = data(faktur);
  doc.penjualan.nama_pelanggan = 'Customer';
  const invoice = { ...doc, toJSON: () => JSON.parse(JSON.stringify(doc)) };
  for (const model of ['Invoice', 'InvoiceOnline', 'InvoiceInterior']) {
    f.models[model].findByPk = async () => invoice;
    f.models[model].update = async () => {};
  }
  for (const channel of ['invoice', 'invoice-online', 'invoice-interior']) {
    const response = await f.call('get', `/${channel}/:id/print`);
    expect(response.status).toBe(200);
    expect(response.body.includes('/CBM/')).toBe(faktur === 'FAKTUR');
    expect(response.body.includes('CV.CATUR BHAKTI MANDIRI')).toBe(faktur === 'FAKTUR');
  }
  for (const channel of ['invoice', 'invoice-interior']) {
    const response = await f.call('post', `/${channel}/:id/email`, {email: 'fixture@example.test'});
    expect(response.status).toBe(200);
  }
  expect(sent).toHaveLength(2);
  for (const message of sent) {
    expect(message.nomor.includes('/CBM/')).toBe(faktur === 'FAKTUR');
    expect(message.unbranded).toBe(faktur === 'NON_FAKTUR');
  }
});

test.each(['generatePDFInvoice', 'generatePDFProforma'])('%s legacy PDF identity matches HTML', name => {
  const fs = require('fs');
  const vm = require('vm');
  const filename = path.resolve(__dirname, '../pdfGenerator.js');
  const localRequire = require('module').createRequire(filename);
  for (const faktur of ['NON_FAKTUR', 'FAKTUR']) {
    const text = [];
    let doc;
    doc = new Proxy({ y: 140 }, { get: (target, key) => key in target ? target[key]
      : (...args) => { if (key === 'text') text.push(String(args[0])); return doc; } });
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { module, Buffer, console,
      require: dependency => dependency === 'pdfkit' ? function () { return doc; } : localRequire(dependency),
    }, {filename});
    const headers = {};
    module.exports[name]({ setHeader: (key, value) => { headers[key] = value; } }, data(faktur));
    const output = text.join('\n');
    expect(output.includes('CATUR BHAKTI MANDIRI')).toBe(faktur === 'FAKTUR');
    expect(output.includes('TAX-IDENTITY-123')).toBe(faktur === 'FAKTUR');
    expect(output.includes('Bank PERMATA 4119915657 a.n. EL LIE PURNAMA')).toBe(faktur === 'NON_FAKTUR');
    expect(output.includes('BCA 8715883488')).toBe(false);
    expect(headers['Content-Disposition'].includes('-CBM-')).toBe(faktur === 'FAKTUR');
  }
});
