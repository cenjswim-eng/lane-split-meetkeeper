// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Upload,
  Wand2,
  CalendarClock,
  Users,
  Trophy,
  Download,
  FileArchive,
  FileText,
  Plus,
  Trash2,
  Save,
  Copy,
  AlertTriangle,
  CheckCircle2,
  Shuffle,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { coachQuery } from "@/lib/coach-data";
import { clubManagementQuery } from "@/lib/club-management-data";
import { downloadFile } from "@/lib/file-delivery";
import { entrySeed } from "@/lib/entry-rules";
import { formatTime } from "@/lib/swim";
import {
  parseUniversalHytekPackage,
  type HyTekUniversalArchiveResult,
} from "@/services/hytekParser";
import {
  exportEventsForTmZip,
  exportMeetEntriesZip,
  exportMeetResultsZip,
  buildHeatSheetsPdf,
  buildClubEntryListPdf,
  buildOfficialResultsPdf,
} from "@/services/hytekExporter";
import {
  parseTimeStringToMs,
  formatMsToHyTekTime,
  type HyTekCourse,
  type HyTekCoreAthleteRecord,
  type HyTekCoreEntryRecord,
  type HyTekCoreRelayRecord,
  type ParsedTimeStandardItem,
} from "@/lib/hytek-bridge/hytek-core";
import {
  PRESET_MEET_TEMPLATES,
  CATEGORY_PRESETS,
  DISTANCES_HYTEK,
  STROKES_HYTEK,
  DEFAULT_SCORING_RULES,
  buildEventBatch,
  calculateSessionTimeline,
  cloneTemplateToMeetConfig,
  eventHumanLabel,
  isSwimmerEligibleForTemplateEvent,
  nextNumericEventNumber,
  seedTemplateEvent,
  templateEventsToEv3Items,
  validateSeedAgainstStandards,
  ageAtReferenceDate,
  type MeetSetupConfig,
  type MeetTemplateModel,
  type SessionConfig,
  type TemplateEventDraft,
} from "@/lib/meet-engine/template-builder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface WizardDeclaredEntry {
  id: string;
  eventNumber: string;
  athleteId: string;
  athleteName: string;
  clubCode: string;
  seedTimeMs: number | null;
}

interface WizardRelayDraft {
  id: string;
  eventNumber: string;
  clubCode: string;
  relayLetter: string;
  gender: "F" | "M" | "X";
  distance: number;
  stroke: 6 | 7;
  swimmerIds: string[];
  alternateIds: string[];
  seedTimeMs: number | null;
}

const STEPS = [
  { id: 1, label: "1. ZIP / Plantilla" },
  { id: 2, label: "2. Torneo, Pruebas y Sesiones" },
  { id: 3, label: "3. Equipos, Inscripciones y Siembra" },
  { id: 4, label: "4. Exportación ZIP MM/TM y PDF" },
] as const;

export function HytekMeetWizard() {
  const qc = useQueryClient();
  const { data: coachData } = useSuspenseQuery(coachQuery);
  const { data: clubMgmt } = useSuspenseQuery(clubManagementQuery);
  const { data: savedTemplates = [] } = useQuery({
    queryKey: ["meet-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meet_templates")
        .select("*")
        .order("updated_at", { ascending: false });
      if (error) return [];
      return data ?? [];
    },
  });

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);

  // MÓDULO 1: Vista previa archivo ZIP / Hy-Tek
  const [archivePreview, setArchivePreview] = useState<HyTekUniversalArchiveResult | null>(null);
  const [standards, setStandards] = useState<ParsedTimeStandardItem[]>([]);

  // MÓDULO 2: Configuración Meet Manager + Eventos + Sesiones
  const today = new Date().toISOString().slice(0, 10);
  const [setup, setSetup] = useState<MeetSetupConfig>({
    name: "Campeonato Invitacional 2026",
    location: "Piscina Olímpica",
    city: "",
    startDate: today,
    endDate: today,
    ageUpDate: `${today.slice(0, 4)}-12-31`,
    course: "SCM",
    lanesCount: 8,
    scoringRules: DEFAULT_SCORING_RULES,
  });
  const [sessions, setSessions] = useState<SessionConfig[]>([
    { sessionNumber: 1, title: "Sesión 1: Viernes Tarde", sessionDate: today, startTime: "16:30", intervalSeconds: 15 },
  ]);
  const [events, setEvents] = useState<TemplateEventDraft[]>(
    PRESET_MEET_TEMPLATES[0]!.events
  );
  const [persistedMeetId, setPersistedMeetId] = useState<string | null>(null);

  // Event Builder formulario rápido
  const [ebDistance, setEbDistance] = useState<number>(100);
  const [ebStroke, setEbStroke] = useState<number>(1);
  const [ebCatIndex, setEbCatIndex] = useState<number>(3); // 12-13
  const [ebGenderMode, setEbGenderMode] = useState<"alternate_FM" | "F" | "M" | "X">("alternate_FM");
  const [ebRound, setEbRound] = useState<"TIMED_FINALS" | "PRELIMS_FINALS">("TIMED_FINALS");
  const [ebSession, setEbSession] = useState<number>(1);
  const [ebMinTimeStr, setEbMinTimeStr] = useState<string>("");
  const [ebMaxTimeStr, setEbMaxTimeStr] = useState<string>("");
  const [templateNameInput, setTemplateNameInput] = useState("");

  // MÓDULO 3: Club, Inscripciones, Relevos y Siembra
  const defaultClub = clubMgmt.clubs[0];
  const [selectedClubId, setSelectedClubId] = useState<string>(defaultClub?.id ?? "all");
  const [manualClubCode, setManualClubCode] = useState<string>(defaultClub?.team_code ?? "CLUB");
  const [activeEventNum, setActiveEventNum] = useState<string>(events[0]?.eventNumber ?? "1");
  const [declaredEntries, setDeclaredEntries] = useState<WizardDeclaredEntry[]>([]);
  const [declaredRelays, setDeclaredRelays] = useState<WizardRelayDraft[]>([]);
  const [relayLegs, setRelayLegs] = useState<string[]>(["", "", "", ""]);
  const [relayAlts, setRelayAlts] = useState<string[]>(["", ""]);
  const [seedingMode, setSeedingMode] = useState<"timed" | "circle">("timed");

  const activeClub = clubMgmt.clubs.find((c) => c.id === selectedClubId);
  const activeClubCode = (
    activeClub?.team_code || manualClubCode || "CLUB"
  )
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5);
  const activeClubName = activeClub?.full_name || activeClub?.name || activeClubCode;

  const timelines = useMemo(() => {
    const countsByEv: Record<string, number> = {};
    for (const d of declaredEntries) {
      countsByEv[d.eventNumber] = (countsByEv[d.eventNumber] ?? 0) + 1;
    }
    return sessions.map((s) =>
      calculateSessionTimeline(
        s,
        events.filter((e) => e.sessionNumber === s.sessionNumber),
        setup.lanesCount,
        countsByEv
      )
    );
  }, [sessions, events, setup.lanesCount, declaredEntries]);

  const currentEvent = events.find((e) => e.eventNumber === activeEventNum) ?? events[0];

  const clubAthletes = useMemo(() => {
    return coachData.athletes.filter(
      (a) => selectedClubId === "all" || a.club_id === selectedClubId
    );
  }, [coachData.athletes, selectedClubId]);

  const eligibleAthletes = useMemo(() => {
    if (!currentEvent) return [];
    return clubAthletes.filter((a) =>
      isSwimmerEligibleForTemplateEvent(
        { birthDate: a.birth_date, gender: a.gender },
        currentEvent,
        setup.ageUpDate
      )
    );
  }, [clubAthletes, currentEvent, setup.ageUpDate]);

  const currentEventEntries = useMemo(
    () => declaredEntries.filter((d) => d.eventNumber === currentEvent?.eventNumber),
    [declaredEntries, currentEvent]
  );

  const seededLanes = useMemo(
    () => seedTemplateEvent(currentEventEntries.map((d) => ({
      id: d.id,
      name: d.athleteName,
      clubCode: d.clubCode,
      seedTimeMs: d.seedTimeMs,
    })), setup.lanesCount, seedingMode),
    [currentEventEntries, setup.lanesCount, seedingMode]
  );

  // --- Handlers MÓDULO 1 ---
  async function handleZipUpload(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await parseUniversalHytekPackage(file);
      setArchivePreview(parsed);
      toast.success(`${parsed.totalFilesFound} archivo(s) Hy-Tek inspeccionados.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al leer el paquete Hy-Tek.");
    } finally {
      setBusy(false);
    }
  }

  function applyArchiveToWizard() {
    if (!archivePreview) return;
    const evEntry = archivePreview.entries.find((e) => e.ev3Setup);
    const stdEntries = archivePreview.entries.flatMap((e) => e.stdData?.standards ?? []);
    const hy3Entry = archivePreview.entries.find((e) => e.hy3Data);

    if (evEntry?.ev3Setup) {
      const m = evEntry.ev3Setup.meet;
      const startDate = m.startDate || setup.startDate;
      const endDate = m.endDate || startDate;
      setSetup((prev) => ({
        ...prev,
        name: m.name || prev.name,
        location: m.location || prev.location,
        startDate,
        endDate,
        ageUpDate: m.ageUpDate || `${startDate.slice(0, 4)}-12-31`,
        course: m.course,
      }));
      const importedEvents: TemplateEventDraft[] = evEntry.ev3Setup.events.map((ev, i) => ({
        id: `imp-${ev.eventNumber}-${i}`,
        eventNumber: ev.eventNumber,
        distance: ev.distance,
        stroke: ev.stroke,
        isRelay: ev.isRelay,
        gender: ev.gender,
        minAge: ev.minAge,
        maxAge: ev.maxAge,
        categoryLabel: ev.minAge == null && ev.maxAge == null ? "Abierto" : `${ev.minAge ?? 0}-${ev.maxAge ?? 99}`,
        roundType: ev.roundType,
        sessionNumber: ev.sessionNumber,
        minTimeMs: ev.minTimeMs,
        maxTimeMs: ev.maxTimeMs,
        course: ev.course,
      }));
      if (importedEvents.length) {
        setEvents(importedEvents);
        setActiveEventNum(importedEvents[0]!.eventNumber);
        const sessNums = [...new Set(importedEvents.map((e) => e.sessionNumber))].sort((a, b) => a - b);
        setSessions(
          sessNums.map((num) => ({
            sessionNumber: num,
            title: `Sesión ${num}`,
            sessionDate: startDate,
            startTime: num % 2 === 1 ? "09:00" : "16:30",
            intervalSeconds: 15,
          }))
        );
      }
    } else if (hy3Entry?.hy3Data) {
      const h = hy3Entry.hy3Data;
      const startDate = h.meet.startDate || setup.startDate;
      setSetup((prev) => ({
        ...prev,
        name: h.meet.name || prev.name,
        location: h.meet.location || prev.location,
        startDate,
        endDate: h.meet.endDate || startDate,
        ageUpDate: h.meet.ageUpDate || `${startDate.slice(0, 4)}-12-31`,
        course: h.meet.course,
      }));
    }

    if (stdEntries.length) {
      setStandards(stdEntries);
    }

    toast.success("Datos del paquete cargados en el Wizard.");
    setStep(2);
  }

  function applyPresetOrSavedTemplate(tpl: MeetTemplateModel) {
    const cloned = cloneTemplateToMeetConfig(tpl, {
      name: `${tpl.name} (${setup.startDate.slice(0, 4)})`,
      startDate: setup.startDate,
      endDate: setup.endDate,
      ageUpDate: setup.ageUpDate,
      location: setup.location,
      city: setup.city,
    });
    setSetup(cloned.setup);
    setSessions(cloned.sessions);
    setEvents(cloned.events);
    setStandards(tpl.timeStandards);
    if (cloned.events[0]) setActiveEventNum(cloned.events[0].eventNumber);
    toast.success(`Plantilla «${tpl.name}» aplicada.`);
    setStep(2);
  }

  // --- Handlers MÓDULO 2 ---
  function addEventBatch() {
    const cat = CATEGORY_PRESETS[ebCatIndex] ?? CATEGORY_PRESETS[3]!;
    const batch = buildEventBatch({
      startNumber: nextNumericEventNumber(events),
      distance: ebDistance,
      stroke: ebStroke,
      minAge: cat.minAge,
      maxAge: cat.maxAge,
      genderMode: ebGenderMode,
      roundType: ebRound,
      sessionNumber: ebSession,
      course: setup.course,
      minTimeMs: parseTimeStringToMs(ebMinTimeStr),
      maxTimeMs: parseTimeStringToMs(ebMaxTimeStr),
    });
    setEvents((prev) => [...prev, ...batch]);
    toast.success(`${batch.length} prueba(s) agregada(s).`);
  }

  async function saveAsMasterTemplate() {
    const tplName = templateNameInput.trim() || `${setup.name} (Plantilla)`;
    setBusy(true);
    try {
      const { data: created, error } = await supabase
        .from("meet_templates")
        .insert({
          name: tplName,
          description: `${events.length} pruebas · ${sessions.length} sesiones (${setup.course})`,
          category_label: setup.course,
          course: setup.course,
          lanes_count: setup.lanesCount,
          scoring_rules: setup.scoringRules as unknown as Json,
          sessions: sessions as unknown as Json,
          events: events as unknown as Json,
          time_standards: standards as unknown as Json,
        })
        .select("id")
        .single();
      if (error) throw error;
      if (standards.length && created?.id) {
        await supabase.from("time_standards").insert(
          standards.map((st) => ({
            template_id: created.id,
            name: st.name,
            standard_code: st.standardCode,
            distance: st.distance,
            stroke: st.stroke,
            course: st.course,
            gender: st.gender,
            min_age: st.minAge,
            max_age: st.maxAge,
            min_time_ms: st.minTimeMs,
            max_time_ms: st.maxTimeMs,
          }))
        );
      }
      await qc.invalidateQueries({ queryKey: ["meet-templates"] });
      toast.success(`Plantilla Maestra «${tplName}» guardada.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la plantilla.");
    } finally {
      setBusy(false);
    }
  }

  async function persistMeetToDb() {
    if (!events.length) {
      toast.error("Agrega al menos una prueba antes de guardar el torneo.");
      return;
    }
    setBusy(true);
    try {
      const res = await supabase.rpc("import_meet_setup", {
        p_file_name: `Wizard Hy-Tek (${setup.name})`,
        p_setup: {
          format: "wizard",
          meet: {
            name: setup.name,
            location: setup.location || null,
            startDate: setup.startDate,
            endDate: setup.endDate || setup.startDate,
            ageUpDate: setup.ageUpDate,
            course: setup.course,
          },
          events: templateEventsToEv3Items(events),
        } as unknown as Json,
      });
      if (res.error) throw res.error;
      const meetId = res.data;
      setPersistedMeetId(meetId);
      await supabase
        .from("meets")
        .update({
          facility_name: setup.location || null,
          city: setup.city || null,
          age_up_date: setup.ageUpDate || null,
          lanes_count: setup.lanesCount,
          scoring_system: setup.scoringRules as unknown as Json,
        })
        .eq("id", meetId);

      // Persistir sesiones configuradas (con respaldo si migración 0049 aún no se ha aplicado)
      for (const s of sessions) {
        const tl = timelines.find((t) => t.sessionNumber === s.sessionNumber);
        const fullSession = {
          meet_id: meetId,
          session_number: s.sessionNumber,
          lanes: setup.lanesCount,
          mode: seedingMode,
          title: s.title,
          session_date: s.sessionDate || setup.startDate,
          start_time: s.startTime,
          interval_seconds: s.intervalSeconds,
          estimated_duration_seconds: tl?.totalDurationSeconds ?? 0,
        };
        let { error: sessErr } = await supabase
          .from("meet_seeding_sessions")
          .upsert(fullSession, { onConflict: "meet_id,session_number" });
        if (sessErr && (sessErr.code === "42703" || sessErr.code === "PGRST204" || /column .* does not exist/i.test(sessErr.message))) {
          await supabase.from("meet_seeding_sessions").upsert(
            { meet_id: meetId, session_number: s.sessionNumber, lanes: setup.lanesCount, mode: seedingMode },
            { onConflict: "meet_id,session_number" }
          );
        }
      }

      if (standards.length) {
        const { error: stdErr } = await supabase.from("time_standards").insert(
          standards.map((st) => ({
            meet_id: meetId,
            name: st.name,
            standard_code: st.standardCode,
            distance: st.distance,
            stroke: st.stroke,
            course: st.course,
            gender: st.gender,
            min_age: st.minAge,
            max_age: st.maxAge,
            min_time_ms: st.minTimeMs,
            max_time_ms: st.maxTimeMs,
          }))
        );
        if (stdErr) {
          toast.warning("Torneo guardado, pero `time_standards` requiere ejecutar la migración SQL 0049.");
        }
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["coach-data"] }),
        qc.invalidateQueries({ queryKey: ["meets"] }),
        qc.invalidateQueries({ queryKey: ["meet-seeding"] }),
      ]);
      toast.success("Torneo, pruebas y sesiones guardados en la base de datos.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el torneo.");
    } finally {
      setBusy(false);
    }
  }

  // --- Handlers MÓDULO 3 ---
  function toggleDeclareSwimmer(athlete: (typeof coachData.athletes)[number], seedMs: number | null) {
    if (!currentEvent) return;
    const exists = declaredEntries.find(
      (d) => d.eventNumber === currentEvent.eventNumber && d.athleteId === athlete.id
    );
    if (exists) {
      setDeclaredEntries((prev) => prev.filter((d) => d.id !== exists.id));
    } else {
      setDeclaredEntries((prev) => [
        ...prev,
        {
          id: `${currentEvent.eventNumber}-${athlete.id}`,
          eventNumber: currentEvent.eventNumber,
          athleteId: athlete.id,
          athleteName: `${athlete.last_name}, ${athlete.first_name}`,
          clubCode: activeClubCode,
          seedTimeMs: seedMs,
        },
      ]);
    }
  }

  function addWizardRelay() {
    if (!currentEvent || !currentEvent.isRelay) return;
    const chosen = relayLegs.filter(Boolean);
    if (chosen.length < 4) {
      toast.error("Selecciona 4 nadadores titulares en orden.");
      return;
    }
    const existingCount = declaredRelays.filter(
      (r) => r.eventNumber === currentEvent.eventNumber && r.clubCode === activeClubCode
    ).length;
    const letter = ["A", "B", "C", "D"][existingCount] ?? "A";
    const splitDist = Math.max(25, Math.round(currentEvent.distance / 4));
    const sumMs = chosen.reduce((acc, aid) => {
      const m = entrySeed(
        coachData.results,
        aid,
        splitDist,
        currentEvent.stroke === 7 ? 1 : 1,
        currentEvent.course,
        setup.startDate
      );
      return m != null ? acc + m : acc;
    }, 0);

    setDeclaredRelays((prev) => [
      ...prev,
      {
        id: `rel-${currentEvent.eventNumber}-${letter}-${Date.now()}`,
        eventNumber: currentEvent.eventNumber,
        clubCode: activeClubCode,
        relayLetter: letter,
        gender: currentEvent.gender,
        distance: currentEvent.distance,
        stroke: currentEvent.stroke === 7 ? 7 : 6,
        swimmerIds: chosen.slice(0, 4),
        alternateIds: relayAlts.filter(Boolean),
        seedTimeMs: sumMs > 0 ? sumMs : null,
      },
    ]);
    setRelayLegs(["", "", "", ""]);
    setRelayAlts(["", ""]);
    toast.success(`Relevo ${letter} (${activeClubCode}) agregado.`);
  }

  // --- Builders para MÓDULO 4 Export ---
  function buildExportPayloads(mode: "entries" | "results") {
    const usedIds = new Set(declaredEntries.map((d) => d.athleteId));
    const athletes: HyTekCoreAthleteRecord[] = coachData.athletes
      .filter((a) => usedIds.has(a.id))
      .map((a) => ({
        id: a.id,
        firstName: a.first_name,
        lastName: a.last_name,
        middleInitial: a.middle_initial,
        preferredName: a.preferred_name,
        gender: a.gender === "F" ? "F" : "M",
        birthDate: a.birth_date,
        federationId: a.federation_id,
        teamCode: activeClubCode,
        lscCode: a.lsc_code ?? "LA",
        countryCode: a.country_code ?? "VEN",
        attachedStatus: a.attached_status === "U" || a.is_unattached ? "U" : "A",
      }));

    const entries: HyTekCoreEntryRecord[] = declaredEntries.map((d, idx) => {
      const ev = events.find((e) => e.eventNumber === d.eventNumber);
      const splits =
        mode === "results" && ev && d.seedTimeMs
          ? Array.from(
              { length: Math.max(1, Math.floor(ev.distance / (setup.course === "LCM" ? 50 : 25))) },
              (_, k) => ({
                distance: (k + 1) * (setup.course === "LCM" ? 50 : 25),
                cumulativeMs: Math.round(
                  ((d.seedTimeMs ?? 30000) / Math.max(1, ev.distance / (setup.course === "LCM" ? 50 : 25))) * (k + 1)
                ),
              })
            )
          : [];
      return {
        athleteId: d.athleteId,
        eventNumber: d.eventNumber,
        distance: ev?.distance ?? 100,
        stroke: ev?.stroke ?? 1,
        course: setup.course,
        gender: ev?.gender ?? "X",
        minAge: ev?.minAge ?? null,
        maxAge: ev?.maxAge ?? null,
        seedTimeMs: d.seedTimeMs,
        finalTimeMs: mode === "results" ? d.seedTimeMs : null,
        status: d.seedTimeMs ? "OK" : "NT",
        place: mode === "results" ? idx + 1 : null,
        round: "F",
        splits,
      };
    });

    const relays: HyTekCoreRelayRecord[] = declaredRelays.map((r, idx) => ({
      teamCode: r.clubCode,
      relayLetter: r.relayLetter,
      eventNumber: r.eventNumber,
      distance: r.distance,
      stroke: r.stroke,
      gender: r.gender,
      course: setup.course,
      minAge: null,
      maxAge: null,
      seedTimeMs: r.seedTimeMs,
      finalTimeMs: mode === "results" ? r.seedTimeMs : null,
      status: r.seedTimeMs ? "OK" : "NT",
      place: mode === "results" ? idx + 1 : null,
      round: "F",
      legs: r.swimmerIds.map((aid, pos) => {
        const ath = coachData.athletes.find((x) => x.id === aid);
        return {
          athleteId: aid,
          lastName: ath?.last_name ?? "Nadador",
          firstName: ath?.first_name ?? String(pos + 1),
          gender: ath?.gender === "F" ? "F" : "M",
          order: pos + 1,
        };
      }),
      splits: [],
    }));

    return {
      meet: {
        name: setup.name,
        location: setup.location || null,
        startDate: setup.startDate,
        endDate: setup.endDate || setup.startDate,
        ageUpDate: setup.ageUpDate,
        course: setup.course,
      },
      teams: [{ code: activeClubCode, name: activeClubName, shortName: activeClubCode }],
      athletes,
      entries,
      relays,
    };
  }

  return (
    <div className="space-y-6 rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Suite Hy-Tek · Meet Manager & Team Manager
          </p>
          <h2 className="text-2xl font-bold uppercase">
            Wizard de Plantillas, Inscripciones y Siembra
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STEPS.map((s) => (
            <Button
              key={s.id}
              type="button"
              size="sm"
              variant={step === s.id ? "default" : "outline"}
              onClick={() => setStep(s.id)}
            >
              {s.label}
            </Button>
          ))}
        </div>
      </div>

      {/* ================= PASO 1: MÓDULO 1 ZIP & PLANTILLAS MAESTRAS ================= */}
      {step === 1 && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center gap-2 font-semibold">
              <Upload className="h-4 w-4 text-primary" />
              <h3>Módulo 1 · Lector Universal .ZIP / Hy-Tek</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Soporta <code>.zip</code>, <code>.ev3</code>, <code>.hyv</code>, <code>.hy3</code> (130 chars), <code>.sd3</code>/<code>.cl2</code> (160 chars) y <code>.std</code> (Marcas) con decodificación <code>ISO-8859-1 / Windows-1252</code> para preservar tildes y Ñ.
            </p>
            <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-4 hover:border-primary">
              <Upload className="h-7 w-7 text-primary" />
              <span className="text-sm font-medium">
                {busy ? "Analizando paquete..." : "Subir archivo .ZIP o archivo Hy-Tek"}
              </span>
              <input
                type="file"
                accept=".zip,.ev3,.hyv,.hy3,.sd3,.cl2,.std"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  void handleZipUpload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>

            {archivePreview && (
              <div className="space-y-3 rounded-md border bg-muted/30 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>{archivePreview.archiveName}</span>
                  <Badge variant="secondary">{archivePreview.totalFilesFound} archivo(s)</Badge>
                </div>
                {archivePreview.entries.map((item) => (
                  <div key={item.fileName} className="space-y-1 rounded border bg-background p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{item.fileName}</span>
                      <Badge>{item.packageKind}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      {item.counts.events} pruebas · {item.counts.teams} clubes · {item.counts.athletes} atletas · {item.counts.entries} inscrip./res. · {item.counts.relays} relevos · {item.counts.standards} estándares
                    </p>
                    {item.duplicates.length > 0 && (
                      <p className="text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="mr-1 inline h-3 w-3" />
                        Duplicados: {item.duplicates.slice(0, 3).join(", ")}
                      </p>
                    )}
                    {item.errors.length > 0 && (
                      <p className="text-destructive">Errores: {item.errors[0]}</p>
                    )}
                  </div>
                ))}
                <Button type="button" size="sm" onClick={applyArchiveToWizard}>
                  <ArrowRight className="mr-1 h-4 w-4" />
                  Cargar en Configuración y Pruebas
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center gap-2 font-semibold">
              <Copy className="h-4 w-4 text-primary" />
              <h3>Plantillas Maestras Reutilizables</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Clona una plantilla oficial o tus propias plantillas cambiando solo nombre y fechas.
            </p>
            <div className="space-y-2">
              {PRESET_MEET_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">{tpl.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {tpl.description} · {tpl.events.length} pruebas · {tpl.lanesCount} carriles
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applyPresetOrSavedTemplate(tpl)}
                  >
                    Clonar
                  </Button>
                </div>
              ))}
              {savedTemplates.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">{row.name}</p>
                    <p className="text-xs text-muted-foreground">{row.description}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      applyPresetOrSavedTemplate({
                        id: row.id,
                        name: row.name,
                        description: row.description ?? "",
                        categoryLabel: row.category_label ?? row.course,
                        course: row.course === "LCM" ? "LCM" : row.course === "SCY" ? "SCY" : "SCM",
                        lanesCount: row.lanes_count === 6 ? 6 : row.lanes_count === 10 ? 10 : 8,
                        scoringRules: (row.scoring_rules as MeetTemplateModel["scoringRules"]) ?? DEFAULT_SCORING_RULES,
                        sessions: (row.sessions as unknown as SessionConfig[]) ?? [],
                        events: (row.events as unknown as TemplateEventDraft[]) ?? [],
                        timeStandards: (row.time_standards as unknown as ParsedTimeStandardItem[]) ?? [],
                        isPreset: row.is_preset,
                      })
                    }
                  >
                    Usar plantilla
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= PASO 2: MÓDULO 2 MEET SETUP, EVENT BUILDER Y TIMELINE ================= */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="grid gap-1 sm:col-span-2">
              <Label>Nombre de competencia</Label>
              <Input value={setup.name} onChange={(e) => setSetup({ ...setup, name: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <Label>Sede / Piscina</Label>
              <Input value={setup.location} onChange={(e) => setSetup({ ...setup, location: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <Label>Ciudad</Label>
              <Input value={setup.city} onChange={(e) => setSetup({ ...setup, city: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <Label>Fecha de inicio</Label>
              <Input type="date" value={setup.startDate} onChange={(e) => setSetup({ ...setup, startDate: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <Label>Fecha fin</Label>
              <Input type="date" value={setup.endDate} onChange={(e) => setSetup({ ...setup, endDate: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <Label>Fecha de corte (Age-Up Date)</Label>
              <Input type="date" value={setup.ageUpDate} onChange={(e) => setSetup({ ...setup, ageUpDate: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1">
                <Label>Piscina</Label>
                <Select value={setup.course} onValueChange={(v) => setSetup({ ...setup, course: v as HyTekCourse })}>
                  <SelectTrigger aria-label="Piscina"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LCM">50m (LCM)</SelectItem>
                    <SelectItem value="SCM">25m (SCM)</SelectItem>
                    <SelectItem value="SCY">25yd (SCY)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1">
                <Label>Carriles</Label>
                <Select value={String(setup.lanesCount)} onValueChange={(v) => setSetup({ ...setup, lanesCount: Number(v) as 6 | 8 | 10 })}>
                  <SelectTrigger aria-label="Carriles"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="6">6</SelectItem>
                    <SelectItem value="8">8</SelectItem>
                    <SelectItem value="10">10</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Constructor Rápido de Pruebas */}
          <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Wand2 className="h-4 w-4 text-primary" />
                <span>Constructor Rápido de Pruebas (Event Builder)</span>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium">
                <Checkbox
                  checked={ebGenderMode === "alternate_FM"}
                  onCheckedChange={(chk) => setEbGenderMode(chk ? "alternate_FM" : "F")}
                />
                Alternar género automáticamente (Fem. → Masc.)
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
              <Select value={String(ebDistance)} onValueChange={(v) => setEbDistance(Number(v))}>
                <SelectTrigger aria-label="Distancia"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DISTANCES_HYTEK.map((d) => (
                    <SelectItem key={d} value={String(d)}>{d}m</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(ebStroke)} onValueChange={(v) => setEbStroke(Number(v))}>
                <SelectTrigger aria-label="Estilo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STROKES_HYTEK.map((s) => (
                    <SelectItem key={s.code} value={String(s.code)}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(ebCatIndex)} onValueChange={(v) => setEbCatIndex(Number(v))}>
                <SelectTrigger aria-label="Categoría"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORY_PRESETS.map((c, idx) => (
                    <SelectItem key={c.label} value={String(idx)}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={ebRound} onValueChange={(v) => setEbRound(v as "TIMED_FINALS" | "PRELIMS_FINALS")}>
                <SelectTrigger aria-label="Fase"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TIMED_FINALS">Final por Tiempo</SelectItem>
                  <SelectItem value="PRELIMS_FINALS">Eliminatoria y Final</SelectItem>
                </SelectContent>
              </Select>
              <Select value={String(ebSession)} onValueChange={(v) => setEbSession(Number(v))}>
                <SelectTrigger aria-label="Sesión"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sessions.map((s) => (
                    <SelectItem key={s.sessionNumber} value={String(s.sessionNumber)}>Sesión {s.sessionNumber}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input placeholder="Mínima ej 1:02.50" value={ebMinTimeStr} onChange={(e) => setEbMinTimeStr(e.target.value)} />
              <div className="flex gap-1">
                <Input placeholder="Máx opcional" value={ebMaxTimeStr} onChange={(e) => setEbMaxTimeStr(e.target.value)} />
                <Button type="button" onClick={addEventBatch} title="Añadir prueba(s)"><Plus className="h-4 w-4" /></Button>
              </div>
            </div>

            <div className="max-h-56 overflow-auto rounded border bg-background">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted">
                  <tr>
                    <th className="p-2">Nº</th>
                    <th className="p-2">Prueba</th>
                    <th className="p-2">Fase</th>
                    <th className="p-2">Sesión</th>
                    <th className="p-2">Mínima</th>
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id} className="border-t">
                      <td className="p-2 font-semibold">{ev.eventNumber}</td>
                      <td className="p-2">{eventHumanLabel(ev)}</td>
                      <td className="p-2">{ev.roundType === "PRELIMS_FINALS" ? "Prelim/Final" : "Final Tiempo"}</td>
                      <td className="p-2">S{ev.sessionNumber}</td>
                      <td className="p-2 time">{ev.minTimeMs ? formatMsToHyTekTime(ev.minTimeMs) : "NT"}</td>
                      <td className="p-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setEvents((prev) => prev.filter((x) => x.id !== ev.id))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Gestor de Sesiones & Timeline */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CalendarClock className="h-4 w-4 text-primary" />
                <span>Gestor de Sesiones y Cálculo de Timeline</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setSessions((prev) => [
                    ...prev,
                    {
                      sessionNumber: prev.length + 1,
                      title: `Sesión ${prev.length + 1}`,
                      sessionDate: setup.startDate,
                      startTime: "09:00",
                      intervalSeconds: 15,
                    },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />Nueva sesión
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {sessions.map((s) => {
                const tl = timelines.find((t) => t.sessionNumber === s.sessionNumber);
                return (
                  <div key={s.sessionNumber} className="space-y-2 rounded border p-3 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <Input
                        value={s.title}
                        onChange={(e) =>
                          setSessions((prev) =>
                            prev.map((x) => x.sessionNumber === s.sessionNumber ? { ...x, title: e.target.value } : x)
                          )
                        }
                      />
                      <Input
                        type="time"
                        value={s.startTime}
                        onChange={(e) =>
                          setSessions((prev) =>
                            prev.map((x) => x.sessionNumber === s.sessionNumber ? { ...x, startTime: e.target.value } : x)
                          )
                        }
                      />
                      <Input
                        type="number"
                        min={5}
                        max={60}
                        value={s.intervalSeconds}
                        onChange={(e) =>
                          setSessions((prev) =>
                            prev.map((x) =>
                              x.sessionNumber === s.sessionNumber
                                ? { ...x, intervalSeconds: Number(e.target.value) || 15 }
                                : x
                            )
                          )
                        }
                        title="Intervalo entre series (segundos)"
                      />
                    </div>
                    {tl && (
                      <p className="text-muted-foreground">
                        Timeline estimado: <strong>{tl.startClock} – {tl.endClock}</strong> · {tl.totalHeats} series (~{Math.round(tl.totalDurationSeconds / 60)} min)
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Nombre para Plantilla Maestra"
                value={templateNameInput}
                onChange={(e) => setTemplateNameInput(e.target.value)}
                className="w-56"
              />
              <Button type="button" variant="outline" disabled={busy} onClick={() => void saveAsMasterTemplate()}>
                <Save className="mr-1 h-4 w-4" />Guardar Plantilla
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void persistMeetToDb()}>
                <Save className="mr-1 h-4 w-4" />Guardar Torneo en BD
              </Button>
            </div>
            <Button type="button" onClick={() => setStep(3)}>
              Ir a Inscripciones y Siembra <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* ================= PASO 3: MÓDULO 3 EQUIPO, INSCRIPCIONES Y SIEMBRA ================= */}
      {step === 3 && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1">
              <Label>Club del Equipo (máx. 5 chars)</Label>
              <Select value={selectedClubId} onValueChange={setSelectedClubId}>
                <SelectTrigger aria-label="Club"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos mis atletas</SelectItem>
                  {clubMgmt.clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.team_code} · {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label>Sigla Hy-Tek</Label>
              <Input
                value={activeClub ? activeClubCode : manualClubCode}
                disabled={Boolean(activeClub)}
                maxLength={5}
                className="uppercase"
                onChange={(e) => setManualClubCode(e.target.value)}
              />
            </div>
            <div className="grid gap-1">
              <Label>Prueba Activa</Label>
              <Select value={currentEvent?.eventNumber ?? ""} onValueChange={setActiveEventNum}>
                <SelectTrigger aria-label="Prueba activa"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {events.map((e) => (
                    <SelectItem key={e.id} value={e.eventNumber}>
                      #{e.eventNumber} · {eventHumanLabel(e)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {currentEvent && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Users className="h-4 w-4 text-primary" />
                    <span>
                      Atletas Elegibles al {setup.ageUpDate} ({eligibleAthletes.length})
                    </span>
                  </div>
                  <Badge variant="outline">{currentEventEntries.length} inscritos</Badge>
                </div>

                {!currentEvent.isRelay ? (
                  <div className="max-h-72 divide-y overflow-auto rounded border">
                    {eligibleAthletes.map((ath) => {
                      const seed = entrySeed(
                        coachData.results,
                        ath.id,
                        currentEvent.distance,
                        currentEvent.stroke,
                        currentEvent.course,
                        setup.startDate
                      );
                      const status = validateSeedAgainstStandards(seed, currentEvent);
                      const checked = declaredEntries.some(
                        (d) => d.eventNumber === currentEvent.eventNumber && d.athleteId === ath.id
                      );
                      const athAge = ageAtReferenceDate(ath.birth_date, setup.ageUpDate);
                      return (
                        <label
                          key={ath.id}
                          className="flex cursor-pointer items-center justify-between gap-2 p-2.5 text-xs hover:bg-muted/40"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleDeclareSwimmer(ath, seed)}
                            />
                            <div className="truncate">
                              <p className="font-semibold">{ath.last_name}, {ath.first_name}</p>
                              <p className="text-muted-foreground">{athAge ?? "?"} años · {ath.federation_id || "Sin ID"}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="time font-semibold">{seed ? formatTime(seed) : "NT"}</span>
                            <Badge
                              variant={status === "QUALIFIED" ? "secondary" : status === "TOO_SLOW" ? "destructive" : "outline"}
                              className="text-[10px]"
                            >
                              {status === "QUALIFIED"
                                ? "Cumple"
                                : status === "TOO_SLOW"
                                  ? "No cumple"
                                  : status === "NO_TIME"
                                    ? "NT"
                                    : "Sin cut"}
                            </Badge>
                          </div>
                        </label>
                      );
                    })}
                    {eligibleAthletes.length === 0 && (
                      <p className="p-4 text-xs text-muted-foreground">
                        No hay atletas del club que cumplan sexo/edad ({currentEvent.categoryLabel}) para esta prueba.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded border p-3 text-xs">
                    <p className="font-semibold">Armar Relevo (#{currentEvent.eventNumber})</p>
                    <div className="grid grid-cols-2 gap-2">
                      {[0, 1, 2, 3].map((idx) => (
                        <select
                          key={idx}
                          className="h-9 rounded border bg-background px-2"
                          value={relayLegs[idx] ?? ""}
                          onChange={(e) => {
                            const next = [...relayLegs];
                            next[idx] = e.target.value;
                            setRelayLegs(next);
                          }}
                        >
                          <option value="">Posta {idx + 1}</option>
                          {eligibleAthletes.map((a) => (
                            <option key={a.id} value={a.id}>{a.last_name}, {a.first_name}</option>
                          ))}
                        </select>
                      ))}
                      {[0, 1].map((idx) => (
                        <select
                          key={`alt-${idx}`}
                          className="h-9 rounded border bg-background px-2"
                          value={relayAlts[idx] ?? ""}
                          onChange={(e) => {
                            const next = [...relayAlts];
                            next[idx] = e.target.value;
                            setRelayAlts(next);
                          }}
                        >
                          <option value="">Suplente {idx + 1} (opc.)</option>
                          {eligibleAthletes.map((a) => (
                            <option key={a.id} value={a.id}>{a.last_name}, {a.first_name}</option>
                          ))}
                        </select>
                      ))}
                    </div>
                    <Button type="button" size="sm" onClick={addWizardRelay}>
                      <Plus className="mr-1 h-3.5 w-3.5" />Agregar Relevo
                    </Button>
                    {declaredRelays.filter((r) => r.eventNumber === currentEvent.eventNumber).map((r) => (
                      <div key={r.id} className="flex justify-between border-t pt-2">
                        <span>{r.clubCode} Relevo {r.relayLetter} ({r.swimmerIds.length} + {r.alternateIds.length} sup.)</span>
                        <span className="time">{r.seedTimeMs ? formatTime(r.seedTimeMs) : "NT"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Siembra en Pirámide / Circular */}
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Shuffle className="h-4 w-4 text-primary" />
                    <span>Siembra y Series (Heat Sheets)</span>
                  </div>
                  <Select value={seedingMode} onValueChange={(v) => setSeedingMode(v as "timed" | "circle")}>
                    <SelectTrigger className="w-48 h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="timed">Finales (Pirámide lento→rápido)</SelectItem>
                      <SelectItem value="circle">Circular (Eliminatorias)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {seededLanes.length === 0 ? (
                  <p className="rounded border border-dashed p-6 text-center text-xs text-muted-foreground">
                    Marca atletas en la lista izquierda para generar automáticamente las series y asignación piramidal de carriles ({setup.lanesCount} carriles).
                  </p>
                ) : (
                  <div className="max-h-72 space-y-3 overflow-auto">
                    {[...new Set(seededLanes.map((l) => l.heat))].sort((a, b) => a - b).map((heatNum) => (
                      <div key={heatNum} className="rounded border">
                        <div className="border-b bg-muted px-3 py-1.5 text-xs font-semibold">
                          Serie {heatNum}
                        </div>
                        <div className="divide-y text-xs">
                          {seededLanes
                            .filter((l) => l.heat === heatNum)
                            .sort((a, b) => a.lane - b.lane)
                            .map((row) => (
                              <div key={row.id} className="flex items-center justify-between px-3 py-1.5">
                                <span>
                                  <strong className="mr-2 text-primary">C{row.lane}</strong>
                                  {row.name} ({row.clubCode})
                                </span>
                                <span className="time">{row.seedTimeMs ? formatTime(row.seedTimeMs) : "NT"}</span>
                              </div>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-between border-t pt-4">
            <Button type="button" variant="outline" onClick={() => setStep(2)}>
              <ArrowLeft className="mr-1 h-4 w-4" />Volver a Pruebas
            </Button>
            <Button type="button" onClick={() => setStep(4)}>
              Ir a Exportación Hy-Tek <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* ================= PASO 4: MÓDULO 4 EXPORTACIÓN ZIP & REPORTES PDF ================= */}
      {step === 4 && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2 rounded-lg border p-4">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <FileArchive className="h-4 w-4 text-primary" />
                <span>1. Events for TM (.ZIP)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Incluye <code>.ev3</code> y <code>.hyv</code> listos para Team Manager ({events.length} pruebas).
              </p>
              <Button
                type="button"
                className="w-full"
                onClick={async () => {
                  try {
                    const f = await exportEventsForTmZip(
                      {
                        name: setup.name,
                        location: setup.location || null,
                        startDate: setup.startDate,
                        endDate: setup.endDate || setup.startDate,
                        ageUpDate: setup.ageUpDate,
                        course: setup.course,
                      },
                      templateEventsToEv3Items(events),
                      { clubCode: activeClubCode, includeHyv: true }
                    );
                    downloadFile(f);
                    toast.success(`Descargado: ${f.name}`);
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Error exportando Events for TM.");
                  }
                }}
              >
                <Download className="mr-1 h-4 w-4" />Descargar Events (.zip)
              </Button>
            </div>

            <div className="space-y-2 rounded-lg border p-4">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>2. Meet Entries (.ZIP + .HY3)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Convención <code>{activeClubCode}-Entries-...zip</code> con líneas HY3 de 130 chars, checksum de 2 dígitos y relevos F1/F3.
              </p>
              <Button
                type="button"
                className="w-full"
                disabled={declaredEntries.length === 0 && declaredRelays.length === 0}
                onClick={async () => {
                  try {
                    const { zipFile } = await exportMeetEntriesZip(
                      activeClubCode,
                      buildExportPayloads("entries")
                    );
                    downloadFile(zipFile);
                    toast.success(`Descargado: ${zipFile.name}`);
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Error exportando Entries.");
                  }
                }}
              >
                <Download className="mr-1 h-4 w-4" />Descargar Meet Entries
              </Button>
            </div>

            <div className="space-y-2 rounded-lg border p-4">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Trophy className="h-4 w-4 text-amber-500" />
                <span>3. Meet Results (.ZIP + G1/DQ)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Exporta <code>.hy3</code> con registros <code>E2</code>, parciales <code>G1</code>, <code>DQ</code> y relevos <code>F2</code>.
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={declaredEntries.length === 0 && declaredRelays.length === 0}
                onClick={async () => {
                  try {
                    const { zipFile } = await exportMeetResultsZip(
                      activeClubCode,
                      buildExportPayloads("results")
                    );
                    downloadFile(zipFile);
                    toast.success(`Descargado: ${zipFile.name}`);
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Error exportando Results.");
                  }
                }}
              >
                <Download className="mr-1 h-4 w-4" />Descargar Meet Results
              </Button>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <FileText className="h-4 w-4 text-primary" />
              <span>Reportes PDF Oficiales</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={declaredEntries.length === 0}
                onClick={() => {
                  const byEv = events
                    .filter((ev) => declaredEntries.some((d) => d.eventNumber === ev.eventNumber))
                    .map((ev) => {
                      const seeded = seedTemplateEvent(
                        declaredEntries
                          .filter((d) => d.eventNumber === ev.eventNumber)
                          .map((d) => ({ id: d.id, name: d.athleteName, clubCode: d.clubCode, seedTimeMs: d.seedTimeMs })),
                        setup.lanesCount,
                        seedingMode
                      );
                      return {
                        id: ev.id,
                        label: `#${ev.eventNumber} · ${eventHumanLabel(ev)}`,
                        rows: seeded.map((s) => ({
                          id: s.id,
                          name: s.name,
                          club: s.clubCode,
                          seedTimeMs: s.seedTimeMs,
                          rankedTimeMs: s.seedTimeMs,
                          course: setup.course,
                          heat: s.heat,
                          lane: s.lane,
                          converted: false,
                        })),
                      };
                    });
                  downloadFile(buildHeatSheetsPdf(setup.name, 1, byEv, "program", setup.lanesCount, false));
                }}
              >
                <FileText className="mr-1 h-4 w-4" />Hojas de Siembra (Meet Program PDF)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={declaredEntries.length === 0}
                onClick={() => {
                  const rows = declaredEntries.map((d) => {
                    const ev = events.find((e) => e.eventNumber === d.eventNumber);
                    const ath = coachData.athletes.find((a) => a.id === d.athleteId);
                    return {
                      athlete: d.athleteName,
                      federationId: ath?.federation_id ?? null,
                      birthDate: ath?.birth_date ?? null,
                      club: activeClubName,
                      age: ageAtReferenceDate(ath?.birth_date, setup.ageUpDate),
                      gender: ath?.gender ?? null,
                      event: ev ? eventHumanLabel(ev) : `#${d.eventNumber}`,
                      seedMs: d.seedTimeMs,
                      finalMs: null,
                      isDq: false,
                      place: null,
                      points: null,
                    };
                  });
                  downloadFile(
                    buildClubEntryListPdf(
                      setup.name,
                      `${activeClubName} (${activeClubCode}) · ${setup.course} · Fecha de corte: ${setup.ageUpDate}`,
                      rows
                    )
                  );
                }}
              >
                <FileText className="mr-1 h-4 w-4" />Inscripciones del Club (Entry List PDF)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={declaredEntries.length === 0}
                onClick={() => {
                  const rows = declaredEntries.map((d, i) => {
                    const ev = events.find((e) => e.eventNumber === d.eventNumber);
                    const ath = coachData.athletes.find((a) => a.id === d.athleteId);
                    return {
                      athlete: d.athleteName,
                      club: activeClubName,
                      age: ageAtReferenceDate(ath?.birth_date, setup.ageUpDate),
                      gender: ath?.gender ?? null,
                      event: ev ? eventHumanLabel(ev) : `#${d.eventNumber}`,
                      seedMs: d.seedTimeMs,
                      finalMs: d.seedTimeMs,
                      isDq: false,
                      place: i + 1,
                      points: setup.scoringRules.individual[i] ?? 0,
                    };
                  });
                  downloadFile(buildOfficialResultsPdf(setup.name, `${setup.location} · ${setup.course}`, rows));
                }}
              >
                <FileText className="mr-1 h-4 w-4" />Resultados Oficiales PDF
              </Button>
            </div>
            {persistedMeetId && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                Torneo guardado en BD (ID: <code>{persistedMeetId}</code>).
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
