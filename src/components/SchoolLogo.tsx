import { useState } from 'react';

interface SchoolLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SchoolLogoProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-12 h-12',
  lg: 'w-16 h-16',
};

export function SchoolLogo({ size = 'md', className = '' }: SchoolLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const sizeClass = SIZE_CLASSES[size];

  if (imgFailed) {
    return (
      <div
        aria-label="SMPN 4 Logo"
        className={`${sizeClass} rounded-lg bg-blue-900 text-amber-300 border border-amber-400/60 flex items-center justify-center shrink-0 font-display font-bold text-[10px] tracking-tight ${className}`}
      >
        SMPN 4
      </div>
    );
  }

  return (
    <img
      src="/assets/aistudio/Logo_sniper_hitam__2__1dd85f5d.png"
      alt="SMP Negeri 4 Jember Logo"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${sizeClass} rounded-lg object-contain bg-white shrink-0 ${className}`}
    />
  );
}
