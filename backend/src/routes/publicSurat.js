const express = require('express');
const { Op } = require('sequelize');
const {
  Invoice, InvoiceInterior, InvoiceOnline,
  PenjualanOffline, PenjualanInterior, PenjualanOnline,
  PenjualanOfflineItem, PenjualanInteriorItem, PenjualanOnlineItem,
  PembayaranInterior,
  ReturOffline,
  SuratJalan, SuratPengantar, SuratPengantarSub,
  ProformaInvoice, SuratJalanInterior,
  SuratPengantarInterior, SuratJalanOnline, ReturOnline,
} = require('../models');

const { interiorTotal } = require('../utils/interiorCosts');

const router = express.Router();

const itemNetSubtotal = (item, returQty = 0) => {
  const qty = Number(item.qty || 0);
  const subtotal = Number(item.subtotal || 0);
  if (qty <= 0 || subtotal <= 0) return 0;
  const unitPrice = subtotal / qty;
  return Math.max(0, subtotal - (Number(returQty || 0) * unitPrice));
};

// GET /api/public/surat — list semua dokumen (SJ, Invoice, SP, Proforma — all sources)
router.get('/', async (req, res) => {
  try {
    const { search, page = 1, limit = 20, tipe, sumber } = req.query;

    const offlineInclude = [{ model: PenjualanOffline, as: 'penjualan', attributes: ['id', 'nama_penerima', 'no_po', 'sumber', 'status', 'is_test'] }];
    const interiorInclude = [{ model: PenjualanInterior, as: 'penjualan', attributes: ['id', 'nama_customer', 'no_po', 'status', 'is_test'] }];
    const onlineInclude = [{ model: PenjualanOnline, as: 'penjualan', attributes: ['id', 'nama_pelanggan', 'id_pesanan', 'status', 'is_test'] }];

    const spSubOffInclude = [{ model: SuratPengantar, as: 'suratPengantar', attributes: ['id', 'tanggal', 'penjualan_offline_id'], include: [{ model: PenjualanOffline, as: 'penjualan', attributes: ['id', 'nama_penerima', 'no_po', 'sumber', 'status', 'is_test'] }] }];

    const [sjOff, invOff, spOff, sjInt, invInt, proforma, spInt, spSubOff, subInv, sjOnline, invOnline] = await Promise.all([
      SuratJalan.findAll({ include: offlineInclude, order: [['tanggal', 'DESC']] }),
      Invoice.findAll({ include: offlineInclude, order: [['tanggal', 'DESC']] }),
      SuratPengantar.findAll({ include: offlineInclude, order: [['tanggal', 'DESC']] }),
      SuratJalanInterior.findAll({ include: interiorInclude, order: [['tanggal', 'DESC']] }),
      InvoiceInterior.findAll({ include: interiorInclude, order: [['tanggal', 'DESC']] }),
      ProformaInvoice.findAll({ where: { nomor_sub_invoice: null }, include: interiorInclude, order: [['tanggal', 'DESC']] }),
      SuratPengantarInterior.findAll({ include: interiorInclude, order: [['tanggal', 'DESC']] }),
      SuratPengantarSub.findAll({ include: spSubOffInclude, order: [['created_at', 'DESC']] }),
      ProformaInvoice.findAll({ where: { nomor_sub_invoice: { [Op.ne]: null } }, include: interiorInclude, order: [['tanggal', 'DESC']] }),
      SuratJalanOnline.findAll({ include: onlineInclude, order: [['tanggal', 'DESC']] }),
      InvoiceOnline.findAll({ include: onlineInclude, order: [['tanggal', 'DESC']] }),
    ]);

    const row = (r, nomor, tipeDoc, sumber, penjualanId, nama, noPo) => ({
      nomor, tipe: tipeDoc, sumber,
      penjualan_id: penjualanId,
      nama_penerima: nama || '-',
      no_po: noPo || null,
      tanggal: r.tanggal,
      status: r.penjualan?.status || r.suratPengantar?.penjualan?.status || null,
    });

    const combined = [
      ...sjOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber !== 'LUNAREA').map(r => row(r, r.nomor_surat, 'Surat Jalan', 'OFFLINE', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...invOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber !== 'LUNAREA').map(r => row(r, r.nomor_invoice, 'Invoice', 'OFFLINE', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...spOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber !== 'LUNAREA').map(r => row(r, r.nomor_sp, 'Surat Pengantar', 'OFFLINE', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...spSubOff.filter(r => !r.suratPengantar?.penjualan?.is_test && r.suratPengantar?.penjualan?.sumber !== 'LUNAREA').map(r => ({
        nomor: r.nomor_sp_sub, tipe: 'Sub Surat Pengantar', sumber: 'OFFLINE',
        penjualan_id: r.suratPengantar?.penjualan_offline_id,
        nama_penerima: r.suratPengantar?.penjualan?.nama_penerima || '-',
        no_po: r.suratPengantar?.penjualan?.no_po || null,
        tanggal: r.suratPengantar?.tanggal,
        status: r.suratPengantar?.penjualan?.status || null,
      })),
      ...sjOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber === 'LUNAREA').map(r => row(r, r.nomor_surat, 'Surat Jalan', 'LUNAREA', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...invOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber === 'LUNAREA').map(r => row(r, r.nomor_invoice, 'Invoice', 'LUNAREA', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...spOff.filter(r => !r.penjualan?.is_test && r.penjualan?.sumber === 'LUNAREA').map(r => row(r, r.nomor_sp, 'Surat Pengantar', 'LUNAREA', r.penjualan_offline_id, r.penjualan?.nama_penerima, r.penjualan?.no_po)),
      ...spSubOff.filter(r => !r.suratPengantar?.penjualan?.is_test && r.suratPengantar?.penjualan?.sumber === 'LUNAREA').map(r => ({
        nomor: r.nomor_sp_sub, tipe: 'Sub Surat Pengantar', sumber: 'LUNAREA',
        penjualan_id: r.suratPengantar?.penjualan_offline_id,
        nama_penerima: r.suratPengantar?.penjualan?.nama_penerima || '-',
        no_po: r.suratPengantar?.penjualan?.no_po || null,
        tanggal: r.suratPengantar?.tanggal,
        status: r.suratPengantar?.penjualan?.status || null,
      })),
      ...sjInt.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_surat, 'Surat Jalan', 'INTERIOR', r.penjualan_interior_id, r.penjualan?.nama_customer, r.penjualan?.no_po)),
      ...invInt.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_invoice, 'Invoice', 'INTERIOR', r.penjualan_interior_id, r.penjualan?.nama_customer, r.penjualan?.no_po)),
      ...proforma.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_proforma, 'Proforma', 'INTERIOR', r.penjualan_interior_id, r.penjualan?.nama_customer, r.penjualan?.no_po)),
      ...subInv.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_sub_invoice, 'Sub Invoice', 'INTERIOR', r.penjualan_interior_id, r.penjualan?.nama_customer, r.penjualan?.no_po)),
      ...spInt.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_surat, 'Surat Pengantar', 'INTERIOR', r.penjualan_interior_id, r.penjualan?.nama_customer, r.penjualan?.no_po)),
      ...sjOnline.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_surat, 'Surat Jalan', 'ONLINE', r.penjualan_online_id, r.penjualan?.nama_pelanggan, r.penjualan?.id_pesanan)),
      ...invOnline.filter(r => !r.penjualan?.is_test).map(r => row(r, r.nomor_invoice, 'Invoice', 'ONLINE', r.penjualan_online_id, r.penjualan?.nama_pelanggan, r.penjualan?.id_pesanan)),
    ]
      .filter(r => {
        if (tipe && r.tipe !== tipe) return false;
        if (sumber && r.sumber !== sumber) return false;
        if (!search) return true;
        const q = search.toLowerCase();
        return r.nomor?.toLowerCase().includes(q)
          || r.nama_penerima?.toLowerCase().includes(q)
          || r.no_po?.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));

    const total = combined.length;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const data = combined.slice(offset, offset + parseInt(limit));

    return res.json({ data, total, page: parseInt(page), limit: parseInt(limit), totalPages: Math.ceil(total / parseInt(limit)) || 1 });
  } catch (err) {
    console.error('[GET /api/public/surat]', err.message);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// GET /api/public/surat/:sumber/:penjualanId — tree dokumen + ringkasan, tanpa auth
router.get('/:sumber/:penjualanId', async (req, res) => {
  try {
    const { sumber, penjualanId } = req.params;

    if (sumber === 'OFFLINE' || sumber === 'LUNAREA') {
      const penjualan = await PenjualanOffline.findByPk(penjualanId, {
        attributes: ['id', 'nama_penerima', 'no_hp_penerima', 'tipe', 'faktur', 'tanggal', 'status', 'sumber', 'is_test'],
      });
      if (!penjualan || penjualan.is_test || penjualan.sumber !== sumber) return res.status(404).json({ message: 'Tidak ditemukan' });

      const [items, returs, invoices, suratJalans, suratPengantars] = await Promise.all([
        PenjualanOfflineItem.findAll({
          where: { penjualan_offline_id: penjualanId },
          attributes: ['id', 'qty', 'harga_satuan', 'diskon', 'subtotal'],
        }),
        ReturOffline.findAll({
          where: { penjualan_offline_id: penjualanId },
          attributes: ['penjualan_offline_item_id', 'qty_retur'],
        }),
        Invoice.findAll({
          where: { penjualan_offline_id: penjualanId },
          attributes: ['id', 'nomor_invoice', 'tanggal', 'jatuh_tempo', 'ppn_persen'],
          order: [['tanggal', 'ASC']],
        }),
        SuratJalan.findAll({
          where: { penjualan_offline_id: penjualanId },
          attributes: ['id', 'nomor_surat', 'tanggal'],
          order: [['tanggal', 'ASC']],
        }),
        SuratPengantar.findAll({
          where: { penjualan_offline_id: penjualanId },
          attributes: ['id', 'nomor_sp', 'tanggal'],
          include: [{ model: SuratPengantarSub, as: 'subs', attributes: ['id', 'nomor_sp_sub'] }],
          order: [['tanggal', 'ASC']],
        }),
      ]);

      const returByItemId = {};
      for (const retur of returs) {
        returByItemId[retur.penjualan_offline_item_id] = (returByItemId[retur.penjualan_offline_item_id] || 0) + Number(retur.qty_retur || 0);
      }
      const subtotal = items.reduce((s, i) => s + itemNetSubtotal(i, returByItemId[i.id] || 0), 0);
      const ppnPersen = invoices[0]?.ppn_persen || 0;
      const ppn = subtotal * (ppnPersen / 100);
      const totalNilai = subtotal + ppn;
      const totalQty = items.reduce((s, i) => s + Math.max(0, Number(i.qty || 0) - Number(returByItemId[i.id] || 0)), 0);

      return res.json({
        penjualan: penjualan.toJSON(),
        sumber,
        ringkasan: {
          total_nilai: totalNilai,
          total_qty: totalQty,
          jumlah_sj: suratJalans.length,
          jatuh_tempo: invoices[0]?.jatuh_tempo || null,
        },
        dokumen: {
          invoices: invoices.map(d => ({ id: d.id, nomor: d.nomor_invoice, tanggal: d.tanggal, jatuh_tempo: d.jatuh_tempo, tipe: 'invoice' })),
          suratJalans: suratJalans.map(d => ({ id: d.id, nomor: d.nomor_surat, tanggal: d.tanggal, tipe: 'surat-jalan' })),
          suratPengantars: suratPengantars.map(d => ({
            id: d.id, nomor: d.nomor_sp, tanggal: d.tanggal, tipe: 'sp',
            subs: (d.subs || []).map(s => ({ id: s.id, nomor: s.nomor_sp_sub, tipe: 'sp-sub' })),
          })),
        },
      });
    }

    if (sumber === 'INTERIOR') {
      const penjualan = await PenjualanInterior.findByPk(penjualanId, {
        attributes: ['id', 'nama_customer', 'no_hp', 'tanggal', 'status', 'pakai_ppn', 'ppn_persen', 'biaya_assembly', 'biaya_kirim', 'is_test'],
      });
      if (!penjualan || penjualan.is_test) return res.status(404).json({ message: 'Tidak ditemukan' });

      const [items, proformas, suratJalans, invoices, pembayarans, suratPengantars] = await Promise.all([
        PenjualanInteriorItem.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['qty', 'harga_satuan', 'subtotal', 'sudah_kirim'],
        }),
        ProformaInvoice.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['id', 'nomor_proforma', 'nomor_sub_invoice', 'tanggal', 'jatuh_tempo'],
          order: [['tanggal', 'ASC']],
        }),
        SuratJalanInterior.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['id', 'nomor_surat', 'tanggal'],
          order: [['tanggal', 'ASC']],
        }),
        InvoiceInterior.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['id', 'nomor_invoice', 'tanggal'],
          order: [['tanggal', 'ASC']],
        }),
        PembayaranInterior.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['id', 'tipe', 'jumlah', 'tanggal'],
          order: [['tanggal', 'ASC']],
        }),
        SuratPengantarInterior.findAll({
          where: { penjualan_interior_id: penjualanId },
          attributes: ['id', 'nomor_surat', 'tanggal'],
          order: [['tanggal', 'ASC']],
        }),
      ]);

      const subtotal = items.reduce((s, i) => s + parseFloat(i.subtotal || 0), 0);

      const grandTotal = interiorTotal(penjualan, subtotal, items).total;
      const totalBayar = pembayarans.reduce((s, p) => s + parseFloat(p.jumlah || 0), 0);
      const sisaTagihan = Math.max(0, grandTotal - totalBayar);
      const totalQty = items.reduce((s, i) => s + (i.qty || 0), 0);
      const sudahKirim = items.reduce((s, i) => s + (i.sudah_kirim || 0), 0);

      return res.json({
        penjualan: penjualan.toJSON(),
        sumber: 'INTERIOR',
        ringkasan: {
          grand_total: grandTotal,
          total_bayar: totalBayar,
          sisa_tagihan: sisaTagihan,
          persen_bayar: grandTotal > 0 ? Math.round((totalBayar / grandTotal) * 100) : 0,
          total_qty: totalQty,
          sudah_kirim: sudahKirim,
          persen_kirim: totalQty > 0 ? Math.round((sudahKirim / totalQty) * 100) : 0,
        },
        pembayarans: pembayarans.map(p => ({
          id: p.id, tipe: p.tipe, jumlah: parseFloat(p.jumlah), tanggal: p.tanggal,
        })),
        dokumen: {
          proformas: proformas.filter(d => !d.nomor_sub_invoice).map(d => ({ id: d.id, nomor: d.nomor_proforma, tanggal: d.tanggal, tipe: 'proforma' })),
          subInvoices: proformas.filter(d => !!d.nomor_sub_invoice).map(d => ({ id: d.id, nomor: d.nomor_sub_invoice, tanggal: d.tanggal, jatuh_tempo: d.jatuh_tempo, tipe: 'sub-invoice' })),
          suratJalans: suratJalans.map(d => ({ id: d.id, nomor: d.nomor_surat, tanggal: d.tanggal, tipe: 'surat-jalan-interior' })),
          suratPengantars: suratPengantars.map(d => ({ id: d.id, nomor: d.nomor_surat, tanggal: d.tanggal, tipe: 'sp-interior' })),
          invoices: invoices.map(d => ({ id: d.id, nomor: d.nomor_invoice, tanggal: d.tanggal, tipe: 'invoice-interior' })),
        },
      });
    }

    if (sumber === 'ONLINE') {
      const penjualan = await PenjualanOnline.findByPk(penjualanId, {
        attributes: ['id', 'id_pesanan', 'nama_pelanggan', 'no_hp', 'tanggal', 'status', 'ongkir', 'biaya_lain', 'diskon_order', 'pendapatan_bersih', 'is_test'],
      });
      if (!penjualan || penjualan.is_test) return res.status(404).json({ message: 'Tidak ditemukan' });

      const [items, returs, invoices, suratJalans] = await Promise.all([
        PenjualanOnlineItem.findAll({ where: { penjualan_online_id: penjualanId }, attributes: ['id', 'qty', 'harga_satuan', 'subtotal'] }),
        ReturOnline.findAll({ where: { penjualan_online_id: penjualanId, tipe: 'PENGEMBALIAN_DANA' }, attributes: ['penjualan_online_item_id', 'qty_retur'] }),
        InvoiceOnline.findAll({ where: { penjualan_online_id: penjualanId }, attributes: ['id', 'nomor_invoice', 'tanggal'], order: [['tanggal', 'ASC']] }),
        SuratJalanOnline.findAll({ where: { penjualan_online_id: penjualanId }, attributes: ['id', 'nomor_surat', 'tanggal'], order: [['tanggal', 'ASC']] }),
      ]);
      const returByItemId = returs.reduce((map, retur) => {
        map[retur.penjualan_online_item_id] = (map[retur.penjualan_online_item_id] || 0) + Number(retur.qty_retur || 0);
        return map;
      }, {});
      const subtotal = items.reduce((sum, item) => sum + itemNetSubtotal(item, returByItemId[item.id] || 0), 0);
      const totalNilai = Math.max(0, subtotal + Number(penjualan.ongkir || 0) + Number(penjualan.biaya_lain || 0) - Number(penjualan.diskon_order || 0));
      const totalQty = items.reduce((sum, item) => sum + Math.max(0, Number(item.qty || 0) - Number(returByItemId[item.id] || 0)), 0);
      return res.json({
        penjualan: penjualan.toJSON(),
        sumber: 'ONLINE',
        ringkasan: { total_nilai: totalNilai, total_qty: totalQty, jumlah_sj: suratJalans.length, pendapatan_bersih: penjualan.pendapatan_bersih },
        dokumen: {
          invoices: invoices.map(d => ({ id: d.id, nomor: d.nomor_invoice, tanggal: d.tanggal, tipe: 'invoice-online' })),
          suratJalans: suratJalans.map(d => ({ id: d.id, nomor: d.nomor_surat, tanggal: d.tanggal, tipe: 'surat-jalan-online' })),
        },
      });
    }

    return res.status(400).json({ message: 'Sumber tidak valid. Gunakan OFFLINE, INTERIOR, atau ONLINE.' });
  } catch (err) {
    console.error('[GET /api/public/surat/:sumber/:id]', err.message);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

module.exports = router;
