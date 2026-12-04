'use client';

import { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Pagination, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import api from '@/lib/api';
import { formatDate, formatRupiah } from '@/lib/utils';

type InvoiceDetails = {
  jumlahDokumen: number; halaman: number; totalHalaman: number;
  periodeDari: string; periodeSampai: string; periodeSemua: boolean;
  totalDpp: number; totalPpn: number; totalTagihan: number;
  data: { id: string; penjualanId: number; tanggal: string; nomor: string; jenis: string; dpp: number; ppn: number; total: number }[];
};

export default function InteriorInvoiceDetails({ saleId, noPo, from, to, allPeriods }: {
  saleId: number; noPo?: string | null; from: string; to: string; allPeriods: boolean;
}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<InvoiceDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(false);
    const params: Record<string, string | number> = { page };
    if (allPeriods) params.semua_periode = '1';
    else { if (from) params.tanggal_dari = from; if (to) params.tanggal_sampai = to; }
    api.get(`/penjualan-interior/${saleId}/rincian-invoice`, { params, signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setData(response.data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [saleId, from, to, allPeriods, page, retry]);

  return (
    <Box sx={{ p: { xs: 1.5, md: 2 }, bgcolor: '#f8fafc', minWidth: 0 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>Rincian Invoice/Sub-Invoice · No. PO: {noPo || `#${saleId}`}</Typography>
      {loading ? <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2 }}><CircularProgress size={18} /><Typography variant="body2">Memuat rincian invoice…</Typography></Box> : error ? (
        <Box role="alert" sx={{ py: 2 }}><Typography variant="body2">Gagal memuat rincian penjualan ini.</Typography><Button size="small" onClick={() => setRetry(value => value + 1)}>Coba lagi</Button></Box>
      ) : data && <>
        <Typography variant="caption" sx={{ display: 'block', my: 1 }}>
          {data.periodeSemua ? 'Semua periode' : `${formatDate(data.periodeDari)} – ${formatDate(data.periodeSampai)}`} · Menampilkan {data.data.length ? (data.halaman - 1) * 20 + 1 : 0}–{(data.halaman - 1) * 20 + data.data.length} dari {data.jumlahDokumen} dokumen
        </Typography>
        {data.data.length === 0 ? <Typography variant="body2" sx={{ py: 2 }}>Tidak ada Invoice/Sub-Invoice yang dihitung untuk penjualan ini pada periode terpilih.</Typography> : (
          <TableContainer sx={{ maxWidth: '100%' }}><Table size="small" aria-label={`Rincian invoice penjualan ${saleId}`} sx={{ minWidth: 600 }}>
            <TableHead><TableRow>{['Tanggal terbit', 'Dokumen', 'DPP', 'PPN', 'DPP + PPN'].map((label, index) => <TableCell key={label} align={index > 1 ? 'right' : 'left'} sx={{ fontWeight: 700 }}>{label}</TableCell>)}</TableRow></TableHead>
            <TableBody>{data.data.map(document => <TableRow key={document.id}>
              <TableCell>{formatDate(document.tanggal)}</TableCell><TableCell>{document.jenis} {document.nomor || 'Tanpa nomor'}</TableCell>
              <TableCell align="right">{formatRupiah(document.dpp)}</TableCell><TableCell align="right">{formatRupiah(document.ppn)}</TableCell><TableCell align="right">{formatRupiah(document.total)}</TableCell>
            </TableRow>)}</TableBody>
          </Table></TableContainer>
        )}
        {data.data.length > 0 && <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'block', md: 'none' }, mt: 1 }}>Geser tabel ke samping untuk melihat DPP, PPN, dan total.</Typography>}
        <Box component="dl" aria-label={`Total invoice penjualan ${saleId}`} sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', my: 2, fontSize: 12, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, fontWeight: 700 } }}>
          <Box><dt>DPP penjualan ini</dt><dd>{formatRupiah(data.totalDpp)}</dd></Box><Box><dt>PPN</dt><dd>{formatRupiah(data.totalPpn)}</dd></Box><Box><dt>DPP + PPN</dt><dd>{formatRupiah(data.totalTagihan)}</dd></Box>
        </Box>
        <Typography variant="caption" color="text.secondary">Total invoice penjualan ini mengikuti periode terpilih dan seluruh halaman dokumen. Nilai pesanan bisa berbeda jika belum seluruhnya ditagihkan. Proforma biasa dan pengulangan tagihan tidak ditambahkan lagi.</Typography>
        {data.totalHalaman > 1 && <Pagination aria-label={`Halaman invoice penjualan ${saleId}`} count={data.totalHalaman} page={data.halaman} onChange={(_, value) => setPage(value)} size="small" sx={{ mt: 1 }} />}
      </>}
    </Box>
  );
}
