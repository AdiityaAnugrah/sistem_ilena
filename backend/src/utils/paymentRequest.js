const { fail } = require('./documentGuards');

function paymentKey(req) {
  const key = String(req.get?.('Idempotency-Key') || req.body.request_key || '').trim();
  if (key && !/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw fail('Referensi request pembayaran tidak valid', 400);
  return key || null;
}

async function replayPayment(Model, where, key, values, transaction) {
  if (!key) return null;
  const previous = await Model.findOne({ where: { ...where, request_key: key }, transaction });
  if (!previous) return null;
  const same = Object.entries(values).every(([field, value]) => field === 'jumlah'
    ? Number(previous[field]) === Number(value) : String(previous[field] || '') === String(value || ''));
  if (!same) throw fail('Referensi request sudah dipakai untuk pembayaran berbeda', 409);
  return previous;
}

module.exports = { paymentKey, replayPayment };
