const { financeDateRangeError } = require('./financeDateRange');

function interiorInvoicePeriod({ from, to } = {}, now = new Date()) {
  const error = financeDateRangeError({ from, to });
  if (error) return { error };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
  const end = to || today;
  const start = from || `${end.slice(0, 7)}-01`;
  return { from: start, to: end, error: financeDateRangeError({ from: start, to: end }) };
}

module.exports = { interiorInvoicePeriod };
