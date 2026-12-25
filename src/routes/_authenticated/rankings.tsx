import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery, useQuery } from '@tanstack/react-query';
import { useState, useEffect, useMemo } from 'react';
import { coachQuery } from '@/lib/coach-data';
import { profileQuery } from '@/lib/profile';
import { LocalTeamRankingView } from '@/components/rankings/LocalTeamRankingView';
import { AquaRanking } from '@/components/aqua-ranking';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useWorkspaceFilters, matchesResult } from '@/lib/workspace-filters';
import { useSwimCategories } from '@/lib/categories';
import { normalizeTeamCode } from '@/data/fevedaClubs';
import { Trophy, Users, Medal, Building2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ClubBestAthletes } from '@/components/club-best-athletes';

export const Route = createFileRoute('/_authenticated/rankings')({
  staticData: { sitemap: false },
  validateSearch: (search: Record<string, unknown>): { tab?: string; bestClub?: string; bestYear?: number; importantMeets?: string } => ({
    tab: typeof search.tab === 'string' ? search.tab : undefined,
    importantMeets: typeof search.importantMeets === 'string' ? search.importantMeets : undefined,
    bestClub: typeof search.bestClub === 'string' ? search.bestClub : undefined,
    bestYear: Number.isInteger(Number(search.bestYear)) && Number(search.bestYear) >= 1900 && Number(search.bestYear) <= new Date().getUTCFullYear() ? Number(search.bestYear) : undefined,
  }),
  head: () => ({
    meta: [
      { title: 'Ranking Interno del Club — Swim Lane Coach' },
      {
        name: 'description',
        content: 'Ranking interno de marcas personales, mejores tiempos (PB) y clasificación de los atletas del club.',
      },
      { property: 'og:title', content: 'Ranking Interno del Club — Swim Lane Coach' },
      {
        property: 'og:description',
        content: 'Ranking interno de marcas, clasificación AQUA y progresión de los nadadores del club.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(coachQuery),
  component: Rankings,
});

function Rankings() {
  const { data } = useSuspenseQuery(coachQuery);
  const { data: profileData } = useQuery(profileQuery);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [activeTab, setActiveTab] = useState(search.tab || 'club');

  useEffect(() => {
    if (search.tab && (search.tab === 'club' || search.tab === 'aqua' || search.tab === 'teams' || search.tab === 'best')) {
      setActiveTab(search.tab);
    }
  }, [search.tab]);

  const { filters } = useWorkspaceFilters();
  const categories = useSwimCategories();

  const myClubName = profileData?.club?.name || 'Mi Club';
  const myClubCode = (profileData?.club?.code || profileData?.club?.team_code || profileData?.club?.short_name || 'JSWIM').toUpperCase().trim();

  // Filtrar atletas pertenecientes exclusivamente a nuestro club
  const clubAthletesSet = useMemo(() => {
    const targetNorm = myClubCode ? normalizeTeamCode(myClubCode).code : 'JSWIM';
    const s = new Set<string>();
    data.athletes.forEach((a) => {
      const aClubId = a.club_id || a.clubs?.id;
      if (profileData?.club?.id && aClubId && aClubId === profileData.club.id) {
        s.add(a.id);
        return;
      }
      const aTeamCode = a.teams?.code || (a as any).team_code || (a as any).origin_team;
      if (aTeamCode && normalizeTeamCode(aTeamCode).code === targetNorm) {
        s.add(a.id);
        return;
      }
      // Atletas creados manualmente sin equipo externo asignado
      if (!aClubId && !aTeamCode) {
        s.add(a.id);
      }
    });
    return s;
  }, [data.athletes, profileData?.club, myClubCode]);

  const allWorkspaceResults = useMemo(
    () => data.results.filter((r) => matchesResult(r, filters, categories)),
    [data.results, filters, categories]
  );

  const results = useMemo(
    () => allWorkspaceResults.filter((r) => clubAthletesSet.has(r.athlete_id)),
    [allWorkspaceResults, clubAthletesSet]
  );

  return (
    <div className="space-y-6">
      {/* Encabezado Principal */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Ranking Interno del Club</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Seguimiento de marcas individuales, mejores tiempos personales (PB) y clasificación de los nadadores de nuestro club.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1.5 border-primary/30 py-1 text-xs font-semibold text-primary">
            <Building2 className="h-3.5 w-3.5" />
            Club Activo: {myClubCode} ({myClubName})
          </Badge>
        </div>
      </div>

      {/* Tabs de Seguimiento del Club */}
      <Tabs value={activeTab} onValueChange={tab => { setActiveTab(tab); void navigate({ to: '.', search: prev => ({ ...prev, tab }) }); }} className="space-y-6">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-4 max-w-2xl bg-muted/80 p-1">
          <TabsTrigger value="best" className="gap-2 text-xs sm:text-sm"><Trophy className="size-4 text-primary" />Mejores atletas</TabsTrigger>
          <TabsTrigger
            value="club"
            className="flex items-center justify-center gap-2 font-bold text-xs sm:text-sm data-[state=active]:bg-background data-[state=active]:shadow-sm"
          >
            <Users className="h-4 w-4 text-primary" />
            Marcas del Club
          </TabsTrigger>
          <TabsTrigger
            value="aqua"
            className="flex items-center justify-center gap-2 font-bold text-xs sm:text-sm data-[state=active]:bg-background data-[state=active]:shadow-sm"
          >
            <Trophy className="h-4 w-4 text-amber-500" />
            Ranking AQUA
          </TabsTrigger>
          <TabsTrigger
            value="teams"
            className="flex items-center justify-center gap-2 font-bold text-xs sm:text-sm data-[state=active]:bg-background data-[state=active]:shadow-sm"
          >
            <Medal className="h-4 w-4 text-indigo-500" />
            Temporadas
          </TabsTrigger>
        </TabsList>

        <TabsContent value="best" className="pt-1">
          <ClubBestAthletes athletes={data.athletes} results={data.results} clubs={data.clubs}
            clubId={search.bestClub ?? profileData?.club?.id ?? ''} year={search.bestYear ?? new Date().getUTCFullYear()}
            importantMeetIds={search.importantMeets?.split(',').filter(Boolean) ?? []}
            onImportantMeets={ids => { void navigate({ to: '.', search: prev => ({ ...prev, tab: 'best', importantMeets: ids.join(',') || undefined }) }); }}
            onClub={bestClub => { void navigate({ to: '.', search: prev => ({ ...prev, tab: 'best', bestClub }) }); }}
            onYear={bestYear => { void navigate({ to: '.', search: prev => ({ ...prev, tab: 'best', bestYear }) }); }} />
        </TabsContent>

        {/* 1. RANKING Y CONSULTA POR CLUB / ASOCIACIÓN / ESTADO */}
        <TabsContent value="club" className="space-y-6 pt-1">
          <LocalTeamRankingView
            results={allWorkspaceResults}
            athletes={data.athletes}
            activeClub={profileData?.club}
            clubs={data.clubs}
            mappings={data.entityMappings}
          />
        </TabsContent>

        {/* 2. CLASIFICACIÓN AQUA (WORLD AQUATICS) */}
        <TabsContent value="aqua" className="space-y-6 pt-1">
          <AquaRanking results={results as any} clubId={profileData?.club?.id} />
        </TabsContent>

        {/* 3. EQUIPOS Y TEMPORADAS */}
        <TabsContent value="teams" className="space-y-4 pt-1">
          <section className="space-y-4">
            <h2 className="text-xl font-semibold">Equipos y temporadas</h2>
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-muted/50">
                    {['Equipo registrado', 'Temporada', 'Nados con AQUA', 'Mejor AQUA'].map((h) => (
                      <th className="whitespace-nowrap border-b p-3 font-medium" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {[
                    ...new Set(
                      results.flatMap((r) => {
                        const a = data.athletes.find((a) => a.id === r.athlete_id);
                        return r.aqua_points != null
                          ? [`${a?.club_id ?? a?.teams?.code ?? 'sin-equipo'}|${r.meets?.start_date?.slice(0, 4) ?? '—'}`]
                          : [];
                      })
                    ),
                  ].map((key) => {
                    const [team, year] = key.split('|');
                    const swims = results.filter((r) => {
                      const a = data.athletes.find((a) => a.id === r.athlete_id);
                      return (
                        `${a?.club_id ?? a?.teams?.code ?? 'sin-equipo'}|${r.meets?.start_date?.slice(0, 4) ?? '—'}` ===
                          key &&
                        r.aqua_points != null &&
                        !r.is_dq
                      );
                    });
                    const a = data.athletes.find((a) => (a.club_id ?? a.teams?.code ?? 'sin-equipo') === team);
                    return (
                      <tr key={key} className="hover:bg-muted/30">
                        <td className="p-3 font-medium">
                          {a?.clubs?.full_name ?? a?.teams?.name ?? 'Sin equipo'}
                        </td>
                        <td className="p-3 font-mono">{year}</td>
                        <td className="p-3 font-mono">{swims.length}</td>
                        <td className="p-3 font-mono font-bold text-primary">
                          {Math.max(0, ...swims.map((r) => r.aqua_points ?? 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Solo registros de tu cuenta. El equipo es el registrado en la ficha actual; no acredita el club histórico
              de cada nado. El ranking conserva la vigencia de nueve meses.
            </p>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
