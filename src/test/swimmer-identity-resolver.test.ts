import { describe, it, expect } from "vitest";
import {
  SwimmerIdentityResolver,
  sequenceMatcherRatio,
  normalizeDob,
  filterParsedWithResolver,
  type DBSwimmer,
} from "@/lib/hytek-bridge/swimmer-identity-resolver";
import type { ParsedFile } from "@/lib/hytek/types";

describe("SwimmerIdentityResolver & Strict Club Isolation", () => {
  describe("Name Normalization & Token Sorting", () => {
    it("removes diacritics and converts to lowercase", () => {
      const norm = SwimmerIdentityResolver.normalizeName("Pérez, Juan José");
      expect(norm).toBe("jose juan perez");
    });

    it("sorts tokens alphabetically to handle flipped names ('Last, First' vs 'First Last')", () => {
      const a = SwimmerIdentityResolver.normalizeName("Perez, Juan Carlos");
      const b = SwimmerIdentityResolver.normalizeName("Juan Carlos Perez");
      const c = SwimmerIdentityResolver.normalizeName("Carlos Juan Perez");

      expect(a).toBe("carlos juan perez");
      expect(b).toBe("carlos juan perez");
      expect(c).toBe("carlos juan perez");
      expect(a).toBe(b);
      expect(b).toBe(c);
    });

    it("cleans symbols, hyphens, and redundant whitespaces", () => {
      const norm = SwimmerIdentityResolver.normalizeName("Gómez - Silva,  María  Elena! ");
      expect(norm).toBe("elena gomez maria silva");
    });
  });

  describe("Ratcliff-Obershelp Sequence Matcher", () => {
    it("returns 1.0 for identical strings", () => {
      expect(sequenceMatcherRatio("carlos juan perez", "carlos juan perez")).toBe(1.0);
    });

    it("returns high similarity for minor typos (>= 0.85)", () => {
      const ratio = sequenceMatcherRatio("carlos juan perez", "carlos juan peres");
      expect(ratio).toBeGreaterThanOrEqual(0.85);
    });

    it("returns low similarity for different names (< 0.50)", () => {
      const ratio = sequenceMatcherRatio("carlos juan perez", "roberto antonio martinez");
      expect(ratio).toBeLessThan(0.5);
    });
  });

  describe("Date of Birth Normalization", () => {
    it("normalizes ISO YYYY-MM-DD to MMDDYYYY", () => {
      expect(normalizeDob("2010-05-14")).toBe("05142010");
    });

    it("normalizes DD/MM/YYYY to MMDDYYYY", () => {
      expect(normalizeDob("14/05/2010")).toBe("05142010");
    });

    it("preserves MMDDYYYY format", () => {
      expect(normalizeDob("05142010")).toBe("05142010");
    });
  });

  describe("Athlete Matching (findMatchingSwimmer)", () => {
    const db: DBSwimmer[] = [
      {
        id: "ath-1",
        full_name: "Perez, Juan Carlos",
        dob: "2010-05-14",
        fed_id: "12345678",
        is_club_member: true,
        aliases: ["JSWIM"],
      },
      {
        id: "ath-2",
        full_name: "Gomez, Sofia Elena",
        dob: "2012-11-03",
        fed_id: "V-87654321",
        is_club_member: true,
        aliases: ["JSWIM"],
      },
    ];

    const resolver = new SwimmerIdentityResolver(db);

    it("matches by Federation ID (FEVEDA / Cédula)", () => {
      const match = resolver.findMatchingSwimmer("Juan C. Perez", "01011999", "12345678");
      expect(match).not.toBeNull();
      expect(match?.id).toBe("ath-1");
    });

    it("matches by Federation ID ignoring 'V-' prefix", () => {
      const match = resolver.findMatchingSwimmer("Sofia Gomez", "01011999", "87654321");
      expect(match).not.toBeNull();
      expect(match?.id).toBe("ath-2");
    });

    it("matches by DOB + Name similarity >= 85%", () => {
      // Nombre invertido y sin cédula, pero con fecha 05142010 (14/05/2010)
      const match = resolver.findMatchingSwimmer("Juan Carlos Perez", "05142010", "");
      expect(match).not.toBeNull();
      expect(match?.id).toBe("ath-1");
    });

    it("does NOT match if DOB differs, even with similar name", () => {
      const match = resolver.findMatchingSwimmer("Juan Carlos Perez", "01012010", "");
      expect(match).toBeNull();
    });

    it("does NOT match foreign athletes", () => {
      const match = resolver.findMatchingSwimmer("Rodriguez, Pedro", "2010-05-14", "99999999");
      expect(match).toBeNull();
    });
  });

  describe("Process Meet Results & Club Isolation", () => {
    const db: DBSwimmer[] = [
      {
        id: "ath-1",
        full_name: "Perez, Juan Carlos",
        dob: "2010-05-14",
        fed_id: "12345678",
        is_club_member: true,
        aliases: ["JSWIM"],
      },
    ];

    const resolver = new SwimmerIdentityResolver(db);

    it("imports home team entries and club members competing under association codes, skipping external clubs", () => {
      const entries = [
        // 1. Atleta del club nadando bajo ADAEL
        {
          name: "Juan Carlos Perez",
          dob: "05142010",
          id: "12345678",
          team_code: "ADAEL",
          event: "100m Libre",
        },
        // 2. Nuevo atleta nadando directamente bajo el club local
        {
          name: "Nuñez, Andrea",
          dob: "08202011",
          id: "22334455",
          team_code: "JSWIM",
          event: "50m Espalda",
        },
        // 3. Atleta externo de club rival (HOCAL)
        {
          name: "Rivas, Marcos",
          dob: "01012010",
          id: "99887766",
          team_code: "HOCAL",
          event: "100m Libre",
        },
      ];

      const processed = resolver.processMeetResults(entries, ["JSWIM"]);

      expect(processed.imported_count).toBe(2);
      expect(processed.skipped_external).toBe(1);

      // Juan Carlos Perez debe estar unificado con su ID
      const juan = processed.imported_results.find((r) => r.name === "Juan Carlos Perez");
      expect(juan).toBeDefined();
      expect(juan?.swimmer_id).toBe("ath-1");
      expect(juan?.matched_name).toBe("Perez, Juan Carlos");

      // Se debe haber registrado ADAEL en los alias unificados
      expect(processed.merged_profiles.length).toBe(1);
      expect(processed.merged_profiles[0]).toEqual({
        swimmer_id: "ath-1",
        full_name: "Perez, Juan Carlos",
        added_alias: "ADAEL",
      });

      // Nuevo atleta del club local
      const andrea = processed.imported_results.find((r) => r.name === "Nuñez, Andrea");
      expect(andrea).toBeDefined();
      expect(andrea?.swimmer_id).toBeNull();
    });
  });

  describe("filterParsedWithResolver for ParsedFile", () => {
    const mockParsed: ParsedFile = {
      format: "SDIF",
      meet: {
        name: "Estadal Lara 2026",
        location: "Barquisimeto",
        startDate: "2026-03-15",
        endDate: "2026-03-17",
        course: "LCM",
      },
      teams: [
        { code: "JSWIM", name: "Club JSwim" },
        { code: "ADAEL", name: "Asociacion Lara" },
        { code: "HOCAL", name: "Club Hogar Canario" },
      ],
      athletes: [
        {
          key: "ath-k1",
          tmId: null,
          federationId: "12345678",
          firstName: "Juan Carlos",
          lastName: "Perez",
          birthDate: "2010-05-14",
          gender: "M",
          teamCode: "ADAEL", // Nada por la asociación
        },
        {
          key: "ath-k2",
          tmId: null,
          federationId: "99999999",
          firstName: "Marcos",
          lastName: "Rivas",
          birthDate: "2010-01-01",
          gender: "M",
          teamCode: "HOCAL", // Club rival
        },
      ],
      results: [
        {
          athleteKey: "ath-k1",
          eventNumber: "1",
          distance: 100,
          stroke: 1,
          gender: "M",
          minAge: null,
          maxAge: null,
          seedMs: 60000,
          finalMs: 58500,
          course: "LCM",
          place: 1,
          isDq: false,
          round: "F",
          splits: [],
        },
        {
          athleteKey: "ath-k2",
          eventNumber: "1",
          distance: 100,
          stroke: 1,
          gender: "M",
          minAge: null,
          maxAge: null,
          seedMs: 62000,
          finalMs: 61000,
          course: "LCM",
          place: 2,
          isDq: false,
          round: "F",
          splits: [],
        },
      ],
      warnings: [],
    };

    const clubDb: DBSwimmer[] = [
      {
        id: "ath-1",
        full_name: "Perez, Juan Carlos",
        dob: "2010-05-14",
        fed_id: "12345678",
        is_club_member: true,
        aliases: ["JSWIM"],
      },
    ];

    it("keeps club swimmer (even if competing as ADAEL) and discards external club (HOCAL)", () => {
      const { filtered, skippedExternal, mergedProfiles, matchedMembersCount } =
        filterParsedWithResolver(mockParsed, ["JSWIM"], clubDb);

      expect(filtered.athletes.length).toBe(1);
      expect(filtered.athletes[0].key).toBe("ath-k1");
      expect(filtered.results.length).toBe(1);
      expect(filtered.results[0].athleteKey).toBe("ath-k1");
      expect(skippedExternal).toBe(1);
      expect(matchedMembersCount).toBe(1);
      expect(mergedProfiles.length).toBe(1);
      expect(mergedProfiles[0].added_alias).toBe("ADAEL");
    });
  });
});
