const { Op } = require('sequelize');
const { invoiceCosts } = require('./interiorCosts');
const { interiorItemAmounts, interiorGoodsAmounts } = require('./interiorVat');
const money = v => Math.round(Number(v || 0));
const customerKey = name => String(name || 'Tanpa Nama').trim().toLowerCase().replace(/\s+/g, ' ');

function createInteriorFinance({ SuratJalanInterior, SuratJalanInteriorItem, PenjualanInteriorItem, InvoiceInterior }) {
  const { shipmentIds, validateShipments, validateShipmentQuantities, fail } = require('./documentGuards');

  async function prepareInvoiceAmounts(invoices) {
    const context = new Map(invoices.filter(row => !row._ledgerAmount).map(row => [Number(row.id) || row, row]));
    const parents = new Map(invoices.filter(row => row.penjualan).map(row => [Number(row.penjualan_interior_id || row.penjualan.id), row.penjualan]));
    const costProjects = [...parents].filter(([, sale]) => Number(sale.biaya_assembly || 0) || Number(sale.biaya_kirim || 0)).map(([id]) => id);
    // Cost shares are fixed by issuance id, not the current report cutoff/date.
    if (InvoiceInterior && costProjects.length) {
      const siblings = await InvoiceInterior.findAll({ where: { penjualan_interior_id: { [Op.in]: costProjects } },
        attributes: ['id', 'penjualan_interior_id', 'surat_jalan_ids', 'surat_jalan_interior_id', 'tanggal'] });
      for (const row of siblings) if (!context.has(Number(row.id))) context.set(Number(row.id), { ...(row.toJSON ? row.toJSON() : row), penjualan: parents.get(Number(row.penjualan_interior_id)) });
    }
    const ids = [...new Set([...context.values()].flatMap(shipmentIds))];
    const shipments = new Map();
    for (let offset = 0; offset < ids.length; offset += 500) {
      const rows = await SuratJalanInterior.findAll({ where: { id: { [Op.in]: ids.slice(offset, offset + 500) } },
        include: [{ model: SuratJalanInteriorItem, as: 'items', include: [{ model: PenjualanInteriorItem, as: 'item' }] }] });
      for (const row of rows) shipments.set(Number(row.id), row);
    }
    const amounts = new Map(), cumulative = new Map(), allocated = new Map(), claimed = new Map(), testBilledQty = new Map();
    const ordered = [...context.entries()].sort((a, b) => Number(a[1].id || 0) - Number(b[1].id || 0));
    for (const [key, inv] of ordered) {
      const saleId = Number(inv.penjualan_interior_id || inv.penjualan?.id), references = shipmentIds(inv);
      validateShipments(references, [...shipments.values()], saleId);
      for (const id of references) {
        const claim = saleId + ':' + id;
        if (claimed.has(claim)) throw fail('Surat Jalan dipakai pada lebih dari satu invoice. Periksa dokumen.', 422);
        claimed.set(claim, true);
      }
      const isTestSale = Number(inv.penjualan?.is_test) === 1;
      const shippedItems = references.length ? references.flatMap(id => shipments.get(id).items) : [];
      const goods = shippedItems.length ? shippedItems.reduce((sum, row) => {
        let quantity = Number(row.qty_kirim || 0);
        if (isTestSale) {
          const itemId = Number(row.item?.id);
          const key = `${saleId}:${itemId}`;
          const billed = testBilledQty.get(key) || 0;
          const ordered = Math.max(0, Number(row.item?.qty || 0));
          quantity = Math.min(quantity, Math.max(0, ordered - billed));
          testBilledQty.set(key, billed + quantity);
        }
        const value = interiorItemAmounts(row.item, inv.penjualan, quantity);
        return { subtotal: sum.subtotal + value.subtotal, total: sum.total + value.total };
      }, { subtotal: 0, total: 0 }) : interiorGoodsAmounts(inv.penjualan?.items || [], inv.penjualan);
      const goodsBase = Number(goods.subtotal);
      const subtotal = money(goodsBase), total = money(goods.total), previous = cumulative.get(saleId) || 0;
      const before = allocated.get(saleId) || { biaya_assembly: 0, biaya_kirim: 0 };
      const after = invoiceCosts(inv.penjualan, previous + goodsBase);
      const costs = { biaya_assembly: after.biaya_assembly - before.biaya_assembly, biaya_kirim: after.biaya_kirim - before.biaya_kirim };
      costs.total = costs.biaya_assembly + costs.biaya_kirim;
      cumulative.set(saleId, previous + goodsBase);
      allocated.set(saleId, after);
      amounts.set(key, { subtotal: subtotal + costs.total, ppn: total - subtotal, total: total + costs.total, costs });
    }
    const productionShipments = [...shipments.values()].filter(shipment => {
      const saleId = Number(shipment.penjualan_interior_id || shipment.items?.[0]?.item?.penjualan_interior_id);
      return Number(parents.get(saleId)?.is_test) !== 1;
    });
    validateShipmentQuantities(productionShipments);
    return inv => inv._ledgerAmount || amounts.get(Number(inv.id) || inv);
  }

  async function invoiceInteriorAmount(inv) {
    if (inv._ledgerAmount) return inv._ledgerAmount;
    return (await prepareInvoiceAmounts([inv]))(inv);
  }

  async function buildInteriorAdvanceState(interiorInvoices, interiorPayments) {
    const byPenjualan = new Map();
    const ensure = (id, penjualan) => {
      if (!byPenjualan.has(id)) byPenjualan.set(id, { penjualan, invoices: [], payments: [] });
      const row = byPenjualan.get(id);
      if (!row.penjualan && penjualan) row.penjualan = penjualan;
      return row;
    };

    for (const inv of interiorInvoices || []) {
      const id = Number(inv.penjualan_interior_id || inv.penjualan?.id);
      if (!id) continue;
      const amount = await invoiceInteriorAmount(inv);
      ensure(id, inv.penjualan).invoices.push({ inv, amount });
    }

    for (const p of interiorPayments || []) {
      const id = Number(p.penjualan_interior_id || p.penjualan?.id);
      if (!id) continue;
      ensure(id, p.penjualan).payments.push(p);
    }

    const normalPaymentAmounts = new Map();
    const usageByInvoice = new Map();
    const history = [];
    const rekapMap = new Map();

    for (const [penjualanId, row] of byPenjualan.entries()) {
      row.invoices.sort((a, b) => String(a.inv.tanggal).localeCompare(String(b.inv.tanggal)) || Number(a.inv.id) - Number(b.inv.id));
      row.payments.sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)) || Number(a.id) - Number(b.id));

      const penjualan = row.penjualan || row.payments[0]?.penjualan || row.invoices[0]?.inv?.penjualan;
      const customer = penjualan?.nama_customer || 'Tanpa Nama';
      const key = `INTERIOR-UM-${penjualanId}`;
      const rekap = {
        key,
        penjualan_interior_id: penjualanId,
        customer_key: customerKey(customer),
        nama_customer: customer,
        no_po: penjualan?.no_po || '',
        faktur: penjualan?.faktur || 'NON_FAKTUR',
        uang_muka_masuk: 0,
        uang_muka_terpakai: 0,
        sisa_uang_muka: 0,
        jumlah_transaksi: 0,
        detail_url: `/dashboard/penjualan/interior/${penjualanId}`,
      };

      let remaining = 0;
      let outstanding = 0;
      const events = [
        ...row.invoices.map(value => ({ type: 'INVOICE', date: value.inv.tanggal, id: Number(value.inv.id), value })),
        ...row.payments.map(value => ({ type: 'PAYMENT', date: value.tanggal, id: Number(value.id), value })),
      ].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.type === b.type ? a.id - b.id : a.type === 'INVOICE' ? -1 : 1));

      for (const event of events) {
        if (event.type === 'INVOICE') {
          const { inv, amount } = event.value;
          const invoiceTotal = money(amount.total);
          const used = Math.min(remaining, invoiceTotal);
          remaining = money(remaining - used);
          outstanding = money(outstanding + invoiceTotal - used);
          if (used <= 0) continue;
          usageByInvoice.set(inv.ledgerKey ?? Number(inv.id), used);
          rekap.uang_muka_terpakai += used;
          rekap.jumlah_transaksi += 1;
          history.push({
            id: `UM-TERPAKAI-${inv.ledgerKey ?? inv.id}`, key, penjualan_interior_id: penjualanId,
            tanggal: inv.tanggal, jenis: 'UANG_MUKA_TERPAKAI', referensi: inv.nomor_invoice,
            nama_customer: customer, no_po: rekap.no_po, faktur: rekap.faktur,
            keterangan: `Uang muka dipakai untuk Invoice Interior ${inv.nomor_invoice}`,
            masuk: 0, terpakai: used, sisa: remaining, bukti_endpoint: null, detail_url: rekap.detail_url,
          });
        } else {
          const pay = event.value;
          const amount = money(pay.jumlah);
          if (amount <= 0) continue;
          const normalAmount = Math.min(outstanding, amount);
          normalPaymentAmounts.set(Number(pay.id), normalAmount);
          outstanding = money(outstanding - normalAmount);
          const advanceAmount = money(amount - normalAmount);
          if (advanceAmount <= 0) continue;
          remaining = money(remaining + advanceAmount);
          rekap.uang_muka_masuk += advanceAmount;
          rekap.jumlah_transaksi += 1;
          history.push({
            id: `UM-MASUK-${pay.id}`, key, penjualan_interior_id: penjualanId,
            tanggal: pay.tanggal, jenis: 'UANG_MUKA_MASUK', referensi: pay.tipe,
            nama_customer: customer, no_po: rekap.no_po, faktur: rekap.faktur,
            keterangan: `Uang muka Interior ${pay.tipe}${pay.catatan ? ` - ${pay.catatan}` : ''}`,
            masuk: advanceAmount, terpakai: 0, sisa: remaining,
            bukti_endpoint: pay.bukti_bayar ? `/penjualan-interior/${penjualanId}/pembayaran/${pay.id}/bukti` : null,
            detail_url: rekap.detail_url,
          });
        }
      }

      if (rekap.uang_muka_masuk <= 0 && rekap.uang_muka_terpakai <= 0) continue;

      rekap.uang_muka_masuk = money(rekap.uang_muka_masuk);
      rekap.uang_muka_terpakai = money(rekap.uang_muka_terpakai);
      rekap.sisa_uang_muka = money(rekap.uang_muka_masuk - rekap.uang_muka_terpakai);
      rekap.status = rekap.sisa_uang_muka <= 0 ? 'HABIS_TERPAKAI' : rekap.uang_muka_terpakai > 0 ? 'TERPAKAI_SEBAGIAN' : 'BELUM_TERPAKAI';
      rekapMap.set(key, rekap);
    }

    history.sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
    return { normalPaymentAmounts, usageByInvoice, history, rekapRows: [...rekapMap.values()] };
  }


  return { invoiceInteriorAmount, prepareInvoiceAmounts, buildInteriorAdvanceState };
}
module.exports = { createInteriorFinance };
