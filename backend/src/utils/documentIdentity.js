function isNonFaktur(penjualan) {
  const status = String(penjualan?.faktur || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return status === 'NON_FAKTUR' || status === 'NF';
}

function documentNumber(nomor, penjualan) {
  if (!isNonFaktur(penjualan) || typeof nomor !== 'string') return nomor;
  return nomor.split('/').filter(part => !/^(CBM|ILENA)$/i.test(part.trim())).join('/');
}

// Keep stored references intact: only the rendering copy loses the tax identity.
function documentPresentation(data) {
  if (!isNonFaktur(data.penjualan)) return data;
  const copy = { ...data, penjualan: { ...data.penjualan,
    no_npwp: null, nama_npwp: null, nama_pt_npwp: null,
  } };
  for (const field of ['nomor_invoice', 'nomor_proforma', 'nomor_sub_invoice']) {
    if (field in copy) copy[field] = documentNumber(copy[field], copy.penjualan);
  }
  return copy;
}

module.exports = { isNonFaktur, documentNumber, documentPresentation };
