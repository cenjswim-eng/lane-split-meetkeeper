/**
 * Módulo de Extracción y Exportación de Integrantes del Club
 * Ubicación: src/lib/club-members-extract.ts
 *
 * Permite extraer la información completa de los integrantes y atletas del club
 * en formato PDF profesional o en paquete ZIP (con PDF, CSV para Excel, TXT y plantillas Hy-Tek).
 */

import { jsPDF } from "jspdf";
import { brandedTable as autoTable, setReportTableBrand } from "@/lib/report-table-theme";
import type { ReportBrand } from "@/lib/report-brand";
import { MEMBER_ROLES, type MemberRole } from "@/lib/club";
import { ageAtDec31, ageGroup } from "@/lib/swim";
import { exportFilename, createZipFile, fileToArrayBuffer } from "@/lib/file-delivery";
import {
  buildTeamManagerRosterPdfFile,
  exportClubRosterFile,
  type ClubExportInfo,
  type RosterAthleteExport,
} from "@/lib/hytek/club-roster-export";
import JSZip from "jszip";
import type { Tables } from "@/integrations/supabase/types";

export interface ClubMemberItem {
  id: string;
  source: "member" | "athlete";
  firstName: string;
  lastName: string;
  role: string;
  roleLabel: string;
  gender: string;
  birthDate: string | null;
  age: number | null;
  category: string;
  federationId: string | null;
  email: string | null;
  phone: string | null;
  active: boolean;
  notes?: string | null;
}

/**
 * Consolida y unifica los integrantes de `club_members` y los nadadores de `athletes`,
 * deduplicando coincidencias por nombre y apellido.
 */
export function unifyClubMembers(
  club?: Tables<"clubs"> | null,
  members: Tables<"club_members">[] = [],
  athletes: Tables<"athletes">[] = []
): ClubMemberItem[] {
  const list: ClubMemberItem[] = [];
  const seen = new Set<string>();
  const currentYear = new Date().getFullYear();

  // 1. Atletas / Nadadores
  for (const a of athletes) {
    const key = `${a.last_name?.trim().toLowerCase()}|${a.first_name?.trim().toLowerCase()}`;
    seen.add(key);
    const age = a.birth_date ? ageAtDec31(a.birth_date, currentYear) : null;
    const cat = age != null ? ageGroup(age) : "—";

    list.push({
      id: a.id,
      source: "athlete",
      firstName: a.first_name,
      lastName: a.last_name,
      role: "nadador",
      roleLabel: "Nadador",
      gender: a.gender === "F" ? "F" : "M",
      birthDate: a.birth_date,
      age,
      category: cat,
      federationId: a.federation_id || null,
      email: null,
      phone: null,
      active: a.is_active,
    });
  }

  // 2. Miembros de club_members (Staff, Entrenadores, Directivos, Delegados y Nadadores)
  for (const m of members) {
    const key = `${m.last_name?.trim().toLowerCase()}|${m.first_name?.trim().toLowerCase()}`;

    // Si ya existe como atleta, enriquecer datos de contacto
    if (m.member_role === "nadador" && seen.has(key)) {
      const existing = list.find(
        (item) => `${item.lastName.trim().toLowerCase()}|${item.firstName.trim().toLowerCase()}` === key
      );
      if (existing) {
        if (!existing.email && m.email) existing.email = m.email;
        if (!existing.phone && m.phone) existing.phone = m.phone;
        if (m.notes) existing.notes = m.notes;
      }
      continue;
    }

    seen.add(key);
    const age = m.birth_date ? ageAtDec31(m.birth_date, currentYear) : null;
    const cat = age != null ? ageGroup(age) : "—";
    const roleLabel = MEMBER_ROLES[m.member_role as MemberRole] || m.member_role;

    list.push({
      id: m.id,
      source: "member",
      firstName: m.first_name,
      lastName: m.last_name,
      role: m.member_role,
      roleLabel,
      gender: m.member_role === "nadador" ? "M" : "—",
      birthDate: m.birth_date,
      age,
      category: cat,
      federationId: null,
      email: m.email,
      phone: m.phone,
      active: m.active,
      notes: m.notes,
    });
  }

  // Ordenar: primero directivos y entrenadores, luego nadadores por apellido
  const roleWeight: Record<string, number> = {
    entrenador: 1,
    directivo: 2,
    delegado: 3,
    personal: 4,
    nadador: 5,
  };

  return list.sort((a, b) => {
    const wa = roleWeight[a.role] ?? 9;
    const wb = roleWeight[b.role] ?? 9;
    if (wa !== wb) return wa - wb;
    return a.lastName.localeCompare(b.lastName, "es");
  });
}

/**
 * Genera el documento PDF "Athlete Roster" estilo oficial HY-TEK's TEAM MANAGER 8.0.
 */
export function generateClubMembersPdf(
  club: { name: string; team_code?: string | null; region_lsc?: string | null; licensed_to?: string | null },
  items: ClubMemberItem[],
  _brand?: ReportBrand
): File {
  const clubCode = (club.team_code || "JSWIM").trim().toUpperCase().slice(0, 5) || "JSWIM";
  const clubInfo: ClubExportInfo = {
    code: clubCode,
    name: (club.name || "Club").trim(),
    region_lsc: club.region_lsc || null,
    licensed_to: club.licensed_to || club.name || "Club",
  };

  const swimmers = items.filter((i) => i.role === "nadador");
  const sourceItems = swimmers.length > 0 ? swimmers : items;

  const rosterAthletes: RosterAthleteExport[] = sourceItems.map((item) => ({
    id: item.id,
    first_name: item.firstName,
    last_name: item.lastName,
    gender: item.gender === "F" || item.gender === "M" ? item.gender : "M",
    birth_date: item.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(item.birthDate) ? item.birthDate : null,
    federation_id: item.federationId || null,
    team_code: clubCode,
    group: "DA",
    is_active: item.active !== false,
  }));

  return buildTeamManagerRosterPdfFile(clubInfo, rosterAthletes, { defaultGroup: "DA" });
}

/**
 * Genera una hoja de cálculo CSV con codificación UTF-8 con BOM compatible con Microsoft Excel.
 */
export function generateClubMembersCsv(
  club: { name: string; team_code?: string | null },
  items: ClubMemberItem[]
): File {
  const headers = [
    "Nro",
    "Apellido",
    "Nombre",
    "Nombre_Completo",
    "Rol_Cargo",
    "Sexo",
    "Fecha_Nacimiento",
    "Edad_31_Dic",
    "Categoria",
    "Cedula_o_Ficha_FEVEDA",
    "Correo_Electronico",
    "Telefono",
    "Estado",
    "Codigo_Club",
    "Nombre_Club",
  ];

  const escapeCsv = (val: string | number | null | undefined) => {
    const s = String(val ?? "").trim();
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = items.map((item, idx) => [
    idx + 1,
    escapeCsv(item.lastName),
    escapeCsv(item.firstName),
    escapeCsv(`${item.lastName}, ${item.firstName}`),
    escapeCsv(item.roleLabel),
    escapeCsv(item.gender),
    escapeCsv(item.birthDate),
    escapeCsv(item.age != null ? item.age : ""),
    escapeCsv(item.category),
    escapeCsv(item.federationId),
    escapeCsv(item.email),
    escapeCsv(item.phone),
    escapeCsv(item.active ? "Activo" : "Inactivo"),
    escapeCsv(club.team_code || "JSWIM"),
    escapeCsv(club.name),
  ]);

  // \uFEFF es el BOM UTF-8 para que Excel en Windows reconozca acentos y caracteres especiales
  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
  const fileName = exportFilename(club.name, "_integrantes.csv");
  return new File([csvContent], fileName, { type: "text/csv;charset=utf-8" });
}

/**
 * Genera un archivo de texto con el resumen estructurado de integrantes y categorías.
 */
export function generateClubMembersSummaryText(
  club: { name: string; team_code?: string | null; region_lsc?: string | null; head_coach?: string | null },
  items: ClubMemberItem[]
): File {
  const dateStr = new Date().toLocaleDateString("es-VE");
  const swimmers = items.filter((i) => i.role === "nadador");
  const coaches = items.filter((i) => i.role === "entrenador");
  const directors = items.filter((i) => i.role === "directivo");
  const others = items.filter((i) => !["nadador", "entrenador", "directivo"].includes(i.role));

  const text = `================================================================================
REGISTRO OFICIAL DE INTEGRANTES Y PLANTILLA DEL CLUB
================================================================================
Club: ${club.name}
Código Oficial: ${club.team_code || "JSWIM"}
Asociación: ${club.region_lsc || "LARA / ADAEL"}
Entrenador Principal: ${club.head_coach || "Por registrar"}
Fecha de Emisión: ${dateStr}
Generado en: SwimLaneCoach (swimlanecoach.app)

--------------------------------------------------------------------------------
RESUMEN GENERAL:
--------------------------------------------------------------------------------
- Total de Integrantes: ${items.length}
- Nadadores / Atletas: ${swimmers.length} (Masculino: ${swimmers.filter((s) => s.gender === "M").length}, Femenino: ${swimmers.filter((s) => s.gender === "F").length})
- Entrenadores y Personal Técnico: ${coaches.length}
- Directivos y Delegados: ${directors.length}
- Personal de Apoyo: ${others.length}
- Integrantes Activos: ${items.filter((i) => i.active).length}
- Integrantes Inactivos: ${items.filter((i) => !i.active).length}

--------------------------------------------------------------------------------
STAFF TÉCNICO Y DIRECTIVA:
--------------------------------------------------------------------------------
${[...coaches, ...directors, ...others]
  .map(
    (m, i) =>
      `${i + 1}. ${m.lastName}, ${m.firstName} | ${m.roleLabel} | ${m.email || "Sin correo"} | ${m.phone || "Sin tlf"} | ${m.active ? "Activo" : "Inactivo"}`
  )
  .join("\n") || "Sin registros de staff."}

--------------------------------------------------------------------------------
LISTA DE NADADORES / ATLETAS:
--------------------------------------------------------------------------------
${swimmers
  .map(
    (s, i) =>
      `${i + 1}. ${s.lastName}, ${s.firstName} | Sexo: ${s.gender} | F. Nac: ${s.birthDate || "—"} | Edad: ${s.age ?? "—"} (${s.category}) | Ficha/ID: ${s.federationId || "—"}`
  )
  .join("\n") || "Sin atletas registrados."}
================================================================================
`;

  const fileName = exportFilename(club.name, "_resumen.txt");
  return new File([text], fileName, { type: "text/plain;charset=utf-8" });
}

/**
 * Empaqueta el roster del club en formato oficial HY-TEK Team Manager 8.0:
 * {TEAM_CODE}-Roster001.zip con CFILE01.CL2 y HFILE001.HY3 en la raíz.
 */
export async function generateClubMembersZip(
  club: {
    name: string;
    team_code?: string | null;
    short_name?: string | null;
    region_lsc?: string | null;
    head_coach?: string | null;
    licensed_to?: string | null;
  },
  items: ClubMemberItem[],
  _brand?: ReportBrand
): Promise<File> {
  const clubCode = (club.team_code || "JSWIM").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "JSWIM";
  const clubInfo: ClubExportInfo = {
    code: clubCode,
    name: (club.name || "Club").trim(),
    short_name: club.short_name || club.name.slice(0, 16),
    region_lsc: club.region_lsc || null,
    head_coach: club.head_coach || null,
    licensed_to: club.licensed_to || club.name || "Club",
  };

  const swimmers = items.filter((i) => i.role === "nadador");
  const sourceItems = swimmers.length > 0 ? swimmers : items;

  const rosterAthletes: RosterAthleteExport[] = sourceItems
    .filter((s) => s.firstName?.trim() && s.lastName?.trim())
    .map((s, idx) => ({
      id: s.id || `swimmer-${idx + 1}`,
      first_name: s.firstName.trim(),
      last_name: s.lastName.trim(),
      gender: s.gender === "F" || s.gender === "f" ? "F" : "M",
      birth_date: s.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(s.birthDate) ? s.birthDate : "2010-01-01",
      federation_id: s.federationId || null,
      team_code: clubCode,
      group: "DA",
      is_active: s.active !== false,
    }));

  return await exportClubRosterFile(clubInfo, rosterAthletes, "zip", { defaultGroup: "DA" });
}
