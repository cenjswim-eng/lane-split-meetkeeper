import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildSd3 } from '@/lib/hytek/sdif';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'],
  key = process.env['SUPABASE_SERVICE_ROLE_KEY'],
  publicKey = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !publicKey)('imports, reimports, corrects and deletes achievements privately across two Multi-Club accounts', async () => {
  if (!url || !key || !publicKey) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  const must = <R extends { data: unknown; error: unknown }>(r: R): R['data'] => {
    if (r.error) throw r.error;
    return r.data;
  };
  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'ach-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'ach-b', index: 1 });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    const standard = { name: 'Test official', season_year: 2026, age_group: 'Juvenil A', age_min: 14, age_max: 15, gender: 'F', distance: 100, stroke: 1, course: 'LCM', qualifying_time_ms: 65000 };
    must(await a.rpc('import_standard_version', { p_document: 'Test official 2026', p_year: 2026, p_effective: '2026-01-01', p_standards: [standard], p_warnings: [] }));
    const payload = { clubId: accA.clubId, format: 'HY3', fileName: 'test.hy3', teams: [], meet: { name: 'Logros Copa Inicial', startDate: '2026-01-12', endDate: '2026-01-12', course: 'LCM', location: null }, athletes: [{ key: 'a', firstName: 'Ana', lastName: 'Logros', birthDate: '2011-12-31', gender: 'F', tmId: 'LOGROS1', federationId: null, teamCode: null }], results: [{ athleteKey: 'a', eventNumber: '1', distance: 100, stroke: 1, gender: 'F', minAge: 14, maxAge: 15, course: 'LCM', finalMs: 68000, seedMs: null, round: 'F', status: 'OK', isDq: false, place: 1, splits: [] }] };
    must(await a.rpc('import_meet_payload', { p_payload: payload }));
    let log = must(await a.from('athlete_achievements').select()) as Array<Record<string, unknown>>;
    expect(log).toHaveLength(1);
    expect(log?.[0]?.kind).toBe('first');
    const second = { ...payload, meet: { ...payload.meet, name: 'Logros Copa Final', startDate: '2026-11-14', endDate: '2026-11-14' }, results: [{ ...payload.results[0], finalMs: 64000 }] };
    const saved = must(await a.rpc('import_meet_payload', { p_payload: second })) as { meetId: string };
    log = must(await a.from('athlete_achievements').select()) as Array<Record<string, unknown>>;
    expect(log).toHaveLength(3);
    const pb = log?.find((r) => r.kind === 'pb');
    expect(pb).toMatchObject({ previous_ms: 68000, time_ms: 64000, improvement_ms: 4000 });
    expect(must(await b.from('athlete_achievements').select())).toEqual([]);
    expect((await b.from('athlete_achievements').insert({ club_id: accA.clubId, owner_id: accA.userId, athlete_id: pb?.athlete_id, result_id: pb?.result_id, meet_id: saved.meetId, kind: 'pb', distance: 100, stroke: 1, course: 'LCM', time_ms: 1, achieved_on: '2026-11-14' })).error).not.toBeNull();

    const session = (must(await a.auth.getSession()) as { session: unknown }).session;
    if (!session) throw Error('Missing session');
    mkdirSync('/tmp/browser/achievements', { recursive: true });
    writeFileSync('/tmp/browser/achievements/session.json', JSON.stringify({ session, athlete: pb?.athlete_id }), { mode: 0o600 });
    writeFileSync('/tmp/browser/achievements/results.sd3', buildSd3({ name: 'Logros Copa Final', location: null, start_date: '2026-11-14', end_date: '2026-11-14', course: 'LCM' }, [{ athlete: { first_name: 'Ana', last_name: 'Logros', birth_date: '2011-12-31', gender: 'F', federation_id: null, team_code: null }, event: { event_number: '1', distance: 100, stroke: 1, gender: 'F', min_age: 14, max_age: 15 }, final_time_ms: 64000, seed_time_ms: null, is_dq: false, place: 1, aqua_points: null, course: 'LCM', round: 'F', splits: [] }], []));
    execFileSync('python3', ['src/test/achievements.browser.py'], { stdio: 'pipe', timeout: 90000 });
  } finally {
    try { unlinkSync('/tmp/browser/achievements/session.json'); } catch {}
    for (const acc of accounts) {
      await cleanupMultiTenantAccount(admin, acc);
    }
  }
}, 150000);