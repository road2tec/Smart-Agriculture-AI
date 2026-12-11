// <img> for API resources that need the Authorization header.
import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { api } from '../lib/api.js';

export default function AuthImage({ path, alt, className }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    setFailed(false);
    api.blob(path).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  if (failed) return <div className={`muted grid place-items-center bg-slate-100 dark:bg-white/5 ${className}`}><ImageOff className="size-5" /></div>;
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`animate-pulse bg-slate-200 dark:bg-white/10 ${className}`} />;
}
