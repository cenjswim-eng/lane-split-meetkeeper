import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { MeetExport } from "@/components/meet-export";
import { exportMeet, exportPdf } from "@/lib/meet-files";
import { SwimFileImporterModal } from '@/components/imports/SwimFileImporterModal';
import { coachQuery } from '@/lib/coach-data';
import { clubManagementQuery } from '@/lib/club-management-data';
import { HytekFileCenter } from '@/components/hytek-file-center';
import { HytekMeetWizard } from '@/components/hytek-meet-wizard';
import { matchesMeet,useWorkspaceFilters } from '@/lib/workspace-filters';
import { RepresentationFilterBar } from '@/components/results/RepresentationFilterBar';
import type { RepresentationType } from '@/lib/hytek/representationFilter';

const meetsQuery = queryOptions({
  queryKey: ["meets"],
  queryFn: async () => {
    const { data, error } = await supabase.from("meets").select("*, results(count)").order("start_date", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const Route = createFileRoute("/_authenticated/meets")({
  staticData: { sitemap: false },
  validateSearch:(s:Record<string,unknown>):{meet?:string|undefined; wizard?:string|undefined}=>({
    meet:typeof s['meet']==='string'?s['meet']:undefined,
    wizard:typeof s['wizard']==='string'?s['wizard']:undefined,
  }),
  head: () => ({ meta: [{ title: "Competencias — Swim Lane Coach" }, { name: "description", content: "Competencias, exportación SD3 y reportes PDF para compartir." }, { property: "og:title", content: "Competencias — Swim Lane Coach" }, { name: "twitter:title", content: "Competencias — Swim Lane Coach" }, { property: "og:description", content: "Competencias, exportación SD3 y reportes PDF para compartir." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: async ({ context }) => { await Promise.all([context.queryClient.ensureQueryData(meetsQuery), context.queryClient.ensureQueryData(coachQuery), context.queryClient.ensureQueryData(clubManagementQuery)]); },
  component: MeetsPage,
});

function MeetsPage() {
  const { data:all } = useSuspenseQuery(meetsQuery);
  const { data:coach } = useSuspenseQuery(coachQuery);
  const {filters}=useWorkspaceFilters();const search=Route.useSearch();const data=all.filter(m=>matchesMeet(m,filters)&&(!search.meet||m.id===search.meet));
  const [showWizard, setShowWizard] = useState(search.wizard === "1");
  const [repLevel, setRepLevel] = useState<RepresentationType>("club");
  const [repEntity, setRepEntity] = useState<string>("all");
  const [includeStateAssoc, setIncludeStateAssoc] = useState<boolean>(true);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">
            Calendario y archivos Hy-Tek
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-foreground">
            Competencias
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Importa resultados, configura plantillas Hy-Tek MM/TM y exporta archivos .SD3 o PDFs oficiales.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={showWizard ? "default" : "outline"} onClick={() => setShowWizard((v) => !v)}>
            <Wand2 />{showWizard ? "Ocultar Wizard Hy-Tek MM/TM" : "Wizard Hy-Tek MM / TM"}
          </Button>
          <SwimFileImporterModal/>
        </div>
      </header>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm"><Link to="/run">Torneo en vivo</Link></Button><Button asChild variant="outline" size="sm"><Link to="/seeding">Organizar torneo</Link></Button><Button asChild variant="outline" size="sm"><Link to="/import">Cargar eventos EV3 / HYV</Link></Button><Button asChild variant="outline" size="sm"><Link to="/entries">Inscripciones</Link></Button><Button asChild variant="outline" size="sm"><Link to="/reports">Reportes</Link></Button>
      </div>
      {showWizard && <div className="mt-6"><HytekMeetWizard /></div>}
      <div className="mt-6 space-y-3">
        <HytekFileCenter meets={data}/>
        {data.length > 0 && (
          <RepresentationFilterBar
            level={repLevel}
            entityValue={repEntity}
            includeStateAndAssociationForClub={includeStateAssoc}
            onLevelChange={setRepLevel}
            onEntityValueChange={setRepEntity}
            onIncludeStateAndAssociationChange={setIncludeStateAssoc}
            results={coach.results}
            athletes={coach.athletes}
            clubs={coach.clubs}
            mappings={coach.entityMappings}
            title="Filtro activo para exportación PDF de competencias"
          />
        )}
        {search.meet&&<Button asChild variant="outline"><Link to="/meets" search={{}}>Todas las competencias</Link></Button>}
        {data.length === 0 && <div className="space-y-3 border-y py-6"><p className="text-muted-foreground">Aún no hay competencias para esta selección.</p><Button asChild><Link to="/import">Importar competencia</Link></Button></div>}
        {data.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-4 rounded-lg border bg-card p-4">
            <div className="min-w-0 flex-1 basis-48 break-words">
              <div className="font-display text-xl font-semibold uppercase">{m.name}</div>
              <div className="time text-xs text-muted-foreground">{m.start_date ?? "—"} · {m.location ?? "—"} · {m.course} · {m.results?.[0]?.count ?? 0} resultados</div>
            </div>
            <MeetExport name={m.name} prepare={(kind,brand) => kind === "sd3" ? exportMeet(m) : exportPdf(m, kind === 'results' ? 'results' : 'entries', brand, { level: repLevel, entityValue: repEntity, includeStateAndAssociationForClub: includeStateAssoc })} />
            <Button asChild variant="outline"><Link to="/entries" search={{meet:m.id, dual:"1"}}>Inscripciones Dual MM/TM</Link></Button><Button asChild variant="outline"><Link to="/entries" search={{meet:m.id}}>Asistente SD3</Link></Button><Button asChild variant="outline"><Link to="/reports">Resultados y parciales</Link></Button>
          </div>
        ))}
      </div>
    </div>
  );
}
