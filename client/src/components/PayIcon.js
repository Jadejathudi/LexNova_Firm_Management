import React, { useRef, useState } from 'react';
import { api } from '../utils/api';
import Icon from './Icon';
import { CopyRow, QrCode, upiLink, isPhone } from './UpiPay';

// The firm's QR code and mobile number, for everyone signed in. Display only: nothing paid here is
// recorded in ClearCase, so bookings and invoices are still paid on their own pages.
export default function PayIcon() {
  const dialog = useRef(null);
  const [payTo, setPayTo] = useState(undefined); // undefined until loaded, null while UPI is off
  const [failed, setFailed] = useState(false);
  const [badImage, setBadImage] = useState(false);

  const open = () => {
    dialog.current.showModal();
    setFailed(false);
    setBadImage(false);
    api.getPayTo().then((d) => setPayTo(d.pay_to)).catch(() => setFailed(true)); // every time, in case it was changed
  };
  const close = () => dialog.current.close();
  const uploaded = payTo?.qr_image && !badImage ? payTo.qr_image : null;

  return (
    <>
      <button type="button" className="notif-badge pay-icon" title="Pay by UPI" aria-label="Pay by UPI" aria-haspopup="dialog" onClick={open}><Icon e="💳" /></button>
      {/* A press on the dialog itself, not on what is inside it, is a press outside the box */}
      <dialog ref={dialog} className="pay-dialog" aria-labelledby="pay-dialog-title" onClick={(e) => { if (e.target === dialog.current) close(); }}>
        <div className="pay-dialog-body">
          <div className="pay-dialog-head">
            <h2 id="pay-dialog-title">Pay by UPI</h2>
            <button type="button" className="pay-dialog-close" onClick={close} aria-label="Close">✕</button>
          </div>
          {payTo === undefined && !failed && <p className="ui-muted">Loading…</p>}
          {failed && payTo === undefined && <p role="alert" style={{ color: 'var(--danger)' }}>We could not load the payment details. Please close this and try again.</p>}
          {payTo === null && <p className="ui-muted">UPI payments are not available right now. Please contact us to pay.</p>}
          {payTo && (
            <>
              <p className="pay-dialog-name">{payTo.payee_name}</p>
              {uploaded
                ? <img src={uploaded} onError={() => setBadImage(true)} alt={`UPI QR code for ${payTo.payee_name}`} className="pay-qr" />
                : payTo.upi_id && <QrCode value={upiLink(payTo)} label={`UPI QR code to pay ${payTo.payee_name}`} />}
              {payTo.upi_id && isPhone && <a className="btn btn-primary btn-full" href={upiLink(payTo)} style={{ marginBottom: 10 }}>Open my UPI app</a>}
              {payTo.mobile && <CopyRow label="Mobile number" value={payTo.mobile} />}
              {payTo.upi_id && <CopyRow label="UPI ID" value={payTo.upi_id} />}
              <p className="ui-muted" style={{ margin: '14px 0 0' }}>Paying for a consultation, Urgent Help or an invoice? Please pay from its own page, so we can match your payment to it.</p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
