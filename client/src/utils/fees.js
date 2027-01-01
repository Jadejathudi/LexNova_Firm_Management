import { useEffect, useState } from 'react';
import { api } from './api';

export const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// { enabled, consultation_fee, urgent_fee }, or null until loaded
export function useFees() {
  const [fees, setFees] = useState(null);
  useEffect(() => { api.getFees().then(setFees).catch(() => {}); }, []);
  return fees;
}
