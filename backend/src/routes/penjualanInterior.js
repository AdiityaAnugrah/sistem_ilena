const { validateInteriorTerms } = require('../utils/interiorTerm');
const { paymentKey, replayPayment } = require('../utils/paymentRequest');
const { lockedSale, shipmentIds, validateShipments, validateShipmentQuantities, fail } = require('../utils/documentGuards');
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { Op, Transaction } = require('sequelize');
const {
  sequelize,
  PenjualanInterior, PenjualanInteriorItem, ProformaInvoice, PembayaranInterior,
  SuratJalanInterior, SuratJalanInteriorItem, InvoiceInterior,
  ReturSJInterior, LogActivity,
  SuratPengantarInterior, SuratPengantarInteriorItem,
  Provinsi, Kabupaten, Kecamatan, Kelurahan,
} = require('../models');
const { authenticate, requireAdminOrAbove } = require('../middleware/auth');
const { logAction } = require('../middleware/logger');
const { generateNomorProforma, generateNomorSJ, generateNomorInvoice, generateNomorSPInt } = require('../utils/generateNomor');
const { emitDataUpdated } = require('../socket');

const { resolveInvoiceDates } = require('../utils/invoiceDueDate');
const { optionalCost, interiorTotal } = require('../utils/interiorCosts');
const { returnedQuantities } = require('../utils/interiorLogistics');
const { createInvoiceBasis } = require('../utils/invoiceBasis');
const { financeDateRangeError } = require('../utils/financeDateRange');
const { interiorInvoicePeriod } = require('../utils/interiorInvoicePeriod');
const invoiceBasis = createInvoiceBasis(require('../models'));

const router = express.Router();

const money = (value) => Math.round(Number(value || 0));
function ringkasanPembayaran(sale) {
  const totalPesanan = interiorTotal(sale).total;
  const totalTerbayar = money((sale.pembayarans || []).reduce((sum, payment) => sum + Number(payment.jumlah || 0), 0));
  const sisaTagihan = Math.max(0, totalPesanan - totalTerbayar);
  return { totalPesanan, totalTerbayar, sisaTagihan, perluRekonsiliasi: sale.status === 'COMPLETED' && sisaTagihan > 0 };
}
const optionalText = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
};

const BUKTI_DIR = path.join(__dirname, '../../uploads/bukti-pembayaran');
if (!fs.existsSync(BUKTI_DIR)) fs.mkdirSync(BUKTI_DIR, { recursive: true });

const buktiStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, BUKTI_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext) ? ext : '.jpg';
    cb(null, `bukti_${Date.now()}_${Math.round(Math.random() * 1e9)}${safeExt}`);
  },
});

const uploadBukti = multer({
  storage: buktiStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) return cb(new Error('Format bukti harus JPG, PNG, WEBP, atau PDF'));
    cb(null, true);
  },
});

function cleanupUploadedBukti(req) {
  if (!req.file?.path) return;
  try { fs.unlinkSync(req.file.path); } catch { /* ignore cleanup failure */ }
}

// ── Auto-recalculate status interior ──────────────────────────────────────────
async function recalculateStatusInterior(penjualanId) {
  const [penjualan, items, pembayarans, proformaCount, sjCount, invoiceCount] = await Promise.all([
    PenjualanInterior.findByPk(penjualanId, { attributes: ['id', 'status', 'pakai_ppn', 'ppn_persen', 'biaya_assembly', 'biaya_kirim'] }),
    PenjualanInteriorItem.findAll({ where: { penjualan_interior_id: penjualanId }, attributes: ['qty', 'harga_satuan', 'subtotal', 'sudah_kirim'] }),
    PembayaranInterior.findAll({ where: { penjualan_interior_id: penjualanId }, attributes: ['jumlah'] }),
    ProformaInvoice.count({ where: { penjualan_interior_id: penjualanId } }),
    SuratJalanInterior.count({ where: { penjualan_interior_id: penjualanId } }),
    InvoiceInterior.count({ where: { penjualan_interior_id: penjualanId } }),
  ]);
  if (!penjualan) return;
  if (penjualan.status === 'DIBATALKAN') return;

  const hasActivity = proformaCount > 0 || sjCount > 0 || invoiceCount > 0 || pembayarans.length > 0;
  if (!hasActivity) {
    if (penjualan.status !== 'DRAFT') await penjualan.update({ status: 'DRAFT' });
    return;
  }

  const allDelivered = items.length > 0 && items.every(i => (i.sudah_kirim || 0) >= i.qty);
  const subtotal = items.reduce((s, i) => s + parseFloat(i.subtotal || 0), 0);

  const grandTotal = interiorTotal(penjualan, subtotal, items).total;
  const totalBayar = money(pembayarans.reduce((s, p) => s + parseFloat(p.jumlah || 0), 0));
  const fullyPaid = grandTotal > 0 && totalBayar >= grandTotal;

  const newStatus = (allDelivered && fullyPaid) ? 'COMPLETED' : 'ACTIVE';
  if (penjualan.status !== newStatus) {
    await penjualan.update({ status: newStatus });
    emitDataUpdated('penjualan-interior-list', {});
  }
}

const fullInclude = [
  { model: PenjualanInteriorItem, as: 'items' },
  { model: Provinsi, as: 'alamatProvinsi' },
  { model: Kabupaten, as: 'alamatKabupaten' },
  { model: Kecamatan, as: 'alamatKecamatan' },
  { model: Kelurahan, as: 'alamatKelurahan' },
  { model: ProformaInvoice, as: 'proformas' },
  { model: PembayaranInterior, as: 'pembayarans' },
  {
    model: SuratJalanInterior, as: 'suratJalans',
    include: [
      { model: SuratJalanInteriorItem, as: 'items', include: [{ model: PenjualanInteriorItem, as: 'item' }] },
      { model: ReturSJInterior, as: 'returs' },
    ],
  },
  { model: InvoiceInterior, as: 'invoices' },
  { model: SuratPengantarInterior, as: 'suratPengantars', include: [{ model: SuratPengantarInteriorItem, as: 'items' }] },
];

async function ensureNotCancelled(req, res, next) {
  try {
    const sale = await PenjualanInterior.findByPk(req.params.id, { attributes: ['id', 'status'] });
    if (!sale) return res.status(404).json({ message: 'Data penjualan tidak ditemukan' });
    if (sale.status === 'DIBATALKAN') return res.status(409).json({ message: 'Penjualan sudah dibatalkan; dokumen dan nomor tetap tersimpan sebagai riwayat.' });
    next();
  } catch (error) { next(error); }
}

// POST /api/penjualan-interior
router.post('/', authenticate, async (req, res) => {
  try {
    const {
      faktur, no_po, nama_customer, nama_pt_npwp, no_hp, no_npwp,
      pakai_ppn, ppn_persen, tanggal, items,
      alamat_provinsi_id, alamat_kabupaten_id, alamat_kecamatan_id, alamat_kelurahan_id,
      alamat_detail, alamat_kode_pos,
    } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ message: 'Minimal 1 item wajib diisi' });
    }

    const biaya_assembly = optionalCost(req.body.biaya_assembly, 'Biaya assembly');
    const biaya_kirim = optionalCost(req.body.biaya_kirim, 'Biaya kirim');
    const penjualan = await PenjualanInterior.create({
      biaya_assembly,
      biaya_kirim,
      faktur,
      no_po,
      nama_customer,
      nama_pt_npwp: optionalText(nama_pt_npwp),
      no_hp: optionalText(no_hp),
      no_npwp: optionalText(no_npwp),
      pakai_ppn: pakai_ppn ? 1 : 0,
      ppn_persen: pakai_ppn ? ppn_persen : null,
      tanggal: tanggal || new Date().toISOString().split('T')[0],
      alamat_provinsi_id: alamat_provinsi_id || null,
      alamat_kabupaten_id: alamat_kabupaten_id || null,
      alamat_kecamatan_id: alamat_kecamatan_id || null,
      alamat_kelurahan_id: alamat_kelurahan_id || null,
      alamat_detail: alamat_detail || null,
      alamat_kode_pos: alamat_kode_pos || null,
      status: 'ACTIVE',
      is_test: req.user.role === 'TEST' ? 1 : 0,
      created_by: req.user.id,
    });

    const itemsData = items.map(item => ({
      penjualan_interior_id: penjualan.id,
      kode_barang: item.kode_barang,
      nama_barang: item.nama_barang,
      qty: item.qty,
      harga_satuan: item.harga_satuan,
      subtotal: item.qty * item.harga_satuan,
      sudah_kirim: 0,
    }));
    await PenjualanInteriorItem.bulkCreate(itemsData);

    await logAction(req.user.id, 'BUAT_PENJUALAN_INTERIOR', `ID: ${penjualan.id}, PO: ${no_po}`, req.ip);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    return res.status(201).json({ id: penjualan.id, message: 'Penjualan interior berhasil dibuat' });
  } catch (err) {
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', error: err.message });
  }
});

// GET /api/penjualan-interior
router.get('/', authenticate, async (req, res) => {
  try {
    const { faktur, status, search, tanggal_dari, tanggal_sampai, page = 1, limit = 20, invoice_page = 1, semua_periode = '0' } = req.query;
    if (!['0', '1'].includes(semua_periode)) return res.status(400).json({ message: 'Pilihan periode tidak valid' });
    const allPeriods = semua_periode === '1';
    if (allPeriods && (tanggal_dari || tanggal_sampai)) return res.status(400).json({ message: 'Kosongkan tanggal untuk memilih semua periode' });
    if (!/^\d+$/.test(String(invoice_page)) || !Number.isSafeInteger(Number(invoice_page)) || Number(invoice_page) < 1) {
      return res.status(400).json({ message: 'Halaman rincian invoice tidak valid' });
    }
    const dateError = financeDateRangeError({ from: tanggal_dari, to: tanggal_sampai });
    if (dateError) return res.status(400).json({ message: dateError });
    const period = allPeriods ? { from: '', to: '', error: '' } : interiorInvoicePeriod({ from: tanggal_dari, to: tanggal_sampai });
    if (period.error) return res.status(400).json({ message: period.error });
    const where = { is_test: req.user.role === 'TEST' ? 1 : 0 };
    if (faktur) where.faktur = faktur;
    if (status) where.status = status;
    if (tanggal_dari || tanggal_sampai) {
      where.tanggal = {};
      if (tanggal_dari) where.tanggal[Op.gte] = tanggal_dari;
      if (tanggal_sampai) where.tanggal[Op.lte] = tanggal_sampai;
    }
    if (search) {
      where[Op.or] = [
        { nama_customer: { [Op.like]: `%${search}%` } },
        { no_po: { [Op.like]: `%${search}%` } },
        { nama_pt_npwp: { [Op.like]: `%${search}%` } },
      ];
    }

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const summaryWhere = { ...where };
    delete summaryWhere.tanggal;
    const summaryRows = await PenjualanInterior.findAll({
      where: summaryWhere,
      attributes: ['id'],
    });
    const saleIds = summaryRows.map(row => Number(row.id));
    let totalNilai = 0;
    let totalPpn = 0;
    let totalTagihan = 0;
    let penjualanPpn = 0;
    let penjualanNonPpn = 0;
    let periodDocuments = [];
    if (saleIds.length) {
      const billed = await invoiceBasis.load({
        source: 'INTERIOR', isTest: where.is_test, to: period.to,
        scope: { saleIds }, withPayments: false,
      });
      periodDocuments = billed.documents.filter(document => (!period.from || document.tanggal >= period.from) && (!period.to || document.tanggal <= period.to));
      totalNilai = periodDocuments.reduce((sum, document) => sum + document.net, 0);
      totalPpn = periodDocuments.reduce((sum, document) => sum + document.tax, 0);
      totalTagihan = periodDocuments.reduce((sum, document) => sum + document.gross, 0);
      for (const document of periodDocuments) {
        if (Number(document.sale?.pakai_ppn) === 1 && Number(document.sale?.ppn_persen) > 0) penjualanPpn += document.net;
        else penjualanNonPpn += document.net;
      }
    }
    const { count, rows } = await PenjualanInterior.findAndCountAll({
      where,
      include: [
        { model: PenjualanInteriorItem, as: 'items' },
        { model: PembayaranInterior, as: 'pembayarans', attributes: ['jumlah'], separate: true },
      ],
      limit: parseInt(limit),
      offset,
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      distinct: true,
    });

    const invoicePages = Math.max(1, Math.ceil(periodDocuments.length / 20));
    const invoicePage = Math.min(Number(invoice_page), invoicePages);
    periodDocuments.sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id.localeCompare(b.id));
    return res.json({
      data: rows.map(row => {
        const sale = typeof row.toJSON === 'function' ? row.toJSON() : row;
        const data = { ...sale };
        delete data.pembayarans;
        return { ...data, ringkasanPembayaran: ringkasanPembayaran(sale) };
      }),
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / parseInt(limit)),
      summary: {
        totalNilai: money(totalNilai),
        totalPpn: money(totalPpn),
        totalTagihan: money(totalTagihan),
        penjualanPpn: money(penjualanPpn),
        penjualanNonPpn: money(penjualanNonPpn),
        periodeDari: period.from,
        periodeSampai: period.to,
        periodeSemua: allPeriods,
        jumlahDokumen: periodDocuments.length,
        jumlahProyekInvoice: new Set(periodDocuments.map(document => document.saleId)).size,
        halamanInvoice: invoicePage,
        totalHalamanInvoice: invoicePages,
        rincianInvoice: periodDocuments.slice((invoicePage - 1) * 20, invoicePage * 20).map(document => ({
          id: document.id,
          penjualanId: document.saleId,
          noPo: document.no_po,
          customer: document.customer,
          tanggal: document.tanggal,
          nomor: document.referensi,
          jenis: document.raw?.documentType === 'SUB_INVOICE' ? 'Sub-Invoice' : 'Invoice',
          dpp: money(document.net),
          ppn: money(document.tax),
          total: money(document.gross),
        })),
      },
    });
  } catch (err) {
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

router.patch('/:id/status', authenticate, async (req, res) => {
  try {
    if (!['DEV', 'SUPER_ADMIN', 'ADMIN', 'TEST'].includes(req.user.role)) return res.status(403).json({ message: 'Akses ditolak.' });
    const alasan = String(req.body.alasan_batal || '').trim();
    if (alasan.length < 5) return res.status(400).json({ message: 'Alasan pembatalan minimal 5 karakter.' });
    await lockedSale(sequelize, PenjualanInterior, req.params.id, async (sale, transaction) => {
      if (sale.status === 'DIBATALKAN') throw fail('Status Dibatalkan bersifat permanen.', 409);
      await sale.update({ status: 'DIBATALKAN', alasan_batal: alasan, dibatalkan_pada: new Date(), dibatalkan_oleh: req.user.id }, { transaction });
    });
    await logAction(req.user.id, 'BATALKAN_PENJUALAN', `Penjualan INTERIOR #${req.params.id}; alasan: ${alasan}`, req.ip);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.json({ message: 'Penjualan dibatalkan; nomor dan dokumen tetap tersimpan, nilai dikeluarkan dari laporan keuangan.', status: 'DIBATALKAN' });
  } catch (error) { return res.status(error.status || 500).json({ message: error.message || 'Gagal membatalkan penjualan' }); }
});

router.get('/:id/rincian-invoice', authenticate, async (req, res) => {
  try {
    const { semua_periode = '0', tanggal_dari, tanggal_sampai, page = '1' } = req.query;
    const id = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID penjualan tidak valid' });
    if (!/^\d+$/.test(String(page)) || !Number.isSafeInteger(Number(page)) || Number(page) < 1) return res.status(400).json({ message: 'Halaman rincian invoice tidak valid' });
    if (!['0', '1'].includes(semua_periode)) return res.status(400).json({ message: 'Pilihan periode tidak valid' });
    const allPeriods = semua_periode === '1';
    if (allPeriods && (tanggal_dari || tanggal_sampai)) return res.status(400).json({ message: 'Kosongkan tanggal untuk memilih semua periode' });
    const period = allPeriods ? { from: '', to: '', error: '' } : interiorInvoicePeriod({ from: tanggal_dari, to: tanggal_sampai });
    if (period.error) return res.status(400).json({ message: period.error });
    const isTest = req.user.role === 'TEST' ? 1 : 0;
    const sale = await PenjualanInterior.findOne({ where: { id, is_test: isTest }, attributes: ['id'] });
    if (!sale) return res.status(404).json({ message: 'Penjualan tidak ditemukan' });
    const billed = await invoiceBasis.load({ source: 'INTERIOR', isTest, scope: { saleIds: [id] }, withPayments: false, includeInteriorHistory: true });
    const documents = billed.documents.filter(document => document.saleId === id && (!period.from || document.tanggal >= period.from) && (!period.to || document.tanggal <= period.to));
    const history = billed.interiorHistory.filter(document => document.saleId === id);
    history.sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id.localeCompare(b.id));
    const recognized = new Map(documents.map(document => [document.id, document]));
    const pages = Math.max(1, Math.ceil(history.length / 20));
    const currentPage = Math.min(Number(page), pages);
    return res.json({
      penjualanId: id, periodeDari: period.from, periodeSampai: period.to, periodeSemua: allPeriods,
      jumlahDokumen: history.length, jumlahDokumenDalamPeriode: history.filter(document => (!period.from || document.tanggal >= period.from) && (!period.to || document.tanggal <= period.to)).length,
      jumlahDokumenDiakui: documents.length, riwayatSemua: true, halaman: currentPage, totalHalaman: pages,
      totalDpp: money(documents.reduce((sum, document) => sum + document.net, 0)),
      totalPpn: money(documents.reduce((sum, document) => sum + document.tax, 0)),
      totalTagihan: money(documents.reduce((sum, document) => sum + document.gross, 0)),
      data: history.slice((currentPage - 1) * 20, currentPage * 20).map(document => {
        const value = recognized.get(document.id);
        const inPeriod = (!period.from || document.tanggal >= period.from) && (!period.to || document.tanggal <= period.to);
        return {
        id: document.id, penjualanId: document.saleId, tanggal: document.tanggal,
        nomor: document.referensi, jenis: document.raw?.documentType === 'SUB_INVOICE' ? 'Sub-Invoice' : 'Invoice',
        dpp: document.nominalValid ? money(document.net) : null, ppn: document.nominalValid ? money(document.tax) : null, total: document.nominalValid ? money(document.gross) : null,
        dppDiakui: money(value?.net), ppnDiakui: money(value?.tax), totalDiakui: money(value?.gross),
        statusPerhitungan: !document.nominalValid ? 'PERLU_DIPERIKSA' : !inPeriod ? 'DILUAR_PERIODE' : value ? 'DIHITUNG' : 'SUDAH_TERWAKILI',
      }; }),
    });
  } catch (err) {
    return res.status(500).json({ message: 'Gagal memuat rincian invoice', error: err.message });
  }
});

// GET /api/penjualan-interior/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id, { include: fullInclude });
    if (!penjualan) return res.status(404).json({ message: 'Data tidak ditemukan' });
    const data = { ...(typeof penjualan.toJSON === 'function' ? penjualan.toJSON() : penjualan) };
    data.ringkasanPembayaran = ringkasanPembayaran(data);
    if (Array.isArray(data.proformas)) {
      const total = interiorTotal(data).total;
      data.proformas = data.proformas.map(proforma => ({ ...proforma, total }));
    }
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/penjualan-interior/:id/proforma
router.post('/:id/proforma', authenticate, ensureNotCancelled, async (req, res) => {
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id, {
      include: [{ model: PenjualanInteriorItem, as: 'items' }],
    });
    if (!penjualan) return res.status(404).json({ message: 'Data tidak ditemukan' });

    const tanggal = req.body.tanggal || new Date().toISOString().split('T')[0];
    const subtotal = penjualan.items.reduce((s, i) => s + parseFloat(i.subtotal), 0);
    const total = interiorTotal(penjualan, subtotal).total;

    if (req.body.terms !== undefined) validateInteriorTerms(penjualan, req.body.terms);
    const nomor_proforma = await generateNomorProforma(tanggal, penjualan.is_test === 1);
    const terms = req.body.terms && req.body.terms.length > 0
      ? JSON.stringify(req.body.terms)
      : null;
    const proforma = await ProformaInvoice.create({
      penjualan_interior_id: penjualan.id,
      nomor_proforma,
      tanggal,
      total,
      catatan: req.body.catatan || null,
      terms,
      created_by: req.user.id,
    });

    await logAction(req.user.id, 'BUAT_PROFORMA', `Nomor: ${nomor_proforma}`, req.ip);
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.status(201).json({ id: proforma.id, nomor_proforma, total, message: 'Proforma berhasil dibuat' });
  } catch (err) {
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', error: err.message });
  }
});

// PATCH /api/penjualan-interior/:id/proforma/:proformaId — update terms & catatan
router.patch('/:id/proforma/:proformaId', authenticate, ensureNotCancelled, async (req, res) => {
  try {
    await lockedSale(sequelize, PenjualanInterior, req.params.id, async (_sale, transaction) => {
      const proforma = await ProformaInvoice.findOne({
        where: { id: req.params.proformaId, penjualan_interior_id: req.params.id },
        transaction, lock: transaction.LOCK.UPDATE,
        include: [{ model: PenjualanInterior, as: 'penjualan', include: [{ model: PenjualanInteriorItem, as: 'items' }] }],
      });
      if (!proforma) throw fail('Proforma tidak ditemukan', 404);
      if (String(proforma.nomor_sub_invoice || '').trim() && req.body.terms !== undefined) {
        const saved = typeof proforma.terms === 'string' ? JSON.parse(proforma.terms) : proforma.terms;
        if (JSON.stringify(saved) !== JSON.stringify(req.body.terms)) throw fail('Termin Sub-Invoice terbit sudah terkunci. Gunakan koreksi dokumen.');
      }

      if (req.body.terms !== undefined) validateInteriorTerms(proforma.penjualan, req.body.terms);
      const terms = req.body.terms && req.body.terms.length > 0
      ? JSON.stringify(req.body.terms)
      : proforma.terms;

      await proforma.update({
        terms,
        catatan: req.body.catatan !== undefined ? req.body.catatan : proforma.catatan,
      }, { transaction });
    });

    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.json({ message: 'Proforma berhasil diupdate' });
  } catch (err) {
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', error: err.message });
  }
});

// ── Flow detection helper function ───────────────────────────────────────────
/**
 * Detects the payment flow for a penjualan based on existing payments
 * @param {number} penjualanId - The penjualan_interior_id
 * @param {object} transaction - Sequelize transaction object
 * @returns {Promise<object>} Flow information: { hasDP, hasPelunasanPenuh, existingPayments }
 */
async function detectPaymentFlow(penjualanId, transaction) {
  const existingPayments = await PembayaranInterior.findAll({
    where: { penjualan_interior_id: penjualanId },
    attributes: ['id', 'tipe', 'jumlah'],
    transaction,
  });

  const hasDP = existingPayments.some(p => p.tipe === 'DP');
  const hasPelunasanPenuh = existingPayments.some(p => p.tipe === 'PELUNASAN_PENUH');

  return {
    hasDP,
    hasPelunasanPenuh,
    existingPayments,
  };
}

// POST /api/penjualan-interior/:id/pembayaran
router.post('/:id/pembayaran', authenticate, ensureNotCancelled, uploadBukti.single('bukti_bayar'), async (req, res) => {
  // Lock the parent before reading payments; isolation alone does not serialize inserts.
  const transaction = await sequelize.transaction({
    isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
  });

  try {
    const key = paymentKey(req);
    await PenjualanInterior.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    const penjualan = await PenjualanInterior.findByPk(req.params.id, {
      include: [
        { model: PenjualanInteriorItem, as: 'items' },
      ],
      transaction,
    });
    if (!penjualan) {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(404).json({ message: 'Data tidak ditemukan' });
    }

    const { tipe, jumlah, tanggal, catatan } = req.body;
    const metode = String(req.body.metode || 'LAINNYA').toUpperCase();
    const rekening = String(req.body.rekening || '').trim();
    if (!['TRANSFER', 'TUNAI', 'QRIS', 'EDC', 'MARKETPLACE', 'LAINNYA'].includes(metode) || rekening.length > 120) {
      throw fail('Metode atau rekening pembayaran tidak valid', 400);
    }

    // Validate payment type
    const validTypes = ['DP', 'TERMIN_1', 'TERMIN_2', 'TERMIN_3', 'PELUNASAN_AKHIR', 'PELUNASAN_PENUH'];
    if (!validTypes.includes(tipe)) {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ message: 'Tipe pembayaran tidak valid' });
    }

    // Validate jumlah is a positive number within range (Requirement 3.8)
    const jumlahNum = parseFloat(jumlah);
    if (isNaN(jumlahNum) || jumlahNum <= 0 || jumlahNum > 999999999.99) {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ message: 'Jumlah pembayaran harus lebih dari 0 dan maksimal 999999999.99' });
    }

    const paymentDate = tanggal || new Date().toISOString().split('T')[0];
    const previous = await replayPayment(PembayaranInterior, { penjualan_interior_id: penjualan.id }, key,
      { jumlah: jumlahNum, tipe, tanggal: paymentDate, metode, rekening, catatan }, transaction);
    if (previous) {
      await transaction.commit();
      cleanupUploadedBukti(req);
      return res.json({ id: previous.id, duplicatePrevented: true, message: 'Pembayaran sudah tercatat' });
    }
    // Detect payment flow using transaction
    const { hasDP, hasPelunasanPenuh, existingPayments } = await detectPaymentFlow(req.params.id, transaction);

    // Rule: If PELUNASAN_PENUH exists, reject DP
    if (hasPelunasanPenuh && tipe === 'DP') {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ message: 'Tidak dapat menambah DP setelah pelunasan penuh' });
    }

    // Rule: If PELUNASAN_PENUH exists, reject TERMIN/PELUNASAN_AKHIR
    if (hasPelunasanPenuh && ['TERMIN_1', 'TERMIN_2', 'TERMIN_3', 'PELUNASAN_AKHIR'].includes(tipe)) {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ message: 'Pembayaran sudah lunas penuh, tidak dapat menambah pembayaran lagi' });
    }

    // Rule: If PELUNASAN_PENUH exists, reject another PELUNASAN_PENUH
    if (hasPelunasanPenuh && tipe === 'PELUNASAN_PENUH') {
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ message: 'Pembayaran sudah lunas penuh, tidak dapat menambah pembayaran lagi' });
    }

    // Rule: TERMIN/PELUNASAN_AKHIR requires DP
    if (['TERMIN_1', 'TERMIN_2', 'TERMIN_3', 'PELUNASAN_AKHIR'].includes(tipe)) {
      if (!hasDP) {
        await transaction.rollback();
        cleanupUploadedBukti(req);
        return res.status(400).json({ message: 'Wajib ada pembayaran DP sebelum termin/pelunasan' });
      }
    }

    // Calculate Grand Total
    const subtotal = penjualan.items.reduce((s, i) => s + parseFloat(i.subtotal || 0), 0);

    const grandTotal = interiorTotal(penjualan, subtotal, penjualan.items).total;

    // Rule: PELUNASAN_PENUH amount must equal Grand Total (within 0.01 tolerance)
    if (tipe === 'PELUNASAN_PENUH') {
      if (Math.abs(jumlahNum - grandTotal) > 0.01) {
        const formatRupiah = (num) => {
          return new Intl.NumberFormat('id-ID', {
            style: 'decimal',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
          }).format(Math.round(Number(num || 0)));
        };
        await transaction.rollback();
        cleanupUploadedBukti(req);
        return res.status(400).json({ 
          message: `Jumlah pelunasan penuh harus sama dengan grand total (Rp ${formatRupiah(grandTotal)})` 
        });
      }
    }

    // Rule: Check overpayment using existingPayments from flow detection
    // Calculate total existing payments rounded to 2 decimal places (Requirement 3.1)
    const totalExisting = money(existingPayments.reduce((sum, p) => sum + parseFloat(p.jumlah || 0), 0));
    
    if (totalExisting + jumlahNum > grandTotal + 0.01) {
      const remaining = money(grandTotal - totalExisting);
      const formatRupiah = (num) => {
        return new Intl.NumberFormat('id-ID', {
          style: 'decimal',
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        }).format(Math.round(Number(num || 0)));
      };
      await transaction.rollback();
      cleanupUploadedBukti(req);
      return res.status(400).json({ 
        message: `Jumlah pembayaran melebihi total. Sisa yang harus dibayar: Rp ${formatRupiah(remaining)}` 
      });
    }

    const pembayaran = await PembayaranInterior.create({
      penjualan_interior_id: penjualan.id,
      tipe,
      jumlah,
      tanggal: tanggal || new Date().toISOString().split('T')[0],
      bukti_bayar: req.file ? req.file.filename : null,
      catatan: catatan || null,
      created_by: req.user.id,
      metode,
      rekening: rekening || null,
      request_key: key,
    }, { transaction });

    await transaction.commit();

    await logAction(req.user.id, 'BUAT_PEMBAYARAN', `Tipe: ${tipe}, Jumlah: ${jumlah}`, req.ip);
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.status(201).json({ id: pembayaran.id, message: 'Pembayaran berhasil ditambahkan' });
  } catch (err) {
    if (!transaction.finished) await transaction.rollback();
    cleanupUploadedBukti(req);
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', error: err.message });
  }
});

// GET /api/penjualan-interior/:id/pembayaran/:pembayaranId/bukti
router.get('/:id/pembayaran/:pembayaranId/bukti', authenticate, async (req, res) => {
  try {
    const pembayaran = await PembayaranInterior.findOne({
      where: { id: req.params.pembayaranId, penjualan_interior_id: req.params.id },
    });
    if (!pembayaran || !pembayaran.bukti_bayar) {
      return res.status(404).json({ message: 'Bukti pembayaran tidak ditemukan' });
    }

    const filePath = path.join(BUKTI_DIR, path.basename(pembayaran.bukti_bayar));
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'File bukti pembayaran tidak ditemukan' });
    }

    return res.sendFile(filePath);
  } catch (err) {
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/penjualan-interior/:id/surat-jalan
router.post('/:id/surat-jalan', authenticate, ensureNotCancelled, async (req, res) => {
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id);
    if (!penjualan) return res.status(404).json({ message: 'Data tidak ditemukan' });

    const { tanggal, catatan, items } = req.body;
    if (!items || items.length === 0) {
      return res.status(400).json({ message: 'Minimal 1 item wajib dipilih' });
    }

    const sjTanggal = tanggal || new Date().toISOString().split('T')[0];
    const nomor_surat = await generateNomorSJ(penjualan.faktur, sjTanggal, penjualan.is_test === 1);

    const sj = await SuratJalanInterior.create({
      penjualan_interior_id: penjualan.id,
      nomor_surat,
      tanggal: sjTanggal,
      catatan: catatan || null,
      created_by: req.user.id,
    });

    for (const item of items) {
      await SuratJalanInteriorItem.create({
        surat_jalan_interior_id: sj.id,
        penjualan_interior_item_id: item.penjualan_interior_item_id,
        qty_kirim: item.qty_kirim,
      });
      // Update sudah_kirim
      const piItem = await PenjualanInteriorItem.findByPk(item.penjualan_interior_item_id);
      if (piItem) {
        await piItem.update({ sudah_kirim: piItem.sudah_kirim + item.qty_kirim });
      }
    }

    await logAction(req.user.id, 'BUAT_SJ_INTERIOR', `Nomor: ${nomor_surat}`, req.ip);
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.status(201).json({ id: sj.id, nomor_surat, message: 'Surat Jalan interior berhasil dibuat' });
  } catch (err) {
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/penjualan-interior/:id/invoice
router.post('/:id/invoice', authenticate, ensureNotCancelled, async (req, res) => {
  try {
    const { tanggal: invTanggal, jatuh_tempo } = resolveInvoiceDates(req.body);
    const inv = await lockedSale(sequelize, PenjualanInterior, req.params.id, async (penjualan, transaction) => {

      const { catatan, surat_jalan_ids } = req.body;
      const sjIds = shipmentIds({ surat_jalan_ids }, { strict: true });
      const shipments = await SuratJalanInterior.findAll({ where: { id: { [Op.in]: sjIds }, penjualan_interior_id: penjualan.id }, transaction,
        include: [{ model: SuratJalanInteriorItem, as: 'items', include: [{ model: PenjualanInteriorItem, as: 'item' }] }] });
      validateShipments(sjIds, shipments, penjualan.id);

      // Cek apakah ada SJ yang sudah dipakai di invoice lain
      const existingInvoices = await InvoiceInterior.findAll({
        where: { penjualan_interior_id: penjualan.id },
        attributes: ['nomor_invoice', 'surat_jalan_interior_id', 'surat_jalan_ids'],
        transaction,
      });
      const usedSjIds = new Set();
      for (const inv of existingInvoices) for (const id of shipmentIds(inv)) usedSjIds.add(id);
      const duplicate = sjIds.find(id => usedSjIds.has(Number(id)));
      if (duplicate) {
        const conflictInv = existingInvoices.find(inv => {
          if (inv.surat_jalan_ids) {
            try { return JSON.parse(inv.surat_jalan_ids).map(Number).includes(Number(duplicate)); } catch { return false; }
          }
          return Number(inv.surat_jalan_interior_id) === Number(duplicate);
        });
        throw fail(`Surat Jalan sudah dipakai pada Invoice ${conflictInv?.nomor_invoice || 'lain'}`, 409);
      }
      const billedIds = [...new Set([...usedSjIds, ...sjIds])];
      const billedShipments = usedSjIds.size ? await SuratJalanInterior.findAll({
        where: { id: { [Op.in]: billedIds }, penjualan_interior_id: penjualan.id }, transaction,
        include: [{ model: SuratJalanInteriorItem, as: 'items', include: [{ model: PenjualanInteriorItem, as: 'item' }] }],
      }) : shipments;
      validateShipments(billedIds, billedShipments, penjualan.id);
      validateShipmentQuantities(billedShipments);
      const nomor_invoice = await generateNomorInvoice(penjualan.faktur, invTanggal, penjualan.is_test === 1, transaction);
      return InvoiceInterior.create({
        penjualan_interior_id: penjualan.id,
        surat_jalan_interior_id: sjIds[0] || null, // backward compat: first SJ as primary
        surat_jalan_ids: sjIds.length > 0 ? JSON.stringify(sjIds) : null,
        nomor_invoice,
        tanggal: invTanggal,
        jatuh_tempo,
        catatan: catatan || null,
        created_by: req.user.id,
      }, { transaction });
    });

    await logAction(req.user.id, 'BUAT_INVOICE_INTERIOR', `Nomor: ${inv.nomor_invoice}`, req.ip);
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    emitDataUpdated(`penjualan-interior:${req.params.id}`, { updatedBy: req.user.id });
    return res.status(201).json({ id: inv.id, nomor_invoice: inv.nomor_invoice, message: 'Invoice interior berhasil dibuat' });
  } catch (err) {
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', error: err.message });
  }
});

// POST /api/penjualan-interior/:id/retur-sj
router.post('/:id/retur-sj', authenticate, ensureNotCancelled, async (req, res) => {
  const t = await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED });
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id, { transaction: t });
    if (!penjualan) { await t.rollback(); return res.status(404).json({ message: 'Penjualan tidak ditemukan' }); }

    const { surat_jalan_interior_id, tanggal, catatan, items } = req.body;

    if (!tanggal) {
      await t.rollback();
      return res.status(400).json({ message: 'Tanggal retur wajib diisi' });
    }

    if (!items || items.length === 0) {
      await t.rollback();
      return res.status(400).json({ message: 'Minimal 1 item retur wajib diisi' });
    }

    // Validate SJ belongs to this penjualan
    const sj = await SuratJalanInterior.findOne({
      where: { id: surat_jalan_interior_id, penjualan_interior_id: req.params.id },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!sj) { await t.rollback(); return res.status(400).json({ message: 'Surat Jalan tidak ditemukan atau bukan milik penjualan ini' }); }

    const previous = await ReturSJInterior.findAll({ where: { surat_jalan_interior_id }, transaction: t });
    const redeliveries = await SuratPengantarInterior.findAll({
      where: { surat_jalan_interior_id },
      include: [{ model: SuratPengantarInteriorItem, as: 'items' }], transaction: t,
    });
    const returned = returnedQuantities(previous, redeliveries);
    if ([...returned.values()].some(qty => qty < 0)) {
      await t.rollback();
      return res.status(409).json({ message: 'Jumlah pengiriman ulang melebihi retur. Periksa dokumen Surat Pengantar sebelumnya.' });
    }
    for (const item of items) {
      const { penjualan_interior_item_id, qty_retur } = item;

      if (!Number.isInteger(Number(qty_retur)) || Number(qty_retur) <= 0) {
        await t.rollback();
        return res.status(400).json({ message: 'Qty retur harus lebih dari 0' });
      }

      const sjItem = await SuratJalanInteriorItem.findOne({
        where: { surat_jalan_interior_id, penjualan_interior_item_id },
        transaction: t,
      });
      if (!sjItem) {
        await t.rollback();
        return res.status(400).json({ message: 'Item tidak ditemukan pada Surat Jalan ini' });
      }
      if (Number(qty_retur) + (returned.get(Number(penjualan_interior_item_id)) || 0) > Number(sjItem.qty_kirim)) {
        await t.rollback();
        return res.status(400).json({ message: 'Qty retur melebihi qty kirim pada SJ ini' });
      }

      returned.set(Number(penjualan_interior_item_id), (returned.get(Number(penjualan_interior_item_id)) || 0) + Number(qty_retur));
      await ReturSJInterior.create({
        surat_jalan_interior_id,
        penjualan_interior_item_id,
        qty_retur,
        tanggal,
        catatan: catatan || null,
        created_by: req.user.id,
      }, { transaction: t });

      await PenjualanInteriorItem.decrement('sudah_kirim', {
        by: qty_retur,
        where: { id: penjualan_interior_item_id },
        transaction: t,
      });
    }

    await t.commit();
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });

    await logAction(req.user.id, 'CATAT_RETUR_SJ_INTERIOR',
      `Retur SJ #${surat_jalan_interior_id} untuk Penjualan Interior #${req.params.id}`, req.ip);
    res.status(201).json({ message: 'Retur berhasil dicatat' });
  } catch (err) {
    await t.rollback();
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/penjualan-interior/:id/sp-from-retur
router.post('/:id/sp-from-retur', authenticate, ensureNotCancelled, async (req, res) => {
  const t = await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED });
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id, { transaction: t });
    if (!penjualan) { await t.rollback(); return res.status(404).json({ message: 'Penjualan tidak ditemukan' }); }

    const { surat_jalan_interior_id, tanggal, keterangan } = req.body;
    if (!tanggal) { await t.rollback(); return res.status(400).json({ message: 'Tanggal wajib diisi' }); }

    const sj = await SuratJalanInterior.findOne({
      where: { id: surat_jalan_interior_id, penjualan_interior_id: req.params.id },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!sj) { await t.rollback(); return res.status(400).json({ message: 'Surat Jalan tidak ditemukan' }); }

    const returs = await ReturSJInterior.findAll({
      where: { surat_jalan_interior_id },
      transaction: t,
    });
    if (!returs.length) { await t.rollback(); return res.status(400).json({ message: 'Tidak ada data retur untuk SJ ini' }); }

    const redeliveries = await SuratPengantarInterior.findAll({
      where: { surat_jalan_interior_id },
      include: [{ model: SuratPengantarInteriorItem, as: 'items' }], transaction: t,
    });
    const remaining = returnedQuantities(returs, redeliveries);
    if ([...remaining.values()].some(qty => qty < 0)) {
      await t.rollback();
      return res.status(409).json({ message: 'Jumlah pengiriman ulang melebihi retur. Periksa dokumen Surat Pengantar sebelumnya.' });
    }
    const pending = [...remaining].filter(([, qty]) => qty > 0);
    if (!pending.length) { await t.rollback(); return res.status(400).json({ message: 'Semua barang retur pada SJ ini sudah dikirim kembali' }); }

    const isTest = penjualan.is_test === 1;
    const nomorSP = await generateNomorSPInt(tanggal, isTest);
    const sp = await SuratPengantarInterior.create({
      nomor_surat: nomorSP,
      tanggal,
      penjualan_interior_id: req.params.id,
      surat_jalan_interior_id,
      catatan: keterangan || null,
      created_by: req.user.id,
    }, { transaction: t });

    for (const [penjualan_interior_item_id, qty] of pending) {
      const pjItem = await PenjualanInteriorItem.findByPk(penjualan_interior_item_id, { transaction: t });
      await SuratPengantarInteriorItem.create({
        surat_pengantar_interior_id: sp.id,
        penjualan_interior_item_id: Number(penjualan_interior_item_id),
        kode_barang: pjItem?.kode_barang || null,
        nama_barang: pjItem?.nama_barang || '-',
        qty,
      }, { transaction: t });

      // Barang dikembalikan ke customer → sudah_kirim naik kembali
      await PenjualanInteriorItem.increment('sudah_kirim', {
        by: qty,
        where: { id: Number(penjualan_interior_item_id) },
        transaction: t,
      });
    }

    await t.commit();
    await recalculateStatusInterior(req.params.id);
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });
    await logAction(req.user.id, 'BUAT_SP_INTERIOR_RETUR',
      `SP/INT ${nomorSP} dari retur SJ #${surat_jalan_interior_id}`, req.ip);
    res.status(201).json({ message: 'Surat Pengantar Interior berhasil dibuat', nomor_sp: nomorSP });
  } catch (err) {
    await t.rollback();
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// PATCH /api/penjualan-interior/:id/identitas - edit identitas customer
router.patch('/:id/identitas', authenticate, ensureNotCancelled, async (req, res) => {
  if (!['DEV', 'SUPER_ADMIN', 'ADMIN', 'TEST'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Akses ditolak.' });
  }
  try {
    const penjualan = await PenjualanInterior.findByPk(req.params.id);
    if (!penjualan) return res.status(404).json({ message: 'Data tidak ditemukan' });

    const { nama_customer, nama_pt_npwp, no_hp, no_po, no_npwp,
      alamat_provinsi_id, alamat_kabupaten_id, alamat_kecamatan_id, alamat_kelurahan_id,
      alamat_detail, alamat_kode_pos } = req.body;

    const updates = {};
    if (nama_customer !== undefined) updates.nama_customer = nama_customer;
    if (nama_pt_npwp !== undefined) updates.nama_pt_npwp = optionalText(nama_pt_npwp);
    if (no_hp !== undefined) updates.no_hp = optionalText(no_hp);
    if (no_po !== undefined) updates.no_po = no_po;
    if (no_npwp !== undefined) updates.no_npwp = optionalText(no_npwp);
    if (alamat_provinsi_id !== undefined) updates.alamat_provinsi_id = alamat_provinsi_id || null;
    if (alamat_kabupaten_id !== undefined) updates.alamat_kabupaten_id = alamat_kabupaten_id || null;
    if (alamat_kecamatan_id !== undefined) updates.alamat_kecamatan_id = alamat_kecamatan_id || null;
    if (alamat_kelurahan_id !== undefined) updates.alamat_kelurahan_id = alamat_kelurahan_id || null;
    if (alamat_detail !== undefined) updates.alamat_detail = alamat_detail || null;
    if (alamat_kode_pos !== undefined) updates.alamat_kode_pos = alamat_kode_pos || null;

    await penjualan.update(updates);
    await logAction(req.user.id, 'EDIT_IDENTITAS_INTERIOR', `Edit identitas penjualan interior #${penjualan.id}`, req.ip);
    emitDataUpdated(`penjualan-interior:${penjualan.id}`, { updatedBy: req.user.id });
    emitDataUpdated('penjualan-interior-list', { updatedBy: req.user.id });

    return res.json({ message: 'Identitas berhasil diperbarui' });
  } catch (err) {
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

module.exports = router;
