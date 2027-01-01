import React, { useRef } from 'react';

const LENGTH = 6;
export const EMPTY_CODE = Array(LENGTH).fill('');

// Six one-digit boxes. digits: an array of 6 strings, '' for an empty box.
// Pasting or autofilling the whole code fills every box.
export default function CodeBoxes({ id, digits, onChange, labelledBy }) {
  const boxes = useRef([]);
  const focus = (i) => boxes.current[Math.max(0, Math.min(i, LENGTH - 1))]?.focus();

  // Puts the typed or pasted digits in, starting at box i
  const fill = (i, text) => {
    const start = text.length >= LENGTH ? 0 : i;
    const next = [...digits];
    [...text].slice(0, LENGTH - start).forEach((digit, k) => { next[start + k] = digit; });
    onChange(next);
    focus(start + text.length);
  };

  const clear = (i) => onChange(digits.map((digit, k) => (k === i ? '' : digit)));

  const handleChange = (i, value) => {
    let text = value.replace(/\D/g, '');
    if (!text) { if (!value) clear(i); return; }
    // A digit typed next to the one already in the box replaces it
    if (text.length === 2 && digits[i]) text = text.replace(digits[i], '');
    fill(i, text);
  };

  const handleKeyDown = (i, e) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) { e.preventDefault(); clear(i - 1); focus(i - 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); focus(i - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); focus(i + 1); }
  };

  const handlePaste = (i, e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text').replace(/\D/g, '');
    if (text) fill(i, text);
  };

  return (
    <div className="code-boxes" role="group" aria-labelledby={labelledBy}>
      {digits.map((digit, i) => (
        <input key={i} id={i === 0 ? id : undefined} ref={el => { boxes.current[i] = el; }}
          className={digit ? 'filled' : ''} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1} of ${LENGTH}`} autoFocus={i === 0} value={digit}
          onChange={e => handleChange(i, e.target.value)} onKeyDown={e => handleKeyDown(i, e)}
          onPaste={e => handlePaste(i, e)} onFocus={e => e.target.select()} />
      ))}
    </div>
  );
}
