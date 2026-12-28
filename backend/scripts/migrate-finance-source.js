async function migrateFinanceSource(db, apply = false) {
  const changes = {
    pembayaran_offline: { request_key: 'VARCHAR(100) NULL' },
    pembayaran_interior: { request_key: 'VARCHAR(100) NULL', metode: 'VARCHAR(30) NULL', rekening: 'VARCHAR(120) NULL' },
    retur_online: { sumber_refund: 'VARCHAR(20) NULL' },
  };
  const pending = [];
  for (const [table, columns] of Object.entries(changes)) {
    const [existing] = await db.query(`SHOW COLUMNS FROM \`${table}\``);
    for (const [column, type] of Object.entries(columns)) {
      if (existing.some(row => row.Field === column)) continue;
      pending.push(`${table}.${column}`);
      if (apply) await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`);
    }
  }
  for (const source of ['offline', 'interior']) {
    const table = `pembayaran_${source}`, name = `payment_${source}_request`;
    const [indexes] = await db.query(`SHOW INDEX FROM \`${table}\``);
    if (indexes.some(row => row.Key_name === name && Number(row.Non_unique) === 0)) continue;
    pending.push(name);
    if (apply) await db.query(`ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${name}\` (\`penjualan_${source}_id\`, request_key)`);
  }
  if (!apply || pending.length === 0) return { ready: pending.length === 0, pending, backfilled: 0 };
  const verified = await migrateFinanceSource(db, false);
  return { ...verified, applied: pending };
}

if (require.main === module) {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
  const host = process.env.DB_HOST;
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && !process.argv.includes('--deployment')) throw Error('Non-loopback migrations require --deployment');
  (async () => {
    const db = await require('mysql2/promise').createConnection({ host, port: process.env.DB_PORT || 3306,
      user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
    try {
      const result = await migrateFinanceSource(db, process.argv.includes('--apply'));
      console.log(JSON.stringify(result));
      if (!result.ready) process.exitCode = 1;
    } finally { await db.end(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { migrateFinanceSource };
