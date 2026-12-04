'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import DateInput from '@/components/ui/DateInput';
import { formatDate, formatRupiah } from '@/lib/utils';
import {
  Box, Typography, Paper, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, IconButton, Chip, TextField, InputAdornment,
  MenuItem, Select, FormControl, InputLabel, CircularProgress, Pagination, Button,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { Search, Eye, Plus, RefreshCw, Home } from 'lucide-react';
import toast from 'react-hot-toast';
import { useListSync } from '@/hooks/useListSync';

const STATUS_CONFIG: Record<string, { label: string; color: 'default' | 'primary' | 'secondary' | 'error' | 'info' | 'success' | 'warning' }> = {
  DRAFT:     { label: 'Draft',   color: 'default' },
  ACTIVE:    { label: 'Aktif',   color: 'info' },
  COMPLETED: { label: 'Selesai', color: 'success' },
};

interface InteriorRow {
  id: number;
  tanggal: string;
  no_po?: string | null;
  nama_customer: string;
  faktur: string;
  status: string;
  ringkasanPembayaran?: { sisaTagihan: number; perluRekonsiliasi: boolean };
}

type PenjualanSummary = {
  totalNilai: number;
  totalPpn: number;
  totalTagihan: number;
  periodeDari?: string;
  periodeSampai?: string;
  periodeSemua?: boolean;
  jumlahDokumen?: number;
  jumlahProyekInvoice?: number;
  halamanInvoice?: number;
  totalHalamanInvoice?: number;
  rincianInvoice?: {
    id: string; penjualanId: number; noPo: string; customer: string;
    tanggal: string; nomor: string; jenis: string; dpp: number; ppn: number; total: number;
  }[];
};

const emptySummary: PenjualanSummary = { totalNilai: 0, totalPpn: 0, totalTagihan: 0 };

function currentMonthRange() {
  const to = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  return { from: `${to.slice(0, 7)}-01`, to };
}

export default function PenjualanInteriorPage() {
  const [data, setData] = useState<InteriorRow[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<PenjualanSummary>(emptySummary);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [tanggalDari, setTanggalDari] = useState('');
  const [tanggalSampai, setTanggalSampai] = useState('');
  const [invoicePage, setInvoicePage] = useState(1);
  const [allPeriods, setAllPeriods] = useState(false);
  const [ready, setReady] = useState(false);
  const requestId = useRef(0);

  const fetchData = async (
    s = search, p = page,
    status = statusFilter, dari = tanggalDari, sampai = tanggalSampai, invoice = invoicePage, all = allPeriods,
  ) => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page: p, limit: 20, invoice_page: invoice };
      if (all) params.semua_periode = '1';
      if (s)      params.search         = s;
      if (status) params.status         = status;
      if (dari)   params.tanggal_dari   = dari;
      if (sampai) params.tanggal_sampai = sampai;
      const res = await api.get('/penjualan-interior', { params });
      if (currentRequest !== requestId.current) return;
      setData(res.data.data);
      setTotalPages(res.data.totalPages);
      setTotal(res.data.total);
      setSummary(res.data.summary || emptySummary);
    } catch {
      if (currentRequest !== requestId.current) return;
      setData([]);
      setTotal(0);
      setSummary(emptySummary);
      toast.error('Gagal memuat data');
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    const range = currentMonthRange();
    setTanggalDari(range.from); setTanggalSampai(range.to); setReady(true);
  }, []);
  useEffect(() => { if (ready) fetchData(); }, [ready, page, statusFilter, tanggalDari, tanggalSampai, invoicePage, allPeriods]);
  useListSync('penjualan-interior-list', () => { if (ready) fetchData(); });

  const selectPeriod = (all: boolean) => {
    const range = currentMonthRange();
    setAllPeriods(all);
    setTanggalDari(all ? '' : range.from); setTanggalSampai(all ? '' : range.to);
    setPage(1); setInvoicePage(1);
  };

  const resetFilters = () => {
    const range = currentMonthRange();
    setSearch(''); setStatusFilter(''); setTanggalDari(range.from); setTanggalSampai(range.to); setAllPeriods(false);
    setPage(1); setInvoicePage(1);
    fetchData('', 1, '', range.from, range.to, 1, false);
  };

  return (
    <Box sx={{ p: { xs: 0, md: 4 }, maxWidth: 1400, mx: 'auto' }}>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: { xs: 2, md: 4 }, gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.5 }}>
            <Home size={28} style={{ color: '#FA2F2F', flexShrink: 0 }} />
            <Typography variant="h4" sx={{ fontWeight: 800, color: 'text.primary', fontSize: { xs: 26, md: 34 }, lineHeight: 1.15 }}>Penjualan Interior</Typography>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: { xs: 15, md: 14 } }}>Total {total} proyek interior tercatat</Typography>
        </Box>
        <Link href="/dashboard/penjualan/interior/baru" style={{ textDecoration: 'none' }}>
          <Button fullWidth variant="contained" startIcon={<Plus size={18} />} sx={{ borderRadius: '12px', px: 3, py: { xs: 1.35, md: 1.2 }, minHeight: { xs: 48, md: 40 }, fontSize: { xs: 15, md: 14 }, boxShadow: '0 4px 12px rgba(250,47,47,0.25)', bgcolor: '#FA2F2F', '&:hover': { bgcolor: '#d41a1a' } }}>
            Interior Baru
          </Button>
        </Link>
      </Box>

      <Paper sx={{ borderRadius: { xs: '16px', md: '20px' }, overflow: 'hidden', border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
        {/* Filter Bar */}
        <Box sx={{ p: { xs: 2, md: 3 }, bgcolor: 'rgba(248,250,252,0.5)', borderBottom: '1px solid', borderColor: 'divider' }}>
          <form onSubmit={e => { e.preventDefault(); setPage(1); setInvoicePage(1); fetchData(search, 1, statusFilter, tanggalDari, tanggalSampai, 1); }}>
            <Grid container spacing={2} sx={{ alignItems: 'flex-end' }}>
              <Grid size={{ xs: 12, md: 4 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.disabled', mb: 1, display: 'block' }}>Customer / No. PO</Typography>
                <TextField fullWidth size="small" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari..."
                  slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment>, sx: { borderRadius: '10px', bgcolor: '#fff' } } }} />
              </Grid>
              <Grid size={{ xs: 6, md: 2 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.disabled', mb: 1, display: 'block' }}>Dari</Typography>
                <DateInput value={tanggalDari} onChange={e => { setTanggalDari(e.target.value); setAllPeriods(false); setPage(1); setInvoicePage(1); }} style={{ width: '100%', padding: '7px 12px', borderRadius: '10px', background: '#fff', border: '1px solid #e0e0e0', fontSize: 14 }} />
              </Grid>
              <Grid size={{ xs: 6, md: 2 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.disabled', mb: 1, display: 'block' }}>Ke</Typography>
                <DateInput value={tanggalSampai} onChange={e => { setTanggalSampai(e.target.value); setAllPeriods(false); setPage(1); setInvoicePage(1); }} style={{ width: '100%', padding: '7px 12px', borderRadius: '10px', background: '#fff', border: '1px solid #e0e0e0', fontSize: 14 }} />
              </Grid>
              <Grid size={{ xs: 6, md: 2 }}>
                <FormControl fullWidth size="small">
                  <InputLabel>Status</InputLabel>
                  <Select value={statusFilter} label="Status" onChange={e => { setStatusFilter(e.target.value); setPage(1); setInvoicePage(1); }} sx={{ borderRadius: '10px', bgcolor: '#fff' }}>
                    <MenuItem value="">Semua</MenuItem>
                    <MenuItem value="DRAFT">Draft</MenuItem>
                    <MenuItem value="ACTIVE">Aktif</MenuItem>
                    <MenuItem value="COMPLETED">Selesai</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid size={{ xs: 6, md: 2 }}>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Button variant="contained" type="submit" sx={{ borderRadius: '10px', flex: 1, bgcolor: '#FA2F2F', '&:hover': { bgcolor: '#d41a1a' } }}>Cari</Button>
                  <IconButton onClick={resetFilters} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '10px' }}><RefreshCw size={18} /></IconButton>
                </Box>
              </Grid>
            </Grid>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 2 }}>
              <Typography variant="caption">Periode invoice:</Typography>
              <Button size="small" variant={!allPeriods ? 'outlined' : 'text'} onClick={() => selectPeriod(false)}>Bulan berjalan</Button>
              <Button size="small" variant={allPeriods ? 'outlined' : 'text'} onClick={() => selectPeriod(true)}>Semua periode</Button>
              <Typography variant="caption" color="text.secondary">{allPeriods ? 'Seluruh tanggal terbit Invoice/Sub-Invoice.' : 'Tanggal terisi otomatis; ubah untuk memilih periode lain.'}</Typography>
            </Box>
          </form>
        </Box>

        {/* Mobile cards */}
        <Box sx={{ display: { xs: 'block', md: 'none' }, p: 2, bgcolor: '#f8fafc' }}>
          {loading ? (
            <Box sx={{ py: 5, display: 'flex', justifyContent: 'center' }}><CircularProgress size={30} /></Box>
          ) : data.length === 0 ? (
            <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary', fontSize: 16, fontWeight: 600 }}>Tidak ada data.</Box>
          ) : (
            <div className="mobile-card-list">
              {data.map((row) => (
                <article key={row.id} className="mobile-record-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="mobile-record-title">{row.nama_customer}</div>
                      <div className="mobile-record-meta mt-1">Tanggal: {formatDate(row.tanggal)}</div>
                      <div className="mobile-record-meta">No. PO: {row.no_po || '-'}</div>
                    </div>
                    <Chip label={STATUS_CONFIG[row.status]?.label || row.status} size="small" color={STATUS_CONFIG[row.status]?.color || 'default'} sx={{ fontWeight: 800, borderRadius: '8px', flexShrink: 0 }} />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {row.ringkasanPembayaran?.perluRekonsiliasi && <Chip label={`Pembayaran belum lunas · sisa ${formatRupiah(row.ringkasanPembayaran.sisaTagihan)}`} size="small" color="warning" />}
                    <Chip
                      label={row.faktur === 'FAKTUR' ? 'Faktur Pajak' : 'Non Faktur'}
                      size="small"
                      variant="outlined"
                      sx={{
                        fontWeight: 800,
                        borderRadius: '8px',
                        ...(row.faktur === 'FAKTUR'
                          ? { borderColor: '#6366f1', color: '#4338ca', bgcolor: '#eef2ff' }
                          : { borderColor: '#94a3b8', color: '#475569', bgcolor: '#f8fafc' }),
                      }}
                    />
                  </div>
                  <Link href={`/dashboard/penjualan/interior/${row.id}`} style={{ textDecoration: 'none' }}>
                    <Button
                      fullWidth
                      variant="contained"
                      startIcon={<Eye size={18} />}
                      className="mobile-action-button"
                      sx={{ mt: 2, bgcolor: '#FA2F2F', '&:hover': { bgcolor: '#d41a1a' } }}
                    >
                      Buka Detail
                    </Button>
                  </Link>
                </article>
              ))}
            </div>
          )}
        </Box>

        {/* Desktop table */}
        <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
          <Table sx={{ minWidth: 800 }}>
            <TableHead sx={{ bgcolor: 'rgba(248,250,252,0.8)' }}>
              <TableRow>
                {['Tanggal', 'No. PO', 'Nama Customer', 'Status Pajak', 'Status', 'Aksi'].map(h => (
                  <TableCell key={h} sx={{ fontWeight: 700, p: 2, fontSize: '0.7rem', textTransform: 'uppercase', color: 'text.secondary' }}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={6} align="center" sx={{ py: 10 }}><CircularProgress size={30} /></TableCell></TableRow>
              ) : data.length === 0 ? (
                <TableRow><TableCell colSpan={6} align="center" sx={{ py: 10 }}>Tidak ada data.</TableCell></TableRow>
              ) : data.map((row) => (
                <TableRow key={row.id} hover sx={{ '& td': { py: 1.8 } }}>
                  <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{formatDate(row.tanggal)}</Typography></TableCell>
                  <TableCell><Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.disabled' }}>{row.no_po || '-'}</Typography></TableCell>
                  <TableCell><Typography variant="body2" sx={{ fontWeight: 800 }}>{row.nama_customer}</Typography></TableCell>
                  <TableCell>
                    <Chip
                      label={row.faktur === 'FAKTUR' ? 'Faktur Pajak' : 'Non Faktur'}
                      size="small"
                      variant="outlined"
                      sx={{
                        fontWeight: 700, fontSize: '10px', borderRadius: '4px',
                        ...(row.faktur === 'FAKTUR'
                          ? { borderColor: '#6366f1', color: '#6366f1', bgcolor: '#eef2ff' }
                          : { borderColor: '#94a3b8', color: '#64748b', bgcolor: '#f8fafc' }),
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <Chip label={STATUS_CONFIG[row.status]?.label || row.status} size="small" color={STATUS_CONFIG[row.status]?.color || 'default'} sx={{ fontWeight: 700, fontSize: '10px', borderRadius: '4px' }} />
                    {row.ringkasanPembayaran?.perluRekonsiliasi && <Typography variant="caption" color="warning.dark" sx={{ display: 'block', mt: 0.5 }}>Pembayaran belum lunas · sisa {formatRupiah(row.ringkasanPembayaran.sisaTagihan)}</Typography>}
                  </TableCell>
                  <TableCell>
                    <Link href={`/dashboard/penjualan/interior/${row.id}`} style={{ textDecoration: 'none' }}>
                      <Button size="small" variant="outlined" startIcon={<Eye size={14} />} sx={{ borderRadius: '8px', fontWeight: 700 }}>Detail</Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {/* Footer */}
        <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap', bgcolor: 'rgba(248,250,252,0.5)' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: { xs: 13, md: 12 }, fontWeight: 700 }}>{summary.jumlahDokumen || 0} Invoice/Sub-Invoice dari {summary.jumlahProyekInvoice || 0} proyek dalam periode</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: { xs: 13, md: 12 }, fontWeight: 700 }}>Total invoice sebelum PPN: <strong>{formatRupiah(summary.totalNilai)}</strong></Typography>
            </Box>
            <Box component="dl" aria-label="Rincian total invoice" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 1, m: 0, fontSize: { xs: 13, md: 12 }, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums' } }}>
              <Box><dt>DPP (sebelum PPN)</dt><dd>{formatRupiah(summary.totalNilai)}</dd></Box>
              <Box><dt>PPN</dt><dd>{formatRupiah(summary.totalPpn)}</dd></Box>
              <Box><dt>Jumlah keseluruhan (DPP + PPN)</dt><dd>{formatRupiah(summary.totalTagihan)}</dd></Box>
            </Box>
            {summary.periodeSemua ? <Typography variant="caption" color="text.secondary">Periode invoice: Semua periode. Total mencakup seluruh halaman rincian, mengikuti filter customer dan status.</Typography> : summary.periodeDari && summary.periodeSampai && <Typography variant="caption" color="text.secondary">Periode invoice: {formatDate(summary.periodeDari)} – {formatDate(summary.periodeSampai)}. Berdasarkan tanggal terbit Invoice/Sub-Invoice, bukan tanggal proyek, pembayaran DP, atau nilai seluruh pesanan. Proforma biasa tidak dihitung.</Typography>}
          </Box>
          <Pagination count={totalPages} page={page} onChange={(_, v) => setPage(v)} color="primary" size="small" sx={{ '& .MuiPaginationItem-root': { borderRadius: '8px', fontWeight: 600 } }} />
        </Box>
        <Box component="details" sx={{ p: 2, borderTop: '1px solid', borderColor: 'divider' }}>
          <Box component="summary" sx={{ cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>Rincian Invoice/Sub-Invoice dalam periode</Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', my: 1 }}>Dokumen yang dihitung dalam total. Proforma biasa dan pengulangan tagihan yang sudah terwakili tidak ditambahkan lagi. Total di atas mencakup seluruh halaman, bukan hanya baris yang tampil.</Typography>
          <Typography variant="caption" sx={{ display: 'block', my: 1 }} aria-live="polite">{loading ? 'Memuat rincian…' : `Menampilkan ${summary.rincianInvoice?.length ? ((summary.halamanInvoice || 1) - 1) * 20 + 1 : 0}–${((summary.halamanInvoice || 1) - 1) * 20 + (summary.rincianInvoice?.length || 0)} dari ${summary.jumlahDokumen || 0} dokumen · 20 per halaman`}</Typography>
          {loading ? <Typography role="status">Memuat rincian invoice…</Typography> : !summary.rincianInvoice?.length ? <Typography variant="body2">Tidak ada Invoice/Sub-Invoice dalam periode ini.</Typography> : (
            <TableContainer>
              <Table size="small" aria-label="Rincian invoice periode" sx={{ minWidth: 720 }}>
                <TableHead><TableRow>
                  {['Tanggal terbit', 'Dokumen / No. PO', 'DPP', 'PPN', 'DPP + PPN'].map(label => <TableCell key={label} align={label.includes('PPN') || label === 'DPP' ? 'right' : 'left'} sx={{ fontWeight: 700 }}>{label}</TableCell>)}
                </TableRow></TableHead>
                <TableBody>{summary.rincianInvoice.map(document => (
                  <TableRow key={document.id}>
                    <TableCell>{formatDate(document.tanggal)}</TableCell>
                    <TableCell>
                      <Link href={`/dashboard/penjualan/interior/${document.penjualanId}`}>{document.jenis} {document.nomor || 'Tanpa nomor'}</Link>
                      <Typography variant="caption" component="div">{document.customer} · {document.noPo || '-'}</Typography>
                    </TableCell>
                    <TableCell align="right">{formatRupiah(document.dpp)}</TableCell>
                    <TableCell align="right">{formatRupiah(document.ppn)}</TableCell>
                    <TableCell align="right">{formatRupiah(document.total)}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </TableContainer>
          )}
          {(summary.totalHalamanInvoice || 1) > 1 && <Pagination aria-label="Halaman rincian invoice" count={summary.totalHalamanInvoice} page={summary.halamanInvoice || 1} disabled={loading} onChange={(_, value) => setInvoicePage(value)} size="small" sx={{ mt: 2 }} />}
        </Box>
      </Paper>
    </Box>
  );
}
