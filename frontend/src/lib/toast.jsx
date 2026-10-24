import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { subscribeToToasts } from './toastEvents';

export function ToastViewport() {
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let nextId = 0;
    let dismissTimer;
    const showToast = (nextToast) => {
      window.clearTimeout(dismissTimer);
      nextId += 1;
      setToast({ ...nextToast, id: nextId });
      dismissTimer = window.setTimeout(() => setToast(null), 2000);
    };
    const unsubscribe = subscribeToToasts(showToast);
    return () => {
      window.clearTimeout(dismissTimer);
      unsubscribe();
    };
  }, []);

  if (!toast) return null;

  const isError = toast.type === 'error';
  const Icon = isError ? CircleAlert : CircleCheck;
  return <div className="pointer-events-none fixed right-4 top-4 z-[10000] w-[min(460px,calc(100vw-2rem))] sm:right-6 sm:top-6" aria-live={isError ? 'assertive' : 'polite'}>
    <div key={toast.id} role={isError ? 'alert' : 'status'} className={`pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl px-5 py-4 text-white shadow-[0_16px_45px_rgba(15,23,42,0.28)] animate-toast-in ${isError ? 'bg-gradient-to-r from-rose-600 to-rose-800' : 'bg-gradient-to-r from-blue-600 to-blue-800'}`}>
      <Icon size={21} className="mt-0.5 shrink-0" />
      <p className="flex-1 text-sm font-bold leading-6">{toast.message}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)} className="shrink-0 rounded-md p-0.5 text-white/80 hover:bg-white/15 hover:text-white"><X size={19} /></button>
      <span className="absolute bottom-0 left-0 h-1 w-full origin-left animate-toast-progress bg-white/40" />
    </div>
  </div>;
}
