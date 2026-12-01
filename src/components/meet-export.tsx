import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Download, FileArchive, LoaderCircle, Share2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { canShareFile, downloadFile, shareFile, zipExport } from "@/lib/file-delivery";
import { validateEntrySdif, entryFileFingerprint, type EntryValidation } from '@/lib/hytek/entry-validation';
import { auditAthletesForMeetManagerExport, type HyTekAthleteSheetInput } from '@/lib/hytek-bridge/hytek-athlete-schema';
import { EntryImportConfirmation } from './entry-import-confirmation';
import { PdfPreview } from './pdf-preview';
import { loadReportBrand,brandQuery } from '@/lib/report-brand-data';
import { useSuspenseQuery } from '@tanstack/react-query';
import { brandPdf } from '@/lib/branded-pdf';
import type { ReportBrand } from '@/lib/report-brand';

export type ExportKind = "sd3" | "hy3" | "results" | "entries";

export function MeetExport({ name, prepare, entriesOnly = false, clubId, clubCode, preFlightAthletes }: { name: string; prepare: (kind: ExportKind,brand?:ReportBrand) => Promise<File>; entriesOnly?: boolean; clubId?: string | undefined; clubCode?: string | undefined; preFlightAthletes?: HyTekAthleteSheetInput[] }) {
  const {data:brands}=useSuspenseQuery(brandQuery);
  const [brandClub,setBrandClub]=useState(brands.clubs.length===1?brands.clubs[0]?.id??'neutral':'neutral');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ExportKind>("sd3");
  const [file, setFile] = useState<File | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [packed, setPacked] = useState(false);
  const [validation,setValidation]=useState<EntryValidation|null>(null);
  const [hash,setHash]=useState('');
  const [delivered,setDelivered]=useState(false);
  const selected = packed ? zip : file;
  const shareable = selected ? canShareFile(selected) : false;
  const preFlight = useMemo(
    () => (preFlightAthletes ? auditAthletesForMeetManagerExport(preFlightAthletes, clubCode) : null),
    [preFlightAthletes, clubCode]
  );
  const isMeetManagerFormat = kind === "sd3" || kind === "hy3";
  const blockedByPreFlight = Boolean(entriesOnly && isMeetManagerFormat && preFlight && !preFlight.ready);

  async function generate() {
    if (blockedByPreFlight) {
      toast.error(preFlight?.summaryMessage ?? "Corrige las fichas incompletas antes de exportar.");
      return;
    }
    setBusy(true);
    setFile(null);
    setZip(null);
    setValidation(null);setHash('');setDelivered(false);
    try {
      const brand=(kind==='results'||kind==='entries')?await loadReportBrand(clubId??(brandClub==='neutral'?undefined:brandClub)):undefined;
      const original = await prepare(kind,brand);
      const ready=original.type==='application/pdf'&&brand?await brandPdf(original,brand,name):original;
      if(entriesOnly&&kind==='sd3'){
        const bytes=await ready.arrayBuffer();
        const checked=validateEntrySdif(new TextDecoder('ascii').decode(bytes));
        setValidation(checked);setHash(await entryFileFingerprint(bytes));
        if(checked.errors.length){setFile(ready);return;}
      }
      const shouldZip = kind === "sd3" || (entriesOnly && kind === "hy3");
      const archive = shouldZip ? await zipExport(ready) : null;
      setFile(ready);
      setZip(archive);
      setPacked(shouldZip && !canShareFile(ready));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo preparar el archivo.");
    } finally { setBusy(false); }
  }

  async function share() {
    if (!selected) return;
    setSharing(true);
    try { const result=await shareFile(selected);if(result==='shared')setDelivered(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo compartir. Puedes descargar el archivo."); }
    finally { setSharing(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (!value) { setFile(null); setZip(null);setValidation(null);setHash('');setDelivered(false); } }}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Share2 />{entriesOnly ? "Exportar para Meet Manager" : "Exportar"}</Button>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
        <DialogHeader>
          <DialogTitle>{entriesOnly ? "Inscripciones para Meet Manager" : "Exportar competencia"}</DialogTitle>
          <DialogDescription className="break-words">{name}</DialogDescription>
        </DialogHeader>
        <Select value={kind} disabled={busy || sharing} onValueChange={(value: ExportKind) => { setKind(value); setFile(null); setZip(null); setPacked(false);setValidation(null);setHash('');setDelivered(false); }}>
          <SelectTrigger aria-label="Formato de exportación"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="sd3">{entriesOnly ? "SD3 · Inscripciones Meet Manager" : "SD3 · Compatible con Hy-Tek"}</SelectItem>
            {entriesOnly && <SelectItem value="hy3">HY3 · Inscripciones Hy-Tek</SelectItem>}
            {!entriesOnly && <SelectItem value="results">PDF · Marcas</SelectItem>}
            <SelectItem value="entries">PDF · Inscripción</SelectItem>
          </SelectContent>
        </Select>
        {entriesOnly && isMeetManagerFormat && preFlight && (
          preFlight.ready ? (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{preFlight.summaryMessage}</span>
            </div>
          ) : (
            <div className="space-y-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{preFlight.summaryMessage}</span>
              </div>
              <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {preFlight.blockers.map((b) => (
                  <li key={b.athleteId || b.fullName} className="flex items-center justify-between gap-2 rounded border bg-background/80 px-2 py-1.5">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{b.fullName}</p>
                      <p className="text-muted-foreground">{[...b.missingFields, ...b.invalidFields].join(" · ")}</p>
                    </div>
                    {b.athleteId && (
                      <Link to="/athletes/$id" params={{ id: b.athleteId }} className="shrink-0 font-semibold text-primary underline">
                        Corregir ficha
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
        {!clubId&&!file&&(kind==='results'||kind==='entries')&&<Select value={brandClub} disabled={busy} onValueChange={setBrandClub}><SelectTrigger aria-label="Marca del PDF"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="neutral">Swim Lane Coach · Neutro</SelectItem>{brands.clubs.map(c=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>}
        {!file ? <Button onClick={generate} disabled={busy || blockedByPreFlight}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}{busy ? "Preparando…" : blockedByPreFlight ? "Corrige fichas incompletas" : "Preparar archivo"}</Button> : <>
          {zip && <div className="flex gap-2">
            <Button className="flex-1" variant={!packed ? "secondary" : "outline"} disabled={sharing} onClick={() => setPacked(false)}>{kind.toUpperCase()}</Button>
            <Button className="flex-1" variant={packed ? "secondary" : "outline"} disabled={sharing} onClick={() => setPacked(true)}><FileArchive />ZIP</Button>
          </div>}
          <p className="break-all text-sm text-muted-foreground">{selected?.name}</p>
          {file.type==='application/pdf'&&<PdfPreview file={file}/>}
          {shareable && <Button onClick={share} disabled={sharing}><Share2 />{sharing ? "Compartiendo…" : "Compartir…"}</Button>}
          <Button variant="outline" disabled={sharing||!!validation?.errors.length} onClick={() => { if (selected) {downloadFile(selected);setDelivered(true);} }}><Download />Descargar archivo</Button>
          {validation&&hash&&<EntryImportConfirmation key={hash} validation={validation} file={file} hash={hash} delivered={delivered}/>}
        </>}
      </DialogContent>
    </Dialog>
  );
}