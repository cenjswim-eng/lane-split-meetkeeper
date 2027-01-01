import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { initAnalytics, trackPublicPage } from "@/lib/marketing-analytics";
import { isModuleLoadError } from "@/lib/module-load-error";
import { AuthClubProvider } from "@/contexts/AuthClubContext";
import { InstallPWABanner } from "@/components/pwa/InstallPWABanner";
import { initSentry, SentryRootErrorBoundary } from "@/lib/sentry";
import { registerAppServiceWorker } from "@/lib/pwa/register-sw";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página no encontrada</h2>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const moduleLoadFailed = isModuleLoadError(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">Esta página no cargó</h1>
        <p className="mt-2 text-sm text-muted-foreground">{moduleLoadFailed
          ? "No se pudo descargar un archivo de la aplicación. Recarga la página para volver a intentarlo."
          : error instanceof Error
            ? error.message
            : error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string"
              ? (error as { message: string }).message
              : String(error)}</p>
        <Button
          onClick={() => {
            // A rejected lazy import is cached by the browser/router. Invalidating
            // data alone repeats the same rejected promise; a fresh document does not.
            if (moduleLoadFailed) {
              window.location.reload();
              return;
            }
            void router.invalidate();
            reset();
          }}
          className="mt-6"
        >
          {moduleLoadFailed ? "Recargar página" : "Reintentar"}
        </Button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#061A33" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "SwimLane" },
      { property: "og:site_name", content: "Swim Lane Coach" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=JetBrains+Mono:wght@400;600&family=Space+Grotesk:wght@400;500;600;700&display=swap" },
      { rel: "stylesheet", href: appCss },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/icons/apple-touch-icon.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icons/icon-192.png" },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function ColdStartSplash() {
  const [phase, setPhase] = useState<"visible" | "fading" | "hidden">("visible");

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setPhase("fading"), 120);
    const hideTimer = window.setTimeout(() => setPhase("hidden"), 420);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      id="swim-cold-splash"
      aria-hidden="true"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#061A33] text-white transition-opacity duration-300 motion-reduce:hidden ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-[#0EA5E9]/40 bg-[#061A33] p-2">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-lg"
          />
        </div>
        <div className="text-center">
          <p className="text-lg font-bold tracking-[-0.02em] text-white">
            Swim Lane <span className="text-[#0EA5E9]">Coach</span>
          </p>
          <div className="mt-3 h-1 w-28 overflow-hidden rounded-full bg-white/15">
            <div className="h-full w-2/3 bg-[#0057FF]" />
          </div>
        </div>
      </div>
    </div>
  );
}

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body className="bg-background text-foreground">
        <ColdStartSplash />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    initSentry();
    registerAppServiceWorker();
    initAnalytics();
    trackPublicPage(router.state.location.pathname);
    return router.subscribe("onResolved", () => trackPublicPage(router.state.location.pathname));
  }, [router]);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <SentryRootErrorBoundary
      fallback={({ resetError }) => (
        <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
          <div className="max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-xs">
            <h1 className="text-xl font-bold text-foreground">Ocurrió un problema inesperado</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              El error fue reportado automáticamente. Recarga para continuar sin perder tus datos guardados.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Button onClick={() => resetError()} variant="outline">
                Reintentar
              </Button>
              <Button onClick={() => window.location.reload()}>Recargar página</Button>
            </div>
          </div>
        </div>
      )}
    >
      <QueryClientProvider client={queryClient}>
        <AuthClubProvider>
          <Outlet />
          <InstallPWABanner />
          <Toaster />
        </AuthClubProvider>
      </QueryClientProvider>
    </SentryRootErrorBoundary>
  );
}
