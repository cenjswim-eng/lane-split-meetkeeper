import { useId } from "react";
import { cn } from "@/lib/utils";

interface SwimLaneMarkProps {
  size?: number;
  className?: string;
}

/**
 * Emblema geométrico original de Swim Lane Coach:
 * Dos carriles hidrodinámicos simétricos que forman la "S" con balizas de cronometraje.
 */
export function SwimLaneMark({ size = 34, className }: SwimLaneMarkProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `slc-bg-${uid}`;
  const glowId = `slc-glow-${uid}`;
  const rimId = `slc-rim-${uid}`;
  const topLaneId = `slc-top-${uid}`;
  const botLaneId = `slc-bot-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={cn(
        "shrink-0 drop-shadow-[0_4px_14px_rgba(29,114,255,0.32)] transition-transform duration-200",
        className,
      )}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0D2847" />
          <stop offset="52%" stopColor="#07182E" />
          <stop offset="100%" stopColor="#040D1B" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="22%" r="62%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
          <stop offset="58%" stopColor="#1D72FF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#040D1B" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimId} x1="2" y1="2" x2="62" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.72" />
          <stop offset="45%" stopColor="#1D72FF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={topLaneId} x1="14" y1="12" x2="50" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="55%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
        <linearGradient id={botLaneId} x1="14" y1="52" x2="50" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="48%" stopColor="#1D72FF" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${glowId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke={`url(#${rimId})`}
        strokeWidth="1.5"
      />

      <line
        x1="10"
        y1="32"
        x2="54"
        y2="32"
        stroke="#38BDF8"
        strokeOpacity="0.16"
        strokeWidth="1"
        strokeDasharray="2.5 3.5"
        strokeLinecap="round"
      />

      <path
        d="M50 12.5H27.5C19.2 12.5 14.5 17.4 14.5 23C14.5 28 18.3 30.2 24.5 30.2H38L41.5 24.2H26.8C23.6 24.2 22 23.1 22 21.4C22 19.6 23.6 18.6 26.8 18.6H46.2L50 12.5Z"
        fill={`url(#${topLaneId})`}
      />
      <path
        d="M14 51.5H36.5C44.8 51.5 49.5 46.6 49.5 41C49.5 36 45.7 33.8 39.5 33.8H26L22.5 39.8H37.2C40.4 39.8 42 40.9 42 42.6C42 44.4 40.4 45.4 37.2 45.4H17.8L14 51.5Z"
        fill={`url(#${botLaneId})`}
      />

      <circle cx="48.5" cy="24.2" r="2.6" fill="#7DD3FC" />
      <circle cx="15.5" cy="39.8" r="2.6" fill="#38BDF8" />
    </svg>
  );
}

interface SwimLaneLogoProps {
  size?: number;
  subtitle?: string;
  tone?: "dark" | "light";
  compact?: boolean;
  className?: string;
}

/**
 * Marca completa Swim Lane Coach (emblema SVG + logotipo tipográfico Urbanist).
 */
export function SwimLaneLogo({
  size = 34,
  subtitle,
  tone = "dark",
  compact = false,
  className,
}: SwimLaneLogoProps) {
  const isLight = tone === "light";

  return (
    <span className={cn("group inline-flex min-w-0 items-center gap-2.5", className)}>
      <SwimLaneMark size={size} className="group-hover:scale-[1.04]" />
      <span className="min-w-0 leading-none">
        <span
          className={cn(
            "block truncate font-display font-bold tracking-[-0.025em]",
            compact ? "text-[15px]" : "text-base",
            isLight ? "text-[#061A33]" : "text-white",
          )}
        >
          Swim Lane{" "}
          <span className={isLight ? "text-[#0057FF]" : "text-[#38BDF8]"}>Coach</span>
        </span>
        {subtitle && (
          <span
            className={cn(
              "time mt-0.5 block truncate text-[9px] font-medium uppercase tracking-[0.14em]",
              isLight ? "text-[#475569]" : "text-[#94A3B8]",
            )}
          >
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
