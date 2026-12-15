import { useId, useMemo, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { groupEntities, hierarchyFor } from "@/lib/affiliations";
import { normalizeEntityKey } from "@/lib/hytek/representationFilter";

export const affiliationCatalogQuery = queryOptions({
  queryKey: ["affiliation-catalog"],
  queryFn: async () => {
    const [rows, clubs] = await Promise.all([
      supabase.from("entity_mappings").select("id, hytek_code, entity_type, entity_name, club_id, club_name, asociacion_name, estado_name, is_global").order("entity_name"),
      supabase.from("clubs").select("id, name, full_name, team_code").order("name"),
    ]);
    if (rows.error) throw rows.error;
    if (clubs.error) throw clubs.error;
    return { rows: rows.data, clubs: clubs.data };
  },
});

export interface AffiliationValue {
  clubId: string;
  asociacion: string;
  estado: string;
}

/** Club, association and state of one athlete; choosing the club fills the two levels above it, which stay editable. */
export function AffiliationFields({ value, onChange, lockClub = false }: { value: AffiliationValue; onChange: (next: AffiliationValue) => void; lockClub?: boolean }) {
  const uid = useId();
  const { data } = useQuery(affiliationCatalogQuery);
  const entities = useMemo(() => groupEntities(data?.rows ?? []), [data]);
  const names = (type: "asociacion" | "estado") => entities.filter((e) => e.type === type).map((e) => e.name);
  const pickClub = (clubId: string) => {
    const club = data?.clubs.find((c) => c.id === clubId);
    const up = hierarchyFor("club", { clubId, name: club?.team_code ?? club?.name ?? null }, data?.rows ?? []);
    onChange({ clubId, asociacion: up.asociacion ?? value.asociacion, estado: up.estado ?? value.estado });
  };
  const pickAssociation = (asociacion: string) => {
    const up = hierarchyFor("asociacion", { name: asociacion }, data?.rows ?? []);
    onChange({ ...value, asociacion, estado: up.estado ?? value.estado });
  };
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="grid gap-1.5">
        <Label>Club</Label>
        <Select value={value.clubId || "none"} onValueChange={(v) => pickClub(v === "none" ? "" : v)} disabled={lockClub}>
          <SelectTrigger aria-label="Club del atleta"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Sin club</SelectItem>
            {data?.clubs.map((c) => <SelectItem key={c.id} value={c.id}>{c.team_code ? `${c.team_code} · ` : ""}{c.full_name || c.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-aso`}>Asociación</Label>
        <Input id={`${uid}-aso`} list={`${uid}-aso-list`} value={value.asociacion} maxLength={80} placeholder="ADAEL" onChange={(e) => pickAssociation(e.target.value)} />
        <datalist id={`${uid}-aso-list`}>{names("asociacion").map((n) => <option key={n} value={n} />)}</datalist>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-est`}>Estado</Label>
        <Input id={`${uid}-est`} list={`${uid}-est-list`} value={value.estado} maxLength={80} placeholder="Lara" onChange={(e) => onChange({ ...value, estado: e.target.value })} />
        <datalist id={`${uid}-est-list`}>{names("estado").map((n) => <option key={n} value={n} />)}</datalist>
      </div>
    </div>
  );
}

const TYPE_LABEL = { club: "Club", asociacion: "Asociación", estado: "Estado" } as const;

/** Catalog of clubs, associations and states with the short codes (and variants) that results files use for them. */
export function EntityCatalog() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery(affiliationCatalogQuery);
  const entities = useMemo(() => groupEntities(data?.rows ?? []), [data]);
  const [type, setType] = useState<"club" | "asociacion" | "estado">("club");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [asociacion, setAsociacion] = useState("");
  const [estado, setEstado] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["affiliation-catalog"] }), qc.invalidateQueries({ queryKey: ["coach-data"] })]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!cleanName || cleanCode.length < 2 || cleanCode.length > 8) { toast.error("Indica el nombre y un código de 2 a 8 letras o números."); return; }
    const known = entities.find((x) => x.type === type && normalizeEntityKey(x.name) === normalizeEntityKey(cleanName));
    const club = type === "club" ? data?.clubs.find((c) => [c.name, c.full_name, c.team_code].some((v) => v && normalizeEntityKey(v) === normalizeEntityKey(cleanName))) : undefined;
    setBusy(true);
    const { error } = await supabase.from("entity_mappings").insert({
      hytek_code: cleanCode,
      entity_type: type,
      entity_name: known?.name ?? cleanName,
      club_id: known?.clubId ?? club?.id ?? null,
      club_name: type === "club" ? known?.name ?? cleanName : null,
      asociacion_name: type === "asociacion" ? known?.name ?? cleanName : asociacion.trim() || known?.asociacion || null,
      estado_name: type === "estado" ? known?.name ?? cleanName : estado.trim() || known?.estado || null,
    });
    setBusy(false);
    if (error) { toast.error(error.code === "23505" ? "Ese código ya está registrado para ese nivel." : error.message); return; }
    setCode("");
    await refresh();
    toast.success(known ? `Código ${cleanCode} añadido a ${known.name}.` : "Entidad añadida.");
  }

  async function removeCode(entityName: string, entityType: string, alias: string) {
    const row = data?.rows.find((r) => !r.is_global && r.entity_type === entityType && r.entity_name === entityName && r.hytek_code.toUpperCase() === alias);
    if (!row) return;
    const { error } = await supabase.from("entity_mappings").delete().eq("id", row.id);
    if (error) { toast.error(error.message); return; }
    await refresh();
  }

  return (
    <section className="rounded-lg border bg-card p-4 space-y-4">
      <div>
        <h2 className="text-xl font-bold">Clubes, asociaciones y estados</h2>
        <p className="text-sm text-muted-foreground">Registra los códigos con los que tus atletas aparecen en los archivos de resultados. Varios códigos pueden pertenecer a la misma entidad (por ejemplo LAR y LARA).</p>
      </div>
      {isError && <p className="text-sm text-destructive">No se pudo cargar el catálogo.</p>}
      {isLoading ? <LoaderCircle className="animate-spin text-muted-foreground" /> : (
        <div className="grid gap-3 md:grid-cols-3">
          {(["club", "asociacion", "estado"] as const).map((level) => (
            <div key={level} className="rounded-md border p-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{TYPE_LABEL[level]}</h3>
              <ul className="space-y-2">
                {entities.filter((x) => x.type === level).map((x) => (
                  <li key={x.name} className="text-sm">
                    <div className="font-medium">{x.name}</div>
                    {level !== "estado" && (x.asociacion || x.estado) && <div className="text-xs text-muted-foreground">{[level === "club" ? x.asociacion : null, x.estado].filter(Boolean).join(" → ")}</div>}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {x.codes.map((c) => {
                        const own = data?.rows.some((r) => !r.is_global && r.entity_type === level && r.entity_name === x.name && r.hytek_code.toUpperCase() === c);
                        return (
                          <Badge key={c} variant="secondary" className="gap-1 font-mono text-[11px]">
                            {c}
                            {own && <button type="button" aria-label={`Quitar código ${c}`} onClick={() => removeCode(x.name, level, c)}><X className="h-3 w-3" /></button>}
                          </Badge>
                        );
                      })}
                    </div>
                  </li>
                ))}
                {!entities.some((x) => x.type === level) && <li className="text-xs text-muted-foreground">Sin registros.</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
        <div className="grid gap-1.5">
          <Label>Nivel</Label>
          <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
            <SelectTrigger aria-label="Nivel de la entidad"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="club">Club</SelectItem>
              <SelectItem value="asociacion">Asociación</SelectItem>
              <SelectItem value="estado">Estado</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5 lg:col-span-2">
          <Label htmlFor="entity-name">Nombre</Label>
          <Input id="entity-name" list="entity-name-list" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la entidad" />
          <datalist id="entity-name-list">
            {entities.filter((x) => x.type === type).map((x) => <option key={x.name} value={x.name} />)}
            {type === "club" && data?.clubs.map((c) => <option key={c.id} value={c.full_name || c.name} />)}
          </datalist>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="entity-code">Código</Label>
          <Input id="entity-code" value={code} maxLength={8} className="uppercase font-mono" onChange={(e) => setCode(e.target.value)} placeholder="JSW" />
        </div>
        {type === "club" && <div className="grid gap-1.5"><Label htmlFor="entity-aso">Asociación</Label><Input id="entity-aso" value={asociacion} maxLength={80} onChange={(e) => setAsociacion(e.target.value)} /></div>}
        {type !== "estado" && <div className="grid gap-1.5"><Label htmlFor="entity-est">Estado</Label><Input id="entity-est" value={estado} maxLength={80} onChange={(e) => setEstado(e.target.value)} /></div>}
        <Button type="submit" disabled={busy} className="lg:col-start-6">{busy ? <LoaderCircle className="animate-spin" /> : <Plus />}Añadir</Button>
      </form>
    </section>
  );
}
