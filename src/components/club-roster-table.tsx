import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ClubCoachData } from "@/lib/club-management";
import type { Tables } from "@/integrations/supabase/types";
import { ageAtDec31 } from "@/lib/swim";
import { findAthletesNeedingRosterNormalization, formatRosterCedula, formatRosterTitleCase, rosterCategory } from "@/lib/roster-rules";
import { standardizeClubRosterInSupabase } from "@/lib/roster-standardize";
import { useSwimCategories } from "@/lib/categories";
import { registrationStatus } from "@/lib/athlete-registration";
import { Button } from './ui/button';
import { Dialog,DialogContent,DialogHeader,DialogTitle } from './ui/dialog';
import { rankedAthleteRecords } from '@/lib/athlete-records';
import { eventLabel,formatTime } from '@/lib/swim';
import { Input } from "./ui/input";
import { QuickAthleteEntry } from "./quick-athlete-entry";
import { ClubRosterExporter } from "@/components/exports/ClubRosterExporter";

export function ClubRosterTable({athletes,clubs,results=[]}:{athletes:ClubCoachData["athletes"];clubs:Tables<"clubs">[];results?:ClubCoachData["results"]}){
 const [status,setStatus]=useState('');const [selected,setSelected]=useState('');
 const [search,setSearch]=useState("");const [sex,setSex]=useState("");const [category,setCategory]=useState("");const categories=useSwimCategories();const year=new Date().getFullYear();
 const qc=useQueryClient();const [standardizing,setStandardizing]=useState(false);
 const pendingNorm=findAthletesNeedingRosterNormalization(athletes);
 async function handleStandardizeRoster(){
  if(!pendingNorm.length||standardizing)return;
  setStandardizing(true);
  try{
   const res=await standardizeClubRosterInSupabase(athletes);
   await Promise.allSettled(["athletes","coach-data","dashboard","club-management","club-register"].map(k=>qc.invalidateQueries({queryKey:[k]})));
   if(res.skippedCollisions.length>0){toast.warning(`Estandarizadas ${res.updatedCount} fichas. ${res.skippedCollisions.length} cédula(s) omitidas por duplicidad.`);}
   else{toast.success(`¡${res.updatedCount} fichas estandarizadas al formato HY-TEK TM 8.0!`);}
  }catch(err){toast.error(err instanceof Error?err.message:"No se pudo estandarizar la plantilla.");}
  finally{setStandardizing(false);}
 }
 const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 const rows=athletes.filter(a=>fold(`${a.last_name} ${a.first_name} ${a.federation_id??""}`).includes(fold(search))&&(!status||(status==='UN'?a.is_unattached:status==='FED'?a.is_federated:!a.is_federated&&!a.is_unattached))&&(!sex||a.gender===sex)&&(!category||rosterCategory(a.birth_date,year,categories)===category));
 return <div className="min-w-0 space-y-3"><div className="flex flex-wrap gap-2"><Input aria-label="Buscar en plantilla" placeholder="Buscar nombre o ID" value={search} onChange={e=>setSearch(e.target.value)} className="w-full sm:w-64"/><select aria-label="Filtrar sexo" className="h-10 rounded-md border bg-background px-3 text-sm" value={sex} onChange={e=>setSex(e.target.value)}><option value="">Todos los sexos</option><option value="M">Masculino</option><option value="F">Femenino</option></select><select aria-label="Filtrar categoría" className="h-10 max-w-full rounded-md border bg-background px-3 text-sm" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas las categorías</option>{[...new Set(["Pre-Infantil",...categories.map(c=>c.name)])].map(c=><option key={c}>{c}</option>)}</select><select aria-label="Filtrar condición" className="h-10 rounded-md border bg-background px-3 text-sm" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todas las condiciones</option><option value="FED">Federado</option><option value="NOFED">No federado</option><option value="UN">Sin club / UN</option></select><span className="self-center text-sm text-muted-foreground">{rows.length} atletas</span><ClubRosterExporter club={clubs.find(c=>c.id===athletes[0]?.club_id)??null} athletes={rows} variant="outline" buttonLabel="Exportar a Meet / Team Manager" />{pendingNorm.length>0&&<Button variant="secondary" size="sm" onClick={()=>void handleStandardizeRoster()} disabled={standardizing}>{standardizing?"Estandarizando...":`Estandarizar nombres y cédulas (${pendingNorm.length})`}</Button>}</div>
 <div className="overflow-x-auto border-y"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr>{["ID Federación","Apellido, Nombre","Sexo","Nacimiento","Edad 31/12","Categoría","Club","Estado",""].map((s,i)=><th key={i} className="whitespace-nowrap px-3 py-3 font-medium">{s}</th>)}</tr></thead><tbody className="divide-y">{rows.map(a=>{const dispFed=formatRosterCedula(a.federation_id)||a.federation_id||"—";const dispLast=formatRosterTitleCase(a.last_name)||a.last_name;const dispFirst=formatRosterTitleCase(a.first_name)||a.first_name;return <tr key={a.id} className="hover:bg-muted/40"><td className="px-3 py-3 font-mono text-xs">{dispFed}</td><td className="px-3 py-3"><Link className="font-medium text-primary" to="/athletes/$id" params={{id:a.id}}>{dispLast}, {dispFirst}</Link>{a.preferred_name&&<p className="text-xs text-muted-foreground">{a.preferred_name}</p>}</td><td className="px-3 py-3">{a.gender??"—"}</td><td className="px-3 py-3 whitespace-nowrap">{a.birth_date??"—"}</td><td className="px-3 py-3">{ageAtDec31(a.birth_date,year)??"—"}</td><td className="px-3 py-3 whitespace-nowrap">{rosterCategory(a.birth_date,year,categories)}</td><td className="px-3 py-3 font-mono">{clubs.find(c=>c.id===a.club_id)?.team_code??(a.club_id?"—":"UNAT")}</td><td className="px-3 py-3"><span className={a.is_active?"text-success":"text-muted-foreground"}>{a.is_active?"Activo":"Inactivo"}</span><p className="whitespace-nowrap text-xs text-muted-foreground">{registrationStatus(a.registration_expires_on)==="unregistered"?"Vigencia sin registrar":`${registrationStatus(a.registration_expires_on)==="expired"?"Ficha vencida":"Ficha vigente"} · ${a.registration_expires_on}`}</p></td><td><Button variant="ghost" onClick={()=>setSelected(a.id)}>Mejores tiempos</Button><QuickAthleteEntry clubs={clubs} athlete={a}/></td></tr>;})}</tbody></table>{!rows.length&&<p className="py-8 text-center text-sm text-muted-foreground">Sin atletas con estos filtros.</p>}</div><Dialog open={!!selected} onOpenChange={v=>{if(!v)setSelected('');}}><DialogContent className="max-h-[85dvh] overflow-auto"><DialogHeader><DialogTitle>Mejores tiempos · {athletes.find(a=>a.id===selected)?.first_name}</DialogTitle></DialogHeader><p className="text-xs text-muted-foreground">Últimos nueve meses · Pruebas individuales</p>{['SCM','LCM'].map(course=>{const best=rankedAthleteRecords(results.filter(r=>r.athlete_id===selected&&r.course===course&&!r.events?.is_relay));const keys=new Set<string>();const rows=best.filter(r=>{const key=`${r.events?.distance}-${r.events?.stroke}`;if(keys.has(key))return false;keys.add(key);return true;});return <section key={course}><h3 className="font-semibold">{course==='SCM'?'25 m · SCM':'50 m · LCM'}</h3>{rows.map(r=><div key={r.id} className="flex justify-between gap-3 border-b py-3 text-sm"><span>{r.events?eventLabel(r.events.distance,r.events.stroke):'—'}</span><span className="time">{formatTime(r.final_time_ms)}</span></div>)}{!rows.length&&<p className="py-3 text-sm text-muted-foreground">Sin marcas vigentes.</p>}</section>})}</DialogContent></Dialog></div>;
}