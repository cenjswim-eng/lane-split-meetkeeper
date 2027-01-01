/**
 * Empaquetado .zip para Meet Manager / Team Manager y verificación de lo que se entrega.
 * Los archivos van en la raíz, con DEFLATE estándar y nombres alfanuméricos.
 */
import JSZip from "jszip";
import {
  HyTekExportError,
  hyTekFormatFromName,
  markHyTekVerified,
  verifiedHyTekLines,
  sanitizeHyTekFilename,
  validateHyTekExport,
  type HyTekExportIssue,
} from "./export-preflight";

const HYTEK_DATA = /\.(hy3|sd3|cl2|ev3|hyv)$/i;
const SAFE_NAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

export const ZIP_OPTIONS = {
  compression: "DEFLATE",
  compressionOptions: { level: 6 },
  mimeType: "application/zip",
  platform: "DOS",
} as const;

/** Revisa un ZIP con archivos Hy-Tek: raíz plana, sin ocultos, nombres seguros y contenido válido. */
export async function inspectHyTekZip(zip: JSZip): Promise<{ hyTekFiles: number; lines: number; errors: HyTekExportIssue[] }> {
  const entries = Object.values(zip.files);
  const data = entries.filter((e) => !e.dir && HYTEK_DATA.test(e.name));
  const errors: HyTekExportIssue[] = [];
  let lines = 0;
  if (!data.length) return { hyTekFiles: 0, lines, errors };

  for (const entry of entries) {
    const bare = entry.name.replace(/\/$/, "").split("/").pop() ?? entry.name;
    if (entry.dir || entry.name.includes("/") || entry.name.includes("\\")) {
      errors.push({ line: 0, reason: `"${entry.name}" está en una subcarpeta; los archivos deben ir en la raíz del .zip.` });
    } else if (bare.startsWith(".") || bare.startsWith("__MACOSX") || /^(thumbs\.db|desktop\.ini)$/i.test(bare)) {
      errors.push({ line: 0, reason: `"${entry.name}" es un archivo oculto del sistema y no debe ir en el .zip.` });
    }
  }
  for (const entry of data) {
    const bare = entry.name.split("/").pop() ?? entry.name;
    if (!SAFE_NAME.test(bare)) {
      errors.push({ line: 0, reason: `el nombre "${bare}" solo puede tener letras, números, guiones y guiones bajos.` });
    }
    const format = hyTekFormatFromName(bare);
    if (!format) continue; // .ev3 / .hyv: plantillas de eventos, sin registros de ancho fijo
    const result = validateHyTekExport(await entry.async("uint8array"), format);
    lines += result.lines;
    for (const issue of result.errors) errors.push({ line: issue.line, reason: `${bare} → ${issue.reason}` });
  }
  return { hyTekFiles: data.length, lines, errors };
}

/** Crea el .zip con cada archivo en la raíz; detiene todo si algún archivo Hy-Tek no pasa la validación. */
export async function packageHyTekZip(
  zipFilename: string,
  files: { name: string; data: Uint8Array | ArrayBuffer }[],
): Promise<File> {
  if (!files.length) throw new Error("No hay archivos para empaquetar.");
  const zipName = sanitizeHyTekFilename(zipFilename.replace(/\.zip$/i, "") + ".zip", "HyTek");
  const zip = new JSZip();
  const used = new Set<string>();
  const now = new Date();
  for (const file of files) {
    const name = sanitizeHyTekFilename(file.name, "Archivo");
    if (used.has(name.toLowerCase())) throw new Error(`El paquete tiene dos archivos llamados ${name}.`);
    used.add(name.toLowerCase());
    zip.file(name, file.data, { date: now, binary: true, createFolders: false });
  }
  const inspection = await inspectHyTekZip(zip);
  if (inspection.errors.length) throw new HyTekExportError(zipName, inspection.errors);
  const blob = await zip.generateAsync({ type: "blob", ...ZIP_OPTIONS });
  return markHyTekVerified(new File([blob], zipName, { type: "application/zip", lastModified: now.getTime() }), inspection.lines);
}

async function bytesOf(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer el archivo."));
    reader.readAsArrayBuffer(file);
  });
}

export function isHyTekDeliverable(file: File): boolean {
  return /\.(hy3|sd3|cl2|zip)$/i.test(file.name);
}

/**
 * Última comprobación antes de entregar un archivo al usuario.
 * Devuelve cuántas líneas Hy-Tek se verificaron (0 si el archivo no es Hy-Tek).
 */
export async function verifyHyTekDeliverable(file: File): Promise<{ checked: boolean; lines: number }> {
  const known = verifiedHyTekLines(file);
  if (known !== undefined) return { checked: known > 0, lines: known };
  const format = hyTekFormatFromName(file.name);
  if (format) {
    const result = validateHyTekExport(await bytesOf(file), format);
    if (!result.valid) throw new HyTekExportError(file.name, result.errors);
    return { checked: true, lines: result.lines };
  }
  if (!/\.zip$/i.test(file.name)) return { checked: false, lines: 0 };
  if (file.size > 25 * 1024 * 1024) {
    throw new HyTekExportError(file.name, [{ line: 0, reason: "el .zip supera el tamaño máximo permitido (25 MB)." }]);
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await bytesOf(file));
  } catch {
    throw new HyTekExportError(file.name, [{ line: 0, reason: "el .zip está dañado y no se puede abrir." }]);
  }
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (entries.length > 50) {
    throw new HyTekExportError(file.name, [{ line: 0, reason: "el .zip contiene demasiados archivos (máx. 50)." }]);
  }
  let declaredTotal = 0;
  for (const entry of entries) {
    const meta = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
    const size = typeof meta?.uncompressedSize === "number" ? meta.uncompressedSize : 0;
    declaredTotal += size;
    if (size > 25 * 1024 * 1024 || declaredTotal > 50 * 1024 * 1024) {
      throw new HyTekExportError(file.name, [{ line: 0, reason: "el .zip descomprimido supera el límite de seguridad." }]);
    }
  }
  const inspection = await inspectHyTekZip(zip);
  if (inspection.errors.length) throw new HyTekExportError(file.name, inspection.errors);
  return { checked: inspection.hyTekFiles > 0, lines: inspection.lines };
}
