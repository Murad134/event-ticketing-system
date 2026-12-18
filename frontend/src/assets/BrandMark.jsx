export function BrandMark({ className = 'w-7 h-7' }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="6" width="32" height="24" rx="4" fill="#141311" />
      <circle cx="2" cy="18" r="3.5" fill="#F6F3EC" />
      <circle cx="34" cy="18" r="3.5" fill="#F6F3EC" />
      <path d="M12 10V26" stroke="#C84B31" strokeWidth="1.5" strokeDasharray="3 2" />
      <circle cx="23" cy="18" r="4.5" stroke="#FFFDF9" strokeWidth="1.75" />
      <circle cx="23" cy="18" r="1.5" fill="#C84B31" />
    </svg>
  );
}
