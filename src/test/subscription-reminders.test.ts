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
  shouldShowDailyRenewalModal,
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
      classifyRenewalUrgency({ isExpired: false, subscriptionStatus: "trialing", daysRemaining: 3 })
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
});
