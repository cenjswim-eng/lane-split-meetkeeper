/**
 * Pure safety rules for links the coach types and for data coming back from them.
 * Kept free of server and database imports so every rule is unit-tested.
 */

const PRIVATE_V4 = /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^192\.0\.0\.|^192\.0\.2\.|^198\.1[89]\.|^198\.51\.100\.|^203\.0\.113\.|^2(2[4-9]|3\d|4\d|5[0-5])\./;

/** True for hosts that are not on the public internet (loopback, private ranges, link-local, internal names). */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host.startsWith("[") || host.includes(":")) {
    const v6 = host.replace(/^\[|\]$/g, "");
    if (v6 === "::" || v6 === "::1" || /^0+:0+:0+:0+:0+:0+:0+:[01]$/.test(v6)) return true;
    if (/^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || /^fec0:/.test(v6) || /^64:ff9b::/.test(v6) || /^2002:/.test(v6)) return true;
    const mapped = v6.match(/^::ffff:(.+)$/);
    if (mapped) {
      const tail = mapped[1]!;
      if (tail.includes(".")) return isPrivateHost(tail);
      const parts = tail.split(":").map((p) => parseInt(p, 16));
      if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
        return isPrivateHost(`${parts[0]! >> 8}.${parts[0]! & 255}.${parts[1]! >> 8}.${parts[1]! & 255}`);
      }
      return true;
    }
    return false;
  }
  if (/^\d+(\.\d+){3}$/.test(host)) return PRIVATE_V4.test(host);
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return true; // odd numeric spellings of an address
  if (host === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return true;
  return !host.includes(".");
}

/** Reads an HTTP response body while enforcing a hard byte cap before buffering the whole payload. */
export async function readResponseBytesLimited(
  res: Response,
  maxBytes: number,
  message = "El documento supera el tamaño máximo permitido.",
): Promise<Uint8Array> {
  const contentLength = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new Error(message);
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(message);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(message);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/** Returns the normalised link when it is a public http(s) address, otherwise null. */
export function publicHttpUrl(raw: unknown): string | null {
  let url: URL;
  try {
    url = new URL(String(raw));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || isPrivateHost(url.hostname)) return null;
  return url.toString();
}

/**
 * Sites the paid protected-page reader may open. The server chooses this list, so an account
 * can never spend paid reading credits on a site of its own choosing; every other public link
 * is still read directly at no cost, or pasted as text.
 */
export const PAID_READER_SITES = ["feveda.org", "natacionvenezuela.com", "adael.com.ve"] as const;

/** True when the link is a public address on one of the sites approved for the paid reader. */
export function isPaidReaderSite(raw: unknown): boolean {
  const url = publicHttpUrl(raw);
  if (!url) return false;
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  return PAID_READER_SITES.some((site) => host === site || host.endsWith(`.${site}`));
}

export class UnsafeRedirectError extends Error {
  constructor() {
    super("El enlace redirige a una dirección que no es pública.");
    this.name = "UnsafeRedirectError";
  }
}

/**
 * Fetches a public link following redirects one hop at a time, so a public address
 * can never send the server to a private one. Every hop is validated again.
 */
export async function fetchPublicUrl(
  url: string,
  init: Omit<RequestInit, "redirect"> = {},
  fetchImpl: typeof fetch = fetch,
  maxHops = 5,
): Promise<Response> {
  let current = publicHttpUrl(url);
  if (!current) throw new UnsafeRedirectError();
  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(res.status)) return res;
    const location = res.headers.get("location");
    if (!location) return res;
    try {
      await res.body?.cancel();
    } catch {}
    let next: string | null = null;
    try {
      next = publicHttpUrl(new URL(location, current).toString());
    } catch {}
    if (!next) throw new UnsafeRedirectError();
    current = next;
  }
  throw new Error("El enlace redirige demasiadas veces.");
}

const siteOf = (raw: string): string | null => {
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

/**
 * A results package sent by another browser tab is accepted only when it comes from the tab
 * this app opened, from the same site the coach asked to open, and describes that same site.
 */
export function isTrustedExtractorMessage(input: {
  origin: string;
  fromOpenedTab: boolean;
  openedUrl: string | null | undefined;
  meetUrl: unknown;
}): boolean {
  if (!input.fromOpenedTab || !input.openedUrl) return false;
  const sender = siteOf(input.origin);
  if (!sender || sender !== siteOf(input.openedUrl)) return false;
  return typeof input.meetUrl === "string" && siteOf(input.meetUrl) === sender;
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function batchSignature(secret: string, userId: string, id: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`browser-batch:${userId}:${id}`)));
}

/** Ties a protected-reading batch to the account that started it. */
export async function signBatchId(secret: string, userId: string, id: string): Promise<string> {
  return `${id}.${await batchSignature(secret, userId, id)}`;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Returns the batch id only when the token was issued to this same account; otherwise null. */
export async function verifyBatchToken(secret: string, userId: string, token: string): Promise<string | null> {
  const m = /^([\w-]{8,80})\.([a-f0-9]{64})$/.exec(token);
  if (!m || !secret || !userId) return null;
  const expected = await batchSignature(secret, userId, m[1]!);
  return timingSafeEqualHex(expected, m[2]!) ? m[1]! : null;
}
