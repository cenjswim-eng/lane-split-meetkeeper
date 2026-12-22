import { createFileRoute } from "@tanstack/react-router";
import { SeoLandingTemplate, type LandingFaq } from "@/components/SeoLandingTemplate";
import { publicHead } from "@/lib/public-seo";

const title = "Importar archivos Hy-Tek HY3, SD3, CL2 y MDB | Swim Lane Coach";
const description = "Importa resultados e inscripciones de Meet Manager y Team Manager en HY3, SD3, CL2, ZIP y MDB. Revisa los datos y analiza a tus nadadores.";

const faqs: LandingFaq[] = [
  {
    question: "¿Qué archivos de Meet Manager y Team Manager puedo importar?",
    answer: "Puedes trabajar con resultados HY3, SD3, CL2 y ZIP, además de archivos de configuración EV3/HYV y bases Microsoft Access Jet 4.0 (.mdb). La vista previa te permite revisar la información antes de guardarla.",
  },
  {
    question: "¿Swim Lane Coach sustituye Meet Manager?",
    answer: "No. Complementa tu trabajo con seguimiento de atletas, análisis de tiempos, inscripciones y reportes. No es un producto oficial de Hy-Tek y la aceptación de una exportación debe comprobarse en Meet Manager o Team Manager.",
  },
  {
    question: "¿Qué ocurre con los nadadores de otros clubes?",
    answer: "La extracción desde enlaces guarda únicamente los resultados de atletas que ya están registrados en tu club. Al subir archivos, los nadadores nuevos solo se registran cuando llevan el código de tu club.",
  },
  {
    question: "¿Puedo importar mis archivos desde la demo?",
    answer: "No. La demo es gratuita, de solo lectura y utiliza datos ficticios. Para importar documentos reales necesitas una cuenta activa; así los registros de tu club permanecen privados.",
  },
];

export const Route = createFileRoute("/importar-archivos-hytek")({
  staticData: { sitemap: true },
  head: () => ({
    ...publicHead("/importar-archivos-hytek", title, description),
    scripts: [{
      type: "application/ld+json",
      children: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.map(({ question, answer }) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      }),
    }],
  }),
  component: Page,
});

function Page() {
  return (
    <SeoLandingTemplate
      eyebrow="Compatibilidad con Hy-Tek"
      title="Importa archivos Hy-Tek y analiza cada resultado"
      description={description}
      explanation="Centraliza los archivos que ya utilizas en Meet Manager y Team Manager. Swim Lane Coach organiza competencias, tiempos y parciales para que revises la progresión de tus atletas sin volver a copiarla en hojas de cálculo."
      faqs={faqs}
    >
      <div className="mt-10 grid gap-5 sm:grid-cols-3">
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">1. Selecciona</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Sube el archivo original o un ZIP y conserva su formato de trabajo.</p>
        </article>
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">2. Revisa</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Comprueba atletas, pruebas, tiempos y avisos antes de confirmar la importación.</p>
        </article>
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">3. Analiza</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Consulta progresión, puntos AQUA, mínimas y reportes desde los paneles del club.</p>
        </article>
      </div>
    </SeoLandingTemplate>
  );
}
