import { AttendanceExport } from '@/components/attendance-export';
import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useCallback } from 'react';
import { Save, CheckCheck, Check, Clock, X, FileCheck2, CloudOff, RefreshCw } from 'lucide-react';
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
import { ModuleErrorBoundary } from '@/components/ModuleErrorBoundary';
import { captureModuleError } from '@/lib/sentry';
import { ATTENDANCE_NOTES_PLACEHOLDER } from '@/lib/roster-rules';
import {
  clearAttendanceDraft,
  drainOfflineAttendanceQueue,
  enqueueOfflineAttendance,
  getOfflineAttendanceQueue,
  loadAttendanceDraft,
  saveAttendanceDraft,
  type AttendanceDraftMap,
} from '@/lib/attendance-offline';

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
  icon: typeof Check;
  activeClass: string;
}> = [
  { key: 'present', shortLabel: 'Pres.', fullLabel: 'Presente', icon: Check, activeClass: 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700' },
  { key: 'late', shortLabel: 'Tarde', fullLabel: 'Tarde', icon: Clock, activeClass: 'border-amber-600 bg-amber-500 text-slate-950 hover:bg-amber-600' },
  { key: 'absent', shortLabel: 'Aus.', fullLabel: 'Ausente', icon: X, activeClass: 'border-red-700 bg-red-600 text-white hover:bg-red-700' },
  { key: 'excused', shortLabel: 'Just.', fullLabel: 'Justif.', icon: FileCheck2, activeClass: 'border-[#0057FF] bg-[#0057FF] text-white hover:bg-[#0B63CE]' },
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
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-foreground">
            Asistencia a entrenamientos
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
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
      <ModuleErrorBoundary module="attendance" title="Error en la planilla de asistencia">
        <AttendanceSheet key={`${date}-${session}`} date={date} session={session} onSessionChange={setSession} club={club} search={search} />
      </ModuleErrorBoundary>
    </div>
  );
}

function AttendanceSheet({
  date,
  session,
  onSessionChange,
  club,
  search,
}: {
  date: string;
  session: AttendanceRow['session'];
  onSessionChange: (next: AttendanceRow['session']) => void;
  club: string;
  search: string;
}) {
  const { role, club: activeClub } = useAuthClub();
  const sub = useClubSubscription();
  const canEdit = (!role || canEditAttendanceAndMeets(role, activeClub?.status)) && !sub.isReadOnly;
  const clubKey = club === 'all' || club === 'none' ? activeClub?.id ?? club : club;
  const { data: roster } = useSuspenseQuery(attendanceRosterQuery);
  const { data: stored } = useSuspenseQuery(attendanceDayQuery(date));
  const client = useQueryClient();
  const [changes, setChanges] = useState<AttendanceDraftMap>(() => loadAttendanceDraft(clubKey, date, session));
  const [busy, setBusy] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineAttendanceQueue().length);

  // Persistir borrador de asistencia en localStorage para sobrevivir recargas o cortes en piscina
  useEffect(() => {
    saveAttendanceDraft(clubKey, date, session, changes);
  }, [clubKey, date, session, changes]);

  const syncOfflineBatches = useCallback(async () => {
    const queue = getOfflineAttendanceQueue();
    if (!queue.length) return;
    try {
      const { syncedCount, remainingCount } = await drainOfflineAttendanceQueue(async (batch) => {
        await saveAttendance({
          date: batch.date,
          session: batch.session,
          rows: batch.rows,
        });
      });
      setOfflineQueueCount(remainingCount);
      if (syncedCount > 0) {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['attendance'] }),
          client.invalidateQueries({ queryKey: ['attendance-summary'] }),
        ]);
        toast.success(`Asistencia sincronizada: ${syncedCount} lote(s) pendiente(s) guardado(s).`);
      }
    } catch (e) {
      captureModuleError('attendance', e, { action: 'drain_offline_attendance' });
    }
  }, [client]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      void syncOfflineBatches();
    };
    const handleOffline = () => {
      setIsOnline(false);
      toast.warning('Sin señal: los registros se guardarán localmente en el dispositivo.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (navigator.onLine && getOfflineAttendanceQueue().length > 0) {
      void syncOfflineBatches();
    }
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncOfflineBatches]);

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
  const pending = Object.entries(changes).filter(
    (entry): entry is [string, { status: AttendanceRow['status']; notes: string }] => Boolean(entry[1].status)
  );

  async function persistChanges(rowsToSave = pending) {
    if (!canEdit || !rowsToSave.length) return;
    const normalizedRows = rowsToSave.map(([athlete_id, v]) => ({
      athlete_id,
      status: v.status,
      notes: v.notes,
    }));

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineAttendance({ clubKey, date, session, rows: normalizedRows });
      clearAttendanceDraft(clubKey, date, session);
      setChanges({});
      setOfflineQueueCount(getOfflineAttendanceQueue().length);
      toast.info(`Modo Offline: ${normalizedRows.length} asistencia(s) guardadas en el dispositivo.`);
      return;
    }

    setBusy(true);
    try {
      await saveAttendance({
        date,
        session,
        rows: normalizedRows,
      });
      clearAttendanceDraft(clubKey, date, session);
      setChanges({});
      await Promise.all([
        client.invalidateQueries({ queryKey: ['attendance'] }),
        client.invalidateQueries({ queryKey: ['attendance-summary'] }),
      ]);
      toast.success(`Asistencia guardada (${rowsToSave.length} registro${rowsToSave.length === 1 ? '' : 's'}).`);
    } catch (e) {
      captureModuleError('attendance', e, { action: 'save_attendance' });
      const message = e instanceof Error ? e.message : 'Error de red';
      const looksLikeNetwork =
        !navigator.onLine || /fetch|network|timeout|connection|load failed/i.test(message);
      if (looksLikeNetwork) {
        enqueueOfflineAttendance({ clubKey, date, session, rows: normalizedRows });
        clearAttendanceDraft(clubKey, date, session);
        setChanges({});
        setOfflineQueueCount(getOfflineAttendanceQueue().length);
        toast.warning('Corte de conexión: asistencia respaldada localmente para sincronizar luego.');
      } else {
        toast.error(message);
      }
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
        {(!isOnline || offlineQueueCount > 0) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!isOnline}
            onClick={() => void syncOfflineBatches()}
            className="min-h-[40px] gap-1.5 border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {isOnline ? <RefreshCw className="size-3.5" /> : <CloudOff className="size-3.5" />}
            {isOnline
              ? `Sincronizar ${offlineQueueCount} lote(s) offline`
              : `Modo Offline${offlineQueueCount ? ` · ${offlineQueueCount} en cola` : ''}`}
          </Button>
        )}
      </div>

      {/* Encabezado compacto sticky en móvil: selector rápido, contador tabular y Todos Presentes */}
      <div className="sticky top-0 z-20 rounded-xl border border-border bg-card/95 p-3 shadow-xs backdrop-blur lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {Object.entries(trainingSessions).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={session === key ? 'default' : 'outline'}
                onClick={() => onSessionChange(key as AttendanceRow['session'])}
                className="touch-target-pool min-h-[48px] px-3 text-xs font-semibold active:scale-95"
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="text-right">
            <span className="time block text-lg font-bold text-slate-950">
              {summary.total} / {rows.length}
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              registrados
            </span>
          </div>
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !rows.length}
            onClick={() => {
              setChanges((prev) => ({
                ...prev,
                ...Object.fromEntries(rows.map((a) => [a.id, { ...value(a.id), status: 'present' as const }])),
              }));
              toast.info(`${rows.length} nadadores marcados como Presentes. Pulsa Guardar abajo.`);
            }}
            className="touch-target-pool mt-2.5 min-h-[48px] w-full text-xs font-semibold active:scale-95"
          >
            <CheckCheck className="size-4 text-[#0057FF]" />
            Marcar todos presentes ({rows.length})
          </Button>
        )}
      </div>

      {/* Lista responsiva de tarjetas táctiles (>= 52px para uso bajo sol y con una mano) */}
      <div className="space-y-3 pb-20 lg:pb-0">
        {rows.map((a) => {
          const v = value(a.id);
          return (
            <div
              key={a.id}
              className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,220px)] md:items-center md:gap-4 md:space-y-0"
            >
              <div className="min-w-0">
                <p className="break-words text-base font-bold text-slate-950">
                  {a.last_name}, {a.first_name}
                </p>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                  {roster.clubs.find((c) => c.id === a.club_id)?.name ?? 'Sin club'}
                  {!a.is_active ? ' · Inactivo' : ''}
                  {v.status ? ` · ${attendanceStatus[v.status]}` : ' · Pendiente'}
                </p>
              </div>

              <div
                role="group"
                aria-label={`Asistencia de ${a.first_name} ${a.last_name}`}
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {STATUS_BUTTONS.map((btn) => {
                  const selected = v.status === btn.key;
                  const Icon = btn.icon;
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
                        toast.success(`${a.first_name}: ${btn.fullLabel}`, { duration: 1200 });
                      }}
                      className={`touch-target-pool min-h-[52px] min-w-[48px] px-2.5 text-xs font-bold transition-transform active:scale-95 ${
                        selected ? btn.activeClass : 'border-input bg-muted text-foreground hover:bg-secondary'
                      }`}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="sm:hidden">{btn.shortLabel}</span>
                      <span className="hidden sm:inline">{btn.fullLabel}</span>
                    </Button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <Input
                  disabled={busy || !canEdit}
                  aria-label={`Observación de ${a.first_name} ${a.last_name}`}
                  maxLength={500}
                  placeholder={ATTENDANCE_NOTES_PLACEHOLDER}
                  className="min-h-[48px] bg-muted/60 text-foreground"
                  value={v.notes}
                  onChange={(e) =>
                    setChanges((prev) => ({
                      ...prev,
                      [a.id]: { ...v, notes: e.target.value },
                    }))
                  }
                />
                <p className="text-[11px] leading-snug text-slate-500">
                  {ATTENDANCE_NOTES_PLACEHOLDER}
                </p>
              </div>
            </div>
          );
        })}
        {!rows.length && (
          <p className="rounded-xl border border-dashed border-border bg-muted/40 py-10 text-center text-sm text-muted-foreground">
            No hay nadadores con estos filtros.
          </p>
        )}
      </div>

      {/* Barra fija inferior ergonómica para guardar en móvil (encima del Bottom Nav y Safe Area) */}
      {canEdit && (
        <div className="sticky bottom-[calc(4.4rem+env(safe-area-inset-bottom))] z-20 rounded-xl border border-border bg-card/95 p-2.5 shadow-md backdrop-blur lg:hidden">
          <Button
            className="touch-target-pool min-h-[52px] w-full bg-[#061A33] text-sm font-bold text-white hover:bg-[#0B2A52] active:scale-95"
            disabled={busy || !pending.length}
            onClick={() => void persistChanges()}
          >
            <Save className="size-4" />
            {busy
              ? 'Guardando asistencia…'
              : pending.length > 0
              ? `Guardar ${pending.length} cambio(s)`
              : 'Asistencia al día'}
          </Button>
        </div>
      )}
    </div>
  );
}
