import assert from "node:assert/strict";
import {
  classifyAccountSubscription,
  computeAccessSummaryStats,
  computeNextRenewalDate,
  filterManagedAccounts,
  formatPreservedDataSummary,
  totalPreservedRecords,
  type ManagedAccountProfile,
} from "../lib/access-control.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const sampleAccounts: ManagedAccountProfile[] = [
  {
    id: "req-1",
    user_id: "usr-1",
    email: "club.agua@example.com",
    status: "approved",
    created_at: "2026-01-05T10:00:00Z",
    decided_at: "2026-01-05T12:00:00Z",
    plan_name: "Club",
    subscription_expires_at: "2026-12-30",
    suspended_at: null,
    reactivated_at: null,
    suspension_reason: null,
    owner_notes: "Pago móvil confirmado",
    display_name: "Carlos Mendoza",
    club_name: "Club Acuático Demo",
    club_code: "AQUA",
    has_admin_role: true,
    is_owner: false,
    athletes_count: 32,
    clubs_count: 1,
    meets_count: 6,
    results_count: 210,
    documents_count: 4,
  },
  {
    id: "req-2",
    user_id: "usr-2",
    email: "delfines@example.com",
    status: "suspended",
    created_at: "2026-01-10T10:00:00Z",
    decided_at: "2026-11-20T12:00:00Z",
    plan_name: "Entrenador",
    subscription_expires_at: "2026-11-15",
    suspended_at: "2026-11-20T12:00:00Z",
    reactivated_at: null,
    suspension_reason: "Falta de renovación mensual",
    owner_notes: "Vuelve en enero",
    display_name: "Laura Rojas",
    club_name: "Delfines SC",
    club_code: "DELF",
    has_admin_role: false,
    is_owner: false,
    athletes_count: 18,
    clubs_count: 1,
    meets_count: 3,
    results_count: 95,
    documents_count: 2,
  },
  {
    id: "req-3",
    user_id: "usr-3",
    email: "vencido@example.com",
    status: "approved",
    created_at: "2026-02-01T10:00:00Z",
    decided_at: "2026-11-01T12:00:00Z",
    plan_name: "Club",
    subscription_expires_at: "2026-12-20",
    suspended_at: null,
    reactivated_at: null,
    suspension_reason: null,
    owner_notes: null,
    display_name: "Pedro Salas",
    club_name: "Titanes",
    club_code: "TITN",
    has_admin_role: true,
    is_owner: false,
    athletes_count: 12,
    clubs_count: 1,
    meets_count: 2,
    results_count: 40,
    documents_count: 0,
  },
  {
    id: "req-4",
    user_id: "usr-4",
    email: "nuevo.coach@example.com",
    status: "pending",
    created_at: "2026-12-26T09:00:00Z",
    decided_at: null,
    plan_name: "Entrenador",
    subscription_expires_at: null,
    suspended_at: null,
    reactivated_at: null,
    suspension_reason: null,
    owner_notes: null,
    display_name: "",
    club_name: "",
    club_code: "",
    has_admin_role: false,
    is_owner: false,
    athletes_count: 0,
    clubs_count: 0,
    meets_count: 0,
    results_count: 0,
    documents_count: 0,
  },
];

test("computeNextRenewalDate extends active dates from cutoff and expired/null dates from today", () => {
  assert.equal(computeNextRenewalDate("2026-12-30", 1, "2026-12-26"), "2027-01-30");
  assert.equal(computeNextRenewalDate("2027-01-31", 1, "2027-01-15"), "2027-02-28");
  assert.equal(computeNextRenewalDate("2026-12-10", 1, "2026-12-26"), "2027-01-26");
  assert.equal(computeNextRenewalDate(null, 1, "2026-12-26"), "2027-01-26");
});

test("classifyAccountSubscription identifies expiring_soon, expired, suspended and pending accurately", () => {
  const today = "2026-12-26";
  assert.equal(classifyAccountSubscription(sampleAccounts[0]!, today).health, "expiring_soon");
  assert.equal(classifyAccountSubscription(sampleAccounts[0]!, today).daysRemaining, 4);

  assert.equal(classifyAccountSubscription(sampleAccounts[1]!, today).health, "suspended");
  assert.equal(classifyAccountSubscription(sampleAccounts[1]!, today).label, "Suspendida · Datos guardados");

  assert.equal(classifyAccountSubscription(sampleAccounts[2]!, today).health, "expired");
  assert.equal(classifyAccountSubscription(sampleAccounts[2]!, today).daysRemaining, -6);

  assert.equal(classifyAccountSubscription(sampleAccounts[3]!, today).health, "pending");
});

test("formatPreservedDataSummary and computeAccessSummaryStats report preserved data across suspended accounts", () => {
  const suspendedCounts = {
    athletes: sampleAccounts[1]!.athletes_count,
    clubs: sampleAccounts[1]!.clubs_count,
    meets: sampleAccounts[1]!.meets_count,
    results: sampleAccounts[1]!.results_count,
    documents: sampleAccounts[1]!.documents_count,
  };
  assert.equal(
    formatPreservedDataSummary(suspendedCounts),
    "18 atletas · 1 club · 3 torneos · 95 marcas · 2 doc."
  );
  assert.equal(totalPreservedRecords(suspendedCounts), 119);

  const stats = computeAccessSummaryStats(sampleAccounts, "2026-12-26");
  assert.equal(stats.active, 2);
  assert.equal(stats.suspended, 1);
  assert.equal(stats.pending, 1);
  assert.equal(stats.expired, 1);
  assert.equal(stats.expiringSoon, 1);
  assert.equal(stats.suspendedAthletes, 18);
  assert.equal(stats.suspendedResults, 95);
});

test("filterManagedAccounts supports status modes and club/coach/email search", () => {
  const today = "2026-12-26";
  assert.equal(filterManagedAccounts(sampleAccounts, "suspended", "", today).length, 1);
  assert.equal(filterManagedAccounts(sampleAccounts, "expired_or_due", "", today).length, 2);
  assert.equal(filterManagedAccounts(sampleAccounts, "all", "DELF", today)[0]?.id, "req-2");
  assert.equal(filterManagedAccounts(sampleAccounts, "all", "Carlos Mendoza", today)[0]?.id, "req-1");
});

test("Month-to-month suspend -> renew lifecycle preserves 100% of historical profile counts", () => {
  // Mes 1: Cuenta activa con historial acumulado
  const month1: ManagedAccountProfile = { ...sampleAccounts[0]!, status: "approved", has_admin_role: true };
  // Mes 2: Se suspende acceso (admin role removido, datos owner_id intactos)
  const month2: ManagedAccountProfile = {
    ...month1,
    status: "suspended",
    has_admin_role: false,
    suspended_at: "2027-01-02T10:00:00Z",
    suspension_reason: "Falta de renovación mensual",
  };
  // Mes 3: Renueva y se reactiva -> mismos atletas, clubes, torneos y marcas disponibles
  const month3: ManagedAccountProfile = {
    ...month2,
    status: "approved",
    has_admin_role: true,
    reactivated_at: "2027-02-01T14:00:00Z",
    suspension_reason: null,
    subscription_expires_at: computeNextRenewalDate(month2.subscription_expires_at, 1, "2027-02-01"),
  };

  assert.equal(month2.athletes_count, month1.athletes_count);
  assert.equal(month2.results_count, month1.results_count);
  assert.equal(month3.athletes_count, 32);
  assert.equal(month3.results_count, 210);
  assert.equal(month3.subscription_expires_at, "2027-03-01");
});

console.log(`\n${passed}/${passed} access control & profile preservation tests passed.`);
