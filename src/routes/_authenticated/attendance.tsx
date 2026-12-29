import { AttendanceExport } from '@/components/attendance-export';
import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Save, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { attendanceRosterQuery, attendanceDayQuery, saveAttendance } from '@/lib/attendance-data';
import { attendanceStatus, trainingSessions, localAttendanceDate, attendanceSummary, type AttendanceRow } from '@/lib/attendance';
import { PdfExport } from '@/components/pdf-export';
import { dailyAttendancePdf } from '@/lib/reports';
import { useAuthClub } from '@/contexts/AuthClubContext';
import { useClubSubscription } from '@/hooks/useClubSubscription';
import { canEditAttendanceAndMeets } from '@/lib/tenant-rbac';

export const Route = createFileRoute('/_authenticated/attendance')({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: 'Asistencia a entrenamientos — Swim Lane Coach' },
      { name: 'description', content: 'Registro privado de asistencia de nadadores por fecha y sesión de entrenamiento.' },
      { property: 'og:title', content: 'Asistencia a entrenamientos — Swim Lane Coach' },
      { property: 'og:description', content: 'Asistencias, ausencias y justificadas para el seguimiento del entrenador.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(attendanceRosterQuery),
      context.queryClient.ensureQueryData(attendanceDayQuery(localAttendanceDate())),
    ]),
  component: Attendance,
});

const STATUS_BUTTONS: ReadonlyArray<{
  key: AttendanceRow['status'];
  shortLabel: string;
  fullLabel: string;
  activeClass: string;
}> = [
  { key: 'present', shortLabel: 'P', fullLabel: 'Presente', activeClass: 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700' },
  { key: 'late', shortLabel: 'T', fullLabel: 'Tarde', activeClass: 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600' },
  { key: 'absent', shortLabel: 'A', fullLabel: 'Ausente', activeClass: 'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90' },
  { key: 'excused', shortLabel: 'J', fullLabel: 'Justif.', activeClass: 'border-sky-600 bg-sky-600 text-white hover:bg-sky-700' },
];

function Attendance() {
  const [date, setDate] = useState(localAttendanceDate());
  const [session, setSession] = useState<AttendanceRow['session']>('afternoon');
  const [club, setClub] = useState('all');
  const [search, setSearch] = useState('');
  const { data: roster } = useSuspenseQuery(attendanceRosterQuery);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">
            Control diario en borde de piscina
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-[#061A33]">
            Asistencia a entrenamientos
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Marca presentes, tardanzas, ausencias o justificados por sesión y descarga el consolidado.
          </p>
        </div>
        <AttendanceExport />
      </header>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium">
          Fecha
          <Input
            type="date"
            aria-label="Fecha de entrenamiento"
            className="min-h-[44px]"
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
        <div className="space-y-1">
          <span className="text-sm font-medium">Sesión</span>
          <Select value={session} onValueChange={(v) => setSession(v as AttendanceRow['session'])}>
            <SelectTrigger aria-label="Sesión de entrenamiento" className="min-h-[44px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(trainingSessions).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <span className="text-sm font-medium">Club</span>
          <Select value={club} onValueChange={setClub}>
            <SelectTrigger aria-label="Club de entrenamiento" className="min-h-[44px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos mis clubes</SelectItem>
              <SelectItem value="none">Sin club asignado</SelectItem>
              {roster.clubs.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="text-sm font-medium">
          Nadador
          <Input
            aria-label="Buscar nadador en asistencia"
            placeholder="Nombre o apellido"
            className="min-h-[44px]"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <AttendanceSheet key={`${date}-${session}`} date={date} session={session} club={club} search={search} />
    </div>
  );
}

function AttendanceSheet({
  date,
  session,
  club,
  search,
}: {
  date: string;
  session: AttendanceRow['session'];
  club: string;
  search: string;
}) {
  const { role, club: activeClub } = useAuthClub();
  const sub = useClubSubscription();
  const canEdit = (!role || canEditAttendanceAndMeets(role, activeClub?.status)) && !sub.isReadOnly;
  const { data: roster } = useSuspenseQuery(attendanceRosterQuery);
  const { data: stored } = useSuspenseQuery(attendanceDayQuery(date));
  const client = useQueryClient();
  const [changes, setChanges] = useState<Record<string, { status: AttendanceRow['status'] | ''; notes: string }>>({});
  const [busy, setBusy] = useState(false);

  const rows = roster.athletes.filter(
    (a) =>
      (a.is_active || stored.some((r) => r.athlete_id === a.id && r.session === session)) &&
      (club === 'all' || (club === 'none' ? !a.club_id : a.club_id === club)) &&
      `${a.first_name} ${a.last_name}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  );

  const value = (id: string) =>
    changes[id] ?? stored.find((r) => r.athlete_id === id && r.session === session) ?? { status: '' as const, notes: '' };

  const summary = attendanceSummary(
    rows.flatMap((a) => {
      const v = value(a.id);
      return v.status ? [{ ...v, status: v.status, athlete_id: a.id, training_date: date, session }] : [];
    })
  );
  const pending = Object.entries(changes).filter(([, v]) => v.status);

  async function persistChanges(rowsToSave = pending) {
    if (!canEdit || !rowsToSave.length) return;
    setBusy(true);
    try {
      await saveAttendance({
        date,
        session,
        rows: rowsToSave.map(([athlete_id, v]) => ({ athlete_id, ...v })),
      });
      setChanges({});
      await Promise.all([
        client.invalidateQueries({ queryKey: ['attendance'] }),
        client.invalidateQueries({ queryKey: ['attendance-summary'] }),
      ]);
      toast.success(`Asistencia guardada (${rowsToSave.length} registro${rowsToSave.length === 1 ? '' : 's'}).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Presentes', summary.present],
          ['Tarde', summary.late],
          ['Ausentes', summary.absent],
          ['Justificadas', summary.excused],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-mono text-2xl font-semibold">{n}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <>
            <Button
              variant="outline"
              className="min-h-[44px]"
              disabled={busy || !rows.length}
              onClick={() => {
                setChanges((prev) => ({
                  ...prev,
                  ...Object.fromEntries(rows.map((a) => [a.id, { ...value(a.id), status: 'present' as const }])),
                }));
                toast.info(`${rows.length} nadadores marcados como Presentes. Pulsa Guardar asistencia.`);
              }}
            >
              <CheckCheck className="size-4" />
              Todos presentes
            </Button>
            <Button
              className="min-h-[44px]"
              disabled={busy || !pending.length}
              onClick={() => void persistChanges()}
            >
              <Save className="size-4" />
              {busy ? 'Guardando…' : `Guardar asistencia${pending.length ? ` (${pending.length})` : ''}`}
            </Button>
          </>
        )}
        <PdfExport
          title="Cuadro Resumido de Asistencia"
          label="PDF Asistencia del día"
          clubId={club === 'all' || club === 'none' ? activeClub?.id : club}
          prepare={(brand) =>
            dailyAttendancePdf({
              date,
              session,
              clubName: roster.clubs.find((c) => c.id === club)?.name ?? activeClub?.name ?? 'Todos los clubes',
              rows: rows.map((a) => ({
                athleteName: `${a.last_name}, ${a.first_name}`,
                status: value(a.id).status,
                notes: value(a.id).notes,
              })),
              brand,
            })
          }
        />
        <span className="text-xs text-muted-foreground">
          {rows.length} nadadores · {rows.length - summary.total} sin registrar
          {pending.length ? ` · ${pending.length} pendientes` : ''}
        </span>
      </div>

      {/* Lista responsiva de tarjetas táctiles (botones >= 44x44px para borde de piscina) */}
      <div className="space-y-2.5">
        {rows.map((a) => {
          const v = value(a.id);
          return (
            <div
              key={a.id}
              className="rounded-xl border bg-card p-3.5 space-y-3 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,220px)] md:items-center md:gap-4 md:space-y-0"
            >
              <div className="min-w-0">
                <p className="break-words font-semibold text-foreground">
                  {a.last_name}, {a.first_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {roster.clubs.find((c) => c.id === a.club_id)?.name ?? 'Sin club'}
                  {!a.is_active ? ' · Inactivo' : ''}
                  {v.status ? ` · ${attendanceStatus[v.status]}` : ' · Sin registrar'}
                </p>
              </div>

              <div
                role="group"
                aria-label={`Asistencia de ${a.first_name} ${a.last_name}`}
                className="grid grid-cols-4 gap-1.5"
              >
                {STATUS_BUTTONS.map((btn) => {
                  const selected = v.status === btn.key;
                  return (
                    <Button
                      key={btn.key}
                      type="button"
                      variant={selected ? 'default' : 'outline'}
                      disabled={busy || !canEdit}
                      aria-pressed={selected}
                      aria-label={`${btn.fullLabel} para ${a.first_name} ${a.last_name}`}
                      onClick={() => {
                        setChanges((prev) => ({
                          ...prev,
                          [a.id]: { ...v, status: btn.key },
                        }));
                        toast.success(`${a.first_name}: ${btn.fullLabel}`, { duration: 1400 });
                      }}
                      className={`min-h-[44px] min-w-[44px] px-2 text-xs font-semibold ${
                        selected ? btn.activeClass : ''
                      }`}
                    >
                      <span className="sm:hidden">{btn.shortLabel}</span>
                      <span className="hidden sm:inline">{btn.fullLabel}</span>
                    </Button>
                  );
                })}
              </div>

              <Input
                disabled={busy || !canEdit}
                aria-label={`Observación de ${a.first_name} ${a.last_name}`}
                maxLength={500}
                placeholder="Observación"
                className="min-h-[44px]"
                value={v.notes}
                onChange={(e) =>
                  setChanges((prev) => ({
                    ...prev,
                    [a.id]: { ...v, notes: e.target.value },
                  }))
                }
              />
            </div>
          );
        })}
        {!rows.length && (
          <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
            No hay nadadores con estos filtros.
          </p>
        )}
      </div>

      {/* Barra flotante rápida en móvil cuando hay cambios pendientes */}
      {canEdit && pending.length > 0 && (
        <div className="sticky bottom-20 z-20 rounded-xl border border-primary/40 bg-background/95 p-3 shadow-lg backdrop-blur lg:hidden">
          <Button
            className="min-h-[46px] w-full font-semibold"
            disabled={busy}
            onClick={() => void persistChanges()}
          >
            <Save className="size-4" />
            {busy ? 'Guardando asistencia…' : `Guardar ${pending.length} cambio(s) de asistencia`}
          </Button>
        </div>
      )}
    </div>
  );
}
