import { useState } from 'react';

export default function BookIllustration({ src, alt, caption, className = '' }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        This textbook illustration is unavailable. Re-upload the textbook to restore it.
      </p>
    );
  }

  return (
    <figure className="mt-3">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className={className}
      />
      <figcaption className="mt-1 text-[10px] text-slate-500">{caption}</figcaption>
    </figure>
  );
}
