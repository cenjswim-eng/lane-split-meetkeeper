import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Users, Save } from "lucide-react";
import type {
  HytekAthleteProfile,
  HytekMeet,
  HytekMeetEntry,
  HytekMeetEvent,
  HytekRelayEntry,
  HytekRelayLetter,
} from "@/types/hytek";
import {
  calculateExactAgeAtDate,
  validateRelayBeforeSave,
  type ValidatorExistingRelayMember,
} from "@/lib/hytek/entryValidator";
import {
  formatStrokeLabel,
  mmSsHhToMs,
  msToMmSsHh,
} from "@/lib/hytek/timeUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface RelayBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meet: HytekMeet;
  event: HytekMeetEvent;
  athletes: HytekAthleteProfile[];
  allEvents: HytekMeetEvent[];
  existingEntries: HytekMeetEntry[];
  existingRelays: HytekRelayEntry[];
  initialRelay?: HytekRelayEntry | null;
  onSaveRelay: (relay: HytekRelayEntry) => void;
}

const LETTERS: HytekRelayLetter[] = ["A", "B", "C", "D"];

export function RelayBuilderModal({
  open,
  onOpenChange,
  meet,
  event,
  athletes,
  allEvents,
  existingEntries,
  existingRelays,
  initialRelay,
  onSaveRelay,
}: RelayBuilderModalProps) {
  const usedLetters = new Set(
    existingRelays
      .filter((r) => r.event_id === event.id && r.id !== initialRelay?.id)
      .map((r) => r.team_letter)
  );
  const firstFreeLetter =
    initialRelay?.team_letter ?? LETTERS.find((l) => !usedLetters.has(l)) ?? "A";

  const [teamLetter, setTeamLetter] = useState<HytekRelayLetter>(firstFreeLetter);
  const [legs, setLegs] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (const sw of initialRelay?.swimmers ?? []) {
      map[sw.leg_order] = sw.athlete_id;
    }
    return map;
  });
  const [seedInput, setSeedInput] = useState<string>(
    initialRelay?.seed_time_ms ? msToMmSsHh(initialRelay.seed_time_ms) : "NT"
  );

  // Solo nadadores elegibles por edad y género para el relevo
  const eligiblePool = useMemo(() => {
    return athletes
      .filter((a) => {
        const age = calculateExactAgeAtDate(a.birth_date, meet.age_up_date);
        if (age == null || age < event.min_age || age > event.max_age) return false;
        if (event.gender !== "X" && a.gender !== event.gender) return false;
        return true;
      })
      .sort((a, b) => a.last_name.localeCompare(b.last_name));
  }, [athletes, meet.age_up_date, event]);

  const existingRelayMembers: ValidatorExistingRelayMember[] = useMemo(
    () =>
      existingRelays.flatMap((r) =>
        (r.swimmers ?? []).map((sw) => ({
          relay_entry_id: r.id,
          event_id: r.event_id,
          athlete_id: sw.athlete_id,
          leg_order: sw.leg_order,
        }))
      ),
    [existingRelays]
  );

  const selectedSwimmers = useMemo(() => {
    const list: { athlete: { id: string; first_name?: string | null; last_name?: string | null; gender: string | null; birth_date: string | null }; legOrder: number }[] = [];
    for (let order = 1; order <= 8; order++) {
      const aid = legs[order];
      if (!aid) continue;
      const ath = athletes.find((a) => a.id === aid);
      if (ath) list.push({ athlete: ath, legOrder: order });
    }
    return list;
  }, [legs, athletes]);

  const validation = useMemo(
    () =>
      validateRelayBeforeSave({
        meet,
        event: {
          ...event,
          is_relay: true,
        },
        athletes: selectedSwimmers,
        allEvents,
        existingEntries,
        existingRelayMembers,
        relayEntryId: initialRelay?.id,
      }),
    [meet, event, selectedSwimmers, allEvents, existingEntries, existingRelayMembers, initialRelay?.id]
  );

  function handleSave() {
    if (!validation.valid) return;
    const parsedSeed = mmSsHhToMs(seedInput);
    if (!parsedSeed.valid) return;
    const relayId = initialRelay?.id ?? `relay-${event.id}-${teamLetter}-${Date.now()}`;
    onSaveRelay({
      id: relayId,
      meet_id: meet.id,
      event_id: event.id,
      team_letter: teamLetter,
      seed_time_ms: parsedSeed.ms,
      seed_course: meet.course,
      swimmers: selectedSwimmers.map((s) => ({
        relay_entry_id: relayId,
        athlete_id: s.athlete.id,
        leg_order: s.legOrder,
      })),
    });
    onOpenChange(false);
  }

  const parsedSeed = mmSsHhToMs(seedInput);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Constructor de Relevo · #{event.event_number} {event.distance}m {formatStrokeLabel(event.stroke, true)}
          </DialogTitle>
          <DialogDescription>
            Categoría {event.min_age}-{event.max_age} ({event.gender === "X" ? "Mixto" : event.gender}) · 4 titulares obligatorios y hasta 4 suplentes
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Equipo de Relevo</Label>
              <div className="mt-1 flex gap-1.5">
                {LETTERS.map((l) => (
                  <Button
                    key={l}
                    type="button"
                    size="sm"
                    variant={teamLetter === l ? "default" : "outline"}
                    disabled={usedLetters.has(l)}
                    onClick={() => setTeamLetter(l)}
                  >
                    Relevo {l}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Label htmlFor="relay-seed-time">Tiempo de Siembra (MM:SS.hh o NT)</Label>
              <Input
                id="relay-seed-time"
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                placeholder="1:48.50 o NT"
                className="mt-1 time"
              />
              {!parsedSeed.valid && (
                <p className="mt-1 text-xs text-destructive">Formato inválido. Usa MM:SS.hh o NT.</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                Titulares (Orden 1 – 4)
              </p>
              {[1, 2, 3, 4].map((order) => (
                <div key={order} className="grid gap-1">
                  <Label className="text-xs">Posta #{order}</Label>
                  <select
                    aria-label={`Titular posta ${order}`}
                    className="h-9 rounded-md border bg-background px-2 text-xs"
                    value={legs[order] ?? ""}
                    onChange={(e) => setLegs((prev) => ({ ...prev, [order]: e.target.value }))}
                  >
                    <option value="">Seleccionar nadador...</option>
                    {eligiblePool.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.last_name}, {a.first_name} ({a.gender} · {calculateExactAgeAtDate(a.birth_date, meet.age_up_date)}a)
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Suplentes (Orden 5 – 8, opcionales)
              </p>
              {[5, 6, 7, 8].map((order) => (
                <div key={order} className="grid gap-1">
                  <Label className="text-xs">Suplente #{order - 4}</Label>
                  <select
                    aria-label={`Suplente ${order - 4}`}
                    className="h-9 rounded-md border bg-background px-2 text-xs"
                    value={legs[order] ?? ""}
                    onChange={(e) => setLegs((prev) => ({ ...prev, [order]: e.target.value }))}
                  >
                    <option value="">Sin suplente</option>
                    {eligiblePool.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.last_name}, {a.first_name} ({a.gender} · {calculateExactAgeAtDate(a.birth_date, meet.age_up_date)}a)
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {validation.blockers.length > 0 ? (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" />
                Reglas pendientes antes de guardar:
              </p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {validation.blockers.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Relevo {teamLetter} válido según reglas Hy-Tek (edad, género y límites).</span>
            </div>
          )}

          {validation.warnings.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {validation.warnings.join(" · ")}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!validation.valid || !parsedSeed.valid}
              onClick={handleSave}
            >
              <Save className="h-4 w-4" />
              Guardar Relevo {teamLetter}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
