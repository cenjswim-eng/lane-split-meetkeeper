import { TriangleAlert } from "lucide-react";
import type { RosterDuplicate } from "@/lib/roster-rules";
import type { ExistingAthlete } from "@/lib/roster-duplicates";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";

export function DuplicateAthleteAlert({ duplicate, clubName, busy, onUpdate, onCancel }: {
  duplicate: RosterDuplicate<ExistingAthlete>; clubName?: string | undefined; busy?: boolean; onUpdate: () => void; onCancel: () => void;
}) {
  const a = duplicate.athlete;
  const details = [a.birth_date ? `Nacimiento ${a.birth_date.slice(8, 10)}/${a.birth_date.slice(5, 7)}/${a.birth_date.slice(0, 4)}` : null, a.federation_id ? `ID ${a.federation_id}` : null, clubName ?? null].filter(Boolean).join(" · ");
  return (
    <Alert role="alert" className="border-destructive/50">
      <TriangleAlert className="text-destructive" />
      <AlertTitle>Este atleta ya está registrado</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          {duplicate.reason === "federation_id" ? "Ya hay una ficha con ese ID de federación: " : "Ya hay una ficha con el mismo nombre, apellido y fecha de nacimiento: "}
          <strong>{a.last_name}, {a.first_name}</strong>{details ? ` (${details})` : ""}. No se creó un duplicado.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={onUpdate}>Actualizar ficha existente</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>Revisar los datos</Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
