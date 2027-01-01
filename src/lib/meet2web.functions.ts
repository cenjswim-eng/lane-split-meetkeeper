import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkSessionClubAccess } from "@/lib/tenant-server-access";
import { fetchPublicUrl, readResponseBytesLimited } from "@/lib/link-safety";
import {
  readMeet2WebAthleteDetail, readMeet2WebAthletes, readMeet2WebMeet,
  type Meet2WebAthleteDetail, type Meet2WebListAthlete, type Meet2WebMeet,
} from "@/lib/meet2web";

const BASE = "https://meet2web.live/eventos/resultados";
const ALLOWED_HOST = "meet2web.live";
const MAX_RESPONSE_BYTES = 4_000_000;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "es-VE,es;q=0.9",
};
const slugSchema = z.string().regex(/^[\w.~-]{1,120}$/);
const athletePathSchema = z.string().min(3).max(160).regex(/^[\w.~-]+(?:--[\w.~-]+)*$/);

async function page(url: string) {
  const r = await fetchPublicUrl(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(r.status === 404 ? "Meet2Web no encontró ese evento. Revisa el enlace." : `Meet2Web respondió con error ${r.status}. Intenta de nuevo en unos minutos.`);
  const finalUrl = r.url || url;
  const parsedFinal = new URL(finalUrl);
  const host = parsedFinal.hostname.toLowerCase();
  if (host !== ALLOWED_HOST && !host.endsWith(`.${ALLOWED_HOST}`)) {
    await r.body?.cancel().catch(() => {});
    throw new Error("Meet2Web redirigió a un dominio no permitido.");
  }
  const bytes = await readResponseBytesLimited(r, MAX_RESPONSE_BYTES, "La página de Meet2Web supera el tamaño máximo permitido.");
  return { html: new TextDecoder("utf-8").decode(bytes), url: finalUrl };
}

/** Opens a Meet2Web event. When the organiser sells access, the site sends visitors back to the event page: report it as locked. */
export const openMeet2WebEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ slug: slugSchema }).parse(d))
  .handler(async ({ data, context }): Promise<{ locked: boolean; meet: Meet2WebMeet | null; athletes: Meet2WebListAthlete[] }> => {
    const access = await checkSessionClubAccess(context.supabase, context.userId);
    if (!access.allowed) throw new Error("Tu cuenta no tiene acceso activo para leer resultados.");
    const res = await page(`${BASE}/${encodeURIComponent(data.slug)}/atletas`);
    const meet = readMeet2WebMeet(res.html);
    if (!new URL(res.url).pathname.startsWith("/eventos/resultados/")) return { locked: true, meet, athletes: [] };
    const athletes = readMeet2WebAthletes(res.html);
    if (!athletes.length) throw new Error("Meet2Web todavía no publica la lista de atletas de este evento.");
    const meetPage = meet ? null : await page(`${BASE}/${encodeURIComponent(data.slug)}`);
    return { locked: false, meet: meet ?? (meetPage ? readMeet2WebMeet(meetPage.html) : null), athletes };
  });

/** Reads the public result pages of a few athletes (the caller sends only athletes already registered in the account). */
export const readMeet2WebAthletePages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ slug: slugSchema, paths: z.array(athletePathSchema).min(1).max(20) }).parse(d))
  .handler(async ({ data, context }): Promise<{ details: Meet2WebAthleteDetail[]; failed: number }> => {
    const access = await checkSessionClubAccess(context.supabase, context.userId);
    if (!access.allowed) throw new Error("Tu cuenta no tiene acceso activo para leer resultados.");
    const details: Meet2WebAthleteDetail[] = [];
    let failed = 0;
    for (let i = 0; i < data.paths.length; i += 5) {
      const batch = await Promise.all(
        data.paths.slice(i, i + 5).map(async (p) => {
          try {
            const path = p.split("--").map(encodeURIComponent).join("--");
            const res = await page(`${BASE}/${encodeURIComponent(data.slug)}/atletas/${path}`);
            return readMeet2WebAthleteDetail(res.html);
          } catch {
            return null;
          }
        }),
      );
      for (const d of batch) d ? details.push(d) : failed++;
    }
    return { details, failed };
  });
