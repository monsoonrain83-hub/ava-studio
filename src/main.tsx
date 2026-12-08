import {lazy, Suspense, useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LocalStudio} from './components/LocalStudio';
import './index.css';
import './local-studio.css';
import './metstat-workspace.css';

const publicOnly = import.meta.env.VITE_AVA_STATIC === '1';
const FullLocalApp = import.meta.env.VITE_AVA_FULL_LOCAL==='1' ? lazy(()=>import('./App.tsx')) : null;
const AdminApp = publicOnly ? null : lazy(() => import('./App.tsx'));

function StudioEntry() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    if (publicOnly) return;
    const abort = new AbortController();
    fetch('/api/session', {credentials:'same-origin',cache:'no-store',signal:abort.signal,redirect:'error'})
      .then(async r => {
        if (!r.ok || !/^application\/json(?:;|$)/i.test(r.headers.get('content-type') || '')) return;
        const data: unknown = await r.json();
        if (data && typeof data === 'object' && 'role' in data && data.role === 'admin'
            && 'cloudVoice' in data && typeof data.cloudVoice === 'boolean') setAdmin(data.cloudVoice);
      })
      .catch(() => {});
    return () => abort.abort();
  }, []);
  if (FullLocalApp) return <Suspense fallback={<p role="status" dir="rtl">در حال بازکردن آوا استودیو…</p>}><FullLocalApp /></Suspense>;
  if (AdminApp && admin !== null && advanced) return <>
    <div className="ava-admin-return" dir="rtl"><button onClick={() => setAdvanced(false)}>بازگشت به ساخت صدای فارسی روی دستگاه</button></div>
    <Suspense fallback={<p role="status" dir="rtl">در حال باز کردن استودیوی کامل…</p>}><AdminApp /></Suspense>
  </>;
  return <LocalStudio openAdmin={AdminApp && admin !== null ? () => setAdvanced(true) : undefined} cloudVoice={admin === true} />;
}

createRoot(document.getElementById('root')!).render(<StudioEntry />);
