import JSZip from "jszip";
import { toast } from "sonner";
import { HyTekExportError, describeHyTekIssues, hyTekFormatFromName, markHyTekVerified, sanitizeHyTekFilename, validateHyTekExport, verifiedHyTekLines } from "@/lib/hytek/export-preflight";
import { ZIP_OPTIONS, inspectHyTekZip, isHyTekDeliverable, verifyHyTekDeliverable } from "@/lib/hytek/export-zip";

export function exportFilename(name: string | null | undefined, suffix: string): string {
  const safeName = String(name || "").trim();
  const base = safeName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${base || "competencia"}${suffix}`;
}

/**
 * Convierte de forma asíncrona y segura cualquier File o Blob a ArrayBuffer
 * con soporte nativo y fallback a FileReader para compatibilidad total de navegadores.
 */
export async function fileToArrayBuffer(file: Blob | File): Promise<ArrayBuffer> {
  if (typeof (file as any).arrayBuffer === "function") {
    try {
      const buf = await (file as any).arrayBuffer();
      if (buf && buf.byteLength !== undefined) return buf;
    } catch {
      // Fallback a FileReader
    }
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error("Error leyendo buffer de archivo"));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Empaqueta un objeto JSZip en un File (.zip) binariamente válido y compatible con:
 * - Explorador de archivos de Windows (Windows Explorer)
 * - macOS Finder / Archive Utility
 * - WinRAR / 7-Zip
 * - Android / iOS Files
 * - Meet Manager / Team Manager
 */
export async function createZipFile(zip: JSZip, zipFilename: string): Promise<File> {
  const cleanName = sanitizeHyTekFilename(`${zipFilename.replace(/\.zip$/i, "")}.zip`, "paquete");

  // Si el paquete lleva archivos Hy-Tek, se revisan antes de crear el .zip.
  const inspection = await inspectHyTekZip(zip);
  if (inspection.errors.length) throw new HyTekExportError(cleanName, inspection.errors);

  let blob: Blob;
  try {
    // 1. Preferir "blob" directamente desde JSZip si el entorno lo soporta (Blink, WebKit, Gecko)
    blob = await zip.generateAsync({ type: "blob", ...ZIP_OPTIONS });
  } catch {
    // 2. Fallback a uint8array asegurando el slice exacto del buffer
    const bytes = await zip.generateAsync({ type: "uint8array", ...ZIP_OPTIONS });
    const cleanBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    blob = new Blob([cleanBuffer as ArrayBuffer], { type: "application/zip" });
  }

  return markHyTekVerified(new File([blob], cleanName, {
    type: "application/zip",
    lastModified: Date.now(),
  }), inspection.lines);
}

/** Envuelve un archivo en un .zip: el archivo queda en la raíz, con nombre seguro y validado si es Hy-Tek. */
export async function zipExport(file: File): Promise<File> {
  const zip = new JSZip();
  const buffer = await fileToArrayBuffer(file);
  const baseName = sanitizeHyTekFilename(file.name || "Entries.hy3", "Entries");
  const format = hyTekFormatFromName(baseName);
  if (format) {
    const result = validateHyTekExport(buffer, format);
    if (!result.valid) throw new HyTekExportError(baseName, result.errors);
  }
  zip.file(baseName, buffer, { date: new Date(), binary: true, createFolders: false });
  return await createZipFile(zip, baseName.replace(/\.[^.]+$/, ".zip"));
}

export function canShareFile(file: File): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

export async function shareFile(file: File): Promise<"shared" | "cancelled"> {
  if (!canShareFile(file)) throw new Error("Este navegador no permite compartir este archivo. Descárgalo y adjúntalo en WhatsApp.");
  // Un archivo Hy-Tek con errores nunca sale de la app: lanza el número de línea y el motivo.
  // Los archivos ya verificados al prepararse se comparten de inmediato (conserva el gesto del usuario en móvil).
  if (isHyTekDeliverable(file) && verifiedHyTekLines(file) === undefined) await verifyHyTekDeliverable(file);
  try {
    await navigator.share({ files: [file], title: file.name });
    return "shared";
  } catch (error) {
    if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") return "cancelled";
    throw error;
  }
}

function startDownload(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name || "descarga.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Descarga un archivo. Los archivos Hy-Tek (.hy3, .sd3, .cl2 y .zip que los contenga)
 * pasan antes por la validación: si falla, la descarga se detiene y se muestra
 * la línea y el motivo; si pasa, se confirma.
 */
export function downloadFile(file: File) {
  const hyTekSuccess = (lines: number) =>
    toast.success("Archivo verificado y descargado", { description: `${file.name}: ${lines} líneas sin errores de formato Hy-Tek.` });
  const known = verifiedHyTekLines(file);
  if (!isHyTekDeliverable(file) || known !== undefined) {
    startDownload(file);
    if (known) hyTekSuccess(known);
    return;
  }
  void verifyHyTekDeliverable(file).then(
    ({ checked, lines }) => {
      startDownload(file);
      if (checked) hyTekSuccess(lines);
    },
    (error: unknown) => {
      const description = error instanceof HyTekExportError
        ? describeHyTekIssues(error.issues, 4)
        : error instanceof Error ? error.message : "No se pudo comprobar el archivo.";
      toast.error("Descarga detenida: el archivo no cumple el formato Hy-Tek", { description, duration: 20_000 });
    },
  );
}
