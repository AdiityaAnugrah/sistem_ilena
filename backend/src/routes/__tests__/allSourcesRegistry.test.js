const { models, route, respond } = require('../../../tests/financeFixture.cjs');

test('All Sales registry keeps Lunarea separate from Offline and links its detail source', async () => {
  const m = models(), queries = [];
  const sale = { id: 44, sumber: 'LUNAREA', is_test: 0, nama_penerima: 'Lunarea fixture', no_po: 'L-44', faktur: 'FAKTUR', status: 'ACTIVE',
    items: [{ id: 1, qty: 1, harga_satuan: 100000, subtotal: 100000 }] };
  m.Invoice.findAll = async options => options.include?.[0]?.where?.sumber === 'LUNAREA'
    ? [{ id: 5, penjualan_offline_id: 44, tanggal: '2026-12-14', nomor_invoice: '0062/INV/12/2026', ppn_persen: 11, penjualan: sale }]
    : [];
  m.sequelize.query = async (sql, options) => {
    queries.push({ sql, options });
    return sql.includes('AS combined') ? [{ total: 1 }] : [{ id: 44, sumber: 'LUNAREA', tanggal: '2026-12-14', nama_customer: 'Lunarea fixture', no_po: 'L-44', faktur: 'FAKTUR', status: 'ACTIVE', jumlah_item: 1 }];
  };
  const response = await respond(route('penjualan', m), '/semua', { sumber: 'LUNAREA' });
  expect(response.code).toBe(200);
  expect(response.body.data[0]).toMatchObject({ id: 44, sumber: 'LUNAREA', nama_customer: 'Lunarea fixture' });
  expect(queries[0].sql).toContain("sumber = 'LUNAREA'");
  expect(queries[0].sql).not.toContain("'OFFLINE' AS sumber");
});

test('All Documents registry labels shared offline-table SJ as Lunarea and filters it', async () => {
  const m = models(), router = route('publicSurat', m);
  m.SuratJalan.findAll = async () => [{ id: 9, nomor_surat: '0062/SJ/12/2026', penjualan_offline_id: 44, tanggal: '2026-12-14',
    penjualan: { id: 44, sumber: 'LUNAREA', is_test: 0, nama_penerima: 'Lunarea fixture', no_po: 'L-44' } }];
  const response = await respond(router, '/', { sumber: 'LUNAREA' });
  expect(response.code).toBe(200);
  expect(response.body.data).toHaveLength(1);
  expect(response.body.data[0]).toMatchObject({ sumber: 'LUNAREA', tipe: 'Surat Jalan', penjualan_id: 44 });
});
