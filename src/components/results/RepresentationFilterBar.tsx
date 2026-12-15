import { useMemo, useState } from "react";
import { Building2, Check, ChevronsUpDown, Globe2, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  extractAvailableEntities,
  REPRESENTATION_TYPE_LABELS,
  type EntityMappingRule,
  type RepresentationAthleteLike,
  type RepresentationClubLike,
  type RepresentationResultLike,
  type RepresentationType,
} from "@/lib/hytek/representationFilter";

interface RepresentationFilterBarProps {
  level: RepresentationType;
  entityValue: string;
  includeStateAndAssociationForClub: boolean;
  onLevelChange: (level: RepresentationType) => void;
  onEntityValueChange: (value: string) => void;
  onIncludeStateAndAssociationChange: (checked: boolean) => void;
  results: readonly RepresentationResultLike[];
  athletes: readonly RepresentationAthleteLike[];
  clubs?: readonly RepresentationClubLike[];
  mappings?: readonly EntityMappingRule[];
  title?: string;
}

export function RepresentationFilterBar({
  level,
  entityValue,
  includeStateAndAssociationForClub,
  onLevelChange,
  onEntityValueChange,
  onIncludeStateAndAssociationChange,
  results,
  athletes,
  clubs = [],
  mappings = [],
  title = "Agrupación y Filtro por Entidad Deportiva",
}: RepresentationFilterBarProps) {
  const [open, setOpen] = useState(false);

  const options = useMemo(
    () => extractAvailableEntities(results, athletes, level, clubs, mappings),
    [results, athletes, level, clubs, mappings]
  );

  const selectedOption = useMemo(
    () => options.find((o) => o.value === entityValue) ?? null,
    [options, entityValue]
  );

  const levelIcon =
    level === "club" ? (
      <Building2 className="h-3.5 w-3.5 text-primary" />
    ) : level === "asociacion" ? (
      <Layers className="h-3.5 w-3.5 text-indigo-500" />
    ) : (
      <Globe2 className="h-3.5 w-3.5 text-emerald-500" />
    );

  return (
    <div className="rounded-xl border bg-muted/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {levelIcon}
          <span>{title}</span>
        </div>

        <div className="inline-flex rounded-lg border bg-background p-0.5 gap-0.5" role="group" aria-label="Nivel de agrupación">
          {(["club", "asociacion", "estado"] as const).map((lvl) => {
            const active = level === lvl;
            return (
              <Button
                key={lvl}
                type="button"
                size="sm"
                variant={active ? "default" : "ghost"}
                className="h-7 px-2.5 text-xs font-semibold"
                onClick={() => {
                  if (lvl !== level) {
                    onLevelChange(lvl);
                    onEntityValueChange("all");
                  }
                }}
              >
                {REPRESENTATION_TYPE_LABELS[lvl]}
              </Button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="w-full md:w-80">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                role="combobox"
                aria-expanded={open}
                aria-label={`Seleccionar ${REPRESENTATION_TYPE_LABELS[level]}`}
                className="w-full justify-between h-9 text-xs bg-background"
              >
                <span className="truncate">
                  {entityValue === "all" || !selectedOption
                    ? `Todos (unificado) · ${options.length} ${
                        level === "club"
                          ? "clubes"
                          : level === "asociacion"
                            ? "asociaciones"
                            : "estados"
                      }`
                    : `${selectedOption.label} (${selectedOption.count})`}
                </span>
                <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-60" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[min(360px,calc(100vw-2rem))] p-0" align="start">
              <Command>
                <CommandInput
                  placeholder={`Buscar ${
                    level === "club" ? "club" : level === "asociacion" ? "asociación" : "estado"
                  }...`}
                />
                <CommandList>
                  <CommandEmpty>No se encontraron entidades en estos resultados.</CommandEmpty>
                  <CommandItem
                    value="all todas entidades"
                    onSelect={() => {
                      onEntityValueChange("all");
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={`mr-2 h-3.5 w-3.5 ${
                        entityValue === "all" ? "opacity-100" : "opacity-0"
                      }`}
                    />
                    <span>Todos (unificado) · {results.length} resultados</span>
                  </CommandItem>
                  {options.map((opt) => (
                    <CommandItem
                      key={opt.value}
                      value={`${opt.label} ${opt.code} ${opt.name}`}
                      onSelect={() => {
                        onEntityValueChange(opt.value);
                        setOpen(false);
                      }}
                    >
                      <Check
                        className={`mr-2 h-3.5 w-3.5 ${
                          entityValue === opt.value ? "opacity-100" : "opacity-0"
                        }`}
                      />
                      <span className="flex-1 truncate">{opt.label}</span>
                      <Badge variant="secondary" className="ml-2 text-[10px] font-mono">
                        {opt.count}
                      </Badge>
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        {level === "club" && (
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <Checkbox
              checked={includeStateAndAssociationForClub}
              onCheckedChange={(v) => onIncludeStateAndAssociationChange(v === true)}
              aria-label="Incluir resultados donde el atleta compitió por su Estado/Asociación"
            />
            <span>
              Incluir resultados donde el atleta compitió por su Estado/Asociación
            </span>
          </label>
        )}
      </div>
    </div>
  );
}
