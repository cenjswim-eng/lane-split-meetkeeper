import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface MultiTenantTestAccount {
  userId: string;
  clubId: string;
  client: SupabaseClient;
}

export async function provisionMultiTenantClubAccount(params: {
  admin: SupabaseClient;
  url: string;
  publicKey: string;
  prefix: string;
  index: number;
  role?: 'club_admin' | 'coach' | 'assistant' | 'viewer';
  existingClubId?: string;
}): Promise<MultiTenantTestAccount> {
  const { admin, url, publicKey, prefix, index, role = 'club_admin', existingClubId } = params;
  const email = `${prefix}-${index}-${crypto.randomUUID()}@example.com`;
  const password = `${crypto.randomUUID()}Aa1!`;

  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw created.error ?? new Error('Missing test user');
  }
  const userId = created.data.user.id;

  let clubId: string;
  if (existingClubId) {
    clubId = existingClubId;
  } else {
    const code = `MT${index}${crypto.randomUUID().slice(0, 2).toUpperCase()}`.slice(0, 5);
    const clubRes = await admin
      .from('clubs')
      .insert({
        name: `${prefix} Club ${index}`,
        full_name: `${prefix} Club ${index}`,
        short_name: `${prefix}-${index}`.slice(0, 16),
        team_code: code,
        owner_id: userId,
        status: 'active',
        subscription_status: 'active',
        plan_type: 'club',
        max_athletes: 200,
        max_coaches: 5,
        onboarding_completed: true,
        current_period_end: new Date(Date.now() + 90 * 86400_000).toISOString(),
      })
      .select('id')
      .single();
    if (clubRes.error || !clubRes.data) {
      throw clubRes.error ?? new Error('Missing test club');
    }
    clubId = String(clubRes.data.id);
  }

  const profRes = await admin.from('profiles').upsert({
    id: userId,
    club_id: clubId,
    full_name: `${prefix} User ${index}`,
    role,
  });
  if (profRes.error) throw profRes.error;

  const memberRes = await admin.from('club_members').upsert(
    {
      club_id: clubId,
      user_id: userId,
      first_name: prefix,
      last_name: `User ${index}`,
      member_role: role === 'club_admin' ? 'directivo' : 'entrenador',
      app_role: role,
      email,
      active: true,
    },
    { onConflict: 'club_id,user_id' }
  );
  if (memberRes.error) throw memberRes.error;

  // Compatibilidad para RPCs auxiliares aún en transición
  if (role === 'club_admin') {
    await admin.from('user_roles').insert({ user_id: userId, role: 'admin' });
  }

  const client = createClient(url, publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      storageKey: `${prefix}-${index}-${crypto.randomUUID()}`,
    },
  });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;

  return { userId, clubId, client };
}

export async function cleanupMultiTenantAccount(
  admin: SupabaseClient,
  account: Pick<MultiTenantTestAccount, 'userId' | 'clubId'>,
  extraClubIds: string[] = []
): Promise<void> {
  const clubIds = [...new Set([account.clubId, ...extraClubIds].filter(Boolean))];

  for (const cid of clubIds) {
    for (const hTable of [
      'relay_swimmers',
      'relay_entries',
      'meet_entries',
      'meet_events',
      'meets',
      'athletes',
      'teams',
    ]) {
      await admin.schema('hytek').from(hTable).delete().eq('club_id', cid);
    }

    for (const table of [
      'shared_reports',
      'club_brands',
      'training_attendance',
      'athlete_achievements',
      'entry_assistant_drafts',
      'meet_seeding_sessions',
      'relay_entries',
      'meet_entries',
      'splits',
      'results',
      'club_meets',
      'events',
      'athletes',
      'meets',
      'teams',
      'groups',
      'standard_versions',
      'time_standards',
      'import_logs',
      'club_documents',
      'club_members',
    ]) {
      await admin.from(table).delete().eq('club_id', cid);
    }
    await admin.from('clubs').delete().eq('id', cid);
  }

  await admin.from('profiles').delete().eq('id', account.userId);
  await admin.from('user_roles').delete().eq('user_id', account.userId);
  await admin.auth.admin.deleteUser(account.userId);
}
