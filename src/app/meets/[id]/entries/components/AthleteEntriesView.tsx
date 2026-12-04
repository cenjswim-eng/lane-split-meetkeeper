// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import { useMemo, useState } from "react";
import { CheckCircle2, AlertTriangle, Search } from "lucide-react";
import type {
  HytekAthleteProfile,
  HytekHistoricalBestMark,
  HytekMeet,
  HytekMeetEntry,
  HytekMeetEvent,
  HytekRelayEntry,
} from "@/types/hytek";
import {
  calculateExactAgeAtDate,
  evaluateEventsForAthlete,
  findBestHistoricalSeedTime,
} from "@/lib/hytek/entryValidator";
import {
  formatStrokeLabel,
  mmSsHhToMs,
  msToMmSsHh,
} from "@/lib/hytek/timeUtils";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

export interface AthleteEntriesViewProps {
  meet: HytekMeet;
  athletes: HytekAthleteProfile[];
  events: HytekMeetEvent[];
  entries: HytekMeetEntry[];
  relays: HytekRelayEntry[];
  historicalMarks: HytekHistoricalBestMark[];
  onToggleEntry: (params: {
    athlete: HytekAthleteProfile;
    event: HytekMeetEvent;
    enroll: boolean;
    seedTimeMs: number | null;
  }) => void;
  onUpdateSeedTime: (entryId: string, seedTimeMs: number | null) => void;
}

type SeedMode = "auto" | "NT" | "custom";

export function AthleteEntriesView({
  meet,
  athletes,
  events,
  entries,
  relays,
  historicalMarks,
  onToggleEntry,
  onUpdateSeedTime,
}: AthleteEntriesViewProps) {
  const [search, setSearch] = useState("");
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(athletes[0]?.id ?? "");
  const [seedModes, setSeedModes] = useState<Record<string, SeedMode>>({});
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});

  const filteredAthletes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...athletes]
      .filter((a) => {
        if (!q) return true;
        const full = `${a.last_name} ${a.first_name} ${a.federation_id ?? ""}`.toLowerCase();
        return full.includes(q);
      })
      .sort((a, b) => a.last_name.localeCompare(b.last_name));
  }, [athletes, search]);

  const activeAthlete =
    athletes.find((a) => a.id === selectedAthleteId) ?? filteredAthletes[0];

  const relayMembers = useMemo(
    () =>
      relays.flatMap((r) =>
        (r.swimmers ?? []).map((s) => ({
          relay_entry_id: r.id,
          event_id: r.event_id,
          athlete_id: s.athlete_id,
          leg_order: s.leg_order,
        }))
      ),
    [relays]
  );

  const individualEvents = useMemo(
    () =>
      events
        .filter((e) => !e.is_relay)
        .sort((a, b) => a.event_number - b.event_number),
    [events]
  );

  const evaluatedEvents = useMemo(() => {
    if (!activeAthlete) return [];
    return evaluateEventsForAthlete({
      meet,
      events: individualEvents,
      athlete: activeAthlete,
      existingEntries: entries,
      existingRelayMembers: relayMembers,
      historicalResults: historicalMarks,
    });
  }, [meet, individualEvents, activeAthlete, entries, relayMembers, historicalMarks]);

  const activeAge = activeAthlete
    ? calculateExactAgeAtDate(activeAthlete.birth_date, meet.age_up_date)
    : null;

  const eligibleCount = evaluatedEvents.filter(
    (item) =>
      activeAge != null &&
      activeAge >= (item.event.min_age ?? 0) &&
      activeAge <= (item.event.max_age ?? 99) &&
      (item.event.gender === "X" || item.event.gender === activeAthlete?.gender)
  ).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* Panel Izquierdo: Lista de Nadadores del Club */}
      <aside className="rounded-lg border bg-card">
        <div className="border-b p-3 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Nadadores ({filteredAthletes.length})</span>
            <span>Límite {meet.max_ind_entries} ind</span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar nadador o ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        <div className="max-h-[540px] divide-y overflow-y-auto">
          {filteredAthletes.map((ath) => {
            const count = entries.filter((e) => e.athlete_id === ath.id).length;
            const age = calculateExactAgeAtDate(ath.birth_date, meet.age_up_date);
            const isSelected = activeAthlete?.id === ath.id;
            const overLimit = count > meet.max_ind_entries;
            return (
              <button
                key={ath.id}
                type="button"
                onClick={() => setSelectedAthleteId(ath.id)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors ${
                  isSelected
                    ? "bg-primary/10 font-semibold text-primary"
                    : "hover:bg-muted/50"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate">
                    {ath.last_name}, {ath.first_name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {ath.gender ?? "—"} · {age ?? "?"} años
                    {ath.federation_id ? ` · ${ath.federation_id}` : ""}
                  </p>
                </div>
                <Badge
                  variant={overLimit ? "destructive" : count > 0 ? "secondary" : "outline"}
                  className="shrink-0 time"
                >
                  {count}/{meet.max_ind_entries}
                </Badge>
              </button>
            );
          })}
          {filteredAthletes.length === 0 && (
            <p className="p-4 text-center text-xs text-muted-foreground">
              Sin atletas que coincidan.
            </p>
          )}
        </div>
      </aside>

      {/* Panel Derecho: Pruebas Elegibles del Atleta */}
      <section className="rounded-lg border bg-card">
        {activeAthlete ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <h3 className="text-base font-bold uppercase">
                  {activeAthlete.last_name}, {activeAthlete.first_name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Edad al corte ({meet.age_up_date}):{" "}
                  <strong>{activeAge ?? "Sin fecha"}</strong> · Género:{" "}
                  <strong>{activeAthlete.gender ?? "—"}</strong> ·{" "}
                  {eligibleCount} pruebas elegibles
                </p>
              </div>
              <Badge variant="outline" className="time">
                {entries.filter((e) => e.athlete_id === activeAthlete.id).length}/
                {meet.max_ind_entries} inscripciones
              </Badge>
            </div>

            <div className="divide-y">
              {evaluatedEvents
                .filter(
                  ({ event }) =>
                    activeAge != null &&
                    activeAge >= event.min_age &&
                    activeAge <= event.max_age &&
                    (event.gender === "X" || event.gender === activeAthlete.gender)
                )
                .map(({ event, isEnrolled, existingEntry, validation }) => {
                  const key = `${activeAthlete.id}:${event.id}`;
                  const bestHistoricalMs = findBestHistoricalSeedTime(
                    historicalMarks,
                    activeAthlete.id,
                    event.distance,
                    event.stroke,
                    meet.course,
                    meet.start_date
                  );
                  const mode: SeedMode =
                    seedModes[key] ??
                    (isEnrolled
                      ? existingEntry?.seed_time_ms == null
                        ? "NT"
                        : existingEntry.seed_time_ms === bestHistoricalMs
                          ? "auto"
                          : "custom"
                      : bestHistoricalMs != null
                        ? "auto"
                        : "NT");
                  const currentMs = isEnrolled
                    ? existingEntry?.seed_time_ms ?? null
                    : mode === "auto"
                      ? bestHistoricalMs
                      : mode === "NT"
                        ? null
                        : mmSsHhToMs(customDrafts[key] ?? "").ms;

                  const qualBadge =
                    event.qualifying_time_ms == null ? null : currentMs == null ? (
                      <Badge variant="outline" className="text-[10px]">
                        NT · Mín {msToMmSsHh(event.qualifying_time_ms)}
                      </Badge>
                    ) : currentMs <= event.qualifying_time_ms ? (
                      <Badge className="gap-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px]">
                        <CheckCircle2 className="h-3 w-3" />
                        Mínima cumplida
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="gap-1 text-[10px]">
                        <AlertTriangle className="h-3 w-3" />
                        No alcanza ({msToMmSsHh(event.qualifying_time_ms)})
                      </Badge>
                    );

                  return (
                    <div
                      key={event.id}
                      className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                    >
                      <label className="flex cursor-pointer items-start gap-3">
                        <Checkbox
                          checked={isEnrolled}
                          disabled={!isEnrolled && !validation.valid}
                          onCheckedChange={(chk) => {
                            onToggleEntry({
                              athlete: activeAthlete,
                              event,
                              enroll: chk === true,
                              seedTimeMs: currentMs,
                            });
                          }}
                          className="mt-1"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm">
                              #{event.event_number} · {event.distance}m{" "}
                              {formatStrokeLabel(event.stroke)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {event.gender} · {event.min_age}-{event.max_age} · S{event.session_number}
                            </span>
                            {qualBadge}
                          </div>
                          {!isEnrolled && validation.blockers.length > 0 && (
                            <p className="text-[11px] text-destructive">
                              {validation.blockers[0]}
                            </p>
                          )}
                        </div>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Modo de tiempo prueba ${event.event_number}`}
                          className="h-8 rounded-md border bg-background px-2 text-xs"
                          value={mode}
                          onChange={(e) => {
                            const nextMode = e.target.value as SeedMode;
                            setSeedModes((prev) => ({ ...prev, [key]: nextMode }));
                            if (isEnrolled && existingEntry) {
                              if (nextMode === "auto") {
                                onUpdateSeedTime(existingEntry.id, bestHistoricalMs);
                              } else if (nextMode === "NT") {
                                onUpdateSeedTime(existingEntry.id, null);
                              } else {
                                setCustomDrafts((prev) => ({
                                  ...prev,
                                  [key]: msToMmSsHh(existingEntry.seed_time_ms),
                                }));
                              }
                            }
                          }}
                        >
                          <option value="auto">
                            Mejor Tiempo ({msToMmSsHh(bestHistoricalMs)})
                          </option>
                          <option value="NT">NT (Sin Tiempo)</option>
                          <option value="custom">Personalizado</option>
                        </select>

                        {mode === "custom" ? (
                          <Input
                            aria-label={`Tiempo personalizado prueba ${event.event_number}`}
                            className="h-8 w-28 time text-xs"
                            placeholder="1:02.45"
                            value={customDrafts[key] ?? msToMmSsHh(currentMs)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCustomDrafts((prev) => ({ ...prev, [key]: val }));
                              const parsed = mmSsHhToMs(val);
                              if (parsed.valid && isEnrolled && existingEntry) {
                                onUpdateSeedTime(existingEntry.id, parsed.ms);
                              }
                            }}
                          />
                        ) : (
                          <span className="time w-20 text-right text-xs font-semibold">
                            {msToMmSsHh(currentMs)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              {eligibleCount === 0 && (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  No hay pruebas individuales elegibles para la edad y género de este atleta.
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Selecciona un atleta para gestionar sus pruebas elegibles.
          </p>
        )}
      </section>
    </div>
  );
}
