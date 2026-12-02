import { useMemo, useState } from "react";
import { Plus, Trash2, Users } from "lucide-react";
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
  findBestHistoricalSeedTime,
  validateEntryBeforeSave,
} from "@/lib/hytek/entryValidator";
import {
  formatStrokeLabel,
  msToMmSsHh,
} from "@/lib/hytek/timeUtils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RelayBuilderModal } from "./RelayBuilderModal";

export interface EventEntriesViewProps {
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
  onSaveRelay: (relay: HytekRelayEntry) => void;
  onDeleteRelay: (relayId: string) => void;
}

export function EventEntriesView({
  meet,
  athletes,
  events,
  entries,
  relays,
  historicalMarks,
  onToggleEntry,
  onSaveRelay,
  onDeleteRelay,
}: EventEntriesViewProps) {
  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => a.event_number - b.event_number),
    [events]
  );
  const [selectedEventId, setSelectedEventId] = useState<string>(sortedEvents[0]?.id ?? "");
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [editingRelay, setEditingRelay] = useState<HytekRelayEntry | null>(null);

  const activeEvent = sortedEvents.find((e) => e.id === selectedEventId) ?? sortedEvents[0];
  const athleteMap = useMemo(() => new Map(athletes.map((a) => [a.id, a])), [athletes]);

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

  const enrolledInEvent = useMemo(
    () => (activeEvent ? entries.filter((e) => e.event_id === activeEvent.id) : []),
    [entries, activeEvent]
  );

  const relaysInEvent = useMemo(
    () => (activeEvent ? relays.filter((r) => r.event_id === activeEvent.id) : []),
    [relays, activeEvent]
  );

  const eligibleCandidates = useMemo(() => {
    if (!activeEvent || activeEvent.is_relay) return [];
    return athletes
      .filter((ath) => {
        if (entries.some((e) => e.event_id === activeEvent.id && e.athlete_id === ath.id)) {
          return false;
        }
        const check = validateEntryBeforeSave({
          meet,
          event: activeEvent,
          athlete: ath,
          allEvents: events,
          existingEntries: entries,
          existingRelayMembers: relayMembers,
          historicalResults: historicalMarks,
        });
        return check.valid;
      })
      .sort((a, b) => a.last_name.localeCompare(b.last_name));
  }, [activeEvent, athletes, entries, meet, events, relayMembers, historicalMarks]);

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* Panel Izquierdo: Programa de Pruebas */}
      <aside className="rounded-lg border bg-card">
        <div className="border-b px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Programa de Pruebas ({sortedEvents.length})
        </div>
        <div className="max-h-[540px] divide-y overflow-y-auto">
          {sortedEvents.map((ev) => {
            const count = ev.is_relay
              ? relays.filter((r) => r.event_id === ev.id).length
              : entries.filter((e) => e.event_id === ev.id).length;
            const selected = activeEvent?.id === ev.id;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => setSelectedEventId(ev.id)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors ${
                  selected ? "bg-primary/10 font-semibold text-primary" : "hover:bg-muted/50"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate">
                    #{ev.event_number} · {ev.distance}m {formatStrokeLabel(ev.stroke, ev.is_relay)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {ev.gender === "X" ? "Mixto" : ev.gender} · {ev.min_age}-{ev.max_age} · Sesión {ev.session_number}
                  </p>
                </div>
                <Badge variant={count > 0 ? "secondary" : "outline"} className="shrink-0 time">
                  {count} {ev.is_relay ? "rel" : "ins"}
                </Badge>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Panel Derecho: Nadadores Inscritos / Relevos */}
      <section className="rounded-lg border bg-card">
        {activeEvent ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <h3 className="text-base font-bold uppercase">
                  Prueba #{activeEvent.event_number} · {activeEvent.distance}m{" "}
                  {formatStrokeLabel(activeEvent.stroke, activeEvent.is_relay)}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {activeEvent.gender === "X" ? "Mixto" : activeEvent.gender} ·{" "}
                  {activeEvent.min_age}-{activeEvent.max_age} años · Sesión{" "}
                  {activeEvent.session_number}
                  {activeEvent.qualifying_time_ms
                    ? ` · Marca Mínima: ${msToMmSsHh(activeEvent.qualifying_time_ms)}`
                    : ""}
                </p>
              </div>
              {activeEvent.is_relay && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingRelay(null);
                    setRelayModalOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Relevo (A/B/C)
                </Button>
              )}
            </div>

            {!activeEvent.is_relay ? (
              <div className="space-y-4 p-4">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                    Inscritos en esta prueba ({enrolledInEvent.length})
                  </p>
                  <div className="divide-y rounded-md border">
                    {enrolledInEvent.map((en) => {
                      const ath = athleteMap.get(en.athlete_id);
                      const age = ath
                        ? calculateExactAgeAtDate(ath.birth_date, meet.age_up_date)
                        : null;
                      return (
                        <div
                          key={en.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold">
                              {ath ? `${ath.last_name}, ${ath.first_name}` : en.athlete_id}
                            </p>
                            <p className="text-muted-foreground">
                              {ath?.gender ?? "—"} · {age ?? "?"} años
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="time font-semibold">
                              {msToMmSsHh(en.seed_time_ms)}
                            </span>
                            {ath && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label="Quitar inscripción"
                                onClick={() =>
                                  onToggleEntry({
                                    athlete: ath,
                                    event: activeEvent,
                                    enroll: false,
                                    seedTimeMs: en.seed_time_ms,
                                  })
                                }
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {enrolledInEvent.length === 0 && (
                      <p className="p-4 text-center text-xs text-muted-foreground">
                        Sin nadadores inscritos en esta prueba todavía.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                    Agregar nadadores elegibles ({eligibleCandidates.length})
                  </p>
                  <div className="max-h-56 divide-y overflow-y-auto rounded-md border">
                    {eligibleCandidates.map((ath) => {
                      const seed = findBestHistoricalSeedTime(
                        historicalMarks,
                        ath.id,
                        activeEvent.distance,
                        activeEvent.stroke,
                        meet.course,
                        meet.start_date
                      );
                      return (
                        <div
                          key={ath.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-medium">
                              {ath.last_name}, {ath.first_name}
                            </p>
                            <p className="text-muted-foreground">
                              Auto-Seed: <span className="time">{msToMmSsHh(seed)}</span>
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              onToggleEntry({
                                athlete: ath,
                                event: activeEvent,
                                enroll: true,
                                seedTimeMs: seed,
                              })
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Inscribir
                          </Button>
                        </div>
                      );
                    })}
                    {eligibleCandidates.length === 0 && (
                      <p className="p-3 text-center text-xs text-muted-foreground">
                        No quedan nadadores disponibles que cumplan edad, género y límites.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 p-4">
                {relaysInEvent.map((rel) => (
                  <div key={rel.id} className="rounded-md border p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-bold text-sm">
                        <Users className="h-4 w-4 text-primary" />
                        Relevo {rel.team_letter} ·{" "}
                        <span className="time">{msToMmSsHh(rel.seed_time_ms)}</span>
                      </span>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingRelay(rel);
                            setRelayModalOpen(true);
                          }}
                        >
                          Editar
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Eliminar relevo ${rel.team_letter}`}
                          onClick={() => onDeleteRelay(rel.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {(rel.swimmers ?? [])
                        .sort((a, b) => a.leg_order - b.leg_order)
                        .map((sw) => {
                          const ath = athleteMap.get(sw.athlete_id);
                          return (
                            <p key={sw.leg_order} className="text-muted-foreground">
                              <strong>
                                {sw.leg_order <= 4
                                  ? `Posta #${sw.leg_order}`
                                  : `Suplente #${sw.leg_order - 4}`}
                                :
                              </strong>{" "}
                              {ath ? `${ath.last_name}, ${ath.first_name}` : sw.athlete_id}
                            </p>
                          );
                        })}
                    </div>
                  </div>
                ))}
                {relaysInEvent.length === 0 && (
                  <p className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                    Sin relevos declarados para esta prueba. Pulsa «Nuevo Relevo (A/B/C)» para armar la cuarteta y suplentes.
                  </p>
                )}
              </div>
            )}

            {activeEvent.is_relay && (
              <RelayBuilderModal
                key={`${activeEvent.id}-${editingRelay?.id ?? "new"}-${relayModalOpen}`}
                open={relayModalOpen}
                onOpenChange={setRelayModalOpen}
                meet={meet}
                event={activeEvent}
                athletes={athletes}
                allEvents={events}
                existingEntries={entries}
                existingRelays={relays}
                initialRelay={editingRelay}
                onSaveRelay={onSaveRelay}
              />
            )}
          </>
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Importa o crea un programa de pruebas para comenzar.
          </p>
        )}
      </section>
    </div>
  );
}
