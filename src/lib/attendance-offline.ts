import type { AttendanceRow } from "./attendance";

export type AttendanceDraftMap = Record<string, { status: AttendanceRow["status"] | ""; notes: string }>;

export interface OfflineAttendanceBatch {
  queueId: string;
  clubKey: string;
  date: string;
  session: AttendanceRow["session"];
  rows: Array<{ athlete_id: string; status: AttendanceRow["status"]; notes: string }>;
  capturedAt: string;
  attempts: number;
}

const DRAFT_PREFIX = "swim_lane_coach_attendance_draft_v1";
const QUEUE_KEY = "swim_lane_coach_attendance_queue_v1";

function draftStorageKey(clubKey: string, date: string, session: AttendanceRow["session"]): string {
  return `${DRAFT_PREFIX}:${clubKey || "all"}:${date}:${session}`;
}

export function loadAttendanceDraft(
  clubKey: string,
  date: string,
  session: AttendanceRow["session"]
): AttendanceDraftMap {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(draftStorageKey(clubKey, date, session));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as AttendanceDraftMap)
      : {};
  } catch {
    return {};
  }
}

export function saveAttendanceDraft(
  clubKey: string,
  date: string,
  session: AttendanceRow["session"],
  draft: AttendanceDraftMap
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const key = draftStorageKey(clubKey, date, session);
    if (!Object.keys(draft).length) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(draft));
    }
  } catch {
    // Ignorar error si cuota de storage está llena
  }
}

export function clearAttendanceDraft(
  clubKey: string,
  date: string,
  session: AttendanceRow["session"]
): void {
  saveAttendanceDraft(clubKey, date, session, {});
}

export function getOfflineAttendanceQueue(): OfflineAttendanceBatch[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineAttendanceBatch[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineAttendanceQueue(queue: OfflineAttendanceBatch[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    if (!queue.length) {
      window.localStorage.removeItem(QUEUE_KEY);
    } else {
      window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // Ignorar fallo de escritura localStorage
  }
}

/**
 * Encola un lote de asistencia fusionando por (date, session, athlete_id) para mantener idempotencia.
 */
export function enqueueOfflineAttendance(params: {
  clubKey: string;
  date: string;
  session: AttendanceRow["session"];
  rows: Array<{ athlete_id: string; status: AttendanceRow["status"]; notes: string }>;
}): OfflineAttendanceBatch {
  const queue = getOfflineAttendanceQueue();
  const existingIdx = queue.findIndex(
    (q) => q.clubKey === params.clubKey && q.date === params.date && q.session === params.session
  );

  const mergedByAthlete = new Map<string, { athlete_id: string; status: AttendanceRow["status"]; notes: string }>();
  if (existingIdx >= 0) {
    for (const prev of queue[existingIdx]!.rows) {
      mergedByAthlete.set(prev.athlete_id, prev);
    }
  }
  for (const row of params.rows) {
    mergedByAthlete.set(row.athlete_id, row);
  }

  const batch: OfflineAttendanceBatch = {
    queueId:
      existingIdx >= 0
        ? queue[existingIdx]!.queueId
        : `att_${params.date}_${params.session}_${Date.now()}`,
    clubKey: params.clubKey,
    date: params.date,
    session: params.session,
    rows: Array.from(mergedByAthlete.values()),
    capturedAt: new Date().toISOString(),
    attempts: existingIdx >= 0 ? queue[existingIdx]!.attempts : 0,
  };

  const next = existingIdx >= 0 ? queue.map((q, i) => (i === existingIdx ? batch : q)) : [...queue, batch];
  writeOfflineAttendanceQueue(next);
  return batch;
}

export async function drainOfflineAttendanceQueue(
  syncFn: (batch: OfflineAttendanceBatch) => Promise<void>
): Promise<{ syncedCount: number; remainingCount: number }> {
  const queue = getOfflineAttendanceQueue();
  if (!queue.length) return { syncedCount: 0, remainingCount: 0 };

  let syncedCount = 0;
  const remaining: OfflineAttendanceBatch[] = [];

  for (const batch of queue) {
    try {
      await syncFn(batch);
      syncedCount++;
    } catch {
      remaining.push({ ...batch, attempts: batch.attempts + 1 });
    }
  }

  writeOfflineAttendanceQueue(remaining);
  return { syncedCount, remainingCount: remaining.length };
}
