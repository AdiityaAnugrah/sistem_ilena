const { models, route } = require('./financeFixture.cjs');
function fixture(existing) {
  const m = models(), state = { parents: [], items: [], payments: [], invoices: [], refunds: [], payouts: [], destroyed: [] };
  let tail = Promise.resolve();
  m.sequelize.transaction = async () => {
    const prior = tail; let release; tail = new Promise(resolve => { release = resolve; });
    await prior;
    return { LOCK: { UPDATE: 'UPDATE' }, rollback: async () => release(), commit: async () => release() };
  };
  m.sequelize.query = async (_sql, options) => {
    if (!options?.transaction) throw Error('Order lock must use pinned transaction');
    return [{ locked: 1 }];
  };
  const parent = values => ({ ...values, async update(values) { Object.assign(this, values); }, toJSON() { return { ...this }; } });
  if (existing) { state.parents.push(parent(existing)); state.items.push({ id: 1, penjualan_online_id: 1, barang_id: 'SKU', qty: 1, harga_satuan: 100000, subtotal: 100000, toJSON() { return { ...this }; } }); }
  m.Barang = { findByPk: async () => null, findOne: async () => null };
  m.PenjualanOnline.findOne = async options => state.parents.find(row => row.id_pesanan === options.where.id_pesanan && row.is_test === options.where.is_test) || null;
  m.PenjualanOnline.create = async values => { const row = parent({ id: state.parents.length + 1, ...values }); state.parents.push(row); return row; };
  m.PenjualanOnlineItem.bulkCreate = async rows => state.items.push(...rows.map((row, i) => ({ id: i + 1, ...row, toJSON() { return { ...this }; } })));
  m.PenjualanOnlineItem.findAll = async () => state.items;
  m.PembayaranOnline.create = async row => { const result = { id: state.payments.length + 1, ...row }; state.payments.push(result); return result; };
  m.PembayaranOnline.findOrCreate = async options => {
    const previous = state.payments.find(row => row.penjualan_online_id === options.where.penjualan_online_id);
    return previous ? [previous, false] : [await m.PembayaranOnline.create({ ...options.defaults, ...options.where }), true];
  };
  for (const [model, key] of [['PembayaranOnline', 'payments'], ['InvoiceOnline', 'invoices'], ['ReturOnline', 'refunds'], ['PencairanOnline', 'payouts']]) {
    m[model].findOne = async () => state[key][0] || null;
    m[model].findAll = async () => state[key].map(row => ({ ...row, penjualan: { ...state.parents[0], items: state.items } }));
    m[model].destroy = async () => { state.destroyed.push(model); state[key] = []; };
  }
  const router = route('integrations', m);
  return { m, state, async call(body, method = 'post') {
    const path = method === 'delete' ? '/ilena-web-order/:orderId' : '/ilena-web-order';
    const handler = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ body, params: { orderId: 'ORDER' }, query: {}, get: () => '', ip: 'fixture' }, res);
    return res;
  } };
}
const payload = status => ({ order_id: 'ORDER', customer_name: 'Fixture', status, total: 100000, tanggal: '2026-10-01', items: [{ id: 'SKU', name: 'Item', quantity: 1, price: 100000 }] });
const existing = () => ({ id: 1, id_pesanan: 'ORDER', channel: 'WEBSITE', is_test: 0, tanggal: '2026-10-01', nama_pelanggan: 'Fixture', metode_pembayaran: 'MIDTRANS', status: 'DIPROSES', kurangi_stok: 0 });
module.exports = { fixture, payload, existing };
