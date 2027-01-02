import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { canDeleteAthletesOrResults } from "@/lib/tenant-rbac";

export function DeleteAthlete({ id, name, onDeleted }: { id: string; name: string; onDeleted?: () => void }) {
  const { role } = useAuthClub();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  if (role && !canDeleteAthletesOrResults(role)) return null;
  return <AlertDialog open={open} onOpenChange={setOpen}>
    <Button size="icon" variant="ghost" title="Eliminar atleta" aria-label={`Eliminar ${name}`} onClick={() => setOpen(true)}><Trash2 className="size-4 text-destructive" /></Button>
    <AlertDialogContent className="w-[calc(100%-2rem)] rounded-lg"><AlertDialogHeader><AlertDialogTitle>¿Eliminar a {name}?</AlertDialogTitle><AlertDialogDescription>Se eliminarán permanentemente su perfil deportivo, resultados y parciales. Esta acción no se puede deshacer. Su ficha en Mi club, si existe, se conserva por separado.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter>
      <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel><Button variant="destructive" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const hasRpc = typeof (supabase as { rpc?: unknown }).rpc === "function";
          let usedFallback = !hasRpc;
          if (hasRpc) {
            const rpcRes = await supabase.rpc("forget_athlete_permanently" as never, { p_athlete_id: id } as never);
            if (rpcRes.error) {
              const missingFn =
                rpcRes.error.code === "42883" ||
                rpcRes.error.code === "PGRST202" ||
                /does not exist|not found/i.test(rpcRes.error.message);
              if (!missingFn) throw rpcRes.error;
              usedFallback = true;
            }
          }
          if (usedFallback) {
            const r = await supabase.from("athletes").delete().eq("id", id).select("id").single();
            if (r.error) throw r.error;
          }
          setOpen(false);
          onDeleted?.();
          await qc.invalidateQueries();
          toast.success("Atleta y registros asociados eliminados definitivamente.");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "No se pudo eliminar la ficha.");
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Eliminando…" : "Eliminar definitivamente"}</Button>
    </AlertDialogFooter></AlertDialogContent>
  </AlertDialog>;
}