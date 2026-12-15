import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Trash2, Trophy, Upload } from "lucide-react";
import { toast } from "sonner";
import { FEVEDA_LSCS } from "@/data/fevedaClubs";
import { useSwimCategories } from "@/lib/categories";
import { rankingAssociationLabel } from "@/lib/general-ranking";
import { deleteRankingMeet, rankingBoardQuery, rankingOptionsQuery, setTeamAssociation } from "@/lib/general-ranking-data";
import { eventLabel, formatTime } from "@/lib/swim";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Search = {
  season?: number | undefined;
  course?: string | undefined;
  event?: string | undefined;
  gender?: string | undefined;
  assoc?: string | undefined;
  ageMin?: number | undefined;
  ageMax?: number | undefined;
  meet?: string | undefined;
};
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const int = (v: unknown) => { const n = Number(v); return v != null && v !== "" && Number.isInteger(n) ? n : undefined; };

export const Route = createFileRoute("/_authenticated/general-ranking")({
  staticData: { sitemap: false },
  validateSearch: (search: Record<string, unknown>): Search => ({
    season: int(search["season"]), course: text(search["course"]), event: text(search["event"]), gender: text(search["gender"]),
    assoc: text(search["assoc"]), ageMin: int(search["ageMin"]), ageMax: int(search["ageMax"]), meet: text(search["meet"]),
  }),
  head: () => ({ meta: [
    { title: "Ranking General — Swim Lane Coach" },
    { name: "description", content: "Ranking de los torneos leídos, filtrado por asociación y por edad, separado de los atletas del club." },
    { property: "og:title", content: "Ranking General — Swim Lane Coach" },
    { property: "og:description", content: "Ranking por asociación y edad con las marcas de los torneos leídos." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(rankingOptionsQuery),
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-sm text-destructive">No se pudo abrir el ranking: {error instanceof Error ? error.message : "inténtalo de nuevo."}</p>,
  notFoundComponent: () => <p className="text-sm text-muted-foreground">No se encontró el ranking.</p>,
  component: GeneralRanking,
});

const ALL = "all";
const NONE = "none";
const COURSE_LABEL: Record<string, string> = { LCM: "Piscina 50 m", SCM: "Piscina 25 m", SCY: "Yardas" };
const meetDay = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

function GeneralRanking() {
  const { data: options } = useSuspenseQuery(rankingOptionsQuery);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const categories = useSwimCategories();
  const [busy, setBusy] = useState<string | null>(null);
  const set = (patch: Search) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  const seasons = [...new Set(options.events.map((e) => e.season_year))].sort((a, b) => b - a);
  const season = search.season != null && seasons.includes(search.season) ? search.season : seasons[0];
  const seasonEvents = options.events.filter((e) => e.season_year === season);
  const courses = [...new Set(seasonEvents.map((e) => e.course))];
  const course = search.course && courses.includes(search.course) ? search.course : courses[0];
  const events = seasonEvents.filter((e) => e.course === course).sort((a, b) => a.stroke - b.stroke || a.distance - b.distance);
  const event = events.find((e) => `${e.distance}-${e.stroke}` === search.event) ?? events[0];
  const meets = options.meets.filter((m) => m.season_year === season);
  const associations = [...new Set(options.teams.map((t) => t.association).filter(Boolean))].sort();
  const hasUnassigned = options.teams.some((t) => !t.association);
  const assignable = [...new Set([...Object.keys(FEVEDA_LSCS), ...associations])].sort();

  const gender = search.gender === "F" || search.gender === "M" ? search.gender : null;
  const association = search.assoc === NONE ? "" : search.assoc && associations.includes(search.assoc) ? search.assoc : null;
  const ageMin = search.ageMin ?? null;
  const ageMax = search.ageMax ?? null;
  const meetKey = search.meet && meets.some((m) => m.meet_key === search.meet) ? search.meet : null;
  const categoryIndex = categories.findIndex((c) => (c.age_min ?? null) === ageMin && (c.age_max ?? null) === ageMax);
  const categoryValue = ageMin == null && ageMax == null ? ALL : categoryIndex >= 0 ? String(categoryIndex) : "custom";

  const board = useQuery({
    ...rankingBoardQuery({ season: season ?? 0, course: course ?? "", distance: event?.distance ?? 0, stroke: event?.stroke ?? 0, gender, association, ageMin, ageMax, meetKey }),
    enabled: Boolean(event),
    placeholderData: keepPreviousData,
  });
  const rows = board.data ?? [];

  async function run(key: string, action: () => Promise<void>, done: string) {
    setBusy(key);
    try { await action(); await qc.invalidateQueries({ queryKey: ["general-ranking"] }); toast.success(done); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(null); }
  }

  const header = <header className="space-y-1">
    <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight"><Trophy className="h-7 w-7 shrink-0 text-primary" />Ranking General</h1>
    <p className="text-sm text-muted-foreground">Marcas de todos los nadadores de los torneos que has leído, filtradas por asociación y por edad. Este panel es independiente de los atletas y resultados de tu club.</p>
  </header>;

  if (!options.total || !event || season == null || !course) return <div className="max-w-3xl space-y-6">
    {header}
    <div className="space-y-3 rounded-xl border bg-card p-6">
      <p className="font-semibold">Aún no hay torneos en el ranking.</p>
      <p className="text-sm text-muted-foreground">Lee un torneo desde un enlace o sube un archivo de resultados y deja marcada la opción «Guardar también el torneo completo en el Ranking General».</p>
      <Button asChild><Link to="/import"><Upload />Leer resultados</Link></Button>
    </div>
  </div>;

  return <div className="space-y-6">
    {header}

    <section aria-label="Filtros" className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 lg:grid-cols-4">
      <div className="space-y-1"><Label>Temporada</Label>
        <Select value={String(season)} onValueChange={(v) => set({ season: Number(v), course: undefined, event: undefined, meet: undefined })}>
          <SelectTrigger aria-label="Temporada"><SelectValue /></SelectTrigger>
          <SelectContent>{seasons.map((s) => <SelectItem key={s} value={String(s)}>{s}</SelectItem>)}</SelectContent>
        </Select></div>
      <div className="space-y-1"><Label>Piscina</Label>
        <Select value={course} onValueChange={(v) => set({ course: v, event: undefined })}>
          <SelectTrigger aria-label="Piscina"><SelectValue /></SelectTrigger>
          <SelectContent>{courses.map((c) => <SelectItem key={c} value={c}>{COURSE_LABEL[c] ?? c}</SelectItem>)}</SelectContent>
        </Select></div>
      <div className="space-y-1"><Label>Prueba</Label>
        <Select value={`${event.distance}-${event.stroke}`} onValueChange={(v) => set({ event: v })}>
          <SelectTrigger aria-label="Prueba"><SelectValue /></SelectTrigger>
          <SelectContent>{events.map((e) => <SelectItem key={`${e.distance}-${e.stroke}`} value={`${e.distance}-${e.stroke}`}>{eventLabel(e.distance, e.stroke)}</SelectItem>)}</SelectContent>
        </Select></div>
      <div className="space-y-1"><Label>Sexo</Label>
        <Select value={gender ?? ALL} onValueChange={(v) => set({ gender: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Sexo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Todos</SelectItem><SelectItem value="F">Femenino</SelectItem><SelectItem value="M">Masculino</SelectItem></SelectContent>
        </Select></div>
      <div className="space-y-1"><Label>Asociación</Label>
        <Select value={association === "" ? NONE : association ?? ALL} onValueChange={(v) => set({ assoc: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Asociación"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las asociaciones</SelectItem>
            {associations.map((a) => <SelectItem key={a} value={a}>{rankingAssociationLabel(a)}</SelectItem>)}
            {hasUnassigned && <SelectItem value={NONE}>Sin asociación</SelectItem>}
          </SelectContent>
        </Select></div>
      <div className="space-y-1"><Label>Categoría de edad</Label>
        <Select value={categoryValue} onValueChange={(v) => {
          const c = v === ALL ? undefined : categories[Number(v)];
          if (v === ALL || c) void set({ ageMin: c?.age_min ?? undefined, ageMax: c?.age_max ?? undefined });
        }}>
          <SelectTrigger aria-label="Categoría de edad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las edades</SelectItem>
            {categories.map((c, i) => <SelectItem key={c.name} value={String(i)}>{c.label}</SelectItem>)}
            {categoryValue === "custom" && <SelectItem value="custom">Edades elegidas</SelectItem>}
          </SelectContent>
        </Select></div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><Label htmlFor="age-min">Edad desde</Label>
          <Input id="age-min" type="number" inputMode="numeric" min={0} max={120} placeholder="—" value={ageMin ?? ""} onChange={(e) => set({ ageMin: int(e.target.value) })} /></div>
        <div className="space-y-1"><Label htmlFor="age-max">Edad hasta</Label>
          <Input id="age-max" type="number" inputMode="numeric" min={0} max={120} placeholder="—" value={ageMax ?? ""} onChange={(e) => set({ ageMax: int(e.target.value) })} /></div>
      </div>
      <div className="space-y-1"><Label>Torneo</Label>
        <Select value={meetKey ?? ALL} onValueChange={(v) => set({ meet: v === ALL ? undefined : v })}>
          <SelectTrigger aria-label="Torneo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Todos los torneos</SelectItem>{meets.map((m) => <SelectItem key={m.meet_key} value={m.meet_key}>{m.meet_name}</SelectItem>)}</SelectContent>
        </Select></div>
      <p className="text-xs text-muted-foreground col-span-2 lg:col-span-4">La edad es la que cumple el nadador al 31 de diciembre de {season}. Al filtrar por edad no aparecen los nadadores cuya edad no consta en el torneo.</p>
    </section>

    <section aria-label="Clasificación" className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b p-4">
        <h2 className="text-lg font-bold">{eventLabel(event.distance, event.stroke)} · {COURSE_LABEL[course] ?? course}</h2>
        <p className="text-sm text-muted-foreground" data-testid="ranking-count">{board.isPending ? "Cargando…" : `${rows.length} nadadores · mejor marca de cada uno`}</p>
      </div>
      {board.isError ? <p className="p-4 text-sm text-destructive">No se pudo cargar la clasificación.</p>
        : !board.isPending && rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Ningún nadador cumple estos filtros.</p>
        : <ol className="divide-y">
          {rows.map((r) => <li key={r.swimmer_key} data-testid="ranking-row" className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
            <span className="text-center text-lg font-bold tabular-nums text-primary">{r.place}</span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{r.last_name}, {r.first_name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {[r.age != null ? `${r.age} años` : "Edad sin dato", r.team_name || r.team_code || "Sin equipo", r.association ? rankingAssociationLabel(r.association) : "Sin asociación"].join(" · ")}
              </p>
              <p className="truncate text-xs text-muted-foreground">{r.meet_name}{r.meet_date ? ` · ${meetDay(r.meet_date)}` : ""}</p>
            </div>
            <span className="font-mono text-base font-bold tabular-nums">{formatTime(r.time_ms)}</span>
          </li>)}
        </ol>}
    </section>

    <section aria-label="Equipos y asociaciones" className="space-y-3 rounded-xl border bg-card p-4">
      <div><h2 className="text-lg font-bold">Equipos y asociaciones</h2>
        <p className="text-sm text-muted-foreground">Corrige la asociación de un equipo si el torneo no la indica. Solo cambia este ranking.</p></div>
      <ul className="max-h-96 divide-y overflow-y-auto">
        {[...options.teams].sort((a, b) => Number(Boolean(a.association)) - Number(Boolean(b.association)) || a.team_code.localeCompare(b.team_code)).map((t) => <li key={`${t.team_code}|${t.association}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{t.team_name || t.team_code || "Sin equipo"}</p>
            <p className="truncate text-xs text-muted-foreground">{t.team_code || "—"} · {t.swimmers} {t.swimmers === 1 ? "nadador" : "nadadores"}</p></div>
          <Select value={t.association || NONE} disabled={busy === `team:${t.team_code}`} onValueChange={(v) => run(`team:${t.team_code}`, () => setTeamAssociation(t.team_code, v === NONE ? null : v), "Asociación actualizada.")}>
            <SelectTrigger className="w-40 sm:w-56" aria-label={`Asociación de ${t.team_name || t.team_code || "sin equipo"}`}><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={NONE}>Sin asociación</SelectItem>{assignable.map((a) => <SelectItem key={a} value={a}>{rankingAssociationLabel(a)}</SelectItem>)}</SelectContent>
          </Select>
        </li>)}
      </ul>
    </section>

    <section aria-label="Torneos guardados" className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-bold">Torneos guardados</h2>
      <ul className="divide-y">
        {options.meets.map((m) => <li key={m.meet_key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{m.meet_name}</p>
            <p className="truncate text-xs text-muted-foreground">{meetDay(m.meet_date)} · {m.swimmers} nadadores · {m.swims} marcas</p></div>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="ghost" size="icon" disabled={busy === `meet:${m.meet_key}`} aria-label={`Quitar ${m.meet_name} del ranking`}><Trash2 /></Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>¿Quitar este torneo del ranking?</AlertDialogTitle>
                <AlertDialogDescription>Se borran las {m.swims} marcas de «{m.meet_name}» del Ranking General. Los resultados de tus atletas en el club no cambian.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={() => run(`meet:${m.meet_key}`, () => deleteRankingMeet(m.meet_key), "Torneo quitado del ranking.")}>Quitar torneo</AlertDialogAction></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </li>)}
      </ul>
    </section>
  </div>;
}
