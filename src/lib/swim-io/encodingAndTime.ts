import { unzipSync } from 'fflate';
import { formatTime, parseSwimTime } from '@/lib/swim';

export const parseSwimTimeToMs = (raw: string) => parseSwimTime(raw).timeMs;

export function formatMsToSwimTime(ms: number | null, includeCourse?: 'L' | 'S' | 'Y') {
  if (ms != null && (!Number.isInteger(ms) || ms <= 0)) throw new Error('Tiempo inválido: usa milisegundos enteros positivos.');
  return ms == null ? 'NT' : `${formatTime(ms)}${includeCourse ?? ''}`;
}

export function normalizeSwimmerSlug(first: string, last: string, birth?: string | null) {
  return `${last}_${first}_${birth ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_]/g,'').toLowerCase();
}

export function stripBomBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3);
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.subarray(2);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return bytes.subarray(2);
  }
  return bytes;
}

export function decodeSwimBytes(bytes: Uint8Array, fileName?: string): { text: string; encoding: string } {
  const cleanBytes = stripBomBytes(bytes);
  // Para archivos .hy3, .sd3 y .cl2 de natación, la especificación de ancho fijo
  // exige decodificación Windows-1252 para preservar acentos y letra Ñ (1 byte = 1 columna)
  // sin desplazar los anchos fijos (130 columnas en HY3, 160 en SD3/CL2).
  if (!fileName || /\.(hy3|sd3|cl2)$/i.test(fileName)) {
    try {
      return { text: new TextDecoder('windows-1252').decode(cleanBytes), encoding: 'windows-1252' };
    } catch {
      return { text: new TextDecoder('iso-8859-1').decode(cleanBytes), encoding: 'iso-8859-1' };
    }
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(cleanBytes), encoding: 'utf-8' };
  } catch {
    try {
      return { text: new TextDecoder('windows-1252').decode(cleanBytes), encoding: 'windows-1252' };
    } catch {
      return { text: new TextDecoder('iso-8859-1').decode(cleanBytes), encoding: 'iso-8859-1' };
    }
  }
}

export function decodeHytekFileBytes(bytes: Uint8Array | ArrayBuffer): string {
  const raw = stripBomBytes(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  try {
    return new TextDecoder('windows-1252').decode(raw);
  } catch {
    return new TextDecoder('iso-8859-1').decode(raw);
  }
}

export interface ExtractedSwimFile {
  fileName: string;
  bytes: Uint8Array;
}

export const MAX_HYTEK_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB máximo de subida
export const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB máximo descomprimido
export const MAX_ZIP_FILES = 50;
export const MAX_ZIP_COMPRESSION_RATIO = 100;

const DANGEROUS_EXTENSIONS =
  /\.(exe|dll|bat|cmd|sh|ps1|vbs|vbe|js|mjs|cjs|jsx|ts|tsx|html?|xhtml|svg|php|py|rb|pl|jar|msi|scr|com|pif|hta)$/i;

/**
 * Descompresor recursivo blindado contra ZIP bombs y archivos peligrosos:
 * - Límite de 50 archivos internos y 25 MB descomprimidos
 * - Protección por relación de compresión (> 100:1 en entradas grandes)
 * - Rechazo explícito de extensiones ejecutables o scripts (.html, .js, .exe, etc.)
 */
export function extractAllSwimFilesFromZip(
  buffer: ArrayBuffer | Uint8Array,
  maxDepth = 3
): ExtractedSwimFile[] {
  const results: ExtractedSwimFile[] = [];
  let totalBytes = 0;
  let visitedEntries = 0;

  function recurse(currentBytes: Uint8Array, currentDepth: number, parentPath = '') {
    if (currentDepth > maxDepth) {
      throw new Error('El archivo ZIP excede la profundidad máxima permitida de carpetas comprimidas.');
    }

    let dangerousFile: string | null = null;
    let bombReason: string | null = null;
    let unzipped: Record<string, Uint8Array>;

    try {
      unzipped = unzipSync(currentBytes, {
        filter: (e) => {
          if (/(^|\/)__MACOSX(\/|$)/i.test(e.name) || /(^|\/)\.[^/]*$/.test(e.name)) {
            return false;
          }
          if (e.name.endsWith('/')) return false;

          visitedEntries++;
          if (visitedEntries > MAX_ZIP_FILES) {
            bombReason = `El archivo ZIP supera el máximo de ${MAX_ZIP_FILES} archivos internos permitidos.`;
            return false;
          }

          if (DANGEROUS_EXTENSIONS.test(e.name)) {
            dangerousFile = e.name.split('/').pop() || e.name;
            return false;
          }

          if (e.originalSize > MAX_ZIP_UNCOMPRESSED_BYTES) {
            bombReason = 'Un archivo dentro del ZIP supera el límite de seguridad descomprimido (25 MB).';
            return false;
          }

          if (
            e.originalSize > 1024 * 1024 &&
            e.size > 0 &&
            e.originalSize / e.size > MAX_ZIP_COMPRESSION_RATIO
          ) {
            bombReason = 'Relación de compresión anómala detectada (posible ZIP bomb).';
            return false;
          }

          return /\.(hy3|sd3|cl2|ev3|hyv|std|zip)$/i.test(e.name);
        },
      });
    } catch {
      if (currentDepth === 0) {
        throw new Error('El archivo .ZIP está dañado, corrupto o no es un archivo comprimido válido.');
      }
      return;
    }

    if (dangerousFile) {
      throw new Error(`Archivo rechazado por seguridad dentro del ZIP: "${dangerousFile}" tiene una extensión no permitida.`);
    }
    if (bombReason) {
      throw new Error(bombReason);
    }

    for (const [entryName, entryBytes] of Object.entries(unzipped)) {
      if (results.length >= MAX_ZIP_FILES) {
        throw new Error(`El archivo ZIP supera el máximo de ${MAX_ZIP_FILES} archivos internos permitidos.`);
      }
      const cleanEntryName = entryName.split('/').pop() || entryName;
      const fullPath = parentPath ? `${parentPath}/${cleanEntryName}` : cleanEntryName;

      if (/\.zip$/i.test(cleanEntryName)) {
        totalBytes += entryBytes.byteLength;
        if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
          throw new Error('El archivo ZIP descomprimido supera el límite de seguridad de 25 MB.');
        }
        recurse(entryBytes, currentDepth + 1, fullPath);
      } else if (/\.(hy3|sd3|cl2|ev3|hyv)$/i.test(cleanEntryName)) {
        totalBytes += entryBytes.byteLength;
        if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
          throw new Error('El archivo ZIP descomprimido supera el límite de seguridad de 25 MB.');
        }
        results.push({ fileName: cleanEntryName, bytes: entryBytes });
      }
    }
  }

  const initialBytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  recurse(initialBytes, 0);

  return results;
}

export async function readSwimFile(file: File) {
  if (!/\.(hy3|sd3|cl2|zip)$/i.test(file.name)) {
    throw new Error('Formato no permitido. Selecciona únicamente archivos .HY3, .SD3, .CL2 o .ZIP.');
  }
  if (file.size === 0) throw new Error('El archivo está vacío (0 bytes).');
  if (file.size > MAX_HYTEK_UPLOAD_BYTES) {
    throw new Error('El archivo supera el límite máximo permitido de 10 MB.');
  }
  const buffer = await file.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(b=>b.toString(16).padStart(2,'0')).join('');
  let bytes: Uint8Array = new Uint8Array(buffer), name = file.name;

  if (/\.zip$/i.test(name)) {
    const extracted = extractAllSwimFilesFromZip(bytes);
    if (!extracted.length) throw new Error('El ZIP no contiene archivos HY3, SD3 o CL2.');

    const primary = extracted[0];
    name = primary.fileName;
    bytes = primary.bytes;

    return {
      name,
      hash,
      ...decodeSwimBytes(bytes, name),
      archiveNames: extracted.map(e => e.fileName),
      extractedFiles: extracted.map(e => ({
        name: e.fileName,
        bytes: e.bytes,
        ...decodeSwimBytes(e.bytes, e.fileName),
      })),
    };
  }

  return {
    name,
    hash,
    ...decodeSwimBytes(bytes, name),
    archiveNames: [name],
    extractedFiles: [{
      name,
      bytes,
      ...decodeSwimBytes(bytes, name),
    }],
  };
}
