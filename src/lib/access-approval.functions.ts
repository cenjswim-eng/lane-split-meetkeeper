import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

export const requestAccess = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.rpc('request_app_access');
  if (error) throw error;
  const request = z.object({ id: z.string().optional(), email: z.string().optional(), status: z.string(), created: z.boolean() }).parse(data);
  if (!request.created || !request.id) return { status: request.status, notice: '' };
  // Recipients are resolved only on the server, never supplied by the requester.
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: owner, error: ownerError } = await supabaseAdmin.from('app_owner').select('user_id').single();
  if (ownerError || !owner) return { status: request.status, notice: 'La solicitud quedó guardada, pero no se pudo avisar al dueño por correo.' };
  const { data: account } = await supabaseAdmin.auth.admin.getUserById(owner.user_id);
  if (!account.user?.email) return { status: request.status, notice: 'La solicitud quedó guardada, pero el dueño no tiene correo disponible.' };
  try {
    const { sendTemplateEmail } = await import('./email-templates/send-email');
    const result = await sendTemplateEmail('access-request', account.user.email, { templateData: { email: request.email, reviewUrl: 'https://lane-split-meetkeeper.lovable.app/access' }, idempotencyKey: `access-request-${request.id}` });
    return { status: request.status, notice: result.sent ? '' : 'La solicitud quedó guardada; el dueño tiene desactivada la recepción de estos correos.' };
  } catch {
    return { status: request.status, notice: 'La solicitud quedó guardada, pero el aviso por correo no pudo enviarse. El dueño puede verla en Accesos.' };
  }
});

export const decideAccess = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), approve: z.boolean() }).parse(input))
  .handler(async ({ context, data }) => {
    const { data: owner, error: ownerError } = await context.supabase.rpc('is_app_owner');
    if (ownerError || !owner) throw new Error('Solo el dueño puede aprobar solicitudes');
    const { error } = await context.supabase.rpc('decide_app_access', { p_id: data.id, p_approve: data.approve });
    if (error) throw error;
    return { ok: true };
  });
export const suspendAccess = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), suspend: z.boolean() }).parse(input))
  .handler(async ({ context, data }) => {
    const { data: owner, error: ownerError } = await context.supabase.rpc('is_app_owner');
    if (ownerError || !owner) throw new Error('Solo el dueño puede cambiar accesos');
    const { error } = await context.supabase.rpc('set_app_access_suspended', { p_id: data.id, p_suspend: data.suspend });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const manageAccountSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['suspend', 'reactivate', 'renew', 'approve', 'reject', 'update_meta']),
  reason: z.string().max(240).optional().nullable(),
  plan_name: z.string().max(60).optional().nullable(),
  expires_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export const manageAccountAccess = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => manageAccountSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { data: owner, error: ownerError } = await context.supabase.rpc('is_app_owner');
    if (ownerError || !owner) throw new Error('Solo el dueño puede administrar el acceso de las cuentas');

    const { data: rpcResult, error } = await context.supabase.rpc('manage_account_access' as any, {
      p_id: data.id,
      p_action: data.action,
      p_reason: data.reason ?? null,
      p_plan_name: data.plan_name ?? null,
      p_expires_at: data.expires_at ?? null,
      p_notes: data.notes ?? null,
    });

    if (!error) return rpcResult as { ok: boolean; status?: string; action?: string };

    // Fallback retrocompatible si la migración 0053 aún no se ha ejecutado en Supabase
    if (/Could not find the function|function .*manage_account_access.* does not exist/i.test(error.message)) {
      if (data.action === 'suspend') {
        const fb = await context.supabase.rpc('set_app_access_suspended', { p_id: data.id, p_suspend: true });
        if (fb.error) throw new Error(fb.error.message);
        return { ok: true, status: 'suspended', action: 'suspended' };
      }
      if (data.action === 'reactivate' || data.action === 'renew') {
        const fb = await context.supabase.rpc('set_app_access_suspended', { p_id: data.id, p_suspend: false });
        if (fb.error) throw new Error(fb.error.message);
        return { ok: true, status: 'approved', action: 'reactivated' };
      }
      if (data.action === 'approve' || data.action === 'reject') {
        const fb = await context.supabase.rpc('decide_app_access', { p_id: data.id, p_approve: data.action === 'approve' });
        if (fb.error) throw new Error(fb.error.message);
        return { ok: true, status: data.action === 'approve' ? 'approved' : 'rejected', action: data.action };
      }
      throw new Error('Aplica la migración SQL 0053 en Supabase para guardar metadatos de suscripción.');
    }

    throw new Error(error.message);
  });

export const syncManagedProfiles = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: owner, error: ownerError } = await context.supabase.rpc('is_app_owner');
    if (ownerError || !owner) throw new Error('Solo el dueño puede sincronizar perfiles');
    const { data, error } = await context.supabase.rpc('owner_sync_profiles_to_access_requests' as any);
    if (error) throw new Error(error.message);
    return { synced: Number(data ?? 0) };
  });

export const suspendExpiredAccounts = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: owner, error: ownerError } = await context.supabase.rpc('is_app_owner');
    if (ownerError || !owner) throw new Error('Solo el dueño puede suspender cuentas vencidas');
    const { data, error } = await context.supabase.rpc('suspend_expired_accounts' as any);
    if (error) throw new Error(error.message);
    return { suspendedCount: Number(data ?? 0) };
  });
