import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const CHECK_MS = 60000; // at most one check a minute
const TRIED = 'clearcase_version_tried';
const SCRIPT = /\/static\/index-[\w-]+\.js/; // its name changes with every release

// A tab left open across a release keeps running the old pages, which may not understand the new server.
// This notices a release and loads it the next time the person opens another page, so nothing they are
// typing is lost.
export default function useNewVersion() {
  const { pathname } = useLocation();
  const newest = useRef(null);
  const checkedAt = useRef(Date.now());
  const firstPage = useRef(pathname);

  useEffect(() => {
    const running = [...document.scripts].map((s) => SCRIPT.exec(s.src)?.[0]).find(Boolean);
    if (!running) return undefined; // the development server updates pages itself
    const check = async () => {
      if (document.hidden || Date.now() - checkedAt.current < CHECK_MS) return;
      checkedAt.current = Date.now();
      try {
        const res = await fetch('/index.html', { cache: 'no-store' });
        const live = res.ok && SCRIPT.exec(await res.text())?.[0];
        newest.current = live && live !== running ? live : null;
      } catch { /* offline: try again later */ }
    };
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);

  useEffect(() => {
    if (pathname === firstPage.current) return;
    firstPage.current = null;
    // Once per release, so a page that cannot be updated never reloads again and again
    if (!newest.current || sessionStorage.getItem(TRIED) === newest.current) return;
    sessionStorage.setItem(TRIED, newest.current);
    window.location.reload();
  }, [pathname]);
}
