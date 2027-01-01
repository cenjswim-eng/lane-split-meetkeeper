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
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_my_access_status' as any);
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
          .from('access_requests' as any)
          .select('status, email, plan_name, subscription_expires_at, suspension_reason')
          .eq('user_id', authData.user.id)
          .maybeSingle(),
        supabase.rpc('has_role', { _user_id: authData.user.id, _role: 'admin' }),
      ]);
      if (roleRes.data) {
        setInfo({ status: 'approved', email: authData.user.email });
      } else if (reqRes.data) {
        setInfo({
          status: (reqRes.data as any).status,
          email: (reqRes.data as any).email,
          plan_name: (reqRes.data as any).plan_name,
          subscription_expires_at: (reqRes.data as any).subscription_expires_at,
          suspension_reason: (reqRes.data as any).suspension_reason,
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
    <main className="flex min-h-screen flex-col justify-between bg-background px-4 py-8 text-foreground sm:px-6">
      <div className="mx-auto flex w-full max-w-lg items-center justify-between">
        <Link to="/" className="flex items-center gap-2 text-foreground no-underline">
          <span className="inline-block h-4 w-1.5 bg-[#0057FF]" aria-hidden="true" />
          <span className="text-base font-bold tracking-[-0.02em]">
            Swim Lane <span className="text-[#0057FF]">Coach</span>
          </span>
        </Link>
        <Link to="/demo" className="text-xs font-semibold text-[#0057FF] hover:underline">
          Ir a Demo pública →
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="lane-line" aria-hidden="true" />
        <div className="flex flex-col gap-5 p-6 sm:p-8">
          <div>
            <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">
              CONTROL DE ACCESO MULTICLUB
            </p>
            <h1 className="mt-1.5 text-3xl font-bold tracking-[-0.02em] text-foreground">
              Acceso privado
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Cada cuenta mantiene su información aislada y segura bajo autorización del dueño.
            </p>
          </div>

          {checking && !status ? (
            <p className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
              Verificando estado de tu cuenta...
            </p>
          ) : status === 'approved' ? (
            <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5">
              <div className="flex items-center gap-2 font-semibold text-emerald-700">
                <ShieldCheck className="size-5" />
                <span>Tu cuenta tiene acceso activo</span>
              </div>
              {info.subscription_expires_at && (
                <p className="time text-xs text-muted-foreground">
                  Plan {info.plan_name ?? 'Club'} · Vigencia hasta {info.subscription_expires_at}
                </p>
              )}
              <Button asChild className="h-11 w-full">
                <Link to="/dashboard">Entrar al programa</Link>
              </Button>
            </div>
          ) : status === 'suspended' ? (
            <div className="space-y-4 rounded-xl border border-amber-500/40 bg-amber-50/40 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-amber-800">
                  <ShieldAlert className="size-5 shrink-0" />
                  <span>Acceso suspendido temporalmente</span>
                </div>
                <Badge variant="outline" className="border-amber-500/40 bg-card text-[11px] text-amber-800">
                  Suscripción pausada
                </Badge>
              </div>

              {info.suspension_reason && (
                <p className="text-xs text-muted-foreground">Motivo: {info.suspension_reason}</p>
              )}

              <div className="space-y-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                  <Database className="size-4 shrink-0" />
                  <span>Toda tu información anterior está guardada e intacta</span>
                </div>
                <p className="leading-relaxed text-muted-foreground">
                  Tus atletas, clubes, torneos y marcas no se han borrado. En cuanto renueves el siguiente período, recuperarás tu perfil exactamente como lo dejaste.
                </p>
                {info.preserved_counts && (
                  <p className="time pt-1 font-medium text-foreground">
                    Respaldo actual: {formatPreservedDataSummary(info.preserved_counts)}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <Button asChild className="h-11 w-full gap-2">
                  <a href={renewalWaUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="size-4" />
                    Renovar acceso por WhatsApp
                  </a>
                </Button>
                <Button variant="outline" onClick={() => void loadCurrentStatus()} disabled={checking || busy} className="h-11 w-full gap-2">
                  <RefreshCw className={`size-4 ${checking ? 'animate-spin' : ''}`} />
                  Ya renové — verificar activación
                </Button>
              </div>
            </div>
          ) : status === 'pending' ? (
            <div className="space-y-3 rounded-xl border border-[#0EA5E9]/30 bg-[#E8F3FC]/60 p-5">
              <p className="text-sm font-semibold text-foreground">
                Tu solicitud está pendiente de aprobación por el dueño.
              </p>
              <Button variant="outline" onClick={request} disabled={busy} className="h-11 w-full">
                Consultar aprobación
              </Button>
            </div>
          ) : status === 'rejected' ? (
            <p className="rounded-lg border border-destructive/30 bg-red-50 p-4 text-sm text-destructive">
              El dueño rechazó tu solicitud de acceso. Contáctalo si consideras que es un error.
            </p>
          ) : (
            <Button onClick={request} disabled={busy} className="h-11 w-full">
              {busy ? 'Enviando…' : 'Solicitar acceso'}
            </Button>
          )}

          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}

          <div className="border-t border-border pt-4 text-center">
            <Link to="/auth" className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
              Iniciar sesión con otra cuenta
            </Link>
          </div>
        </div>
      </div>

      <p className="mx-auto text-center text-xs text-muted-foreground">
        Swim Lane Coach · Meet Manager &amp; Team Manager
      </p>
    </main>
  );
}
