import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import {
  canShareFile,
  downloadFile,
  exportFilename,
  shareFile,
  zipExport,
  createZipFile,
  fileToArrayBuffer,
} from "@/lib/file-delivery";
import { markHyTekVerified } from "@/lib/hytek/export-preflight";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

// Archivo ya validado al prepararse: se entrega de inmediato, sin volver a leerlo.
function prepared() { return markHyTekVerified(new File([`${"A01".padEnd(160)}\r\n${"Z01".padEnd(160)}\r\n`], "competencia.sd3", { type: "application/octet-stream" }), 2); }

describe("mobile file delivery", () => {
  it("passes the prepared file to native sharing immediately without exposing a public link", async () => {
    const file = prepared();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { canShare: vi.fn().mockReturnValue(true), share });
    const result = shareFile(file);
    expect(share).toHaveBeenCalledWith({ files: [file], title: "competencia.sd3" });
    expect(await result).toBe("shared");
  });
  it("does not download or report success when sharing is cancelled", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(new DOMException("cancel", "AbortError")) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    expect(await shareFile(prepared())).toBe("cancelled");
    expect(click).not.toHaveBeenCalled();
  });
  it("rejects unsupported sharing and keeps download available", async () => {
    vi.stubGlobal("navigator", {});
    expect(canShareFile(prepared())).toBe(false);
    await expect(shareFile(prepared())).rejects.toThrow("Descárgalo");
  });
  it("surfaces a failed native share rather than silently downloading", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(new Error("permission denied")) });
    await expect(shareFile(prepared())).rejects.toThrow("permission denied");
  });
  it("attaches download link and preserves its URL for 30 seconds", () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: () => "blob:export", revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      expect(this.download).toBe("competencia.sd3");
    });
    downloadFile(prepared());
    expect(click).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(29_999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke).toHaveBeenCalledWith("blob:export");
  });
  it("wraps SD3 unchanged in a shareable ZIP", async () => {
    const content = `${"A01".padEnd(160)}\r\n${"Z01".padEnd(160)}\r\n`;
    const file = new File([content], "competencia.sd3");
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(content).buffer });
    const archive = await zipExport(file);
    expect(archive.name).toBe("competencia.zip");
    expect(archive.type).toBe("application/zip");
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.readAsArrayBuffer(archive);
    });
    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file("competencia.sd3")?.async("string")).toBe(content);
  });
  it("keeps portable Spanish filenames", () => {
    expect(exportFilename("Copa Natación 2026", "_marcas.pdf")).toBe("Copa_Natacion_2026_marcas.pdf");
    expect(exportFilename(null, "_resumen.txt")).toBe("competencia_resumen.txt");
    expect(exportFilename(undefined, "_test.zip")).toBe("competencia_test.zip");
  });

  it("creates valid multi-file ZIP archive without buffer corruption", async () => {
    const zip = new JSZip();
    zip.file("documento.pdf", new Uint8Array([37, 80, 68, 70])); // %PDF
    zip.file("datos.csv", "id,nombre\r\n1,Prueba");

    const zipFile = await createZipFile(zip, "paquete_prueba.zip");
    expect(zipFile.name).toBe("paquete_prueba.zip");
    expect(zipFile.type).toBe("application/zip");
    expect(zipFile.size).toBeGreaterThan(0);

    const buffer = await fileToArrayBuffer(zipFile);
    expect(buffer.byteLength).toBeGreaterThan(0);

    // Verify first 4 bytes are standard PK zip magic header (PK\x03\x04 = 0x50, 0x4B, 0x03, 0x04)
    const header = new Uint8Array(buffer.slice(0, 4));
    expect(header[0]).toBe(0x50); // 'P'
    expect(header[1]).toBe(0x4b); // 'K'
    expect(header[2]).toBe(0x03);
    expect(header[3]).toBe(0x04);

    const unzipped = await JSZip.loadAsync(buffer);
    expect(await unzipped.file("datos.csv")?.async("string")).toBe("id,nombre\r\n1,Prueba");
  });
});