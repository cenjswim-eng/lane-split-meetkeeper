/**
 * [FASE 2] Utilidades puras de conversión de tiempos de natación:
 * Milisegundos <-> "MM:SS.hh" / "SS.hh" y "NT" (No Time).
 */

import type { HytekCourse, HytekStroke } from "../../types/hytek.ts";

/**
 * Convierte milisegundos enteros positivos a formato legible "MM:SS.hh" o "SS.hh".
 * Si ms es null, undefined o <= 0 devuelve "NT".
 */
export function msToMmSsHh(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "NT";
  const totalCentis = Math.round(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);

  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
  }
  return `${secs}.${String(centis).padStart(2, "0")}`;
}

/**
 * Parsea "MM:SS.hh", "SS.hh" o "NT" a milisegundos (null para "NT" o vacío).
 * Lanza { valid: false, ms: null } si el formato es inválido.
 */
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

  const mmssMatch = /^(\d+):([0-5]\d)\.(\d{1,2})$/.exec(clean);
  if (mmssMatch) {
    const mins = Number(mmssMatch[1]);
    const secs = Number(mmssMatch[2]);
    const centis = Number(mmssMatch[3].padEnd(2, "0"));
    const ms = mins * 60_000 + secs * 1000 + centis * 10;
    return ms > 0 ? { valid: true, ms } : { valid: false, ms: null };
  }

  const secMatch = /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    const centis = Number(secMatch[2].padEnd(2, "0"));
    const ms = secs * 1000 + centis * 10;
    return ms > 0 ? { valid: true, ms } : { valid: false, ms: null };
  }

  return { valid: false, ms: null };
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
