'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

type Item = { nama_barang: string; kode_barang: string; qty: number; harga_satuan: number; diskon: number };
const newItem = (): Item => ({ nama_barang: '', kode_barang: '', qty: 1, harga_satuan: 0, diskon: 0 });

export default function PenjualanLunareaBaru() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [customer, setCustomer] = useState({ nama_penerima: '', no_hp_penerima: '', tanggal: new Date().toISOString().slice(0, 10), faktur: 'FAKTUR', nama_npwp: '', no_npwp: '', no_po: '' });
  const [items, setItems] = useState<Item[]>([newItem()]);
  const setItem = (index: number, field: keyof Item, value: string | number) => setItems(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  const total = items.reduce((sum, item) => sum + Math.round(item.qty * item.harga_satuan * (1 - item.diskon / 100)), 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customer.nama_penerima.trim() || !customer.no_hp_penerima.trim()) return toast.error('Nama customer dan nomor telepon wajib diisi');
    if (!items.length || items.some(item => !item.nama_barang.trim() || item.qty < 1 || item.harga_satuan < 0 || item.diskon < 0 || item.diskon > 100)) return toast.error('Lengkapi nama, kuantitas, harga, dan diskon barang');
    setLoading(true);
    try {
      const result = await api.post('/penjualan-lunarea', { ...customer, tipe: 'PENJUALAN', items });
      toast.success('Penjualan Lunarea berhasil dibuat');
      router.push(`/dashboard/penjualan/lunarea/${result.data.id}`);
    } catch (error: any) { toast.error(error.response?.data?.message || 'Gagal membuat penjualan Lunarea'); }
    finally { setLoading(false); }
  };

  return <main className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
    <header><h1 className="text-2xl font-bold text-slate-800">Penjualan Lunarea Baru</h1><p className="mt-1 text-sm text-slate-500">Produk dan harga diinput manual; nomor dokumen mengikuti urutan Penjualan Offline.</p></header>
    <form onSubmit={submit} className="space-y-6">
      <Card><CardHeader><CardTitle>Data Customer dan Dokumen</CardTitle></CardHeader><CardContent className="grid gap-4 md:grid-cols-2">
        <label className="text-sm font-medium">Nama customer *<input required value={customer.nama_penerima} onChange={e => setCustomer({ ...customer, nama_penerima: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Nomor telepon *<input required value={customer.no_hp_penerima} onChange={e => setCustomer({ ...customer, no_hp_penerima: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Tanggal<input required type="date" value={customer.tanggal} onChange={e => setCustomer({ ...customer, tanggal: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Jenis dokumen<select value={customer.faktur} onChange={e => setCustomer({ ...customer, faktur: e.target.value })} className="mt-1 w-full rounded-md border p-2"><option value="FAKTUR">Faktur Pajak</option><option value="NON_FAKTUR">Non-Faktur</option></select></label>
        <label className="text-sm font-medium">Nama NPWP/NIK<input value={customer.nama_npwp} onChange={e => setCustomer({ ...customer, nama_npwp: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Nomor NPWP/NIK<input value={customer.no_npwp} onChange={e => setCustomer({ ...customer, no_npwp: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium md:col-span-2">No. PO (opsional)<input value={customer.no_po} onChange={e => setCustomer({ ...customer, no_po: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
      </CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Daftar Produk</CardTitle><Button type="button" variant="outline" onClick={() => setItems(rows => [...rows, newItem()])}><Plus className="mr-2 h-4 w-4" />Tambah produk</Button></CardHeader><CardContent className="space-y-4">
        {items.map((item, index) => <section key={index} className="grid gap-3 rounded-lg border p-4 md:grid-cols-12">
          <label className="text-sm md:col-span-4">Nama barang *<input required value={item.nama_barang} onChange={e => setItem(index, 'nama_barang', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Kode barang<input value={item.kode_barang} onChange={e => setItem(index, 'kode_barang', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Kuantitas<input required min={1} type="number" value={item.qty} onChange={e => setItem(index, 'qty', Number(e.target.value))} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Harga satuan<input required min={0} type="number" value={item.harga_satuan} onChange={e => setItem(index, 'harga_satuan', Number(e.target.value))} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-1">Diskon %<input min={0} max={100} type="number" value={item.diskon} onChange={e => setItem(index, 'diskon', Number(e.target.value))} className="mt-1 w-full rounded-md border p-2" /></label>
          <button type="button" aria-label="Hapus produk" disabled={items.length === 1} onClick={() => setItems(rows => rows.filter((_, i) => i !== index))} className="self-end rounded-md p-2 text-red-600 disabled:opacity-30"><Trash2 className="h-5 w-5" /></button>
          <p className="text-right text-sm text-slate-500 md:col-span-12">Jumlah: Rp {Math.round(item.qty * item.harga_satuan * (1 - item.diskon / 100)).toLocaleString('id-ID')}</p>
        </section>)}
        <div className="text-right text-lg font-bold">Total sebelum PPN: Rp {total.toLocaleString('id-ID')}</div>
      </CardContent></Card>
      <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => router.back()}>Batal</Button><Button type="submit" disabled={loading}>{loading ? 'Menyimpan…' : 'Simpan Penjualan'}</Button></div>
    </form>
  </main>;
}
