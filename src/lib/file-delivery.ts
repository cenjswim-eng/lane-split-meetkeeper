import JSZip from "jszip";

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
  const cleanName = zipFilename.endsWith(".zip") ? zipFilename : `${zipFilename}.zip`;

  let blob: Blob;
  try {
    // 1. Preferir "blob" directamente desde JSZip si el entorno lo soporta (Blink, WebKit, Gecko)
    blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
      mimeType: "application/zip",
      platform: "DOS",
    });
  } catch {
    // 2. Fallback a uint8array asegurando el slice exacto del buffer
    const bytes = await zip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
      platform: "DOS",
    });
    const cleanBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    blob = new Blob([cleanBuffer as ArrayBuffer], { type: "application/zip" });
  }

  return new File([blob], cleanName, {
    type: "application/zip",
    lastModified: Date.now(),
  });
}

export async function zipExport(file: File): Promise<File> {
  const zip = new JSZip();
  const buffer = await fileToArrayBuffer(file);
  const baseName = (file.name.split(/[\\/]/).pop() || "Entries.hy3")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, "_");
  zip.file(baseName, buffer, { date: new Date() });
  return await createZipFile(zip, baseName.replace(/\.[^.]+$/, ".zip"));
}

export function canShareFile(file: File): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

export async function shareFile(file: File): Promise<"shared" | "cancelled"> {
  if (!canShareFile(file)) throw new Error("Este navegador no permite compartir este archivo. Descárgalo y adjúntalo en WhatsApp.");
  try {
    await navigator.share({ files: [file], title: file.name });
    return "shared";
  } catch (error) {
    if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") return "cancelled";
    throw error;
  }
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name || "descarga.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
