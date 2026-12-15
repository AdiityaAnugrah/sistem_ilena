'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { formatDate, formatRupiah } from '@/lib/utils';
import { useFinanceRefresh } from '@/hooks/useFinanceRefresh';
import FinanceSectionNav from './FinanceSectionNav';

type Row = { id: string; date?: string; source?: string; customer?: string; reference?: string; project?: string; description: string;
  detail_url?: string; account?: string; net?: number; tax?: number; gross?: number; incoming?: number;
  outgoing?: number; opening?: number; closing?: number; debit?: number; credit?: number };
type Report = { summary: Record<string, number>; data: Row[]; accounts: Row[]; total: number; page: number; totalPages: number };
type Column = { key: keyof Row; label: string; numeric?: boolean };
const views = {
  ringkasan: ['Ringkasan Keuangan', 'Penjualan, tagihan customer, dan penerimaan yang tercatat.'],
  penjualan: ['Penjualan', 'Invoice/Sub-Invoice dan retur dalam periode. Proforma biasa bukan penjualan.'],
  uangMuka: ['Uang Muka Customer', 'Pembayaran yang belum dialokasikan ke tagihan, kecuali Penjualan Lunarea yang dilaporkan terpisah.'],
  kasBank: ['Kas & Bank', 'Mutasi akun penerimaan dan pengeluaran dari transaksi yang sudah tercatat.'],
  marketplace: ['Dana Marketplace', 'Dana customer di gateway, pencairan ke bank, dan potongan biaya.'],
  laporan: ['Laporan Akun', 'Saldo awal, debit, kredit, dan saldo akhir akun dari jurnal transaksi penjualan.'],
} as const;
type View = keyof typeof views;
const control = 'min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50';
const links = [
  ['penjualan', 'Penjualan', 'DPP, PPN, dan tagihan yang diterbitkan.'],
  ['piutang', 'Piutang Customer', 'Saldo dan rincian tagihan per customer.'],
  ['uangMuka', 'Uang Muka', 'Pembayaran masuk dan pemakaiannya.'],
  ['kasBank', 'Kas & Bank', 'Penerimaan menurut akun kas atau rekening.'],
  ['marketplace', 'Dana Marketplace', 'Saldo gateway, bank, dan biaya pencairan.'],
] as const;
const hrefFor = (key: string, source = '') => {
  if (key === 'piutang') return `/dashboard/piutang-usaha?view=${source ? source.toLowerCase() : 'all'}`;
  const query = new URLSearchParams({ view: key });
  if (source) query.set('sumber', source);
  return `/dashboard/keuangan?${query}`;
};
const numericColumns = (keys: (keyof Row)[], labels: string[]): Column[] => keys.map((key, i) => ({ key, label: labels[i], numeric: true }));
function columnsFor(view: View): Column[] {
  if (view === 'laporan') return [{ key: 'account', label: 'Kode Akun' }, { key: 'description', label: 'Nama Akun' },
    ...numericColumns(['opening', 'debit', 'credit', 'closing'], ['Saldo Awal (D−K)', 'Debit Periode', 'Kredit Periode', 'Saldo Akhir (D−K)'])];
  if (view === 'uangMuka') return [{ key: 'source', label: 'Sumber' }, { key: 'customer', label: 'Customer' }, { key: 'project', label: 'PO / Pesanan' },
    ...numericColumns(['opening', 'incoming', 'outgoing', 'closing'], ['Saldo Awal', 'Masuk Periode', 'Terpakai / Pengurang', 'Saldo Akhir'])];
  return [{ key: 'date', label: 'Tanggal Transaksi' }, { key: 'source', label: 'Sumber' }, { key: 'reference', label: 'Referensi' }, { key: 'customer', label: 'Customer' },
    ...(view === 'kasBank' || view === 'marketplace' ? [{ key: 'description', label: 'Keterangan' } as Column,
      ...numericColumns(['incoming', 'outgoing'], ['Masuk', 'Keluar'])] : numericColumns(['net', 'tax', 'gross'], ['DPP / Sebelum PPN', 'PPN', 'Total Tagihan']))];
}
const metrics: Record<View, [string, string, string][]> = {
  ringkasan: [['sales', 'Penjualan sebelum PPN', 'Dalam periode'], ['receivable', 'Piutang Customer', 'Sampai tanggal akhir, termasuk PPN'], ['advance', 'Uang Muka Belum Terpakai', 'Sampai tanggal akhir'], ['bankIn', 'Penerimaan Bank', 'Dalam periode']],
  penjualan: [['sales', 'Penjualan sebelum PPN', 'Invoice/Sub-Invoice dikurangi retur dalam periode'], ['tax', 'PPN', 'Dalam periode'], ['billed', 'Total Tagihan', 'Sebelum PPN + PPN dalam periode']],
  uangMuka: [['advanceOpening', 'Saldo Awal', 'Sebelum tanggal awal'], ['advanceIn', 'Uang Muka Masuk', 'Dalam periode'], ['advanceUsed', 'Terpakai / Pengurang', 'Dalam periode'], ['advance', 'Saldo Akhir', 'Sampai tanggal akhir']],
  kasBank: [['cashOpening', 'Saldo Awal Tercatat', 'Akun terpilih, sebelum tanggal awal'], ['cashIn', 'Penerimaan', 'Akun terpilih, dalam periode'], ['cashOut', 'Pengeluaran', 'Akun terpilih, dalam periode'], ['cashClosing', 'Saldo Akhir Tercatat', 'Akun terpilih, sampai tanggal akhir']],
  marketplace: [['gatewayOpening', 'Saldo Awal Gateway', 'Sebelum tanggal awal'], ['gatewayIn', 'Dana Masuk Gateway', 'Dalam periode'], ['bankIn', 'Dicairkan ke Bank', 'Penerimaan bersih dalam periode'], ['gatewayFees', 'Biaya Gateway', 'Dalam periode'], ['gateway', 'Saldo Akhir Gateway', 'Sampai tanggal akhir']],
  laporan: [['debit', 'Total Debit', 'Dalam periode'], ['credit', 'Total Kredit', 'Dalam periode']],
};

export default function FinanceWorkspace() {
  const params = useSearchParams();
  const rawView = params.get('view') || 'ringkasan';
  const view: View = Object.hasOwn(views, rawView) ? rawView as View : 'ringkasan';
  const date = new Date();
  const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const [draft, setDraft] = useState({ from: params.get('from') ?? `${today.slice(0, 4)}-01-01`, to: params.get('to') ?? today, sumber: params.get('sumber') || '', account: params.get('account') || '' });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const requestId = useRef(0);
  const query = useCallback((selectedPage: number) => ({ ...filters, sumber: view === 'marketplace' ? 'ONLINE' : filters.sumber,
    account: view === 'kasBank' ? filters.account : '', view, page: selectedPage, limit: 25 }), [filters, view]);
  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true); setError('');
    try { const response = await api.get('/keuangan/workspace', { params: query(page) }); if (requestId.current === id) setReport(response.data); }
    catch { if (requestId.current === id) setError('Laporan gagal dimuat. Periksa koneksi lalu coba lagi.'); }
    finally { if (requestId.current === id) setLoading(false); }
  }, [query, page]);
  useEffect(() => { void load(); return () => { requestId.current++; }; }, [load]);
  useEffect(() => { setPage(1); setExportError(''); }, [view]);
  useEffect(() => {
    if (!['from', 'to', 'sumber', 'account'].some(key => params.has(key))) return;
    const next = { from: params.get('from') ?? '', to: params.get('to') ?? '', sumber: params.get('sumber') || '', account: params.get('account') || '' };
    setDraft(next); setFilters(next); setPage(1);
  }, [params]);
  useFinanceRefresh(() => { void load(); });
  const reportHref = (key: string) => {
    const query = new URLSearchParams({ from: filters.from, to: filters.to });
    if (key === 'piutang') {
      query.set('view', filters.sumber ? filters.sumber.toLowerCase() : 'all');
      return `/dashboard/piutang-usaha?${query}`;
    }
    query.set('view', key); query.set('sumber', filters.sumber);
    if (key === 'kasBank') query.set('account', '1102');
    return `/dashboard/keuangan?${query}`;
  };
  const columns = columnsFor(view);
  async function exportRows() {
    setExporting(true); setExportError('');
    try {
      const response = await api.get('/keuangan/workspace', { params: { ...query(1), all: true } });
      const escape = (value: unknown) => {
        const text = String(value ?? '');
        return `"${(typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
      };
      const lines = [columns.map(column => column.label), ...response.data.data.map((row: Row) => columns.map(column => row[column.key] ?? ''))];
      const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(row => row.map(escape).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = `keuangan-${view}-${filters.from || 'awal'}-${filters.to || 'akhir'}.csv`;
      document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setExportError('Ekspor gagal. Coba lagi; file belum dibuat.'); }
    finally { setExporting(false); }
  }
  const sum = report?.summary || {};
  return <div className="space-y-6 text-slate-900">
    <header><p className="text-xs font-bold uppercase tracking-wider text-red-700">Keuangan</p><h1 className="mt-1 text-2xl font-bold">{views[view][0]}</h1><p className="mt-2 text-sm text-slate-600">{views[view][1]}</p></header>
    <FinanceSectionNav active={view} />
    <form onSubmit={event => { event.preventDefault(); setPage(1); setFilters({ ...draft }); }} className="grid grid-cols-2 items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex sm:flex-wrap">
      <label className="grid gap-1 text-xs font-semibold">Dari tanggal<input className={control} type="date" value={draft.from} max={draft.to || undefined} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
      <label className="grid gap-1 text-xs font-semibold">Sampai tanggal<input className={control} type="date" value={draft.to} min={draft.from || undefined} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
      <label className="grid gap-1 text-xs font-semibold">Sumber<select className={control} value={view === 'marketplace' ? 'ONLINE' : draft.sumber} disabled={view === 'marketplace'} onChange={event => setDraft({ ...draft, sumber: event.target.value })}><option value="">Semua kecuali Lunarea</option><option value="OFFLINE">Offline</option><option value="LUNAREA">Lunarea (terpisah)</option><option value="INTERIOR">Interior</option><option value="ONLINE">Online</option></select></label>
      {view === 'kasBank' && <label className="grid gap-1 text-xs font-semibold">Akun<select className={control} value={draft.account} onChange={event => setDraft({ ...draft, account: event.target.value })}><option value="">Semua akun</option>{(report?.accounts || []).map(row => <option key={row.id} value={row.account}>{row.description}</option>)}</select></label>}
      <button className={`${control} !border-red-700 !bg-red-700 font-semibold !text-white`} type="submit">Terapkan</button>
      <button className={control} type="button" onClick={() => { const value = { ...draft, from: '', to: '' }; setDraft(value); setFilters(value); setPage(1); }}>Semua waktu</button>
      <button className={control} type="button" onClick={() => void load()} disabled={loading}>Muat ulang</button>
    </form>
    <p className="text-sm text-slate-600">Periode aktif: <strong>{filters.from ? formatDate(filters.from) : 'awal data'} — {filters.to ? formatDate(filters.to) : 'akhir data'}</strong>. Saldo akhir membawa riwayat sebelum periode, bukan hanya transaksi dalam periode.</p>
    {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={() => void load()}>Coba lagi</button></div>
      : loading ? <p role="status" className="py-10 text-center text-slate-600">Memuat laporan…</p> : report && <>
        <section aria-label="Angka utama" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics[view].map(([key, label, caption]) => <div key={key} className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="text-sm font-semibold text-slate-700">{label}</h2><p className="mt-2 break-words text-xl font-bold tabular-nums">{formatRupiah(sum[key] || 0)}</p><p className="mt-2 text-xs text-slate-600">{caption}</p>{view === 'ringkasan' && <Link className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-red-700 underline" href={reportHref(({ sales: 'penjualan', receivable: 'piutang', advance: 'uangMuka', bankIn: 'kasBank' } as Record<string, string>)[key])}>Lihat rincian {label.toLowerCase()}</Link>}</div>)}</section>
        {sum.unclassified !== 0 && (view === 'ringkasan' || view === 'kasBank') && <aside className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">{formatRupiah(sum.unclassified)} masih di akun Kas/Bank Belum Diklasifikasi. Nominal ini belum dianggap sebagai penerimaan rekening bank tertentu. Cocokkan metode dan bukti pembayaran.</aside>}
        {(view === 'kasBank' || view === 'laporan') && <aside className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">Ini saldo transaksi penjualan yang tercatat, bukan saldo rekening hasil rekonsiliasi bank. Saldo pembukaan bank, pembelian, HPP, dan seluruh pengeluaran operasional belum dicakup; ini bukan neraca atau laba rugi lengkap.</aside>}
        {view === 'ringkasan' && <section aria-label="Buka laporan" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{links.map(([key, label, description]) => <Link key={key} href={hrefFor(key, filters.sumber)} className="rounded-xl border border-slate-200 bg-white p-4 hover:border-red-400 focus-visible:outline-2 focus-visible:outline-red-600"><h2 className="font-semibold">{label} →</h2><p className="mt-2 text-sm text-slate-600">{description}</p></Link>)}</section>}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><h2 className="font-semibold">{view === 'ringkasan' ? 'Invoice dan retur dalam periode' : 'Rincian laporan'} <span className="text-sm font-normal text-slate-600">({report.total})</span></h2><button className={control} onClick={exportRows} disabled={exporting}>{exporting ? 'Menyiapkan…' : 'Ekspor semua hasil CSV'}</button></div>
          {exportError && <p role="alert" className="p-4 text-red-700">{exportError}</p>}
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-slate-700"><tr>{columns.map(column => <th key={column.key} scope="col" className={`whitespace-nowrap px-4 py-3 ${column.numeric ? 'text-right' : 'text-left'}`}>{column.label}</th>)}<th scope="col" className="px-4 py-3">Rincian</th></tr></thead><tbody>
            {report.data.length === 0 ? <tr><td className="p-8 text-center text-slate-600" colSpan={columns.length + 1}>Tidak ada transaksi yang cocok dengan filter ini.</td></tr> : report.data.map(row => <tr key={row.id} className="border-t border-slate-100">{columns.map(column => <td key={column.key} className={`px-4 py-3 ${column.numeric ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>{column.numeric ? formatRupiah(Number(row[column.key] || 0)) : column.key === 'date' && row.date ? formatDate(row.date) : String(row[column.key] ?? '—')}</td>)}<td className="px-4 py-3">{row.detail_url ? <Link className="inline-flex min-h-11 items-center font-semibold text-red-700 underline" href={row.detail_url}>Buka</Link> : '—'}</td></tr>)}
          </tbody></table></div><div className="flex items-center justify-between gap-3 border-t border-slate-200 p-4"><button className={control} disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</button><span className="text-sm">Halaman {report.page} / {report.totalPages}</span><button className={control} disabled={page >= report.totalPages} onClick={() => setPage(page + 1)}>Berikutnya</button></div>
        </section>
      </>}
  </div>;
}
