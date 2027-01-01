import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { Download, Share, PlusSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const DISMISS_STORAGE_KEY = "swimlane_pwa_dismissed_until";
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 días

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  const isSafari = /Safari/i.test(ua);
  return isIos && isSafari && !isOtherIosBrowser;
}

function isDismissedRecently(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export function InstallPWABanner() {
  const { pathname } = useLocation();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosGuide, setIosGuide] = useState(false);
  const [visible, setVisible] = useState(false);

  // Nunca mostrar encima de cronómetro activo, pase de lista móvil, onboarding o pantallas de auth
  const blockedRoute =
    pathname.startsWith("/run") ||
    pathname.startsWith("/attendance") ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/auth");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandaloneMode() || isDismissedRecently()) return;

    if (isIosSafariBrowser()) {
      setIosGuide(true);
      setVisible(true);
      return;
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (isStandaloneMode() || isDismissedRecently()) return;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIosGuide(false);
      setVisible(true);
    };

    const handleInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  function dismissFor14Days() {
    setVisible(false);
    setDeferredPrompt(null);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_TTL_MS));
    } catch {
      // Ignorar si storage está bloqueado
    }
  }

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setVisible(false);
      }
      setDeferredPrompt(null);
    } catch {
      dismissFor14Days();
    }
  }

  if (!visible || blockedRoute || (!deferredPrompt && !iosGuide)) {
    return null;
  }

  // En rutas con barra inferior móvil (/demo o rutas internas autenticadas) elevar sobre el Bottom Nav
  const MOBILE_BOTTOM_NAV_PREFIXES = [
    "/demo",
    "/dashboard",
    "/clubs",
    "/club",
    "/athletes",
    "/meets",
    "/import",
    "/entries",
    "/relays",
    "/seeding",
    "/run",
    "/attendance",
    "/rankings",
    "/general-ranking",
    "/adael-2026",
    "/standards",
    "/achievements",
    "/reports",
    "/brand",
    "/categories",
    "/profile",
    "/access",
    "/admin",
  ];
  const hasMobileBottomNav = MOBILE_BOTTOM_NAV_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  return (
    <aside
      role="region"
      aria-label="Instalar aplicación Swim Lane Coach"
      className={`fixed inset-x-3 z-40 sm:left-auto sm:right-5 sm:max-w-sm ${
        hasMobileBottomNav
          ? "bottom-[calc(4.6rem+env(safe-area-inset-bottom))] lg:bottom-5"
          : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
      }`}
    >
      <div className="overflow-hidden rounded-xl border border-border bg-card/95 p-3.5 text-foreground shadow-lg backdrop-blur">
        <div className="flex items-start gap-3">
          <img
            src="/icons/icon-192.png"
            alt="Icono Swim Lane Coach"
            width={40}
            height={40}
            className="size-10 shrink-0 rounded-lg border border-[#0EA5E9]/30"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold text-foreground">
                Instalar Swim Lane Coach
              </p>
              <button
                type="button"
                aria-label="Cerrar aviso de instalación"
                onClick={dismissFor14Days}
                className="-mr-1 -mt-1 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            {iosGuide ? (
              <div className="mt-1 space-y-1.5 text-[11px] leading-snug text-muted-foreground">
                <p>Úsala a pantalla completa desde el borde de piscina:</p>
                <p className="flex flex-wrap items-center gap-1 font-semibold text-foreground">
                  <span>1. Toca</span>
                  <Share className="inline size-3.5 text-[#0057FF]" aria-hidden="true" />
                  <span>Compartir → 2.</span>
                  <PlusSquare className="inline size-3.5 text-[#0057FF]" aria-hidden="true" />
                  <span>Agregar a inicio</span>
                </p>
                <div className="pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={dismissFor14Days}
                    className="h-7 px-2 text-[11px] text-muted-foreground"
                  >
                    Ahora no
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-1 space-y-2.5">
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Acceso directo instantáneo en tu teléfono para cronometraje y asistencia.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleInstallClick()}
                    className="h-8 flex-1 bg-[#0057FF] text-xs font-semibold text-white hover:bg-[#0B63CE]"
                  >
                    <Download className="size-3.5" />
                    Instalar app
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={dismissFor14Days}
                    className="h-8 px-2.5 text-xs text-muted-foreground"
                  >
                    Ahora no
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
