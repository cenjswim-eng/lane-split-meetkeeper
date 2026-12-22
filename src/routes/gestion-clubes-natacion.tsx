import { createFileRoute } from "@tanstack/react-router";
import { SeoLandingTemplate, type LandingFaq } from "@/components/SeoLandingTemplate";
import { publicHead } from "@/lib/public-seo";

const title = "Software para gestión de clubes de natación | Swim Lane Coach";
const description = "Organiza atletas, tiempos, rankings, asistencia, inscripciones y reportes de tu club de natación. Compatible con Meet Manager y Team Manager.";

const faqs: LandingFaq[] = [
  {
    question: "¿Qué información puedo organizar de mi club?",
    answer: "Puedes gestionar el registro de integrantes, atletas, competencias, resultados, parciales, inscripciones, asistencia, marcas mínimas y reportes. Cada cuenta trabaja con sus propios clubes y documentos.",
  },
  {
    question: "¿Cómo se clasifican los atletas por edad?",
    answer: "La categoría se calcula con la edad al 31 de diciembre del año de competencia. Puedes adaptar las categorías a las reglas de tu país y utilizar las mínimas correspondientes a cada temporada y piscina.",
  },
  {
    question: "¿Puedo separar resultados por club, asociación o estado?",
    answer: "Sí. La clasificación conserva la entidad con la que compitió el atleta sin cambiar su club base. El Ranking General también permite filtrar por asociación, edad, sexo, prueba, piscina, temporada y torneo.",
  },
  {
    question: "¿Puedo consultar y compartir reportes desde el teléfono?",
    answer: "Sí. Puedes revisar la información, preparar PDF y archivos compatibles, descargarlos o utilizar el menú de compartir del teléfono cuando esté disponible. Revisa siempre el contenido antes de enviarlo.",
  },
];

export const Route = createFileRoute("/gestion-clubes-natacion")({
  staticData: { sitemap: true },
  head: () => ({
    ...publicHead("/gestion-clubes-natacion", title, description),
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
      eyebrow="Gestión deportiva y administrativa"
      title="Todo tu club de natación en un solo lugar"
      description={description}
      explanation="Swim Lane Coach reúne el trabajo diario del entrenador y la organización del club: desde la ficha de cada integrante hasta la evolución de sus tiempos, las inscripciones y los informes para el equipo técnico."
      faqs={faqs}
    >
      <div className="mt-10 grid gap-5 sm:grid-cols-3">
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">Personas y clubes</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Registro de integrantes, fichas anuales, documentos privados y transferencia de historial.</p>
        </article>
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">Rendimiento</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Mejores marcas, puntos AQUA, mínimas, rankings y evolución por prueba y piscina.</p>
        </article>
        <article className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">Trabajo del entrenador</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Asistencia, zonas de entrenamiento, inscripciones y reportes en PDF o Excel.</p>
        </article>
      </div>
    </SeoLandingTemplate>
  );
}
