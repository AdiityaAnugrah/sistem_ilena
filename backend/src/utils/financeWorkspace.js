const { uniqueRecords } = require('./financialDocuments');
const money = value => Math.round(Number(value || 0));
const ACCOUNTS = {
  '1101': 'Kas Tunai', '1102': 'Bank / Transfer', '1103': 'QRIS', '1104': 'EDC / Kartu',
  '1105': 'Marketplace (akun lama)', '1106': 'Dana Marketplace / Gateway', '1109': 'Kas/Bank Belum Diklasifikasi',
  '1201': 'Piutang Usaha', '2101': 'PPN Keluaran', '2102': 'Uang Muka Customer',
  '4101': 'Penjualan Offline', '4104': 'Penjualan Lunarea', '4204': 'Retur Lunarea', '4102': 'Penjualan Interior', '4103': 'Penjualan Online',
  '4201': 'Retur Offline', '4202': 'Retur Interior', '4203': 'Retur Online', '6101': 'Biaya Marketplace / Gateway',
};
const VIEWS = ['ringkasan', 'penjualan', 'uangMuka', 'kasBank', 'marketplace', 'laporan'];

function buildFinanceWorkspace(data, { from = '', to = '', view = 'ringkasan', account = '' } = {}) {
  const throughEnd = row => !to || row.tanggal <= to;
  const inPeriod = row => throughEnd(row) && (!from || row.tanggal >= from);
  const accounts = new Map();
  const advances = new Map();
  const cashRows = [], gatewayRows = [];
  const metadata = event => ({ id: event.id, date: event.tanggal, source: event.sumber,
    customer: event.customer || 'Tanpa Nama', reference: event.referensi || '-',
    description: event.keterangan || event.jenis, project: event.no_po || event.sale?.no_po || event.sale?.id_pesanan || '-', detail_url: event.detail_url });
  for (const event of uniqueRecords(data.journal).filter(throughEnd)) {
    const lines = new Map();
    for (const line of event.lines) {
      const existing = lines.get(line.account_code) || { account_code: line.account_code, debit: 0, kredit: 0 };
      existing.debit += line.debit; existing.kredit += line.kredit;
      lines.set(line.account_code, existing);
    }
    for (const line of lines.values()) {
      const code = line.account_code;
      if (!accounts.has(code)) accounts.set(code, { id: code, account: code, description: ACCOUNTS[code] || code, opening: 0, debit: 0, credit: 0, closing: 0 });
      const row = accounts.get(code);
      if (from && event.tanggal < from) row.opening += line.debit - line.kredit;
      else { row.debit += line.debit; row.credit += line.kredit; }
      row.closing += line.debit - line.kredit;
      if (code === '2102') {
        const key = `${event.sumber}:${event.saleId}`;
        if (!advances.has(key)) advances.set(key, { ...metadata(event), id: key, opening: 0, incoming: 0, outgoing: 0, closing: 0 });
        const advance = advances.get(key);
        if (from && event.tanggal < from) advance.opening += line.kredit - line.debit;
        else { advance.incoming += line.kredit; advance.outgoing += line.debit; }
        advance.closing += line.kredit - line.debit;
      }
      if (!inPeriod(event) || (!line.debit && !line.kredit)) continue;
      const entry = { ...metadata(event), id: `${event.id}:${code}`, account: code,
        description: `${ACCOUNTS[code] || code} · ${event.keterangan || event.jenis}`,
        incoming: money(line.debit), outgoing: money(line.kredit) };
      if (/^110[1-59]$/.test(code)) cashRows.push(entry);
      if (code === '1106') gatewayRows.push(entry);
    }
  }
  const sales = [...uniqueRecords(data.documents).map(row => ({ row, sign: 1 })), ...uniqueRecords(data.credits).map(row => ({ row, sign: -1 }))]
    .filter(({ row }) => inPeriod(row)).map(({ row, sign }) => ({ ...metadata(row),
      net: money(sign * row.net), tax: money(sign * row.tax), gross: money(sign * row.gross) }));
  const total = (rows, field) => money(rows.reduce((sum, row) => sum + Number(row[field] || 0), 0));
  const accountRows = [...accounts.values()].map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'number' ? money(value) : value])));
  const byAccount = code => accounts.get(code) || { opening: 0, debit: 0, credit: 0, closing: 0 };
  const advanceRows = [...advances.values()].filter(row => row.opening || row.incoming || row.outgoing || row.closing);
  const cashAccounts = accountRows.filter(row => /^110[1-59]$/.test(row.account) && (!account || row.account === account));
  const summary = { cashOpening: total(cashAccounts, 'opening'), cashIn: total(cashAccounts, 'debit'), cashOut: total(cashAccounts, 'credit'), cashClosing: total(cashAccounts, 'closing'),
    sales: total(sales, 'net'), tax: total(sales, 'tax'), billed: total(sales, 'gross'),
    receivable: money(uniqueRecords(data.entries).filter(throughEnd).reduce((sum, row) => sum + row.debit - row.kredit, 0)),
    advance: total(advanceRows, 'closing'), advanceOpening: total(advanceRows, 'opening'),
    advanceIn: total(advanceRows, 'incoming'), advanceUsed: total(advanceRows, 'outgoing'),
    bankIn: money(byAccount('1102').debit), bankOut: money(byAccount('1102').credit),
    gateway: money(byAccount('1106').closing), gatewayOpening: money(byAccount('1106').opening),
    gatewayIn: money(byAccount('1106').debit), gatewayOut: money(byAccount('1106').credit),
    gatewayFees: money(byAccount('6101').debit - byAccount('6101').credit),
    unclassified: money(byAccount('1109').closing),
    debit: total(accountRows, 'debit'), credit: total(accountRows, 'credit'),
  };
  const rows = view === 'penjualan' ? sales : view === 'uangMuka' ? advanceRows
    : view === 'kasBank' ? cashRows.filter(row => !account || row.account === account)
      : view === 'marketplace' ? gatewayRows : view === 'laporan' ? accountRows : sales;
  rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(a.id).localeCompare(String(b.id)));
  return { summary, rows, accounts: accountRows.filter(row => /^110[1-59]$/.test(row.account)),
    basis: { sales: 'PERIOD', receivable: 'THROUGH_END', advance: 'THROUGH_END', bank: 'RECORDED_TRANSACTIONS_ONLY' } };
}

function registerFinanceWorkspace(router, { models, authenticate }) {
  const basis = require('./invoiceBasis').createInvoiceBasis(models);
  router.get('/workspace', authenticate, async (req, res) => {
    try {
      const error = require('./financeDateRange').financeDateRangeError(req.query);
      if (error) return res.status(400).json({ message: error });
      const { from = '', to = '', sumber = '', view = 'ringkasan', account = '' } = req.query;
      if (!VIEWS.includes(view) || !['', 'OFFLINE', 'LUNAREA', 'INTERIOR', 'ONLINE'].includes(sumber)) return res.status(400).json({ message: 'Laporan atau sumber tidak valid' });
      if (account && !/^110[1-59]$/.test(account)) return res.status(400).json({ message: 'Akun kas/bank tidak valid' });
      const data = await basis.load({ source: view === 'marketplace' ? 'ONLINE' : sumber, isTest: req.user.role === 'TEST' ? 1 : 0, to });
      const report = buildFinanceWorkspace(data, { from, to, view, account });
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
      res.json({ ...report, rows: undefined, data: req.query.all === 'true' ? report.rows : report.rows.slice((page - 1) * limit, page * limit),
        total: report.rows.length, totalPages: Math.max(1, Math.ceil(report.rows.length / limit)), page });
    } catch (error) { res.status(500).json({ message: 'Laporan keuangan gagal dimuat', error: error.message }); }
  });
}

module.exports = { buildFinanceWorkspace, registerFinanceWorkspace };
