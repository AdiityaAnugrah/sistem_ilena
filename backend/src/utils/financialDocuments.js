function selectLatestBySale(rows = [], foreignKey, to) {
  const latest = new Map();
  for (const row of rows) {
    if (to && String(row.tanggal) > to) continue;
    const id = Number(row[foreignKey] || row.penjualan?.id);
    if (!id) continue;
    const previous = latest.get(id);
    if (!previous || String(row.tanggal) > String(previous.tanggal) || (String(row.tanggal) === String(previous.tanggal) && Number(row.id) > Number(previous.id))) latest.set(id, row);
  }
  return [...latest.values()];
}
function selectFirstBySale(rows = [], foreignKey, to) {
  const first = new Map();
  for (const row of [...rows].filter(row => !to || String(row.tanggal) <= to)
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)) || Number(a.id) - Number(b.id))) {
    const id = Number(row[foreignKey] || row.penjualan?.id);
    if (id && !first.has(id)) first.set(id, row);
  }
  return [...first.values()];
}

function uniqueRecords(rows = []) {
  const seen = new Set();
  return rows.filter(row => {
    if (row.id == null) return true;
    const key = String(row.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

module.exports = { selectLatestBySale, selectFirstBySale, uniqueRecords };
