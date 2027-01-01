export const IMPORT_MAX_BYTES = {
  textSwim: 10 * 1024 * 1024, // 10 MB para .hy3 / .sd3 / .cl2 / .ev3 / .hyv / .std
  archiveOrDb: 25 * 1024 * 1024, // 25 MB para .zip / .pdf / .mdb
} as const;

export interface ImportFileGuardOptions {
  allowedExtensions: readonly string[];
  maxBytes?: number;
}

/**
 * Valida extensión permitida, tamaño mínimo/máximo y nombre seguro antes de leer bytes en memoria.
 */
export function validateImportFile(
  file: Pick<File, "name" | "size">,
  options: ImportFileGuardOptions
): string {
  const cleanName = String(file?.name ?? "").trim();
  if (!cleanName) {
    throw new Error("Archivo sin nombre válido.");
  }

  // Bloquea saltos de línea o caracteres de control en el nombre de archivo
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(cleanName)) {
    throw new Error("El nombre del archivo contiene caracteres no permitidos.");
  }

  const normalizedAllowed = options.allowedExtensions.map((ext) =>
    ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`
  );
  const dotIdx = cleanName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? cleanName.slice(dotIdx).toLowerCase() : "";

  if (!ext || !normalizedAllowed.includes(ext)) {
    throw new Error(
      `Formato no permitido (${ext || "sin extensión"}). Usa: ${normalizedAllowed.join(", ").toUpperCase()}.`
    );
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new Error(`El archivo "${cleanName}" está vacío.`);
  }

  const maxBytes =
    options.maxBytes ??
    (ext === ".zip" || ext === ".pdf" || ext === ".mdb"
      ? IMPORT_MAX_BYTES.archiveOrDb
      : IMPORT_MAX_BYTES.textSwim);

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`El archivo supera el límite máximo permitido (${maxMb} MB).`);
  }

  return ext;
}
