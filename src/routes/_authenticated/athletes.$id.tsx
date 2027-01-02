import {
  athleteIdentityError,
  describeRosterDuplicate,
  formatRosterCedula,
  isMinorBirthDate,
  normalizeRosterPersonData,
  PARENTAL_CONSENT_DECLARATION,
} from "@/lib/roster-rules";
import { lookupRosterDuplicate } from "@/lib/roster-duplicates";
import { Checkbox } from "@/components/ui/checkbox";
import { recordParentalConsentBestEffort } from "@/lib/legal";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Pencil, LoaderCircle, ShieldCheck, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ageAt, eventLabel, formatTime } from "@/lib/swim";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AthleteAttendanceReport } from "@/components/athlete-attendance-report";
import { DeleteAthlete } from "@/components/delete-athlete";
import { athleteProgressPdf } from "@/lib/reports";
import { rankedAthleteRecords } from "@/lib/athlete-records";
import { Button } from "@/components/ui/button";
import { AffiliationFields, affiliationCatalogQuery } from "@/components/affiliation-fields";
import { classifyTeamCode, COMPETED_AS_LABEL } from "@/lib/affiliations";
import { AthleteTrainingZones } from "@/components/athlete-training-zones";
import { standardApplies, standardSeason } from "@/lib/standard-rules";
import { loadStandardVersions } from "@/lib/standard-version-data";
import { HistoryTransfer, TransferLog } from "@/components/history-transfer";
import { RecentAchievements } from '@/components/achievement-list';
import { ShareReport } from '@/components/share-report';
import { achievementsQuery, loadAchievements } from '@/lib/achievement-data';
import { auditAthleteHyTekCompatibility, normalizeHyTekAthleteSheet } from "@/lib/hytek-bridge/hytek-athlete-schema";

const profileQuery = (id: string) =>
  queryOptions({
    queryKey: ["athlete", id],
    queryFn: async () => {
      const [a, r, s] = await Promise.all([
        supabase.from("athletes").select("*, teams(code, name), clubs(team_code, region_lsc, full_name, is_unattached), groups(name)").eq("id", id).single(),
        supabase
          .from("results")
          .select("id, seed_time_ms, final_time_ms, course, place, aqua_points, points_scored, is_dq, round, origin_team, representation_code, representation_type, meets(id, name, start_date, location), events(distance, stroke, event_number, is_relay), splits(split_distance, cumulative_time_ms, lap_time_ms)")
          .eq("athlete_id", id),
        loadStandardVersions(),
      ]);
      if (a.error) throw new Error(a.error.message || "No se pudo cargar la ficha del atleta.");
      if (r.error) throw new Error(r.error.message || "No se pudieron cargar los resultados del atleta.");
      return { athlete: a.data, results: rankedAthleteRecords(r.data), total: r.data.length, standards: s.data, activeVersion: s.activeVersion };
    },
  });

export const Route = createFileRoute("/_authenticated/athletes/$id")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Perfil del atleta — Swim Lane Coach" }, { name: "description", content: "Mejores marcas, progresión y parciales del nadador." }, { property: "og:title", content: "Perfil del atleta — Swim Lane Coach" }, { name: "twitter:title", content: "Perfil del atleta — Swim Lane Coach" }, { property: "og:description", content: "Mejores marcas, progresión y parciales del nadador." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context, params }) => Promise.all([context.queryClient.ensureQueryData(profileQuery(params.id)),context.queryClient.ensureQueryData(achievementsQuery)]),
  component: Profile,
});

type Res = Awaited<ReturnType<ReturnType<typeof profileQuery>["queryFn"] & {}>>["results"][number];

function Profile() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(profileQuery(id));
  const { athlete, results, standards, total } = data;
  const effectiveTeamCode =
    athlete.is_unattached || athlete.clubs?.is_unattached
      ? "UN"
      : (athlete.clubs?.team_code ?? athlete.teams?.code ?? "");
  const hytekAudit = useMemo(
    () =>
      auditAthleteHyTekCompatibility(
        {
          ...athlete,
          team_code: effectiveTeamCode,
          lsc_code: (athlete as any).lsc_code ?? athlete.clubs?.region_lsc ?? "LA",
        },
        effectiveTeamCode
      ),
    [athlete, effectiveTeamCode]
  );
  const hytekNormalized = useMemo(
    () =>
      normalizeHyTekAthleteSheet(
        {
          ...athlete,
          team_code: effectiveTeamCode,
          lsc_code: (athlete as any).lsc_code ?? athlete.clubs?.region_lsc ?? "LA",
        },
        effectiveTeamCode
      ),
    [athlete, effectiveTeamCode]
  );
  const [editOpen, setEditOpen] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [editGender, setEditGender] = useState(athlete.gender ?? "none");
  const [editBirthDate, setEditBirthDate] = useState(athlete.birth_date ?? "");
  const [editParentalConsent, setEditParentalConsent] = useState(
    Boolean(athlete.parental_consent_confirmed)
  );
  const [editAttached, setEditAttached] = useState(
    (athlete as any).attached_status ?? (athlete.is_unattached ? "U" : "A")
  );
  const isMinor = isMinorBirthDate(editBirthDate);

  const [affiliation, setAffiliation] = useState({ clubId: athlete.club_id ?? "", asociacion: athlete.asociacion_name ?? "", estado: athlete.estado_name ?? "" });

  async function saveHyTekSheet(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const norm = normalizeRosterPersonData({
      first_name: String(form.get("first_name") ?? ""),
      last_name: String(form.get("last_name") ?? ""),
      middle_initial: String(form.get("middle_initial") ?? ""),
      preferred_name: String(form.get("preferred_name") ?? ""),
      federation_id: String(form.get("federation_id") ?? ""),
      gender: editGender === "none" ? null : editGender,
    });
    const first_name = norm.first_name;
    const last_name = norm.last_name;
    if (!first_name || !last_name) {
      toast.error("Nombre y apellido son obligatorios.");
      return;
    }
    const middle_initial = norm.middle_initial;
    const preferred_name = norm.preferred_name;
    const birth_date = (editBirthDate || String(form.get("birth_date") ?? "")).trim() || null;
    const federation_id = norm.federation_id;
    const problem = athleteIdentityError({ first_name, last_name, gender: editGender === "none" ? null : editGender, birth_date, federation_id });
    if (problem) {
      toast.error(problem);
      return;
    }
    if (isMinorBirthDate(birth_date) && !editParentalConsent) {
      toast.error("Confirma la autorización expresa del padre, madre o representante legal para menores de 18 años.");
      return;
    }
    const consentAt = editParentalConsent
      ? athlete.parental_consent_at ?? new Date().toISOString()
      : null;
    const lsc_code = String(form.get("lsc_code") ?? "LA").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2) || "LA";
    const country_code = String(form.get("country_code") ?? "VEN").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "VEN";

    setSavingSheet(true);
    try {
      const match = await lookupRosterDuplicate({ id, first_name, last_name, birth_date, federation_id });
      if (match) throw new Error(`${describeRosterDuplicate(match)} Revisa esa ficha antes de guardar.`);
      const basePayload = {
        first_name,
        last_name,
        middle_initial,
        preferred_name,
        birth_date,
        gender: editGender === "none" ? null : editGender,
        federation_id,
        is_unattached: editAttached === "U",
        asociacion_name: affiliation.asociacion.trim() || null,
        estado_name: affiliation.estado.trim() || null,
      };
      let { error } = await supabase
        .from("athletes")
        .update({
          ...basePayload,
          lsc_code,
          country_code,
          attached_status: editAttached,
          parental_consent_confirmed: editParentalConsent,
          parental_consent_at: consentAt,
        } as any)
        .eq("id", id);
      if (error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message))) {
        ({ error } = await supabase.from("athletes").update(basePayload).eq("id", id));
      }
      if (error) throw new Error(error.message);
      if (isMinorBirthDate(birth_date) && editParentalConsent) {
        void recordParentalConsentBestEffort(athlete.club_id ?? null);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["athlete", id] }),
        qc.invalidateQueries({ queryKey: ["athletes"] }),
        qc.invalidateQueries({ queryKey: ["coach-data"] }),
      ]);
      toast.success("Ficha Hy-Tek actualizada.");
      setEditOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar la ficha.");
    } finally {
      setSavingSheet(false);
    }
  }

  const valid = useMemo(() => results.filter((r) => r.events != null && r.final_time_ms != null && !r.is_dq), [results]);
  const byEvent = useMemo(() => {
    const m = new Map<string, Res[]>();
    for (const r of valid) {
      if (!r.events) continue;
      const k = `${r.events.distance}-${r.events.stroke}-${r.course}`;
      const list = m.get(k) ?? [];
      list.push(r);
      m.set(k, list);
    }
    return [...m.entries()].sort(([a], [b]) => {
      const [da, sa] = a.split("-").map(Number), [db, sb] = b.split("-").map(Number);
      return (sa ?? 0) - (sb ?? 0) || (da ?? 0) - (db ?? 0);
    });
  }, [valid]);

  const [selected, setSelected] = useState<string | null>(byEvent[0]?.[0] ?? null);
  const series = [...(byEvent.find(([k]) => k === selected)?.[1] ?? [])].sort((a, b) => (a.meets?.start_date ?? "").localeCompare(b.meets?.start_date ?? ""));
  const first = series[0];
  const best = (list: Res[]) => list[0];
  const age = ageAt(athlete.birth_date);
  const totalPts = Math.max(0, ...valid.map((r) => r.aqua_points ?? 0));

  const catalog = useQuery(affiliationCatalogQuery);
  const competedAs = (code: string) => {
    const kind = classifyTeamCode(code, { clubId: athlete.club_id, clubCode: athlete.clubs?.team_code ?? athlete.teams?.code, clubName: athlete.clubs?.full_name ?? athlete.teams?.name, asociacion: athlete.asociacion_name, estado: athlete.estado_name }, catalog.data?.rows ?? []);
    return kind ? `Compitió por: ${COMPETED_AS_LABEL[kind]}` : undefined;
  };
  const clubOf = (r: Res) => r.representation_code ?? r.origin_team ?? athlete.teams?.name ?? "Sin club";
  const clubs = [...new Set(results.map(clubOf))];
  const [club, setClub] = useState("");
  const recent = club ? results.filter((r) => clubOf(r) === club) : results;
  const [openSplit, setOpenSplit] = useState<string | null>(null);

  function standardFor(r: Res) {
    const event = r.events;
    const time = r.final_time_ms;
    if (!event || time == null) return undefined;
    const year = standardSeason(standards, r.meets?.start_date) ?? new Date().getFullYear();
    const s = standards
      .filter((s) => s.distance === event.distance && s.stroke === event.stroke && s.course === r.course && (!s.gender || s.gender === athlete.gender) && standardApplies(s, athlete.birth_date, year))
      .sort((a, b) => (b.season_year != null ? 1 : 0) - (a.season_year != null ? 1 : 0) || a.qualifying_time_ms - b.qualifying_time_ms)[0];
    if (!s) return undefined;
    return { name: s.name, limit: s.qualifying_time_ms, met: time <= s.qualifying_time_ms, diff: time - s.qualifying_time_ms };
  }

  return (
    <div className="space-y-8">
      <Link to="/athletes" className="text-sm text-muted-foreground hover:text-foreground">← Atletas</Link>
      <div className="grid gap-2 sm:flex sm:flex-wrap"><Button asChild variant="outline"><Link to="/entries" search={{athlete:id}}>Inscripciones</Link></Button><Button asChild variant="outline"><Link to="/standards">Marcas mínimas</Link></Button>{[...new Map(results.flatMap(r=>r.meets?[[r.meets.id,r.meets] as const]:[])).values()].map(m=><Button asChild key={m.id} variant="outline" className="h-auto whitespace-normal py-3"><Link to="/meets" search={{meet:m.id}}>{m.name}</Link></Button>)}</div>
      <div className="flex flex-wrap justify-end gap-2">
        <Dialog open={editOpen} onOpenChange={(o) => {
          setEditOpen(o);
          if (o) {
            setEditGender(athlete.gender ?? "none");
            setEditBirthDate(athlete.birth_date ?? "");
            setEditParentalConsent(Boolean(athlete.parental_consent_confirmed));
            setEditAttached((athlete as any).attached_status ?? (athlete.is_unattached ? "U" : "A"));
          }
        }}>
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil />Editar ficha Hy-Tek
          </Button>
          <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
            <DialogHeader>
              <DialogTitle>Ficha de atleta compatible con Hy-Tek</DialogTitle>
              <DialogDescription>
                Datos completos en UTF-8 para la app; se sanitizan automáticamente al exportar .hy3 / .sd3 / .cl2.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={saveHyTekSheet} className="grid gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-first">Nombre *</Label>
                  <Input id="hytek-first" name="first_name" defaultValue={athlete.first_name} required maxLength={20} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-last">Apellido *</Label>
                  <Input id="hytek-last" name="last_name" defaultValue={athlete.last_name} required maxLength={20} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-mi">Inicial 2º nom.</Label>
                  <Input id="hytek-mi" name="middle_initial" defaultValue={athlete.middle_initial ?? ""} maxLength={1} className="uppercase" />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="hytek-pref">Nombre preferido</Label>
                  <Input id="hytek-pref" name="preferred_name" defaultValue={athlete.preferred_name ?? ""} maxLength={40} />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-birth">Fecha de nacimiento *</Label>
                  <Input
                    id="hytek-birth"
                    name="birth_date"
                    type="date"
                    value={editBirthDate}
                    onChange={(e) => setEditBirthDate(e.target.value)}
                    max={new Date().toISOString().slice(0, 10)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-fed">ID Federado / Cédula</Label>
                  <Input id="hytek-fed" name="federation_id" defaultValue={formatRosterCedula(athlete.federation_id) || athlete.federation_id || ""} maxLength={14} placeholder="33.440.206" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-lsc">LSC</Label>
                  <Input id="hytek-lsc" name="lsc_code" defaultValue={hytekNormalized.lscCode} maxLength={2} className="uppercase" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="hytek-country">País (FINA)</Label>
                  <Input id="hytek-country" name="country_code" defaultValue={hytekNormalized.countryCode} maxLength={3} className="uppercase" />
                </div>
                <div className="grid gap-1.5">
                  <Label>Afiliación</Label>
                  <Select value={editAttached} onValueChange={setEditAttached}>
                    <SelectTrigger aria-label="Afiliación Hy-Tek"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A">A (Attached)</SelectItem>
                      <SelectItem value="U">U (Unattached)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label>Género *</Label>
                <Select value={editGender} onValueChange={setEditGender}>
                  <SelectTrigger aria-label="Género del atleta"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sin especificar</SelectItem>
                    <SelectItem value="M">M · Masculino</SelectItem>
                    <SelectItem value="F">F · Femenino</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <AffiliationFields value={affiliation} onChange={setAffiliation} lockClub />
              <p className="text-xs text-muted-foreground">El club se cambia con el traslado de ficha, para conservar tiempos e inscripciones.</p>
              <p className="rounded bg-muted px-3 py-2 text-xs text-muted-foreground">
                Vista previa exportación Hy-Tek: <code>{hytekNormalized.lastName || "—"}, {hytekNormalized.firstName || "—"}</code> · Club <code>{hytekNormalized.teamCode || "SIN"}</code> · LSC <code>{hytekNormalized.lscCode}</code> · País <code>{hytekNormalized.countryCode}</code> · MMDDYYYY <code>{hytekNormalized.birthDateMmDdYyyy || "—"}</code>
              </p>
              {isMinor && (
                <label className="flex items-start gap-2.5 rounded-md border border-amber-300/70 bg-amber-500/12 p-3 text-xs leading-relaxed text-foreground">
                  <Checkbox
                    checked={editParentalConsent}
                    disabled={savingSheet}
                    onCheckedChange={(v) => setEditParentalConsent(v === true)}
                    aria-label="Autorización expresa del padre, madre o representante legal"
                    className="mt-0.5"
                  />
                  <span>{PARENTAL_CONSENT_DECLARATION}</span>
                </label>
              )}
              <Button type="submit" disabled={savingSheet || (isMinor && !editParentalConsent)}>
                {savingSheet && <LoaderCircle className="animate-spin" />}Guardar ficha Hy-Tek
              </Button>
            </form>
          </DialogContent>
        </Dialog>
        <HistoryTransfer athleteId={id} /><AthleteAttendanceReport athleteId={id} title="Seguimiento del atleta" label="PDF de seguimiento" clubId={athlete.club_id??undefined} prepare={async (brand,attendance) => { const [current,logros] = await Promise.all([loadStandardVersions(),loadAchievements(id)]); return athleteProgressPdf(athlete, results, current.data, current.activeVersion,logros,brand,undefined,attendance); }} /><ShareReport kind="athlete" athleteId={id}/><DeleteAthlete id={id} name={`${athlete.first_name} ${athlete.last_name}`} onDeleted={() => navigate({ to: "/athletes" })} />
      </div>
      <section className="grid gap-6 rounded-lg border bg-card p-6 md:grid-cols-[1fr_auto]">
        <div>
          <p className="time text-xs uppercase tracking-widest text-primary">{athlete.clubs?.full_name ?? athlete.teams?.name ?? "Sin club"} {effectiveTeamCode ? `· ${effectiveTeamCode}` : ""}</p>
          <h1 className="mt-1 text-5xl font-bold uppercase leading-none">
            {athlete.first_name} <span className="text-accent">{athlete.last_name}</span>
          </h1>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Badge
              variant={hytekAudit.canExportToMeetManager ? "secondary" : "destructive"}
              className={
                hytekAudit.canExportToMeetManager
                  ? "gap-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                  : "gap-1 bg-amber-500/15 text-amber-300 dark:text-amber-300 border-amber-500/40"
              }
            >
              {hytekAudit.canExportToMeetManager ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {hytekAudit.status}
            </Badge>
            <Badge variant="secondary">{athlete.gender === "F" ? "Femenino" : athlete.gender === "M" ? "Masculino" : "—"}</Badge>
            <Badge variant="secondary">{age != null ? `${age} años` : "Edad desconocida"}</Badge>
            {athlete.federation_id && <Badge variant="secondary" className="time">ID {athlete.federation_id}</Badge>}
            <Badge variant="outline" className="time">LSC {hytekNormalized.lscCode} · {hytekNormalized.countryCode} · {hytekNormalized.attachedStatus}</Badge>
            {athlete.tm_athlete_id && <Badge variant="outline" className="time">{athlete.tm_athlete_id}</Badge>}
            {!athlete.active_status && <Badge variant="destructive">Inactivo</Badge>}
          </div>
          {!hytekAudit.canExportToMeetManager && (
            <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
              Faltan datos obligatorios para exportar a Hy-Tek Meet Manager: {[...hytekAudit.missingFields, ...hytekAudit.invalidFields].join(", ")}.
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-4 text-center md:text-right">
          <Stat label="Pruebas" value={byEvent.length} />
          <Stat label="Nados" value={valid.length} />
          <Stat label="Mejor AQUA" value={totalPts || "—"} accent />
        </div>
      </section>

      {byEvent.length === 0 ? (
        total === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            <p className="font-semibold text-foreground">Este atleta aún no tiene tiempos cargados.</p>
            <p>Si compitió con otro club, sus resultados no están en los archivos que subiste porque fueron exportados solo para tu equipo.</p>
            <p>Sube los resultados completos de la competencia (HY3, CL2, SD3 o PDF con todos los equipos) en <Link to="/import" className="text-primary underline">Importar</Link> y luego pulsa «Buscar historial en otros clubes».</p>
            <div className="flex justify-center"><HistoryTransfer athleteId={id} /></div>
          </div>
        ) : <div className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">Sin marcas válidas en los últimos 9 meses.</div>
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-2xl font-bold uppercase">Mejores marcas</h2>
            <div className="grid gap-2 md:hidden">
              {byEvent.map(([k, list]) => {
                const b = best(list);
                if (!b?.events) return null;
                const std = standardFor(b);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSelected(k)}
                    className={`w-full rounded-xl border bg-card p-3.5 text-left transition-colors ${
                      selected === k ? "border-primary bg-muted/60" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">{eventLabel(b.events.distance, b.events.stroke)}</p>
                        <p className="text-xs text-muted-foreground">{b.course} · {b.meets?.name}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-base font-bold text-primary">{formatTime(b.final_time_ms)}</p>
                        <p className="text-[11px] text-muted-foreground">{b.aqua_points ?? "—"} AQUA</p>
                      </div>
                    </div>
                    {std && (
                      <div className="mt-2 flex items-center justify-between border-t pt-2 text-xs">
                        <span className="font-mono text-muted-foreground">Mínima: {formatTime(std.limit)}</span>
                        <Badge variant={std.met ? "default" : "destructive"} className={std.met ? "bg-success text-primary-foreground" : ""}>
                          {std.met ? "Hizo marca" : `Faltan ${(std.diff / 1000).toFixed(2)} s`}
                        </Badge>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border md:block">
              <table className="w-full text-sm">
                <thead className="bg-secondary text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="p-3">Prueba</th><th className="p-3">Piscina</th><th className="p-3 text-right">Mejor</th><th className="p-3 text-right">AQUA</th><th className="p-3">Competencia</th><th className="p-3">Mínima</th></tr>
                </thead>
                <tbody>
                  {byEvent.map(([k, list]) => {
                    const b = best(list);
                     if (!b?.events) return null;
                    const std = standardFor(b);
                    return (
                      <tr key={k} onClick={() => setSelected(k)} className={`cursor-pointer border-t hover:bg-muted ${selected === k ? "bg-muted" : ""}`}>
                        <td className="p-3 font-medium">{eventLabel(b.events.distance, b.events.stroke)}</td>
                        <td className="p-3 text-muted-foreground">{b.course}</td>
                        <td className="time p-3 text-right text-base font-semibold text-primary">{formatTime(b.final_time_ms)}</td>
                        <td className="time p-3 text-right">{b.aqua_points ?? "—"}</td>
                        <td className="p-3 text-muted-foreground">{b.meets?.name}</td>
                        <td className="p-3">{std ? (
                          <div className="space-y-1">
                            <div className="time font-semibold">{formatTime(std.limit)}</div>
                            <Badge variant={std.met ? "default" : "destructive"} className={std.met ? "bg-success text-primary-foreground" : ""}>
                              {std.met ? "Hizo marca" : `Faltan ${(std.diff / 1000).toFixed(2)} s`}
                            </Badge>
                          </div>
                        ) : <span className="text-xs text-muted-foreground">Sin mínima cargada</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {first?.events && (
            <section className="rounded-lg border bg-card p-5">
              <h2 className="text-2xl font-bold uppercase">Progresión · {eventLabel(first.events.distance, first.events.stroke)} <span className="text-muted-foreground">{first.course}</span></h2>
              <div className="mt-4 h-64">
                <ResponsiveContainer>
                  <LineChart data={series.map((r) => ({ date: r.meets?.start_date ?? "", t: (r.final_time_ms ?? 0) / 1000, meet: r.meets?.name }))}>
                    <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
                    <YAxis reversed domain={["auto", "auto"]} stroke="var(--color-muted-foreground)" fontSize={12} tickFormatter={(v) => formatTime(v * 1000)} width={60} />
                    <Tooltip contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)" }} formatter={(v: number) => formatTime(v * 1000)} labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.meet ?? ""}`} />
                    <Line type="monotone" dataKey="t" stroke="var(--color-chart-1)" strokeWidth={2.5} dot={{ r: 4, fill: "var(--color-chart-2)" }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">El eje está invertido: más arriba = más rápido.</p>
            </section>
          )}
        </>
      )}

      <AthleteTrainingZones key={id} records={results} />
      <RecentAchievements athleteId={id}/>

      <TransferLog athleteId={id} />

      <section>
        <h2 className="mb-3 text-2xl font-bold uppercase">Marcas · mejor a peor <span className="text-base font-normal text-muted-foreground">Últimos 9 meses</span></h2>
        {clubs.length > 1 && (
          <select aria-label="Filtrar por entidad con la que compitió" className="mb-3 h-9 rounded-md border bg-background px-2 text-sm" value={club} onChange={(e) => setClub(e.target.value)}>
            <option value="">Todos (unificado)</option>
            {clubs.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <div className="space-y-2">
          {recent.map((r) => (
            <div key={r.id} className="rounded-lg border bg-card">
              <Button variant="ghost" className="flex h-auto w-full flex-wrap items-center justify-start gap-3 whitespace-normal p-3 text-left" onClick={() => setOpenSplit(openSplit === r.id ? null : r.id)}>
                <span className="w-16 time text-xs text-muted-foreground">{r.meets?.start_date ?? ""}</span>
                <span className="flex-1 font-medium">{r.events ? eventLabel(r.events.distance, r.events.stroke) : "—"} <span className="text-muted-foreground">· {r.meets?.name}</span></span>
                {r.round === "P" && <Badge variant="outline">Elim.</Badge>}
                {r.representation_code && <Badge variant="outline" className="font-mono text-[11px]" title={competedAs(r.representation_code)}>{r.representation_code}</Badge>}
                {r.origin_team && r.origin_team !== r.representation_code && <Badge variant="secondary">Club anterior: {r.origin_team}</Badge>}
                <span className="time text-xs text-muted-foreground">sembrado {formatTime(r.seed_time_ms)}</span>
                <span className="time w-20 text-right font-semibold">{r.is_dq ? <span className="text-destructive">DQ</span> : formatTime(r.final_time_ms)}</span>
                <span className="time w-10 text-right text-accent">{r.place ? `${r.place}º` : ""}</span>
                {r.splits.length > 0 && <span className="text-xs text-primary">{openSplit === r.id ? "▲" : "▼"} parciales</span>}
              </Button>
              {openSplit === r.id && r.splits.length > 0 && <Splits splits={r.splits} />}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Splits({ splits }: { splits: { split_distance: number; cumulative_time_ms: number; lap_time_ms: number | null }[] }) {
  const s = [...splits].sort((a, b) => a.split_distance - b.split_distance);
  return (
    <div className="grid gap-4 border-t p-4 md:grid-cols-2">
      <table className="text-sm">
        <thead className="text-xs uppercase text-muted-foreground"><tr><th className="text-left">Dist.</th><th className="text-right">Acumulado</th><th className="text-right">Parcial</th></tr></thead>
        <tbody>
          {s.map((x) => (
            <tr key={x.split_distance}><td>{x.split_distance} m</td><td className="time text-right">{formatTime(x.cumulative_time_ms)}</td><td className="time text-right text-primary">{formatTime(x.lap_time_ms)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="h-40">
        <ResponsiveContainer>
          <BarChart data={s.map((x) => ({ d: x.split_distance, lap: (x.lap_time_ms ?? 0) / 1000 }))}>
            <XAxis dataKey="d" stroke="var(--color-muted-foreground)" fontSize={11} />
            <YAxis domain={["dataMin - 1", "auto"]} hide />
            <Tooltip contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)" }} formatter={(v: number) => formatTime(v * 1000)} />
            <Bar dataKey="lap" fill="var(--color-chart-1)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div>
      <div className={`time text-3xl font-semibold ${accent ? "text-accent" : ""}`}>{value}</div>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}
