import { createFileRoute } from '@tanstack/react-router';
import { ClubBrandEditor } from '@/components/club-brand-editor';
import { brandQuery } from '@/lib/report-brand-data';
import { useAuthClub } from '@/contexts/AuthClubContext';
import { canManageClubConfig } from '@/lib/tenant-rbac';
export const Route=createFileRoute('/_authenticated/brand')({
  staticData: { sitemap: false },head:()=>({meta:[{title:'Marca del club — Swim Lane Coach'},{name:'description',content:'Logo, colores y contacto privados para los reportes del club.'},{property:'og:title',content:'Marca del club — Swim Lane Coach'},{property:'og:description',content:'Identidad del club en sus reportes y enlaces compartidos.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),loader:({context})=>context.queryClient.ensureQueryData(brandQuery),component:Brand});
function Brand(){
  const { role } = useAuthClub();
  if (role && !canManageClubConfig(role)) {
    return <div className="max-w-xl rounded-lg border bg-card p-6"><h1 className="text-xl font-bold">Configuración restringida</h1><p className="mt-2 text-sm text-muted-foreground">Solo el administrador principal del club puede modificar la marca, el logo o los colores oficiales.</p></div>;
  }
  return (
    <div className="max-w-4xl space-y-6">
      <header>
        <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">Configuración · Reportes PDF</p>
        <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-[#061A33] sm:text-4xl">Marca del club</h1>
        <p className="mt-1.5 text-sm text-[#475569]">Define el logo, colores y pie institucional incluidos en tus PDFs y enlaces compartidos.</p>
      </header>
      <ClubBrandEditor/>
    </div>
  );
}