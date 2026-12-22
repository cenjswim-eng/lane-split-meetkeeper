import { buildMeetManagerEntries } from '@/lib/hytek/meet-manager-entries';
import type { ExportRow } from '@/lib/hytek/sdif';
import { formatMsToSwimTime } from './encodingAndTime';
import { assertHyTekExport } from '@/lib/hytek/export-preflight';
type Meet = { name: string; location: string | null; start_date: string | null; end_date: string | null; course: string; age_up_date?: string | null };
type Club = { code: string; name: string };
/** HY-Tek checksum: weighted ASCII/CP1252 sum, divide by 21, add 205; reversed last two digits. */
export function calculateHy3Checksum(line128: string) {
 if (line128.length !== 128) throw new Error('El registro HY3 debe contener 128 caracteres de datos.');
 const bytes = encodeWindows1252(line128); let sum = 0;
 bytes.forEach((b,i)=>{sum += b * (i%2 === 0 ? 1 : 2);});
 return String((Math.floor(sum/21)+205)%100).padStart(2,'0').split('').reverse().join('');
}
export function encodeWindows1252(text: string): Uint8Array<ArrayBuffer> {
 const decoder = new TextDecoder('windows-1252'), map = new Map<string,number>();
 for(let i=0;i<256;i++) map.set(decoder.decode(new Uint8Array([i])),i);
 return Uint8Array.from([...text].map(c=>{
   const b = map.get(c);
   if (b != null) return b;
   const norm = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
   const normB = norm ? map.get(norm[0]) : null;
   if (normB != null) return normB;
   return 0x20; // Espacio ASCII en blanco como fallback seguro
 }));
}
export function exportToSd3(meet: Meet, club: Club, entries: ExportRow[]) {
 const bytes=encodeWindows1252(buildMeetManagerEntries(meet,entries,[club]));
 assertHyTekExport(bytes,'inscripciones.sd3','sd3');
 return new Blob([bytes],{type:'application/octet-stream'});
}
const date = (iso: string | null) => iso ? `${iso.slice(5,7)}${iso.slice(8,10)}${iso.slice(0,4)}` : '';
export function exportToHy3(meet: Meet, club: Club, entries: ExportRow[], teams: Club[] = [club]) {
 // Reuse the strict SDIF identity/event/time validation before producing a second format.
 buildMeetManagerEntries(meet,entries,teams);
 const cleanHyTek = (v: unknown, stripCommas = false): string => {
  if (typeof v !== 'string') return '';
  let s = v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7e]/g, '');
  if (stripCommas) s = s.replace(/,/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
 };
 const record = (type: string, fields: [number,number,string][]) => {
  const line=Array<string>(128).fill(' ');line[0]=type[0]??' ';line[1]=type[1]??' ';
  fields.forEach(([start,width,value])=>{const safe=cleanHyTek(value).slice(0,width);safe.padEnd(width).split('').forEach((c,i)=>{line[start-1+i]=c;});});
  const data=line.join('');return data+calculateHy3Checksum(data);
 };
 const course=meet.course==='SCM'?'S':meet.course==='SCY'?'Y':'L';
 const lines=[record('A1',[[3,2,'02'],[5,25,'Meet Entries'],[30,15,'Swim Lane Coach'],[45,14,'1.0'],[59,8,date(new Date().toISOString().slice(0,10))]]),record('B1',[[3,45,meet.name.slice(0,45)],[48,45,(meet.location??'').slice(0,45)],[93,8,date(meet.start_date)],[101,8,date(meet.end_date??meet.start_date)],[109,8,date(meet.age_up_date??(meet.start_date?`${meet.start_date.slice(0,4)}-12-31`:null))]]),record('B2',[[99,1,course]])];
 for (const code of new Set(entries.map(e => e.athlete.team_code ?? club.code))) {
 if(!/^[A-Z0-9]{1,5}$/.test(code)) throw new Error('El código de club HY3 requiere hasta cinco letras o números.');
 lines.push(record('C1',[[3,5,code],[8,30,(teams.find(t=>t.code===code)?.name ?? code).slice(0,30)]]));
 const grouped=new Map<string,ExportRow[]>();
 entries.filter(e=>(e.athlete.team_code ?? club.code)===code).forEach(e=>{const a=e.athlete,key=`${a.last_name}|${a.first_name}|${a.birth_date}|${a.gender}`;grouped.set(key,[...(grouped.get(key)??[]),e]);});
 let id=0;
 for(const group of grouped.values()) {
  const a=group[0]?.athlete;if(!a) continue;id++;
  const aRec = a as Record<string, unknown>;
  const middleInit = cleanHyTek(aRec.middle_initial ?? aRec.middleInitial).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,1);
  const preferred = cleanHyTek(aRec.preferred_name ?? aRec.preferredName, true).slice(0,20);
  const fedId = cleanHyTek(a.federation_id).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,14);
  const attached = (cleanHyTek(aRec.attached_status ?? aRec.attachedStatus).toUpperCase().slice(0,1) === 'U' || cleanHyTek(a.team_code).toUpperCase() === 'UN') ? 'U' : 'A';
  const lsc = cleanHyTek(aRec.lsc_code ?? aRec.lscCode).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,2) || 'LA';
  const country = (cleanHyTek(aRec.country_code ?? aRec.countryCode).toUpperCase().replace(/[^A-Z]/g,'').slice(0,3) || 'VEN').padEnd(3,'X');
  lines.push(record('D1',[
    [3,1,cleanHyTek(a.gender).toUpperCase().slice(0,1)],
    [4,5,String(id).padStart(5)],
    [9,20,cleanHyTek(a.last_name, true).slice(0,20)],
    [29,20,cleanHyTek(a.first_name, true).slice(0,20)],
    [49,1,middleInit],
    [50,20,preferred],
    [70,14,fedId],
    [89,8,date(a.birth_date)],
    [98,1,attached],
    [102,2,lsc],
    [104,3,country],
  ]));
  for(const e of group) lines.push(record('E1',[[4,5,String(id).padStart(5)],[14,1,e.event.gender??a.gender??''],[16,6,String(e.event.distance).padStart(6)],[22,1,'ABCDE'[e.event.stroke-1]??''],[23,3,String(e.event.min_age??0).padStart(3)],[26,3,String(e.event.max_age??0).padStart(3)],[39,4,e.event.event_number??''],[43,8,formatMsToSwimTime(e.seed_time_ms).padStart(8)],[51,1,course]]));
 }
 }
 const bytes=encodeWindows1252(lines.join('\r\n')+'\r\n');
 assertHyTekExport(bytes,'inscripciones.hy3','hy3');
 return new Blob([bytes],{type:'application/octet-stream'});
}
