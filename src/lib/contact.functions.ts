import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { contactSchema } from './marketing';

const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_EMAIL_IN_WINDOW = 3;
const MAX_PER_IP_IN_WINDOW = 8;
const MAX_GLOBAL_IN_WINDOW = 40;
const rateBuckets = new Map<string, number[]>();

function allowContactSubmission(ip: string, email: string, now = Date.now()): boolean {
  const prune = (key: string, max: number) => {
    const recent = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= max) {
      rateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    return true;
  };
  if (rateBuckets.size > 1000) {
    for (const [k, list] of rateBuckets) {
      if (!list.some((ts) => now - ts < RATE_WINDOW_MS)) rateBuckets.delete(k);
    }
  }
  return (
    prune('global', MAX_GLOBAL_IN_WINDOW) &&
    prune(`ip:${ip}`, MAX_PER_IP_IN_WINDOW) &&
    prune(`email:${email.toLowerCase()}`, MAX_PER_EMAIL_IN_WINDOW)
  );
}

export const submitContact=createServerFn({method:'POST'}).inputValidator((input:unknown)=>contactSchema.parse(input)).handler(async({data})=>{
 const req = getRequest();
 const ip = (req?.headers.get('x-forwarded-for') ?? req?.headers.get('x-real-ip') ?? 'unknown').split(',')[0]?.trim().slice(0, 64) || 'unknown';
 if (!allowContactSubmission(ip, data.email)) {
   throw new Error('Has enviado varias consultas en poco tiempo. Espera unos minutos antes de volver a intentarlo.');
 }
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const {data:row,error}=await supabaseAdmin.from('contact_submissions').insert({name:data.name,club:data.club,country:data.country,email:data.email,campaign:data.campaign}).select('id').single();
 if(error||!row)throw new Error('No se pudo guardar tu consulta. Inténtalo de nuevo.');
 let notified=false;
 try {const {data:owner}=await supabaseAdmin.from('app_owner').select('user_id').single();if(owner){const {data:account}=await supabaseAdmin.auth.admin.getUserById(owner.user_id);if(account.user?.email){const {sendTemplateEmail}=await import('./email-templates/send-email');notified=(await sendTemplateEmail('contact-owner',account.user.email,{templateData:{name:data.name,club:data.club,country:data.country,email:data.email},idempotencyKey:`contact-owner-${row.id}`})).sent;}}}catch{ /* Stored request remains visible to the owner even if email fails. */ }
 return {id:row.id,notified};
});
