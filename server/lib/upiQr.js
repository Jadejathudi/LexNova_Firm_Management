const qrcode = require('qrcode-generator');

// An image of a UPI QR code with the amount filled in. Today's pages draw their own; pages opened before
// that can only show an image.
function upiQr({ payee_name, upi_id }, amount, note) {
  const params = { pa: upi_id, pn: payee_name, am: Number(amount).toFixed(2), cu: 'INR', tn: note };
  const qr = qrcode(0, 'M');
  qr.addData(`upi://pay?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`);
  qr.make();
  return qr.createDataURL(6, 24);
}

module.exports = { upiQr };
