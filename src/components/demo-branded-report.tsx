import { useState } from 'react';
import { FileText, Download } from 'lucide-react';
import { Button } from './ui/button';
import { PdfPreview } from './pdf-preview';
import { demoAthletes, demoSwims } from '@/lib/demo-data';
import { downloadFile } from '@/lib/file-delivery';
import { toast } from 'sonner';

/** Local fictional report only: this module never imports a database client. */
export function DemoBrandedReport() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true);
    try {
      const [
        { jsPDF },
        { brandedTable, setProfessionalReportTheme, setReportTableBrand },
        { finishReport, reportHeading, reportMetrics },
        { neutralBrand },
      ] = await Promise.all([
        import('jspdf'),
        import('@/lib/report-table-theme'),
        import('@/lib/report-layout'),
        import('@/lib/report-brand'),
      ]);

      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      const brand = {
        ...neutralBrand('Club Horizonte'),
        location: 'Sede Olímpica · Demo',
        motto: 'Datos ficticios · No son marcas oficiales',
        demoMode: true,
      };
      if (ctx) {
        ctx.fillStyle = '#061A33';
        ctx.fillRect(0, 0, 600, 240);
        ctx.fillStyle = '#0057FF';
        ctx.fillRect(0, 0, 18, 240);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 52px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('HORIZONTE', 308, 138);
        brand.logo = canvas.toDataURL('image/png');
      }

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      setReportTableBrand(doc, brand);
      setProfessionalReportTheme(doc);

      const sampleAthletes = demoAthletes.slice(0, 4);
      const sampleRows = sampleAthletes.flatMap((a) =>
        demoSwims(a).map((s) => [
          a.name,
          s.meet.name,
          s.meet.date,
          `${(s.time / 1000).toFixed(2)} s`,
          String(s.points),
        ])
      );

      const headingY = reportHeading(
        doc,
        'Reporte Oficial de Ejemplo · 100m Libre',
        'Temporada demostrativa · Piscina 50m LCM',
        brand
      );
      const startY = reportMetrics(
        doc,
        [
          { label: 'Atletas incluidos', value: String(sampleAthletes.length) },
          { label: 'Registros totales', value: String(sampleRows.length) },
          { label: 'Modalidad', value: '50m LCM' },
        ],
        headingY,
        brand
      );

      brandedTable(doc, {
        startY,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        head: [['Atleta', 'Competencia', 'Fecha', '100 Libre · LCM', 'AQUA']],
        body: sampleRows,
        columnStyles: {
          2: { halign: 'center', cellWidth: 28 },
          3: { halign: 'right', cellWidth: 32, fontStyle: 'bold' },
          4: { halign: 'right', cellWidth: 22, fontStyle: 'bold' },
        },
      });

      finishReport(doc, brand);
      setFile(new File([doc.output('blob')], 'Club_Horizonte_Demo.pdf', { type: 'application/pdf' }));
    } catch {
      toast.error('No se pudo preparar el ejemplo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
          <FileText className="size-5" />
        </span>
        <div>
          <h2 className="text-base font-semibold text-[#061A33]">Club Horizonte · Reporte PDF</h2>
          <p className="text-xs text-[#475569]">Logo corporativo, KPIs y resultados ficticios con pie MODO DEMO</p>
        </div>
      </div>
      {file ? (
        <>
          <PdfPreview file={file} />
          <Button onClick={() => downloadFile(file)}>
            <Download />
            Descargar ejemplo PDF
          </Button>
        </>
      ) : (
        <Button disabled={busy} onClick={() => void prepare()}>
          <FileText />
          {busy ? 'Preparando…' : 'Vista previa del ejemplo PDF'}
        </Button>
      )}
    </section>
  );
}
