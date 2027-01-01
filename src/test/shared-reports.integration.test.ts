import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { tokenHash, neutralBrand } from '@/lib/report-brand';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'],
  key = process.env['SUPABASE_SERVICE_ROLE_KEY'],
  publicKey = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !publicKey)('isolates brands and files across Multi-Club accounts and verifies public share privacy', async () => {
  if (!url || !key || !publicKey) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  const must = <R extends { data: unknown; error: unknown }>(r: R): R['data'] => {
    if (r.error) throw r.error;
    return r.data;
  };
  try {
    const accA = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'sr-a', index: 0 });
    const accB = await provisionMultiTenantClubAccount({ admin, url, publicKey, prefix: 'sr-b', index: 1 });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    must(await a.from('club_brands').insert({ club_id: accA.clubId, official_name: 'Club Marca Privada', contact: 'test@example.com' }));
    expect(must(await b.from('club_brands').select())).toEqual([]);
    expect((await b.from('club_brands').insert({ club_id: accA.clubId, official_name: 'Hijack' })).error).not.toBeNull();
    const athlete = must(await a.from('athletes').insert({ first_name: 'Ana', last_name: 'ApellidoPrivado', birth_date: '2011-12-31', gender: 'F', club_id: accA.clubId }).select().single()) as { id: string };
    const m = must(await a.from('meets').insert({ club_id: accA.clubId, name: 'Copa Marca', start_date: '2026-11-14', course: 'LCM' }).select().single()) as { id: string };
    const ev = must(await a.from('events').insert({ club_id: accA.clubId, meet_id: m.id, distance: 100, stroke: 1, gender: 'F', course: 'LCM' }).select().single()) as { id: string };
    must(await a.from('results').insert({ club_id: accA.clubId, athlete_id: athlete.id, meet_id: m.id, event_id: ev.id, final_time_ms: 64000, aqua_points: 999, course: 'LCM' }));
    const session = (must(await a.auth.getSession()) as { session: unknown }).session;
    if (!session) throw Error('Session missing');
    mkdirSync('/tmp/browser/shared-reports', { recursive: true });
    writeFileSync('/tmp/browser/shared-reports/session.json', JSON.stringify({ session, athlete: athlete.id }), { mode: 0o600 });
    execFileSync('python3', ['src/test/shared-reports.browser.py'], { stdio: 'pipe', timeout: 300000 });
    const publicText = execFileSync('pdftotext', ['/tmp/browser/shared-reports/public.pdf', '-'], { encoding: 'utf8' });
    expect(publicText).not.toContain('ApellidoPrivado');
    expect(publicText).not.toContain('2011-12-31');
    expect(publicText).not.toContain('999');
    const rows = must(await a.from('shared_reports').select()) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(3);
    const row = rows?.[0];
    if (!row) throw Error('Share missing');
    expect(must(await b.from('shared_reports').select())).toEqual([]);
    expect((await b.storage.from('shared-reports').download(String(row.storage_path))).error).not.toBeNull();
    const expired = crypto.randomUUID(),
      hash = await tokenHash('ab'.repeat(32));
    must(await a.from('shared_reports').insert({ id: expired, club_id: accA.clubId, token_hash: hash, title: 'Expired', storage_path: `${accA.userId}/${accA.clubId}/${expired}.pdf`, brand: neutralBrand(), privacy: {}, expires_at: '2026-01-01T00:00:00Z' }));
    expect(must(await admin.rpc('open_shared_report', { p_hash: hash, p_count: true }))).toEqual([]);
  } finally {
    try { unlinkSync('/tmp/browser/shared-reports/session.json'); } catch {}
    for (const acc of accounts) {
      const shares = await admin.from('shared_reports').select('storage_path').eq('club_id', acc.clubId);
      if (shares.data?.length) await admin.storage.from('shared-reports').remove(shares.data.map((s) => s.storage_path));
      const files = await admin.storage.from('club-documents').list(acc.clubId);
      if (files.data?.length) await admin.storage.from('club-documents').remove(files.data.map((f) => `${acc.clubId}/${f.name}`));
      await cleanupMultiTenantAccount(admin, acc);
    }
  }
}, 360000);