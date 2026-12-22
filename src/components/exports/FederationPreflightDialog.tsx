import { AlertCircle, CheckCircle2, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canShareFile, downloadFile, shareFile } from "@/lib/file-delivery";
import type { FederationPreflight } from "@/lib/hytek/federation-package";

export type FederationReview = { summary: FederationPreflight; file: File | null };

/** Resumen previo al envío: totales y estado (listo / por corregir) antes de descargar el .zip. */
export function FederationPreflightDialog({ review, onClose }: { review: FederationReview | null; onClose: () => void }) {
  const summary = review?.summary;
  const file = review?.file ?? null;
  const ready = !!summary?.ready && !!file;
  const stats: [string, number][] = summary
    ? [["Atletas", summary.athletes], ["Pruebas individuales", summary.individualEntries], ["Relevos", summary.relays]]
    : [];
  return (
    <Dialog open={!!review} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Resumen antes de enviar a la federación</DialogTitle>
          <DialogDescription>
            {summary?.kind === "Entries" ? "Inscripciones a competencia" : "Nómina del equipo"} · archivo .zip con un .hy3
          </DialogDescription>
        </DialogHeader>
        {summary && (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-2 text-center">
              {stats.map(([label, value]) => (
                <div key={label} className="rounded-md border p-2">
                  <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                </div>
              ))}
            </dl>
            {ready ? (
              <div role="status" className="flex items-start gap-2 rounded-md border border-success/50 bg-success/10 p-3 text-sm">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
                <div className="min-w-0">
                  <p className="font-semibold">Listo para enviar a la federación</p>
                  <p className="break-all text-xs text-muted-foreground">{file?.name} · {summary.lines} líneas revisadas sin errores</p>
                </div>
              </div>
            ) : (
              <div role="alert" className="space-y-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                <p className="flex items-center gap-2 font-semibold"><AlertCircle className="size-5 shrink-0" />Corrige esto antes de descargar ({summary.problems.length})</p>
                <ul className="max-h-56 list-inside list-disc space-y-1 overflow-y-auto text-xs">
                  {summary.problems.map((p) => <li key={p}>{p}</li>)}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!ready} onClick={() => { if (file) downloadFile(file); }}><Download />Descargar .zip</Button>
              {ready && file && canShareFile(file) && (
                <Button variant="outline" onClick={async () => { try { await shareFile(file); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo compartir."); } }}>
                  <Share2 />Compartir
                </Button>
              )}
              <Button variant="ghost" onClick={onClose}>{ready ? "Cerrar" : "Volver a corregir"}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
