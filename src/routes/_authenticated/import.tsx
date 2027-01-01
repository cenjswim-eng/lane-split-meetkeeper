import { createFileRoute } from "@tanstack/react-router";
import { UnifiedResultsImportHub } from "@/components/imports/UnifiedResultsImportHub";
import { AthleteDocumentImporter } from "@/components/imports/AthleteDocumentImporter";
import { ResetData } from "@/components/reset-data";
import { ModuleErrorBoundary } from "@/components/ModuleErrorBoundary";

export const Route = createFileRoute("/_authenticated/import")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Centro de Importación — Swim Lane Coach" },
      {
        name: "description",
        content:
          "Sube archivos Hy-Tek (.hy3, .cl2, .sd3, .zip), reportes PDF de Meet Manager, nóminas de atletas o enlaces web ADAEL/FEVEDA y destínalos a tu club.",
      },
      { property: "og:title", content: "Centro de Importación — Swim Lane Coach" },
      {
        property: "og:description",
        content:
          "Importación unificada de resultados, eventos y atletas mediante documentos ZIP o PDF para tu club.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ImportPage,
});

function ImportPage() {
  return (
    <div className="space-y-8">
      <header>
        <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">Interoperabilidad Hy-Tek & FEVEDA</p>
        <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-[#061A33] sm:text-4xl">Centro de importación</h1>
        <p className="mt-1.5 text-sm text-[#475569]">Centraliza la carga de nóminas del club, archivos `.hy3` / `.sd3` / `.zip`, PDF oficiales y enlaces en vivo.</p>
      </header>

      {/* Importador de Atletas desde Documentos (ZIP o PDF) */}
      <section>
        <ModuleErrorBoundary module="hytek-parser" title="Error en importador de nóminas">
          <AthleteDocumentImporter mode="inline" />
        </ModuleErrorBoundary>
      </section>

      {/* Centro Unificado de Importación de Resultados */}
      <ModuleErrorBoundary module="hytek-parser" title="Error en lector/importador Hy-Tek">
        <UnifiedResultsImportHub />
      </ModuleErrorBoundary>

      {/* Sección de Administración y Limpieza de Datos */}
      <section className="rounded-xl border border-red-200/80 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-3">
          <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-destructive">Zona de mantenimiento</p>
          <h2 className="mt-0.5 text-lg font-bold text-[#061A33]">Administración de datos</h2>
        </div>
        <ResetData />
      </section>
    </div>
  );
}
