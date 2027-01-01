import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from './multi-tenant-test-helper';

const url = process.env['SUPABASE_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const publicKey = process.env['SUPABASE_PUBLISHABLE_KEY'];

it.skipIf(!url || !key || !publicKey)(
  'enforces strict Multi-Tenant club_members isolation across public.* and hytek.* tables',
  async () => {
    if (!url || !key || !publicKey) return;

    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, storageKey: 'isolation-service' },
    });

    const accounts: MultiTenantTestAccount[] = [];
    let coachA: MultiTenantTestAccount | null = null;
    const files: string[] = [];

    async function insertRow(client: SupabaseClient, table: string, row: object) {
      const r = await client.from(table).insert(row).select().single();
      if (r.error) throw r.error;
      return r.data;
    }

    try {
      const accA = await provisionMultiTenantClubAccount({
        admin,
        url,
        publicKey,
        prefix: 'mt-iso-a',
        index: 0,
        role: 'club_admin',
      });
      const accB = await provisionMultiTenantClubAccount({
        admin,
        url,
        publicKey,
        prefix: 'mt-iso-b',
        index: 1,
        role: 'club_admin',
      });
      accounts.push(accA, accB);

      // Segundo usuario del Club A con rol coach (sin user_roles.admin legado)
      coachA = await provisionMultiTenantClubAccount({
        admin,
        url,
        publicKey,
        prefix: 'mt-iso-coach',
        index: 2,
        role: 'coach',
        existingClubId: accA.clubId,
      });

      const first = accA.client;
      const second = accB.client;
      const records: Array<{
        clubId: string;
        teamId: string;
        athleteId: string;
        meetId: string;
        eventId: string;
        hytekTeamId: string;
        hytekAthleteId: string;
        hytekMeetId: string;
        hytekEventId: string;
        hytekEntryId: string;
      }> = [];

      for (const acc of [accA, accB]) {
        const team = await insertRow(acc.client, 'teams', {
          club_id: acc.clubId,
          code: 'SAME-CODE',
          name: `Private team ${acc.clubId.slice(0, 6)}`,
        });
        const athlete = await insertRow(acc.client, 'athletes', {
          club_id: acc.clubId,
          first_name: `Private athlete ${acc.clubId.slice(0, 4)}`,
          last_name: 'Test',
          tm_athlete_id: 'SAME-TM-ID',
          team_id: team.id,
          birth_date: '2010-01-01',
          gender: 'F',
        });
        const meet = await acc.client.rpc('resolve_import_meet', {
          p_name: 'Same private meet',
          p_start_date: '2026-11-01',
          p_end_date: '2026-11-01',
          p_location: 'Pool',
          p_course: 'LCM',
        });
        expect(meet.error).toBeNull();
        const meetId = meet.data as string;

        const event = await insertRow(acc.client, 'events', {
          club_id: acc.clubId,
          meet_id: meetId,
          distance: 100,
          stroke: 1,
        });
        const result = await insertRow(acc.client, 'results', {
          club_id: acc.clubId,
          meet_id: meetId,
          event_id: event.id,
          athlete_id: athlete.id,
          final_time_ms: 60000,
        });
        await insertRow(acc.client, 'meet_entries', {
          club_id: acc.clubId,
          meet_id: meetId,
          event_id: event.id,
          athlete_id: athlete.id,
          seed_time_ms: 61000,
        });
        await insertRow(acc.client, 'splits', {
          club_id: acc.clubId,
          result_id: result.id,
          split_distance: 50,
          cumulative_time_ms: 30000,
        });

        const path = `${acc.clubId}/privacy-check.pdf`;
        const uploaded = await acc.client.storage
          .from('club-documents')
          .upload(path, new TextEncoder().encode('%PDF-test'), { contentType: 'application/pdf' });
        expect(uploaded.error).toBeNull();
        files.push(path);
        await insertRow(acc.client, 'club_documents', {
          club_id: acc.clubId,
          file_name: 'privacy-check.pdf',
          storage_path: path,
        });

        // Tablas del esquema dedicado hytek.*
        const hTeamRes = await acc.client
          .schema('hytek')
          .from('teams')
          .insert({
            club_id: acc.clubId,
            team_code: `HT${acc.clubId.slice(0, 3).toUpperCase()}`,
            name: 'HyTek Team',
            short_name: 'HyTek',
          })
          .select()
          .single();
        expect(hTeamRes.error).toBeNull();

        const hAthRes = await acc.client
          .schema('hytek')
          .from('athletes')
          .insert({
            club_id: acc.clubId,
            team_id: hTeamRes.data!.id,
            first_name: 'Ana',
            last_name: 'Hytek',
            gender: 'F',
            birth_date: '2011-05-10',
          })
          .select()
          .single();
        expect(hAthRes.error).toBeNull();

        const hMeetRes = await acc.client
          .schema('hytek')
          .from('meets')
          .insert({
            club_id: acc.clubId,
            name: 'HyTek Meet',
            start_date: '2026-11-10',
            end_date: '2026-11-12',
            age_up_date: '2026-12-31',
            course: 'L',
          })
          .select()
          .single();
        expect(hMeetRes.error).toBeNull();

        const hEventRes = await acc.client
          .schema('hytek')
          .from('meet_events')
          .insert({
            club_id: acc.clubId,
            meet_id: hMeetRes.data!.id,
            event_number: 1,
            session_number: 1,
            gender: 'F',
            min_age: 13,
            max_age: 14,
            distance: 100,
            stroke: 'A',
          })
          .select()
          .single();
        expect(hEventRes.error).toBeNull();

        const hEntryRes = await acc.client
          .schema('hytek')
          .from('meet_entries')
          .insert({
            club_id: acc.clubId,
            meet_id: hMeetRes.data!.id,
            event_id: hEventRes.data!.id,
            athlete_id: hAthRes.data!.id,
            seed_time_ms: 61500,
            seed_course: 'L',
          })
          .select()
          .single();
        expect(hEntryRes.error).toBeNull();

        records.push({
          clubId: acc.clubId,
          teamId: team.id,
          athleteId: athlete.id,
          meetId,
          eventId: event.id,
          hytekTeamId: hTeamRes.data!.id,
          hytekAthleteId: hAthRes.data!.id,
          hytekMeetId: hMeetRes.data!.id,
          hytekEventId: hEventRes.data!.id,
          hytekEntryId: hEntryRes.data!.id,
        });
      }

      const [a, b] = records;
      if (!a || !b) throw new Error('Missing fixtures');
      expect(a.meetId).not.toBe(b.meetId);

      // Colaboración Multi-Club: coach del Club A (sin user_roles.admin) puede registrar asistencia del Club A
      const attCoachRes = await coachA.client.rpc('save_training_attendance', {
        p_date: '2026-11-05',
        p_session: 'afternoon',
        p_rows: [{ athlete_id: a.athleteId, status: 'present', notes: 'OK coach' }],
      });
      expect(attCoachRes.error).toBeNull();

      // Aislamiento estricto public.*: Club A no ve ni modifica datos del Club B
      for (const table of ['meet_entries', 'teams', 'athletes', 'meets', 'events', 'results', 'splits', 'club_documents']) {
        const visible = await first.from(table).select('club_id');
        expect(visible.error).toBeNull();
        expect(visible.data?.every((row) => row.club_id === accA.clubId)).toBe(true);
      }

      expect((await first.from('athletes').select('id').eq('id', b.athleteId)).data).toEqual([]);
      expect((await first.from('athletes').update({ first_name: 'forged' }).eq('id', b.athleteId).select()).data).toEqual([]);
      expect((await first.from('athletes').insert({ club_id: accB.clubId, first_name: 'forged', last_name: 'test' })).error).not.toBeNull();
      expect((await first.from('club_members').insert({ club_id: accB.clubId, first_name: 'forged' })).error).not.toBeNull();
      expect((await first.storage.from('club-documents').download(`${b.clubId}/privacy-check.pdf`)).error).not.toBeNull();

      // Aislamiento estricto hytek.*: Club A no puede leer, insertar, actualizar ni borrar registros del Club B
      expect((await first.schema('hytek').from('teams').select('id').eq('id', b.hytekTeamId)).data).toEqual([]);
      expect((await first.schema('hytek').from('athletes').select('id').eq('id', b.hytekAthleteId)).data).toEqual([]);
      expect((await first.schema('hytek').from('meets').select('id').eq('id', b.hytekMeetId)).data).toEqual([]);
      expect((await first.schema('hytek').from('meet_entries').select('id').eq('id', b.hytekEntryId)).data).toEqual([]);

      expect(
        (
          await first.schema('hytek').from('teams').insert({
            club_id: accB.clubId,
            team_code: 'FORGE',
            name: 'Forged Team',
            short_name: 'Forged',
          })
        ).error
      ).not.toBeNull();

      expect(
        (
          await first.schema('hytek').from('athletes').insert({
            club_id: accB.clubId,
            team_id: b.hytekTeamId,
            first_name: 'Forged',
            last_name: 'Swimmer',
            gender: 'M',
            birth_date: '2012-01-01',
          })
        ).error
      ).not.toBeNull();

      expect(
        (
          await first.schema('hytek').from('athletes').update({ first_name: 'Hacked' }).eq('id', b.hytekAthleteId).select()
        ).data
      ).toEqual([]);

      expect((await first.schema('hytek').from('meet_entries').delete().eq('id', b.hytekEntryId).select()).data).toEqual([]);

      // Verificar que Club B conserva intactos sus registros
      expect((await second.schema('hytek').from('athletes').select('id').eq('id', b.hytekAthleteId)).data).toHaveLength(1);
    } finally {
      if (files.length) await admin.storage.from('club-documents').remove(files);
      if (coachA) {
        await admin.from('club_members').delete().eq('user_id', coachA.userId);
        await admin.from('profiles').delete().eq('id', coachA.userId);
        await admin.auth.admin.deleteUser(coachA.userId);
      }
      for (const acc of accounts) {
        await cleanupMultiTenantAccount(admin, acc);
      }
    }
  },
  120000
);
