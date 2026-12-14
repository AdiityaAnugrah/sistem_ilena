'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AlamatForm from '@/components/forms/AlamatForm';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

type Item = { nama_barang: string; kode_barang: string; varian_nama: string; panjang: string; lebar: string; tinggi: string; berat_kg: string; qty: string; harga_satuan: string; diskon: string };
type AlamatState = { provinsi_id: number | null; kabupaten_id: number | null; kecamatan_id: number | null; kelurahan_id: number | null; detail: string; kode_pos: string };
const emptyAlamat: AlamatState = { provinsi_id: null, kabupaten_id: null, kecamatan_id: null, kelurahan_id: null, detail: '', kode_pos: '' };
const newItem = (): Item => ({ nama_barang: '', kode_barang: '', varian_nama: '', panjang: '', lebar: '', tinggi: '', berat_kg: '', qty: '1', harga_satuan: '', diskon: '0' });

export default function PenjualanLunareaBaru() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [customer, setCustomer] = useState({ nama_penerima: '', no_hp_penerima: '', tanggal: new Date().toISOString().slice(0, 10), faktur: 'FAKTUR', ppn_persen: 11, nama_npwp: '', no_npwp: '', no_po: '' });
  const [alamatPengirim, setAlamatPengirim] = useState<AlamatState>(emptyAlamat);
  const [alamatTagihan, setAlamatTagihan] = useState<AlamatState>(emptyAlamat);
  const [tagihanSamaPengirim, setTagihanSamaPengirim] = useState(false);
  const [items, setItems] = useState<Item[]>([newItem()]);
  const setItem = (index: number, field: keyof Item, value: string | number) => setItems(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  const itemTotal = (item: Item) => Math.round((Number(item.qty) || 0) * (Number(item.harga_satuan) || 0) * (1 - (Number(item.diskon) || 0) / 100));
  const total = items.reduce((sum, item) => sum + itemTotal(item), 0);
  const ppn = customer.faktur === 'FAKTUR' ? Math.round(total * customer.ppn_persen / 100) : 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customer.nama_penerima.trim() || !customer.no_hp_penerima.trim()) return toast.error('Nama customer dan nomor telepon wajib diisi');
    if (!items.length || items.some(item => !item.nama_barang.trim() || !Number.isInteger(Number(item.qty)) || Number(item.qty) < 1 || item.harga_satuan === '' || !Number.isFinite(Number(item.harga_satuan)) || Number(item.harga_satuan) < 0 || (item.diskon !== '' && (!Number.isFinite(Number(item.diskon)) || Number(item.diskon) < 0 || Number(item.diskon) > 100)) || [item.panjang, item.lebar, item.tinggi, item.berat_kg].some(value => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)))) return toast.error('Lengkapi nama, kuantitas, harga, diskon, dan spesifikasi barang dengan benar');
    setLoading(true);
    try {
      const result = await api.post('/penjualan-lunarea', {
        ...customer, ppn_persen: customer.faktur === 'FAKTUR' ? Number(customer.ppn_persen) : 0,
        tipe: 'PENJUALAN',
        pengirim_provinsi_id: alamatPengirim.provinsi_id, pengirim_kabupaten_id: alamatPengirim.kabupaten_id,
        pengirim_kecamatan_id: alamatPengirim.kecamatan_id, pengirim_kelurahan_id: alamatPengirim.kelurahan_id,
        pengirim_detail: alamatPengirim.detail, pengirim_kode_pos: alamatPengirim.kode_pos || null,
        tagihan_sama_pengirim: tagihanSamaPengirim,
        tagihan_provinsi_id: tagihanSamaPengirim ? alamatPengirim.provinsi_id : alamatTagihan.provinsi_id,
        tagihan_kabupaten_id: tagihanSamaPengirim ? alamatPengirim.kabupaten_id : alamatTagihan.kabupaten_id,
        tagihan_kecamatan_id: tagihanSamaPengirim ? alamatPengirim.kecamatan_id : alamatTagihan.kecamatan_id,
        tagihan_kelurahan_id: tagihanSamaPengirim ? alamatPengirim.kelurahan_id : alamatTagihan.kelurahan_id,
        tagihan_detail: tagihanSamaPengirim ? alamatPengirim.detail : alamatTagihan.detail,
        tagihan_kode_pos: tagihanSamaPengirim ? alamatPengirim.kode_pos || null : alamatTagihan.kode_pos || null,
        items: items.map(item => ({
          ...item, qty: Number(item.qty), harga_satuan: Number(item.harga_satuan), diskon: Number(item.diskon || 0),
          deskripsi: [item.panjang, item.lebar, item.tinggi].some(value => value !== '')
            ? JSON.stringify({ dimensi: { asli: { panjang: item.panjang || '', lebar: item.lebar || '', tinggi: item.tinggi || '', satuan: 'cm' } } })
            : null,
        })),
      });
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
        <label className="text-sm font-medium">Nomor telepon *<input required type="text" inputMode="numeric" pattern="[0-9]*" value={customer.no_hp_penerima} onChange={e => setCustomer({ ...customer, no_hp_penerima: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Tanggal<input required type="date" value={customer.tanggal} onChange={e => setCustomer({ ...customer, tanggal: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Jenis dokumen<select value={customer.faktur} onChange={e => setCustomer({ ...customer, faktur: e.target.value })} className="mt-1 w-full rounded-md border p-2"><option value="FAKTUR">Faktur Pajak</option><option value="NON_FAKTUR">Non-Faktur</option></select></label>
        {customer.faktur === 'FAKTUR' && <label className="text-sm font-medium">Tarif PPN<select required value={customer.ppn_persen} onChange={e => setCustomer({ ...customer, ppn_persen: Number(e.target.value) })} className="mt-1 w-full rounded-md border p-2"><option value={11}>PPN 11%</option><option value={10}>PPN 10%</option></select></label>}
        <label className="text-sm font-medium">Nama NPWP/NIK<input value={customer.nama_npwp} onChange={e => setCustomer({ ...customer, nama_npwp: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium">Nomor NPWP/NIK<input type="text" inputMode="numeric" pattern="[0-9]*" value={customer.no_npwp} onChange={e => setCustomer({ ...customer, no_npwp: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-md border p-2" /></label>
        <label className="text-sm font-medium md:col-span-2">No. PO (opsional)<input value={customer.no_po} onChange={e => setCustomer({ ...customer, no_po: e.target.value })} className="mt-1 w-full rounded-md border p-2" /></label>
      </CardContent></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5" />Informasi Alamat</CardTitle></CardHeader><CardContent className="space-y-6">
        <AlamatForm label="Alamat Pengiriman" value={alamatPengirim} onChange={setAlamatPengirim} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={tagihanSamaPengirim} onChange={e => setTagihanSamaPengirim(e.target.checked)} />Alamat tagihan sama dengan pengiriman</label>
        {!tagihanSamaPengirim && <AlamatForm label="Alamat Tagihan" value={alamatTagihan} onChange={setAlamatTagihan} />}
      </CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Daftar Produk</CardTitle><Button type="button" variant="outline" onClick={() => setItems(rows => [...rows, newItem()])}><Plus className="mr-2 h-4 w-4" />Tambah produk</Button></CardHeader><CardContent className="space-y-4">
        {items.map((item, index) => <section key={index} className="grid gap-3 rounded-lg border p-4 md:grid-cols-12">
          <label className="text-sm md:col-span-4">Nama barang *<input required value={item.nama_barang} onChange={e => setItem(index, 'nama_barang', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Kode barang<input value={item.kode_barang} onChange={e => setItem(index, 'kode_barang', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Varian / warna<input value={item.varian_nama} onChange={e => setItem(index, 'varian_nama', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-1">Kuantitas<input required min={1} step={1} type="number" inputMode="numeric" value={item.qty} onChange={e => setItem(index, 'qty', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-2">Harga satuan<input required min={0} step={1} type="number" inputMode="numeric" value={item.harga_satuan} onChange={e => setItem(index, 'harga_satuan', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <label className="text-sm md:col-span-1">Diskon %<input min={0} max={100} step={1} type="number" inputMode="numeric" value={item.diskon} onChange={e => setItem(index, 'diskon', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          <div className="grid grid-cols-2 gap-2 md:col-span-8 md:grid-cols-4">
            <label className="text-sm">Panjang (cm)<input min={0} step="0.1" type="number" value={item.panjang} onChange={e => setItem(index, 'panjang', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
            <label className="text-sm">Lebar (cm)<input min={0} step="0.1" type="number" value={item.lebar} onChange={e => setItem(index, 'lebar', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
            <label className="text-sm">Tinggi (cm)<input min={0} step="0.1" type="number" value={item.tinggi} onChange={e => setItem(index, 'tinggi', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
            <label className="text-sm">Berat (kg)<input min={0} step="0.01" type="number" value={item.berat_kg} onChange={e => setItem(index, 'berat_kg', e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
          </div>
          <button type="button" aria-label="Hapus produk" disabled={items.length === 1} onClick={() => setItems(rows => rows.filter((_, i) => i !== index))} className="self-end rounded-md p-2 text-red-600 disabled:opacity-30"><Trash2 className="h-5 w-5" /></button>
          <p className="text-right text-sm text-slate-500 md:col-span-12">Jumlah: Rp {itemTotal(item).toLocaleString('id-ID')}</p>
        </section>)}
        <div className="space-y-1 text-right"><div className="text-sm text-slate-600">DPP: Rp {total.toLocaleString('id-ID')}</div>{customer.faktur === 'FAKTUR' && <div className="text-sm text-slate-600">PPN {customer.ppn_persen}%: Rp {ppn.toLocaleString('id-ID')}</div>}<div className="text-lg font-bold">Total keseluruhan: Rp {(total + ppn).toLocaleString('id-ID')}</div></div>
      </CardContent></Card>
      <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => router.back()}>Batal</Button><Button type="submit" disabled={loading}>{loading ? 'Menyimpan…' : 'Simpan Penjualan'}</Button></div>
    </form>
  </main>;
}
