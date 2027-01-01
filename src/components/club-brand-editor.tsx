import { useState,useEffect } from 'react';
import type { Tables } from '@/integrations/supabase/types';
import { rasterLogo } from '@/lib/report-brand-data';
import { useSuspenseQuery,useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save,ImagePlus } from 'lucide-react';
import { brandQuery,uploadBrandLogo } from '@/lib/report-brand-data';
import { DEFAULT_THEME,isHexColor } from '@/lib/profile-theme';
import { supabase } from '@/integrations/supabase/client';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from './ui/select';
import { useAuthClub } from '@/contexts/AuthClubContext';
import { canManageClubConfig } from '@/lib/tenant-rbac';

export function ClubBrandEditor(){
 const { role }=useAuthClub();
 const {data}=useSuspenseQuery(brandQuery);
 const [id,setId]=useState(data.clubs[0]?.id??'');
 const club=data.clubs.find(c=>c.id===id);
 if(role && !canManageClubConfig(role))return <p className="text-sm text-[#475569]">Solo el administrador del club puede modificar la marca e identidad del club.</p>;
 return (
  <div className="space-y-5">
   <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
    <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">Club configurado</span>
    <Select value={id} onValueChange={setId}>
     <SelectTrigger aria-label="Club de la marca" className="w-full border-slate-200 bg-[#F8FAFC] text-[#061A33] sm:w-72">
      <SelectValue placeholder="Selecciona club"/>
     </SelectTrigger>
     <SelectContent>{data.clubs.map(c=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
    </Select>
   </div>
   {club?<BrandForm key={id} club={club} initial={data.brands.find(b=>b.club_id===id)}/>:<p className="rounded-xl border border-slate-200/90 bg-white p-6 text-sm text-[#475569]">Primero crea un club.</p>}
  </div>
 );
}
function BrandForm({club,initial}:{club:{id:string;name:string;logo_path:string|null};initial:Tables<'club_brands'>|undefined}){
 const qc=useQueryClient();const [values,setValues]=useState({official_name:initial?.official_name??club.name,location:initial?.location??'',motto:initial?.motto??'',contact:initial?.contact??'',primary_color:initial?.primary_color??DEFAULT_THEME.primary_color,secondary_color:initial?.secondary_color??DEFAULT_THEME.accent_color});const [logo,setLogo]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;if(club.logo_path)void supabase.storage.from('club-documents').download(club.logo_path).then(async r=>{if(r.data){const image=await rasterLogo(r.data);if(active)setLogo(image);}});return()=>{active=false;};},[club.logo_path]);
 return <form className="space-y-5" onSubmit={async e=>{e.preventDefault();if(!isHexColor(values.primary_color)||!isHexColor(values.secondary_color)){toast.error('Revisa los códigos de color.');return;}setBusy(true);try{const r=await supabase.from('club_brands').upsert({club_id:club.id,...values,updated_at:new Date().toISOString()});if(r.error)throw r.error;await qc.invalidateQueries({queryKey:['club-brands']});toast.success('Marca guardada.');}catch(e){toast.error((e as Error).message);}finally{setBusy(false);}}}>
  <section className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6"><h2 className="text-base font-semibold text-[#061A33]">Logo oficial</h2><div className="flex flex-wrap items-center gap-4">{logo?<img src={logo} alt="Vista previa del logo del club" className="h-24 w-48 rounded-lg border border-slate-200 bg-[#F8FAFC] object-contain p-2"/>:<p className="text-sm text-[#64748B]">{club.logo_path?'Logo guardado':'Sin logo · encabezado con iniciales del club'}</p>}<Button type="button" variant="outline" className="border-slate-200 bg-white text-[#061A33] hover:border-[#0057FF]/40 hover:bg-[#E8F3FC] hover:text-[#0057FF]" disabled={busy} onClick={()=>document.getElementById(`brand-logo-${club.id}`)?.click()}><ImagePlus/>Subir logo</Button><input id={`brand-logo-${club.id}`} type="file" aria-label="Logo de la marca" accept="image/png,image/jpeg,image/svg+xml" className="sr-only" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);try{setLogo(await uploadBrandLogo(club.id,f));await Promise.all([qc.invalidateQueries({queryKey:['club-brands']}),qc.invalidateQueries({queryKey:['profile-settings']})]);toast.success('Logo guardado.');}catch(e){toast.error((e as Error).message);}finally{setBusy(false);}}}/></div><p className="text-xs text-[#64748B]">PNG, JPG o SVG · Hasta 2 MB</p></section>
  <section className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6"><h2 className="text-base font-semibold text-[#061A33]">Paleta en reportes PDF</h2><div className="grid gap-4 sm:grid-cols-2">{(['primary_color','secondary_color'] as const).map((key,i)=><label key={key} className="space-y-2 text-xs font-semibold text-[#061A33]">{i?'Color secundario':'Color principal'}<div className="flex gap-2"><input type="color" aria-label={i?'Color secundario de marca':'Color principal de marca'} value={isHexColor(values[key])?values[key]:DEFAULT_THEME.primary_color} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))} className="h-10 w-12 rounded-md border border-slate-200 bg-transparent p-1"/><Input aria-label={i?'Código secundario':'Código principal'} className="time border-slate-200 bg-[#F8FAFC]/60" value={values[key]} maxLength={7} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/></div></label>)}</div></section>
  <section className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6"><h2 className="text-base font-semibold text-[#061A33]">Datos institucionales</h2><div className="grid gap-4 sm:grid-cols-2">{([['official_name','Nombre oficial'],['location','Ciudad / país'],['motto','Lema'],['contact','Contacto para el pie']] as const).map(([key,label])=><label key={key} className="space-y-2 text-xs font-semibold text-[#061A33]">{label}<Input aria-label={label} className="border-slate-200 bg-[#F8FAFC]/60" value={values[key]} maxLength={160} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/></label>)}</div></section>
  <Button disabled={busy} type="submit" className="h-10 bg-[#0057FF] hover:bg-[#0B63CE]"><Save/>{busy?'Guardando…':'Guardar marca'}</Button>
 </form>;
}