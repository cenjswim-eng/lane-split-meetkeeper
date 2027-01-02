import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  decideAccess,
  manageAccountAccess,
  suspendExpiredAccounts,
  syncManagedProfiles,
} from '@/lib/access-approval.functions';
import { computeTrialEndDate, FREE_TRIAL_DAYS } from '@/lib/subscription-reminders';
import {
  classifyAccountSubscription,
  computeAccessSummaryStats,
  computeNextRenewalDate,
  DEFAULT_SUSPENSION_REASONS,
  filterManagedAccounts,
  formatPreservedDataSummary,
  PLAN_TIERS,
  type AccessAuditEntry,
  type AccountFilterMode,
  type ManagedAccountProfile,
  type PreservedDataCounts,
} from '@/lib/access-control';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ContactSubmissions } from '@/components/contact-submissions';
import {
  AlertTriangle,
  Ban,
  CalendarPlus,
  Check,
  Database,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

const requestsQuery = queryOptions({
  queryKey: ['access-requests'],
  queryFn: async () => {
    const { data: owner, error } = await supabase.rpc('is_app_owner');
    if (error) throw error;
    if (!owner) {
      return {
        owner: false,
        enhancedSchema: false,
        accounts: [] as ManagedAccountProfile[],
        auditLogs: [] as AccessAuditEntry[],
      };
    }

    const rich = await supabase.rpc('owner_list_managed_accounts' as any);
    if (!rich.error && Array.isArray(rich.data)) {
      const auditRes = await supabase
        .from('access_audit_log' as any)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40);

      const accounts: ManagedAccountProfile[] = rich.data.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        email: r.email,
        status: (r.status as ManagedAccountProfile['status']) || 'pending',
        created_at: r.created_at,
        decided_at: r.decided_at,
        plan_name: r.plan_name || 'Club',
        subscription_expires_at: r.subscription_expires_at,
        suspended_at: r.suspended_at,
        reactivated_at: r.reactivated_at,
        suspension_reason: r.suspension_reason,
        owner_notes: r.owner_notes,
        display_name: r.display_name || '',
        club_name: r.club_name || '',
        club_code: r.club_code || '',
        has_admin_role: Boolean(r.has_admin_role),
        is_owner: Boolean(r.is_owner),
        athletes_count: Number(r.athletes_count ?? 0),
        clubs_count: Number(r.clubs_count ?? 0),
        meets_count: Number(r.meets_count ?? 0),
        results_count: Number(r.results_count ?? 0),
        documents_count: Number(r.documents_count ?? 0),
      }));

      const auditLogs: AccessAuditEntry[] = ((auditRes.data ?? []) as any[]).map((l) => {
        const snap = (l.preserved_snapshot && typeof l.preserved_snapshot === 'object'
          ? l.preserved_snapshot
          : {}) as Record<string, unknown>;
        return {
          id: l.id,
          access_request_id: l.access_request_id,
          user_id: l.user_id,
          email: l.email,
          action: (l.action as AccessAuditEntry['action']) || 'updated',
          reason: l.reason,
          plan_name: l.plan_name,
          expires_at: l.expires_at,
          preserved_snapshot: {
            athletes: Number(snap.athletes ?? 0),
            clubs: Number(snap.clubs ?? 0),
            meets: Number(snap.meets ?? 0),
            results: Number(snap.results ?? 0),
            documents: Number(snap.documents ?? 0),
          },
          created_at: l.created_at,
        };
      });

      return { owner: true, enhancedSchema: true, accounts, auditLogs };
    }

    // Fallback retrocompatible si la migración 0053 aún no se aplicó
    const result = await supabase
      .from('access_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (result.error) throw result.error;

    const accounts: ManagedAccountProfile[] = ((result.data ?? []) as any[]).map((r) => ({
      id: r.id,
      user_id: r.user_id,
      email: r.email,
      status: (r.status as ManagedAccountProfile['status']) || 'pending',
      created_at: r.created_at,
      decided_at: r.decided_at,
      plan_name: r.plan_name || 'Club',
      subscription_expires_at: r.subscription_expires_at ?? null,
      suspended_at: r.suspended_at ?? null,
      reactivated_at: r.reactivated_at ?? null,
      suspension_reason: r.suspension_reason ?? null,
      owner_notes: r.owner_notes ?? null,
      display_name: '',
      club_name: '',
      club_code: '',
      has_admin_role: r.status === 'approved',
      is_owner: false,
      athletes_count: 0,
      clubs_count: 0,
      meets_count: 0,
      results_count: 0,
      documents_count: 0,
    }));

    return { owner: true, enhancedSchema: false, accounts, auditLogs: [] as AccessAuditEntry[] };
  },
});

export const Route = createFileRoute('/_authenticated/access')({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: 'Control de Accesos y Suscripciones — Swim Lane Coach' },
      { name: 'description', content: 'Suspensión mensual, reactivación y resguardo de datos por perfil.' },
      { property: 'og:title', content: 'Control de Accesos — Swim Lane Coach' },
      { name: 'twitter:title', content: 'Control de Accesos — Swim Lane Coach' },
      { property: 'og:description', content: 'Administración de cuentas y preservación de historial deportivo.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(requestsQuery),
  component: AccessPage,
});

const AUDIT_LABELS: Record<AccessAuditEntry['action'], { label: string; cls: string }> = {
  approved: { label: 'Aprobada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  reactivated: { label: 'Reactivada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  renewed: { label: 'Renovada', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30' },
  suspended: { label: 'Suspendida', cls: 'bg-amber-500/15 text-amber-300 dark:text-amber-300 border-amber-500/40' },
  rejected: { label: 'Rechazada', cls: 'bg-destructive/15 text-destructive border-destructive/30' },
  synced: { label: 'Sincronizada', cls: 'bg-secondary text-secondary-foreground' },
  updated: { label: 'Actualizada', cls: 'bg-secondary text-secondary-foreground' },
};

function AccessPage() {
  const { data, refetch } = useSuspenseQuery(requestsQuery);
  const { queryClient } = Route.useRouteContext();
  const decide = useServerFn(decideAccess);
  const manageFn = useServerFn(manageAccountAccess);
  const syncFn = useServerFn(syncManagedProfiles);
  const suspendExpiredFn = useServerFn(suspendExpiredAccounts);

  const [busy, setBusy] = useState(false);
  const [filterMode, setFilterMode] = useState<AccountFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal de suspensión
  const [suspendTarget, setSuspendTarget] = useState<ManagedAccountProfile | null>(null);
  const [suspendReason, setSuspendReason] = useState<string>(DEFAULT_SUSPENSION_REASONS[0]);
  const [suspendCustomReason, setSuspendCustomReason] = useState('');

  // Modal de edición de plan / vigencia / notas
  const [metaTarget, setMetaTarget] = useState<ManagedAccountProfile | null>(null);
  const [editPlan, setEditPlan] = useState('Club');
  const [editExpires, setEditExpires] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const stats = useMemo(() => computeAccessSummaryStats(data.accounts, todayIso), [data.accounts, todayIso]);
  const filteredAccounts = useMemo(
    () => filterManagedAccounts(data.accounts, filterMode, searchQuery, todayIso),
    [data.accounts, filterMode, searchQuery, todayIso]
  );

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ['access-requests'] });
    await refetch();
  }

  async function handleStartTrial(account: ManagedAccountProfile) {
    const trialEnd = computeTrialEndDate(FREE_TRIAL_DAYS, todayIso);
    if (!window.confirm(`¿Activar ${FREE_TRIAL_DAYS} días de prueba gratuita para ${account.email} (vence el ${trialEnd})? Luego deberá realizar el pago para continuar.`)) return;
    setBusy(true);
    try {
      await manageFn({
        data: {
          id: account.id,
          action: 'approve',
          plan_name: 'Prueba Gratuita (8 días)',
          expires_at: trialEnd,
        },
      });
      await refreshAll();
      toast.success(`Prueba gratuita de ${FREE_TRIAL_DAYS} días activada hasta ${trialEnd}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo activar la prueba gratuita.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(account: ManagedAccountProfile, approve: boolean) {
    const confirmMsg = approve
      ? `¿Autorizar a ${account.email}? Se activará su acceso con 1 mes de vigencia inicial.`
      : `¿Rechazar la solicitud de ${account.email}?`;
    if (!window.confirm(confirmMsg)) return;

    setBusy(true);
    try {
      if (data.enhancedSchema) {
        await manageFn({
          data: {
            id: account.id,
            action: approve ? 'approve' : 'reject',
            plan_name: account.plan_name || 'Club',
            expires_at: approve ? computeNextRenewalDate(null, 1, todayIso) : null,
          },
        });
      } else {
        await decide({ data: { id: account.id, approve } });
      }
      await refreshAll();
      toast.success(approve ? 'Cuenta aprobada y activada por 1 mes.' : 'Solicitud rechazada.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmSuspend() {
    if (!suspendTarget) return;
    const finalReason = suspendCustomReason.trim() || suspendReason;
    setBusy(true);
    try {
      await manageFn({
        data: {
          id: suspendTarget.id,
          action: 'suspend',
          reason: finalReason,
        },
      });
      await refreshAll();
      toast.success(
        `Acceso de ${suspendTarget.email} suspendido. Sus ${suspendTarget.athletes_count} atletas y ${suspendTarget.results_count} marcas permanecen guardados.`
      );
      setSuspendTarget(null);
      setSuspendCustomReason('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo suspender el acceso.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReactivateOrRenew(account: ManagedAccountProfile, addMonth: boolean) {
    const nextDate = addMonth
      ? computeNextRenewalDate(account.subscription_expires_at, 1, todayIso)
      : account.subscription_expires_at;
    const wasSuspended = account.status === 'suspended';

    const msg = wasSuspended
      ? addMonth
        ? `¿Reactivar el acceso de ${account.email} y renovar hasta ${nextDate}? Recuperará de inmediato sus ${account.athletes_count} atletas y ${account.results_count} marcas guardadas.`
        : `¿Reactivar el acceso de ${account.email} conservando sus ${account.athletes_count} atletas y todos sus datos previos?`
      : `¿Renovar la suscripción de ${account.email} por 1 mes (hasta ${nextDate})?`;

    if (!window.confirm(msg)) return;

    setBusy(true);
    try {
      await manageFn({
        data: {
          id: account.id,
          action: addMonth ? 'renew' : 'reactivate',
          expires_at: nextDate,
        },
      });
      await refreshAll();
      toast.success(
        wasSuspended
          ? `¡Acceso reactivado para ${account.email}! Todos sus datos históricos siguen intactos.`
          : `Suscripción renovada hasta ${nextDate}.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar el acceso.');
    } finally {
      setBusy(false);
    }
  }

  function openMetaDialog(acc: ManagedAccountProfile) {
    setMetaTarget(acc);
    setEditPlan(acc.plan_name || 'Club');
    setEditExpires(acc.subscription_expires_at || '');
    setEditNotes(acc.owner_notes || '');
  }

  async function saveMeta() {
    if (!metaTarget) return;
    setBusy(true);
    try {
      await manageFn({
        data: {
          id: metaTarget.id,
          action: 'update_meta',
          plan_name: editPlan.trim() || 'Club',
          expires_at: editExpires.trim() ? editExpires.trim() : null,
          notes: editNotes.trim() || null,
        },
      });
      await refreshAll();
      toast.success('Datos del plan y vigencia actualizados.');
      setMetaTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la configuración.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncProfiles() {
    setBusy(true);
    try {
      const res = await syncFn();
      await refreshAll();
      toast.success(
        res.synced > 0
          ? `Se sincronizaron ${res.synced} perfiles existentes al panel de control.`
          : 'Todos los perfiles creados ya están sincronizados.'
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron sincronizar los perfiles.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSuspendAllExpired() {
    if (!stats.expired) return;
    if (
      !window.confirm(
        `¿Suspender las ${stats.expired} cuenta(s) cuya suscripción ya venció? Ningún dato histórico será eliminado.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await suspendExpiredFn();
      await refreshAll();
      toast.success(`Se suspendieron ${res.suspendedCount} cuenta(s) vencidas conservando toda su información.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron suspender las cuentas vencidas.');
    } finally {
      setBusy(false);
    }
  }

  if (!data.owner) {
    return (
      <div className="rounded-lg border bg-card p-8 text-center">
        <p className="text-muted-foreground">Solo el dueño principal puede revisar, suspender y reactivar cuentas.</p>
      </div>
    );
  }

  return (
    <section className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-7 text-primary" />
            <h1 className="text-3xl font-bold uppercase sm:text-4xl">Control de Accesos y Suscripciones</h1>
          </div>
          <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">
            Suspende cuentas por falta de renovación mensual y vuelve a activarlas en cualquier momento: todos los atletas, clubes, torneos y marcas del perfil se conservan intactos en la base de datos.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {data.enhancedSchema && (
            <Button variant="outline" size="sm" disabled={busy} onClick={handleSyncProfiles} className="gap-1.5">
              <Users className="size-4" />
              Sincronizar perfiles
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void refetch()} className="gap-1.5">
            <RefreshCw className="size-4" />
            Actualizar
          </Button>
        </div>
      </div>

      {!data.enhancedSchema && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <div className="flex items-center gap-2 font-semibold text-amber-300 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Modo básico activo (migración SQL 0053 pendiente)</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            La suspensión y reactivación ya conservan los datos de cada perfil, pero aplica <code>drizzle/migrations/0053_access_suspension_profiles_preservation.sql</code> en Supabase para ver el conteo de atletas/marcas guardadas, fechas de vencimiento mensual e historial de movimientos.
          </p>
        </div>
      )}

      {/* Tarjetas KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Cuentas Activas</p>
          <p className="time mt-2 text-3xl font-bold text-emerald-600 dark:text-emerald-400">{stats.active}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{stats.totalAthletes} atletas en plataforma</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Suspendidas (Datos Guardados)</p>
          <p className="time mt-2 text-3xl font-bold text-amber-600 dark:text-amber-400">{stats.suspended}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {stats.suspendedAthletes} atletas · {stats.suspendedResults} marcas protegidas
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Vencidas / Por Vencer</p>
          <p className="time mt-2 text-3xl font-bold text-destructive">{stats.expired + stats.expiringSoon}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {stats.expired} vencida(s) · {stats.expiringSoon} por vencer
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Solicitudes Pendientes</p>
          <p className="time mt-2 text-3xl font-bold text-primary">{stats.pending}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Nuevos registros por revisar</p>
        </div>
      </div>

      {/* Banner de cuentas vencidas listas para suspender */}
      {stats.expired > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-destructive">
              Hay {stats.expired} cuenta(s) activa(s) con período mensual vencido
            </p>
            <p className="text-xs text-muted-foreground">
              Puedes suspenderlas en un clic sin borrar ninguno de sus atletas, competencias ni resultados.
            </p>
          </div>
          <Button variant="destructive" size="sm" disabled={busy} onClick={handleSuspendAllExpired} className="gap-1.5">
            <Ban className="size-4" />
            Suspender vencidas ({stats.expired})
          </Button>
        </div>
      )}

      {/* Filtros y Buscador */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `Todas (${stats.totalAccounts})`],
              ['active', `Activas (${stats.active})`],
              ['suspended', `Suspendidas (${stats.suspended})`],
              ['expired_or_due', `Vencidas / Por vencer (${stats.expired + stats.expiringSoon})`],
              ['pending', `Pendientes (${stats.pending})`],
              ['rejected', 'Rechazadas'],
            ] as const
          ).map(([mode, label]) => (
            <Button
              key={mode}
              size="sm"
              variant={filterMode === mode ? 'default' : 'ghost'}
              onClick={() => setFilterMode(mode)}
              className="h-8 text-xs"
            >
              {label}
            </Button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            placeholder="Buscar correo, club o entrenador..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 pl-8 text-xs"
          />
        </div>
      </div>

      {/* Lista de Perfiles */}
      {!filteredAccounts.length ? (
        <div className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
          No hay cuentas que coincidan con los filtros actuales.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAccounts.map((acc) => {
            const sub = classifyAccountSubscription(acc, todayIso);
            const preservedCounts: PreservedDataCounts = {
              athletes: acc.athletes_count,
              clubs: acc.clubs_count,
              meets: acc.meets_count,
              results: acc.results_count,
              documents: acc.documents_count,
            };

            const badgeClass =
              acc.status === 'approved'
                ? sub.health === 'expired'
                  ? 'border-destructive/50 bg-destructive/15 text-destructive'
                  : sub.health === 'expiring_soon'
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : acc.status === 'suspended'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 dark:text-amber-300'
                : acc.status === 'pending'
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                : 'border-destructive/40 bg-destructive/10 text-destructive';

            return (
              <article
                key={acc.id}
                className="rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground break-all">{acc.email}</span>
                      {acc.is_owner && (
                        <Badge variant="outline" className="border-primary/50 bg-primary/10 text-primary text-[11px]">
                          Dueño Principal
                        </Badge>
                      )}
                      <Badge variant="outline" className={`text-[11px] ${badgeClass}`}>
                        {sub.label}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        Plan {acc.plan_name || 'Club'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {(acc.display_name || acc.club_name || acc.club_code) && (
                        <span className="font-medium text-foreground">
                          {[
                            acc.display_name,
                            acc.club_code ? `[${acc.club_code}]` : '',
                            acc.club_name,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                      <span>Alta: {new Date(acc.created_at).toLocaleDateString('es')}</span>
                      {acc.subscription_expires_at && (
                        <span className="font-mono">Vence: {acc.subscription_expires_at}</span>
                      )}
                      {acc.suspended_at && acc.status === 'suspended' && (
                        <span>Suspendido: {new Date(acc.suspended_at).toLocaleDateString('es')}</span>
                      )}
                      {acc.reactivated_at && acc.status === 'approved' && (
                        <span>Última reactivación: {new Date(acc.reactivated_at).toLocaleDateString('es')}</span>
                      )}
                    </div>

                    {/* Datos conservados del perfil */}
                    {data.enhancedSchema && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
                        <Database className="size-3.5 shrink-0 text-primary" />
                        <span className="font-medium text-foreground">Datos respaldados en perfil:</span>
                        <span className="text-muted-foreground">{formatPreservedDataSummary(preservedCounts)}</span>
                      </div>
                    )}

                    {acc.suspension_reason && acc.status === 'suspended' && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        Motivo de suspensión: {acc.suspension_reason}
                      </p>
                    )}
                    {acc.owner_notes && (
                      <p className="text-xs text-muted-foreground italic">Nota: {acc.owner_notes}</p>
                    )}
                  </div>

                  {/* Acciones */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {acc.status === 'pending' && (
                      <>
                        <Button size="sm" disabled={busy} onClick={() => void handleDecide(acc, true)} className="gap-1.5">
                          <Check className="size-4" />
                          Aprobar (+1 mes)
                        </Button>
                        {data.enhancedSchema && (
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleStartTrial(acc)} className="gap-1.5 border-sky-500/40 text-sky-300 hover:bg-sky-500/10">
                            Prueba {FREE_TRIAL_DAYS} días
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void handleDecide(acc, false)}
                          className="gap-1.5"
                        >
                          <X className="size-4" />
                          Rechazar
                        </Button>
                      </>
                    )}

                    {acc.status === 'approved' && !acc.is_owner && (
                      <>
                        {data.enhancedSchema && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void handleReactivateOrRenew(acc, true)}
                              className="gap-1.5"
                            >
                              <CalendarPlus className="size-4 text-primary" />
                              +1 Mes
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => openMetaDialog(acc)}
                              className="gap-1.5"
                            >
                              <Settings2 className="size-4" />
                              Plan / Notas
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => {
                            setSuspendTarget(acc);
                            setSuspendReason(DEFAULT_SUSPENSION_REASONS[0]);
                            setSuspendCustomReason('');
                          }}
                          className="gap-1.5"
                        >
                          <Ban className="size-4" />
                          Suspender acceso
                        </Button>
                      </>
                    )}

                    {acc.status === 'suspended' && (
                      <>
                        {data.enhancedSchema && (
                          <>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleReactivateOrRenew(acc, true)}
                              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <RotateCcw className="size-4" />
                              Reactivar +1 Mes
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => openMetaDialog(acc)}
                              className="gap-1.5"
                            >
                              <Settings2 className="size-4" />
                              Plan / Notas
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant={data.enhancedSchema ? 'outline' : 'default'}
                          disabled={busy}
                          onClick={() => void handleReactivateOrRenew(acc, false)}
                          className="gap-1.5"
                        >
                          <RotateCcw className="size-4" />
                          {data.enhancedSchema ? 'Solo reactivar' : 'Reactivar'}
                        </Button>
                      </>
                    )}

                    {acc.status === 'rejected' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleDecide(acc, true)}
                        className="gap-1.5"
                      >
                        <RotateCcw className="size-4" />
                        Reconsiderar y aprobar
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Historial de Auditoría */}
      {data.auditLogs.length > 0 && (
        <section className="space-y-3 border-t pt-6">
          <div className="flex items-center gap-2">
            <History className="size-5 text-primary" />
            <h2 className="text-xl font-semibold">Historial de Suspensiones, Renovaciones y Reactivaciones</h2>
          </div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Fecha</th>
                  <th className="px-3 py-2.5 font-medium">Cuenta</th>
                  <th className="px-3 py-2.5 font-medium">Acción</th>
                  <th className="px-3 py-2.5 font-medium">Motivo / Vigencia</th>
                  <th className="px-3 py-2.5 font-medium">Datos Conservados</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.auditLogs.map((log) => {
                  const meta = AUDIT_LABELS[log.action] ?? AUDIT_LABELS.updated;
                  return (
                    <tr key={log.id} className="hover:bg-muted/40">
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono">
                        {new Date(log.created_at).toLocaleString('es')}
                      </td>
                      <td className="px-3 py-2.5 font-medium">{log.email}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant="outline" className={`text-[10px] ${meta.cls}`}>
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {[log.reason, log.expires_at ? `Vence: ${log.expires_at}` : null].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {formatPreservedDataSummary(log.preserved_snapshot)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ContactSubmissions />

      {/* Diálogo para Suspender Acceso garantizando preservación */}
      <Dialog open={!!suspendTarget} onOpenChange={(o) => { if (!o) setSuspendTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Suspender acceso temporalmente</DialogTitle>
            <DialogDescription>
              La cuenta <strong>{suspendTarget?.email}</strong> no podrá iniciar sesión ni operar hasta que la reactives el próximo mes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                Resguardo garantizado de información
              </p>
              <p className="mt-1 text-muted-foreground">
                Se conservarán intactos:{' '}
                <strong>
                  {suspendTarget
                    ? formatPreservedDataSummary({
                        athletes: suspendTarget.athletes_count,
                        clubs: suspendTarget.clubs_count,
                        meets: suspendTarget.meets_count,
                        results: suspendTarget.results_count,
                        documents: suspendTarget.documents_count,
                      })
                    : 'todos sus registros'}
                </strong>
                . Al reactivar su acceso el próximo mes, todo reaparecerá automáticamente.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="suspend-reason-select">Motivo de la suspensión</Label>
              <select
                id="suspend-reason-select"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
              >
                {DEFAULT_SUSPENSION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="suspend-custom-reason">Detalle adicional (opcional)</Label>
              <Input
                id="suspend-custom-reason"
                placeholder="Ej. Pendiente mensualidad de enero..."
                value={suspendCustomReason}
                onChange={(e) => setSuspendCustomReason(e.target.value)}
                maxLength={200}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuspendTarget(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={() => void confirmSuspend()} disabled={busy} className="gap-1.5">
              <Ban className="size-4" />
              {busy ? 'Suspendiendo...' : 'Confirmar suspensión'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo para Plan, Fecha de Corte y Notas */}
      <Dialog open={!!metaTarget} onOpenChange={(o) => { if (!o) setMetaTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Plan y vigencia mensual</DialogTitle>
            <DialogDescription>{metaTarget?.email}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-plan">Plan contratado</Label>
              <select
                id="edit-plan"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={editPlan}
                onChange={(e) => setEditPlan(e.target.value)}
              >
                {PLAN_TIERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-expires">Próxima fecha de vencimiento</Label>
              <div className="flex gap-2">
                <Input
                  id="edit-expires"
                  type="date"
                  value={editExpires}
                  onChange={(e) => setEditExpires(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditExpires(computeNextRenewalDate(editExpires || null, 1, todayIso))}
                >
                  +1 mes
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">Déjalo vacío si la cuenta no tiene fecha límite.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-notes">Notas internas del dueño</Label>
              <Input
                id="edit-notes"
                placeholder="Ej. Pagó por transferencia, próximo corte día 15..."
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                maxLength={400}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMetaTarget(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void saveMeta()} disabled={busy}>
              {busy ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
