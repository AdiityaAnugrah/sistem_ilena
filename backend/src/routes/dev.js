const { assertUnposted } = require('../utils/postedFinance');
const financeModels = require('../models');
const express = require('express');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { authenticate, requireDev } = require('../middleware/auth');
const {
  sequelize,
  PenjualanOffline, PenjualanOfflineItem, SuratJalan, Invoice, SuratPengantar, SuratPengantarSub, ReturOffline,
  PenjualanInterior, PenjualanInteriorItem, ProformaInvoice, PembayaranInterior,
  SuratJalanInterior, SuratJalanInteriorItem, InvoiceInterior, ReturSJInterior,
  SuratPengantarInterior, SuratPengantarInteriorItem, DocumentCounter, User,
  PenjualanOnline, PenjualanOnlineItem, PembayaranOnline, ReturOnline, SuratJalanOnline, InvoiceOnline, Barang,
} = require('../models');
const BarangTest = require('../models/BarangTest');
const { logAction } = require('../middleware/logger');
const { emitDataUpdated } = require('../socket');

const router = express.Router();

// ── Nomor renumbering helpers ─────────────────────────────────────────────────

function parseNomor(s) {
  const m = s.match(/^((?:TEST-)?(?:NF)?)(\d+)(.*)$/);
  if (!m) return null;
  return { prefix: m[1], num: parseInt(m[2], 10), padLen: m[2].length, suffix: m[3] };
}

function formatNomor(prefix, num, padLen, suffix) {
  return `${prefix}${String(num).padStart(padLen, '0')}${suffix}`;
}

function counterByPrefix(prefix, fakturTipe, nonFakturTipe) {
  const isTest = String(prefix || '').startsWith('TEST-');
  const tipe = String(prefix || '').includes('NF') ? nonFakturTipe : fakturTipe;
  return isTest ? `TEST_${tipe}` : tipe;
}

// Renumber documents across multiple tables after nomors have been deleted.
// Groups deleted nomors by prefix+suffix so multi-month penjualan are handled correctly.
// counterTipeFn: (prefix) => DocumentCounter.tipe string
async function renumberType({ tables, deletedNomors, counterTipeFn, t }) {
  deletedNomors = deletedNomors.filter(n => String(n).startsWith('TEST-'));
  if (!deletedNomors.length) return;

  const groups = {};
  for (const n of deletedNomors) {
    const p = parseNomor(n);
    if (!p) continue;
    const key = `${p.prefix}||${p.suffix}`;
    if (!groups[key]) groups[key] = { prefix: p.prefix, padLen: p.padLen, suffix: p.suffix, nums: [] };
    groups[key].nums.push(p.num);
  }

  for (const g of Object.values(groups)) {
    const { prefix, padLen, suffix, nums } = g;
    const deletedNums = [...nums].sort((a, b) => a - b);
    const tahun = parseInt(suffix.split('/').pop(), 10);
    const counterTipe = counterTipeFn(prefix);

    for (const { model, field } of tables) {
      const docs = await model.findAll({
        where: { [field]: { [Op.like]: `%${suffix}` } },
        attributes: ['id', field],
        order: [[field, 'ASC']],
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      for (const doc of docs) {
        const p = parseNomor(doc[field]);
        if (!p || p.prefix !== prefix || p.suffix !== suffix) continue;
        const decrement = deletedNums.filter(n => n <= p.num).length;
        if (!decrement) continue;
        await doc.update({ [field]: formatNomor(prefix, p.num - decrement, padLen, suffix) }, { transaction: t });
      }
    }

    const counter = await DocumentCounter.findOne({ where: { tipe: counterTipe, bulan: 0, tahun }, transaction: t });
    if (counter) {
      counter.last_number = Math.max(0, counter.last_number - nums.length);
      await counter.save({ transaction: t });
    }
  }
}

// Renumber SuratPengantar + cascade-update SuratPengantarSub nomors.
// SP sub format: {seq}/B{nn}/{rest} — when seq changes, subs must change too.
async function renumberSP({ deletedNomors, t }) {
  deletedNomors = deletedNomors.filter(n => String(n).startsWith('TEST-'));
  if (!deletedNomors.length) return;

  const groups = {};
  for (const n of deletedNomors) {
    const p = parseNomor(n);
    if (!p) continue;
    const key = `${p.prefix}||${p.suffix}`;
    if (!groups[key]) groups[key] = { prefix: p.prefix, padLen: p.padLen, suffix: p.suffix, nums: [] };
    groups[key].nums.push(p.num);
  }

  for (const g of Object.values(groups)) {
    const { prefix, padLen, suffix, nums } = g;
    const deletedNums = [...nums].sort((a, b) => a - b);
    const tahun = parseInt(suffix.split('/').pop(), 10);
    const counterTipe = prefix.startsWith('NF') ? 'SP_NON_FAKTUR' : 'SP_FAKTUR';

    const spDocs = await SuratPengantar.findAll({
      where: { nomor_sp: { [Op.like]: `%${suffix}` } },
      attributes: ['id', 'nomor_sp'],
      order: [['nomor_sp', 'ASC']],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    for (const sp of spDocs) {
      const p = parseNomor(sp.nomor_sp);
      if (!p || p.prefix !== prefix || p.suffix !== suffix) continue;
      const decrement = deletedNums.filter(n => n <= p.num).length;
      if (!decrement) continue;
      const oldSeq = String(p.num).padStart(p.padLen, '0');
      const newSeq = String(p.num - decrement).padStart(p.padLen, '0');
      await sp.update({ nomor_sp: formatNomor(prefix, p.num - decrement, padLen, suffix) }, { transaction: t });
      // SP subs format: {seq}/B{nn}/{rest} — replace leading seq
      await SuratPengantarSub.update(
        { nomor_sp_sub: sequelize.literal(`REPLACE(\`nomor_sp_sub\`, '${oldSeq}/', '${newSeq}/')`) },
        { where: { surat_pengantar_id: sp.id }, transaction: t },
      );
    }

    const counter = await DocumentCounter.findOne({ where: { tipe: counterTipe, bulan: 0, tahun }, transaction: t });
    if (counter) {
      counter.last_number = Math.max(0, counter.last_number - nums.length);
      await counter.save({ transaction: t });
    }
  }
}

// GET /api/dev/penjualan-by-doc — cari penjualan by nomor dokumen (SJ/Invoice/SP/Proforma)
router.get('/penjualan-by-doc', authenticate, requireDev, async (req, res) => {
  const { sumber, nomor } = req.query;
  if (!nomor?.trim() || !['offline', 'lunarea', 'interior', 'online'].includes(sumber)) {
    return res.status(400).json({ message: 'Parameter tidak valid' });
  }
  const q = nomor.trim();
  let penjualanId = null;

  if (sumber === 'offline' || sumber === 'lunarea') {
    const sj = await SuratJalan.findOne({ where: { nomor_surat: q } });
    if (sj) penjualanId = sj.penjualan_offline_id;

    if (!penjualanId) {
      const inv = await Invoice.findOne({ where: { nomor_invoice: q } });
      if (inv) penjualanId = inv.penjualan_offline_id;
    }

    if (!penjualanId) {
      const sp = await SuratPengantar.findOne({ where: { nomor_sp: q } });
      if (sp) penjualanId = sp.penjualan_offline_id;
    }

    if (!penjualanId) {
      const spSub = await SuratPengantarSub.findOne({ where: { nomor_sp_sub: q }, include: [{ model: SuratPengantar, as: 'suratPengantar', attributes: ['penjualan_offline_id'] }] });
      if (spSub) penjualanId = spSub.suratPengantar?.penjualan_offline_id;
    }
    if (sumber === 'lunarea' && penjualanId) {
      const lunarea = await PenjualanOffline.findOne({ where: { id: penjualanId, sumber: 'LUNAREA' }, attributes: ['id'] });
      penjualanId = lunarea?.id || null;
    }
  } else if (sumber === 'interior') {
    const sj = await SuratJalanInterior.findOne({ where: { nomor_surat: q } });
    if (sj) penjualanId = sj.penjualan_interior_id;

    if (!penjualanId) {
      const inv = await InvoiceInterior.findOne({ where: { nomor_invoice: q } });
      if (inv) {
        const sjInt = await SuratJalanInterior.findByPk(inv.surat_jalan_interior_id);
        if (sjInt) penjualanId = sjInt.penjualan_interior_id;
      }
    }

    if (!penjualanId) {
      const proforma = await ProformaInvoice.findOne({ where: { nomor_proforma: q } });
      if (proforma) penjualanId = proforma.penjualan_interior_id;
    }

    if (!penjualanId) {
      const subInv = await ProformaInvoice.findOne({ where: { nomor_sub_invoice: q } });
      if (subInv) penjualanId = subInv.penjualan_interior_id;
    }

    if (!penjualanId) {
      const sp = await SuratPengantarInterior.findOne({ where: { nomor_surat: q } });
      if (sp) penjualanId = sp.penjualan_interior_id;
    }
  } else {
    const sj = await SuratJalanOnline.findOne({ where: { nomor_surat: q } });
    if (sj) penjualanId = sj.penjualan_online_id;

    if (!penjualanId) {
      const inv = await InvoiceOnline.findOne({ where: { nomor_invoice: q } });
      if (inv) penjualanId = inv.penjualan_online_id;
    }

    if (!penjualanId) {
      const online = await PenjualanOnline.findOne({ where: { id_pesanan: q } });
      if (online) penjualanId = online.id;
    }
  }

  if (!penjualanId) return res.status(404).json({ message: 'Dokumen tidak ditemukan' });
  return res.json({ penjualan_id: penjualanId });
});

// DELETE /api/dev/reset-test-data — hapus semua data penjualan is_test=1
router.delete('/reset-test-data', authenticate, requireDev, async (req, res) => {
  const t = await sequelize.transaction();
  try {
    // ── Offline test data ─────────────────────────────────────────────────────
    const offlineIds = (await PenjualanOffline.findAll({
      where: { is_test: 1 }, attributes: ['id'], transaction: t,
    })).map(r => r.id);

    if (offlineIds.length > 0) {
      const spIds = (await SuratPengantar.findAll({
        where: { penjualan_offline_id: offlineIds }, attributes: ['id'], transaction: t,
      })).map(r => r.id);

      if (spIds.length > 0) {
        await SuratPengantarSub.destroy({ where: { surat_pengantar_id: spIds }, transaction: t });
        await SuratPengantar.destroy({ where: { id: spIds }, transaction: t });
      }

      await Invoice.destroy({ where: { penjualan_offline_id: offlineIds }, transaction: t });
      await ReturOffline.destroy({ where: { penjualan_offline_id: offlineIds }, transaction: t });
      await SuratJalan.destroy({ where: { penjualan_offline_id: offlineIds }, transaction: t });
      await PenjualanOfflineItem.destroy({ where: { penjualan_offline_id: offlineIds }, transaction: t });
      await PenjualanOffline.destroy({ where: { id: offlineIds }, transaction: t });
    }

    // ── Interior test data ────────────────────────────────────────────────────
    const interiorIds = (await PenjualanInterior.findAll({
      where: { is_test: 1 }, attributes: ['id'], transaction: t,
    })).map(r => r.id);

    if (interiorIds.length > 0) {
      const sjIntIds = (await SuratJalanInterior.findAll({
        where: { penjualan_interior_id: interiorIds }, attributes: ['id'], transaction: t,
      })).map(r => r.id);

      // SP/INT dihapus sebelum SuratJalanInterior karena ada FK surat_jalan_interior_id
      const spIntIds = (await SuratPengantarInterior.findAll({
        where: { penjualan_interior_id: interiorIds }, attributes: ['id'], transaction: t,
      })).map(r => r.id);
      if (spIntIds.length > 0) {
        await SuratPengantarInteriorItem.destroy({ where: { surat_pengantar_interior_id: spIntIds }, transaction: t });
        await SuratPengantarInterior.destroy({ where: { id: spIntIds }, transaction: t });
      }

      if (sjIntIds.length > 0) {
        await ReturSJInterior.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
        await InvoiceInterior.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
        await SuratJalanInteriorItem.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
        await SuratJalanInterior.destroy({ where: { id: sjIntIds }, transaction: t });
      }

      await PembayaranInterior.destroy({ where: { penjualan_interior_id: interiorIds }, transaction: t });
      await ProformaInvoice.destroy({ where: { penjualan_interior_id: interiorIds }, transaction: t });
      await PenjualanInteriorItem.destroy({ where: { penjualan_interior_id: interiorIds }, transaction: t });
      await PenjualanInterior.destroy({ where: { id: interiorIds }, transaction: t });
    }

    // ── Online test data ──────────────────────────────────────────────────────
    const onlineIds = (await PenjualanOnline.findAll({
      where: { is_test: 1 }, attributes: ['id'], transaction: t,
    })).map(r => r.id);

    for (const id of onlineIds) await deleteOnline(id, t);

    await t.commit();

    await logAction(req.user.id, 'DEV_RESET_TEST_DATA',
      `Hapus ${offlineIds.length} penjualan offline + ${interiorIds.length} penjualan interior + ${onlineIds.length} penjualan online (is_test=1)`,
      req.ip);

    return res.json({
      message: 'Semua data testing berhasil dihapus',
      deleted: { offline: offlineIds.length, interior: interiorIds.length, online: onlineIds.length },
    });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus data', error: err.message });
  }
});

// ── Helper: hapus satu penjualan offline beserta semua dokumennya ─────────────
async function deleteOffline(id, t) {
  await assertUnposted(financeModels, 'offline', id, t);
  const penjualan = await PenjualanOffline.findByPk(id, {
    include: [{ model: PenjualanOfflineItem, as: 'items' }],
    transaction: t,
  });

  // Jika ini PENJUALAN dari display, kembalikan qty ke item display asal
  if (penjualan && penjualan.display_source_id && penjualan.tipe === 'PENJUALAN') {
    for (const item of (penjualan.items || [])) {
      const displayItem = await PenjualanOfflineItem.findOne({
        where: {
          penjualan_offline_id: penjualan.display_source_id,
          barang_id: item.barang_id,
          varian_id: item.varian_id || null,
        },
        transaction: t,
      });
      if (displayItem) {
        const restoredQty = displayItem.qty + item.qty;
        const hargaSatuan = parseFloat(displayItem.harga_satuan) || 0;
        await displayItem.update({
          qty: restoredQty,
          subtotal: restoredQty * hargaSatuan,
        }, { transaction: t });
      }
    }
  }

  const spIds = (await SuratPengantar.findAll({ where: { penjualan_offline_id: id }, attributes: ['id'], transaction: t })).map(r => r.id);
  if (spIds.length > 0) {
    await SuratPengantarSub.destroy({ where: { surat_pengantar_id: spIds }, transaction: t });
    await SuratPengantar.destroy({ where: { id: spIds }, transaction: t });
  }
  await Invoice.destroy({ where: { penjualan_offline_id: id }, transaction: t });
  await ReturOffline.destroy({ where: { penjualan_offline_id: id }, transaction: t });
  await SuratJalan.destroy({ where: { penjualan_offline_id: id }, transaction: t });
  await PenjualanOfflineItem.destroy({ where: { penjualan_offline_id: id }, transaction: t });
  await PenjualanOffline.destroy({ where: { id }, transaction: t });
}

// ── Helper: hapus satu penjualan interior beserta semua dokumennya ────────────
async function deleteInterior(id, t) {
  await assertUnposted(financeModels, 'interior', id, t);
  const sjIntIds = (await SuratJalanInterior.findAll({ where: { penjualan_interior_id: id }, attributes: ['id'], transaction: t })).map(r => r.id);
  const spIntIds = (await SuratPengantarInterior.findAll({ where: { penjualan_interior_id: id }, attributes: ['id'], transaction: t })).map(r => r.id);
  if (spIntIds.length > 0) {
    await SuratPengantarInteriorItem.destroy({ where: { surat_pengantar_interior_id: spIntIds }, transaction: t });
    await SuratPengantarInterior.destroy({ where: { id: spIntIds }, transaction: t });
  }
  if (sjIntIds.length > 0) {
    await ReturSJInterior.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
    await InvoiceInterior.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
    await SuratJalanInteriorItem.destroy({ where: { surat_jalan_interior_id: sjIntIds }, transaction: t });
    await SuratJalanInterior.destroy({ where: { id: sjIntIds }, transaction: t });
  }
  await PembayaranInterior.destroy({ where: { penjualan_interior_id: id }, transaction: t });
  await ProformaInvoice.destroy({ where: { penjualan_interior_id: id }, transaction: t });
  await PenjualanInteriorItem.destroy({ where: { penjualan_interior_id: id }, transaction: t });
  await PenjualanInterior.destroy({ where: { id }, transaction: t });
}

async function restoreOnlineStockForDelete(penjualan, items, returs, t) {
  if (!penjualan || Number(penjualan.kurangi_stok) !== 1) return;
  const BarangModel = Number(penjualan.is_test) === 1 ? BarangTest : Barang;
  const refundByItemId = {};
  for (const retur of (returs || [])) {
    if (retur.tipe === 'PENGEMBALIAN_DANA') {
      const itemId = Number(retur.penjualan_online_item_id);
      refundByItemId[itemId] = (refundByItemId[itemId] || 0) + Number(retur.qty_retur || 0);
    }
  }

  for (const item of (items || [])) {
    const restoreQty = Math.max(0, Number(item.qty || 0) - Number(refundByItemId[Number(item.id)] || 0));
    if (!restoreQty || !item.barang_id) continue;
    const barang = await BarangModel.findByPk(item.barang_id, { transaction: t });
    if (!barang || !barang.varian) continue;
    let varians = [];
    try { varians = JSON.parse(barang.varian); } catch { varians = []; }
    if (!Array.isArray(varians) || varians.length === 0) continue;

    let updated = false;
    if (item.varian_id) {
      varians = varians.map((v) => {
        if (String(v.id) === String(item.varian_id)) {
          updated = true;
          return { ...v, stok: String(Number(v.stok || 0) + restoreQty) };
        }
        return v;
      });
    } else {
      varians[0] = { ...varians[0], stok: String(Number(varians[0].stok || 0) + restoreQty) };
      updated = true;
    }
    if (updated) await barang.update({ varian: JSON.stringify(varians) }, { transaction: t });
  }
}

// ── Helper: hapus satu penjualan online beserta semua dokumennya ─────────────
async function deleteOnline(id, t) {
  await assertUnposted(financeModels, 'online', id, t);
  const penjualan = await PenjualanOnline.findByPk(id, { transaction: t });
  if (!penjualan) return;
  const items = await PenjualanOnlineItem.findAll({ where: { penjualan_online_id: id }, transaction: t });
  const returs = await ReturOnline.findAll({ where: { penjualan_online_id: id }, transaction: t });

  await restoreOnlineStockForDelete(penjualan, items, returs, t);
  await ReturOnline.destroy({ where: { penjualan_online_id: id }, transaction: t });
  await InvoiceOnline.destroy({ where: { penjualan_online_id: id }, transaction: t });
  await SuratJalanOnline.destroy({ where: { penjualan_online_id: id }, transaction: t });
  await PembayaranOnline.destroy({ where: { penjualan_online_id: id }, transaction: t });
  await PenjualanOnlineItem.destroy({ where: { penjualan_online_id: id }, transaction: t });
  await PenjualanOnline.destroy({ where: { id }, transaction: t });
}

// DELETE /api/dev/penjualan-produksi — hapus SEMUA data produksi + reset counter
router.delete('/penjualan-produksi', authenticate, requireDev, async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ message: 'Password wajib diisi' });

  const user = await User.findByPk(req.user.id);
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(403).json({ message: 'Password salah' });

  const t = await sequelize.transaction();
  try {
    const offlineIds = (await PenjualanOffline.findAll({ where: { is_test: 0 }, attributes: ['id'], transaction: t })).map(r => r.id);
    const interiorIds = (await PenjualanInterior.findAll({ where: { is_test: 0 }, attributes: ['id'], transaction: t })).map(r => r.id);
    const onlineIds = (await PenjualanOnline.findAll({ where: { is_test: 0 }, attributes: ['id'], transaction: t })).map(r => r.id);

    for (const id of offlineIds) await deleteOffline(id, t);
    for (const id of interiorIds) await deleteInterior(id, t);
    for (const id of onlineIds) await deleteOnline(id, t);

    await t.commit();
    await logAction(req.user.id, 'DEV_HAPUS_PRODUKSI',
      `Hapus draft: ${offlineIds.length} offline + ${interiorIds.length} interior + ${onlineIds.length} online; counter dipertahankan`, req.ip);

    return res.json({ message: 'Semua data produksi berhasil dihapus', deleted: { offline: offlineIds.length, interior: interiorIds.length, online: onlineIds.length } });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus data', error: err.message });
  }
});

// DELETE /api/dev/penjualan/:sumber/:id — hapus satu penjualan produksi + renumber dokumen berikutnya
router.delete('/penjualan/:sumber/:id', authenticate, requireDev, async (req, res) => {
  const { sumber, id } = req.params;
  const { password } = req.body;
  if (!password) return res.status(400).json({ message: 'Password wajib diisi' });
  if (!['offline', 'lunarea', 'interior', 'online'].includes(sumber)) return res.status(400).json({ message: 'Sumber tidak valid' });

  const user = await User.findByPk(req.user.id);
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(403).json({ message: 'Password salah' });

  const t = await sequelize.transaction();
  try {
    const financeSource = sumber === 'lunarea' ? 'offline' : sumber;
    await assertUnposted(financeModels, financeSource, id, t);
    if (sumber === 'offline' || sumber === 'lunarea') {
      const penjualan = await PenjualanOffline.findOne({ where: { id, ...(sumber === 'lunarea' ? { sumber: 'LUNAREA' } : { sumber: 'OFFLINE' }) }, transaction: t });
      if (!penjualan) { await t.rollback(); return res.status(404).json({ message: 'Penjualan tidak ditemukan' }); }

      // Collect nomors before deletion
      const sjNomors = (await SuratJalan.findAll({ where: { penjualan_offline_id: id }, attributes: ['nomor_surat'], transaction: t })).map(r => r.nomor_surat);
      const invNomors = (await Invoice.findAll({ where: { penjualan_offline_id: id }, attributes: ['nomor_invoice'], transaction: t })).map(r => r.nomor_invoice);
      const spNomors = (await SuratPengantar.findAll({ where: { penjualan_offline_id: id }, attributes: ['nomor_sp'], transaction: t })).map(r => r.nomor_sp);

      await deleteOffline(id, t);

      await renumberType({
        tables: [{ model: SuratJalan, field: 'nomor_surat' }, { model: SuratJalanInterior, field: 'nomor_surat' }],
        deletedNomors: sjNomors,
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'SJ_NON_FAKTUR' : 'SJ_FAKTUR',
        t,
      });
      await renumberType({
        tables: [{ model: Invoice, field: 'nomor_invoice' }, { model: InvoiceInterior, field: 'nomor_invoice' }, { model: ProformaInvoice, field: 'nomor_sub_invoice' }],
        deletedNomors: invNomors,
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'INV_NON_FAKTUR' : 'INV_FAKTUR',
        t,
      });
      await renumberSP({ deletedNomors: spNomors, t });

    } else if (sumber === 'interior') {
      const penjualan = await PenjualanInterior.findByPk(id, { transaction: t });
      if (!penjualan) { await t.rollback(); return res.status(404).json({ message: 'Penjualan tidak ditemukan' }); }

      // Collect nomors before deletion
      const sjIntDocs = await SuratJalanInterior.findAll({ where: { penjualan_interior_id: id }, attributes: ['id', 'nomor_surat'], transaction: t });
      const sjIntIds = sjIntDocs.map(r => r.id);
      const sjNomors = sjIntDocs.map(r => r.nomor_surat);
      const invNomors = sjIntIds.length
        ? (await InvoiceInterior.findAll({ where: { surat_jalan_interior_id: sjIntIds }, attributes: ['nomor_invoice'], transaction: t })).map(r => r.nomor_invoice)
        : [];
      const proformaRows = await ProformaInvoice.findAll({ where: { penjualan_interior_id: id }, attributes: ['nomor_proforma', 'nomor_sub_invoice'], transaction: t });
      const proformaNomors = proformaRows.map(r => r.nomor_proforma);
      const subInvNomors = proformaRows.map(r => r.nomor_sub_invoice).filter(Boolean);
      const spIntNomors = (await SuratPengantarInterior.findAll({ where: { penjualan_interior_id: id }, attributes: ['nomor_surat'], transaction: t })).map(r => r.nomor_surat);

      await deleteInterior(id, t);

      await renumberType({
        tables: [{ model: SuratJalan, field: 'nomor_surat' }, { model: SuratJalanInterior, field: 'nomor_surat' }],
        deletedNomors: sjNomors,
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'SJ_NON_FAKTUR' : 'SJ_FAKTUR',
        t,
      });
      await renumberType({
        tables: [{ model: Invoice, field: 'nomor_invoice' }, { model: InvoiceInterior, field: 'nomor_invoice' }, { model: ProformaInvoice, field: 'nomor_sub_invoice' }],
        deletedNomors: [...invNomors, ...subInvNomors],
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'INV_NON_FAKTUR' : 'INV_FAKTUR',
        t,
      });
      await renumberType({
        tables: [{ model: ProformaInvoice, field: 'nomor_proforma' }],
        deletedNomors: proformaNomors,
        counterTipeFn: () => 'PROFORMA',
        t,
      });
      await renumberType({
        tables: [{ model: SuratPengantarInterior, field: 'nomor_surat' }],
        deletedNomors: spIntNomors,
        counterTipeFn: () => 'SP_INT',
        t,
      });
    } else {
      const penjualan = await PenjualanOnline.findByPk(id, { transaction: t });
      if (!penjualan) { await t.rollback(); return res.status(404).json({ message: 'Penjualan tidak ditemukan' }); }

      // Collect nomors before deletion
      const sjNomors = (await SuratJalanOnline.findAll({
        where: { penjualan_online_id: id },
        attributes: ['nomor_surat'],
        transaction: t,
      })).map(r => r.nomor_surat);
      const invNomors = (await InvoiceOnline.findAll({
        where: { penjualan_online_id: id },
        attributes: ['nomor_invoice'],
        transaction: t,
      })).map(r => r.nomor_invoice);

      await deleteOnline(id, t);

      await renumberType({
        tables: [{ model: SuratJalanOnline, field: 'nomor_surat' }],
        deletedNomors: sjNomors,
        counterTipeFn: (prefix) => counterByPrefix(prefix, 'SJ_ONLINE_FAKTUR', 'SJ_ONLINE_NON_FAKTUR'),
        t,
      });
      await renumberType({
        tables: [{ model: InvoiceOnline, field: 'nomor_invoice' }],
        deletedNomors: invNomors,
        counterTipeFn: (prefix) => counterByPrefix(prefix, 'INV_ONLINE_FAKTUR', 'INV_ONLINE_NON_FAKTUR'),
        t,
      });
    }

    await t.commit();
    await logAction(req.user.id, 'DEV_HAPUS_SATU_PENJUALAN',
      `Hapus penjualan ${sumber} #${id}, nomor dokumen disesuaikan`, req.ip);
    emitDataUpdated(sumber === 'lunarea' ? 'penjualan-lunarea-list' : `penjualan-${sumber}-list`, { updatedBy: req.user.id });
    emitDataUpdated(sumber === 'lunarea' ? `penjualan-lunarea:${id}` : `penjualan-${sumber}:${id}`, { updatedBy: req.user.id });

    return res.json({ message: `Penjualan ${sumber} #${id} berhasil dihapus, nomor dokumen disesuaikan` });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus data', error: err.message });
  }
});

// DELETE /api/dev/dokumen/sj-interior/:id — hapus satu SJ interior + cascade + renumber
router.delete('/dokumen/sj-interior/:id', authenticate, requireDev, async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const sj = await SuratJalanInterior.findByPk(req.params.id, { transaction: t });
    if (!sj) { await t.rollback(); return res.status(404).json({ message: 'Surat Jalan tidak ditemukan' }); }
    await assertUnposted(financeModels, 'interior', sj.penjualan_interior_id, t);

    const sjNomor = sj.nomor_surat;
    const sjId = sj.id;

    // Kumpulkan invoice yang terhubung (legacy FK atau JSON array)
    const allInvs = await InvoiceInterior.findAll({
      where: { penjualan_interior_id: sj.penjualan_interior_id },
      attributes: ['id', 'nomor_invoice', 'surat_jalan_interior_id', 'surat_jalan_ids'],
      transaction: t,
    });
    const attachedInvIds = [];
    const attachedInvNomors = [];
    for (const inv of allInvs) {
      let linked = Number(inv.surat_jalan_interior_id) === sjId;
      if (!linked && inv.surat_jalan_ids) {
        try { linked = JSON.parse(inv.surat_jalan_ids).map(Number).includes(sjId); } catch { /* skip */ }
      }
      if (linked) { attachedInvIds.push(inv.id); attachedInvNomors.push(inv.nomor_invoice); }
    }

    // Kumpulkan qty sebelum dihapus untuk restore sudah_kirim
    const sjItems = await SuratJalanInteriorItem.findAll({
      where: { surat_jalan_interior_id: sjId },
      attributes: ['penjualan_interior_item_id', 'qty_kirim'],
      transaction: t,
    });
    const returItems = await ReturSJInterior.findAll({
      where: { surat_jalan_interior_id: sjId },
      attributes: ['penjualan_interior_item_id', 'qty_retur'],
      transaction: t,
    });

    // Cascade delete
    await ReturSJInterior.destroy({ where: { surat_jalan_interior_id: sjId }, transaction: t });
    if (attachedInvIds.length) await InvoiceInterior.destroy({ where: { id: attachedInvIds }, transaction: t });
    await SuratJalanInteriorItem.destroy({ where: { surat_jalan_interior_id: sjId }, transaction: t });
    await sj.destroy({ transaction: t });

    // Restore sudah_kirim: undo SJ delivery (-qty_kirim) + undo retur effect (+qty_retur)
    const netByItemId = {};
    for (const item of sjItems) {
      const pid = item.penjualan_interior_item_id;
      netByItemId[pid] = (netByItemId[pid] || 0) - item.qty_kirim;
    }
    for (const retur of returItems) {
      const pid = retur.penjualan_interior_item_id;
      netByItemId[pid] = (netByItemId[pid] || 0) + retur.qty_retur;
    }
    for (const [pid, net] of Object.entries(netByItemId)) {
      if (net === 0) continue;
      const piItem = await PenjualanInteriorItem.findByPk(pid, { transaction: t });
      if (piItem) {
        await piItem.update({ sudah_kirim: Math.max(0, piItem.sudah_kirim + net) }, { transaction: t });
      }
    }

    // Renumber SJ
    await renumberType({
      tables: [{ model: SuratJalan, field: 'nomor_surat' }, { model: SuratJalanInterior, field: 'nomor_surat' }],
      deletedNomors: [sjNomor],
      counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'SJ_NON_FAKTUR' : 'SJ_FAKTUR',
      t,
    });
    // Renumber invoice yang ikut terhapus
    if (attachedInvNomors.length) {
      await renumberType({
        tables: [{ model: Invoice, field: 'nomor_invoice' }, { model: InvoiceInterior, field: 'nomor_invoice' }, { model: ProformaInvoice, field: 'nomor_sub_invoice' }],
        deletedNomors: attachedInvNomors,
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'INV_NON_FAKTUR' : 'INV_FAKTUR',
        t,
      });
    }

    await t.commit();
    emitDataUpdated(`penjualan-interior:${sj.penjualan_interior_id}`, { updatedBy: req.user.id });
    await logAction(req.user.id, 'DEV_HAPUS_SJ_INTERIOR', `Hapus SJ ${sjNomor}`, req.ip);
    return res.json({ message: `Surat Jalan ${sjNomor} berhasil dihapus` });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus', error: err.message });
  }
});

// DELETE /api/dev/dokumen/proforma/:id — hapus satu proforma + renumber
router.delete('/dokumen/proforma/:id', authenticate, requireDev, async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const proforma = await ProformaInvoice.findByPk(req.params.id, { transaction: t });
    if (!proforma) { await t.rollback(); return res.status(404).json({ message: 'Proforma tidak ditemukan' }); }
    await assertUnposted(financeModels, 'interior', proforma.penjualan_interior_id, t);

    const proformaNomor = proforma.nomor_proforma;
    const subInvNomor = proforma.nomor_sub_invoice;

    await proforma.destroy({ transaction: t });

    await renumberType({
      tables: [{ model: ProformaInvoice, field: 'nomor_proforma' }],
      deletedNomors: [proformaNomor],
      counterTipeFn: () => 'PROFORMA',
      t,
    });
    if (subInvNomor) {
      await renumberType({
        tables: [{ model: Invoice, field: 'nomor_invoice' }, { model: InvoiceInterior, field: 'nomor_invoice' }, { model: ProformaInvoice, field: 'nomor_sub_invoice' }],
        deletedNomors: [subInvNomor],
        counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'INV_NON_FAKTUR' : 'INV_FAKTUR',
        t,
      });
    }

    await t.commit();
    emitDataUpdated(`penjualan-interior:${proforma.penjualan_interior_id}`, { updatedBy: req.user.id });
    await logAction(req.user.id, 'DEV_HAPUS_PROFORMA', `Hapus Proforma ${proformaNomor}`, req.ip);
    return res.json({ message: `Proforma ${proformaNomor} berhasil dihapus` });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus', error: err.message });
  }
});

// DELETE /api/dev/dokumen/sp-interior/:id — hapus satu surat pengantar interior + renumber
router.delete('/dokumen/sp-interior/:id', authenticate, requireDev, async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const sp = await SuratPengantarInterior.findByPk(req.params.id, { transaction: t });
    if (!sp) { await t.rollback(); return res.status(404).json({ message: 'Surat Pengantar tidak ditemukan' }); }

    const spNomor = sp.nomor_surat;

    await SuratPengantarInteriorItem.destroy({ where: { surat_pengantar_interior_id: sp.id }, transaction: t });
    await sp.destroy({ transaction: t });

    await renumberType({
      tables: [{ model: SuratPengantarInterior, field: 'nomor_surat' }],
      deletedNomors: [spNomor],
      counterTipeFn: () => 'SP_INT',
      t,
    });

    await t.commit();
    emitDataUpdated(`penjualan-interior:${sp.penjualan_interior_id}`, { updatedBy: req.user.id });
    await logAction(req.user.id, 'DEV_HAPUS_SP_INTERIOR', `Hapus SP ${spNomor}`, req.ip);
    return res.json({ message: `Surat Pengantar ${spNomor} berhasil dihapus` });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus', error: err.message });
  }
});

// DELETE /api/dev/dokumen/invoice-interior/:id — hapus satu invoice interior + renumber
router.delete('/dokumen/invoice-interior/:id', authenticate, requireDev, async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const inv = await InvoiceInterior.findByPk(req.params.id, { transaction: t });
    if (!inv) { await t.rollback(); return res.status(404).json({ message: 'Invoice tidak ditemukan' }); }
    await assertUnposted(financeModels, 'interior', inv.penjualan_interior_id, t);

    const invNomor = inv.nomor_invoice;
    await inv.destroy({ transaction: t });

    await renumberType({
      tables: [{ model: Invoice, field: 'nomor_invoice' }, { model: InvoiceInterior, field: 'nomor_invoice' }, { model: ProformaInvoice, field: 'nomor_sub_invoice' }],
      deletedNomors: [invNomor],
      counterTipeFn: (prefix) => prefix.startsWith('NF') ? 'INV_NON_FAKTUR' : 'INV_FAKTUR',
      t,
    });

    await t.commit();
    emitDataUpdated(`penjualan-interior:${inv.penjualan_interior_id}`, { updatedBy: req.user.id });
    await logAction(req.user.id, 'DEV_HAPUS_INVOICE_INTERIOR', `Hapus Invoice ${invNomor}`, req.ip);
    return res.json({ message: `Invoice ${invNomor} berhasil dihapus` });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal menghapus', error: err.message });
  }
});

// POST /api/dev/fix/recalculate-sudah-kirim — hitung ulang sudah_kirim dari data DB
// Body (optional): { penjualan_interior_id: number } — jika kosong, fix semua
router.post('/fix/recalculate-sudah-kirim', authenticate, requireDev, async (req, res) => {
  const { penjualan_interior_id } = req.body || {};
  const t = await sequelize.transaction();
  try {
    const where = penjualan_interior_id ? { penjualan_interior_id } : {};
    const items = await PenjualanInteriorItem.findAll({ where, attributes: ['id', 'sudah_kirim'], transaction: t });

    let fixed = 0;
    for (const item of items) {
      const [sjRows, returRows, spRows] = await Promise.all([
        SuratJalanInteriorItem.findAll({
          where: { penjualan_interior_item_id: item.id },
          attributes: ['qty_kirim'],
          transaction: t,
        }),
        ReturSJInterior.findAll({
          where: { penjualan_interior_item_id: item.id },
          attributes: ['qty_retur'],
          transaction: t,
        }),
        SuratPengantarInteriorItem.findAll({
          where: { penjualan_interior_item_id: item.id },
          attributes: ['qty'],
          transaction: t,
        }),
      ]);

      const correct = Math.max(0,
        sjRows.reduce((s, r) => s + r.qty_kirim, 0)
        - returRows.reduce((s, r) => s + r.qty_retur, 0)
        + spRows.reduce((s, r) => s + r.qty, 0)
      );

      if (correct !== item.sudah_kirim) {
        await item.update({ sudah_kirim: correct }, { transaction: t });
        fixed++;
      }
    }

    await t.commit();
    await logAction(req.user.id, 'DEV_FIX_SUDAH_KIRIM',
      `Recalculate sudah_kirim: ${fixed} item diperbaiki (scope: ${penjualan_interior_id ? `penjualan #${penjualan_interior_id}` : 'semua'})`, req.ip);

    return res.json({ message: `Selesai. ${fixed} item diperbaiki dari ${items.length} total.`, fixed, total: items.length });
  } catch (err) {
    await t.rollback();
    return res.status(err.status || 500).json({ message: 'Gagal recalculate', error: err.message });
  }
});

module.exports = router;
