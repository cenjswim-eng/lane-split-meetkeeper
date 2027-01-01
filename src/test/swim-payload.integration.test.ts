import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const publicKey = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !publicKey)('imports Meet Manager athletes/results isolated per club_id and rolls back orphan results', async () => {
  if (!url || !key || !publicKey) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'swim-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'swim-b', index: 1 });
    accounts.push(accA, accB);
    const client = accA.client;
    const payload = {
      clubId: accA.clubId,
      meet: { name: `Copa regression ${crypto.randomUUID()}`, startDate: '2026-11-15', endDate: '2026-11-15', location: null, course: 'LCM' },
      format: 'HY3',
      fileName: 'Meet Results.zip',
      teams: [],
      athletes: [{ key: 'athlete-1', firstName: 'Ana', lastName: 'Prueba', birthDate: '2012-05-10', gender: 'F', tmId: '001', federationId: null, teamCode: null }],
      results: [{ athleteKey: 'athlete-1', eventNumber: '12', distance: 100, stroke: 1, gender: 'F', minAge: 14, maxAge: 15, course: 'LCM', finalMs: 62340, seedMs: 64000, round: 'F', status: 'OK', isDq: false, place: 1, splits: [{ distance: 50, cumulative_ms: 30000 }] }],
    };

    for (const format of ['HY3', 'SD3', 'CL2']) {
      const response = await client.rpc('import_meet_payload', { p_payload: { ...payload, format } });
      expect(response.error).toBeNull();
      expect(response.data).toMatchObject({ results: 1, splits: 1 });
    }
    expect((await client.from('athletes').select('id').eq('club_id', accA.clubId)).data).toHaveLength(1);
    expect((await accB.client.from('athletes').select('id')).data).toEqual([]);
    expect((await accB.client.rpc('import_meet_payload', { p_payload: payload })).error).not.toBeNull();
  } finally {
    for (const acc of accounts) {
      await cleanupMultiTenantAccount(admin, acc);
    }
  }
}, 120000);