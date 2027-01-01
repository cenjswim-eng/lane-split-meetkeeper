import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  DollarSign,
  Mail,
  MessageCircle,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  computeAdminDashboardKpis,
  PLAN_QUOTA_PRESETS,
  SUBSCRIPTION_STATUS_LABELS,
  type AdminClubOverviewRow,
  type AdminPaymentRow,
} from "@/lib/subscription-quotas";
import {
  buildSuperAdminReminderMessage,
  buildSuperAdminWhatsAppUrl,
  computeDaysUntilEnd,
  formatRenewalDate,
  getRenewalCountdownLabel,
  PREVENTIVE_REMINDER_DAYS,
  selectExpiringClubsForReminders,
} from "@/lib/subscription-reminders";
import type { SubscriptionPlanType, SubscriptionStatusType } from "@/lib/tenant-rbac";

export interface AdminAlertLogRow {
  id: string;
  club_id: string;
  recipient_email: string;
  alert_type: string;
  days_remaining: number;
  period_end_snapshot: string;
  status: string;
  error_message: string | null;
  created_at: string;
}

interface AdminDashboardViewProps {
  clubs: AdminClubOverviewRow[];
  recentPayments: AdminPaymentRow[];
  alertLogs?: AdminAlertLogRow[];
  totalAthletesPlatform: number;
  monthlyRevenueUsd: number;
  schemaReady?: boolean;
  schemaError?: string | null;
  onRefresh: () => Promise<void> | void;
}

const PAYMENT_METHODS = ["Pago Móvil", "Zelle", "Transferencia Bancaria", "Binance / USDT", "Efectivo", "Otro"];

export function AdminDashboardView({
  clubs,
  recentPayments,
  alertLogs = [],
  totalAthletesPlatform,
  monthlyRevenueUsd,
  schemaReady = true,
  schemaError = null,
  onRefresh,
}: AdminDashboardViewProps) {
  const qc = useQueryClient();
  const { refreshAuthClub } = useAuthClub();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Modales por acción
  const [payClub, setPayClub] = useState<AdminClubOverviewRow | null>(null);
  const [payAmount, setPayAmount] = useState("39");
  const [payMethod, setPayMethod] = useState(PAYMENT_METHODS[0]!);
  const [payRef, setPayRef] = useState("");
  const [payDays, setPayDays] = useState("30");
  const [payNotes, setPayNotes] = useState("");
  const [payIdempotencyKey, setPayIdempotencyKey] = useState<string>("");

  const [editClub, setEditClub] = useState<AdminClubOverviewRow | null>(null);
  const [editPlan, setEditPlan] = useState<SubscriptionPlanType>("club");
  const [editMaxAthletes, setEditMaxAthletes] = useState("200");
  const [editMaxCoaches, setEditMaxCoaches] = useState("5");

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newAssoc, setNewAssoc] = useState("");
  const [newPlan, setNewPlan] = useState<SubscriptionPlanType>("trial");
  const [newMaxAth, setNewMaxAth] = useState("25");
  const [newMaxCoaches, setNewMaxCoaches] = useState("2");
  const [newDays, setNewDays] = useState("14");
  const [newEmail, setNewEmail] = useState("");
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);

  const kpis = useMemo(
    () => computeAdminDashboardKpis(clubs, totalAthletesPlatform, monthlyRevenueUsd),
    [clubs, totalAthletesPlatform, monthlyRevenueUsd]
  );

  const expiringClubs = useMemo(
    () => selectExpiringClubsForReminders(clubs, PREVENTIVE_REMINDER_DAYS),
    [clubs]
  );

  const clubNameMap = useMemo(
    () => new Map(clubs.map((c) => [c.id, c.name])),
    [clubs]
  );

  const filteredClubs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clubs.filter((c) => {
      if (statusFilter === "expiring_soon") {
        const d = computeDaysUntilEnd(c.current_period_end);
        const matchesWindow =
          (d !== null && d <= PREVENTIVE_REMINDER_DAYS) || c.subscription_status === "past_due";
        if (!matchesWindow || c.subscription_status === "suspended") return false;
      } else if (statusFilter !== "all" && c.subscription_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return `${c.name} ${c.federation_code} ${c.association} ${c.admin_email ?? ""} ${c.invited_admin_email ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [clubs, query, statusFilter]);

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["superadmin-overview"] }),
      refreshAuthClub(),
    ]);
    await onRefresh();
  }

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payClub) return;
      const amount = Number(payAmount);
      const days = Math.trunc(Number(payDays));
      if (!Number.isFinite(amount) || amount < 0) throw new Error("Monto USD inválido.");
      if (!Number.isFinite(days) || days <= 0) throw new Error("Los días del período deben ser mayores a 0.");

      const { data, error } = await (supabase.rpc as any)("admin_record_subscription_payment", {
        p_club_id: payClub.id,
        p_amount_usd: amount,
        p_payment_method: payMethod,
        p_reference: payRef,
        p_period_days: days,
        p_notes: payNotes,
        p_idempotency_key: payIdempotencyKey || null,
      });
      if (error) throw new Error(error.message);
      return data as { idempotent_replay?: boolean } | null;
    },
    onSuccess: async (res) => {
      toast.success(
        res?.idempotent_replay
          ? `Pago ya registrado previamente (idempotencia aplicada para ${payClub?.name}).`
          : `Pago registrado y suscripción de ${payClub?.name} renovada.`
      );
      setPayClub(null);
      setPayRef("");
      setPayIdempotencyKey("");
      setPayNotes("");
      await invalidateAll();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo registrar el pago."),
  });

  const updatePlanMutation = useMutation({
    mutationFn: async () => {
      if (!editClub) return;
      const maxAth = Math.max(0, Math.trunc(Number(editMaxAthletes) || 0));
      const maxCoaches = Math.max(0, Math.trunc(Number(editMaxCoaches) || 0));
      const { error } = await (supabase.rpc as any)("admin_update_club_plan", {
        p_club_id: editClub.id,
        p_plan_type: editPlan,
        p_max_athletes: maxAth,
        p_max_coaches: maxCoaches,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success(`Plan y límites actualizados para ${editClub?.name}.`);
      setEditClub(null);
      await invalidateAll();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo actualizar el plan."),
  });

  const toggleSuspendMutation = useMutation({
    mutationFn: async (club: AdminClubOverviewRow) => {
      const nextStatus: SubscriptionStatusType = club.subscription_status === "suspended" ? "active" : "suspended";
      const { error } = await (supabase.rpc as any)("admin_set_club_subscription_status", {
        p_club_id: club.id,
        p_subscription_status: nextStatus,
      });
      if (error) throw new Error(error.message);
      return nextStatus;
    },
    onSuccess: async (nextStatus, club) => {
      toast.success(
        nextStatus === "suspended"
          ? `Acceso suspendido para ${club.name} (datos conservados).`
          : `Acceso reactivado para ${club.name}.`
      );
      await invalidateAll();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo cambiar el estado."),
  });

  const createClubMutation = useMutation({
    mutationFn: async () => {
      if (!newName.trim()) throw new Error("Indica el nombre del club.");
      const { data, error } = await (supabase.rpc as any)("admin_create_club_with_invite", {
        p_name: newName.trim(),
        p_federation_code: newCode.trim().toUpperCase(),
        p_association: newAssoc.trim(),
        p_plan_type: newPlan,
        p_max_athletes: Math.max(0, Math.trunc(Number(newMaxAth) || 25)),
        p_max_coaches: Math.max(0, Math.trunc(Number(newMaxCoaches) || 2)),
        p_period_days: Math.max(1, Math.trunc(Number(newDays) || 14)),
        p_admin_email: newEmail.trim() || null,
      });
      if (error) throw new Error(error.message);
      return data as { invite_token?: string; invited_admin_email?: string; name?: string };
    },
    onSuccess: async (res) => {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://swimlanecoach.app";
      const url = `${origin}/auth?invite=${res?.invite_token ?? ""}${
        res?.invited_admin_email ? `&email=${encodeURIComponent(res.invited_admin_email)}` : ""
      }`;
      setCreatedInviteUrl(url);
      toast.success(`Club "${res?.name ?? newName}" creado con enlace de invitación.`);
      await invalidateAll();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo crear el club."),
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
            <ShieldCheck className="size-4" />
            Consola SaaS SuperAdmin
          </p>
          <h1 className="mt-1 text-3xl font-bold sm:text-4xl">Planes, Cuotas y Suscripciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Control comercial centralizado de clubes, renovaciones manuales y topes de uso.
          </p>
        </div>

        <Button
          disabled={!schemaReady}
          className="min-h-[44px] gap-2 font-semibold"
          onClick={() => {
            setCreatedInviteUrl(null);
            setNewName("");
            setNewCode("");
            setNewAssoc("");
            setNewEmail("");
            setNewPlan("trial");
            setNewMaxAth("25");
            setNewMaxCoaches("2");
            setNewDays("14");
            setCreateOpen(true);
          }}
        >
          <Plus className="size-4" />
          Crear Nuevo Club
        </Button>
      </header>

      {!schemaReady && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Migración SQL pendiente en Supabase (modo vista previa segura)</span>
          </div>
          <p className="text-muted-foreground">
            Para activar pagos manuales, edición de límites y creación de clubes con invitación, ejecuta en el{" "}
            <strong>SQL Editor de Supabase</strong> las migraciones en orden:{" "}
            <code>0054</code> → <code>0055</code> → <code>0056_superadmin_subscriptions_and_quotas.sql</code>.
          </p>
          {schemaError && (
            <p className="font-mono text-[11px] text-muted-foreground flex items-center gap-1.5">
              <Database className="size-3.5 shrink-0" />
              Detalle: {schemaError}
            </p>
          )}
        </div>
      )}

      {/* 4 KPIs Superiores */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Clubes Activos</span>
            <Building2 className="size-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400">
            {kpis.activeClubs}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">de {clubs.length} clubes totales</p>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>En Prueba / Por Vencer (&le;7d)</span>
            <CalendarClock className="size-4 text-amber-500" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-amber-600 dark:text-amber-400">
            {kpis.trialingOrExpiringSoon}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Requieren seguimiento de renovación</p>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Atletas en Plataforma</span>
            <Users className="size-4 text-primary" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-primary">{kpis.totalAthletesPlatform}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Registros activos multi-club</p>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Ingresos del Mes</span>
            <DollarSign className="size-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-foreground">
            ${Number(kpis.monthlyRevenueUsd).toFixed(2)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Pagos manuales registrados este mes</p>
        </div>
      </div>

      {/* Buscador y filtro */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            placeholder="Buscar club, código Hy-Tek o correo..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-[42px] pl-9"
          />
        </div>
        <select
          aria-label="Filtrar clubes por estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-[42px] rounded-md border bg-background px-3 text-sm"
        >
          <option value="all">Todos los estados</option>
          <option value="expiring_soon">Por vencer (≤ 7 días)</option>
          <option value="active">Activos</option>
          <option value="trialing">En prueba (Trial)</option>
          <option value="past_due">Pago pendiente (Past Due)</option>
          <option value="suspended">Suspendidos</option>
        </select>
      </div>

      {/* Recordatorios de vencimiento próximos */}
      {expiringClubs.length > 0 && (
        <section className="rounded-xl border border-amber-500/40 bg-amber-50/70 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
                <BellRing className="size-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-[#061A33]">
                  Recordatorios de plan próximos a vencer ({expiringClubs.length})
                </h2>
                <p className="text-xs text-[#475569]">
                  El correo automático se envía diario (vent. ≤ 5 días · anti-spam 10 días); aquí puedes enviar o copiar aviso inmediato.
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-2.5 md:grid-cols-2">
            {expiringClubs.slice(0, 6).map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#061A33]">
                    {c.federation_code ? `[${c.federation_code}] ` : ""}
                    {c.name}
                  </p>
                  <p className="text-[11px] text-[#475569]">
                    <span className="font-semibold text-amber-800">{getRenewalCountdownLabel(c.daysRemaining)}</span> · Vence{" "}
                    {formatRenewalDate(c.current_period_end)} · Plan {c.plan_type.toUpperCase()}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 text-[11px]"
                    onClick={async () => {
                      await navigator.clipboard.writeText(buildSuperAdminReminderMessage(c));
                      toast.success(`Mensaje de recordatorio copiado para ${c.name}.`);
                    }}
                  >
                    <Copy className="size-3" />
                    Copiar
                  </Button>
                  <Button size="sm" asChild className="h-8 gap-1 bg-emerald-600 text-[11px] hover:bg-emerald-700">
                    <a
                      href={buildSuperAdminWhatsAppUrl(c)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="size-3" />
                      WhatsApp
                    </a>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tarjetas móvil + Tabla desktop */}
      <div className="grid gap-3 md:hidden">
        {filteredClubs.map((c) => {
          const expires = c.current_period_end ? c.current_period_end.slice(0, 10) : "—";
          return (
            <div key={c.id} className="rounded-xl border bg-card p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-sm text-foreground">
                    {c.federation_code ? `[${c.federation_code}] ` : ""}
                    {c.name}
                  </p>
                  <p className="text-muted-foreground">{c.admin_email || c.invited_admin_email || "Sin correo admin"}</p>
                </div>
                <Badge variant={c.subscription_status === "active" ? "default" : c.subscription_status === "suspended" ? "destructive" : "secondary"}>
                  {SUBSCRIPTION_STATUS_LABELS[c.subscription_status] ?? c.subscription_status}
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2 text-center">
                <div>
                  <p className="text-[10px] text-muted-foreground">Plan</p>
                  <p className="font-semibold uppercase">{c.plan_type}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">Atletas</p>
                  <p className="font-mono font-semibold">{c.athletes_count}/{c.max_athletes}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">Vence</p>
                  <p className="font-mono">{expires}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={!schemaReady}
                  className="min-h-[40px] flex-1"
                  onClick={() => {
                    setPayClub(c);
                    setPayAmount(String(PLAN_QUOTA_PRESETS[c.plan_type]?.suggestedUsdMonth ?? 39));
                    setPayDays("30");
                    setPayIdempotencyKey(`pay_${c.id}_${crypto.randomUUID()}`);
                  }}
                >
                  <CreditCard className="size-3.5" />
                  Pago / Renovar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!schemaReady}
                  className="min-h-[40px]"
                  onClick={() => {
                    setEditClub(c);
                    setEditPlan(c.plan_type);
                    setEditMaxAthletes(String(c.max_athletes));
                    setEditMaxCoaches(String(c.max_coaches));
                  }}
                >
                  <Settings2 className="size-3.5" />
                  Plan
                </Button>
                <Button
                  size="sm"
                  variant={c.subscription_status === "suspended" ? "secondary" : "destructive"}
                  className="min-h-[40px]"
                  disabled={!schemaReady || toggleSuspendMutation.isPending}
                  onClick={() => toggleSuspendMutation.mutate(c)}
                >
                  {c.subscription_status === "suspended" ? <CheckCircle2 className="size-3.5" /> : <Ban className="size-3.5" />}
                  {c.subscription_status === "suspended" ? "Reactivar" : "Suspender"}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b bg-muted/50 text-muted-foreground">
            <tr>
              <th className="p-3">Club / Admin</th>
              <th className="p-3">Plan</th>
              <th className="p-3">Estado</th>
              <th className="p-3">Vencimiento</th>
              <th className="p-3 text-center">Atletas</th>
              <th className="p-3 text-center">Coaches</th>
              <th className="p-3 text-right">Acciones rápidas</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredClubs.map((c) => {
              const expires = c.current_period_end ? c.current_period_end.slice(0, 10) : "—";
              return (
                <tr key={c.id} className="hover:bg-muted/30">
                  <td className="p-3">
                    <p className="font-semibold text-foreground">
                      {c.federation_code ? (
                        <span className="mr-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] text-primary">
                          {c.federation_code}
                        </span>
                      ) : null}
                      {c.name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {c.admin_email || c.invited_admin_email || "Sin administrador asignado"}
                    </p>
                  </td>
                  <td className="p-3 uppercase font-semibold">{c.plan_type}</td>
                  <td className="p-3">
                    <Badge
                      variant={
                        c.subscription_status === "active"
                          ? "default"
                          : c.subscription_status === "suspended"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {SUBSCRIPTION_STATUS_LABELS[c.subscription_status] ?? c.subscription_status}
                    </Badge>
                  </td>
                  <td className="p-3">
                    <p className="font-mono">{expires}</p>
                    {(() => {
                      const d = computeDaysUntilEnd(c.current_period_end);
                      if (d === null || c.subscription_status === "suspended" || d > PREVENTIVE_REMINDER_DAYS) {
                        return null;
                      }
                      return (
                        <p className={`text-[10px] font-semibold ${d <= 3 ? "text-amber-700" : "text-[#0057FF]"}`}>
                          {getRenewalCountdownLabel(d)}
                        </p>
                      );
                    })()}
                  </td>
                  <td className="p-3 text-center font-mono">
                    {c.athletes_count} / {c.max_athletes}
                  </td>
                  <td className="p-3 text-center font-mono">
                    {c.coaches_count} / {c.max_coaches}
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="default"
                        disabled={!schemaReady}
                        className="h-8 text-[11px]"
                        onClick={() => {
                          setPayClub(c);
                          setPayAmount(String(PLAN_QUOTA_PRESETS[c.plan_type]?.suggestedUsdMonth ?? 39));
                          setPayDays("30");
                          setPayIdempotencyKey(`pay_${c.id}_${crypto.randomUUID()}`);
                        }}
                      >
                        <CreditCard className="size-3.5" />
                        Pago / Renovar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!schemaReady}
                        className="h-8 text-[11px]"
                        onClick={() => {
                          setEditClub(c);
                          setEditPlan(c.plan_type);
                          setEditMaxAthletes(String(c.max_athletes));
                          setEditMaxCoaches(String(c.max_coaches));
                        }}
                      >
                        <Settings2 className="size-3.5" />
                        Plan y Límites
                      </Button>
                      <Button
                        size="sm"
                        variant={c.subscription_status === "suspended" ? "secondary" : "destructive"}
                        className="h-8 text-[11px]"
                        disabled={!schemaReady || toggleSuspendMutation.isPending}
                        onClick={() => toggleSuspendMutation.mutate(c)}
                      >
                        {c.subscription_status === "suspended" ? "Reactivar" : "Suspender"}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredClubs.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted-foreground">
                  No se encontraron clubes con ese criterio.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Últimos pagos manuales */}
      {recentPayments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Historial reciente de pagos ({recentPayments.length})</h2>
          <div className="divide-y rounded-xl border bg-card">
            {recentPayments.slice(0, 10).map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <div>
                  <p className="font-semibold">{p.club_name}</p>
                  <p className="text-muted-foreground">
                    {p.payment_method}
                    {p.reference ? ` · Ref: ${p.reference}` : ""} · +{p.period_days} días
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    +${Number(p.amount_usd).toFixed(2)} USD
                  </p>
                  <p className="text-[11px] text-muted-foreground">{p.created_at.slice(0, 10)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Historial de recordatorios automáticos enviados */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Recordatorios automáticos enviados ({alertLogs.length})</h2>
          <span className="text-xs text-muted-foreground">Edge Function diaria + Resend</span>
        </div>
        {alertLogs.length > 0 ? (
          <div className="divide-y rounded-xl border bg-card">
            {alertLogs.slice(0, 10).map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <div>
                  <p className="font-semibold">
                    {clubNameMap.get(log.club_id) ?? log.club_id}
                  </p>
                  <p className="text-muted-foreground">
                    {log.recipient_email || "Sin correo"} · Restaban {log.days_remaining} día(s) al{" "}
                    {formatRenewalDate(log.period_end_snapshot)}
                  </p>
                  {log.error_message && (
                    <p className="text-[11px] text-destructive">{log.error_message}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={log.status === "sent" ? "default" : "destructive"}>
                    {log.status === "sent" ? "Enviado" : "Fallido"}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">{log.created_at.slice(0, 10)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed bg-card p-4 text-xs text-muted-foreground">
            Aún no hay correos de recordatorio registrados en <code>subscription_alerts_log</code>. Cuando el cron diario detecte clubes con vencimiento en ≤ 5 días aparecerán aquí.
          </p>
        )}
      </section>

      {/* Modal A: Registrar Pago / Renovar */}
      <Dialog open={Boolean(payClub)} onOpenChange={(o) => !o && setPayClub(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Registrar Pago / Renovar</DialogTitle>
            <DialogDescription>
              {payClub?.name} · Al confirmar se suma el período y el club pasa a estado <strong>active</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="pay-amount">Monto (USD)</Label>
                <Input id="pay-amount" type="number" step="0.01" min="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pay-days">Días a sumar</Label>
                <Input id="pay-days" type="number" min="1" value={payDays} onChange={(e) => setPayDays(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="pay-method">Método de pago</Label>
              <select
                id="pay-method"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="pay-ref">Referencia / Comprobante</Label>
              <Input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Ej. #948201" />
            </div>
            <div>
              <Label htmlFor="pay-notes">Notas</Label>
              <Input id="pay-notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Opcional" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPayClub(null)}>Cancelar</Button>
            <Button disabled={recordPaymentMutation.isPending} onClick={() => recordPaymentMutation.mutate()}>
              {recordPaymentMutation.isPending ? "Registrando..." : "Confirmar Pago y Renovar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal B: Editar Plan y Límites */}
      <Dialog open={Boolean(editClub)} onOpenChange={(o) => !o && setEditClub(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Editar Plan y Límites</DialogTitle>
            <DialogDescription>{editClub?.name}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">
            <div>
              <Label htmlFor="edit-plan">Tipo de plan</Label>
              <select
                id="edit-plan"
                value={editPlan}
                onChange={(e) => {
                  const p = e.target.value as SubscriptionPlanType;
                  setEditPlan(p);
                  const preset = PLAN_QUOTA_PRESETS[p];
                  if (preset) {
                    setEditMaxAthletes(String(preset.maxAthletes));
                    setEditMaxCoaches(String(preset.maxCoaches));
                  }
                }}
                className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
              >
                {Object.values(PLAN_QUOTA_PRESETS).map((p) => (
                  <option key={p.planType} value={p.planType}>
                    {p.label} ({p.maxAthletes} atl / {p.maxCoaches} coaches)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="edit-max-ath">Máx. Atletas</Label>
                <Input id="edit-max-ath" type="number" min="0" value={editMaxAthletes} onChange={(e) => setEditMaxAthletes(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="edit-max-coaches">Máx. Entrenadores</Label>
                <Input id="edit-max-coaches" type="number" min="0" value={editMaxCoaches} onChange={(e) => setEditMaxCoaches(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditClub(null)}>Cancelar</Button>
            <Button disabled={updatePlanMutation.isPending} onClick={() => updatePlanMutation.mutate()}>
              {updatePlanMutation.isPending ? "Guardando..." : "Guardar Plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal C: Crear Nuevo Club + Enlace de Invitación */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-lg rounded-xl">
          <DialogHeader>
            <DialogTitle>Crear Nuevo Club</DialogTitle>
            <DialogDescription>
              Crea el club, asigna su plan inicial y genera el enlace de invitación para el entrenador principal.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label htmlFor="new-club-name">Nombre del Club *</Label>
                <Input id="new-club-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Club Natación Delfines" />
              </div>
              <div>
                <Label htmlFor="new-club-code">Código Hy-Tek</Label>
                <Input id="new-club-code" maxLength={5} value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} placeholder="DELF" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="new-club-assoc">Asociación / Estado</Label>
                <Input id="new-club-assoc" value={newAssoc} onChange={(e) => setNewAssoc(e.target.value)} placeholder="ADAEL / Lara" />
              </div>
              <div>
                <Label htmlFor="new-club-email">Correo del club_admin</Label>
                <Input id="new-club-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="coach@club.com" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1">
                <Label htmlFor="new-club-plan">Plan inicial</Label>
                <select
                  id="new-club-plan"
                  value={newPlan}
                  onChange={(e) => {
                    const p = e.target.value as SubscriptionPlanType;
                    setNewPlan(p);
                    const preset = PLAN_QUOTA_PRESETS[p];
                    if (preset) {
                      setNewMaxAth(String(preset.maxAthletes));
                      setNewMaxCoaches(String(preset.maxCoaches));
                      setNewDays(p === "trial" ? "14" : "30");
                    }
                  }}
                  className="mt-1 h-10 w-full rounded-md border bg-background px-2 text-xs"
                >
                  {Object.values(PLAN_QUOTA_PRESETS).map((p) => (
                    <option key={p.planType} value={p.planType}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="new-club-ath">Atletas</Label>
                <Input id="new-club-ath" type="number" min="0" value={newMaxAth} onChange={(e) => setNewMaxAth(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="new-club-coaches">Coaches</Label>
                <Input id="new-club-coaches" type="number" min="0" value={newMaxCoaches} onChange={(e) => setNewMaxCoaches(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="new-club-days">Días</Label>
                <Input id="new-club-days" type="number" min="1" value={newDays} onChange={(e) => setNewDays(e.target.value)} />
              </div>
            </div>

            {createdInviteUrl && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2 text-xs">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Invitación generada correctamente:
                </p>
                <p className="break-all font-mono text-[11px]">{createdInviteUrl}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(createdInviteUrl);
                      toast.success("Enlace de invitación copiado.");
                    }}
                  >
                    <Copy className="size-3.5" />
                    Copiar enlace
                  </Button>
                  {newEmail && (
                    <Button size="sm" asChild variant="secondary">
                      <a
                        href={`mailto:${encodeURIComponent(newEmail)}?subject=${encodeURIComponent(
                          `Invitación a Swim Lane Coach — ${newName}`
                        )}&body=${encodeURIComponent(
                          `Hola,\n\nYa creamos el espacio de tu club "${newName}" en Swim Lane Coach.\nAccede aquí para activar tu cuenta de entrenador principal:\n${createdInviteUrl}\n`
                        )}`}
                      >
                        <Mail className="size-3.5" />
                        Enviar por correo
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cerrar</Button>
            <Button disabled={createClubMutation.isPending} onClick={() => createClubMutation.mutate()}>
              {createClubMutation.isPending ? "Creando..." : "Crear Club y Generar Invitación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
