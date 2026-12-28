const { migrateCancelledSales } = require('../migrate-cancelled-sales');

const tableNames = ['penjualan_offline', 'penjualan_interior', 'penjualan_online'];

function createFakeDatabase({ ignoreAlterFor = '' } = {}) {
  const schema = Object.fromEntries(tableNames.map(table => [table, [
    { Field: 'status', Type: "enum('DRAFT','ACTIVE','COMPLETED')", Null: 'NO', Default: 'DRAFT' },
  ]]));
  return {
    schema,
    async query(sql) {
      const show = sql.match(/^SHOW COLUMNS FROM (\w+)$/i);
      if (show) return [[...schema[show[1]]]];

      const modify = sql.match(/^ALTER TABLE (\w+) MODIFY COLUMN status /i);
      if (modify) {
        if (ignoreAlterFor === `${modify[1]}.status`) return [{ affectedRows: 0 }];
        schema[modify[1]][0].Type = "enum('DRAFT','ACTIVE','COMPLETED','DIBATALKAN')";
        return [{ affectedRows: 0 }];
      }
      const add = sql.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+) (.+)$/i);
      if (add) {
        if (`${add[1]}.${add[2]}` === ignoreAlterFor) return [{ affectedRows: 0 }];
        schema[add[1]].push({ Field: add[2], Type: add[3].split(' ')[0], Null: 'YES', Default: null });
        return [{ affectedRows: 0 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

test('dry-run lists the changes without claiming that the migration is ready', async () => {
  const db = createFakeDatabase();
  const result = await migrateCancelledSales(db, false);
  expect(result.ready).toBe(false);
  expect(result.pending).toHaveLength(12);
  expect(db.schema.penjualan_offline).toHaveLength(1);
});

test('apply re-reads the schema and confirms all cancellation fields and enum values', async () => {
  const result = await migrateCancelledSales(createFakeDatabase(), true);
  expect(result.ready).toBe(true);
  expect(result.pending).toEqual([]);
  expect(result.applied).toHaveLength(12);
});

test('apply fails verification if an ALTER reports success but the column remains absent', async () => {
  const result = await migrateCancelledSales(createFakeDatabase({ ignoreAlterFor: 'penjualan_interior.alasan_batal' }), true);
  expect(result.ready).toBe(false);
  expect(result.pending).toContain('penjualan_interior.alasan_batal');
});

test('migration stops if a required status column is missing', async () => {
  const db = createFakeDatabase();
  db.schema.penjualan_online = db.schema.penjualan_online.filter(row => row.Field !== 'status');
  await expect(migrateCancelledSales(db, true)).rejects.toThrow('penjualan_online.status tidak ditemukan');
});

