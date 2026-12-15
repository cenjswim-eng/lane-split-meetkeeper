import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AffiliationFields, type AffiliationValue } from "@/components/affiliation-fields";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";

export function NewAthlete({ clubId }: { clubId?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState("none");
  const [gender, setGender] = useState("none");
  const [attachedStatus, setAttachedStatus] = useState("A");
  const [affiliation, setAffiliation] = useState<AffiliationValue>({ clubId: clubId ?? "", asociacion: "", estado: "" });
  const queryClient = useQueryClient();
  const teams = useQuery({ queryKey: ["athlete-team-options"], enabled: open, queryFn: async () => {
    const { data, error } = await supabase.from("teams").select("id, name").order("name");
    if (error) throw error;
    return data;
  } });
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const first = String(form.get("first") ?? "").trim();
    const last = String(form.get("last") ?? "").trim();
    const middleInitial = String(form.get("middleInitial") ?? "").trim().toUpperCase().slice(0, 1) || null;
    const preferredName = String(form.get("preferredName") ?? "").trim() || null;
    const federationId = String(form.get("federationId") ?? "").trim().replace(/[^A-Za-z0-9]/g, "").slice(0, 14) || null;
    const lscCode = (String(form.get("lscCode") ?? "LA").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2)) || "LA";
    const countryCode = (String(form.get("countryCode") ?? "VEN").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3)) || "VEN";
    if (!first || !last) { toast.error("Indica nombre y apellido."); return; }
    setBusy(true);
    try {
      const baseInsert = {
        first_name: first,
        last_name: last,
        middle_initial: middleInitial,
        preferred_name: preferredName,
        birth_date: String(form.get("birth") ?? "") || null,
        gender: gender === "none" ? null : gender,
        federation_id: federationId,
        is_unattached: attachedStatus === "U",
        team_id: team === "none" ? null : team,
        club_id: clubId ?? (affiliation.clubId || null),
        asociacion_name: affiliation.asociacion.trim() || null,
        estado_name: affiliation.estado.trim() || null,
      };
      let { error } = await supabase.from("athletes").insert({
        ...baseInsert,
        lsc_code: lscCode,
        country_code: countryCode,
        attached_status: attachedStatus,
      } as any);
      if (error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message))) {
        ({ error } = await supabase.from("athletes").insert(baseInsert));
      }
      if (error) throw new Error(error.message);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["dashboard"] }), queryClient.invalidateQueries({ queryKey: ["athletes"] }), queryClient.invalidateQueries({ queryKey: ["coach-data"] })]);
      toast.success("Atleta añadido."); setOpen(false); setTeam("none"); setGender("none"); setAttachedStatus("A");
    } catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo añadir el atleta."); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={() => setOpen(true)}><UserPlus />Nuevo atleta</Button>
    <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
      <DialogHeader><DialogTitle>Nuevo atleta</DialogTitle><DialogDescription>Ficha compatible con Hy-Tek (MM/TM)</DialogDescription></DialogHeader>
      <form onSubmit={save} className="grid gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="athlete-first">Nombre *</Label><Input id="athlete-first" name="first" required maxLength={100} /></div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-last">Apellido *</Label><Input id="athlete-last" name="last" required maxLength={100} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5"><Label htmlFor="athlete-mi">Inicial 2º nom.</Label><Input id="athlete-mi" name="middleInitial" maxLength={1} placeholder="C" /></div>
          <div className="grid gap-1.5 col-span-1 sm:col-span-2"><Label htmlFor="athlete-pref">Nombre preferido</Label><Input id="athlete-pref" name="preferredName" maxLength={40} /></div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="athlete-birth">Fecha de nacimiento *</Label><Input id="athlete-birth" name="birth" type="date" max={new Date().toISOString().slice(0, 10)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-fed">ID Federado / Cédula</Label><Input id="athlete-fed" name="federationId" maxLength={20} placeholder="V12345678" /></div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="grid gap-1.5"><Label htmlFor="athlete-lsc">LSC</Label><Input id="athlete-lsc" name="lscCode" defaultValue="LA" maxLength={2} className="uppercase" /></div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-country">País</Label><Input id="athlete-country" name="countryCode" defaultValue="VEN" maxLength={3} className="uppercase" /></div>
          <div className="grid gap-1.5"><Label>Afiliación</Label><Select value={attachedStatus} onValueChange={setAttachedStatus}><SelectTrigger aria-label="Estado Afiliado"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="A">A (Club)</SelectItem><SelectItem value="U">U (Libre)</SelectItem></SelectContent></Select></div>
        </div>
        <Select value={gender} onValueChange={setGender}><SelectTrigger aria-label="Sexo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sexo sin especificar</SelectItem><SelectItem value="M">Masculino (M)</SelectItem><SelectItem value="F">Femenino (F)</SelectItem></SelectContent></Select>
        <Select value={team} onValueChange={setTeam}><SelectTrigger aria-label="Equipo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sin equipo</SelectItem>{teams.data?.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select>
        <AffiliationFields value={affiliation} onChange={setAffiliation} lockClub={Boolean(clubId)} />
        {teams.isError && <p className="text-sm text-destructive">No se pudieron cargar los equipos.</p>}
        <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}Guardar atleta</Button>
      </form>
    </DialogContent>
  </Dialog>;
}