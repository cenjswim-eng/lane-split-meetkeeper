import { describe, expect, it } from 'vitest';
import { clubBestAthletes, type ClubCandidate, type ClubPerformanceResult } from '@/lib/club-best-athletes';
import type { DashboardResult } from '@/lib/dashboard-summary';
const now = new Date('2026-12-25T00:00:00Z');
const athlete = (id: string, age: number, gender = 'M', club_id = 'club'): ClubCandidate => ({ id, first_name: id, last_name: 'Atleta', gender, club_id, birth_date: `${2026-age}-12-31` });
const swim = (id: string, points = 500): DashboardResult => ({ id, athlete_id: id, final_time_ms: 60000, aqua_points: points, is_dq: false, course: 'LCM', events: {distance:100,stroke:1,is_relay:false}, meets:{id:'meet',name:'Copa',start_date:'2026-12-01'}, athletes:null });
describe('distinciones técnicas del club', () => {
  it('creates precisely the four sex/age groups, including 10, 13, 14 and older swimmers', () => {
    const athletes = [athlete('a',10),athlete('b',13,'F'),athlete('c',14),athlete('d',40,'F'),athlete('young',9)];
    expect(clubBestAthletes(athletes,athletes.map(a=>swim(a.id)),'club',2026,now).groups.map(g=>g.winners.map(w=>w.athlete.id))).toEqual([['a'],['b'],['c'],['d']]);
  });
  it('uses December 31 age rather than birthday age', () => {
    expect(clubBestAthletes([athlete('a',14)],[swim('a')],'club',2026,now).groups[2]?.winners[0]?.age).toBe(14);
  });
  it('requires explicit current club membership, not a historical team code', () => {
    const data = clubBestAthletes([athlete('a',12),athlete('other',12,'M','other'),{...athlete('none',12),club_id:null}],[swim('a'),swim('other',999),swim('none',999)],'club',2026,now);
    expect(data.groups[0]?.winners.map(w=>w.athlete.id)).toEqual(['a']);
  });
  it('chooses peak AQUA rather than total swims or faster raw time, preserving ties', () => {
    const data = clubBestAthletes([athlete('a',12),athlete('b',12),athlete('c',12)],[swim('a',700),swim('a',700),{...swim('b',800),final_time_ms:120000},swim('c',800)],'club',2026,now);
    expect(data.groups[0]?.rows.map(w=>[w.athlete.id,w.rank])).toEqual([['b',1],['c',1],['a',3]]);
    expect(data.groups[0]?.winners.length).toBe(2);
  });
  it('excludes missing scores, invalid identity, old/future swims, relays, disqualifications and exhibitions', () => {
    const invalid = ['dq','exh','relay','old','future','missing','birth'];
    const athletes = [athlete('valid',12),...invalid.map(id=>athlete(id,12))].map(a=>a.id==='birth'?{...a,birth_date:'2014-02-31'}:a);
    const rows = [swim('valid'),{...swim('dq',900),is_dq:true},{...swim('exh',900),status:'EXH'},{...swim('relay',900),events:{distance:100,stroke:1,is_relay:true}},{...swim('old',900),meets:{id:'old',name:'Old',start_date:'2026-01-01'}},{...swim('future',900),meets:{id:'future',name:'Future',start_date:'2026-12-30'}},{...swim('missing'),aqua_points:null},swim('birth',900)];
    expect(clubBestAthletes(athletes,rows,'club',2026,now).groups[0]?.rows.map(r=>r.athlete.id)).toEqual(['valid']);
  });
  it('reports evolution only between different dates of the same event and pool', () => {
    const rows = [swim('a',700),{...swim('a',500),id:'early',final_time_ms:65000,meets:{id:'early',name:'Early',start_date:'2026-08-01'}},{...swim('a',600),id:'scm',course:'SCM',final_time_ms:40000}];
    const winner = clubBestAthletes([athlete('a',12)],rows,'club',2026,now).groups[0]?.winners[0];
    expect(winner?.improvementPct).toBeCloseTo(5000/65000*100);
    expect(winner?.eventCount).toBe(2);
    expect(clubBestAthletes([athlete('a',12)],[swim('a')],'club',2026,now).groups[0]?.winners[0]?.improvementPct).toBeNull();
  });
  it('supports a closed historical season without including the following year', () => {
    const result = {...swim('a'),meets:{id:'old',name:'Old',start_date:'2025-12-01'}};
    expect(clubBestAthletes([athlete('a',12)],[result,swim('a',900)],'club',2025,now).groups[0]?.winners[0]?.points).toBe(500);
  });
  it('applies the chosen 30/30/40 weighting, allowing an important medal to change the winner', () => {
    const rows: ClubPerformanceResult[] = [{...swim('a',800),points_scored:20,round:'F',place:4},{...swim('b',400),points_scored:10,round:'F',place:1}];
    const groups = clubBestAthletes([athlete('a',12),athlete('b',12)],rows,'club',2026,now,{importantMeetIds:['meet'],weights:[30,30,40]}).groups;
    expect(groups[0]?.winners[0]?.athlete.id).toBe('b');
    expect(groups[0]?.winners[0]?.contributions).toEqual([15,15,40]);
    expect(groups[0]?.winners[0]?.score).toBe(70);
    expect(clubBestAthletes([athlete('a',12),athlete('b',12)],rows,'club',2026,now).groups[0]?.winners[0]?.athlete.id).toBe('a');
  });
  it('counts 3/2/1 medal values only for selected meets with explicit final rounds, once per event', () => {
    const rows: ClubPerformanceResult[] = [{...swim('a'),round:'F',place:1,points_scored:10},{...swim('a'),id:'duplicate',round:'F',place:1,points_scored:10},{...swim('a'),id:'prelim',round:'P',place:1}, {...swim('a'),id:'silver',round:'F',place:2,events:{distance:200,stroke:1,is_relay:false}}, {...swim('a'),id:'bronze',round:'F',place:3,events:{distance:400,stroke:1,is_relay:false}}, {...swim('a'),id:'unknown',round:null,place:1,events:{distance:50,stroke:1,is_relay:false}}];
    const winner = clubBestAthletes([athlete('a',12)],rows,'club',2026,now,{importantMeetIds:['meet'],weights:[30,30,40]}).groups[0]?.winners[0];
    expect(winner?.medals).toEqual([1,1,1]);
    expect(winner?.medalValue).toBe(6);
    expect(winner?.competitionPoints).toBe(10);
    expect(winner?.score).toBe(100);
  });
  it('allows recorded open-water medals without inventing an AQUA score', () => {
    const row: ClubPerformanceResult = {...swim('a'),course:'OW',aqua_points:null,points_scored:10,round:'F',place:1,events:{distance:5000,stroke:1,is_relay:false}};
    const winner = clubBestAthletes([athlete('a',12)],[row],'club',2026,now,{importantMeetIds:['meet'],weights:[30,30,40]}).groups[0]?.winners[0];
    expect(winner?.points).toBe(0);
    expect(winner?.best).toBeNull();
    expect(winner?.score).toBe(70);
  });
  it('retains the best AQUA score when duplicate event records disagree without adding their points', () => {
    const rows: ClubPerformanceResult[] = [{...swim('a',400),id:'first',points_scored:10},{...swim('a',800),id:'second',points_scored:10}];
    const winner = clubBestAthletes([athlete('a',12)],rows,'club',2026,now).groups[0]?.winners[0];
    expect(winner?.points).toBe(800);
    expect(winner?.competitionPoints).toBe(10);
  });
});