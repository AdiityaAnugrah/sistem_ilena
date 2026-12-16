'use client';
import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';
import { interiorGoodsAmounts, interiorItemAmounts } from '@/lib/interiorVat';
import DateInput from '@/components/ui/DateInput';
import DueDateField, { useDueDate } from '@/components/forms/DueDateField';
import { formatDate, formatRupiah, PEMBAYARAN_TIPE } from '@/lib/utils';
import toast from 'react-hot-toast';
import {
  ArrowLeft, FileText, Receipt, CreditCard, Truck,
  Package, User, Phone, Hash, Printer, FilePlus, RotateCcw, Pencil, AlertTriangle, Lock, ChevronDown, Mail, Trash2, Upload, Paperclip,
} from 'lucide-react';
import useAuthStore from '@/store/authStore';
import { useRoomPresence } from '@/hooks/useRoomPresence';
import EmailDokumenModal from '@/components/EmailDokumenModal';
import Select from 'react-select';

// ─── Types ────────────────────────────────────────────────────────────────────
interface ReturItem {
  id: number;
  surat_jalan_interior_id: number;
  penjualan_interior_item_id: number;
  qty_retur: number;
  tanggal: string;
  catatan?: string;
}

interface SuratPengantarInteriorData {
  id: number;
  nomor_surat: string;
  tanggal: string;
  surat_jalan_interior_id: number;
  catatan?: string;
  items: Array<{ id: number; nama_barang: string; qty: number }>;
}

interface SuratJalanInteriorData {
  id: number;
  nomor_surat: string;
  tanggal: string;
  catatan?: string;
  items: Array<{
    id: number;
    penjualan_interior_item_id: number;
    qty_kirim: number;
    item?: { nama_barang: string; kode_barang?: string };
  }>;
  returs?: ReturItem[];
}

// ─── Sub-komponen ──────────────────────────────────────────────────────────────
const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-start gap-3">
    <div className="text-xs w-32 flex-shrink-0 font-medium" style={{ color: '#94a3b8' }}>{label}</div>
    <div className="text-sm font-medium" style={{ color: '#1e293b' }}>{value || '-'}</div>
  </div>
);

const DocItem = ({ nomor, sub, onPrint, onAction, ActionIcon, actionLabel }: {
  nomor: string; sub: string; onPrint?: () => void;
  onAction?: () => void; ActionIcon?: React.ElementType; actionLabel?: string;
}) => (
  <div
    className="flex items-center justify-between p-3 rounded-xl"
    style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}
  >
    <div>
      <div className="text-xs font-mono font-medium" style={{ color: '#334155' }}>{nomor}</div>
      <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{sub}</div>
    </div>
    <div className="flex items-center gap-2">
      {onAction && ActionIcon && (
        <button
          onClick={onAction}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
          style={{ background: '#fff', color: '#475569', border: '1px solid #e2e8f0' }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLElement).style.background = '#f0fdf4';
            (e.currentTarget as HTMLElement).style.color = '#16a34a';
            (e.currentTarget as HTMLElement).style.border = '1px solid #bbf7d0';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLElement).style.background = '#fff';
            (e.currentTarget as HTMLElement).style.color = '#475569';
            (e.currentTarget as HTMLElement).style.border = '1px solid #e2e8f0';
          }}
        >
          <ActionIcon className="h-3.5 w-3.5" />
          {actionLabel || 'Aksi'}
        </button>
      )}
      {onPrint && (
        <button
          onClick={onPrint}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
          style={{ background: '#fff', color: '#475569', border: '1px solid #e2e8f0' }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLElement).style.background = '#fff1f1';
            (e.currentTarget as HTMLElement).style.color = '#FA2F2F';
            (e.currentTarget as HTMLElement).style.border = '1px solid #fecaca';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLElement).style.background = '#fff';
            (e.currentTarget as HTMLElement).style.color = '#475569';
            (e.currentTarget as HTMLElement).style.border = '1px solid #e2e8f0';
          }}
        >
          <Printer className="h-3.5 w-3.5" />
          Cetak
        </button>
      )}
    </div>
  </div>
);

const ModalWrapper = ({ show, onClose, children }: { show: boolean; onClose: () => void; children: React.ReactNode }) => {
  if (!show) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto mx-3 rounded-2xl p-6 animate-fade-in"
        style={{ background: '#fff', boxShadow: '0 20px 60px rgba(15,23,42,0.2)' }}
        onClick={e => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
};

const ModalHeader = ({ icon: Icon, title, sub }: { icon: any; title: string; sub: string }) => (
  <div className="flex items-center gap-3 mb-5">
    <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#fff1f1' }}>
      <Icon className="h-5 w-5" style={{ color: '#FA2F2F' }} />
    </div>
    <div>
      <h3 className="font-bold" style={{ color: '#0f172a' }}>{title}</h3>
      <p className="text-xs" style={{ color: '#94a3b8' }}>{sub}</p>
    </div>
  </div>
);

const modalInputStyle = { background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' };
const modalInputClass = 'w-full px-3 py-2.5 rounded-lg text-sm outline-none transition-all';
const modalFocus = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.border = '1px solid #FA2F2F');
const modalBlur = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.border = '1px solid #e2e8f0');

const ModalInput = ({ label, type = 'text', value, onChange, placeholder }: any) => (
  <div>
    <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>{label}</label>
    {type === 'date' ? (
      <DateInput value={value} onChange={onChange} className={modalInputClass} style={modalInputStyle} />
    ) : (
      <input
        type={type} value={value} onChange={onChange} placeholder={placeholder}
        className={modalInputClass} style={modalInputStyle}
        onFocus={modalFocus} onBlur={modalBlur}
      />
    )}
  </div>
);

const ModalFooter = ({ onClose, onSubmit, loading, label, disabled }: any) => (
  <div className="flex gap-3 mt-5">
    <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold" style={{ background: '#f1f5f9', color: '#475569' }}>
      Batal
    </button>
    <button
      onClick={onSubmit} disabled={loading || disabled}
      className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
      style={{ background: 'linear-gradient(135deg, #FA2F2F, #d41a1a)', boxShadow: '0 2px 12px rgba(244,63,94,0.3)' }}
    >
      {loading ? 'Memproses...' : label}
    </button>
  </div>
);

const ActionButton = ({ onClick, icon: Icon, label, desc }: any) => (
  <button
    onClick={onClick}
    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all"
    style={{ background: '#f8fafc', color: '#334155', border: '1px solid #e2e8f0', textAlign: 'left' }}
    onMouseEnter={e => {
      (e.currentTarget as HTMLElement).style.background = '#fff1f1';
      (e.currentTarget as HTMLElement).style.border = '1px solid #fecaca';
      (e.currentTarget as HTMLElement).style.color = '#FA2F2F';
    }}
    onMouseLeave={e => {
      (e.currentTarget as HTMLElement).style.background = '#f8fafc';
      (e.currentTarget as HTMLElement).style.border = '1px solid #e2e8f0';
      (e.currentTarget as HTMLElement).style.color = '#334155';
    }}
  >
    <Icon className="h-4 w-4 flex-shrink-0" />
    <div>
      <div className="font-semibold">{label}</div>
      <div className="text-xs opacity-60 mt-0.5">{desc}</div>
    </div>
  </button>
);

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function PenjualanInteriorDetail() {
  const { id } = useParams();
  const router = useRouter();
  const { user: me } = useAuthStore();
  const canEditIdentitas = me && ['DEV', 'SUPER_ADMIN', 'ADMIN', 'TEST'].includes(me.role);
  const { others, dataUpdated, clearDataUpdated } = useRoomPresence(`penjualan-interior:${id}`, me?.id);
  const isLocked = others.length > 0;

  const [data, setData] = useState<any>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [loading, setLoading] = useState(true);

  // Edit identitas states
  const [identitasModal, setIdentitasModal] = useState(false);
  const [identitasWarn, setIdentitasWarn] = useState(false);
  const [identitasForm, setIdentitasForm] = useState({ nama_customer: '', nama_pt_npwp: '', no_hp: '', no_po: '', no_npwp: '' });
  const [identitasLoading, setIdentitasLoading] = useState(false);

  // Alamat states for edit identitas
  const [alamatForm, setAlamatForm] = useState({
    provinsi_id: null as number | null,
    kabupaten_id: null as number | null,
    kecamatan_id: null as number | null,
    kelurahan_id: null as number | null,
    detail: '',
    kode_pos: '',
  });
  const [provinsiList, setProvinsiList] = useState<{ value: number; label: string }[]>([]);
  const [kabupatenList, setKabupatenList] = useState<{ value: number; label: string }[]>([]);
  const [kecamatanList, setKecamatanList] = useState<{ value: number; label: string }[]>([]);
  const [kelurahanList, setKelurahanList] = useState<{ value: number; label: string; kodepos?: string }[]>([]);
  const [modal, setModal] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({});
  const toggleCard = (key: string) => setOpenCards(prev => ({ ...prev, [key]: !prev[key] }));
  const [emailModal, setEmailModal] = useState<{ tipe: string; docId: number; nomor: string } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Form states
  const [proformaTanggal, setProformaTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [proformaCatatan, setProformaCatatan] = useState('');
  const [proformaTerms, setProformaTerms] = useState<{ tipe: string; jumlah: string; persen: string }[]>([]);
  const [editProforma, setEditProforma] = useState<any>(null);
  const [editTerms, setEditTerms] = useState<{ tipe: string; jumlah: string; persen: string }[]>([]);
  const [editLoading, setEditLoading] = useState(false);
  const [bayarProforma, setBayarProforma] = useState<any>(null);
  const [bayarTipe, setBayarTipe] = useState('DP');
  const [bayarJumlah, setBayarJumlah] = useState('');
  const [bayarTanggal, setBayarTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [bayarCatatan, setBayarCatatan] = useState('');
  const paymentRequest = useRef({ signature: '', key: '' });
  const paymentPending = useRef(false);
  const [bayarMetode, setBayarMetode] = useState('LAINNYA');
  const [bayarRekening, setBayarRekening] = useState('');
  const [bayarBukti, setBayarBukti] = useState<File | null>(null);
  const [sjTanggal, setSjTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [sjCatatan, setSjCatatan] = useState('');
  const [sjItems, setSjItems] = useState<Record<number, number>>({});
  const [invIntTanggal, setInvIntTanggal] = useState(new Date().toISOString().split('T')[0]);
  const invoiceDue = useDueDate(invIntTanggal);
  const [invIntSjIds, setInvIntSjIds] = useState<number[]>([]);
  const [invIntCatatan, setInvIntCatatan] = useState('');

  // Sub Invoice SJ selection state
  const [subInvSjModal, setSubInvSjModal] = useState<{ open: boolean; proforma: any }>({ open: false, proforma: null });
  const [subInvSjIds, setSubInvSjIds] = useState<number[]>([]);
  const subInvoiceDue = useDueDate(subInvSjModal.proforma?.tanggal || new Date().toISOString().slice(0, 10));

  // Retur state
  const [returModal, setReturModal] = useState<{ open: boolean; sj: SuratJalanInteriorData | null }>({ open: false, sj: null });
  const [returForm, setReturForm] = useState<{
    tanggal: string;
    catatan: string;
    items: Array<{ penjualan_interior_item_id: number; kode_barang: string; nama_barang: string; qty_kirim: number; qty_retur: number | '' }>;
  }>({ tanggal: new Date().toISOString().split('T')[0], catatan: '', items: [] });
  const [returLoading, setReturLoading] = useState(false);

  // SP dari Retur state
  const [spReturModal, setSpReturModal] = useState<{ open: boolean; sjId: number | null; sj: SuratJalanInteriorData | null }>({ open: false, sjId: null, sj: null });
  const [spReturForm, setSpReturForm] = useState({ tanggal: new Date().toISOString().split('T')[0], keterangan: '' });
  const [spReturLoading, setSpReturLoading] = useState(false);

  const fetchData = async () => {
    try {
      const res = await api.get(`/penjualan-interior/${id}`);
      setData(res.data);
      const initQty: Record<number, number> = {};
      res.data.items?.forEach((item: any) => {
        const sisa = item.qty - item.sudah_kirim;
        if (sisa > 0) initQty[item.id] = sisa;
      });
      setSjItems(initQty);
      return res.data;
    } catch {
      toast.error('Gagal memuat data');
    } finally {
      setLoading(false);
    }
  };

  const cancelSale = async () => {
    const alasan_batal = window.prompt('Alasan pembatalan (minimal 5 karakter):');
    if (alasan_batal === null) return;
    if (alasan_batal.trim().length < 5) return toast.error('Alasan pembatalan minimal 5 karakter.');
    setCancelLoading(true);
    try {
      await api.patch(`/penjualan-interior/${id}/status`, { alasan_batal });
      toast.success('Penjualan dibatalkan. Nomor dan dokumen tetap tersimpan; laporan keuangan tidak menghitungnya.');
      await fetchData();
    } catch (error: any) { toast.error(error.response?.data?.message || 'Gagal membatalkan penjualan'); }
    finally { setCancelLoading(false); }
  };

  useEffect(() => { fetchData(); }, [id]);

  const openIdentitasModal = () => {
    setIdentitasForm({
      nama_customer: data.nama_customer || '',
      nama_pt_npwp: data.nama_pt_npwp || '',
      no_hp: data.no_hp || '',
      no_po: data.no_po || '',
      no_npwp: data.no_npwp || '',
    });
    setAlamatForm({
      provinsi_id: data.alamat_provinsi_id ? Number(data.alamat_provinsi_id) : null,
      kabupaten_id: data.alamat_kabupaten_id ? Number(data.alamat_kabupaten_id) : null,
      kecamatan_id: data.alamat_kecamatan_id ? Number(data.alamat_kecamatan_id) : null,
      kelurahan_id: data.alamat_kelurahan_id ? Number(data.alamat_kelurahan_id) : null,
      detail: data.alamat_detail || '',
      kode_pos: data.alamat_kode_pos || '',
    });
    // Fetch provinsi list
    api.get('/alamat/provinsi').then((r: any) => setProvinsiList(r.data.map((x: any) => ({ value: x.id, label: x.label }))));
    setIdentitasWarn(true);
  };

  const saveIdentitas = async () => {
    setIdentitasLoading(true);
    try {
      await api.patch(`/penjualan-interior/${id}/identitas`, {
        ...identitasForm,
        nama_pt_npwp: identitasForm.nama_pt_npwp.trim() || null,
        no_hp: identitasForm.no_hp.trim() || null,
        no_npwp: identitasForm.no_npwp.trim() || null,
        alamat_provinsi_id: alamatForm.provinsi_id,
        alamat_kabupaten_id: alamatForm.kabupaten_id,
        alamat_kecamatan_id: alamatForm.kecamatan_id,
        alamat_kelurahan_id: alamatForm.kelurahan_id,
        alamat_detail: alamatForm.detail,
        alamat_kode_pos: alamatForm.kode_pos,
      });
      toast.success('Identitas berhasil diperbarui');
      setIdentitasModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal menyimpan');
    } finally {
      setIdentitasLoading(false);
    }
  };

  // Cascade fetch untuk dropdown alamat di modal identitas
  useEffect(() => {
    if (alamatForm.provinsi_id) {
      api.get(`/alamat/kabupaten/${alamatForm.provinsi_id}`).then((r: any) =>
        setKabupatenList(r.data.map((x: any) => ({ value: x.id, label: x.label })))
      );
    } else {
      setKabupatenList([]);
    }
  }, [alamatForm.provinsi_id]);

  useEffect(() => {
    if (alamatForm.kabupaten_id) {
      api.get(`/alamat/kecamatan/${alamatForm.kabupaten_id}`).then((r: any) =>
        setKecamatanList(r.data.map((x: any) => ({ value: x.id, label: x.label })))
      );
    } else {
      setKecamatanList([]);
    }
  }, [alamatForm.kabupaten_id]);

  useEffect(() => {
    if (alamatForm.kecamatan_id) {
      api.get(`/alamat/kelurahan/${alamatForm.kecamatan_id}`).then((r: any) =>
        setKelurahanList(r.data.map((x: any) => ({ value: x.id, label: x.label, kodepos: x.kodepos })))
      );
    } else {
      setKelurahanList([]);
    }
  }, [alamatForm.kecamatan_id]);

  const updateAlamat = (field: string, val: any) => {
    setAlamatForm(prev => {
      const next = { ...prev, [field]: val };
      if (field === 'provinsi_id') {
        next.kabupaten_id = null; next.kecamatan_id = null; next.kelurahan_id = null; next.kode_pos = '';
      } else if (field === 'kabupaten_id') {
        next.kecamatan_id = null; next.kelurahan_id = null; next.kode_pos = '';
      } else if (field === 'kecamatan_id') {
        next.kelurahan_id = null; next.kode_pos = '';
      }
      return next;
    });
  };

  const handleKelurahanChange = (opt: any) => {
    const kodepos = opt?.kodepos ? String(opt.kodepos).slice(0, 5) : '';
    setAlamatForm(prev => ({ ...prev, kelurahan_id: opt?.value || null, kode_pos: kodepos }));
  };


  const createProforma = async () => {
    const hasZero = proformaTerms.some(t => !t.jumlah || Number(t.jumlah) <= 0);
    if (hasZero) { toast.error('Jumlah cicilan tidak boleh Rp 0 atau kosong'); return; }
    setDocLoading(true);
    try {
      const terms = proformaTerms
        .filter(t => t.tipe && Number(t.jumlah) > 0)
        .map(t => ({ tipe: t.tipe, jumlah: Number(t.jumlah), persen: t.persen || '' }));
      await api.post(`/penjualan-interior/${id}/proforma`, {
        tanggal: proformaTanggal,
        catatan: proformaCatatan,
        terms: terms.length > 0 ? terms : undefined,
      });
      toast.success('Proforma Invoice berhasil dibuat!');
      setModal(null); setProformaTerms([]); fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal');
    } finally { setDocLoading(false); }
  };

  const openEditProforma = (p: any) => {
    let terms: { tipe: string; jumlah: string; persen: string }[] = [];
    try { terms = p.terms ? JSON.parse(p.terms).map((t: any) => ({ tipe: t.tipe || 'DP', jumlah: String(t.jumlah || ''), persen: String(t.persen || '') })) : []; } catch { terms = []; }
    setEditProforma(p);
    setEditTerms(terms);
    setModal('editProforma');
  };

  const handleEditProforma = async () => {
    setEditLoading(true);
    try {
      const terms = editTerms
        .filter(t => t.tipe && Number(t.jumlah) > 0)
        .map(t => ({ tipe: t.tipe, jumlah: Number(t.jumlah), persen: t.persen || '' }));
      await api.patch(`/penjualan-interior/${id}/proforma/${editProforma.id}`, { terms });
      toast.success('Proforma berhasil diupdate!');
      setModal(null); setEditProforma(null); setEditTerms([]); fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal update proforma');
    } finally { setEditLoading(false); }
  };

  const createPembayaran = async () => {
    if (paymentPending.current) return;
    if (!bayarJumlah) { toast.error('Jumlah wajib diisi'); return; }
    if (!bayarBukti) {
      const lanjut = window.confirm('Bukti pembayaran belum diupload. Tetap simpan pembayaran tanpa bukti?');
      if (!lanjut) return;
    }
    paymentPending.current = true;
    setDocLoading(true);
    try {
      const signature = JSON.stringify([id, bayarTipe, bayarMetode, bayarRekening, bayarJumlah, bayarTanggal, bayarCatatan]);
      if (paymentRequest.current.signature !== signature) paymentRequest.current = { signature, key: crypto.randomUUID() };
      const formData = new FormData();
      formData.append('request_key', paymentRequest.current.key);
      formData.append('metode', bayarMetode);
      formData.append('rekening', bayarRekening);
      formData.append('tipe', bayarTipe);
      formData.append('jumlah', bayarJumlah);
      formData.append('tanggal', bayarTanggal);
      formData.append('catatan', bayarCatatan);
      if (bayarBukti) formData.append('bukti_bayar', bayarBukti);

      await api.post(`/penjualan-interior/${id}/pembayaran`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      paymentRequest.current = { signature: '', key: '' };
      toast.success('Pembayaran berhasil!');
      setModal(null); setBayarJumlah(''); setBayarBukti(null); fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal');
    } finally { paymentPending.current = false; setDocLoading(false); }
  };

  const openPembayaranGlobal = () => {
    setBayarProforma(null);
    setBayarTipe('DP');
    setBayarJumlah('');
    setBayarTanggal(new Date().toISOString().split('T')[0]);
    setBayarCatatan('');
    setBayarBukti(null);
    setModal('pembayaran');
  };

  const openBuktiPembayaran = async (pembayaranId: number) => {
    try {
      const res = await api.get(`/penjualan-interior/${id}/pembayaran/${pembayaranId}/bukti`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast.error('Gagal membuka bukti pembayaran');
    }
  };

  const createSJ = async () => {
    const selectedItems = Object.entries(sjItems)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty_kirim]) => ({ penjualan_interior_item_id: Number(itemId), qty_kirim }));
    if (selectedItems.length === 0) { toast.error('Pilih minimal 1 item'); return; }
    setDocLoading(true);
    try {
      await api.post(`/penjualan-interior/${id}/surat-jalan`, { tanggal: sjTanggal, catatan: sjCatatan, items: selectedItems });
      toast.success('Surat Jalan berhasil dibuat!');
      setModal(null); fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal');
    } finally { setDocLoading(false); }
  };

  const createInvoiceInterior = async () => {
    if (!invoiceDue.isValid) return toast.error('Periksa tanggal dokumen dan jatuh tempo');
    if (invIntSjIds.length === 0) { toast.error('Pilih minimal 1 Surat Jalan'); return; }
    setDocLoading(true);
    try {
      await api.post(`/penjualan-interior/${id}/invoice`, {
        tanggal: invIntTanggal, jatuh_tempo: invoiceDue.date, surat_jalan_ids: invIntSjIds, catatan: invIntCatatan,
      });
      toast.success('Invoice Interior berhasil dibuat!');
      setModal(null); setInvIntSjIds([]); fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal');
    } finally { setDocLoading(false); }
  };

  const openReturModal = (sj: SuratJalanInteriorData) => {
    setReturForm({
      tanggal: new Date().toISOString().split('T')[0],
      catatan: '',
      items: sj.items.map((sjItem: any) => ({
        penjualan_interior_item_id: sjItem.penjualan_interior_item_id,
        kode_barang: sjItem.item?.kode_barang || '',
        nama_barang: sjItem.item?.nama_barang || '',
        qty_kirim: sjItem.qty_kirim,
        qty_retur: '',
      })),
    });
    setReturModal({ open: true, sj });
  };

  const handleSubmitRetur = async () => {
    const hasAny = returForm.items.some(i => Number(i.qty_retur) > 0);
    if (!hasAny) { toast.error('Minimal 1 item harus memiliki qty retur > 0'); return; }
    for (const i of returForm.items) {
      if (Number(i.qty_retur) > i.qty_kirim) {
        toast.error(`Qty retur tidak boleh melebihi qty kirim (${i.nama_barang})`);
        return;
      }
    }
    setReturLoading(true);
    try {
      const sjId = returModal.sj?.id;
      await api.post(`/penjualan-interior/${id}/retur-sj`, {
        surat_jalan_interior_id: sjId,
        tanggal: returForm.tanggal,
        catatan: returForm.catatan,
        items: returForm.items
          .filter(i => Number(i.qty_retur) > 0)
          .map(i => ({ penjualan_interior_item_id: i.penjualan_interior_item_id, qty_retur: Number(i.qty_retur) })),
      });
      toast.success('Retur berhasil dicatat!');
      setReturModal({ open: false, sj: null });
      const freshData = await fetchData();
      const freshSj = freshData?.suratJalans?.find((s: any) => s.id === sjId) ?? null;
      setSpReturForm({ tanggal: new Date().toISOString().split('T')[0], keterangan: '' });
      setSpReturModal({ open: true, sjId: sjId ?? null, sj: freshSj });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal menyimpan retur');
    } finally {
      setReturLoading(false);
    }
  };

  const handleSubmitSpFromRetur = async () => {
    if (!spReturForm.tanggal) { toast.error('Tanggal wajib diisi'); return; }
    setSpReturLoading(true);
    try {
      const res = await api.post(`/penjualan-interior/${id}/sp-from-retur`, {
        surat_jalan_interior_id: spReturModal.sjId,
        tanggal: spReturForm.tanggal,
        keterangan: spReturForm.keterangan,
      });
      toast.success(`Surat Pengantar ${res.data.nomor_sp} berhasil dibuat!`);
      setSpReturModal({ open: false, sjId: null, sj: null });
      fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Gagal membuat Surat Pengantar');
    } finally {
      setSpReturLoading(false);
    }
  };

  const printDoc = async (type: string, docId: number) => {
    try {
      const res = await api.post('/auth/print-token');
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
      window.open(`${baseUrl}/dokumen/${type}/${docId}/print?token=${res.data.token}`, '_blank');
    } catch {
      toast.error('Gagal membuka dokumen');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <div className="skeleton w-8 h-8 rounded-lg" />
          <div className="skeleton h-7 w-56 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="col-span-2 skeleton h-72 rounded-2xl" />
          <div className="skeleton h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!data) return (
    <div className="flex flex-col items-center justify-center py-24">
      <p className="text-sm" style={{ color: '#94a3b8' }}>Data tidak ditemukan</p>
    </div>
  );

  const { ppn, total: goodsTotal } = interiorGoodsAmounts(data.items || [], data);
  const biayaAssembly = Math.round(Number(data.biaya_assembly || 0));
  const biayaKirim = Math.round(Number(data.biaya_kirim || 0));
  const grandTotal = goodsTotal + biayaAssembly + biayaKirim;
  const totalBayar = data.pembayarans?.reduce((s: number, p: any) => s + parseFloat(p.jumlah), 0) || 0;
  const sisa = Math.max(0, grandTotal - totalBayar);

  return (
    <div className="space-y-6">
      {/* Real-time presence warning */}
      {isLocked && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium"
          style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}>
          <Lock className="h-4 w-4 shrink-0" style={{ color: '#d97706' }} />
          <span>
            <strong>{others.map(u => u.nama).join(', ')}</strong> lain sedang membuka halaman ini.
            Tombol edit dikunci sementara untuk mencegah konflik data.
          </span>
        </div>
      )}
      {/* Data updated notification */}
      {dataUpdated && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-sm font-medium"
          style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46' }}>
          <span>Data telah diperbarui oleh pengguna lain.</span>
          <button
            onClick={() => { clearDataUpdated(); window.location.reload(); }}
            className="px-3 py-1 rounded-lg text-xs font-semibold transition-all"
            style={{ background: '#059669', color: '#fff' }}
          >
            Muat Ulang
          </button>
        </div>
      )}
      {/* Header */}
      <div className="flex items-center gap-4">
        <button
          onClick={() => router.back()}
          className="p-2 rounded-xl transition-all"
          style={{ background: '#fff', border: '1px solid #e2e8f0' }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = '#f8fafc'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = '#fff'}
        >
          <ArrowLeft className="h-4 w-4" style={{ color: '#475569' }} />
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: '#0f172a' }}>
            Detail Penjualan Interior
          </h1>
          <p className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>
            No. PO: {data.no_po} · {formatDate(data.tanggal)} · {data.faktur === 'FAKTUR' ? 'Faktur Pajak' : 'Non Faktur'}
          </p>
        </div>
        <span
          className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold"
          style={
            data.status === 'DIBATALKAN' ? { background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' } :
            data.status === 'ACTIVE' ? { background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' } :
            data.status === 'COMPLETED' ? { background: '#fff1f1', color: '#FA2F2F', border: '1px solid #fecaca' } :
            { background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0' }
          }
        >
          {data.status === 'DIBATALKAN' ? 'Dibatalkan' : data.status}
        </span>
        {canEditIdentitas && data.status !== 'DIBATALKAN' && <button onClick={cancelSale} disabled={cancelLoading || isLocked} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">{cancelLoading ? 'Memproses…' : 'Batalkan'}</button>}
      </div>

      {data.status === 'DIBATALKAN' && <div role="status" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Transaksi dibatalkan; nomor dan dokumen tetap tersimpan. Alasan: {data.alasan_batal || '—'}</div>}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl p-4" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
          <div className="text-xs font-medium mb-1" style={{ color: '#94a3b8' }}>Total Seluruh Pesanan</div>
          <div className="text-base font-black" style={{ color: '#1e293b' }}>{formatRupiah(grandTotal)}</div>
        </div>
        <div className="rounded-2xl p-4" style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
          <div className="text-xs font-medium mb-1" style={{ color: '#6ee7b7' }}>Total Terbayar</div>
          <div className="text-base font-black" style={{ color: '#059669' }}>{formatRupiah(totalBayar)}</div>
        </div>
        <div className="rounded-2xl p-4" style={{ background: sisa > 0 ? '#fff7ed' : '#ecfdf5', border: `1px solid ${sisa > 0 ? '#fed7aa' : '#a7f3d0'}`, boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
          <div className="text-xs font-medium mb-1" style={{ color: sisa > 0 ? '#f97316' : '#6ee7b7' }}>Sisa Tagihan</div>
          <div className="text-base font-black" style={{ color: sisa > 0 ? '#c2410c' : '#059669' }}>{formatRupiah(sisa)}</div>
        </div>
      </div>

      <p className="text-xs" style={{ color: '#475569' }}>Nilai pada detail ini mencakup seluruh pesanan, bukan hanya invoice pada bulan yang difilter di daftar. Pembayaran DP sudah termasuk PPN bila dikenakan.</p>
      {data.ringkasanPembayaran?.perluRekonsiliasi && (
        <div role="status" className="rounded-xl border p-4 text-sm" style={{ background: '#fff7ed', borderColor: '#fed7aa', color: '#9a3412' }}>
          Status proyek tercatat Selesai, tetapi pembayaran belum lunas: sisa {formatRupiah(sisa)}. Periksa rekonsiliasi pembayaran terhadap nominal invoice; sisa tagihan tetap dicatat dan tidak dihapus otomatis.
        </div>
      )}

      {/* ── Ringkasan Dokumen ── */}
      {(() => {
        const subInvoices = (data.proformas || []).filter((p: any) => p.nomor_sub_invoice);
        const printSubInvoice = async (p: any) => {
          const doPrint = async () => {
            try {
              const res = await api.post('/auth/print-token');
              const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
              window.open(`${baseUrl}/dokumen/proforma/${p.id}/sub-invoice/print?token=${res.data.token}`, '_blank');
              fetchData();
            } catch { toast.error('Gagal membuka dokumen'); }
          };

          // Jika sudah pernah punya nomor sub invoice (reprint), langsung cetak
          if (p.nomor_sub_invoice) {
            await doPrint();
            return;
          }

          // Every new Sub-Invoice asks for its due date, even without a Surat Jalan.
          let savedSjIds: number[] = [];
          try { savedSjIds = JSON.parse(p.sub_invoice_sj_ids || '[]'); } catch { /* no saved selection */ }
          setSubInvSjIds(Array.isArray(savedSjIds) ? savedSjIds.map(Number) : []);
          subInvoiceDue.load(p.jatuh_tempo);
          setSubInvSjModal({ open: true, proforma: p });
        };
        const deleteSubInvoice = (p: any) => {
          setConfirmModal({
            title: 'Hapus Sub Invoice',
            message: `Hapus Sub Invoice ${p.nomor_sub_invoice}? Nomor ini akan dihapus dan semua nomor di atasnya akan disesuaikan otomatis.`,
            onConfirm: async () => {
              setConfirmLoading(true);
              try {
                await api.delete(`/dokumen/proforma/${p.id}/sub-invoice`);
                toast.success('Sub invoice berhasil dihapus');
                setConfirmModal(null);
                fetchData();
              } catch { toast.error('Gagal menghapus sub invoice'); }
              finally { setConfirmLoading(false); }
            },
          });
        };

        const deleteDoc = (opts: { title: string; message: string; url: string; successMsg: string }) => {
          setConfirmModal({
            title: opts.title,
            message: opts.message,
            onConfirm: async () => {
              setConfirmLoading(true);
              try {
                await api.delete(opts.url);
                toast.success(opts.successMsg);
                setConfirmModal(null);
                fetchData();
              } catch (err: any) {
                toast.error(err?.response?.data?.message || 'Gagal menghapus dokumen');
              } finally { setConfirmLoading(false); }
            },
          });
        };

        const docCards = [
          {
            key: 'proforma',
            label: 'Proforma Invoice',
            icon: FileText,
            color: '#7c3aed',
            bg: '#f5f3ff',
            border: '#ddd6fe',
            items: (data.proformas || []).map((p: any) => ({
              nomor: p.nomor_proforma,
              sub: formatDate(p.tanggal) + ' · ' + formatRupiah(p.total),
              onPrint: () => printDoc('proforma', p.id),
              extraButtons: [
                {
                  label: <Pencil className="h-3 w-3" />,
                  title: 'Edit Terms',
                  hoverBg: '#fefce8', hoverColor: '#92400e', hoverBorder: '#fde68a',
                  onClick: () => openEditProforma(p),
                },
                {
                  label: <><CreditCard className="h-3 w-3" /><span>Bayar</span></>,
                  title: 'Tambah Pembayaran',
                  hoverBg: '#f0fdf4', hoverColor: '#16a34a', hoverBorder: '#bbf7d0',
                  onClick: () => { setBayarProforma(p); setBayarTipe(''); setBayarJumlah(''); setBayarBukti(null); setModal('pembayaran'); },
                },
                {
                  label: <><FileText className="h-3 w-3" /><span>Sub</span></>,
                  title: 'Cetak Sub Invoice',
                  hoverBg: '#eff6ff', hoverColor: '#2563eb', hoverBorder: '#bfdbfe',
                  onClick: () => printSubInvoice(p),
                },
                {
                  label: <Mail className="h-3 w-3" />,
                  title: 'Kirim Email',
                  hoverBg: '#fdf4ff', hoverColor: '#86198f', hoverBorder: '#f0abfc',
                  onClick: () => setEmailModal({ tipe: 'proforma', docId: p.id, nomor: p.nomor_proforma }),
                },
                ...(me?.role === 'DEV' ? [{
                  label: <Trash2 className="h-3 w-3" />,
                  title: 'Hapus Proforma',
                  hoverBg: '#fef2f2', hoverColor: '#dc2626', hoverBorder: '#fecaca',
                  onClick: () => deleteDoc({
                    title: 'Hapus Proforma Invoice',
                    message: `Hapus ${p.nomor_proforma}? Nomor proforma dan sub invoice (jika ada) akan disesuaikan otomatis.`,
                    url: `/dev/dokumen/proforma/${p.id}`,
                    successMsg: `Proforma ${p.nomor_proforma} berhasil dihapus`,
                  }),
                }] : []),
              ],
            })),
          },
          {
            key: 'sub-invoice',
            label: 'Invoice (Sub)',
            icon: Receipt,
            color: '#2563eb',
            bg: '#eff6ff',
            border: '#bfdbfe',
            items: subInvoices.map((p: any) => ({
              nomor: p.nomor_sub_invoice,
              sub: `${formatDate(p.tanggal)}${p.jatuh_tempo ? ` · JT ${formatDate(p.jatuh_tempo)}` : ''}`,
              onPrint: () => printSubInvoice(p),
              extraButtons: [
                {
                  label: <Mail className="h-3 w-3" />,
                  title: 'Kirim Email',
                  hoverBg: '#fdf4ff', hoverColor: '#86198f', hoverBorder: '#f0abfc',
                  onClick: () => setEmailModal({ tipe: 'sub-invoice', docId: p.id, nomor: p.nomor_sub_invoice }),
                },
                ...(me?.role === 'DEV' ? [{
                  label: <Trash2 className="h-3 w-3" />,
                  title: 'Hapus Sub Invoice',
                  hoverBg: '#fff1f2', hoverColor: '#be123c', hoverBorder: '#fecdd3',
                  onClick: () => deleteSubInvoice(p),
                }] : []),
              ],
            })),
          },
          {
            key: 'sj',
            label: 'Surat Jalan',
            icon: Truck,
            color: '#059669',
            bg: '#ecfdf5',
            border: '#a7f3d0',
            items: (data.suratJalans || []).map((sj: any) => ({
              nomor: sj.nomor_surat,
              sub: formatDate(sj.tanggal) + (sj.returs?.length > 0 ? ` · ${sj.returs.length} retur` : ''),
              onPrint: () => printDoc('surat-jalan-interior', sj.id),
              extraButtons: [
                {
                  label: <><RotateCcw className="h-3 w-3" /><span>Retur</span></>,
                  title: 'Input Retur',
                  hoverBg: '#fff7ed', hoverColor: '#c2410c', hoverBorder: '#fed7aa',
                  onClick: () => openReturModal(sj),
                },
                {
                  label: <Mail className="h-3 w-3" />,
                  title: 'Kirim Email',
                  hoverBg: '#fdf4ff', hoverColor: '#86198f', hoverBorder: '#f0abfc',
                  onClick: () => setEmailModal({ tipe: 'surat-jalan-interior', docId: sj.id, nomor: sj.nomor_surat }),
                },
                ...(me?.role === 'DEV' ? [{
                  label: <Trash2 className="h-3 w-3" />,
                  title: 'Hapus Surat Jalan',
                  hoverBg: '#fef2f2', hoverColor: '#dc2626', hoverBorder: '#fecaca',
                  onClick: () => deleteDoc({
                    title: 'Hapus Surat Jalan',
                    message: `Hapus ${sj.nomor_surat}? Invoice yang terhubung ke SJ ini juga akan ikut terhapus. Semua nomor akan disesuaikan otomatis.`,
                    url: `/dev/dokumen/sj-interior/${sj.id}`,
                    successMsg: `Surat Jalan ${sj.nomor_surat} berhasil dihapus`,
                  }),
                }] : []),
              ],
              extraContent: sj.returs?.length > 0 ? (
                <div className="px-3 pb-2.5">
                  <button
                    onClick={() => { setSpReturForm({ tanggal: new Date().toISOString().split('T')[0], keterangan: '' }); setSpReturModal({ open: true, sjId: sj.id, sj }); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all"
                    style={{ background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0' }}
                    onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#dcfce7'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = '#f0fdf4'; }}
                  >
                    <FilePlus className="h-3.5 w-3.5 flex-shrink-0" />
                    Buat Surat Pengantar Retur ({sj.returs.length} item)
                  </button>
                </div>
              ) : null,
            })),
          },
          {
            key: 'sp',
            label: 'Surat Pengantar',
            icon: FilePlus,
            color: '#0369a1',
            bg: '#f0f9ff',
            border: '#bae6fd',
            items: (data.suratPengantars || []).map((sp: any) => ({
              nomor: sp.nomor_surat,
              sub: formatDate(sp.tanggal),
              onPrint: () => printDoc('sp-interior', sp.id),
              extraButtons: [
                {
                  label: <Mail className="h-3 w-3" />,
                  title: 'Kirim Email',
                  hoverBg: '#fdf4ff', hoverColor: '#86198f', hoverBorder: '#f0abfc',
                  onClick: () => setEmailModal({ tipe: 'sp-interior', docId: sp.id, nomor: sp.nomor_surat }),
                },
                ...(me?.role === 'DEV' ? [{
                  label: <Trash2 className="h-3 w-3" />,
                  title: 'Hapus Surat Pengantar',
                  hoverBg: '#fef2f2', hoverColor: '#dc2626', hoverBorder: '#fecaca',
                  onClick: () => deleteDoc({
                    title: 'Hapus Surat Pengantar',
                    message: `Hapus ${sp.nomor_surat}? Nomor akan disesuaikan otomatis.`,
                    url: `/dev/dokumen/sp-interior/${sp.id}`,
                    successMsg: `Surat Pengantar ${sp.nomor_surat} berhasil dihapus`,
                  }),
                }] : []),
              ],
            })),
          },
          {
            key: 'invoice',
            label: 'Invoice',
            icon: Receipt,
            color: '#dc2626',
            bg: '#fff1f1',
            border: '#fecaca',
            items: (data.invoices || []).map((inv: any) => ({
              nomor: inv.nomor_invoice,
              sub: formatDate(inv.tanggal),
              onPrint: () => printDoc('invoice-interior', inv.id),
              extraButtons: [
                {
                  label: <Mail className="h-3 w-3" />,
                  title: 'Kirim Email',
                  hoverBg: '#fdf4ff', hoverColor: '#86198f', hoverBorder: '#f0abfc',
                  onClick: () => setEmailModal({ tipe: 'invoice-interior', docId: inv.id, nomor: inv.nomor_invoice }),
                },
                ...(me?.role === 'DEV' ? [{
                  label: <Trash2 className="h-3 w-3" />,
                  title: 'Hapus Invoice',
                  hoverBg: '#fef2f2', hoverColor: '#dc2626', hoverBorder: '#fecaca',
                  onClick: () => deleteDoc({
                    title: 'Hapus Invoice',
                    message: `Hapus ${inv.nomor_invoice}? Nomor akan disesuaikan otomatis.`,
                    url: `/dev/dokumen/invoice-interior/${inv.id}`,
                    successMsg: `Invoice ${inv.nomor_invoice} berhasil dihapus`,
                  }),
                }] : []),
              ],
            })),
          },
        ];
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {docCards.map(card => {
              const isOpen = !!openCards[card.key];
              const Icon = card.icon;
              return (
                <div key={card.key} className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #e8edf5', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                  {/* Card header */}
                  <button
                    className="w-full flex items-center justify-between px-4 py-3 transition-all"
                    style={{ background: isOpen ? card.bg : '#fff' }}
                    onClick={() => toggleCard(card.key)}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: card.bg }}>
                        <Icon className="h-3.5 w-3.5" style={{ color: card.color }} />
                      </div>
                      <div className="text-left min-w-0">
                        <div className="text-xs font-semibold truncate" style={{ color: '#334155' }}>{card.label}</div>
                        <div className="text-xs" style={{ color: card.items.length > 0 ? card.color : '#94a3b8' }}>
                          {card.items.length} dokumen
                        </div>
                      </div>
                    </div>
                    <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 ml-1 transition-transform" style={{ color: '#94a3b8', transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }} />
                  </button>

                  {/* Card body */}
                  {isOpen && (
                    <div className="border-t" style={{ borderColor: card.border }}>
                      {card.items.length === 0 ? (
                        <p className="text-xs text-center py-3" style={{ color: '#94a3b8' }}>Belum ada dokumen</p>
                      ) : (
                        <div className="divide-y" style={{ borderColor: '#f1f5f9' }}>
                          {card.items.map((item: any, idx: number) => (
                            <div key={idx} style={{ background: idx % 2 === 0 ? '#fff' : '#fafbfc' }}>
                              <div className="px-3 pt-2.5 pb-2">
                                {/* Nomor + tanggal */}
                                <div className="mb-1.5">
                                  <div className="text-xs font-mono font-semibold" style={{ color: '#334155', wordBreak: 'break-all' }}>{item.nomor}</div>
                                  <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{item.sub}</div>
                                </div>
                                {/* Action buttons — wrap otomatis jika banyak */}
                                <div className="flex flex-wrap gap-1">
                                  {(item.extraButtons || []).map((btn: any, bi: number) => (
                                    <button key={bi} onClick={btn.onClick} title={btn.title}
                                      className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-all"
                                      style={{ background: '#fff', color: '#475569', border: '1px solid #e2e8f0' }}
                                      onMouseEnter={e => { const el = e.currentTarget as HTMLElement; el.style.background = btn.hoverBg; el.style.color = btn.hoverColor; el.style.border = `1px solid ${btn.hoverBorder}`; }}
                                      onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.background = '#fff'; el.style.color = '#475569'; el.style.border = '1px solid #e2e8f0'; }}
                                    >{btn.label}</button>
                                  ))}
                                  <button
                                    onClick={item.onPrint}
                                    title="Cetak"
                                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-all"
                                    style={{ background: '#fff', color: '#475569', border: '1px solid #e2e8f0' }}
                                    onMouseEnter={e => { const el = e.currentTarget as HTMLElement; el.style.background = '#fff1f1'; el.style.color = '#FA2F2F'; el.style.border = '1px solid #fecaca'; }}
                                    onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.background = '#fff'; el.style.color = '#475569'; el.style.border = '1px solid #e2e8f0'; }}
                                  >
                                    <Printer className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                              {item.extraContent}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* 2-column desktop layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* ── LEFT: Customer Info + Daftar Barang ── */}
        <div className="lg:col-span-2 space-y-5">
          {/* Informasi Customer */}
          <div className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #e8edf5', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
            <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid #f1f5f9' }}>
              <div className="flex items-center gap-2">
                <User className="h-4 w-4" style={{ color: '#94a3b8' }} />
                <h2 className="text-sm font-bold" style={{ color: '#1e293b' }}>Informasi Customer</h2>
              </div>
              {canEditIdentitas && (
                <button onClick={openIdentitasModal}
                  disabled={isLocked}
                  title={isLocked ? 'Dikunci — pengguna lain sedang membuka halaman ini' : undefined}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ background: '#fff1f1', color: '#FA2F2F', border: '1px solid #fecaca' }}
                  onMouseEnter={e => { if (!isLocked) (e.currentTarget as HTMLElement).style.background = '#fee2e2'; }}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = '#fff1f1'}>
                  {isLocked ? <Lock className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                  Edit
                </button>
              )}
            </div>
            <div className="p-5 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
              <InfoRow label="Nama Customer" value={data.nama_customer} />
              {data.nama_pt_npwp && <InfoRow label="PT / NPWP" value={data.nama_pt_npwp} />}
              {data.no_hp && <InfoRow label="No. HP" value={data.no_hp} />}
              <InfoRow label="Faktur" value={data.faktur === 'FAKTUR' ? 'Faktur Pajak' : 'Non Faktur'} />
              {data.no_npwp && <InfoRow label="No. NPWP" value={data.no_npwp} />}
              {!!data.pakai_ppn && <InfoRow label="PPN" value={`${data.ppn_persen}%`} />}
              {(data.alamat_detail || data.alamatProvinsi || data.alamatKabupaten) && (
                <div className="col-span-2 sm:col-span-3 flex items-start gap-3 pt-1">
                  <div className="text-xs w-32 flex-shrink-0 font-medium" style={{ color: '#94a3b8' }}>Alamat</div>
                  <div className="text-sm font-medium" style={{ color: '#1e293b' }}>
                    {[
                      data.alamat_detail,
                      data.alamatKelurahan?.label,
                      data.alamatKecamatan?.label,
                      data.alamatKabupaten?.label,
                      data.alamatProvinsi?.label,
                      data.alamat_kode_pos,
                    ].filter(Boolean).join(', ') || '-'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Daftar Barang */}
          <div className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #e8edf5', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
            <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid #f1f5f9' }}>
              <Package className="h-4 w-4" style={{ color: '#94a3b8' }} />
              <h2 className="text-sm font-bold" style={{ color: '#1e293b' }}>Daftar Barang</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                    {['Kode', 'Nama Barang', 'Terkirim', 'Harga Satuan', 'Jumlah'].map(h => (
                      <th key={h} className="px-5 py-3 text-xs font-semibold uppercase tracking-wider text-left" style={{ color: '#94a3b8' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.items?.map((item: any, idx: number) => {
                    const done = item.sudah_kirim >= item.qty;
                    const amount = interiorItemAmounts(item, data);
                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f8fafc', background: idx % 2 === 0 ? '#fff' : '#fafbfc' }}>
                        <td className="px-5 py-3 text-xs font-mono" style={{ color: '#94a3b8' }}>{item.kode_barang}</td>
                        <td className="px-5 py-3 text-sm font-medium" style={{ color: '#1e293b' }}>{item.nama_barang}</td>
                        <td className="px-5 py-3 text-center">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                            style={done ? { background: '#ecfdf5', color: '#059669' } : { background: '#fff7ed', color: '#c2410c' }}>
                            {item.sudah_kirim}/{item.qty}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-sm whitespace-nowrap" style={{ color: '#475569' }}>{formatRupiah(amount.inclusiveUnit)}</td>
                        <td className="px-5 py-3 text-sm font-bold text-right whitespace-nowrap" style={{ color: '#1e293b' }}>{formatRupiah(amount.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-4" style={{ borderTop: '1px solid #e8edf5', background: '#f8fafc' }}>
              <dl aria-label="Ringkasan tagihan" className="space-y-3 sm:ml-auto sm:max-w-sm">
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <dt className="font-medium" style={{ color: '#475569' }}>Total barang</dt>
                  <dd className="text-right font-bold tabular-nums whitespace-nowrap" style={{ color: '#1e293b' }}>{formatRupiah(goodsTotal)}</dd>
                </div>
                {biayaAssembly > 0 && <div className="flex items-baseline justify-between gap-4 text-sm" style={{ color: '#475569' }}><dt>Biaya assembly</dt><dd className="text-right tabular-nums whitespace-nowrap">{formatRupiah(biayaAssembly)}</dd></div>}
                {biayaKirim > 0 && <div className="flex items-baseline justify-between gap-4 text-sm" style={{ color: '#475569' }}><dt>Biaya kirim</dt><dd className="text-right tabular-nums whitespace-nowrap">{formatRupiah(biayaKirim)}</dd></div>}
                <div className="flex items-baseline justify-between gap-4 pt-3 text-base font-black" style={{ borderTop: '1px solid #e2e8f0' }}>
                  <dt style={{ color: '#0f172a' }}>Total tagihan</dt>
                  <dd className="text-right tabular-nums whitespace-nowrap" style={{ color: '#b91c1c' }}>{formatRupiah(grandTotal)}</dd>
                </div>
              </dl>
            </div>
            {!!data.pakai_ppn && (
              <details className="px-5 sm:ml-auto sm:max-w-[424px]">
                <summary className="min-h-[44px] cursor-pointer py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]" style={{ color: '#475569' }}>
                  Lihat rincian PPN
                </summary>
                <div className="pb-4 sm:ml-auto sm:max-w-sm">
                  <p className="mb-3 text-xs" style={{ color: '#64748b' }}>PPN sudah termasuk dalam total barang.</p>
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-2 text-sm" style={{ color: '#475569' }}>
                    <dt>Nilai seluruh barang sebelum PPN</dt>
                    <dd className="text-right font-medium tabular-nums whitespace-nowrap">{formatRupiah(goodsTotal - ppn)}</dd>
                    <dt>PPN {data.ppn_persen}%</dt>
                    <dd className="text-right font-medium tabular-nums whitespace-nowrap">{formatRupiah(ppn)}</dd>
                  </dl>
                </div>
              </details>
            )}
          </div>
        </div>

        {/* ── RIGHT: Dokumen Panel ── */}
        <div className="space-y-4">
          {/* Buat Dokumen */}
          <div className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #e8edf5', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
            <div className="px-5 py-4" style={{ borderBottom: '1px solid #f1f5f9' }}>
              <h2 className="text-sm font-bold" style={{ color: '#1e293b' }}>Buat Dokumen</h2>
            </div>
            <div className="p-4 space-y-2">
              <ActionButton onClick={() => setModal('proforma')} icon={FileText} label="Proforma Invoice" desc="Tagihan awal ke customer" />
              <ActionButton onClick={openPembayaranGlobal} icon={CreditCard} label="Pembayaran" desc="Catat pembayaran langsung tanpa wajib proforma" />
              {data.items?.some((i: any) => i.qty - i.sudah_kirim > 0) && (
                <ActionButton onClick={() => setModal('sj')} icon={Truck} label="Surat Jalan" desc="Kirim barang ke customer" />
              )}
              <ActionButton onClick={() => { invoiceDue.reset(); setModal('invoice-interior'); }} icon={Receipt} label="Invoice Interior" desc="Tagihan berdasarkan pengiriman" />
            </div>
          </div>

          {/* Riwayat Pembayaran */}
          <div className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #e8edf5', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
            <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid #f1f5f9' }}>
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4" style={{ color: '#16a34a' }} />
                <h2 className="text-sm font-bold" style={{ color: '#1e293b' }}>Pembayaran</h2>
              </div>
              <button
                onClick={openPembayaranGlobal}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                style={{ background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0' }}
              >
                + Bayar
              </button>
            </div>
            <div className="p-4 space-y-2">
              {(data.pembayarans || []).length === 0 ? (
                <p className="text-xs text-center py-3" style={{ color: '#94a3b8' }}>Belum ada pembayaran</p>
              ) : (
                (data.pembayarans || []).map((p: any) => (
                  <div key={p.id} className="p-3 rounded-xl" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold" style={{ color: '#1e293b' }}>
                          {PEMBAYARAN_TIPE.find((t: any) => t.value === p.tipe)?.label || p.tipe}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{formatDate(p.tanggal)}</div>
                        {p.catatan && <div className="text-xs mt-1" style={{ color: '#64748b' }}>{p.catatan}</div>}
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-black" style={{ color: '#059669' }}>{formatRupiah(p.jumlah)}</div>
                        {p.bukti_bayar && (
                          <button
                            onClick={() => openBuktiPembayaran(p.id)}
                            className="mt-1 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold"
                            style={{ background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' }}
                          >
                            <Paperclip className="h-3 w-3" />
                            Bukti
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>{/* end right column */}
      </div>{/* end main grid */}

      {/* ── Modal Proforma ── */}
      {modal === 'proforma' && (() => {
        // Hitung total sudah dibayar dari pembayaran sebelumnya
        const TIPE_LABEL_MAP: Record<string, string> = { DP: 'DP', TERMIN_1: 'Termin 1', TERMIN_2: 'Termin 2', TERMIN_3: 'Termin 3', PELUNASAN_AKHIR: 'Pelunasan Akhir', PELUNASAN_PENUH: 'Pelunasan Penuh' };
        const prevPembayarans: any[] = data.pembayarans || [];
        const totalSudahBayar = prevPembayarans.reduce((s: number, p: any) => s + Number(p.jumlah || 0), 0);
        const sisaTagihan = grandTotal - totalSudahBayar;

        const termTotal = proformaTerms.reduce((s, t) => s + (Number(t.jumlah) || 0), 0);
        const termOver = termTotal > sisaTagihan;
        const termUnder = proformaTerms.length > 0 && termTotal < sisaTagihan;
        const hasZeroTerms = proformaTerms.some(t => !t.jumlah || Number(t.jumlah) <= 0);
        const selisih = sisaTagihan - termTotal;
        const TIPE_OPTS = [
          { value: 'DP', label: 'DP (Uang Muka)' },
          { value: 'TERMIN_1', label: 'Termin 1' },
          { value: 'TERMIN_2', label: 'Termin 2' },
          { value: 'TERMIN_3', label: 'Termin 3' },
          { value: 'PELUNASAN_AKHIR', label: 'Pelunasan Akhir' },
          { value: 'PELUNASAN_PENUH', label: 'Pelunasan Penuh' },
        ];
        const nextTipe = TIPE_OPTS[Math.min(proformaTerms.length, TIPE_OPTS.length - 1)].value;
        return (
          <ModalWrapper show onClose={() => { setModal(null); setProformaTerms([]); }}>
            <ModalHeader icon={FileText} title="Buat Proforma Invoice" sub="Tagihan awal ke customer interior" />
            <div className="space-y-4">
              {/* Ringkasan total & riwayat pembayaran */}
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #e2e8f0' }}>
                <div className="flex items-center justify-between px-3 py-2 text-sm font-semibold" style={{ background: '#f8fafc' }}>
                  <span style={{ color: '#475569' }}>Total Tagihan</span>
                  <span style={{ color: '#0f172a' }}>{formatRupiah(grandTotal)}</span>
                </div>
                {prevPembayarans.length > 0 && (
                  <>
                    {prevPembayarans.map((p: any, i: number) => (
                      <div key={i} className="flex items-center justify-between px-3 py-1.5 text-xs" style={{ background: '#f0fdf4', borderTop: '1px solid #dcfce7' }}>
                        <span style={{ color: '#15803d' }}>✓ {TIPE_LABEL_MAP[p.tipe] || p.tipe} ({p.tanggal ? new Date(p.tanggal).toLocaleDateString('id-ID') : '-'})</span>
                        <span className="font-semibold" style={{ color: '#15803d' }}>-{formatRupiah(Number(p.jumlah))}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between px-3 py-2 text-sm font-bold" style={{ background: '#eff6ff', borderTop: '1px solid #bfdbfe' }}>
                      <span style={{ color: '#1d4ed8' }}>Sisa Belum Dibayar</span>
                      <span style={{ color: '#1d4ed8' }}>{formatRupiah(Math.max(0, sisaTagihan))}</span>
                    </div>
                  </>
                )}
              </div>

              <ModalInput label="Tanggal" type="date" value={proformaTanggal} onChange={(e: any) => setProformaTanggal(e.target.value)} />

              {/* Cicilan Pembayaran */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold" style={{ color: '#475569' }}>Cicilan Pembayaran <span className="font-normal text-slate-400">(opsional)</span></label>
                  <button type="button" onClick={() => setProformaTerms(prev => [...prev, { tipe: nextTipe, jumlah: '', persen: '' }])}
                    className="text-xs px-2.5 py-1 rounded-lg font-semibold transition-colors"
                    style={{ background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' }}>
                    + Tambah
                  </button>
                </div>

                {proformaTerms.length > 0 && (
                  <div className="space-y-2">
                    {proformaTerms.map((term, idx) => {
                      const persNum = parseFloat(term.persen) || 0;
                      const itemsWithAmount: { nama: string; qty: number; amount: number }[] = persNum > 0
                        ? (data.items || []).map((item: any) => ({
                            nama: item.nama_barang || '-',
                            qty: item.qty,
                            amount: Math.round(parseFloat(item.subtotal) * persNum / 100),
                          }))
                        : [];
                      itemsWithAmount.push(...[{ nama: 'Biaya assembly', qty: 1, amount: Math.round(biayaAssembly * persNum / 100) }, { nama: 'Biaya kirim', qty: 1, amount: Math.round(biayaKirim * persNum / 100) }].filter(cost => cost.amount > 0));
                      return (
                      <div key={idx} className="rounded-lg p-2.5"
                        style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                        <div className="flex gap-2 items-center">
                          <select value={term.tipe}
                            onChange={e => setProformaTerms(prev => prev.map((t, i) => i === idx ? { ...t, tipe: e.target.value } : t))}
                            className="flex-1 px-2 py-1.5 rounded-lg text-xs outline-none font-semibold"
                            style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }}>
                            {TIPE_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                          {/* Persen input */}
                          <div className="relative" style={{ width: 88 }}>
                            <input type="number" min={0} max={100} step={1} value={term.persen}
                              onChange={e => {
                                const persen = e.target.value;
                                const jumlah = persen ? String(Math.round(parseFloat(persen) * grandTotal / 100)) : '';
                                setProformaTerms(prev => prev.map((t, i) => i === idx ? { ...t, persen, jumlah } : t));
                              }}
                              className="w-full pl-2 pr-5 py-1.5 rounded-lg text-xs outline-none font-bold"
                              style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#0369a1' }}
                              placeholder="%" />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: '#94a3b8' }}>%</span>
                          </div>
                          {/* Rp input */}
                          <div className="relative flex-1">
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">Rp</span>
                            <input type="number" min={0} value={term.jumlah}
                              onChange={e => {
                                const jumlah = e.target.value;
                                const persen = grandTotal > 0 && jumlah
                                  ? String(Math.round(parseFloat(jumlah) / grandTotal * 1000) / 10)
                                  : '';
                                setProformaTerms(prev => prev.map((t, i) => i === idx ? { ...t, jumlah, persen } : t));
                              }}
                              className="w-full pl-7 pr-2 py-1.5 rounded-lg text-xs outline-none font-bold"
                              style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }}
                              placeholder="0" />
                          </div>
                          <button type="button" onClick={() => setProformaTerms(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1 rounded text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors">×</button>
                        </div>
                        {/* Per-product breakdown */}
                        {itemsWithAmount.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {itemsWithAmount.map((item, iIdx) => (
                              <div key={iIdx} className="flex justify-between items-center px-2 py-1 rounded-lg text-xs"
                                style={{ background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                                <span style={{ color: '#1e40af' }}>{item.nama} <span style={{ color: '#94a3b8' }}>({item.qty} unit)</span></span>
                                <span className="font-bold" style={{ color: '#1d4ed8' }}>{formatRupiah(item.amount)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      );
                    })}

                    {/* Validasi total cicilan */}
                    {hasZeroTerms ? (
                      <div className="px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2"
                        style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626' }}>
                        ⚠ Jumlah cicilan tidak boleh Rp 0 atau kosong
                      </div>
                    ) : (
                      <div className="px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between"
                        style={{
                          background: termOver ? '#fef2f2' : termUnder ? '#fffbeb' : '#f0fdf4',
                          border: `1px solid ${termOver ? '#fecaca' : termUnder ? '#fde68a' : '#bbf7d0'}`,
                          color: termOver ? '#dc2626' : termUnder ? '#92400e' : '#15803d',
                        }}>
                        <span>Total cicilan: {formatRupiah(termTotal)}</span>
                        {termOver && <span>⚠ Melebihi sisa tagihan sebesar {formatRupiah(termTotal - sisaTagihan)}</span>}
                        {termUnder && <span>Sisa belum dialokasikan: {formatRupiah(selisih)}</span>}
                        {!termOver && !termUnder && termTotal > 0 && <span>✓ Sesuai sisa tagihan</span>}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Catatan (opsional)</label>
                <textarea value={proformaCatatan} onChange={e => setProformaCatatan(e.target.value)} rows={2}
                  className="w-full px-3 py-2.5 rounded-lg text-sm outline-none resize-none"
                  style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
                  onFocus={e => (e.target as HTMLElement).style.border = '1px solid #FA2F2F'}
                  onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
                />
              </div>
            </div>
            <ModalFooter
              onClose={() => { setModal(null); setProformaTerms([]); }}
              onSubmit={createProforma}
              loading={docLoading}
              label="Buat Proforma"
              disabled={termOver || hasZeroTerms}
            />
          </ModalWrapper>
        );
      })()}

      {/* ── Modal Edit Terms Proforma ── */}
      {modal === 'editProforma' && editProforma && (() => {
        const TIPE_OPTS = [
          { value: 'DP', label: 'DP (Uang Muka)' },
          { value: 'TERMIN_1', label: 'Termin 1' },
          { value: 'TERMIN_2', label: 'Termin 2' },
          { value: 'TERMIN_3', label: 'Termin 3' },
          { value: 'PELUNASAN_AKHIR', label: 'Pelunasan Akhir' },
          { value: 'PELUNASAN_PENUH', label: 'Pelunasan Penuh' },
        ];
        return (
          <ModalWrapper show onClose={() => { setModal(null); setEditProforma(null); setEditTerms([]); }}>
            <ModalHeader icon={Pencil} title="Edit Terms Proforma" sub={editProforma.nomor_proforma} />
            <div className="space-y-3">
              <div className="px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between"
                style={{ background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
                ⚠ Hanya terms & persen yang bisa diubah. Jumlah total proforma tidak berubah.
              </div>
              <div className="space-y-2">
                {editTerms.map((term, idx) => {
                  const persNum = parseFloat(term.persen) || 0;
                  const itemsBreakdown: { nama: string; qty: number; amount: number }[] = persNum > 0
                    ? (data.items || []).map((item: any) => ({
                        nama: item.nama_barang || '-',
                        qty: item.qty,
                        amount: Math.round(parseFloat(item.subtotal) * persNum / 100),
                      }))
                    : [];
                  itemsBreakdown.push(...[{ nama: 'Biaya assembly', qty: 1, amount: Math.round(biayaAssembly * persNum / 100) }, { nama: 'Biaya kirim', qty: 1, amount: Math.round(biayaKirim * persNum / 100) }].filter(cost => cost.amount > 0));
                  return (
                    <div key={idx} className="rounded-lg p-2.5" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <div className="flex gap-2 items-center">
                        <select value={term.tipe}
                          onChange={e => setEditTerms(prev => prev.map((t, i) => i === idx ? { ...t, tipe: e.target.value } : t))}
                          className="flex-1 px-2 py-1.5 rounded-lg text-xs outline-none font-semibold"
                          style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }}>
                          {TIPE_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        <div className="relative" style={{ width: 88 }}>
                          <input type="number" min={0} max={100} step={1} value={term.persen}
                            onChange={e => {
                              const persen = e.target.value;
                              const jumlah = persen ? String(Math.round(parseFloat(persen) * grandTotal / 100)) : term.jumlah;
                              setEditTerms(prev => prev.map((t, i) => i === idx ? { ...t, persen, jumlah } : t));
                            }}
                            className="w-full pl-2 pr-5 py-1.5 rounded-lg text-xs outline-none font-bold"
                            style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#0369a1' }}
                            placeholder="%" />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: '#94a3b8' }}>%</span>
                        </div>
                        <div className="relative flex-1">
                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">Rp</span>
                          <input type="number" min={0} value={term.jumlah}
                            onChange={e => {
                              const jumlah = e.target.value;
                              const persen = grandTotal > 0 && jumlah
                                ? String(Math.round(parseFloat(jumlah) / grandTotal * 1000) / 10)
                                : '';
                              setEditTerms(prev => prev.map((t, i) => i === idx ? { ...t, jumlah, persen } : t));
                            }}
                            className="w-full pl-7 pr-2 py-1.5 rounded-lg text-xs outline-none font-bold"
                            style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#1e293b' }}
                            placeholder="0" />
                        </div>
                      </div>
                      {itemsBreakdown.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {itemsBreakdown.map((item, iIdx) => (
                            <div key={iIdx} className="flex justify-between items-center px-2 py-1 rounded-lg text-xs"
                              style={{ background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                              <span style={{ color: '#1e40af' }}>{item.nama} <span style={{ color: '#94a3b8' }}>({item.qty} unit)</span></span>
                              <span className="font-bold" style={{ color: '#1d4ed8' }}>{formatRupiah(item.amount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {editTerms.length === 0 && (
                  <p className="text-xs text-center py-3" style={{ color: '#94a3b8' }}>Tidak ada terms di proforma ini</p>
                )}
              </div>
            </div>
            <ModalFooter
              onClose={() => { setModal(null); setEditProforma(null); setEditTerms([]); }}
              onSubmit={handleEditProforma}
              loading={editLoading}
              label="Simpan"
              disabled={editTerms.length === 0}
            />
          </ModalWrapper>
        );
      })()}

      {/* ── Modal Pembayaran ── */}
      {modal === 'pembayaran' && (() => {
        const closeBayar = () => { setModal(null); setBayarProforma(null); setBayarTipe(''); setBayarJumlah(''); setBayarBukti(null); };
        let terms: { tipe: string; jumlah: number }[] = [];
        try { terms = bayarProforma?.terms ? JSON.parse(bayarProforma.terms) : []; } catch { terms = []; }

        // Hitung berapa term per tipe yang sudah "diklaim" proforma-proforma sebelum ini
        const allProformas: any[] = data.proformas || [];
        const proformaIndex = allProformas.findIndex((p: any) => p.id === bayarProforma?.id);
        const tipeClaimedBefore: Record<string, number> = {};
        allProformas.slice(0, proformaIndex >= 0 ? proformaIndex : 0).forEach((prev: any) => {
          let prevTerms: { tipe: string }[] = [];
          try { prevTerms = prev.terms ? JSON.parse(prev.terms) : []; } catch {}
          prevTerms.forEach((t: any) => {
            const tt = t.tipe || 'DP';
            tipeClaimedBefore[tt] = (tipeClaimedBefore[tt] || 0) + 1;
          });
        });
        // Kelompokkan pembayaran nyata per tipe (urut masuk)
        const paymentsByTipe: Record<string, any[]> = {};
        (data.pembayarans || []).forEach((p: any) => {
          if (!paymentsByTipe[p.tipe]) paymentsByTipe[p.tipe] = [];
          paymentsByTipe[p.tipe].push(p);
        });
        // Untuk tiap term di proforma ini, tentukan apakah sudah dibayar secara sequential
        const tipeUsedCount: Record<string, number> = { ...tipeClaimedBefore };
        const termPaidMap: Map<number, boolean> = new Map();
        terms.forEach((term, idx) => {
          const tipe = term.tipe || 'DP';
          if (!tipeUsedCount[tipe]) tipeUsedCount[tipe] = 0;
          termPaidMap.set(idx, !!((paymentsByTipe[tipe] || [])[tipeUsedCount[tipe]]));
          tipeUsedCount[tipe]++;
        });
        const TIPE_LABEL: Record<string, string> = {
          DP: 'DP', TERMIN_1: 'Termin 1', TERMIN_2: 'Termin 2', TERMIN_3: 'Termin 3', PELUNASAN_AKHIR: 'Pelunasan Akhir', PELUNASAN_PENUH: 'Pelunasan Penuh',
        };
        const hasTerms = terms.length > 0;
        return (
          <ModalWrapper show onClose={closeBayar}>
            <ModalHeader icon={CreditCard} title="Catat Pembayaran" sub={bayarProforma ? `Proforma ${bayarProforma.nomor_proforma}` : 'Catat pembayaran dari customer'} />
            <div className="space-y-4">
              {hasTerms ? (
                <div>
                  <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>Pilih Cicilan yang Dibayar</label>
                  <div className="space-y-2">
                    {terms.map((term, termIdx) => {
                      const alreadyPaid = termPaidMap.get(termIdx) === true;
                      const isSelected = bayarTipe === term.tipe && !alreadyPaid;
                      return (
                        <button key={term.tipe} type="button" disabled={alreadyPaid}
                          onClick={() => { setBayarTipe(term.tipe); setBayarJumlah(String(term.jumlah)); }}
                          className="w-full flex items-center justify-between p-3 rounded-xl text-left transition-all"
                          style={{
                            background: alreadyPaid ? '#f8fafc' : isSelected ? '#eff6ff' : '#f8fafc',
                            border: `1px solid ${alreadyPaid ? '#e2e8f0' : isSelected ? '#2563eb' : '#e2e8f0'}`,
                            opacity: alreadyPaid ? 0.55 : 1,
                            cursor: alreadyPaid ? 'not-allowed' : 'pointer',
                          }}>
                          <div>
                            <div className="text-xs font-semibold" style={{ color: alreadyPaid ? '#94a3b8' : '#1e293b' }}>
                              {TIPE_LABEL[term.tipe] || term.tipe}
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>{formatRupiah(term.jumlah)}</div>
                          </div>
                          {alreadyPaid ? (
                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#dcfce7', color: '#16a34a' }}>✓ Sudah dibayar</span>
                          ) : isSelected ? (
                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' }}>Dipilih</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  {bayarTipe && terms.some((t, i) => t.tipe === bayarTipe && !termPaidMap.get(i)) && (
                    <p className="text-xs mt-2" style={{ color: '#64748b' }}>
                      Jumlah: <strong>{formatRupiah(Number(bayarJumlah))}</strong> (sesuai proforma, tidak bisa diubah)
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Tipe Pembayaran</label>
                  <select value={bayarTipe} onChange={e => setBayarTipe(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg text-sm outline-none"
                    style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}>
                    {PEMBAYARAN_TIPE.map((t: any) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
              )}
              {(!hasTerms) && (
                <ModalInput label="Jumlah (Rp)" type="number" value={bayarJumlah} onChange={(e: any) => setBayarJumlah(e.target.value)} placeholder="0" />
              )}
              <ModalInput label="Tanggal Pembayaran" type="date" value={bayarTanggal} onChange={(e: any) => setBayarTanggal(e.target.value)} />
              <label className="block text-xs font-semibold mb-2">Metode pembayaran
                <select aria-label="Metode pembayaran" value={bayarMetode} onChange={e => setBayarMetode(e.target.value)} className="block w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 mt-1">
                  <option value="LAINNYA">Belum diklasifikasi</option><option value="TRANSFER">Transfer bank</option><option value="TUNAI">Tunai</option><option value="QRIS">QRIS</option><option value="EDC">EDC / Kartu</option><option value="MARKETPLACE">Marketplace</option>
                </select>
              </label>
              {bayarMetode === 'TRANSFER' && <ModalInput label="Nama bank / rekening tujuan" value={bayarRekening} onChange={(e: any) => setBayarRekening(e.target.value)} />}
              <ModalInput label="Catatan (opsional)" value={bayarCatatan} onChange={(e: any) => setBayarCatatan(e.target.value)} />
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Upload Bukti Pembayaran (opsional)</label>
                <label
                  className="flex items-center gap-3 px-3 py-3 rounded-xl cursor-pointer transition-all"
                  style={{ background: '#f8fafc', border: '1px dashed #cbd5e1', color: '#475569' }}
                >
                  <Upload className="h-4 w-4 flex-shrink-0" style={{ color: '#94a3b8' }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate" style={{ color: '#334155' }}>
                      {bayarBukti ? bayarBukti.name : 'Pilih file JPG, PNG, WEBP, atau PDF'}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>Maksimal 10MB</div>
                  </div>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => setBayarBukti(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>
            <ModalFooter onClose={closeBayar} onSubmit={createPembayaran} loading={docLoading} label="Simpan"
              disabled={!bayarTipe || !bayarJumlah} />
          </ModalWrapper>
        );
      })()}

      {/* ── Modal Surat Jalan ── */}
      <ModalWrapper show={modal === 'sj'} onClose={() => setModal(null)}>
        <ModalHeader icon={Truck} title="Buat Surat Jalan" sub="Pengiriman partial — pilih qty per item" />
        <div className="space-y-4">
          <ModalInput label="Tanggal" type="date" value={sjTanggal} onChange={(e: any) => setSjTanggal(e.target.value)} />
          <ModalInput label="Keterangan (opsional)" value={sjCatatan} onChange={(e: any) => setSjCatatan(e.target.value)} placeholder="Contoh: +PO/C001/..." />
          <div>
            <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>Pilih Qty Kirim per Item</label>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {data.items?.filter((i: any) => i.qty - i.sudah_kirim > 0).map((item: any) => {
                const sisa = item.qty - item.sudah_kirim;
                return (
                  <div key={item.id} className="flex items-center gap-3 p-3 rounded-xl" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate" style={{ color: '#1e293b' }}>{item.nama_barang}</div>
                      <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>Sisa: {sisa} unit</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs" style={{ color: '#94a3b8' }}>Kirim:</span>
                      <input type="number" min={0} max={sisa} value={sjItems[item.id] || 0}
                        onChange={e => setSjItems(prev => ({ ...prev, [item.id]: Math.min(sisa, Number(e.target.value)) }))}
                        className="w-16 h-8 text-center rounded-lg text-sm outline-none"
                        style={{ background: '#fff', border: '1px solid #e2e8f0', color: '#1e293b' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <ModalFooter onClose={() => setModal(null)} onSubmit={createSJ} loading={docLoading} label="Buat Surat Jalan" />
      </ModalWrapper>

      {/* ── Modal Invoice Interior ── */}
      <ModalWrapper show={modal === 'invoice-interior'} onClose={() => { setModal(null); setInvIntSjIds([]); }}>
        <ModalHeader icon={Receipt} title="Buat Invoice Interior" sub="Invoice berdasarkan Surat Jalan yang ada" />
        <div className="space-y-4">
          <ModalInput label="Tanggal Invoice" type="date" value={invIntTanggal} onChange={(e: any) => setInvIntTanggal(e.target.value)} />
          <DueDateField {...invoiceDue.fieldProps} />
          <div>
            <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>
              Surat Jalan Referensi <span className="font-normal" style={{ color: '#94a3b8' }}>(pilih satu atau lebih)</span>
            </label>
            {(!data.suratJalans || data.suratJalans.length === 0) ? (
              <p className="text-xs py-2" style={{ color: '#94a3b8' }}>Belum ada Surat Jalan</p>
            ) : (() => {
              // Kumpulkan semua SJ ID yang sudah dipakai di invoice sebelumnya
              const usedSjIds = new Set<number>();
              const sjInvoiceMap: Record<number, string> = {};
              (data.invoices || []).forEach((inv: any) => {
                let ids: number[] = [];
                if (inv.surat_jalan_ids) {
                  try { ids = JSON.parse(inv.surat_jalan_ids).map(Number); } catch { /* skip */ }
                } else if (inv.surat_jalan_interior_id) {
                  ids = [Number(inv.surat_jalan_interior_id)];
                }
                ids.forEach(sid => { usedSjIds.add(sid); sjInvoiceMap[sid] = inv.nomor_invoice; });
              });
              return (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {data.suratJalans.map((sj: any) => {
                    const checked = invIntSjIds.includes(sj.id);
                    const alreadyUsed = usedSjIds.has(sj.id);
                    const conflictNomor = sjInvoiceMap[sj.id];
                    return (
                      <label key={sj.id}
                        className={`flex items-center gap-3 p-3 rounded-xl transition-all ${alreadyUsed ? 'opacity-60' : 'cursor-pointer'}`}
                        style={{
                          background: alreadyUsed ? '#fafafa' : checked ? '#eff6ff' : '#f8fafc',
                          border: `1px solid ${alreadyUsed ? '#e2e8f0' : checked ? '#bfdbfe' : '#f1f5f9'}`,
                        }}>
                        <input type="checkbox" checked={checked} disabled={alreadyUsed}
                          onChange={e => !alreadyUsed && setInvIntSjIds(prev =>
                            e.target.checked ? [...prev, sj.id] : prev.filter(x => x !== sj.id)
                          )}
                          className="rounded" style={{ accentColor: '#2563eb' }} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-mono font-medium" style={{ color: alreadyUsed ? '#94a3b8' : '#334155' }}>{sj.nomor_surat}</div>
                          <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{formatDate(sj.tanggal)}</div>
                        </div>
                        {alreadyUsed && (
                          <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0"
                            style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                            sudah di {conflictNomor}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              );
            })()}
            {invIntSjIds.length > 0 && (
              <p className="text-xs mt-1.5" style={{ color: '#2563eb' }}>{invIntSjIds.length} surat jalan dipilih</p>
            )}
          </div>
          <ModalInput label="Catatan (opsional)" value={invIntCatatan} onChange={(e: any) => setInvIntCatatan(e.target.value)} />
        </div>
        <ModalFooter onClose={() => { setModal(null); setInvIntSjIds([]); }} onSubmit={createInvoiceInterior} loading={docLoading} disabled={!invoiceDue.isValid} label="Buat Invoice" />
      </ModalWrapper>

      {/* ── Modal Pilih Surat Jalan untuk Sub Invoice ── */}
      <ModalWrapper show={subInvSjModal.open} onClose={() => { setSubInvSjModal({ open: false, proforma: null }); setSubInvSjIds([]); subInvoiceDue.reset(); }}>
        <ModalHeader icon={Receipt} title="Buat Sub Invoice" sub={`Untuk Proforma ${subInvSjModal.proforma?.nomor_proforma || ''}`} />
        <div className="space-y-4">
          <div className="px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2"
            style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8' }}>
            📋 Pilih Surat Jalan yang terkait — opsional, boleh tidak dipilih
          </div>
          <DueDateField {...subInvoiceDue.fieldProps} />
          <div>
            <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>
              Surat Jalan Tersedia <span className="font-normal" style={{ color: '#94a3b8' }}>(opsional)</span>
            </label>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {(data?.suratJalans || []).map((sj: any) => {
                const checked = subInvSjIds.includes(sj.id);
                return (
                  <label key={sj.id}
                    className="flex items-center gap-3 p-3 rounded-xl transition-all cursor-pointer"
                    style={{
                      background: checked ? '#eff6ff' : '#f8fafc',
                      border: `1px solid ${checked ? '#bfdbfe' : '#f1f5f9'}`,
                    }}>
                    <input type="checkbox" checked={checked}
                      onChange={e => setSubInvSjIds(prev =>
                        e.target.checked ? [...prev, sj.id] : prev.filter(x => x !== sj.id)
                      )}
                      className="rounded" style={{ accentColor: '#2563eb' }} />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-mono font-medium" style={{ color: '#334155' }}>{sj.nomor_surat}</div>
                      <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>{formatDate(sj.tanggal)}</div>
                    </div>
                    {checked && (
                      <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0"
                        style={{ background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' }}>
                        Dipilih
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            {subInvSjIds.length > 0 && (
              <p className="text-xs mt-1.5" style={{ color: '#2563eb' }}>{subInvSjIds.length} surat jalan dipilih</p>
            )}
          </div>
        </div>
        <ModalFooter
          onClose={() => { setSubInvSjModal({ open: false, proforma: null }); setSubInvSjIds([]); subInvoiceDue.reset(); }}
          onSubmit={async () => {
            const proformaRef = subInvSjModal.proforma;
            if (!subInvoiceDue.isValid) return toast.error('Periksa tanggal jatuh tempo');
            setDocLoading(true);
            try {
              // Simpan SJ IDs dan jatuh tempo ke proforma (SJ boleh kosong)
              await api.put(`/dokumen/proforma/${proformaRef.id}/sub-invoice/surat-jalan`, {
                surat_jalan_ids: subInvSjIds,
                jatuh_tempo: subInvoiceDue.date,
              });
              setSubInvSjModal({ open: false, proforma: null });
              setSubInvSjIds([]);
              subInvoiceDue.reset();
              const jatuhTempoLabel = `, jatuh tempo ${formatDate(subInvoiceDue.date)}`;
              const sjLabel = subInvSjIds.length > 0 ? `${subInvSjIds.length} Surat Jalan terpilih` : 'tanpa Surat Jalan';
              setConfirmModal({
                title: 'Generate Sub Invoice',
                message: `Sub Invoice untuk ${proformaRef.nomor_proforma} akan digenerate (${sjLabel}${jatuhTempoLabel}). Nomor baru akan dibuat secara permanen. Lanjutkan?`,
                onConfirm: async () => {
                  try {
                    const res = await api.post('/auth/print-token');
                    const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
                    window.open(`${baseUrl}/dokumen/proforma/${proformaRef.id}/sub-invoice/print?token=${res.data.token}`, '_blank');
                    fetchData();
                  } catch { toast.error('Gagal membuka dokumen'); }
                },
              });
            } catch {
              toast.error('Gagal menyimpan Surat Jalan');
            } finally {
              setDocLoading(false);
            }
          }}
          loading={docLoading}
          disabled={!subInvoiceDue.isValid}
          label="Lanjutkan"
        />
      </ModalWrapper>

      {/* ── Modal Retur ── */}
      <ModalWrapper show={returModal.open} onClose={() => setReturModal({ open: false, sj: null })}>
        <ModalHeader icon={RotateCcw} title={`Catat Retur – ${returModal.sj?.nomor_surat}`} sub="Catat barang yang dikembalikan dari customer" />
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>Item Retur</label>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {returForm.items.map((item, idx) => (
                <div key={item.penjualan_interior_item_id} className="flex items-center gap-3 p-3 rounded-xl" style={{ background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                  <div className="flex-1 min-w-0">
                    {item.kode_barang && (
                      <div className="text-xs font-mono mb-0.5" style={{ color: '#94a3b8' }}>{item.kode_barang}</div>
                    )}
                    <div className="text-xs font-semibold truncate" style={{ color: '#1e293b' }}>{item.nama_barang}</div>
                    <div className="text-xs mt-0.5" style={{ color: '#94a3b8' }}>Qty kirim: {item.qty_kirim}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs" style={{ color: '#94a3b8' }}>Retur:</span>
                    <input
                      type="number" min={0} max={item.qty_kirim}
                      value={item.qty_retur}
                      onChange={e => {
                        const val = e.target.value === '' ? '' : Math.min(item.qty_kirim, Math.max(0, Number(e.target.value)));
                        setReturForm(prev => ({
                          ...prev,
                          items: prev.items.map((it, i) => i === idx ? { ...it, qty_retur: val } : it),
                        }));
                      }}
                      className="w-16 h-8 text-center rounded-lg text-sm outline-none"
                      style={{ background: '#fff', border: '1px solid #e2e8f0', color: '#1e293b' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <ModalInput label="Tanggal Retur" type="date" value={returForm.tanggal} onChange={(e: any) => setReturForm(prev => ({ ...prev, tanggal: e.target.value }))} />
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Catatan (opsional)</label>
            <textarea
              value={returForm.catatan}
              onChange={e => setReturForm(prev => ({ ...prev, catatan: e.target.value }))}
              rows={2}
              placeholder="Alasan retur..."
              className="w-full px-3 py-2.5 rounded-lg text-sm outline-none resize-none"
              style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
              onFocus={e => (e.target as HTMLElement).style.border = '1px solid #FA2F2F'}
              onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
            />
          </div>
        </div>
        <ModalFooter onClose={() => setReturModal({ open: false, sj: null })} onSubmit={handleSubmitRetur} loading={returLoading} label="Simpan Retur" />
      </ModalWrapper>

      {/* ── Modal SP dari Retur ── */}
      <ModalWrapper show={spReturModal.open} onClose={() => setSpReturModal({ open: false, sjId: null, sj: null })}>
        <ModalHeader icon={FilePlus} title="Buat Surat Pengantar Retur" sub="Pengiriman kembali barang retur ke customer" />
        <div className="space-y-4">
          {/* Daftar barang wajib diantar kembali */}
          {spReturModal.sj && (() => {
            const returByItemId: Record<number, number> = {};
            for (const r of (spReturModal.sj.returs || [])) {
              returByItemId[r.penjualan_interior_item_id] = (returByItemId[r.penjualan_interior_item_id] || 0) + r.qty_retur;
            }
            const returItems = Object.entries(returByItemId)
              .map(([itemId, qty]) => {
                const sjItem = spReturModal.sj!.items.find(i => i.penjualan_interior_item_id === Number(itemId));
                return { nama: sjItem?.item?.nama_barang || `Item #${itemId}`, qty };
              })
              .filter(i => i.qty > 0);
            if (!returItems.length) return null;
            return (
              <div>
                <label className="block text-xs font-semibold mb-2" style={{ color: '#475569' }}>
                  Barang Wajib Diantar Kembali
                </label>
                <div className="space-y-1.5 p-3 rounded-xl" style={{ background: '#f0f9ff', border: '1px solid #bae6fd' }}>
                  {returItems.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs">
                      <span className="font-medium" style={{ color: '#0c4a6e' }}>{item.nama}</span>
                      <span className="font-bold px-2 py-0.5 rounded-full" style={{ background: '#e0f2fe', color: '#0369a1' }}>
                        {item.qty} unit
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
          <ModalInput
            label="Tanggal Pengiriman *"
            type="date"
            value={spReturForm.tanggal}
            onChange={(e: any) => setSpReturForm(prev => ({ ...prev, tanggal: e.target.value }))}
          />
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Keterangan (opsional)</label>
            <textarea
              value={spReturForm.keterangan}
              onChange={e => setSpReturForm(prev => ({ ...prev, keterangan: e.target.value }))}
              rows={2}
              placeholder="Keterangan pengiriman kembali..."
              className="w-full px-3 py-2.5 rounded-lg text-sm outline-none resize-none"
              style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
              onFocus={e => (e.target as HTMLElement).style.border = '1px solid #0369a1'}
              onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
            />
          </div>
        </div>
        <ModalFooter onClose={() => setSpReturModal({ open: false, sjId: null, sj: null })} onSubmit={handleSubmitSpFromRetur} loading={spReturLoading} label="Buat Surat Pengantar" />
      </ModalWrapper>

      {/* Warning Modal Identitas */}
      {identitasWarn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6 animate-fade-in" style={{ background: '#fff', boxShadow: '0 20px 60px rgba(15,23,42,0.2)' }}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#fff7ed' }}>
                <AlertTriangle className="h-5 w-5" style={{ color: '#f97316' }} />
              </div>
              <div>
                <h3 className="font-bold text-sm" style={{ color: '#0f172a' }}>Perhatian!</h3>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: '#64748b' }}>
                  Mengubah identitas customer akan <strong style={{ color: '#dc2626' }}>mempengaruhi semua dokumen</strong> yang sudah pernah dibuat (Proforma, Surat Jalan, Invoice, dll), karena dokumen mengacu langsung ke data ini saat dicetak.
                </p>
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setIdentitasWarn(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold" style={{ background: '#f1f5f9', color: '#475569' }}>
                Batal
              </button>
              <button onClick={() => { setIdentitasWarn(false); setIdentitasModal(true); }} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white" style={{ background: 'linear-gradient(135deg, #f97316, #ea580c)' }}>
                Lanjutkan Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Identitas Modal */}
      {identitasModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-lg rounded-2xl p-6 animate-fade-in flex flex-col" style={{ background: '#fff', boxShadow: '0 20px 60px rgba(15,23,42,0.2)', maxHeight: '90vh' }}>
            <div className="flex items-center gap-3 mb-5 flex-shrink-0">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#fff1f1' }}>
                <Pencil className="h-5 w-5" style={{ color: '#FA2F2F' }} />
              </div>
              <div>
                <h3 className="font-bold" style={{ color: '#0f172a' }}>Edit Identitas Customer</h3>
                <p className="text-xs" style={{ color: '#94a3b8' }}>Perubahan berlaku di semua dokumen terkait</p>
              </div>
            </div>
            <div className="space-y-3 overflow-y-auto flex-1 pr-1">
              {[
                { label: 'Nama Customer', key: 'nama_customer', required: true },
                { label: 'PT / NPWP', key: 'nama_pt_npwp' },
                { label: 'No. HP', key: 'no_hp' },
                { label: 'No. PO', key: 'no_po' },
                { label: 'No. NPWP', key: 'no_npwp' },
              ].map(({ label, key, required }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>
                    {label} {required && <span style={{ color: '#ef4444' }}>*</span>}
                  </label>
                  <input
                    type="text"
                    value={(identitasForm as any)[key]}
                    onChange={e => setIdentitasForm(prev => ({ ...prev, [key]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                    style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
                    onFocus={e => (e.target as HTMLElement).style.border = '1px solid #FA2F2F'}
                    onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
                  />
                </div>
              ))}

              {/* Alamat Section */}
              <div className="pt-2">
                <div className="flex items-center gap-2 mb-3">
                  <div className="h-px flex-1" style={{ background: '#e2e8f0' }} />
                  <span className="text-xs font-semibold px-2" style={{ color: '#94a3b8' }}>Alamat Pengiriman</span>
                  <div className="h-px flex-1" style={{ background: '#e2e8f0' }} />
                </div>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Provinsi</label>
                    <Select
                      options={provinsiList}
                      value={provinsiList.find(p => p.value === alamatForm.provinsi_id) || null}
                      onChange={(opt: any) => updateAlamat('provinsi_id', opt?.value || null)}
                      placeholder="Pilih provinsi..."
                      isClearable
                      className="text-sm"
                      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
                      menuPosition="fixed"
                      styles={{
                        menuPortal: base => ({ ...base, zIndex: 9999 }),
                        control: base => ({ ...base, background: '#f8fafc', borderColor: '#e2e8f0', fontSize: '13px', minHeight: '36px' }),
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Kabupaten/Kota</label>
                    <Select
                      options={kabupatenList}
                      value={kabupatenList.find(k => k.value === alamatForm.kabupaten_id) || null}
                      onChange={(opt: any) => updateAlamat('kabupaten_id', opt?.value || null)}
                      placeholder="Pilih kabupaten..."
                      isClearable
                      isDisabled={!alamatForm.provinsi_id}
                      className="text-sm"
                      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
                      menuPosition="fixed"
                      styles={{
                        menuPortal: base => ({ ...base, zIndex: 9999 }),
                        control: base => ({ ...base, background: '#f8fafc', borderColor: '#e2e8f0', fontSize: '13px', minHeight: '36px' }),
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Kecamatan</label>
                    <Select
                      options={kecamatanList}
                      value={kecamatanList.find(k => k.value === alamatForm.kecamatan_id) || null}
                      onChange={(opt: any) => updateAlamat('kecamatan_id', opt?.value || null)}
                      placeholder="Pilih kecamatan..."
                      isClearable
                      isDisabled={!alamatForm.kabupaten_id}
                      className="text-sm"
                      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
                      menuPosition="fixed"
                      styles={{
                        menuPortal: base => ({ ...base, zIndex: 9999 }),
                        control: base => ({ ...base, background: '#f8fafc', borderColor: '#e2e8f0', fontSize: '13px', minHeight: '36px' }),
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Kelurahan</label>
                    <Select
                      options={kelurahanList}
                      value={kelurahanList.find(k => k.value === alamatForm.kelurahan_id) || null}
                      onChange={handleKelurahanChange}
                      placeholder="Pilih kelurahan..."
                      isClearable
                      isDisabled={!alamatForm.kecamatan_id}
                      className="text-sm"
                      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
                      menuPosition="fixed"
                      styles={{
                        menuPortal: base => ({ ...base, zIndex: 9999 }),
                        control: base => ({ ...base, background: '#f8fafc', borderColor: '#e2e8f0', fontSize: '13px', minHeight: '36px' }),
                      }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Detail Alamat</label>
                    <textarea
                      value={alamatForm.detail}
                      onChange={e => setAlamatForm(prev => ({ ...prev, detail: e.target.value }))}
                      placeholder="Nama jalan, nomor, RT/RW, dll"
                      rows={2}
                      className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none"
                      style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
                      onFocus={e => (e.target as HTMLElement).style.border = '1px solid #FA2F2F'}
                      onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: '#475569' }}>Kode Pos</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      value={alamatForm.kode_pos}
                      onChange={e => setAlamatForm(prev => ({ ...prev, kode_pos: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                      placeholder="12345"
                      className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                      style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#1e293b' }}
                      onFocus={e => (e.target as HTMLElement).style.border = '1px solid #FA2F2F'}
                      onBlur={e => (e.target as HTMLElement).style.border = '1px solid #e2e8f0'}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-5 flex-shrink-0">
              <button onClick={() => setIdentitasModal(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold" style={{ background: '#f1f5f9', color: '#475569' }}>
                Batal
              </button>
              <button onClick={saveIdentitas} disabled={identitasLoading || !identitasForm.nama_customer} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'linear-gradient(135deg, #FA2F2F, #d41a1a)' }}>
                {identitasLoading ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Modal */}
      {emailModal && (
        <EmailDokumenModal
          open={!!emailModal}
          onClose={() => setEmailModal(null)}
          tipe={emailModal.tipe}
          docId={emailModal.docId}
          nomor={emailModal.nomor}
          defaultEmail={data?.email_customer || ''}
        />
      )}

      {confirmModal && (
        <ModalWrapper show onClose={() => { if (!confirmLoading) setConfirmModal(null); }}>
          <ModalHeader icon={AlertTriangle} title={confirmModal.title} sub="Pastikan tindakan ini sudah benar" />
          <p className="text-sm mb-1" style={{ color: '#475569', lineHeight: 1.7 }}>{confirmModal.message}</p>
          <ModalFooter
            onClose={() => setConfirmModal(null)}
            onSubmit={confirmModal.onConfirm}
            loading={confirmLoading}
            label="Ya, Lanjutkan"
          />
        </ModalWrapper>
      )}
    </div>
  );
}
