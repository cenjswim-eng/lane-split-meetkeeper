import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import {
  cleanupMultiTenantAccount,
  provisionMultiTenantClubAccount,
  type MultiTenantTestAccount,
} from "./multi-tenant-test-helper";

const url = process.env["SUPABASE_URL"],
  key = process.env["SUPABASE_SERVICE_ROLE_KEY"],
  publicKey = process.env["SUPABASE_PUBLISHABLE_KEY"];

it.skipIf(!url || !key || !publicKey)("club access stays private per club_members and validates athlete registrations", async () => {
  if (!url || !key || !publicKey) return;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const accounts: MultiTenantTestAccount[] = [];
  const extraClubs: string[] = [];

  try {
    const accA = await provisionMultiTenantClubAccount({
      admin,
      url,
      publicKey,
      prefix: "cm-a",
      index: 0,
    });
    const accB = await provisionMultiTenantClubAccount({
      admin,
      url,
      publicKey,
      prefix: "cm-b",
      index: 1,
    });
    accounts.push(accA, accB);
    const [a, b] = [accA.client, accB.client];

    const club = { id: accA.clubId };
    const other = { id: accB.clubId };
    expect((await b.from("clubs").select("id").eq("id", club.id)).data).toEqual([]);
    expect((await a.from("athletes").insert({ first_name: "Ajeno", last_name: "Test", club_id: other.id })).error).not.toBeNull();

    const athlete = await a.from("athletes").insert({ first_name: "Ana", last_name: "Test", birth_date: "2012-01-01", gender: "F", club_id: club.id }).select().single();
    if (athlete.error) throw athlete.error;
    const meet = await a.from("meets").insert({ club_id: club.id, name: "Copa club", course: "LCM" }).select().single();
    if (meet.error) throw meet.error;
    const event = await a.from("events").insert({ club_id: club.id, meet_id: meet.data.id, distance: 100, stroke: 1 }).select().single();
    if (event.error) throw event.error;
    const row = { club_id: club.id, athlete_id: athlete.data.id, meet_id: meet.data.id, event_id: event.data.id };
    expect((await a.from("meet_entries").insert(row)).error).not.toBeNull();
    expect((await a.from("club_meets").insert({ club_id: club.id, meet_id: meet.data.id })).error).toBeNull();
    expect((await b.from("club_meets").select("id").eq("club_id", club.id)).data).toEqual([]);
    expect((await b.from("club_meets").insert({ club_id: other.id, meet_id: meet.data.id })).error).not.toBeNull();
    expect((await a.from("meet_entries").insert(row)).error).toBeNull();
    expect((await b.from("meet_entries").select("id").eq("athlete_id", athlete.data.id)).data).toEqual([]);

    const destRes = await admin.from("clubs").insert({ name: "Club destino A", full_name: "Club destino A", status: "active" }).select().single();
    if (destRes.error) throw destRes.error;
    extraClubs.push(destRes.data.id);
    await admin.from("club_members").insert({ club_id: destRes.data.id, user_id: accA.userId, first_name: "Dest", member_role: "directivo", app_role: "club_admin", active: true });

    const transfer = await a.rpc("transfer_athlete_club", { p_athlete: athlete.data.id, p_club: destRes.data.id, p_expected_club: club.id });
    expect(transfer.error).toBeNull();
    expect((await b.rpc("transfer_athlete_club", { p_athlete: athlete.data.id, p_club: other.id, p_expected_club: destRes.data.id })).error).not.toBeNull();
  } finally {
    for (const acc of accounts) {
      await cleanupMultiTenantAccount(admin, acc, extraClubs);
    }
  }
}, 120000);