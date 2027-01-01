import React, { useState } from 'react';
import { api } from '../utils/api';

export default function InvoicePdfButton({ invoiceId, number, style }) {
  const [state, setState] = useState('');
  const download = async () => {
    setState('busy');
    try {
      await api.downloadInvoice(invoiceId, number);
      setState('');
    } catch { setState('failed'); }
  };
  return (
    <button type="button" className="btn btn-line btn-sm" style={style} onClick={download} disabled={state === 'busy'}>
      {state === 'busy' ? 'Preparing…' : state === 'failed' ? 'Failed, try again' : 'Download PDF'}
    </button>
  );
}
