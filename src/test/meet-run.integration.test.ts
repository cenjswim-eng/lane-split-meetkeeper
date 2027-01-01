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

it.skipIf(!url || !key || !pub)('atomic run scoring splits ties, preserves entry seeds, reimports and isolates Multi-Club accounts', async () => {
  if (!url || !key || !pub) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  let mid: string | undefined;
  const check = <T>(r: { data: T; error: unknown }): NonNullable<T> => {
    if (r.error) throw r.error;
    if (r.data == null) throw new Error('Missing data');
    return r.data;
  };

  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey: pub, prefix: 'run-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey: pub, prefix: 'run-b', index: 1 });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    const club = { id: accA.clubId };
    const meet = check(await a.from('meets').insert({ club_id: club.id, name: 'Run integration', course: 'LCM', start_date: '2026-11-15', scoring_system: { individual: [9, 7, 6], relay: [18, 14] } }).select().single());
    mid = meet.id;
    expect((await a.from('club_meets').insert({ club_id: club.id, meet_id: mid })).error).toBeNull();
    const event = check(await a.from('events').insert({ club_id: club.id, meet_id: mid, event_number: '1', distance: 100, stroke: 1, gender: 'F' }).select().single());
    const athletes = check(await a.from('athletes').insert([0, 1, 2].map((i) => ({ first_name: `Run${i}`, last_name: 'Test', birth_date: '2012-01-01', gender: 'F', club_id: club.id }))).select());
    const entries = check(await a.from('meet_entries').insert(athletes.map((x, i) => ({ club_id: club.id, meet_id: mid, event_id: event.id, athlete_id: x.id, seed_time_ms: 61450, heat: 1, lane: i + 1 }))).select());
    const rows = entries.map((e, i) => ({ id: e.id, status: 'OK', timeMs: i < 2 ? 60000 : 61000, splits: [{ distance: 50, timeMs: 30000 }] }));
    const args = { p_meet: mid, p_event: event.id, p_heat: 1, p_round: 'F', p_rows: rows };

    expect(check(await a.rpc('save_run_heat', args))).toBe(3);
    let results = check(await a.from('results').select('*,splits(*)').eq('event_id', event.id).order('place'));
    expect(results.map((r) => [r.place, r.points_scored])).toEqual([[1, 8], [1, 8], [3, 6]]);
    expect(results[0]?.splits[0]?.cumulative_time_ms).toBe(30000);
    expect((await b.rpc('save_run_heat', args)).error).not.toBeNull();
    expect(check(await b.from('results').select('*').eq('event_id', event.id))).toEqual([]);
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