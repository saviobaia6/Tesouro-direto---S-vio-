interface BrandLogoProps {
  variant?: "horizontal" | "compact" | "monochrome";
  showSubtitle?: boolean;
  className?: string;
}

export function BrandLogo({
  variant = "horizontal",
  showSubtitle = false,
  className = "",
}: BrandLogoProps) {
  const isMono = variant === "monochrome";
  const strokeMain = isMono ? "currentColor" : "#10B981";
  const strokeInner = isMono ? "currentColor" : "#F8FAFC";
  const hexFill = isMono ? "none" : "#1E293B";
  const accentColor = isMono ? "currentColor" : "#F59E0B";

  if (variant === "compact") {
    return (
      <div className={`inline-flex items-center gap-2.5 ${className}`}>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          className="h-9 w-9 shrink-0"
          role="img"
          aria-label="Sávio CDI"
        >
          <rect width="64" height="64" rx="14" fill="#0B1120" stroke="#334155" strokeWidth="1.5" />
          <path
            d="M32 9 L12 20.5 L12 43.5 L32 55 L52 43.5 L52 20.5 L32 9Z"
            fill={hexFill}
            stroke={strokeMain}
            strokeWidth="3"
          />
          <path
            d="M41 22 L24 22 L21 30 L41 35 L38 43 L22 43"
            fill="none"
            stroke={strokeInner}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="leading-none">
          <div className="font-['Plus_Jakarta_Sans'] text-sm font-extrabold tracking-wider text-[#F8FAFC] whitespace-nowrap">
            SÁVIO <span className="text-[#10B981]">CDI</span>
          </div>
          {showSubtitle && (
            <div className="mt-1 text-xs font-medium tracking-wide text-[#94A3B8]">
              Tesouro & Renda Fixa
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 72 72"
        className="h-11 w-11 shrink-0"
        role="img"
        aria-labelledby="brand-svg-title"
      >
        <title id="brand-svg-title">Logo Sávio CDI</title>
        <rect
          width="72"
          height="72"
          rx="16"
          fill={isMono ? "none" : "#0B1120"}
          stroke={isMono ? "currentColor" : "#334155"}
          strokeWidth="2"
        />
        <path
          d="M36 10 L13 23.5 L13 48.5 L36 62 L59 48.5 L59 23.5 L36 10Z"
          fill={hexFill}
          stroke={strokeMain}
          strokeWidth="3.2"
        />
        <path
          d="M46 25 L27 25 L23.5 34 L45.5 39.5 L42.5 48.5 L23.5 48.5"
          fill="none"
          stroke={strokeInner}
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M47 18 L55 13 M55 13 L55 20 M55 13 L48 13"
          fill="none"
          stroke={accentColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="min-w-0 leading-tight">
        <div
          className={`font-['Plus_Jakarta_Sans'] text-base font-extrabold tracking-wider whitespace-nowrap ${
            isMono ? "text-current" : "text-[#F8FAFC]"
          }`}
        >
          SÁVIO <span className={isMono ? "text-current" : "text-[#10B981]"}>CDI</span>
        </div>
        <div
          className={`mt-0.5 text-xs font-medium tracking-wide ${
            isMono ? "text-current opacity-80" : "text-[#94A3B8]"
          }`}
        >
          {showSubtitle ? "Plataforma Inteligente de Investimentos" : "Tesouro Direto & Renda Fixa"}
        </div>
      </div>
    </div>
  );
}
