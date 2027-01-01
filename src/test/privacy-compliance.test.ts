import { describe, expect, it } from "vitest";
import { buildDemoAttendanceSeed } from "@/lib/demo-data";
import {
  athleteFormWithConsentSchema,
  ATTENDANCE_NOTES_PLACEHOLDER,
  duplicateUpdatePayload,
  isMinorBirthDate,
  PARENTAL_CONSENT_DECLARATION,
} from "@/lib/roster-rules";

describe("Minor privacy & parental consent compliance", () => {
  it("calculates exact < 18 cutoff on calendar date without UTC off-by-one", () => {
    const ref = new Date(2027, 0, 1); // 2027-01-01 local
    expect(isMinorBirthDate("2009-01-02", ref)).toBe(true); // 17 years, 364 days
    expect(isMinorBirthDate("2009-01-01", ref)).toBe(false); // turns 18 today
    expect(isMinorBirthDate("2008-12-31", ref)).toBe(false); // 18 years old
    expect(isMinorBirthDate("2028-01-01", ref)).toBe(false); // invalid future
    expect(isMinorBirthDate("", ref)).toBe(false);
  });

  it("blocks saving minor athlete without parental consent and allows adults or consented minors", () => {
    const baseMinor = {
      last_name: "Perez",
      first_name: "Lucia",
      middle_initial: "",
      preferred_name: "",
      gender: "F" as const,
      birth_date: "2012-06-15",
      federation_id: "V25123456",
      para_classification: "S9",
      is_active: true,
      club_id: "",
    };

    const blocked = athleteFormWithConsentSchema.safeParse({
      ...baseMinor,
      parental_consent_confirmed: false,
    });
    expect(blocked.success).toBe(false);

    const allowedMinor = athleteFormWithConsentSchema.safeParse({
      ...baseMinor,
      parental_consent_confirmed: true,
    });
    expect(allowedMinor.success).toBe(true);

    const allowedAdult = athleteFormWithConsentSchema.safeParse({
      ...baseMinor,
      birth_date: "2000-06-15",
      parental_consent_confirmed: false,
    });
    expect(allowedAdult.success).toBe(true);
  });

  it("preserves parental consent fields in duplicateUpdatePayload when confirmed", () => {
    const payload = duplicateUpdatePayload({
      first_name: "Lucia",
      last_name: "Perez",
      gender: "F",
      birth_date: "2012-06-15",
      parental_consent_confirmed: true,
      parental_consent_at: "2027-01-01T12:00:00.000Z",
    });
    expect(payload.parental_consent_confirmed).toBe(true);
    expect(payload.parental_consent_at).toBe("2027-01-01T12:00:00.000Z");
  });

  it("uses neutral administrative labels in demo attendance and clinical warning placeholder", () => {
    const seed = buildDemoAttendanceSeed();
    expect(seed.some((r) => /m[eé]dic/i.test(r.notes))).toBe(false);
    expect(seed.some((r) => r.notes === "Ausencia justificada")).toBe(true);
    expect(ATTENDANCE_NOTES_PLACEHOLDER).toContain("No ingreses diagnósticos médicos");
    expect(PARENTAL_CONSENT_DECLARATION).toContain("autorización expresa del padre, madre o representante legal");
  });
});
