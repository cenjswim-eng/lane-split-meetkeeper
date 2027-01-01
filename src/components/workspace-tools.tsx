import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Search, Save, RotateCcw, SlidersHorizontal, Users, CalendarDays } from 'lucide-react';
import { toast } from 'sonner';
import { coachQuery } from '@/lib/coach-data';
import { useSwimCategories } from '@/lib/categories';
import { emptyFilters, useWorkspaceFilters } from '@/lib/workspace-filters';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './ui/select';

export function WorkspaceTools() {
  const { data } = useQuery(coachQuery);
  const categories = useSwimCategories();
  const { filters, update, save } = useWorkspaceFilters();
  const [q, setQ] = useState('');

  const athletes =
    data?.athletes
      .filter((a) => `${a.first_name} ${a.last_name} ${a.federation_id ?? ''}`.toLowerCase().includes(q.toLowerCase()))
      .slice(0, 8) ?? [];
  const meets = data?.meets.filter((m) => m.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8) ?? [];
  const seasons = [...new Set(data?.meets.flatMap((m) => (m.start_date ? [m.start_date.slice(0, 4)] : [])) ?? [])]
    .sort()
    .reverse();

  const filterDefs = [
    { key: 'season', label: 'Temporada', options: seasons.map((s) => [s, s] as const) },
    { key: 'category', label: 'Categoría', options: categories.map((c) => [c.name, c.name] as const) },
    { key: 'gender', label: 'Sexo', options: [['M', 'Masculino'], ['F', 'Femenino']] as const },
    { key: 'course', label: 'Piscina', options: [['LCM', '50 m (LCM)'], ['SCM', '25 m (SCM)']] as const },
  ] as const;

  const activeFilterCount = filterDefs.reduce((acc, f) => acc + (filters[f.key] !== 'all' ? 1 : 0), 0);

  return (
    <div className="border-t border-slate-200/80 bg-[#F8FAFC]/85 px-4 py-2.5 lg:px-8">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative min-w-0 xl:w-80 xl:shrink-0">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-[#64748B]" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar atletas y competencias"
            placeholder="Buscar atletas y competencias"
            className="h-9 border-slate-200 bg-white pl-9 text-xs text-[#061A33] placeholder:text-[#64748B] focus-visible:border-[#0057FF] focus-visible:ring-[#0EA5E9]/30"
          />
          {q.trim() && (
            <div className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-72 overflow-auto rounded-xl border border-slate-200/90 bg-white p-2 shadow-lg">
              {athletes.length > 0 && (
                <div className="mb-1.5">
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#0057FF]">
                    <Users className="size-3" /> Atletas
                  </p>
                  {athletes.map((a) => (
                    <Button
                      key={a.id}
                      variant="ghost"
                      asChild
                      className="h-auto w-full justify-start whitespace-normal rounded-lg px-2.5 py-1.5 text-left text-xs text-[#061A33] hover:bg-[#E8F3FC] hover:text-[#0057FF]"
                    >
                      <Link to="/athletes/$id" params={{ id: a.id }} onClick={() => setQ('')}>
                        {a.first_name} {a.last_name}
                      </Link>
                    </Button>
                  ))}
                </div>
              )}
              {meets.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#0EA5E9]">
                    <CalendarDays className="size-3" /> Competencias
                  </p>
                  {meets.map((m) => (
                    <Button
                      key={m.id}
                      variant="ghost"
                      asChild
                      className="h-auto w-full justify-start whitespace-normal rounded-lg px-2.5 py-1.5 text-left text-xs text-[#061A33] hover:bg-[#E8F3FC] hover:text-[#0057FF]"
                    >
                      <Link to="/meets" search={{ meet: m.id }} onClick={() => setQ('')}>
                        {m.name}
                      </Link>
                    </Button>
                  ))}
                </div>
              )}
              {!athletes.length && !meets.length && (
                <p className="p-3 text-center text-xs text-[#64748B]">Sin coincidencias.</p>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[auto_repeat(4,minmax(0,1fr))_auto_auto]">
          <span className="col-span-2 hidden items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#475569] sm:col-span-1 sm:inline-flex">
            <SlidersHorizontal className="size-3.5 text-[#0057FF]" />
            Filtros
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-[#0057FF] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {activeFilterCount}
              </span>
            )}
          </span>
          {filterDefs.map((f) => {
            const isFiltered = filters[f.key] !== 'all';
            return (
              <Select key={f.key} value={filters[f.key]} onValueChange={(v) => update({ ...filters, [f.key]: v })}>
                <SelectTrigger
                  aria-label={`Filtro global ${f.label}`}
                  className={`h-9 min-w-0 text-xs transition-colors ${
                    isFiltered
                      ? 'border-[#0057FF]/45 bg-[#E8F3FC] font-semibold text-[#0057FF]'
                      : 'border-slate-200 bg-white text-[#061A33] hover:border-slate-300'
                  }`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{f.label} · Todas</SelectItem>
                  {f.options.map(([v, label]) => (
                    <SelectItem value={v ?? ''} key={v}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            );
          })}
          <Button
            variant="outline"
            size="icon"
            aria-label="Guardar filtros"
            title="Guardar filtros"
            className="size-9 border-slate-200 bg-white text-[#061A33] hover:border-[#0057FF]/40 hover:bg-[#E8F3FC] hover:text-[#0057FF]"
            onClick={() => {
              save();
              toast.success('Filtros guardados para esta cuenta.');
            }}
          >
            <Save className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Restablecer filtros"
            title="Restablecer filtros"
            className="size-9 text-[#64748B] hover:bg-slate-200/70 hover:text-[#061A33]"
            onClick={() => update(emptyFilters)}
          >
            <RotateCcw className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}