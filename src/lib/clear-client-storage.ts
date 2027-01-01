import { setSentryUserContext } from "@/lib/sentry";

const EXACT_LOCAL_KEYS = [
  "swim_lane_coach_attendance_queue_v1",
  "swim_lane_coach_offline_timing_queue",
  "adael_clubs_2026_store",
  "adael_athletes_2026_store",
  "adael_results_2026_store",
  "slc_adael_extracted_clubs_2026",
  "slc_preferred_federation",
] as const;

const PREFIX_LOCAL_KEYS = [
  "swim_lane_coach_attendance_draft_v1",
  "swim-filters-",
  "sb-",
] as const;

const SESSION_KEYS = ["slc-campaign"] as const;

/**
 * Limpia de localStorage y sessionStorage cualquier caché o borrador con datos de atletas,
 * sesiones o colas offline al cerrar sesión.
 */
export function clearSensitiveClientStorage(): void {
  setSentryUserContext(null, null);

  if (typeof window === "undefined") return;

  try {
    if (window.localStorage) {
      for (const exactKey of EXACT_LOCAL_KEYS) {
        window.localStorage.removeItem(exactKey);
      }

      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        if (PREFIX_LOCAL_KEYS.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Storage puede no estar disponible en entornos restringidos
  }

  try {
    if (window.sessionStorage) {
      for (const key of SESSION_KEYS) {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignorar error de sessionStorage
  }
}
