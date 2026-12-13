import { useState } from 'react';
import { Calendar } from 'lucide-react';

interface EventImageProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
}

/**
 * Resilient image component adhering to the Zero-Broken-Image policy.
 * Displays a calm architectural gradient fallback if an image fails to load.
 */
export function EventImage({ src, alt, title, className = '' }: EventImageProps) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-200 text-slate-600 p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Calendar className="w-8 h-8 text-blue-700/70 mb-2" />
        {title && <span className="text-xs font-medium text-slate-600 line-clamp-2">{title}</span>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
