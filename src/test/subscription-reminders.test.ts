import { beforeEach, describe, expect, it } from "vitest";
import {
  buildClubRenewalWhatsAppUrl,
  buildSuperAdminReminderMessage,
  classifyRenewalUrgency,
  computeDaysUntilEnd,
  dismissPreventiveBannerToday,
  getRenewalCountdownLabel,
  isPreventiveBannerDismissed,
  markRenewalModalSeenToday,
  selectExpiringClubsForReminders,
  buildCustomReminderWhatsAppUrl,
  computeTrialEndDate,
  DEFAULT_REMINDER_TEMPLATE,
  FREE_TRIAL_DAYS,
  URGENT_REMINDER_DAYS,
  renderRenewalReminderMessage,
  selectClubsDueForReminderWindow,
  shouldShowDailyRenewalModal,
  TWO_DAY_REMINDER_DAYS,
} from "@/lib/subscription-reminders";
import type { AdminClubOverviewRow } from "@/lib/subscription-quotas";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe("subscription renewal reminder rules", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis.window, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
    });
  });

  it("classifies urgency into none, preventive (<=7d), urgent (<=3d), and expired", () => {
    expect(
      classifyRenewalUrgency({ isExpired: false, subscriptionStatus: "active", daysRemaining: 12 })
    ).toBe("none");

    expect(
      classifyRenewalUrgency({ isExpired: false, subscriptionStatus: "active", daysRemaining: 7 })
    ).toBe("preventive");

    expect(
      classifyRenewalUrgency({ isExpired: false, subscriptionStatus: "trialing", daysRemaining: 2 })
    ).toBe("urgent");

    expect(
      classifyRenewalUrgency({ isExpired: true, subscriptionStatus: "active", daysRemaining: -1 })
    ).toBe("expired");

    expect(
      classifyRenewalUrgency({ isExpired: false, subscriptionStatus: "past_due", daysRemaining: 10 })
    ).toBe("expired");
  });

  it("formats readable countdown labels and WhatsApp renewal URLs", () => {
    expect(getRenewalCountdownLabel(0)).toBe("Vence hoy");
    expect(getRenewalCountdownLabel(1)).toBe("Vence mañana (1 día)");
    expect(getRenewalCountdownLabel(5)).toBe("Quedan 5 días");
    expect(getRenewalCountdownLabel(-2)).toBe("Venció hace 2 días");

    const url = buildClubRenewalWhatsAppUrl({
      clubName: "J Swim Club",
      federationCode: "JSWIM",
      planLabel: "Plan Club",
      daysRemaining: 2,
      currentPeriodEnd: "2027-01-03T23:59:59Z",
      urgency: "urgent",
    });

    expect(url).toContain("https://wa.me/584128503939?text=");
    expect(decodeURIComponent(url)).toContain("J Swim Club (JSWIM)");
    expect(decodeURIComponent(url)).toContain("Quedan 2 días");
  });

  it("suppresses preventive banner and daily urgent modal cleanly per club and period", () => {
    const now = Date.parse("2027-01-01T14:00:00Z");
    const periodEnd = "2027-01-04T23:59:59Z";

    expect(isPreventiveBannerDismissed("club-1", periodEnd, now)).toBe(false);
    dismissPreventiveBannerToday("club-1", periodEnd, now);
    expect(isPreventiveBannerDismissed("club-1", periodEnd, now)).toBe(true);
    // Next day resets dismissal
    expect(isPreventiveBannerDismissed("club-1", periodEnd, now + 86_400_000)).toBe(false);

    expect(
      shouldShowDailyRenewalModal({
        clubId: "club-1",
        urgency: "urgent",
        role: "club_admin",
        periodEnd,
        nowMs: now,
      })
    ).toBe(true);

    // Never shows modal to viewer or superadmin
    expect(
      shouldShowDailyRenewalModal({
        clubId: "club-1",
        urgency: "urgent",
        role: "viewer",
        periodEnd,
        nowMs: now,
      })
    ).toBe(false);
    expect(
      shouldShowDailyRenewalModal({
        clubId: "club-1",
        urgency: "urgent",
        role: "superadmin",
        periodEnd,
        nowMs: now,
      })
    ).toBe(false);

    markRenewalModalSeenToday("club-1", periodEnd, now);
    expect(
      shouldShowDailyRenewalModal({
        clubId: "club-1",
        urgency: "urgent",
        role: "club_admin",
        periodEnd,
        nowMs: now,
      })
    ).toBe(false);
    expect(
      shouldShowDailyRenewalModal({
        clubId: "club-1",
        urgency: "urgent",
        role: "club_admin",
        periodEnd,
        nowMs: now + 86_400_000,
      })
    ).toBe(true);
  });

  it("prioritizes expiring clubs sorted soonest first and excludes suspended clubs", () => {
    const now = Date.parse("2027-01-01T12:00:00Z");
    const base = {
      association: "ADAEL",
      max_athletes: 100,
      max_coaches: 5,
      athletes_count: 20,
      coaches_count: 2,
    };
    const clubs: AdminClubOverviewRow[] = [
      {
        ...base,
        id: "c-far",
        name: "Club Lejano",
        federation_code: "FAR",
        plan_type: "club",
        subscription_status: "active",
        current_period_end: "2027-01-25T12:00:00Z",
      },
      {
        ...base,
        id: "c-susp",
        name: "Club Suspendido",
        federation_code: "SUS",
        plan_type: "club",
        subscription_status: "suspended",
        current_period_end: "2027-01-02T12:00:00Z",
      },
      {
        ...base,
        id: "c-5d",
        name: "Club Cinco",
        federation_code: "CIN",
        plan_type: "entrenador",
        subscription_status: "active",
        current_period_end: "2027-01-06T12:00:00Z",
      },
      {
        ...base,
        id: "c-1d",
        name: "Club Mañana",
        federation_code: "MAN",
        plan_type: "trial",
        subscription_status: "trialing",
        current_period_end: "2027-01-02T12:00:00Z",
      },
    ];

    const selected = selectExpiringClubsForReminders(clubs, 7, now);
    expect(selected.map((c) => c.id)).toEqual(["c-1d", "c-5d"]);
    expect(computeDaysUntilEnd(selected[0]!.current_period_end, now)).toBe(1);
    expect(buildSuperAdminReminderMessage(selected[0]!, now)).toContain("Club Mañana [MAN]");
  });

  it("filters clubs due within ~2 days and renders customizable reminder template", () => {
    const now = Date.parse("2027-01-01T12:00:00Z");
    const makeClub = (id: string, name: string, end: string, status: AdminClubOverviewRow["subscription_status"]): AdminClubOverviewRow => ({
      id,
      name,
      federation_code: id.toUpperCase(),
      association: "ADAEL",
      plan_type: "club",
      subscription_status: status,
      current_period_end: end,
      max_athletes: 100,
      max_coaches: 5,
      athletes_count: 10,
      coaches_count: 1,
      admin_email: `admin@${id}.com`,
      created_at: "2026-01-01T00:00:00Z",
    });

    const clubs = [
      makeClub("c1", "Club En 2 Dias", "2027-01-03T12:00:00Z", "active"),
      makeClub("c2", "Club En 5 Dias", "2027-01-06T12:00:00Z", "active"),
      makeClub("c3", "Club Vencido", "2026-12-30T12:00:00Z", "past_due"),
      makeClub("c4", "Club Suspendido", "2027-01-02T12:00:00Z", "suspended"),
    ];

    const due2 = selectClubsDueForReminderWindow(clubs, TWO_DAY_REMINDER_DAYS, false, now);
    expect(due2.map((c) => c.id)).toEqual(["c1"]);

    const due2WithExpired = selectClubsDueForReminderWindow(clubs, TWO_DAY_REMINDER_DAYS, true, now);
    expect(due2WithExpired.map((c) => c.id)).toEqual(["c3", "c4", "c1"]);

    const msg = renderRenewalReminderMessage(DEFAULT_REMINDER_TEMPLATE, clubs[0]!, now);
    expect(msg).toContain("Club En 2 Dias");
    expect(msg).toContain("[C1]");
    expect(msg).toContain("quedan 2 días");

    expect(buildCustomReminderWhatsAppUrl(msg, "+58 412-555-0199")).toMatch(/^https:\/\/wa\.me\/584125550199\?text=/);
    expect(FREE_TRIAL_DAYS).toBe(8);
    expect(URGENT_REMINDER_DAYS).toBe(2);
    expect(computeTrialEndDate(8, "2027-01-01")).toBe("2027-01-09");
    expect(buildCustomReminderWhatsAppUrl(msg, "")).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});
