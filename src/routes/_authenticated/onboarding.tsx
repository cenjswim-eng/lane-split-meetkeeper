import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileArchive,
  ImagePlus,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Waves,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { uploadBrandLogo } from "@/lib/report-brand-data";
import {
  normalizeHyTekClubCode,
  validateOnboardingStep1,
  validateOnboardingStep2,
  type ClubCourse,
} from "@/lib/tenant-rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AthleteDocumentImporter } from "@/components/imports/AthleteDocumentImporter";
import { NewAthlete } from "@/components/new-athlete";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/_authenticated/onboarding")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Configuración inicial del club — Swim Lane Coach" },
      { name: "description", content: "Asistente guiado en 3 pasos para configurar tu club en Swim Lane Coach." },
    ],
  }),
  component: OnboardingPage,
});

const STEPS = [
  { num: 1, title: "Identidad del Club", subtitle: "Nombre, ciudad y logo oficial" },
  { num: 2, title: "Configuración Federativa", subtitle: "Código Hy-Tek, asociación y piscina" },
  { num: 3, title: "Primeros Datos", subtitle: "Importa tu ZIP o registra tu primer atleta" },
] as const;

function OnboardingPage() {
  const { club, role, refreshAuthClub } = useAuthClub();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [cityState, setCityState] = useState("");
  const [federationCode, setFederationCode] = useState("");
  const [association, setAssociation] = useState("");
  const [defaultCourse, setDefaultCourse] = useState<ClubCourse>("SCM");
  const [logoPreview, setLogoPreview] = useState<string>("");
  const [logoPath, setLogoPath] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importedCount, setImportedCount] = useState(0);

  useEffect(() => {
    if (!club) return;
    setName((prev) => prev || club.name || "");
    setAssociation((prev) => prev || club.association || "");
    setCityState((prev) => prev || club.association || "");
    setFederationCode((prev) => prev || club.federation_code || "");
    setDefaultCourse((club.default_course as ClubCourse) || "SCM");
    if (club.logo_url) setLogoPreview(club.logo_url);
    if (club.logo_path) setLogoPath(club.logo_path);
  }, [club]);

  async function handleLogoUpload(file: File | undefined) {
    if (!file) return;
    if (!club?.id) {
      toast.error("Espera un momento mientras cargamos el identificador de tu club.");
      return;
    }
    setUploadingLogo(true);
    try {
      const previewDataUrl = await uploadBrandLogo(club.id, file);
      const { data: updatedClub } = await supabase
        .from("clubs")
        .select("logo_path")
        .eq("id", club.id)
        .maybeSingle();
      if (updatedClub?.logo_path) {
        setLogoPath(updatedClub.logo_path);
      }
      setLogoPreview(previewDataUrl);
      toast.success("Logo guardado en la carpeta privada del club.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo subir el logo.");
    } finally {
      setUploadingLogo(false);
    }
  }

  function nextFromStep1() {
    const err = validateOnboardingStep1({ name, association: cityState || association });
    if (err) {
      toast.error(err);
      return;
    }
    if (!association.trim() && cityState.trim()) {
      setAssociation(cityState.trim());
    }
    setStep(2);
  }

  function nextFromStep2() {
    const effectiveAssoc = association.trim() || cityState.trim();
    const err = validateOnboardingStep2({
      federation_code: federationCode,
      association: effectiveAssoc,
      default_course: defaultCourse,
    });
    if (err) {
      toast.error(err);
      return;
    }
    setFederationCode(normalizeHyTekClubCode(federationCode));
    setAssociation(effectiveAssoc);
    setStep(3);
  }

  async function finishOnboarding() {
    const effectiveAssoc = association.trim() || cityState.trim() || "Venezuela";
    const cleanCode = normalizeHyTekClubCode(federationCode) || "CLUB";

    setSaving(true);
    try {
      let signedUrl: string | null = null;
      if (logoPath) {
        const s = await supabase.storage.from("club-documents").createSignedUrl(logoPath, 3600);
        signedUrl = s.data?.signedUrl ?? null;
      }

      const { error: rpcErr } = await supabase.rpc("complete_club_onboarding" as any, {
        p_name: name.trim() || club?.name || "Mi Club",
        p_association: effectiveAssoc,
        p_federation_code: cleanCode,
        p_default_course: defaultCourse,
        p_logo_url: signedUrl,
        p_logo_path: logoPath,
      });

      if (rpcErr) {
        // Fallback directo si la migración 0054 aún no se aplicó
        if (club?.id) {
          const { error: updErr } = await supabase
            .from("clubs")
            .update({
              name: name.trim() || club.name,
              full_name: name.trim() || club.name,
              short_name: cleanCode,
              team_code: cleanCode,
              federation_code: cleanCode,
              association: effectiveAssoc,
              region_lsc: effectiveAssoc,
              default_course: defaultCourse,
              onboarding_completed: true,
              ...(signedUrl ? { logo_url: signedUrl } : {}),
              ...(logoPath ? { logo_path: logoPath } : {}),
            } as any)
            .eq("id", club.id);
          if (updErr) throw updErr;
        } else {
          throw rpcErr;
        }
      }

      await qc.invalidateQueries();
      await refreshAuthClub();
      toast.success("¡Configuración completada! Bienvenido a Swim Lane Coach.");
      await navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo finalizar la configuración inicial.");
    } finally {
      setSaving(false);
    }
  }

  const progressPct = step === 1 ? 33 : step === 2 ? 66 : 100;

  if (role === "assistant") {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>Configuración reservada al administrador</CardTitle>
          <CardDescription>
            El entrenador principal de tu club es quien completa la configuración inicial.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={() => void navigate({ to: "/dashboard" })}>Ir al Panel</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Waves className="size-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Configuración Guiada · Nuevo Club
            </p>
            <h1 className="text-2xl font-bold sm:text-3xl">Prepara tu espacio en 3 pasos</h1>
          </div>
        </div>
        <Badge variant="outline" className="border-primary/40 bg-primary/5 text-primary">
          Paso {step} de 3
        </Badge>
      </div>

      {/* Barra de progreso */}
      <div className="space-y-3">
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => {
            const active = s.num === step;
            const completed = s.num < step;
            return (
              <div
                key={s.num}
                className={`rounded-lg border p-3 transition-colors ${
                  active
                    ? "border-primary bg-primary/5"
                    : completed
                    ? "border-emerald-500/40 bg-emerald-500/5"
                    : "bg-card opacity-70"
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  {completed ? (
                    <CheckCircle2 className="size-4 text-emerald-500" />
                  ) : (
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary/15 text-primary">
                      {s.num}
                    </span>
                  )}
                  <span>{s.title}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{s.subtitle}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* PASO 1: IDENTIDAD DEL CLUB */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="size-5 text-primary" />
              Paso 1 — Identidad del Club
            </CardTitle>
            <CardDescription>
              Estos datos identificarán tus reportes PDF, hojas de inscripción y espacio privado.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="onb-name">Nombre oficial del club *</Label>
                <Input
                  id="onb-name"
                  placeholder="Ej. Centro de Entrenamiento JSwim"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-city">Ciudad / Estado *</Label>
                <Input
                  id="onb-city"
                  placeholder="Ej. Barquisimeto, Lara"
                  value={cityState}
                  onChange={(e) => setCityState(e.target.value)}
                  maxLength={60}
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border bg-muted/30 p-4">
              <Label>Logo oficial del club (opcional)</Label>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                {logoPreview ? (
                  <img
                    src={logoPreview}
                    alt="Logo del club"
                    className="h-20 w-36 rounded-md border bg-background object-contain p-1"
                  />
                ) : (
                  <div className="flex h-20 w-36 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
                    Sin logo aún
                  </div>
                )}
                <div className="space-y-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploadingLogo}
                    onClick={() => document.getElementById("onb-logo-input")?.click()}
                    className="gap-2"
                  >
                    {uploadingLogo ? <LoaderCircle className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                    {uploadingLogo ? "Subiendo..." : "Subir logo (PNG/JPG/SVG)"}
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Se guarda de forma segura en Supabase Storage aislado por tu <code>club_id</code>.
                  </p>
                </div>
                <input
                  id="onb-logo-input"
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleLogoUpload(f);
                  }}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button onClick={nextFromStep1} className="gap-2">
                Continuar al Paso 2
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* PASO 2: CONFIGURACIÓN FEDERATIVA */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-primary" />
              Paso 2 — Configuración Federativa (Hy-Tek)
            </CardTitle>
            <CardDescription>
              Define tus siglas oficiales para exportar archivos .HY3, .SD3, .CL2 y reportes compatibles con Meet Manager y Team Manager.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="onb-code">Código Hy-Tek (3–5 chars) *</Label>
                <Input
                  id="onb-code"
                  placeholder="JSWIM"
                  value={federationCode}
                  onChange={(e) => setFederationCode(normalizeHyTekClubCode(e.target.value))}
                  maxLength={5}
                  className="font-mono uppercase"
                />
                <p className="text-[11px] text-muted-foreground">Mayúsculas sin espacios (ej. JSWIM, AQUA).</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-assoc">Asociación / Estado *</Label>
                <Input
                  id="onb-assoc"
                  placeholder="Ej. ADAEL / Lara"
                  value={association}
                  onChange={(e) => setAssociation(e.target.value)}
                  maxLength={40}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onb-course">Piscina habitual *</Label>
                <select
                  id="onb-course"
                  value={defaultCourse}
                  onChange={(e) => setDefaultCourse(e.target.value as ClubCourse)}
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="SCM">25 metros (SCM · Piscina Corta)</option>
                  <option value="LCM">50 metros (LCM · Olímpica)</option>
                  <option value="SCY">25 yardas (SCY)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button variant="outline" onClick={() => setStep(1)} className="gap-2">
                <ArrowLeft className="size-4" />
                Volver al Paso 1
              </Button>
              <Button onClick={nextFromStep2} className="gap-2">
                Continuar al Paso 3
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* PASO 3: PRIMEROS DATOS (CERO FRICCIÓN) */}
      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              Paso 3 — Primeros Datos (Cero Fricción)
            </CardTitle>
            <CardDescription>
              Elige cómo prefieres cargar tus primeros nadadores. También puedes hacerlo luego desde el Dashboard.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {importedCount > 0 && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                ¡Excelente! Ya registraste {importedCount} atleta(s) en tu club ({federationCode || "CLUB"}).
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {/* Opción A */}
              <div className="flex flex-col justify-between rounded-xl border bg-muted/20 p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex size-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <FileArchive className="size-5" />
                  </div>
                  <h3 className="text-lg font-semibold">Opción A: Importar mi último archivo ZIP de Hy-Tek</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Carga tu archivo <code>.zip</code>, <code>.hy3</code>, <code>.cl2</code> o nómina en <code>.pdf</code> para importar automáticamente toda tu plantilla con cédulas y fechas.
                  </p>
                </div>
                <AthleteDocumentImporter
                  mode="dialog"
                  buttonVariant="default"
                  buttonLabel="Importar ZIP / PDF ahora"
                  defaultClubId={club?.id}
                  defaultClubCode={federationCode || "CLUB"}
                  onSuccess={(n) => setImportedCount((c) => c + n)}
                />
              </div>

              {/* Opción B */}
              <div className="flex flex-col justify-between rounded-xl border bg-muted/20 p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <UserPlus className="size-5" />
                  </div>
                  <h3 className="text-lg font-semibold">Opción B: Registrar mi primer atleta manualmente</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Crea una ficha individual validada para Team Manager / Meet Manager (nombre, apellido, cédula, sexo y fecha de nacimiento).
                  </p>
                </div>
                <div>
                  <NewAthlete clubId={club?.id} />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <Button variant="outline" onClick={() => setStep(2)} disabled={saving} className="gap-2">
                <ArrowLeft className="size-4" />
                Volver al Paso 2
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={() => void finishOnboarding()} disabled={saving}>
                  Omitir por ahora e ir al Dashboard
                </Button>
                <Button onClick={() => void finishOnboarding()} disabled={saving} className="gap-2">
                  {saving ? <LoaderCircle className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                  {saving ? "Guardando..." : "Finalizar e ir al Dashboard"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
