import { describe, expect, it } from "vitest";
import {
  fetchPublicUrl, isPaidReaderSite, isPrivateHost, isTrustedExtractorMessage, publicHttpUrl, signBatchId, UnsafeRedirectError, verifyBatchToken,
} from "@/lib/link-safety";

describe("enlaces públicos", () => {
  it("rechaza direcciones internas y acepta sitios públicos", () => {
    for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.5", "172.20.1.1", "169.254.169.254", "[::1]", "[::ffff:7f00:1]", "[fd00::1]", "db.internal", "intranet", "2130706433"]) {
      expect(isPrivateHost(h), h).toBe(true);
    }
    for (const h of ["feveda.org", "www.adael.com.ve", "8.8.8.8", "172.32.0.1"]) expect(isPrivateHost(h), h).toBe(false);
    expect(publicHttpUrl("https://feveda.org/2026/juvenil")).toBe("https://feveda.org/2026/juvenil");
    expect(publicHttpUrl("ftp://feveda.org/x")).toBeNull();
    expect(publicHttpUrl("http://user:pw@feveda.org/")).toBeNull();
    expect(publicHttpUrl("http://127.0.0.1:8080/admin")).toBeNull();
  });

  it("no sigue una redirección hacia una dirección privada", async () => {
    const seen: string[] = [];
    const fake = (async (url: string) => {
      seen.push(url);
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
    }) as unknown as typeof fetch;
    await expect(fetchPublicUrl("https://ejemplo.org/resultados", {}, fake)).rejects.toBeInstanceOf(UnsafeRedirectError);
    expect(seen).toEqual(["https://ejemplo.org/resultados"]);
  });

  it("sigue redirecciones públicas, incluidas las relativas", async () => {
    const seen: string[] = [];
    const fake = (async (url: string) => {
      seen.push(url);
      return url.endsWith("/a")
        ? new Response(null, { status: 301, headers: { location: "/b/index.htm" } })
        : new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;
    const res = await fetchPublicUrl("https://ejemplo.org/a", {}, fake);
    expect(await res.text()).toBe("ok");
    expect(seen).toEqual(["https://ejemplo.org/a", "https://ejemplo.org/b/index.htm"]);
  });
});

describe("paquete del extractor en otra pestaña", () => {
  const ok = { origin: "https://www.feveda.org", fromOpenedTab: true, openedUrl: "https://feveda.org/2026/juvenil/", meetUrl: "https://feveda.org/2026/juvenil/evtindex.htm" };
  it("acepta solo la pestaña abierta por la app y desde el mismo sitio", () => {
    expect(isTrustedExtractorMessage(ok)).toBe(true);
    expect(isTrustedExtractorMessage({ ...ok, fromOpenedTab: false })).toBe(false);
    expect(isTrustedExtractorMessage({ ...ok, origin: "https://sitio-falso.example" })).toBe(false);
    expect(isTrustedExtractorMessage({ ...ok, meetUrl: "https://sitio-falso.example/x" })).toBe(false);
    expect(isTrustedExtractorMessage({ ...ok, openedUrl: null })).toBe(false);
    expect(isTrustedExtractorMessage({ ...ok, meetUrl: undefined })).toBe(false);
  });
});

describe("lote de lectura protegida", () => {
  it("solo lo puede leer la cuenta que lo inició", async () => {
    const token = await signBatchId("secreto", "usuario-a", "batch-12345678");
    expect(await verifyBatchToken("secreto", "usuario-a", token)).toBe("batch-12345678");
    expect(await verifyBatchToken("secreto", "usuario-b", token)).toBeNull();
    expect(await verifyBatchToken("secreto", "usuario-a", "batch-12345678")).toBeNull();
    expect(await verifyBatchToken("otro", "usuario-a", token)).toBeNull();
  });
});

describe("lector de pago", () => {
  it("solo abre los sitios de resultados elegidos por el servidor", () => {
    expect(isPaidReaderSite("https://feveda.org/resultados/evtindex.htm")).toBe(true);
    expect(isPaidReaderSite("https://www.natacionvenezuela.com/r/index.htm")).toBe(true);
    expect(isPaidReaderSite("http://adael.com.ve/resultados/")).toBe(true);
  });
  it("rechaza sitios elegidos por la cuenta, parecidos o privados", () => {
    expect(isPaidReaderSite("https://example.com/precios")).toBe(false);
    expect(isPaidReaderSite("https://feveda.org.evil.com/")).toBe(false);
    expect(isPaidReaderSite("https://notfeveda.org/")).toBe(false);
    expect(isPaidReaderSite("http://127.0.0.1/feveda.org")).toBe(false);
    expect(isPaidReaderSite("no es un enlace")).toBe(false);
  });
});
