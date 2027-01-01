import * as Sentry from "@sentry/react";

export type TelemetryModule =
  | "hytek-parser"
  | "pdf-export"
  | "meet-run-console"
  | "attendance"
  | "app-shell";

let sentryInitialized = false;

function isSentryEnabled(): boolean {
  return Boolean(import.meta.env.PROD && import.meta.env.VITE_SENTRY_DSN);
}

function scrubPiiText(raw: string): string {
  return raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b[VEJPG]-?\d{6,10}\b/gi, "[id]")
    .replace(/\b(?:19|20)\d{2}-\d{2}-\d{2}\b/g, "[fecha]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]");
}

/**
 * Inicializa @sentry/react únicamente en producción cuando VITE_SENTRY_DSN está definido.
 * Nunca envía PII de atletas ni correos personales.
 */
export function initSentry(): void {
  if (sentryInitialized || typeof window === "undefined") return;
  if (!isSentryEnabled()) return;

  const dsn = String(import.meta.env.VITE_SENTRY_DSN).trim();
  if (!dsn) return;

  Sentry.init({
    dsn,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.2,
    beforeSend(event) {
      if (event.user) {
        event.user = event.user.id ? { id: String(event.user.id) } : {};
      }
      if (event.request?.headers) {
        delete event.request.headers.authorization;
        delete event.request.headers.Authorization;
        delete event.request.headers.cookie;
      }
      if (event.message) {
        event.message = scrubPiiText(event.message);
      }
      if (event.exception?.values) {
        for (const ex of event.exception.values) {
          if (ex.value) ex.value = scrubPiiText(ex.value);
        }
      }
      return event;
    },
  });

  sentryInitialized = true;
}

/**
 * Asocia solo el UUID de usuario y club_id activo (sin correo ni nombres).
 */
export function setSentryUserContext(userId: string | null, clubId: string | null): void {
  if (!sentryInitialized && !isSentryEnabled()) return;
  if (!userId) {
    Sentry.setUser(null);
    Sentry.setTag("club_id", "anonymous");
    return;
  }
  Sentry.setUser({ id: userId });
  Sentry.setTag("club_id", clubId ?? "none");
}

export function captureModuleError(
  module: TelemetryModule,
  error: unknown,
  extra?: Record<string, string | number | boolean>
): void {
  if (!isSentryEnabled()) return;
  if (!sentryInitialized) initSentry();
  const normalized = error instanceof Error ? error : new Error(String(error ?? "Error inesperado"));
  const safeExtra = extra
    ? Object.fromEntries(
        Object.entries(extra).map(([k, v]) => [k, typeof v === "string" ? scrubPiiText(v) : v])
      )
    : undefined;
  Sentry.captureException(normalized, {
    tags: { module },
    ...(safeExtra ? { extra: safeExtra } : {}),
  });
}

export const SentryRootErrorBoundary = Sentry.ErrorBoundary;
