import { useState } from "react";
import { FileText, Printer, Download } from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type {
  HytekAthleteProfile,
  HytekMeet,
  HytekMeetEntry,
  HytekMeetEvent,
  HytekRelayEntry,
} from "@/types/hytek";
import { calculateExactAgeAtDate } from "@/lib/hytek/entryValidator";
import {
  formatCourseLabel,
  formatStrokeLabel,
  msToMmSsHh,
} from "@/lib/hytek/timeUtils";
import { downloadFile } from "@/lib/file-delivery";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface EntryVerificationReportProps {
  meet: HytekMeet;
  teamCode: string;
  teamName: string;
  athletes: HytekAthleteProfile[];
  events: HytekMeetEvent[];
  entries: HytekMeetEntry[];
  relays: HytekRelayEntry[];
}

export function buildVerificationReportPdf(props: EntryVerificationReportProps): File {
  const { meet, teamCode, teamName, athletes, events, entries, relays } = props;
  const doc = new jsPDF({ orientation: "portrait" });
  const athleteMap = new Map(athletes.map((a) => [a.id, a]));
  const eventMap = new Map(events.map((e) => [e.id, e]));

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`Reporte de Verificación de Inscripciones — ${meet.name}`, 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Club: ${teamName} (${teamCode}) · Piscina: ${formatCourseLabel(meet.course)} · Age-Up: ${meet.age_up_date}`,
    14,
    22
  );

  // Sección 1: Agrupado por Atleta
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("1. Inscripciones Agrupadas por Atleta", 14, 31);

  const byAthleteRows: (string | number)[][] = [];
  const sortedAthletes = [...athletes].sort((a, b) =>
    `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
  );

  for (const ath of sortedAthletes) {
    const athEntries = entries.filter((e) => e.athlete_id === ath.id);
    if (!athEntries.length) continue;
    const age = calculateExactAgeAtDate(ath.birth_date, meet.age_up_date);
    for (const en of athEntries) {
      const ev = eventMap.get(en.event_id);
      if (!ev) continue;
      byAthleteRows.push([
        `${ath.last_name}, ${ath.first_name}`,
        ath.gender ?? "—",
        age ?? "—",
        `#${ev.event_number} ${ev.distance}m ${formatStrokeLabel(ev.stroke)}`,
        msToMmSsHh(en.seed_time_ms),
        en.is_exhibition ? "EXH" : en.is_bonus ? "BON" : "OFICIAL",
      ]);
    }
  }

  autoTable(doc, {
    startY: 35,
    head: [["Atleta", "Sex", "Edad", "Prueba", "Siembra", "Tipo"]],
    body: byAthleteRows.length ? byAthleteRows : [["Sin inscripciones individuales", "", "", "", "", ""]],
    styles: { fontSize: 8 },
    headStyles: { fillColor: [24, 58, 92] },
  });

  // Sección 2: Agrupado por Prueba (incluye relevos)
  const afterAthY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;
  let nextY = afterAthY + 12;
  if (nextY > 240) {
    doc.addPage();
    nextY = 18;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("2. Inscripciones Agrupadas por Prueba y Relevos", 14, nextY);

  const byEventRows: (string | number)[][] = [];
  const sortedEvents = [...events].sort((a, b) => a.event_number - b.event_number);
  for (const ev of sortedEvents) {
    const label = `#${ev.event_number} · ${ev.distance}m ${formatStrokeLabel(ev.stroke, ev.is_relay)} (${ev.gender} ${ev.min_age}-${ev.max_age})`;
    if (!ev.is_relay) {
      for (const en of entries.filter((x) => x.event_id === ev.id)) {
        const ath = athleteMap.get(en.athlete_id);
        byEventRows.push([
          label,
          ath ? `${ath.last_name}, ${ath.first_name}` : en.athlete_id,
          msToMmSsHh(en.seed_time_ms),
        ]);
      }
    } else {
      for (const rel of relays.filter((r) => r.event_id === ev.id)) {
        const legs = (rel.swimmers ?? [])
          .sort((a, b) => a.leg_order - b.leg_order)
          .map((s) => {
            const sw = athleteMap.get(s.athlete_id);
            const prefix = s.leg_order <= 4 ? `#${s.leg_order}` : `Sup${s.leg_order - 4}`;
            return `${prefix} ${sw ? `${sw.last_name} ${sw.first_name}` : s.athlete_id}`;
          })
          .join(" · ");
        byEventRows.push([
          label,
          `Relevo ${rel.team_letter}: ${legs || "Sin nadadores"}`,
          msToMmSsHh(rel.seed_time_ms),
        ]);
      }
    }
  }

  autoTable(doc, {
    startY: nextY + 4,
    head: [["Prueba", "Nadador / Relevo", "Tiempo Siembra"]],
    body: byEventRows.length ? byEventRows : [["Sin pruebas inscritas", "", ""]],
    styles: { fontSize: 8 },
    headStyles: { fillColor: [24, 58, 92] },
  });

  const safeName = `${teamCode}-Verificacion-${meet.name}`.replace(/[^A-Za-z0-9_-]+/g, "_");
  return new File([doc.output("blob")], `${safeName}.pdf`, { type: "application/pdf" });
}

export function EntryVerificationReport(props: EntryVerificationReportProps) {
  const { meet, teamCode, teamName, athletes, events, entries, relays } = props;
  const [open, setOpen] = useState(false);
  const [groupBy, setGroupBy] = useState<"athlete" | "event">("athlete");

  const athleteMap = new Map(athletes.map((a) => [a.id, a]));
  const eventMap = new Map(events.map((e) => [e.id, e]));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileText className="h-4 w-4" />
        Reporte Verificación
      </Button>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Reporte de Verificación de Inscripciones</DialogTitle>
          <DialogDescription>
            {meet.name} · Club {teamName} ({teamCode}) · {entries.length} individuales · {relays.length} relevos
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 print:hidden">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={groupBy === "athlete" ? "default" : "outline"}
              onClick={() => setGroupBy("athlete")}
            >
              Agrupado por Atleta
            </Button>
            <Button
              type="button"
              size="sm"
              variant={groupBy === "event" ? "default" : "outline"}
              onClick={() => setGroupBy("event")}
            >
              Agrupado por Prueba
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Imprimir
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => downloadFile(buildVerificationReportPdf(props))}
            >
              <Download className="h-4 w-4" />
              Descargar PDF
            </Button>
          </div>
        </div>

        {groupBy === "athlete" ? (
          <div className="space-y-4">
            {athletes
              .filter((a) => entries.some((e) => e.athlete_id === a.id))
              .sort((a, b) => a.last_name.localeCompare(b.last_name))
              .map((ath) => {
                const rows = entries.filter((e) => e.athlete_id === ath.id);
                const age = calculateExactAgeAtDate(ath.birth_date, meet.age_up_date);
                return (
                  <div key={ath.id} className="rounded-md border p-3 text-xs">
                    <div className="mb-2 flex items-center justify-between font-semibold">
                      <span>
                        {ath.last_name}, {ath.first_name} ({ath.gender ?? "—"} · {age ?? "?"} años)
                      </span>
                      <span className="text-muted-foreground">
                        {rows.length}/{meet.max_ind_entries} individuales
                      </span>
                    </div>
                    <table className="w-full text-left">
                      <tbody>
                        {rows.map((en) => {
                          const ev = eventMap.get(en.event_id);
                          return (
                            <tr key={en.id} className="border-t">
                              <td className="py-1 font-medium">
                                #{ev?.event_number} {ev ? `${ev.distance}m ${formatStrokeLabel(ev.stroke)}` : "—"}
                              </td>
                              <td className="py-1 time text-right">{msToMmSsHh(en.seed_time_ms)}</td>
                              <td className="py-1 text-right text-muted-foreground">
                                {en.is_exhibition ? "EXH" : en.is_bonus ? "BON" : "OFICIAL"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            {entries.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No hay inscripciones individuales registradas todavía.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {[...events]
              .sort((a, b) => a.event_number - b.event_number)
              .map((ev) => {
                const evEntries = entries.filter((e) => e.event_id === ev.id);
                const evRelays = relays.filter((r) => r.event_id === ev.id);
                if (!evEntries.length && !evRelays.length) return null;
                return (
                  <div key={ev.id} className="rounded-md border p-3 text-xs">
                    <p className="mb-2 font-semibold">
                      #{ev.event_number} · {ev.distance}m {formatStrokeLabel(ev.stroke, ev.is_relay)} ({ev.gender} · {ev.min_age}-{ev.max_age})
                    </p>
                    <div className="divide-y">
                      {evEntries.map((en) => {
                        const ath = athleteMap.get(en.athlete_id);
                        return (
                          <div key={en.id} className="flex justify-between py-1">
                            <span>{ath ? `${ath.last_name}, ${ath.first_name}` : en.athlete_id}</span>
                            <span className="time font-medium">{msToMmSsHh(en.seed_time_ms)}</span>
                          </div>
                        );
                      })}
                      {evRelays.map((rel) => (
                        <div key={rel.id} className="py-1.5">
                          <div className="flex justify-between font-medium">
                            <span>Relevo {rel.team_letter}</span>
                            <span className="time">{msToMmSsHh(rel.seed_time_ms)}</span>
                          </div>
                          <p className="text-muted-foreground">
                            {(rel.swimmers ?? [])
                              .sort((a, b) => a.leg_order - b.leg_order)
                              .map((s) => {
                                const sw = athleteMap.get(s.athlete_id);
                                return `${s.leg_order <= 4 ? `#${s.leg_order}` : `Sup${s.leg_order - 4}`} ${sw ? `${sw.last_name}, ${sw.first_name}` : s.athlete_id}`;
                              })
                              .join(" · ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
