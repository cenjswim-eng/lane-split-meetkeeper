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
import {
  athleteIdentityError,
  isMinorBirthDate,
  normalizeRosterPersonData,
  PARENTAL_CONSENT_DECLARATION,
  type RosterDuplicate,
} from "@/lib/roster-rules";
import { lookupRosterDuplicate, updateExistingAthlete, type ExistingAthlete } from "@/lib/roster-duplicates";
import { DuplicateAthleteAlert } from "@/components/duplicate-athlete-alert";
import { Checkbox } from "@/components/ui/checkbox";
import { recordParentalConsentBestEffort } from "@/lib/legal";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { useClubSubscription } from "@/hooks/useClubSubscription";
import { QuotaLimitModal } from "@/components/subscription/QuotaLimitModal";

export function NewAthlete({ clubId }: { clubId?: string }) {
  const { club } = useAuthClub();
  const sub = useClubSubscription();
  const [open, setOpen] = useState(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState("none");
  const [gender, setGender] = useState("none");
  const [attachedStatus, setAttachedStatus] = useState("A");
  const [birthDate, setBirthDate] = useState("");
  const [parentalConsent, setParentalConsent] = useState(false);
  const [affiliation, setAffiliation] = useState<AffiliationValue>({ clubId: clubId ?? "", asociacion: "", estado: "" });
  const [dup, setDup] = useState<{ match: RosterDuplicate<ExistingAthlete>; values: { first_name: string; last_name: string; gender: "M" | "F"; birth_date: string; middle_initial: string | null; preferred_name: string | null; federation_id: string | null; parental_consent_confirmed?: boolean; parental_consent_at?: string | null } } | null>(null);
  const isMinor = isMinorBirthDate(birthDate);
  const queryClient = useQueryClient();
  const teams = useQuery({ queryKey: ["athlete-team-options"], enabled: open, queryFn: async () => {
    const { data, error } = await supabase.from("teams").select("id, name").order("name");
    if (error) throw error;
    return data;
  } });
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const norm = normalizeRosterPersonData({
      first_name: String(form.get("first") ?? ""),
      last_name: String(form.get("last") ?? ""),
      middle_initial: String(form.get("middleInitial") ?? ""),
      preferred_name: String(form.get("preferredName") ?? ""),
      federation_id: String(form.get("federationId") ?? ""),
      gender: gender === "none" ? null : gender,
    });
    const first = norm.first_name;
    const last = norm.last_name;
    const middleInitial = norm.middle_initial;
    const preferredName = norm.preferred_name;
    const federationId = norm.federation_id;
    const birth = birthDate || String(form.get("birth") ?? "") || null;
    const lscCode = (String(form.get("lscCode") ?? "LA").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2)) || "LA";
    const countryCode = (String(form.get("countryCode") ?? "VEN").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3)) || "VEN";
    const problem = athleteIdentityError({ first_name: first, last_name: last, gender: gender === "none" ? null : gender, birth_date: birth, federation_id: federationId });
    if (problem || !birth || (gender !== "M" && gender !== "F")) { toast.error(problem ?? "Completa sexo y fecha de nacimiento."); return; }
    if (isMinorBirthDate(birth) && !parentalConsent) {
      toast.error("Confirma la autorización expresa del padre, madre o representante legal para menores de 18 años.");
      return;
    }
    const consentTimestamp = parentalConsent ? new Date().toISOString() : null;
    setBusy(true);
    try {
      const match = await lookupRosterDuplicate({ first_name: first, last_name: last, birth_date: birth, federation_id: federationId });
      if (match) {
        setDup({
          match,
          values: {
            first_name: first,
            last_name: last,
            gender,
            birth_date: birth,
            middle_initial: middleInitial,
            preferred_name: preferredName,
            federation_id: federationId,
            parental_consent_confirmed: parentalConsent,
            parental_consent_at: consentTimestamp,
          },
        });
        return;
      }
      const baseInsert = {
        first_name: first,
        last_name: last,
        middle_initial: middleInitial,
        preferred_name: preferredName,
        birth_date: birth,
        gender,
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
        parental_consent_confirmed: parentalConsent,
        parental_consent_at: consentTimestamp,
      } as any);
      if (error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message))) {
        ({ error } = await supabase.from("athletes").insert(baseInsert));
      }
      if (error) throw new Error(error.message);
      if (isMinorBirthDate(birth) && parentalConsent) {
        void recordParentalConsentBestEffort(clubId ?? (affiliation.clubId || null));
      }
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["dashboard"] }), queryClient.invalidateQueries({ queryKey: ["athletes"] }), queryClient.invalidateQueries({ queryKey: ["coach-data"] })]);
      toast.success("Atleta añadido."); setDup(null); setOpen(false); setTeam("none"); setGender("none"); setAttachedStatus("A"); setBirthDate(""); setParentalConsent(false);
    } catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo añadir el atleta."); }
    finally { setBusy(false); }
  }
  async function updateExisting() {
    if (!dup) return;
    setBusy(true);
    try {
      await updateExistingAthlete(dup.match.athlete.id, dup.values);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["dashboard"] }), queryClient.invalidateQueries({ queryKey: ["athletes"] }), queryClient.invalidateQueries({ queryKey: ["coach-data"] })]);
      toast.success(`Ficha de ${dup.match.athlete.first_name} ${dup.match.athlete.last_name} actualizada.`);
      setDup(null); setOpen(false); setTeam("none"); setGender("none"); setAttachedStatus("A"); setBirthDate(""); setParentalConsent(false);
    } catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo actualizar la ficha."); }
    finally { setBusy(false); }
  }
  return <>
    <Button
      variant="outline"
      disabled={sub.isReadOnly}
      className="h-11 w-full sm:w-auto"
      onClick={() => {
        if (!sub.canAddAthlete) {
          setQuotaModalOpen(true);
          return;
        }
        setDup(null);
        setBirthDate("");
        setParentalConsent(false);
        setOpen(true);
      }}
    >
      <UserPlus />Nuevo atleta
    </Button>
    <QuotaLimitModal
      open={quotaModalOpen}
      onOpenChange={setQuotaModalOpen}
      resourceLabel="atletas"
      currentCount={sub.athletesCount}
      maxLimit={sub.maxAthletes}
      planLabel={sub.planLabel}
      clubName={club?.name}
    />
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setBirthDate("");
          setParentalConsent(false);
        }
      }}
    >
    <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
      <DialogHeader><DialogTitle>Nuevo atleta</DialogTitle><DialogDescription>Ficha compatible con Hy-Tek (MM/TM)</DialogDescription></DialogHeader>
      <form onSubmit={save} className="grid gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="athlete-first">Nombres *</Label><Input id="athlete-first" name="first" required maxLength={20} /></div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-last">Apellidos *</Label><Input id="athlete-last" name="last" required maxLength={20} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5"><Label htmlFor="athlete-mi">Inicial 2º nom.</Label><Input id="athlete-mi" name="middleInitial" maxLength={1} placeholder="C" /></div>
          <div className="grid gap-1.5 col-span-1 sm:col-span-2"><Label htmlFor="athlete-pref">Nombre preferido</Label><Input id="athlete-pref" name="preferredName" maxLength={40} /></div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="athlete-birth">Fecha de nacimiento *</Label>
            <Input
              id="athlete-birth"
              name="birth"
              type="date"
              required
              value={birthDate}
              onChange={(e) => {
                setBirthDate(e.target.value);
                setParentalConsent(false);
              }}
              max={new Date().toISOString().slice(0, 10)}
            />
          </div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-fed">ID Federado / Cédula</Label><Input id="athlete-fed" name="federationId" maxLength={14} placeholder="V12345678" /></div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="grid gap-1.5"><Label htmlFor="athlete-lsc">LSC</Label><Input id="athlete-lsc" name="lscCode" defaultValue="LA" maxLength={2} className="uppercase" /></div>
          <div className="grid gap-1.5"><Label htmlFor="athlete-country">País</Label><Input id="athlete-country" name="countryCode" defaultValue="VEN" maxLength={3} className="uppercase" /></div>
          <div className="grid gap-1.5"><Label>Afiliación</Label><Select value={attachedStatus} onValueChange={setAttachedStatus}><SelectTrigger aria-label="Estado Afiliado"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="A">A (Club)</SelectItem><SelectItem value="U">U (Libre)</SelectItem></SelectContent></Select></div>
        </div>
        <Select value={gender} onValueChange={setGender}><SelectTrigger aria-label="Sexo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Selecciona el sexo *</SelectItem><SelectItem value="M">Masculino (M)</SelectItem><SelectItem value="F">Femenino (F)</SelectItem></SelectContent></Select>
        <Select value={team} onValueChange={setTeam}><SelectTrigger aria-label="Equipo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sin equipo</SelectItem>{teams.data?.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select>
        <AffiliationFields value={affiliation} onChange={setAffiliation} lockClub={Boolean(clubId)} />
        {teams.isError && <p className="text-sm text-destructive">No se pudieron cargar los equipos.</p>}
        {isMinor && (
          <label className="flex items-start gap-2.5 rounded-md border border-amber-300/70 bg-amber-500/12 p-3 text-xs leading-relaxed text-foreground">
            <Checkbox
              checked={parentalConsent}
              disabled={busy}
              onCheckedChange={(v) => setParentalConsent(v === true)}
              aria-label="Autorización expresa del padre, madre o representante legal"
              className="mt-0.5"
            />
            <span>{PARENTAL_CONSENT_DECLARATION}</span>
          </label>
        )}
        {dup && <DuplicateAthleteAlert duplicate={dup.match} busy={busy} onUpdate={() => void updateExisting()} onCancel={() => setDup(null)} />}
        <Button type="submit" disabled={busy || (isMinor && !parentalConsent)}>
          {busy && <LoaderCircle className="animate-spin" />}Guardar atleta
        </Button>
      </form>
    </DialogContent>
  </Dialog></>;
}