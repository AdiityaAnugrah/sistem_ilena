const { Op } = require('sequelize');
const { fail } = require('./documentGuards');

async function assertUnposted(models, source, id, transaction) {
  const suffix = { offline: 'Offline', interior: 'Interior', online: 'Online' }[source];
  const parent = models[`Penjualan${suffix}`];
  const sale = await parent.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!sale || Number(sale.is_test) === 1) return;
  const where = { [`penjualan_${source}_id`]: id };
  const invoice = source === 'offline' ? models.Invoice : models[`Invoice${suffix}`];
  const targets = [invoice, models[`Pembayaran${suffix}`]];
  if (source === 'online') targets.push(models.ReturOnline, models.PencairanOnline);
  if (source === 'offline') targets.push(models.ReturOffline);
  for (const Model of targets) {
    if (await Model.findOne({ where, transaction })) throw fail('Transaksi terbukukan dipertahankan. Gunakan koreksi/refund, bukan penghapusan riwayat.', 409);
  }
  if (source === 'interior' && await models.ProformaInvoice.findOne({ where: { ...where, nomor_sub_invoice: { [Op.ne]: null } }, transaction })) {
    throw fail('Proyek memiliki Sub-Invoice terbit; riwayat dipertahankan.', 409);
  }
}

module.exports = { assertUnposted };
