const TABLES = ['penjualan_offline', 'penjualan_interior', 'penjualan_online'];

async function migrateCancelledSales(db, apply = false) {
  const pending = [];
  for (const table of TABLES) {
    const [columns] = await db.query(`SHOW COLUMNS FROM ${table}`);
    const status = columns.find(row => row.Field === 'status');
    if (!status) throw new Error(`Kolom ${table}.status tidak ditemukan`);
    if (!String(status.Type || '').includes('DIBATALKAN')) {
      pending.push(`${table}.status:ENUM_DIBATALKAN`);
      if (apply) await db.query(`ALTER TABLE ${table} MODIFY COLUMN status ENUM('DRAFT','ACTIVE','COMPLETED','DIBATALKAN') NOT NULL DEFAULT 'DRAFT'`);
    }
    for (const [name, definition] of [
      ['alasan_batal', 'TEXT NULL'],
      ['dibatalkan_pada', 'DATETIME NULL'],
      ['dibatalkan_oleh', 'INT NULL'],
    ]) {
      if (!columns.some(row => row.Field === name)) {
        pending.push(`${table}.${name}`);
        if (apply) await db.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      }
    }
  }
  if (!apply || pending.length === 0) return { ready: pending.length === 0, pending };
  const verified = await migrateCancelledSales(db, false);
  return { ...verified, applied: pending };
}

if (require.main === module) {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
  const host = process.env.DB_HOST;
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && !process.argv.includes('--deployment')) throw Error('Non-loopback migration requires --deployment');
  (async () => {
    const db = await require('mysql2/promise').createConnection({ host, port: process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
    try { const result = await migrateCancelledSales(db, process.argv.includes('--apply')); console.log(JSON.stringify(result)); if (!result.ready) process.exitCode = 1; }
    finally { await db.end(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { migrateCancelledSales };
