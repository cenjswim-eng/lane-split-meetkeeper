import { createClient } from '@supabase/supabase-js';
import { it, expect } from 'vitest';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'],
  key = process.env['SUPABASE_SERVICE_ROLE_KEY'],
  publicKey = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !publicKey)('guards relays, limits and club merges across two real Multi-Club accounts', async () => {
  if (!url || !key || !publicKey) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  const extraClubs: string[] = [];

  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'tm-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'tm-b', index: 1 });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    const source = { id: accA.clubId };
    const other = { id: accB.clubId };
    const targetRes = await admin.from('clubs').insert({ name: 'Target Demo', team_code: 'TGT', full_name: 'Target Demo', short_name: 'Target', status: 'active' }).select().single();
    if (targetRes.error) throw targetRes.error;
    extraClubs.push(targetRes.data.id);
    await admin.from('club_members').insert({ club_id: targetRes.data.id, user_id: accA.userId, first_name: 'Target', member_role: 'directivo', app_role: 'club_admin', active: true });
    const target = targetRes.data;

    const meet = await a.from('meets').insert({ club_id: source.id, name: 'Team Manager Test', start_date: '2026-11-15', course: 'LCM', max_ind_entries: 2, max_ind_per_session: 1 }).select().single();
    if (meet.error) throw meet.error;
    const link = await a.from('club_meets').insert({ club_id: source.id, meet_id: meet.data.id });
    if (link.error) throw link.error;
    const athletes = await a.from('athletes').insert(Array.from({ length: 8 }, (_, i) => ({ first_name: `Demo${i}`, last_name: 'Swimmer', birth_date: '2012-12-31', gender: 'F', club_id: source.id }))).select();
    if (athletes.error) throw athletes.error;
    const events = await a.from('events').insert([
      { club_id: source.id, meet_id: meet.data.id, event_number: '1', distance: 200, stroke: 6, is_relay: true, gender: 'F', min_age: 14, max_age: 15 },
      { club_id: source.id, meet_id: meet.data.id, event_number: '2', distance: 100, stroke: 1, is_relay: false, gender: 'F', min_age: 14, max_age: 15 },
      { club_id: source.id, meet_id: meet.data.id, event_number: '3', distance: 50, stroke: 1, is_relay: false, gender: 'F', min_age: 14, max_age: 15 },
    ]).select();
    if (events.error) throw events.error;
    const [relay, one, two] = events.data;
    const ids = athletes.data.map((v) => v.id);
    if (!relay || !one || !two || ids.length !== 8) throw new Error('Missing fixtures');

    const row = { meet_id: meet.data.id, event_id: relay.id, club_id: source.id, relay_letter: 'A', seed_time_ms: 240000, seed_course: 'LCM', swimmer_1_id: ids[0], swimmer_2_id: ids[1], swimmer_3_id: ids[2], swimmer_4_id: ids[3] };
    expect((await a.from('relay_entries').insert({ ...row, swimmer_4_id: ids[0] })).error).not.toBeNull();
    const saved = await a.from('relay_entries').insert(row).select().single();
    if (saved.error) throw saved.error;
    expect(saved.data.seed_time_ms).toBe(240000);
    expect((await b.from('relay_entries').select().eq('id', saved.data.id)).data).toEqual([]);
    expect((await b.from('relay_entries').insert({ ...row, club_id: other.id })).error).not.toBeNull();
    expect((await a.from('relay_entries').insert({ ...row, relay_letter: 'B' })).error).not.toBeNull();

    const entry = { club_id: source.id, athlete_id: ids[0], meet_id: meet.data.id, event_id: one.id, seed_time_ms: 62340 };
    expect((await a.from('meet_entries').insert(entry)).error).toBeNull();
    expect((await a.from('meet_entries').insert({ ...entry, event_id: two.id })).error).not.toBeNull();
    expect((await b.rpc('merge_clubs', { p_source: source.id, p_target: other.id })).error).not.toBeNull();
    const merge = await a.rpc('merge_clubs', { p_source: source.id, p_target: target.id });
    if (merge.error) throw merge.error;
    expect((await a.from('athletes').select('club_id').eq('id', ids[0]).single()).data?.club_id).toBe(target.id);
    expect((await a.from('relay_entries').select('club_id,seed_time_ms').eq('id', saved.data.id).single()).data).toEqual({ club_id: target.id, seed_time_ms: 240000 });
    expect((await a.from('meet_entries').select('seed_time_ms').eq('athlete_id', ids[0])).data).toEqual([{ seed_time_ms: 62340 }]);
  } finally {
    for (const acc of accounts) {
      await cleanupMultiTenantAccount(admin, acc, extraClubs);
    }
  }
}, 120000);