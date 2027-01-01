import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ImagePlus, RotateCcw, Save, UserRound, Palette, Check, Waves } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/profile";
import { uploadBrandLogo } from "@/lib/report-brand-data";
import { DEFAULT_THEME, applyTheme, isHexColor } from "@/lib/profile-theme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/profile")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Mi perfil — Swim Lane Coach" }, { name: "description", content: "Personaliza los colores de tu espacio y el logo de tu club." }, { property: "og:title", content: "Mi perfil — Swim Lane Coach" }, { name: "twitter:title", content: "Mi perfil — Swim Lane Coach" }, { property: "og:description", content: "Colores personalizados y logo del club." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQuery),
  component: ProfilePage,
});

function ProfilePage() {
  const { data } = useSuspenseQuery(profileQuery);
  const qc = useQueryClient();
  const [name, setName] = useState(data.settings?.display_name ?? "");
  const [primary, setPrimary] = useState(data.settings?.primary_color ?? DEFAULT_THEME.primary_color);
  const [accent, setAccent] = useState(data.settings?.accent_color ?? DEFAULT_THEME.accent_color);
  const [busy, setBusy] = useState(false);
  useEffect(() => { applyTheme({ primary_color: primary, accent_color: accent }); }, [primary, accent]);
  useEffect(() => () => { qc.invalidateQueries({ queryKey: ["profile-settings"] }); }, [qc]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!isHexColor(primary) || !isHexColor(accent)) { toast.error("Color no válido"); return; }
    if (!data.userId) { toast.error("Inicia sesión nuevamente para guardar tu perfil"); return; }
    setBusy(true);
    const r = await supabase.from("profile_settings").upsert({ user_id: data.userId, display_name: name.trim(), primary_color: primary, accent_color: accent, updated_at: new Date().toISOString() });
    setBusy(false); if (r.error) { toast.error(r.error.message); return; }
    await qc.invalidateQueries({ queryKey: ["profile-settings"] }); toast.success("Perfil guardado");
  }
  async function uploadLogo(file: File) {
    if (!data.club) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type) || file.size > 2_000_000) { toast.error("Usa PNG, JPG, WEBP o SVG de hasta 2 MB"); return; }
    setBusy(true);
    try {
      const prevPath = data.club.logo_path;
      await uploadBrandLogo(data.club.id, file);
      if (prevPath) await supabase.storage.from("club-documents").remove([prevPath]);
      await qc.invalidateQueries({ queryKey: ["profile-settings"] }); toast.success("Logo actualizado");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <header>
        <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">Configuración · Mi Cuenta</p>
        <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-[#061A33] sm:text-4xl">Mi perfil</h1>
        <p className="mt-1.5 text-sm text-[#475569]">{data.club?.name ?? "Entrenador"} · Cuenta privada</p>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={save} className="min-w-0 space-y-5">
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
                <UserRound className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-[#061A33]">Identidad</h2>
                <p className="text-xs text-[#64748B]">Nombre visible en barra lateral y encabezados</p>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="display-name" className="text-xs font-semibold text-[#061A33]">Nombre para mostrar</Label>
              <Input id="display-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Ej. Entrenador Juan" className="border-slate-200 bg-[#F8FAFC]/60 focus-visible:bg-white" />
            </div>
          </section>

          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
                <Palette className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-[#061A33]">Colores de mi espacio</h2>
                <p className="text-xs text-[#64748B]">Elige una paleta predefinida o ajusta códigos HEX</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5" role="group" aria-label="Combinaciones de colores">
              {[["pool", "Piscina"], ["forest", "Bosque"], ["coral", "Coral"]].map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  variant="outline"
                  aria-label={`Usar colores ${label}`}
                  title={label}
                  className={`theme-${id} h-11 gap-2 rounded-lg border-slate-200 bg-[#F8FAFC] px-3.5 text-[#061A33] hover:border-[#0057FF]/40 hover:bg-[#E8F3FC] hover:text-[#061A33]`}
                  onClick={() => {
                    const style = getComputedStyle(document.documentElement);
                    const p = style.getPropertyValue(`--preset-${id}-primary`).trim();
                    const a = style.getPropertyValue(`--preset-${id}-accent`).trim();
                    if (isHexColor(p) && isHexColor(a)) {
                      setPrimary(p);
                      setAccent(a);
                    }
                  }}
                >
                  <span className="theme-swatch-primary size-4.5 rounded-full border border-slate-300/80" />
                  <span className="theme-swatch-accent size-4.5 rounded-full border border-slate-300/80" />
                  <span className="text-xs font-medium">{label}</span>
                </Button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {([["Color principal", primary, setPrimary], ["Color de acento", accent, setAccent]] as const).map(([label, val, set], index) => (
                <div key={label} className="space-y-1.5">
                  <Label htmlFor={`profile-color-${index}`} className="text-xs font-semibold text-[#061A33]">{label}</Label>
                  <div className="flex items-center gap-2">
                    <input type="color" aria-label={label} value={isHexColor(val) ? val : DEFAULT_THEME.primary_color} onChange={(e) => set(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-transparent p-1" />
                    <Input id={`profile-color-${index}`} aria-label={`Código de ${label.toLowerCase()}`} value={val} maxLength={7} onChange={(e) => set(e.target.value)} className="time min-w-0 border-slate-200 bg-[#F8FAFC]/60" />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
                <ImagePlus className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-[#061A33]">Logo del club</h2>
                <p className="text-xs text-[#64748B]">Se muestra en encabezados y reportes exportados</p>
              </div>
            </div>
            {!data.club ? (
              <p className="text-sm text-[#475569]">Primero crea tu club en “Mi club”.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-5">
                <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
                  {data.logoUrl ? (
                    <img src={data.logoUrl} alt={`Logo de ${data.club.name}`} className="size-full object-contain" />
                  ) : (
                    <Waves className="size-8 text-[#0EA5E9]" />
                  )}
                </div>
                <div className="min-w-0 space-y-2">
                  <p className="break-words text-sm font-semibold text-[#061A33]">{data.club.name}</p>
                  <Button type="button" variant="outline" disabled={busy} className="border-slate-200 bg-white text-[#061A33] hover:border-[#0057FF]/40 hover:bg-[#E8F3FC] hover:text-[#0057FF]" onClick={() => document.getElementById("logo")?.click()}>
                    <ImagePlus className="size-4" />
                    {data.logoUrl ? "Cambiar logo" : "Subir logo"}
                  </Button>
                  <input id="logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = ""; }} />
                  <p className="text-xs text-[#64748B]">PNG, JPG, WEBP o SVG · máx. 2 MB</p>
                </div>
              </div>
            )}
          </section>

          <div className="flex flex-wrap gap-3">
            <Button disabled={busy} type="submit" className="h-10 bg-[#0057FF] hover:bg-[#0B63CE]"><Save />{busy ? "Guardando…" : "Guardar cambios"}</Button>
            <Button type="button" variant="outline" className="h-10 border-slate-200 bg-white text-[#475569] hover:text-[#061A33]" onClick={() => { setPrimary(DEFAULT_THEME.primary_color); setAccent(DEFAULT_THEME.accent_color); }}><RotateCcw />Restaurar colores</Button>
          </div>
        </form>

        <aside className="min-w-0 xl:sticky xl:top-32" aria-label="Vista previa del perfil">
          <p className="time mb-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#475569]">Vista previa</p>
          <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
            <div className="lane-line w-full" aria-hidden="true" />
            <div className="flex items-center gap-3 border-b border-slate-100 p-5">
              {data.logoUrl ? (
                <img src={data.logoUrl} alt="Logo del club en vista previa" className="size-10 rounded-lg border border-slate-100 object-contain" />
              ) : (
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
                  <Waves className="size-5" />
                </span>
              )}
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-[#061A33]">{name.trim() || "Entrenador"}</p>
                <p className="mt-0.5 break-words text-xs text-[#64748B]">{data.club?.name ?? "Mi club"}</p>
              </div>
            </div>
            <div className="space-y-3.5 p-5">
              <p className="text-base font-bold tracking-tight text-[#061A33]">Swim Lane <span className="text-accent">Coach</span></p>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F3FC] px-2.5 py-1 text-xs font-medium text-[#0057FF]"><Check className="size-3.5" />Cuenta privada</div>
              <div className="space-y-1.5 pt-1">
                <div className="h-1.5 rounded-full bg-primary" />
                <div className="h-1.5 w-2/3 rounded-full bg-accent" />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
