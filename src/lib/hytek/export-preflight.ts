/**
 * Reglas comunes de exportación Hy-Tek (Meet Manager / Team Manager).
 * Módulo puro: sin navegador, sin base de datos y sin ZIP, para poder probarlo solo.
 *
 * - `.hy3`: 128 caracteres de datos + 2 de checksum = 130, CRLF, ASCII imprimible.
 * - `.sd3` / `.cl2` (SDIF v3): 160 caracteres, CRLF, ASCII imprimible, sin checksum.
 */

export type HyTekFormat = "hy3" | "sd3" | "cl2";

/** `line` es 1-based; 0 significa "todo el archivo". */
export interface HyTekExportIssue {
  line: number;
  reason: string;
}

export interface HyTekExportValidation {
  valid: boolean;
  format: HyTekFormat;
  lines: number;
  errors: HyTekExportIssue[];
}

const TRANSLITERATION: Record<string, string> = {
  "ß": "ss", "Æ": "AE", "æ": "ae", "Œ": "OE", "œ": "oe", "Ø": "O", "ø": "o",
  "Đ": "D", "đ": "d", "Ł": "L", "ł": "l", "Þ": "Th", "þ": "th",
  "‘": "'", "’": "'", "‚": "'", "“": '"', "”": '"', "„": '"',
  "–": "-", "—": "-", "…": "...", "\u00a0": " ",
};

/**
 * Convierte cualquier texto al ASCII seguro que espera Hy-Tek:
 * Á→A, É→E, Í→I, Ó→O, Ú→U, Ñ→N, Ü→U; sin emojis, sin saltos de línea ni tabuladores.
 */
export function sanitizeHyTekText(
  str: string | number | null | undefined,
  opts: { stripCommas?: boolean; uppercase?: boolean; maxLength?: number; keepSpacing?: boolean } = {},
): string {
  if (str === null || str === undefined) return "";
  if (typeof str === "number" && !Number.isFinite(str)) return "";
  let s = String(str)
    .replace(/[ßÆæŒœØøĐđŁłÞþ‘’‚“”„–—…\u00a0]/g, (c) => TRANSLITERATION[c] ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "");
  if (opts.stripCommas) s = s.replace(/,/g, " ");
  // keepSpacing: campos ya alineados (números con relleno a la izquierda) conservan sus espacios.
  if (!opts.keepSpacing) s = s.replace(/\s+/g, " ").trim();
  if (opts.uppercase) s = s.toUpperCase();
  if (typeof opts.maxLength === "number" && opts.maxLength >= 0) s = s.slice(0, opts.maxLength).trimEnd();
  return s;
}

/**
 * Campo de ancho fijo listo para escribir: ASCII puro, recortado a `maxLength`
 * y rellenado con espacios a la derecha (pasa `pad: false` para campos libres).
 */
export function sanitizeHyTek(
  text: string | number | null | undefined,
  maxLength: number,
  opts: { pad?: boolean; uppercase?: boolean } = {},
): string {
  const clean = sanitizeHyTekText(text, { maxLength, ...(opts.uppercase ? { uppercase: true } : {}) });
  return opts.pad === false ? clean : clean.padEnd(maxLength, " ");
}

/**
 * Nombre de archivo portable: solo letras, números, guiones y guiones bajos,
 * más la extensión. Quita carpetas, tildes, espacios y símbolos.
 */
export function sanitizeHyTekFilename(name: string | null | undefined, fallback = "Export"): string {
  const bare = String(name ?? "").split(/[\\/]/).pop() ?? "";
  const dot = bare.lastIndexOf(".");
  const rawBase = dot > 0 ? bare.slice(0, dot) : bare;
  const rawExt = dot > 0 ? bare.slice(dot + 1) : "";
  const clean = (v: string) =>
    sanitizeHyTekText(v).replace(/[^A-Za-z0-9_-]+/g, "_").replace(/_+/g, "_").replace(/^[_-]+|[_-]+$/g, "");
  const base = clean(rawBase) || fallback;
  const ext = clean(rawExt).replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  return ext ? `${base}.${ext}` : base;
}

/**
 * Checksum oficial HY3 sobre los primeros 128 caracteres:
 * suma ASCII de índices pares ×1 + impares ×2, floor(suma / 21) + 205,
 * últimos dos dígitos invertidos (unidades en la posición 129, decenas en la 130).
 */
export function calculateHyTekChecksum(line128: string): string {
  const data = line128.padEnd(128, " ").slice(0, 128);
  let sum = 0;
  for (let i = 0; i < 128; i++) sum += data.charCodeAt(i) * (i % 2 === 0 ? 1 : 2);
  const result = Math.floor(sum / 21) + 205;
  const lastTwo = String(result).slice(-2).padStart(2, "0");
  return `${lastTwo[1] ?? "0"}${lastTwo[0] ?? "0"}`;
}

/** Rellena a 128 caracteres y añade el checksum: línea HY3 completa de 130. */
export function buildHy3Line(data: string): string {
  const line128 = data.padEnd(128, " ").slice(0, 128);
  return line128 + calculateHyTekChecksum(line128);
}

export function hyTekFormatFromName(name: string | null | undefined): HyTekFormat | null {
  const ext = String(name ?? "").toLowerCase().split(".").pop();
  return ext === "hy3" || ext === "sd3" || ext === "cl2" ? ext : null;
}

function toText(content: string | Uint8Array | ArrayBuffer): { text: string; bom: boolean } {
  if (typeof content === "string") {
    return { text: content.replace(/^\uFEFF/, ""), bom: content.startsWith("\uFEFF") };
  }
  const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const body = bom ? bytes.subarray(3) : bytes;
  // Un byte = un carácter, para que las columnas y los bytes no ASCII se informen por línea.
  let text = "";
  for (let i = 0; i < body.length; i += 8192) {
    text += String.fromCharCode(...body.subarray(i, i + 8192));
  }
  return { text, bom };
}

const FORBIDDEN_LITERALS = ["undefined", "null", "NaN"] as const;
const MAX_ISSUES = 50;

/**
 * Validación previa a la descarga. Comprueba el archivo tal como se va a entregar:
 * no vacío, sin BOM, CRLF en todas las líneas, longitud exacta, ASCII imprimible,
 * sin "undefined" / "null" / "NaN", checksum (HY3) y jerarquía de registros.
 */
export function validateHyTekExport(
  content: string | Uint8Array | ArrayBuffer,
  format?: HyTekFormat,
): HyTekExportValidation {
  const { text, bom } = toText(content);
  const kind: HyTekFormat = format ?? (text.startsWith("A0") ? "sd3" : "hy3");
  const width = kind === "hy3" ? 130 : 160;
  const errors: HyTekExportIssue[] = [];
  const fail = (line: number, reason: string) => {
    if (errors.length < MAX_ISSUES) errors.push({ line, reason });
  };

  if (bom) fail(0, "el archivo empieza con BOM (marca UTF-8); Hy-Tek no lo admite.");
  if (!text.trim()) {
    fail(0, "el archivo está vacío.");
    return { valid: false, format: kind, lines: 0, errors };
  }
  if (!text.endsWith("\r\n")) fail(0, "la última línea no termina en CRLF (\\r\\n).");

  const lines = text.split("\r\n");
  if (lines.at(-1) === "") lines.pop();

  const headerLine = lines[0] ?? "";
  const isRosterOnlyFile =
    (kind === "hy3" && headerLine.startsWith("A103")) ||
    (kind !== "hy3" && headerLine.startsWith("A0") && (headerLine.slice(11, 13) === "20" || headerLine.slice(11, 13) === "02"));

  const seen = new Set<string>();
  let hasTeam = false, hasAthlete = false, hasEntry = false, hasRelay = false, hasMeetData = false;

  lines.forEach((line, index) => {
    const n = index + 1;
    if (/[\r\n]/.test(line)) {
      fail(n, "contiene un salto de línea que no es CRLF (\\r\\n).");
      return;
    }
    if (line.length !== width) {
      fail(n, `mide ${line.length} caracteres y debe medir exactamente ${width}.`);
      return;
    }
    const bad = isRosterOnlyFile ? /[^\x20-\x7e\xa0-\xff]/.exec(line) : /[^\x20-\x7e]/.exec(line);
    if (bad) {
      const code = bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
      fail(n, `carácter no admitido (0x${code}) en la columna ${bad.index + 1}; solo se permite ASCII imprimible.`);
      return;
    }
    const literal = FORBIDDEN_LITERALS.find((word) => line.includes(word));
    if (literal) fail(n, `contiene el texto "${literal}": falta un dato obligatorio.`);

    const type = line.slice(0, 2);
    if (kind !== "hy3") {
      if (index === 0 && type !== "A0") fail(n, "el primer registro debe ser A0.");
      if (index > 0 && type === "A0") fail(n, "registro A0 repetido.");
      seen.add(type);
      return;
    }

    const expected = calculateHyTekChecksum(line.slice(0, 128));
    if (line.slice(128) !== expected) {
      fail(n, `checksum incorrecto: tiene "${line.slice(128)}" y debe ser "${expected}".`);
    }
    if (index === 0 && type !== "A1") fail(n, "el primer registro debe ser A1.");
    if (index > 0 && type === "A1") fail(n, "registro A1 repetido.");
    if (type === "B1" && hasTeam) fail(n, "el registro B1 (torneo) debe ir antes de los equipos C1.");
    if (type === "B2" && !seen.has("B1")) fail(n, "registro B2 sin su B1 (torneo) anterior.");
    if (type === "C1") {
      hasTeam = true; hasAthlete = false; hasEntry = false; hasRelay = false;
      const code = line.slice(2, 7).trim();
      if (!/^[A-Za-z0-9]{1,5}$/.test(code)) fail(n, "el código de equipo (columnas 3-7) está vacío o no es alfanumérico.");
      if (!line.slice(7, 37).trim()) fail(n, "falta el nombre del equipo (columnas 8-37).");
    }
    if (type === "D1") {
      if (!hasTeam) fail(n, "nadador D1 sin equipo C1 anterior.");
      hasAthlete = true; hasEntry = false;
      if (!["M", "F"].includes(line.slice(2, 3))) fail(n, "falta el sexo del nadador (columna 3: M o F).");
      if (!line.slice(8, 28).trim()) fail(n, "falta el apellido del nadador (columnas 9-28).");
    }
    if (type === "E1") {
      hasMeetData = true;
      if (!hasAthlete) fail(n, "inscripción E1 sin nadador D1 anterior.");
      hasEntry = true;
      if (!(Number(line.slice(15, 21)) > 0)) fail(n, "falta la distancia de la prueba (columnas 16-21).");
      if (!/^[A-E]$/.test(line.slice(21, 22))) fail(n, "falta el estilo de la prueba (columna 22: A-E).");
    }
    if (type === "E2") {
      hasMeetData = true;
      if (!hasEntry) fail(n, "resultado E2 sin inscripción E1 anterior.");
    }
    if (type === "F1") {
      hasMeetData = true;
      if (!hasTeam) fail(n, "relevo F1 sin equipo C1 anterior.");
      hasRelay = true;
    }
    if (type === "F2" || type === "F3") {
      hasMeetData = true;
      if (!hasRelay) fail(n, `registro ${type} sin relevo F1 anterior.`);
    }
    if (type === "G1" && !hasEntry && !hasRelay) fail(n, "parciales G1 sin prueba E1/F1 anterior.");
    seen.add(type);
  });

  if (kind === "hy3") {
    if (!seen.has("A1")) fail(0, "falta el encabezado A1 (archivo).");
    // Una plantilla de nadadores (solo C1/D1) no lleva torneo; todo lo demás exige B1.
    if (!seen.has("B1") && (hasMeetData || !seen.has("C1"))) fail(0, "falta el encabezado B1 (torneo).");
  } else {
    if (!seen.has("A0")) fail(0, "falta el encabezado A0 (archivo).");
    if (lines.at(-1)?.slice(0, 2) !== "Z0") fail(0, "falta el registro final Z0.");
  }

  return { valid: errors.length === 0, format: kind, lines: lines.length, errors };
}

/** Texto breve para toast o modal: "Línea 12: motivo". */
export function describeHyTekIssues(issues: HyTekExportIssue[], max = 3): string {
  const shown = issues.slice(0, max).map((i) => (i.line > 0 ? `Línea ${i.line}: ${i.reason}` : `Archivo: ${i.reason}`));
  if (issues.length > max) shown.push(`…y ${issues.length - max} error(es) más.`);
  return shown.join(" ");
}

export class HyTekExportError extends Error {
  readonly issues: HyTekExportIssue[];
  readonly fileName: string;
  constructor(fileName: string, issues: HyTekExportIssue[]) {
    super(`No se generó ${fileName}: no cumple el formato Hy-Tek. ${describeHyTekIssues(issues)}`);
    this.name = "HyTekExportError";
    this.fileName = fileName;
    this.issues = issues;
  }
}

const verified = new WeakMap<File, number>();
/** Marca un archivo ya validado (con sus líneas) para entregarlo sin volver a leerlo. */
export function markHyTekVerified(file: File, lines: number): File {
  verified.set(file, lines);
  return file;
}
export function verifiedHyTekLines(file: File): number | undefined {
  return verified.get(file);
}

/** Lanza `HyTekExportError` con número de línea y motivo si el archivo no es válido. */
export function assertHyTekExport(
  content: string | Uint8Array | ArrayBuffer,
  fileName: string,
  format?: HyTekFormat,
): HyTekExportValidation {
  const result = validateHyTekExport(content, format ?? hyTekFormatFromName(fileName) ?? undefined);
  if (!result.valid) throw new HyTekExportError(fileName, result.errors);
  return result;
}
