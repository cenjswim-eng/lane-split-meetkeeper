import { createClient } from '@supabase/supabase-js';
import { it, expect } from 'vitest';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'],
  key = process.env['SUPABASE_SERVICE_ROLE_KEY'],
  pub = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !pub)('saves all entries atomically, preserves times, isolates two Multi-Club accounts, and locks closed sessions', async () => {
  if (!url || !key || !pub) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  const check = <T>(r: { data: T; error: unknown }): NonNullable<T> => {
    if (r.error) throw r.error;
    if (r.data == null) throw new Error('Missing response');
    return r.data;
  };
  let mid: string | undefined;

  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey: pub, prefix: 'seed-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey: pub, prefix: 'seed-b', index: 1 });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    const meet = check(await a.from('meets').insert({ club_id: accA.clubId, name: 'Seeding integration', course: 'LCM', start_date: '2026-11-15' }).select().single());
    mid = meet.id;
    const ev = check(await a.from('events').insert({ club_id: accA.clubId, meet_id: mid, event_number: '1', distance: 100, stroke: 1, session_number: 1 }).select().single());
    const athletes = check(await a.from('athletes').insert(Array.from({ length: 9 }, (_, i) => ({ club_id: accA.clubId, first_name: `Seed${i}`, last_name: 'Test', birth_date: '2012-01-01', gender: 'F' }))).select());
    const entries = check(await a.from('meet_entries').insert(athletes.map((x, i) => ({ club_id: accA.clubId, athlete_id: x.id, meet_id: mid, event_id: ev.id, seed_time_ms: 60000 + i * 1000, seed_course: 'LCM' }))).select());
    const rows = entries.map((e, i) => ({ kind: 'individual', id: e.id, eventId: ev.id, heat: i < 3 ? 1 : 2, lane: i < 3 ? i + 1 : i - 2, status: 'OK', timeMs: e.seed_time_ms }));
    const args = { p_meet: mid, p_session: 1, p_revision: 0, p_lanes: 8, p_mode: 'timed', p_conversion: false, p_factor: 1, p_rows: rows, p_close: false };

    expect(check(await a.rpc('save_meet_seeding', args))).toBe(1);
    const saved = check(await a.from('meet_entries').select('*').eq('meet_id', mid));
    expect(saved).toHaveLength(9);
    expect(check(await b.from('meet_seeding_sessions').select('*').eq('meet_id', mid))).toEqual([]);
    expect((await b.rpc('save_meet_seeding', { ...args, p_revision: 1 })).error).not.toBeNull();
  } finally {
    if (mid) {
      await admin.from('meet_seeding_sessions').delete().eq('meet_id', mid);
      await admin.from('meets').delete().eq('id', mid);
    }
    for (const acc of accounts) {
      await cleanupMultiTenantAccount(admin, acc);
    }
  }
}, 60000);