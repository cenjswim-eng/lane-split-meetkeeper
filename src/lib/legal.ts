import { supabase } from "@/integrations/supabase/client";

export const LEGAL_VERSIONS = {
  terms: "2027-01-v1",
  privacy: "2027-01-v1",
  parental_consent: "2027-01-v1",
} as const;

export const LEGAL_LAST_UPDATED = "2027-01-01";
export const LEGAL_CONTACT_EMAIL = "legal@swimlanecoach.app";

export type LegalDocumentType = keyof typeof LEGAL_VERSIONS;

export interface LegalAcceptanceRecord {
  document_type: LegalDocumentType;
  document_version: string;
  accepted_at: string;
}

export interface PendingLegalStatus {
  missingTypes: LegalDocumentType[];
  needsReacceptance: boolean;
  schemaMissing: boolean;
}

function safeUserAgent(): string {
  if (typeof navigator === "undefined") return "";
  return String(navigator.userAgent ?? "").slice(0, 300);
}

/**
 * Registra evidencia inmutable de aceptación legal en public.legal_acceptances.
 */
export async function recordLegalAcceptance(params: {
  userId: string;
  clubId?: string | null;
  documentType: LegalDocumentType;
  documentVersion?: string;
}): Promise<{ ok: boolean; schemaMissing?: boolean }> {
  const version = params.documentVersion ?? LEGAL_VERSIONS[params.documentType];
  const { error } = await supabase.from("legal_acceptances").insert({
    user_id: params.userId,
    club_id: params.clubId ?? null,
    document_type: params.documentType,
    document_version: version,
    accepted_at: new Date().toISOString(),
    user_agent: safeUserAgent(),
  });

  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205" || /does not exist/i.test(error.message)) {
      return { ok: false, schemaMissing: true };
    }
    throw new Error(error.message);
  }
  return { ok: true };
}

/**
 * Registra múltiples aceptaciones legales en una única inserción (ej. terms + privacy).
 */
export async function recordLegalAcceptances(params: {
  userId: string;
  clubId?: string | null;
  documentTypes: LegalDocumentType[];
}): Promise<{ ok: boolean; schemaMissing?: boolean }> {
  if (!params.documentTypes.length) return { ok: true };
  const now = new Date().toISOString();
  const ua = safeUserAgent();
  const rows = params.documentTypes.map((documentType) => ({
    user_id: params.userId,
    club_id: params.clubId ?? null,
    document_type: documentType,
    document_version: LEGAL_VERSIONS[documentType],
    accepted_at: now,
    user_agent: ua,
  }));

  const { error } = await supabase.from("legal_acceptances").insert(rows);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205" || /does not exist/i.test(error.message)) {
      return { ok: false, schemaMissing: true };
    }
    throw new Error(error.message);
  }
  return { ok: true };
}

/**
 * Evalúa si el usuario autenticado ya aceptó las versiones vigentes de Términos y Privacidad.
 */
export async function checkPendingLegalAcceptances(userId: string): Promise<PendingLegalStatus> {
  const required: LegalDocumentType[] = ["terms", "privacy"];
  const { data, error } = await supabase
    .from("legal_acceptances")
    .select("document_type, document_version, accepted_at")
    .eq("user_id", userId)
    .in("document_type", required);

  if (error) {
    // Si la migración 0062 aún no fue aplicada en la BD, exigir aceptación en memoria de sesión o no bloquear con crash.
    if (error.code === "42P01" || error.code === "PGRST205" || /does not exist/i.test(error.message)) {
      return { missingTypes: [], needsReacceptance: false, schemaMissing: true };
    }
    throw new Error(error.message);
  }

  const rows = data ?? [];
  const missingTypes = required.filter(
    (docType) =>
      !rows.some(
        (r) => r.document_type === docType && r.document_version === LEGAL_VERSIONS[docType]
      )
  );

  return {
    missingTypes,
    needsReacceptance: missingTypes.length > 0,
    schemaMissing: false,
  };
}

/**
 * Registra evidencia de consentimiento parental para menores de forma no bloqueante
 * (si la tabla 0062 aún no fue migrada en la BD, no interrumpe el flujo).
 */
export async function recordParentalConsentBestEffort(clubId?: string | null): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    await recordLegalAcceptance({
      userId: data.user.id,
      clubId: clubId ?? null,
      documentType: "parental_consent",
    });
  } catch {
    // No bloquear guardado de atleta si la tabla legal_acceptances aún está pendiente de migración
  }
}
