import { AthleteAttendanceReport } from '@/components/athlete-attendance-report';
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { coachQuery } from "@/lib/coach-data";
import { workbookFile, rankingRows, rankingHeaders, rankingPdf } from "@/lib/coach-reports";
import { athleteProgressPdf } from "@/lib/reports";
import { loadStandardVersions } from "@/lib/standard-version-data";
import { exportPdf, reportRows } from "@/lib/meet-files";
import { formatTime, eventLabel, ageAtDec31, ageGroup } from "@/lib/swim";
import { rankedAthleteRecords } from "@/lib/athlete-records";
import { PdfExport } from "@/components/pdf-export";
import { CompactMeetReportModal } from "@/components/CompactMeetReportModal";
import { AquaRanking } from "@/components/aqua-ranking";
import { ShareSummary } from "@/components/share-summary";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { loadAchievements } from '@/lib/achievement-data';
import { ShareReport } from '@/components/share-report';
import { SharedReportManager } from '@/components/shared-report-manager';
import { RepresentationFilterBar } from '@/components/results/RepresentationFilterBar';
import { ClubResultsSummaryPanel } from '@/components/results/ClubResultsSummaryPanel';
import { ClubAiAnalysis } from '@/components/club-ai-analysis';
import { buildClubGeneralSummaryFromResults } from '@/lib/hytek/clubSummary';
import { buildClubSummaryDirectoryPdf } from '@/lib/club-summary-pdf';
import { useAuthClub } from '@/contexts/AuthClubContext';
import {
  buildRepresentationExportRows,
  filterResultsByRepresentation,
  REPRESENTATION_EXPORT_HEADERS,
  type RepresentationType,
} from '@/lib/hytek/representationFilter';

export const Route = createFileRoute("/_authenticated/reports")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Reportes del club — Swim Lane Coach" },
      { name: "description", content: "Fichas de atletas, resultados de competencias y ranking por Club, Asociación o Estado en PDF y Excel." },
      { property: "og:title", content: "Reportes del club — Swim Lane Coach" },
      { property: "og:description", content: "Reportes privados del entrenador en PDF y Excel, con filtros por Club, Asociación y Estado." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(coachQuery),
  component: Reports,
});

function Reports() {
  const { activeClubId, club: activeClub } = useAuthClub();
  const { data } = useSuspenseQuery(coachQuery);
  const [athleteId, setAthleteId] = useState(data.athletes[0]?.id ?? "");
  const [meetId, setMeetId] = useState(data.meets[0]?.id ?? "");

  // Filtros independientes de representación para Competencia y Ranking
  const [meetRepLevel, setMeetRepLevel] = useState<RepresentationType>("club");
  const [meetRepEntity, setMeetRepEntity] = useState<string>("all");
  const [meetIncludeStateAssoc, setMeetIncludeStateAssoc] = useState<boolean>(true);

  const [rankRepLevel, setRankRepLevel] = useState<RepresentationType>("club");
  const [rankRepEntity, setRankRepEntity] = useState<string>("all");
  const [rankIncludeStateAssoc, setRankIncludeStateAssoc] = useState<boolean>(true);
  const [summaryClubId, setSummaryClubId] = useState<string>(data.clubs[0]?.id ?? "all");
  const [summaryMeetId, setSummaryMeetId] = useState<string>("all");

  const athlete = data.athletes.find((a) => a.id === athleteId);
  const meet = data.meets.find((m) => m.id === meetId);
  const results = rankedAthleteRecords(data.results.filter((r) => r.athlete_id === athleteId));

  const clubGeneralSummary = useMemo(() => {
    const selectedClub = data.clubs.find((c) => c.id === summaryClubId);
    const scopedResults =
      summaryMeetId === "all"
        ? data.results
        : data.results.filter((r) => r.meets?.id === summaryMeetId);
    return buildClubGeneralSummaryFromResults(scopedResults, data.athletes, {
      clubId: summaryClubId === "all" ? null : summaryClubId,
      clubCode: selectedClub?.team_code || selectedClub?.short_name || "ALL",
      clubName: selectedClub?.full_name || selectedClub?.name || "Todos los Clubes",
      clubs: data.clubs,
      mappings: data.entityMappings,
      scopeLabel:
        summaryMeetId === "all"
          ? "Resumen Consolidado del Club (Todas las Competencias)"
          : `Resumen del Club · ${data.meets.find((m) => m.id === summaryMeetId)?.name ?? "Torneo"}`,
    });
  }, [data.results, data.athletes, data.clubs, data.entityMappings, data.meets, summaryClubId, summaryMeetId]);

  const meetRawResults = useMemo(
    () => data.results.filter((r) => r.meets?.id === meetId),
    [data.results, meetId]
  );

  const filteredMeetResults = useMemo(() => {
    const base = filterResultsByRepresentation(meetRawResults, data.athletes, {
      level: meetRepLevel,
      entityValue: meetRepEntity,
      includeStateAndAssociationForClub: meetIncludeStateAssoc,
      clubs: data.clubs,
      mappings: data.entityMappings,
    });
    if (meetRepLevel === "club" && meetRepEntity === "all" && !meetIncludeStateAssoc) {
      return base.filter((r) => (r.representation_type || "club") === "club");
    }
    return base;
  }, [meetRawResults, data.athletes, data.clubs, data.entityMappings, meetRepLevel, meetRepEntity, meetIncludeStateAssoc]);

  const meetPreviewRows = useMemo(
    () => buildRepresentationExportRows(filteredMeetResults, data.athletes, data.clubs, data.entityMappings),
    [filteredMeetResults, data.athletes, data.clubs, data.entityMappings]
  );

  const filteredRankingResults = useMemo(() => {
    const base = filterResultsByRepresentation(data.results, data.athletes, {
      level: rankRepLevel,
      entityValue: rankRepEntity,
      includeStateAndAssociationForClub: rankIncludeStateAssoc,
      clubs: data.clubs,
      mappings: data.entityMappings,
    });
    if (rankRepLevel === "club" && rankRepEntity === "all" && !rankIncludeStateAssoc) {
      return base.filter((r) => (r.representation_type || "club") === "club");
    }
    return base;
  }, [data.results, data.athletes, data.clubs, data.entityMappings, rankRepLevel, rankRepEntity, rankIncludeStateAssoc]);

  const rows = useMemo(
    () => rankingRows(filteredRankingResults, data.athletes, data.clubs, data.entityMappings),
    [filteredRankingResults, data.athletes, data.clubs, data.entityMappings]
  );

  async function athleteExcel() {
    if (!athlete) throw new Error("Selecciona un atleta.");
    return workbookFile(`${athlete.first_name}_${athlete.last_name}_ficha`, [
      {
        name: "Ficha",
        headers: ["Nombre", "Apellido", "Nacimiento", "Sexo", "Categoría al 31/12", "Equipo", "ID federativo"],
        rows: [[athlete.first_name, athlete.last_name, athlete.birth_date, athlete.gender, ageGroup(ageAtDec31(athlete.birth_date, new Date().getFullYear())), athlete.teams?.name ?? null, athlete.federation_id]],
      },
      {
        name: "Marcas vigentes",
        headers: ["Fecha", "Competencia", "Prueba", "Piscina", "Final", "AQUA"],
        rows: results.map((r) => [r.meets?.start_date ?? null, r.meets?.name ?? null, r.events ? eventLabel(r.events.distance, r.events.stroke) : null, r.course, formatTime(r.final_time_ms), r.aqua_points]),
      },
      {
        name: "Parciales",
        headers: ["Fecha", "Prueba", "Distancia", "Acumulado", "Parcial"],
        rows: results.flatMap((r) => r.splits.map((s) => [r.meets?.start_date ?? null, r.events ? eventLabel(r.events.distance, r.events.stroke) : null, s.split_distance, formatTime(s.cumulative_time_ms), formatTime(s.lap_time_ms)])),
      },
    ]);
  }

  async function meetExcel() {
    if (!meet) throw new Error("Selecciona una competencia.");
    const filteredRows = await reportRows(meet.id, {
      level: meetRepLevel,
      entityValue: meetRepEntity,
      includeStateAndAssociationForClub: meetIncludeStateAssoc,
    });
    return workbookFile(`${meet.name}_${meetRepLevel}_${meetRepEntity}_resultados`, [
      {
        name: "Resultados",
        headers: [...REPRESENTATION_EXPORT_HEADERS, "Sexo", "Sembrado", "Puesto"],
        rows: filteredRows.map((r) => [
          r.athlete,
          r.category ?? (r.age != null ? ageGroup(r.age) : "—"),
          r.event,
          r.isDq ? "DQ" : formatTime(r.finalMs),
          r.points ?? null,
          r.representedEntity ?? r.club,
          r.baseClub ?? r.club,
          r.gender ?? "—",
          formatTime(r.seedMs),
          r.place ?? null,
        ]),
      },
    ]);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-bold">Reportes del club</h1>
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <CompactMeetReportModal />
        <Button asChild variant="outline"><Link to="/rankings">Rankings</Link></Button>
        <Button asChild variant="outline"><Link to="/seeding">Programa y cronometristas PDF</Link></Button>
        <Button asChild variant="outline"><Link to="/club">PDF del registro del club</Link></Button>
        <Button asChild variant="outline"><Link to="/entries">PDF y archivos de inscripciones</Link></Button>
      </div>

      <Tabs defaultValue="club-summary">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-4 sm:w-auto">
          <TabsTrigger value="club-summary">Resumen del Club</TabsTrigger>
          <TabsTrigger value="athlete">Atleta</TabsTrigger>
          <TabsTrigger value="meet">Competencia</TabsTrigger>
          <TabsTrigger value="ranking">Ranking</TabsTrigger>
        </TabsList>

        <TabsContent value="club-summary" className="space-y-5 pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">Club</p>
              <Select value={summaryClubId} onValueChange={setSummaryClubId}>
                <SelectTrigger aria-label="Club para resumen general"><SelectValue placeholder="Selecciona club" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos mis clubes</SelectItem>
                  {data.clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.full_name || c.name} ({c.team_code || "—"})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">Competencia</p>
              <Select value={summaryMeetId} onValueChange={setSummaryMeetId}>
                <SelectTrigger aria-label="Competencia del resumen"><SelectValue placeholder="Todas las competencias" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas las competencias importadas ({data.meets.length})</SelectItem>
                  {data.meets.map((m) => (
                    <SelectItem key={m.id} value={m.id}>{m.name} ({m.start_date ?? "—"})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <ClubResultsSummaryPanel
            summary={clubGeneralSummary}
            title="Resumen Completo del Club"
          />
          <div className="flex flex-wrap items-center gap-2">
            <PdfExport
              title="Ficha y Resumen del Club (Categorías 31/12 y Competencias)"
              label="PDF Ficha / Resumen del Club"
              clubId={summaryClubId === "all" ? (activeClubId ?? undefined) : summaryClubId}
              prepare={(brand) => {
                const chosenClub = data.clubs.find((c) => c.id === summaryClubId) ?? activeClub;
                const scopedAthletes =
                  summaryClubId === "all"
                    ? data.athletes
                    : data.athletes.filter((a) => a.club_id === summaryClubId);
                const bestByAthlete = new Map<string, { ms: number; aqua: number }>();
                for (const r of data.results) {
                  if (r.is_dq || r.final_time_ms == null) continue;
                  const prev = bestByAthlete.get(r.athlete_id);
                  const aqua = r.aqua_points ?? 0;
                  if (!prev || aqua > prev.aqua || (aqua === prev.aqua && r.final_time_ms < prev.ms)) {
                    bestByAthlete.set(r.athlete_id, { ms: r.final_time_ms, aqua });
                  }
                }
                return buildClubSummaryDirectoryPdf({
                  clubName: chosenClub?.name || clubGeneralSummary.clubName,
                  clubCode: (chosenClub as any)?.federation_code || (chosenClub as any)?.team_code || clubGeneralSummary.clubCode,
                  athletes: scopedAthletes.map((a) => ({
                    id: a.id,
                    first_name: a.first_name,
                    last_name: a.last_name,
                    gender: a.gender,
                    birth_date: a.birth_date,
                    federation_id: a.federation_id,
                    is_active: a.is_active,
                    bestTimeMs: bestByAthlete.get(a.id)?.ms ?? null,
                    bestAqua: bestByAthlete.get(a.id)?.aqua ?? null,
                  })),
                  meets: data.meets.map((m) => ({
                    id: m.id,
                    name: m.name,
                    start_date: m.start_date,
                    location: m.location,
                    course: m.course,
                    swimsCount: data.results.filter((r) => r.meets?.id === m.id).length,
                  })),
                  brand,
                });
              }}
            />
          </div>
          <ClubAiAnalysis
            key={`${summaryClubId}-${summaryMeetId}`}
            summary={clubGeneralSummary}
            athletes={summaryClubId === "all" ? data.athletes : data.athletes.filter((a) => a.club_id === summaryClubId)}
            results={summaryMeetId === "all" ? data.results : data.results.filter((r) => r.meets?.id === summaryMeetId)}
            standards={data.standards}
          />
        </TabsContent>

        <TabsContent value="athlete" className="space-y-5 pt-4">
          <h2 className="text-2xl font-semibold">Ficha del atleta</h2>
          <Select value={athleteId} onValueChange={setAthleteId}>
            <SelectTrigger aria-label="Atleta del reporte"><SelectValue placeholder="Atleta" /></SelectTrigger>
            <SelectContent>{data.athletes.map((a) => <SelectItem key={a.id} value={a.id}>{a.first_name} {a.last_name}</SelectItem>)}</SelectContent>
          </Select>
          {athlete ? (
            <>
              <div className="border-y py-5">
                <p className="text-lg font-semibold">{athlete.first_name} {athlete.last_name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{athlete.clubs?.full_name ?? athlete.teams?.name ?? "Sin equipo"} · {results.length} marcas vigentes</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <AthleteAttendanceReport
                  athleteId={athleteId}
                  key={`${athleteId}-pdf`}
                  title="Ficha del atleta"
                  label="PDF de ficha"
                  prepare={async (brand, attendance) => {
                    const [current, logros] = await Promise.all([loadStandardVersions(), loadAchievements(athleteId)]);
                    return athleteProgressPdf(athlete, results, current.data, current.activeVersion, logros, brand, undefined, attendance);
                  }}
                  clubId={athlete.club_id ?? undefined}
                />
                <ShareReport kind="athlete" athleteId={athleteId} />
                <PdfExport key={`${athleteId}-xlsx`} title="Ficha del atleta · Excel" label="Exportar Excel" prepare={athleteExcel} />
                <ShareSummary
                  text={
                    `Swim Lane Coach\n${athlete.first_name} ${athlete.last_name}\n${athlete.teams?.name ?? "Sin equipo"}\nMarcas de los últimos 9 meses: ${results.length}\n` +
                    results.slice(0, 5).map((r) => `${r.events ? eventLabel(r.events.distance, r.events.stroke) : ""} · ${r.course} · ${formatTime(r.final_time_ms)}`).join("\n")
                  }
                />
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">Sin atletas registrados.</p>
          )}
        </TabsContent>

        <TabsContent value="meet" className="space-y-5 pt-4">
          <h2 className="text-2xl font-semibold">Resultados de una competencia</h2>
          <Select value={meetId} onValueChange={(v) => { setMeetId(v); setMeetRepEntity("all"); }}>
            <SelectTrigger aria-label="Competencia del reporte"><SelectValue placeholder="Competencia" /></SelectTrigger>
            <SelectContent>{data.meets.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
          </Select>

          {meet && (
            <>
              <RepresentationFilterBar
                level={meetRepLevel}
                entityValue={meetRepEntity}
                includeStateAndAssociationForClub={meetIncludeStateAssoc}
                onLevelChange={setMeetRepLevel}
                onEntityValueChange={setMeetRepEntity}
                onIncludeStateAndAssociationChange={setMeetIncludeStateAssoc}
                results={meetRawResults}
                athletes={data.athletes}
                clubs={data.clubs}
                mappings={data.entityMappings}
                title="Filtrar competencia por Club, Asociación o Estado"
              />

              <div className="flex flex-wrap gap-2">
                <PdfExport
                  key={`${meetId}-${meetRepLevel}-${meetRepEntity}-${meetIncludeStateAssoc}-pdf`}
                  title="Resultados de la competencia"
                  label="PDF de resultados"
                  prepare={(brand) =>
                    exportPdf(meet, "results", brand, {
                      level: meetRepLevel,
                      entityValue: meetRepEntity,
                      includeStateAndAssociationForClub: meetIncludeStateAssoc,
                    })
                  }
                />
                <ShareReport kind="meet" meetId={meetId} />
                <PdfExport
                  key={`${meetId}-${meetRepLevel}-${meetRepEntity}-${meetIncludeStateAssoc}-xlsx`}
                  title="Resultados · Excel"
                  label="Exportar Excel"
                  prepare={meetExcel}
                />
                <ShareSummary
                  text={
                    `Swim Lane Coach\n${meet.name}\n${meet.start_date ?? ""} · ${meet.course}\nResultados filtrados: ${meetPreviewRows.length}\n` +
                    meetPreviewRows.slice(0, 5).map((r) => `${r.athleteName} (${r.representedLabel}) · ${r.eventLabel} · ${r.timeFormatted}`).join("\n")
                  }
                />
              </div>

              <div className="overflow-x-auto border rounded-lg">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      {REPRESENTATION_EXPORT_HEADERS.map((h) => (
                        <th key={h} className="whitespace-nowrap border-b p-3 font-medium text-muted-foreground">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {meetPreviewRows.map((r, i) => (
                      <tr key={i} className="border-b hover:bg-muted/30">
                        <td className="p-3 font-medium">{r.athleteName}</td>
                        <td className="p-3">{r.category}</td>
                        <td className="p-3">{r.eventLabel}</td>
                        <td className="p-3 font-mono font-semibold">{r.timeFormatted}</td>
                        <td className="p-3 font-mono">{r.aquaPoints ?? "—"}</td>
                        <td className="p-3 text-xs">{r.representedLabel}</td>
                        <td className="p-3 text-xs text-muted-foreground">{r.baseClubName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!meetPreviewRows.length && (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Sin resultados para el filtro seleccionado en esta competencia.
                  </p>
                )}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="ranking" className="space-y-5 pt-4">
          <h2 className="text-2xl font-semibold">Ranking por Club, Asociación o Estado</h2>
          <RepresentationFilterBar
            level={rankRepLevel}
            entityValue={rankRepEntity}
            includeStateAndAssociationForClub={rankIncludeStateAssoc}
            onLevelChange={setRankRepLevel}
            onEntityValueChange={setRankRepEntity}
            onIncludeStateAndAssociationChange={setRankIncludeStateAssoc}
            results={data.results}
            athletes={data.athletes}
            clubs={data.clubs}
            mappings={data.entityMappings}
          />
          <AquaRanking results={filteredRankingResults} />
          <h3 className="text-xl font-semibold">Clasificación por tiempos</h3>
          <p className="text-sm text-muted-foreground">Por prueba, piscina, sexo y categoría · últimos 9 meses</p>
          <div className="flex flex-wrap gap-2">
            <PdfExport
              key={`rank-pdf-${rankRepLevel}-${rankRepEntity}-${rankIncludeStateAssoc}`}
              title="Ranking filtrado"
              label="PDF de ranking"
              prepare={(brand) =>
                rankingPdf(
                  filteredRankingResults,
                  brand,
                  data.athletes,
                  data.clubs,
                  data.entityMappings,
                  `Nivel: ${rankRepLevel.toUpperCase()} · Entidad: ${rankRepEntity}`
                )
              }
            />
            <ShareReport kind="ranking" />
            <PdfExport
              title="Ranking · Excel"
              label="Exportar Excel"
              prepare={() => workbookFile(`SwimLaneCoach_ranking_${rankRepLevel}_${rankRepEntity}`, [{ name: "Ranking", headers: rankingHeaders, rows }])}
            />
            <ShareSummary
              text={
                `Swim Lane Coach\nRanking · últimos 9 meses\n${rows.length} marcas clasificadas\n` +
                rows.filter((r) => r[0] === 1).slice(0, 8).map((r) => `${r[1]} · ${r[4]} ${r[5]} · ${r[6]}`).join("\n")
              }
            />
          </div>
          <div className="overflow-x-auto border-y">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {rankingHeaders.map((h) => (
                    <th key={h} className="whitespace-nowrap border-b p-3 font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>{r.map((cell, j) => <td key={j} className="whitespace-nowrap border-b p-3">{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <p className="py-6 text-sm text-muted-foreground">Sin marcas vigentes para clasificar.</p>}
          </div>
        </TabsContent>
      </Tabs>
      <SharedReportManager />
    </div>
  );
}

