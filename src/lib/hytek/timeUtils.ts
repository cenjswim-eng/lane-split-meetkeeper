/**
 * [FASE 2] Utilidades puras de conversión de tiempos de natación:
 * Milisegundos <-> "MM:SS.hh" / "SS.hh" y "NT" (No Time).
 */

import type { HytekCourse, HytekStroke } from "../../types/hytek.ts";

/**
 * Convierte milisegundos a formato legible de natación (MM:SS.hh o SS.hh).
 * Retorna "NT" si el valor es null o <= 0.
 */
export function formatTimeMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms <= 0) return "NT";

  const totalCentiseconds = Math.round(ms / 10);
  const cs = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  const csStr = String(cs).padStart(2, "0");
  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, "0")}.${csStr}`;
  }
  return `${seconds}.${csStr}`;
}

/**
 * Parsea un string ingresado por el entrenador ("1:02.45", "28.90", "NT") a milisegundos.
 * Retorna null para "NT" o vacío, y lanza error si el formato es inválido.
 */
export function parseTimeToMs(input: string): number | null {
  const clean = input.trim().toUpperCase();
  if (!clean || clean === "NT") return null;

  const match = clean.match(/^(?:(\d+):)?(\d{1,2})\.(\d{1,2})$/);
  if (!match) {
    throw new Error(`Formato de tiempo inválido: "${input}". Usa MM:SS.hh o SS.hh`);
  }

  const minutes = match[1] ? parseInt(match[1], 10) : 0;
  const seconds = parseInt(match[2], 10);
  const centiseconds = parseInt(match[3].padEnd(2, "0"), 10);

  if (seconds >= 60) {
    throw new Error(`Segundos fuera de rango en "${input}".`);
  }

  return (minutes * 60 + seconds) * 1000 + centiseconds * 10;
}

/** Alias de compatibilidad para los componentes del módulo Dual */
export function msToMmSsHh(ms: number | null | undefined): string {
  return formatTimeMs(ms);
}

/** Wrapper seguro (sin throw) reutilizando `parseTimeToMs` para validaciones en tiempo real en formularios */
export function mmSsHhToMs(raw: string | number | null | undefined): {
  valid: boolean;
  ms: number | null;
} {
  if (raw === null || raw === undefined) return { valid: true, ms: null };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return { valid: true, ms: null };
    return { valid: true, ms: Math.round(raw) };
  }
  const clean = raw.trim().toUpperCase().replace(/[LSY]$/i, "");
  if (!clean || clean === "NT" || clean === "0" || clean === "0.00") {
    return { valid: true, ms: null };
  }
  try {
    const ms = parseTimeToMs(clean);
    return ms == null || ms > 0 ? { valid: true, ms } : { valid: false, ms: null };
  } catch {
    return { valid: false, ms: null };
  }
}

/**
 * Formatea segundos totales para el campo E1 de .HY3 ("  62.45" o "   0.00").
 */
export function msToHy3Seconds(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "   0.00";
  return (ms / 1000).toFixed(2).padStart(7, " ");
}

export function formatCourseLabel(course: HytekCourse | string | null | undefined): string {
  const c = (course ?? "L").toUpperCase();
  if (c === "S" || c === "SCM") return "25m (SCM)";
  if (c === "Y" || c === "SCY") return "25yd (SCY)";
  return "50m (LCM)";
}

export function formatStrokeLabel(stroke: HytekStroke | number | string, isRelay = false): string {
  const s = String(stroke).toUpperCase();
  if (isRelay) {
    if (s === "E" || s === "5" || s === "7") return "Relevo Combinado";
    return "Relevo Libre";
  }
  if (s === "A" || s === "1") return "Libre";
  if (s === "B" || s === "2") return "Espalda";
  if (s === "C" || s === "3") return "Pecho";
  if (s === "D" || s === "4") return "Mariposa";
  return "Combinado Ind.";
}
