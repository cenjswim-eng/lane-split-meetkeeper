import { Link } from '@tanstack/react-router';
import { Trophy } from 'lucide-react';
import { clubBestAthletes, type ClubCandidate, type ClubPerformanceResult } from '@/lib/club-best-athletes';
import { eventLabel, formatTime } from '@/lib/swim';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

export function ClubBestAthletes({ athletes, results, clubs, clubId, year, importantMeetIds, onClub, onYear, onImportantMeets }: {
  athletes: ClubCandidate[]; results: ClubPerformanceResult[];
  clubs: { id: string; name: string; full_name?: string | null }[];
  clubId: string; year: number; onClub: (id: string) => void; onYear: (year: number) => void; importantMeetIds: string[]; onImportantMeets: (ids: string[]) => void;
}) {
  const analysis = clubBestAthletes(athletes, results, clubId, year, new Date(), { importantMeetIds, weights: [30,30,40] });
  const years = [...new Set([new Date().getUTCFullYear(), ...results.flatMap(r => r.meets?.start_date ? [Number(r.meets.start_date.slice(0, 4))] : [])])].filter(Number.isFinite).sort((a,b) => b-a);
  const meets = [...new Map(results.filter(r => r.meets?.start_date?.startsWith(`${year}-`)).flatMap(r => r.meets ? [[r.meets.id,r.meets] as const] : [])).values()];
  return <section className="space-y-5" aria-label="Mejores atletas del club">
    <div><h2 className="text-2xl font-semibold">Mejores atletas del club</h2><p className="mt-1 text-sm text-muted-foreground">Cuatro distinciones con evidencia deportiva, sin créditos de IA.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><label htmlFor="distinction-club" className="text-sm font-medium">Club de la plantilla</label><Select value={clubId} onValueChange={onClub}><SelectTrigger id="distinction-club"><SelectValue placeholder="Selecciona un club" /></SelectTrigger><SelectContent>{clubs.map(c => <SelectItem key={c.id} value={c.id}>{c.full_name || c.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-2"><label htmlFor="distinction-year" className="text-sm font-medium">Temporada de análisis</label><Select value={String(year)} onValueChange={v => onYear(Number(v))}><SelectTrigger id="distinction-year"><SelectValue /></SelectTrigger><SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <div className="rounded-lg border bg-muted/40 p-4 text-sm space-y-2"><p><strong>Evaluación integral: 30% AQUA · 30% puntos de competencia · 40% medallas importantes.</strong> En cada grupo se divide cada indicador por el mayor valor de ese grupo y se aplica su peso. Medallas: oro 3, plata 2, bronce 1 (escala de este análisis, no oficial). Las contribuciones se suman sobre 100; si faltan datos, no se redistribuye su peso. Los empates comparten la distinción.</p><p>Edad al 31 de diciembre de {year} · Marcas del {analysis.from} al {analysis.to}. Se analiza la parte de los últimos nueve meses que pertenece a esta temporada; en temporadas anteriores, el cierre es el 31 de diciembre.</p><p className="text-muted-foreground">Solo atletas asignados a este club en su ficha actual, aunque hayan representado una asociación o estado. Sin DQ, NS, bajas, exhibiciones ni relevos. Solo se cuentan medallas con puesto 1–3 y ronda final explícita en eventos marcados como importantes. Evolución y variedad aportan contexto. No evalúa técnica de nado, asistencia ni conducta.</p></div>
    <fieldset className="rounded-lg border p-4 space-y-3"><legend className="px-2 text-sm font-semibold">Competencias importantes para las medallas</legend><p className="text-xs text-muted-foreground">Marca los nacionales u otros eventos importantes que quieres valorar. No se deduce su nivel por el nombre. Esta selección se conserva en el enlace de esta pantalla. Aguas abiertas solo cuenta si su resultado individual, puesto y ronda final están registrados; no se calcula AQUA para aguas abiertas.</p>{meets.length ? meets.map(meet => <label key={meet.id} className="flex items-start gap-3 text-sm"><Checkbox aria-label={`Contar medallas de ${meet.name}`} checked={importantMeetIds.includes(meet.id)} onCheckedChange={checked => onImportantMeets(checked ? [...importantMeetIds,meet.id] : importantMeetIds.filter(id=>id!==meet.id))} /><span className="min-w-0 break-words">{meet.name} · {meet.start_date}</span></label>) : <p className="text-sm text-muted-foreground">Sin competencias registradas en esta temporada.</p>}{!importantMeetIds.length && <p className="text-sm text-muted-foreground">Sin eventos importantes seleccionados: la contribución de medallas es 0 para todos; el máximo posible es 60/100.</p>}</fieldset>
    {!clubId && <p className="text-sm text-muted-foreground">Selecciona el club cuya plantilla deseas analizar.</p>}
    <div className="grid gap-4 lg:grid-cols-2">{analysis.groups.map(group => <Card key={group.id}>
      <CardHeader><CardTitle role="heading" aria-level={3} className="flex gap-2 items-center text-lg"><Trophy className="size-5 shrink-0 text-primary" aria-hidden="true" />{group.label}</CardTitle><p className="text-sm text-muted-foreground">{group.rows.length} candidatos con evidencia válida</p></CardHeader>
      <CardContent className="space-y-4">{!group.winners.length ? <p className="text-sm text-muted-foreground">Sin datos suficientes para elegir en este grupo.</p> : group.winners.map(w => <div key={w.athlete.id} className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-2">
        <Badge variant="secondary">{group.winners.length > 1 ? 'Mejor atleta · Empate' : 'Mejor atleta'}</Badge>
        <h3 className="text-xl font-semibold break-words"><Link to="/athletes/$id" params={{ id: w.athlete.id }}>{w.athlete.first_name} {w.athlete.last_name}</Link></h3>
        <p className="text-sm">{w.age} años al 31/12 · <strong className="text-primary">{w.score.toFixed(2)} / 100</strong></p>
        {w.best && <><p className="text-sm">{w.best.events && eventLabel(w.best.events.distance, w.best.events.stroke)} · {w.best.course} · {formatTime(w.best.final_time_ms)}</p>
        <p className="text-xs text-muted-foreground">{w.best.meets?.name} · {w.best.meets?.start_date}</p></>}
        <p className="text-sm">AQUA: {w.points || 'sin puntuación'} · Puntos de competencia: {w.officialPointsCount ? w.competitionPoints : 'sin datos'}.</p>
        <p className="text-sm">Medallas importantes: {w.medals[0]} oro · {w.medals[1]} plata · {w.medals[2]} bronce.</p>
        {!!w.medalResults.length && <ul className="space-y-1 text-xs text-muted-foreground" aria-label={`Medallas de ${w.athlete.first_name} ${w.athlete.last_name}`}>{w.medalResults.map(m => <li key={m.id}>{m.place === 1 ? 'Oro' : m.place === 2 ? 'Plata' : 'Bronce'} · {m.meets?.name} · {m.events && eventLabel(m.events.distance,m.events.stroke)} · {m.course} · {m.meets?.start_date}</li>)}</ul>}
        <p className="text-xs text-muted-foreground">Aportes: AQUA {(w.contributions[0] ?? 0).toFixed(2)}/30 · Competencias {(w.contributions[1] ?? 0).toFixed(2)}/30 · Medallas {(w.contributions[2] ?? 0).toFixed(2)}/40.</p>
        <p className="text-sm">Evolución de esta prueba y piscina: {w.improvementPct == null ? 'sin dos fechas comparables' : w.improvementPct > 0 ? `mejoró ${w.improvementPct.toFixed(2)}%` : w.improvementPct < 0 ? `empeoró ${Math.abs(w.improvementPct).toFixed(2)}%` : 'sin variación'}.</p>
        <p className="text-sm text-muted-foreground">{w.eventCount} pruebas/piscinas · {w.meetCount} competencias con marcas válidas.</p>
      </div>)}
      {!!group.rows.length && <details><summary className="cursor-pointer text-sm font-medium">Ver comparación de candidatos</summary><ol className="mt-3 space-y-2 text-sm">{group.rows.map(row => <li key={row.athlete.id} className="flex justify-between gap-3 border-b pb-2"><span className="min-w-0 break-words">{row.rank}. {row.athlete.first_name} {row.athlete.last_name}</span><span className="shrink-0 font-medium">{row.score.toFixed(2)} / 100</span></li>)}</ol></details>}
      </CardContent></Card>)}</div>
    <p className="text-xs text-muted-foreground">Plantilla: {analysis.rosterCount} atletas. {analysis.unrankedCount} sin clasificación: fuera de estos grupos o sin fecha, sexo o evidencia válida en el período. No se inventan puntuaciones faltantes. La clasificación cambia al añadir resultados o cambiar eventos importantes.</p>
  </section>;
}