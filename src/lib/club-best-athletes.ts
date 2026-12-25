import { rankedAthleteRecords, athleteRecordWindow } from './athlete-records';
import { ageAtDec31 } from './swim';
import type { DashboardResult } from './dashboard-summary';

export interface ClubCandidate {
  id: string;
  club_id: string | null;
  first_name: string;
  last_name: string;
  gender: string | null;
  birth_date: string | null;
}
export const distinctionGroups = [
  { id: 'M-young', label: 'Masculino · 10 a 13 años', gender: 'M', min: 10, max: 13 },
  { id: 'F-young', label: 'Femenino · 10 a 13 años', gender: 'F', min: 10, max: 13 },
  { id: 'M-senior', label: 'Masculino · 14 años y más', gender: 'M', min: 14, max: Infinity },
  { id: 'F-senior', label: 'Femenino · 14 años y más', gender: 'F', min: 14, max: Infinity },
] as const;

export interface BestAthleteCriteria { importantMeetIds: string[]; weights: [number, number, number] }
export interface ClubPerformanceResult extends DashboardResult { round?: string | null; points_scored?: number | null }
export const defaultBestCriteria: BestAthleteCriteria = { importantMeetIds: [], weights: [30, 30, 40] };
/** Group-relative weighted indicators; missing values are never fabricated or reweighted. */
export function clubBestAthletes(athletes: ClubCandidate[], results: ClubPerformanceResult[], clubId: string, year: number, now = new Date(), criteria = defaultBestCriteria) {
  const end = year < now.getUTCFullYear() ? new Date(`${year}-12-31T00:00:00Z`) : now;
  const window = athleteRecordWindow(end);
  const from = window.from > `${year}-01-01` ? window.from : `${year}-01-01`;
  const eligible = rankedAthleteRecords(results, end).filter(r =>
    (r.meets?.start_date ?? '') >= from && r.meets?.start_date?.startsWith(`${year}-`) &&
    r.events && !r.events.is_relay && r.events.distance > 0 && r.events.stroke >= 1 && r.events.stroke <= 5 &&
    !['DQ', 'NS', 'SCR', 'EXH', 'NT'].includes((r.status ?? '').toUpperCase())
  );
  const roster = athletes.filter(a => clubId !== '' && a.club_id === clubId);
  const candidates = roster.flatMap(athlete => {
    const birth = athlete.birth_date;
    if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return [];
    const parsed = new Date(`${birth}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birth) return [];
    const age = ageAtDec31(birth, year);
    if (age == null || age < 10 || !['M', 'F'].includes(athlete.gender ?? '')) return [];
    const rawSwims = eligible.filter(r => r.athlete_id === athlete.id);
    // The event identity includes round: identical repeated rows cannot inflate points.
    const unique = new Map<string, ClubPerformanceResult>();
    for (const swim of [...rawSwims].sort((a,b) => a.id.localeCompare(b.id))) {
      const key = `${swim.meets?.id}-${swim.events?.distance}-${swim.events?.stroke}-${swim.course}-${swim.round ?? ''}`;
      const previous = unique.get(key);
      if (!previous || (swim.aqua_points ?? 0) > (previous.aqua_points ?? 0) || ((swim.aqua_points ?? 0) === (previous.aqua_points ?? 0) && (swim.final_time_ms ?? Infinity) < (previous.final_time_ms ?? Infinity))) unique.set(key, swim);
    }
    const swims = [...unique.values()];
    const scored = swims.filter(r => (r.course === 'LCM' || r.course === 'SCM') && r.aqua_points != null && Number.isFinite(r.aqua_points) && r.aqua_points > 0)
      .sort((a, b) => (b.aqua_points ?? 0) - (a.aqua_points ?? 0) || (b.meets?.start_date ?? '').localeCompare(a.meets?.start_date ?? '') || a.id.localeCompare(b.id));
    const best = scored[0];
    const officialPoints = swims.filter(r => r.points_scored != null && Number.isFinite(r.points_scored) && r.points_scored >= 0);
    const competitionPoints = officialPoints.reduce((sum,r) => sum + (r.points_scored ?? 0),0);
    const medalEvents = new Map<string, ClubPerformanceResult>();
    for (const swim of swims) {
      if (!criteria.importantMeetIds.includes(swim.meets?.id ?? '') || !['F','FINAL','FINALS','TIMED FINAL','TIMED_FINAL','TF'].includes((swim.round ?? '').toUpperCase()) || ![1,2,3].includes(swim.place ?? 0)) continue;
      const key = `${swim.meets?.id}-${swim.events?.distance}-${swim.events?.stroke}-${swim.course}`;
      const previous = medalEvents.get(key);
      if (!previous || (swim.place ?? 99) < (previous.place ?? 99)) medalEvents.set(key,swim);
    }
    const medals = [1,2,3].map(place => [...medalEvents.values()].filter(r=>r.place === place).length);
    const medalValue = (medals[0] ?? 0)*3 + (medals[1] ?? 0)*2 + (medals[2] ?? 0);
    if (!best && competitionPoints <= 0 && medalValue <= 0) return [];
    const sameEvent = best ? swims.filter(r => r.events?.distance === best.events?.distance && r.events?.stroke === best.events?.stroke && r.course === best.course) : [];
    // Compare best daily swims at the first and last dates, not arbitrary same-day rounds.
    const dates = [...new Set(sameEvent.map(r => r.meets?.start_date ?? ''))].sort();
    const first = dates[0];
    const last = dates[dates.length - 1];
    const dailyBest = (date: string) => Math.min(...sameEvent.filter(r => r.meets?.start_date === date).map(r => r.final_time_ms ?? Infinity));
    const improvementPct = first && last && first !== last ? (dailyBest(first) - dailyBest(last)) / dailyBest(first) * 100 : null;
    return [{ athlete, age, best: best ?? null, points: best?.aqua_points ?? 0, improvementPct, competitionPoints, medals, medalValue, medalResults: [...medalEvents.values()], officialPointsCount: officialPoints.length,
      eventCount: new Set(swims.map(r => `${r.events?.distance}-${r.events?.stroke}-${r.course}`)).size,
      meetCount: new Set(swims.map(r => r.meets?.id)).size }];
  });
  return { from, to: window.to, rosterCount: roster.length, unrankedCount: roster.length - candidates.length,
    groups: distinctionGroups.map(group => {
      const members = candidates.filter(c => c.athlete.gender === group.gender && c.age >= group.min && c.age <= group.max);
      const maxAqua = Math.max(0,...members.map(c=>c.points));
      const maxCompetition = Math.max(0,...members.map(c=>c.competitionPoints));
      const maxMedal = Math.max(0,...members.map(c=>c.medalValue));
      const rows = members.map(c => {
        const contributions = [maxAqua ? c.points/maxAqua*(criteria.weights[0] ?? 0):0, maxCompetition ? c.competitionPoints/maxCompetition*(criteria.weights[1] ?? 0):0, maxMedal ? c.medalValue/maxMedal*(criteria.weights[2] ?? 0):0];
        return {...c, contributions, score: Math.round(contributions.reduce((a,b)=>a+b,0)*100)/100};
      }).sort((a,b)=> b.score-a.score || a.athlete.last_name.localeCompare(b.athlete.last_name) || a.athlete.id.localeCompare(b.athlete.id));
      return { ...group, rows: rows.map(row => ({ ...row, rank: rows.findIndex(r => r.score === row.score) + 1 })),
        winners: rows.filter(row => row.score === rows[0]?.score) };
    }),
  };
}