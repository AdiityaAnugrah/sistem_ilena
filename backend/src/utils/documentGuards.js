const fail = (message, status = 409) => Object.assign(new Error(message), { status });

async function lockedSale(sequelize, Model, id, work) {
  return sequelize.transaction({ isolationLevel: 'READ COMMITTED' }, async transaction => {
    const sale = await Model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!sale) throw fail('Data tidak ditemukan', 404);
    return work(sale, transaction);
  });
}

function shipmentIds(document, { strict = false } = {}) {
  let values;
  if (document.surat_jalan_ids !== undefined && document.surat_jalan_ids !== null && document.surat_jalan_ids !== '') {
    try { values = typeof document.surat_jalan_ids === 'string' ? JSON.parse(document.surat_jalan_ids) : document.surat_jalan_ids; }
    catch { throw fail('Referensi Surat Jalan rusak. Periksa dokumen invoice.', 422); }
  } else values = document.surat_jalan_interior_id ? [document.surat_jalan_interior_id] : [];
  if (!Array.isArray(values) || values.some(id => !['string', 'number'].includes(typeof id) || !/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw fail('Referensi Surat Jalan tidak valid', strict ? 400 : 422);
  const ids = values.map(Number);
  if (strict && (!ids.length || new Set(ids).size !== ids.length)) throw fail('Pilih Surat Jalan yang unik dan tidak kosong', 400);
  return [...new Set(ids)];
}

function validateShipments(ids, rows, saleId) {
  const byId = new Map(rows.map(row => [Number(row.id), row]));
  for (const id of ids) {
    const row = byId.get(id);
    if (!row || (row.penjualan_interior_id !== undefined && Number(row.penjualan_interior_id) !== Number(saleId))) throw fail('Surat Jalan tidak ditemukan atau bukan milik proyek ini', 422);
    const invalidItem = shipped => {
      const item = shipped.item;
      if (!item) return true;
      const qty = Number(shipped.qty_kirim), ordered = Number(item.qty);
      const price = item.harga_satuan !== undefined && item.harga_satuan !== null ? Number(item.harga_satuan) : Number(item.subtotal) / ordered;
      return !Number.isSafeInteger(qty) || qty <= 0 || !Number.isSafeInteger(ordered) || ordered <= 0 || qty > ordered
        || !Number.isFinite(price) || price < 0
        || (item.penjualan_interior_id !== undefined && Number(item.penjualan_interior_id) !== Number(saleId));
    };
    if (!row.items?.length || row.items.some(invalidItem)) throw fail('Surat Jalan kosong atau item pengiriman tidak valid. Periksa dokumen.', 422);
  }
}

function sameFinancialItems(left = [], right = []) {
  if (!Array.isArray(left) || !Array.isArray(right)) throw fail('Daftar barang harus berupa array', 400);
  const normalized = rows => rows.map(row => JSON.stringify([
    String(row.barang_id || ''), String(row.varian_id || ''), String(row.varian_nama || ''),
    Number(row.qty), Number(row.harga_satuan), Number(row.diskon || 0),
  ])).sort().join('|');
  return normalized(left) === normalized(right);
}

function validateShipmentQuantities(rows) {
  const quantities = new Map();
  for (const row of rows) for (const shipped of row.items || []) {
    if (!shipped.item?.id) continue;
    const id = Number(shipped.item.id), used = (quantities.get(id) || 0) + Number(shipped.qty_kirim);
    if (used > Number(shipped.item.qty)) throw fail('Jumlah barang yang ditagihkan melebihi kuantitas proyek', 422);
    quantities.set(id, used);
  }
}

module.exports = { fail, lockedSale, shipmentIds, validateShipments, validateShipmentQuantities, sameFinancialItems };
