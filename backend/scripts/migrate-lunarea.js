async function migrateLunarea(db, apply = false) {
  const [saleColumns] = await db.query('SHOW COLUMNS FROM penjualan_offline');
  const [itemColumns] = await db.query('SHOW COLUMNS FROM penjualan_offline_items');
  const pending = [];
  const barangIdColumn = itemColumns.find(row => row.Field === 'barang_id');
  if (barangIdColumn && String(barangIdColumn.Null || '').toUpperCase() !== 'YES') {
    pending.push('penjualan_offline_items.barang_id:NULLABLE');
    if (apply) await db.query('ALTER TABLE penjualan_offline_items MODIFY COLUMN barang_id VARCHAR(50) NULL');
  }
  if (!saleColumns.some(row => row.Field === 'sumber')) {
    pending.push('penjualan_offline.sumber');
    if (apply) await db.query("ALTER TABLE penjualan_offline ADD COLUMN sumber ENUM('OFFLINE','LUNAREA') NOT NULL DEFAULT 'OFFLINE'");
  } else if (!String(saleColumns.find(row => row.Field === 'sumber').Type || '').includes('LUNAREA')) {
    pending.push('penjualan_offline.sumber:ENUM_LUNAREA');
    if (apply) await db.query("ALTER TABLE penjualan_offline MODIFY COLUMN sumber ENUM('OFFLINE','LUNAREA') NOT NULL DEFAULT 'OFFLINE'");
  }
  if (!saleColumns.some(row => row.Field === 'ppn_persen_default')) {
    pending.push('penjualan_offline.ppn_persen_default');
    if (apply) await db.query('ALTER TABLE penjualan_offline ADD COLUMN ppn_persen_default TINYINT NOT NULL DEFAULT 0');
  }
  if (!itemColumns.some(row => row.Field === 'nama_barang')) {
    pending.push('penjualan_offline_items.nama_barang');
    if (apply) await db.query('ALTER TABLE penjualan_offline_items ADD COLUMN nama_barang VARCHAR(150) NULL');
  }
  if (!itemColumns.some(row => row.Field === 'kode_barang')) {
    pending.push('penjualan_offline_items.kode_barang');
    if (apply) await db.query('ALTER TABLE penjualan_offline_items ADD COLUMN kode_barang VARCHAR(50) NULL');
  }
  if (!itemColumns.some(row => row.Field === 'deskripsi')) {
    pending.push('penjualan_offline_items.deskripsi');
    if (apply) await db.query('ALTER TABLE penjualan_offline_items ADD COLUMN deskripsi TEXT NULL');
  }
  if (!itemColumns.some(row => row.Field === 'berat_kg')) {
    pending.push('penjualan_offline_items.berat_kg');
    if (apply) await db.query('ALTER TABLE penjualan_offline_items ADD COLUMN berat_kg DECIMAL(10,2) NULL');
  }
  if (!apply || pending.length === 0) return { ready: pending.length === 0, pending };
  const verified = await migrateLunarea(db, false);
  return { ...verified, applied: pending };
}
if (require.main === module) {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
  const host = process.env.DB_HOST;
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && !process.argv.includes('--deployment')) throw Error('Non-loopback migration requires --deployment');
  (async () => {
    const db = await require('mysql2/promise').createConnection({ host, port: process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
    try { const result = await migrateLunarea(db, process.argv.includes('--apply')); console.log(JSON.stringify(result)); if (!result.ready) process.exitCode = 1; }
    finally { await db.end(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { migrateLunarea };
