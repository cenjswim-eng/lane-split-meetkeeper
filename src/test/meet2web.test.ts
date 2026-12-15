import { describe, expect, it } from "vitest";
import {
  isMeet2WebText, meet2webAthletePath, meet2webTimeMs, meet2webToParsedFile, parseMeet2WebText, parseMeet2WebUrl,
  readMeet2WebAthleteDetail, readMeet2WebAthletes, readMeet2WebMeet,
} from "@/lib/meet2web";

const meetLit = 'x={a:1,meet:$R[21]={id:141,meetName:"Copa \\"Bauxilum\\" 2026",startDate:"2026-04-09",endDate:"2026-04-11",course:"SCM",location:"Polideportivo",masters:!1,docs:$R[23]=[$R[24]={title:"Doc",url:"https://x/y.pdf"}]},';
const listPage = `<script>${meetLit}l:$R[19]={athletes:$R[20]=[$R[21]={last:"Aguilera",first:"Ian",initial:"",abbr:"CCE",age:"15",gender:"M",events:$R[22]=[10,24]},$R[23]={last:"Avendaño",first:"Josmar",initial:"A",abbr:"ASAND",age:"18",gender:"M",events:$R[24]=[]}]}</script>`;
const detailPage = `<script>,l:$R[19]={detail:$R[20]={last:"Aguilera",first:"Ian",initial:"",abbr:"CCE",age:"15",gender:"M",photoUrl:"",swims:$R[21]=[$R[22]={eventNumber:10,gender:"M",ageGroup:"14+",distance:"100m",stroke:"breaststroke",seedTime:"1:17.94",finalTime:"1:16.98",position:"2",indicator:"",isRelay:!1},$R[23]={eventNumber:44,gender:"M",ageGroup:"12-13",distance:"50m",stroke:"freestyle",seedTime:"",finalTime:"",position:"",indicator:"NS",isRelay:!1},$R[24]={eventNumber:28,gender:"",ageGroup:"",distance:"400m",stroke:"freestyle",seedTime:"",finalTime:"4:21.19",position:"3",indicator:"",isRelay:!0}]},last:"Aguilera"}</script>`;

describe("Meet2Web", () => {
  it("recognises event links and ignores other sites", () => {
    expect(parseMeet2WebUrl("https://meet2web.live/eventos/resultados/pasionactuatica2026/live")).toEqual({ slug: "pasionactuatica2026" });
    expect(parseMeet2WebUrl("https://www.meet2web.live/eventos/2da-copa-bauxilum-2026")).toEqual({ slug: "2da-copa-bauxilum-2026" });
    expect(parseMeet2WebUrl("https://meet2web.live/ranking")).toBeNull();
    expect(parseMeet2WebUrl("https://feveda.org/eventos/resultados/x")).toBeNull();
  });

  it("stores times as integer milliseconds", () => {
    expect(meet2webTimeMs("1:16.98")).toBe(76980);
    expect(meet2webTimeMs("35,71")).toBe(35710);
    expect(meet2webTimeMs("18:00.33")).toBe(1080330);
    expect(meet2webTimeMs("NS")).toBeNull();
  });

  it("reads the meet and athlete list from the page payload", () => {
    expect(readMeet2WebMeet(listPage)).toEqual({ name: 'Copa "Bauxilum" 2026', startDate: "2026-04-09", endDate: "2026-04-11", course: "SCM", location: "Polideportivo" });
    const list = readMeet2WebAthletes(listPage);
    expect(list.map(meet2webAthletePath)).toEqual(["Aguilera--Ian", "Avendaño--Josmar--A"]);
    expect(list[0]).toMatchObject({ abbr: "CCE", age: 15, gender: "M" });
  });

  it("keeps individual swims and skips relay legs", () => {
    const detail = readMeet2WebAthleteDetail(detailPage);
    expect(detail?.swims).toHaveLength(3);
    const file = meet2webToParsedFile(readMeet2WebMeet(listPage)!, [detail!]);
    expect(file.results).toHaveLength(2);
    expect(file.results[0]).toMatchObject({ eventNumber: "10", distance: 100, stroke: 3, finalMs: 76980, seedMs: 77940, place: 2, minAge: 14, maxAge: null, course: "SCM", status: "OK" });
    expect(file.results[1]).toMatchObject({ distance: 50, stroke: 1, finalMs: null, status: "NS", minAge: 12, maxAge: 13 });
    expect(file.athletes[0]).toMatchObject({ lastName: "Aguilera", firstName: "Ian", teamCode: "CCE", birthDate: null });
  });

  it("reads result cards copied from an event page", () => {
    const text = ["Prueba #10", "Masc. 14 años y más 100m Pecho Especialización", "Lugar", "Tiempo", "1", "D´ Avanzo, Angelo M", "ASAND | 14 años", "+3.85", "1:16.47MMA", "Inicial: 1:12.62",
      "2", "Aguilera, Ian", "CCE | 15 años", "-0.96", "1:16.98", "Inicial: 1:17.94", "Prueba #28", "Relevo masculino 4x100m Libre", "1", "Perez, Luis", "CCE | 15 años", "4:21.19"].join("\n");
    expect(isMeet2WebText(text)).toBe(true);
    const file = parseMeet2WebText(text, "Nacional", "LCM");
    expect(file.results).toHaveLength(2);
    expect(file.results[1]).toMatchObject({ eventNumber: "10", distance: 100, stroke: 3, gender: "M", finalMs: 76980, seedMs: 77940, place: 2, minAge: 14 });
    expect(file.athletes[0]).toMatchObject({ lastName: "D´ Avanzo", firstName: "Angelo", teamCode: "ASAND" });
  });
});
