import React from 'react';

// Marks content that is not real case data or live analysis
export default function SampleNotice({ label, children }) {
  return (
    <div role="note" style={{ background: '#FAF0DF', border: '1px solid rgba(176,127,42,.35)', borderRadius: 10, padding: '12px 16px', marginBottom: 24, display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <span style={{ background: '#7A5A1A', color: '#fff', borderRadius: 20, padding: '3px 12px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</span>
      <p style={{ flex: '1 1 260px', fontSize: 13, color: '#7A5A1A', lineHeight: 1.6, margin: 0 }}>{children}</p>
    </div>
  );
}
