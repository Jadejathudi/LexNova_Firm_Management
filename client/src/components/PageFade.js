import React, { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

// Fades each new page in. Opacity only: a transform here would unpin the fixed and sticky bars.
export default function PageFade({ children }) {
  const { pathname } = useLocation();
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ref.current.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  }, [pathname]);
  return <div ref={ref}>{children}</div>;
}
