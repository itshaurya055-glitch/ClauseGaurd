import React from 'react';

export function OpenClauseIcon({ size = 32, className = '' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-label="OpenClause"
    >
      <rect width="64" height="64" rx="14" fill="#133C2D" />
      <rect x="14" y="10" width="30" height="40" rx="3" fill="#F9F8F4" />
      <rect x="17" y="13" width="24" height="10" rx="1.5" fill="#E8EFEA" stroke="#133C2D" strokeWidth="0.75" strokeOpacity="0.25" />
      <circle cx="29" cy="18" r="3.2" fill="#133C2D" fillOpacity="0.18" stroke="#133C2D" strokeWidth="1" />
      <circle cx="29" cy="18" r="1.2" fill="#133C2D" />
      <line x1="18" y1="28" x2="40" y2="28" stroke="#133C2D" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.25" />
      <line x1="18" y1="33" x2="36" y2="33" stroke="#133C2D" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.25" />
      <rect x="17" y="37" width="24" height="5" rx="1.5" fill="#F6D8D6" />
      <line x1="19" y1="39.5" x2="35" y2="39.5" stroke="#B4433E" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="18" y1="45.5" x2="29" y2="45.5" stroke="#133C2D" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.25" />
      <circle cx="42" cy="40" r="8.5" fill="#F9F8F4" fillOpacity="0.9" stroke="#133C2D" strokeWidth="2.5" />
      <line x1="38" y1="40" x2="45" y2="40" stroke="#B4433E" strokeWidth="2" strokeLinecap="round" />
      <line x1="48.2" y1="46.2" x2="54.5" y2="52.5" stroke="#E8EFEA" strokeWidth="4" strokeLinecap="round" />
      <line x1="48.2" y1="46.2" x2="54.5" y2="52.5" stroke="#133C2D" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export default OpenClauseIcon;
