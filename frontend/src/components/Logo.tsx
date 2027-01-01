/** The KashiShop mark: a shop awning over a rising sun. */
export function Mark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="mark">
      <rect width="64" height="64" rx="16" fill="var(--sea, #4f46e5)" />
      <path d="M14 27 19 15h26l5 12a6 6 0 0 1-12 0 6 6 0 0 1-12 0 6 6 0 0 1-12 0Z" fill="#fff" />
      <path d="M18 36v13a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V36" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      <path d="M25 51a7 7 0 0 1 14 0Z" fill="#fbbf24" />
    </svg>
  );
}

/** The platform's mark and name, or a white-label brand's own logo and name. */
export const Logo = ({ size = 34, light, brand }: { size?: number; light?: boolean; brand?: { name: string; logo: string | null } | null }) => {
  const own = brand && brand.name !== "KashiShop";
  return (
    <span className={`logo ${light ? "light" : ""}`}>
      {brand?.logo ? <img className="brand-logo" src={brand.logo} alt="" /> : <Mark size={size} />}
      <span>{own ? brand.name : <>Kashi<b>Shop</b></>}</span>
    </span>
  );
};
