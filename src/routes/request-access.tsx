import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { requestAccess } from '@/lib/access-approval.functions';
import { supabase } from '@/integrations/supabase/client';
import { formatPreservedDataSummary, type PreservedDataCounts } from '@/lib/access-control';
import { Database, MessageCircle, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';

interface MyAccessPayload {
  status: string;
  email?: string | null;
  plan_name?: string | null;
  subscription_expires_at?: string | null;
  suspension_reason?: string | null;
  preserved_counts?: PreservedDataCounts | null;
}

export const Route = createFileRoute('/request-access')({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      { title: 'Estado de acceso — Swim Lane Coach' },
      { name: 'description', content: 'Consulta y renovación de acceso privado a Swim Lane Coach.' },
      { property: 'og:title', content: 'Estado de acceso — Swim Lane Coach' },
      { name: 'twitter:title', content: 'Estado de acceso — Swim Lane Coach' },
      { property: 'og:description', content: 'Acceso privado sujeto a aprobación y renovación mensual.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  component: RequestPage,
});

function RequestPage() {
  const submit = useServerFn(requestAccess);
  const [info, setInfo] = useState<MyAccessPayload>({ status: '' });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  const loadCurrentStatus = useCallback(async () => {
    setChecking(true);
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_my_access_status');
      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const d = rpcData as Record<string, unknown>;
        if (d.authenticated === false) {
          setInfo({ status: '' });
          return;
        }
        const counts = (d.preserved_counts && typeof d.preserved_counts === 'object'
          ? d.preserved_counts
          : null) as PreservedDataCounts | null;
        setInfo({
          status: String(d.status ?? ''),
          email: (d.email as string | null) ?? null,
          plan_name: (d.plan_name as string | null) ?? null,
          subscription_expires_at: (d.subscription_expires_at as string | null) ?? null,
          suspension_reason: (d.suspension_reason as string | null) ?? null,
          preserved_counts: counts,
        });
        return;
      }

      // Fallback si la migración 0053 aún no se aplicó
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) {
        setInfo({ status: '' });
        return;
      }
      const [reqRes, roleRes] = await Promise.all([
        supabase
          .from('access_requests')
          .select('status, email, plan_name, subscription_expires_at, suspension_reason')
          .eq('user_id', authData.user.id)
          .maybeSingle(),
        supabase.rpc('has_role', { _user_id: authData.user.id, _role: 'admin' }),
      ]);
      if (roleRes.data) {
        setInfo({ status: 'approved', email: authData.user.email });
      } else if (reqRes.data) {
        setInfo({
          status: reqRes.data.status,
          email: reqRes.data.email,
          plan_name: reqRes.data.plan_name,
          subscription_expires_at: reqRes.data.subscription_expires_at,
          suspension_reason: reqRes.data.suspension_reason,
        });
      } else {
        setInfo({ status: 'none', email: authData.user.email });
      }
    } catch {
      // Silencioso; el usuario puede pulsar Solicitar o Verificar
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadCurrentStatus();
  }, [loadCurrentStatus]);

  async function request() {
    setBusy(true);
    try {
      const result = await submit();
      setNotice(result.notice);
      await loadCurrentStatus();
      if (!result.notice && result.status) {
        setInfo((prev) => ({ ...prev, status: result.status }));
      }
    } catch {
      setNotice('Inicia sesión con tu cuenta y confirma tu correo antes de solicitar acceso.');
    } finally {
      setBusy(false);
    }
  }

  const renewalWaUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
    `Hola, quiero renovar / reactivar mi acceso en Swim Lane Coach.\nCuenta: ${info.email ?? ''}\nPlan: ${info.plan_name ?? 'Club'}`
  )}`;

  const status = info.status;

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-5 px-6 py-12">
      <div className="lane-line" />
      <h1 className="text-4xl font-bold uppercase">Acceso privado</h1>
      <p className="text-muted-foreground">
        Cada cuenta mantiene su información aislada y segura bajo autorización del dueño.
      </p>

      {checking && !status ? (
        <p className="text-sm text-muted-foreground">Verificando estado de tu cuenta...</p>
      ) : status === 'approved' ? (
        <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5">
          <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="size-5" />
            <span>Tu cuenta tiene acceso activo</span>
          </div>
          {info.subscription_expires_at && (
            <p className="text-xs text-muted-foreground">
              Plan {info.plan_name ?? 'Club'} · Vigencia hasta {info.subscription_expires_at}
            </p>
          )}
          <Button asChild className="w-full">
            <Link to="/dashboard">Entrar al programa</Link>
          </Button>
        </div>
      ) : status === 'suspended' ? (
        <div className="space-y-4 rounded-xl border border-amber-500/40 bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
              <ShieldAlert className="size-5 shrink-0" />
              <span>Acceso suspendido temporalmente</span>
            </div>
            <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300 text-[11px]">
              Suscripción pausada
            </Badge>
          </div>

          {info.suspension_reason && (
            <p className="text-xs text-muted-foreground">Motivo: {info.suspension_reason}</p>
          )}

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
              <Database className="size-4 shrink-0" />
              <span>Toda tu información anterior está guardada y intacta</span>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Tus atletas, clubes, torneos y marcas no se han borrado. En cuanto renueves el siguiente período, recuperarás tu perfil exactamente como lo dejaste.
            </p>
            {info.preserved_counts && (
              <p className="font-mono font-medium text-foreground pt-1">
                Respaldo actual: {formatPreservedDataSummary(info.preserved_counts)}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Button asChild className="w-full gap-2">
              <a href={renewalWaUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="size-4" />
                Renovar acceso por WhatsApp
              </a>
            </Button>
            <Button variant="outline" onClick={() => void loadCurrentStatus()} disabled={checking || busy} className="w-full gap-2">
              <RefreshCw className={`size-4 ${checking ? 'animate-spin' : ''}`} />
              Ya renové — verificar activación
            </Button>
          </div>
        </div>
      ) : status === 'pending' ? (
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <p className="font-medium text-accent">Tu solicitud está pendiente de aprobación por el dueño.</p>
          <Button variant="outline" onClick={request} disabled={busy} className="w-full">
            Consultar aprobación
          </Button>
        </div>
      ) : status === 'rejected' ? (
        <p className="text-destructive">El dueño rechazó tu solicitud de acceso. Contáctalo si consideras que es un error.</p>
      ) : (
        <Button onClick={request} disabled={busy}>
          {busy ? 'Enviando…' : 'Solicitar acceso'}
        </Button>
      )}

      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      <Button variant="ghost" asChild>
        <Link to="/auth">Iniciar sesión con otra cuenta</Link>
      </Button>
    </main>
  );
}
