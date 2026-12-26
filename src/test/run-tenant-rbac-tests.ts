import assert from "node:assert/strict";
import {
  canDeleteAthletesOrResults,
  canEditAttendanceAndMeets,
  canManageClubConfig,
  canManageSubscriptions,
  isClubSuspended,
  needsClubOnboarding,
  normalizeHyTekClubCode,
  validateOnboardingStep1,
  validateOnboardingStep2,
  type TenantClub,
} from "../lib/tenant-rbac.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const activeClub: TenantClub = {
  id: "club-1",
  name: "Club Principal",
  federation_code: "JSWIM",
  association: "ADAEL",
  default_course: "SCM",
  status: "active",
  onboarding_completed: true,
};

const trialNewClub: TenantClub = {
  id: "club-2",
  name: "Nuevo Club",
  federation_code: "",
  association: "",
  default_course: "SCM",
  status: "trial",
  onboarding_completed: false,
};

const suspendedClub: TenantClub = {
  ...activeClub,
  id: "club-3",
  status: "suspended",
};

test("RBAC enforces exact role capabilities for super_admin, club_admin and assistant", () => {
  assert.equal(canManageSubscriptions("super_admin"), true);
  assert.equal(canManageSubscriptions("club_admin"), false);
  assert.equal(canManageSubscriptions("assistant"), false);

  assert.equal(canDeleteAthletesOrResults("super_admin"), true);
  assert.equal(canDeleteAthletesOrResults("club_admin"), true);
  assert.equal(canDeleteAthletesOrResults("assistant"), false);

  assert.equal(canManageClubConfig("super_admin"), true);
  assert.equal(canManageClubConfig("club_admin"), true);
  assert.equal(canManageClubConfig("assistant"), false);

  assert.equal(canEditAttendanceAndMeets("assistant", "active"), true);
  assert.equal(canEditAttendanceAndMeets("assistant", "trial"), true);
  assert.equal(canEditAttendanceAndMeets("assistant", "suspended"), false);
  assert.equal(canEditAttendanceAndMeets("club_admin", "suspended"), false);
  assert.equal(canEditAttendanceAndMeets("super_admin", "suspended"), true);
});

test("Suspension and Onboarding guards route correctly by role and club state", () => {
  assert.equal(isClubSuspended("club_admin", suspendedClub), true);
  assert.equal(isClubSuspended("assistant", suspendedClub), true);
  assert.equal(isClubSuspended("super_admin", suspendedClub), false);

  assert.equal(needsClubOnboarding("club_admin", trialNewClub), true);
  assert.equal(needsClubOnboarding("assistant", trialNewClub), false);
  assert.equal(needsClubOnboarding("super_admin", trialNewClub), false);
  assert.equal(needsClubOnboarding("club_admin", activeClub), false);
  assert.equal(
    needsClubOnboarding("club_admin", { ...trialNewClub, status: "suspended" }),
    false
  );
});

test("Onboarding Step 1 & Step 2 validators normalize Hy-Tek 3-5 char codes and reject invalid input", () => {
  assert.equal(normalizeHyTekClubCode(" j-swim x "), "JSWIM");
  assert.equal(normalizeHyTekClubCode("áqúá"), "AQUA");

  assert.notEqual(validateOnboardingStep1({ name: "A", association: "Lara" }), null);
  assert.notEqual(validateOnboardingStep1({ name: "Club Agua", association: "" }), null);
  assert.equal(validateOnboardingStep1({ name: "Club Agua", association: "Barquisimeto, Lara" }), null);

  assert.notEqual(
    validateOnboardingStep2({ federation_code: "AB", association: "ADAEL", default_course: "SCM" }),
    null
  );
  assert.notEqual(
    validateOnboardingStep2({ federation_code: "AQUA", association: "", default_course: "SCM" }),
    null
  );
  assert.equal(
    validateOnboardingStep2({ federation_code: "aqua1", association: "ADAEL", default_course: "LCM" }),
    null
  );
});

console.log(`\n${passed}/${passed} multi-tenant RBAC & onboarding tests passed.`);
