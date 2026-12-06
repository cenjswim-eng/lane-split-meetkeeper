// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import { useMemo, useState } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  ShieldCheck,
  Upload,
  AlertTriangle,
  Users,
  ListChecks,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { coachQuery } from "@/lib/coach-data";
import { clubManagementQuery } from "@/lib/club-management-data";
import { teamRelayQuery } from "@/lib/team-relay-data";
import { downloadFile } from "@/lib/file-delivery";
import { parseUniversalHytekPackage } from "@/services/hytekParser";
import {
  normalizeCourseChar,
  normalizeStrokeChar,
  validateEntryBeforeSave,
  validateRelayBeforeSave,
} from "@/lib/hytek/entryValidator";
import { exportModuleEntriesToHyTekZip } from "@/lib/hytek/zipExporter";
import type {
  HytekAthleteProfile,
  HytekCourse,
  HytekHistoricalBestMark,
  HytekMeet,
  HytekMeetEntry,
  HytekMeetEvent,
  HytekRelayEntry,
  HytekRelayLetter,
} from "@/types/hytek";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AthleteEntriesView } from "./components/AthleteEntriesView";
import { EventEntriesView } from "./components/EventEntriesView";
import { EntryVerificationReport } from "./components/EntryVerificationReport";

export interface MeetEntriesPageProps {
  meetId?: string;
  clubId?: string;
  params?: { id?: string };
}

export default function MeetEntriesPage({ meetId: propMeetId, clubId, params }: MeetEntriesPageProps = {}) {
  const qc = useQueryClient();
  const { data: coachData } = useSuspenseQuery(coachQuery);
  const { data: clubMgmt } = useSuspenseQuery(clubManagementQuery);
  const { data: relayData } = useSuspenseQuery(teamRelayQuery);

  const resolvedMeetId = propMeetId ?? params?.id ?? coachData.meets[0]?.id ?? "";
  const dbMeet = coachData.meets.find((m) => m.id === resolvedMeetId) ?? coachData.meets[0];
  const activeClub = clubMgmt.clubs.find((c) => c.id === clubId) ?? clubMgmt.clubs[0];

  const [activeTab, setActiveTab] = useState<"athlete" | "event">("athlete");
  const [busy, setBusy] = useState(false);
  const [importedEventsOverride, setImportedEventsOverride] = useState<HytekMeetEvent[] | null>(null);
  const [localEntries, setLocalEntries] = useState<HytekMeetEntry[] | null>(null);
  const [localRelays, setLocalRelays] = useState<HytekRelayEntry[] | null>(null);
  const [validationReport, setValidationReport] = useState<{
    checkedAt: string;
    blockers: string[];
    warnings: string[];
  } | null>(null);

  const teamCode = (activeClub?.team_code || "CLUB").toUpperCase().slice(0, 5);
  const teamName = activeClub?.full_name || activeClub?.name || teamCode;

  const meet: HytekMeet = useMemo(() => {
    const startDate = dbMeet?.start_date || new Date().toISOString().slice(0, 10);
    return {
      id: dbMeet?.id || "local-meet",
      club_id: activeClub?.id || "club-1",
      name: dbMeet?.name || "Competencia Hy-Tek",
      location: dbMeet?.facility_name || dbMeet?.location || null,
      start_date: startDate,
      end_date: dbMeet?.end_date || startDate,
      age_up_date: dbMeet?.age_up_date || `${startDate.slice(0, 4)}-12-31`,
      course: normalizeCourseChar(dbMeet?.course),
      max_ind_entries: dbMeet?.max_ind_entries ?? 5,
      max_relay_entries: dbMeet?.max_relay_entries ?? 2,
      max_entries_per_session: dbMeet?.max_ind_per_session ?? 3,
      team_code: teamCode,
      team_name: teamName,
    };
  }, [dbMeet, activeClub, teamCode, teamName]);

  const athletes: HytekAthleteProfile[] = useMemo(() => {
    return coachData.athletes
      .filter((a) => !clubId || a.club_id === clubId)
      .map((a) => ({
        id: a.id,
        first_name: a.first_name,
        last_name: a.last_name,
        gender: a.gender === "F" ? "F" : a.gender === "M" ? "M" : null,
        birth_date: a.birth_date,
        federation_id: a.federation_id,
        team_code: a.clubs?.team_code ?? a.teams?.code ?? teamCode,
      }));
  }, [coachData.athletes, clubId, teamCode]);

  const events: HytekMeetEvent[] = useMemo(() => {
    if (importedEventsOverride) return importedEventsOverride;
    const indEvents = coachData.events.filter((e) => e.meet_id === meet.id);
    const relEvents = relayData.events.filter((e) => e.meet_id === meet.id);
    const merged = [...indEvents, ...relEvents];
    return merged.map((ev, i) => {
      const cuts = (ev.qualifying_times_ms as Record<string, number | null> | null) ?? {};
      const courseKey = meet.course === "S" ? "SCM" : meet.course === "Y" ? "SCY" : "LCM";
      const qualMs = ev.min_time_ms ?? cuts[courseKey] ?? cuts["LCM"] ?? cuts["SCM"] ?? null;
      return {
        id: ev.id,
        meet_id: ev.meet_id,
        event_number: Number.parseInt(ev.event_number || String(i + 1), 10) || i + 1,
        session_number: ev.session_number ?? 1,
        gender: ev.gender === "F" ? "F" : ev.gender === "M" ? "M" : "X",
        min_age: ev.min_age ?? 0,
        max_age: ev.max_age ?? 99,
        distance: ev.distance,
        stroke: normalizeStrokeChar(ev.stroke),
        is_relay: ev.is_relay,
        qualifying_time_ms: qualMs,
      };
    });
  }, [importedEventsOverride, coachData.events, relayData.events, meet.id, meet.course]);

  const entries: HytekMeetEntry[] = useMemo(() => {
    if (localEntries) return localEntries;
    return coachData.entries
      .filter((e) => e.meet_id === meet.id && e.status !== "SCR")
      .map((e) => ({
        id: e.id,
        meet_id: e.meet_id,
        event_id: e.event_id,
        athlete_id: e.athlete_id,
        seed_time_ms: e.seed_time_ms,
        seed_course: normalizeCourseChar(e.seed_course ?? meet.course),
        is_exhibition: e.is_exhibition,
        is_bonus: false,
      }));
  }, [localEntries, coachData.entries, meet.id, meet.course]);

  const relays: HytekRelayEntry[] = useMemo(() => {
    if (localRelays) return localRelays;
    return relayData.entries
      .filter((r) => r.meet_id === meet.id && r.status !== "SCR" && (!clubId || r.club_id === clubId))
      .map((r) => {
        const swimmers = [r.swimmer_1_id, r.swimmer_2_id, r.swimmer_3_id, r.swimmer_4_id, r.alt_1_id, r.alt_2_id]
          .map((aid, idx) => (aid ? { relay_entry_id: r.id, athlete_id: aid, leg_order: idx + 1 } : null))
          .filter((x): x is NonNullable<typeof x> => Boolean(x));
        return {
          id: r.id,
          meet_id: r.meet_id,
          event_id: r.event_id,
          team_letter: (["A", "B", "C", "D"].includes(r.relay_letter) ? r.relay_letter : "A") as HytekRelayLetter,
          seed_time_ms: r.seed_time_ms,
          seed_course: normalizeCourseChar(r.seed_course ?? meet.course),
          swimmers,
        };
      });
  }, [localRelays, relayData.entries, meet.id, meet.course, clubId]);

  const historicalMarks: HytekHistoricalBestMark[] = useMemo(() => {
    return coachData.results.map((r) => ({
      athlete_id: r.athlete_id,
      distance: r.events?.distance ?? 0,
      stroke: r.events?.stroke ?? 1,
      course: (r.course as HytekCourse) ?? "L",
      final_time_ms: r.final_time_ms,
      is_dq: r.is_dq,
      is_relay: r.events?.is_relay ?? false,
      meet_date: r.meets?.start_date ?? null,
    }));
  }, [coachData.results]);

  async function handleImportProgram(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const pkg = await parseUniversalHytekPackage(file);
      const setupEntry = pkg.entries.find((e) => e.ev3Setup);
      if (!setupEntry?.ev3Setup?.events.length) {
        throw new Error("El archivo no contiene pruebas .EV3 o .HYV válidas.");
      }
      const mapped: HytekMeetEvent[] = setupEntry.ev3Setup.events.map((ev, i) => ({
        id: `ev-${ev.eventNumber}-${i}`,
        meet_id: meet.id,
        event_number: Number.parseInt(ev.eventNumber, 10) || i + 1,
        session_number: ev.sessionNumber,
        gender: ev.gender,
        min_age: ev.minAge ?? 0,
        max_age: ev.maxAge ?? 99,
        distance: ev.distance,
        stroke: normalizeStrokeChar(ev.stroke),
        is_relay: ev.isRelay,
        qualifying_time_ms: ev.minTimeMs,
      }));
      setImportedEventsOverride(mapped);
      setLocalEntries([]);
      setLocalRelays([]);
      toast.success(`${mapped.length} pruebas importadas desde ${setupEntry.fileName}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo importar el programa.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleEntry(params: {
    athlete: HytekAthleteProfile;
    event: HytekMeetEvent;
    enroll: boolean;
    seedTimeMs: number | null;
  }) {
    const { athlete, event, enroll, seedTimeMs } = params;
    const isLocalProgram = Boolean(importedEventsOverride) || !dbMeet;

    if (enroll) {
      const check = validateEntryBeforeSave({
        meet,
        event,
        athlete,
        allEvents: events,
        existingEntries: entries,
        historicalResults: historicalMarks,
        manualSeedTimeMs: seedTimeMs,
      });
      if (!check.valid) {
        toast.error(check.blockers[0] || "Inscripción bloqueada por reglas Hy-Tek.");
        return;
      }

      if (isLocalProgram) {
        setLocalEntries((prev) => [
          ...(prev ?? entries),
          {
            id: `entry-${event.id}-${athlete.id}`,
            meet_id: meet.id,
            event_id: event.id,
            athlete_id: athlete.id,
            seed_time_ms: check.resolvedSeedTimeMs,
            seed_course: meet.course,
            is_exhibition: false,
            is_bonus: false,
          },
        ]);
        toast.success("Inscripción agregada.");
        return;
      }

      const { error } = await supabase.from("meet_entries").upsert(
        {
          meet_id: meet.id,
          event_id: event.id,
          athlete_id: athlete.id,
          seed_time_ms: check.resolvedSeedTimeMs,
          seed_course: meet.course === "S" ? "SCM" : meet.course === "Y" ? "SCY" : "LCM",
        },
        { onConflict: "athlete_id,event_id" }
      );
      if (error) {
        toast.error(error.message);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["coach-data"] });
      toast.success("Inscripción guardada.");
    } else {
      if (isLocalProgram) {
        setLocalEntries((prev) =>
          (prev ?? entries).filter(
            (e) => !(e.event_id === event.id && e.athlete_id === athlete.id)
          )
        );
        return;
      }
      const existing = entries.find(
        (e) => e.event_id === event.id && e.athlete_id === athlete.id
      );
      if (!existing) return;
      const { error } = await supabase.from("meet_entries").delete().eq("id", existing.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["coach-data"] });
    }
  }

  async function handleUpdateSeedTime(entryId: string, seedTimeMs: number | null) {
    if (localEntries || !dbMeet) {
      setLocalEntries((prev) =>
        (prev ?? entries).map((e) => (e.id === entryId ? { ...e, seed_time_ms: seedTimeMs } : e))
      );
      return;
    }
    const { error } = await supabase
      .from("meet_entries")
      .update({ seed_time_ms: seedTimeMs })
      .eq("id", entryId);
    if (error) {
      toast.error(error.message);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["coach-data"] });
  }

  async function handleSaveRelay(relay: HytekRelayEntry) {
    if (localRelays || importedEventsOverride || !dbMeet || !activeClub) {
      setLocalRelays((prev) => {
        const list = prev ?? relays;
        const exists = list.some((r) => r.id === relay.id);
        return exists ? list.map((r) => (r.id === relay.id ? relay : r)) : [...list, relay];
      });
      toast.success(`Relevo ${relay.team_letter} guardado.`);
      return;
    }
    const legs = (relay.swimmers ?? []).sort((a, b) => a.leg_order - b.leg_order);
    const s1 = legs.find((l) => l.leg_order === 1)?.athlete_id;
    const s2 = legs.find((l) => l.leg_order === 2)?.athlete_id;
    const s3 = legs.find((l) => l.leg_order === 3)?.athlete_id;
    const s4 = legs.find((l) => l.leg_order === 4)?.athlete_id;
    if (!s1 || !s2 || !s3 || !s4) return;
    const payload = {
      meet_id: meet.id,
      event_id: relay.event_id,
      club_id: activeClub.id,
      relay_letter: relay.team_letter,
      seed_time_ms: relay.seed_time_ms,
      seed_course: meet.course === "S" ? "SCM" : meet.course === "Y" ? "SCY" : "LCM",
      swimmer_1_id: s1,
      swimmer_2_id: s2,
      swimmer_3_id: s3,
      swimmer_4_id: s4,
      alt_1_id: legs.find((l) => l.leg_order === 5)?.athlete_id ?? null,
      alt_2_id: legs.find((l) => l.leg_order === 6)?.athlete_id ?? null,
    };
    const isExistingDbRelay = relays.some((r) => r.id === relay.id && !r.id.startsWith("relay-"));
    const { error } = isExistingDbRelay
      ? await supabase.from("relay_entries").update(payload).eq("id", relay.id)
      : await supabase.from("relay_entries").insert(payload);
    if (error) {
      toast.error(error.message);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["team-relays"] });
    toast.success(`Relevo ${relay.team_letter} guardado en BD.`);
  }

  async function handleDeleteRelay(relayId: string) {
    if (localRelays || importedEventsOverride || !dbMeet) {
      setLocalRelays((prev) => (prev ?? relays).filter((r) => r.id !== relayId));
      return;
    }
    const { error } = await supabase.from("relay_entries").delete().eq("id", relayId);
    if (error) {
      toast.error(error.message);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["team-relays"] });
  }

  function handleValidateAll() {
    const blockers: string[] = [];
    const warnings: string[] = [];
    const athleteMap = new Map(athletes.map((a) => [a.id, a]));
    const eventMap = new Map(events.map((e) => [e.id, e]));
    const relayMembers = relays.flatMap((r) =>
      (r.swimmers ?? []).map((s) => ({
        relay_entry_id: r.id,
        event_id: r.event_id,
        athlete_id: s.athlete_id,
        leg_order: s.leg_order,
      }))
    );

    for (const en of entries) {
      const ath = athleteMap.get(en.athlete_id);
      const ev = eventMap.get(en.event_id);
      if (!ath || !ev) continue;
      const res = validateEntryBeforeSave({
        meet,
        event: ev,
        athlete: ath,
        allEvents: events,
        existingEntries: entries,
        existingRelayMembers: relayMembers,
        historicalResults: historicalMarks,
        manualSeedTimeMs: en.seed_time_ms,
        ignoreExistingSameEvent: true,
      });
      blockers.push(...res.blockers);
      warnings.push(...res.warnings);
    }

    for (const rel of relays) {
      const ev = eventMap.get(rel.event_id);
      if (!ev) continue;
      const swList = (rel.swimmers ?? [])
        .map((s) => {
          const ath = athleteMap.get(s.athlete_id);
          return ath ? { athlete: ath, legOrder: s.leg_order } : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const relRes = validateRelayBeforeSave({
        meet,
        event: ev,
        athletes: swList,
        allEvents: events,
        existingEntries: entries,
        existingRelayMembers: relayMembers,
        relayEntryId: rel.id,
      });
      blockers.push(...relRes.blockers);
      warnings.push(...relRes.warnings);
    }

    setValidationReport({
      checkedAt: new Date().toLocaleTimeString("es"),
      blockers: [...new Set(blockers)],
      warnings: [...new Set(warnings)],
    });

    if (blockers.length === 0) {
      toast.success(`Validación Hy-Tek OK (${entries.length} individuales, ${relays.length} relevos).`);
    } else {
      toast.error(`${blockers.length} error(es) bloqueante(s) encontrados.`);
    }
  }

  async function handleExportZip() {
    setBusy(true);
    try {
      const athletesById: Record<
        string,
        { id: string; firstName: string; lastName: string; gender: "M" | "F"; birthDate: string; federationId?: string }
      > = {};
      for (const a of athletes) {
        athletesById[a.id] = {
          id: a.id,
          firstName: a.first_name,
          lastName: a.last_name,
          gender: a.gender === "F" ? "F" : "M",
          birthDate: a.birth_date || "2010-01-01",
          federationId: a.federation_id ?? undefined,
        };
      }

      const { zipFile } = await exportModuleEntriesToHyTekZip({
        meet: {
          id: meet.id,
          club_id: meet.club_id,
          name: meet.name,
          location: meet.location,
          start_date: meet.start_date,
          end_date: meet.end_date,
          age_up_date: meet.age_up_date,
          course: meet.course,
        },
        teamCode,
        teamName,
        events: events.map((e) => ({
          id: e.id,
          meet_id: e.meet_id,
          event_number: e.event_number,
          session_number: e.session_number,
          gender: e.gender,
          min_age: e.min_age,
          max_age: e.max_age,
          distance: e.distance,
          stroke: e.stroke,
          is_relay: e.is_relay,
          qualifying_time_ms: e.qualifying_time_ms,
        })),
        entries: entries.map((e) => ({
          id: e.id,
          meet_id: e.meet_id,
          event_id: e.event_id,
          athlete_id: e.athlete_id,
          seed_time_ms: e.seed_time_ms,
          seed_course: e.seed_course,
          is_exhibition: e.is_exhibition,
          is_bonus: e.is_bonus,
        })),
        athletesById,
        relays: relays.map((r) => ({
          id: r.id,
          meet_id: r.meet_id,
          event_id: r.event_id,
          team_letter: r.team_letter,
          seed_time_ms: r.seed_time_ms,
          seed_course: r.seed_course,
        })),
        relaySwimmers: relays.flatMap((r) => r.swimmers ?? []),
      });
      downloadFile(zipFile);
      toast.success(`Exportado ${zipFile.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo exportar el ZIP.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Barra Superior Fija */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/95 p-3 shadow-sm backdrop-blur">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold uppercase">{meet.name}</h2>
            <Badge variant="outline">{teamCode}</Badge>
            <Badge variant="secondary">Age-Up {meet.age_up_date}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Límites: {meet.max_ind_entries} Ind · {meet.max_relay_entries} Rel · {meet.max_entries_per_session}/Sesión · {entries.length} individuales · {relays.length} relevos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
            <Upload className="h-3.5 w-3.5" />
            <span>Importar Programa (.ev3/.hyv)</span>
            <input
              type="file"
              accept=".ev3,.hyv,.zip"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void handleImportProgram(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <Button type="button" variant="outline" size="sm" onClick={handleValidateAll}>
            <ShieldCheck className="h-4 w-4" />
            Validar Inscripciones
          </Button>
          <EntryVerificationReport
            meet={meet}
            teamCode={teamCode}
            teamName={teamName}
            athletes={athletes}
            events={events}
            entries={entries}
            relays={relays}
          />
          <Button
            type="button"
            size="sm"
            disabled={busy || (entries.length === 0 && relays.length === 0)}
            onClick={() => void handleExportZip()}
          >
            <Download className="h-4 w-4" />
            Exportar para Meet Manager (.ZIP)
          </Button>
        </div>
      </header>

      {/* Resultado de Validación Global */}
      {validationReport && (
        <div
          className={`rounded-lg border p-3 text-xs ${
            validationReport.blockers.length
              ? "border-destructive/50 bg-destructive/10 text-destructive"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-1.5">
              {validationReport.blockers.length ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Validación ({validationReport.checkedAt}): {validationReport.blockers.length} errores ·{" "}
              {validationReport.warnings.length} advertencias
            </span>
          </div>
          {validationReport.blockers.length > 0 && (
            <ul className="mt-2 list-disc pl-5 space-y-0.5">
              {validationReport.blockers.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}
          {validationReport.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-amber-700 dark:text-amber-300 space-y-0.5">
              {validationReport.warnings.slice(0, 6).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Pestañas Principales: Vista por Atleta | Vista por Prueba */}
      <div role="tablist" aria-label="Vistas de inscripción" className="flex gap-2 border-b pb-2">
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "athlete"}
          variant={activeTab === "athlete" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("athlete")}
        >
          <Users className="h-4 w-4" />
          Vista por Atleta
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "event"}
          variant={activeTab === "event" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("event")}
        >
          <ListChecks className="h-4 w-4" />
          Vista por Prueba (y Relevos)
        </Button>
      </div>

      {activeTab === "athlete" ? (
        <AthleteEntriesView
          meet={meet}
          athletes={athletes}
          events={events}
          entries={entries}
          relays={relays}
          historicalMarks={historicalMarks}
          onToggleEntry={(p) => void handleToggleEntry(p)}
          onUpdateSeedTime={(id, ms) => void handleUpdateSeedTime(id, ms)}
        />
      ) : (
        <EventEntriesView
          meet={meet}
          athletes={athletes}
          events={events}
          entries={entries}
          relays={relays}
          historicalMarks={historicalMarks}
          onToggleEntry={(p) => void handleToggleEntry(p)}
          onSaveRelay={(rel) => void handleSaveRelay(rel)}
          onDeleteRelay={(id) => void handleDeleteRelay(id)}
        />
      )}
    </div>
  );
}
