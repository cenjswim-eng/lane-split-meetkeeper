import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, LayoutDashboard, Waves } from "lucide-react";
import { PublicShell } from "@/components/public-shell";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/marketing-analytics";

export type LandingFaq = {
  question: string;
  answer: string;
};

export function DemoCta() {
  return (
    <section className="mt-12 rounded-lg border border-primary/40 bg-card p-6 sm:p-8" aria-labelledby="demo-cta-heading">
      <h2 id="demo-cta-heading" className="text-2xl font-semibold">Explora Swim Lane Coach antes de solicitar acceso</h2>
      <p className="mt-3 leading-relaxed text-muted-foreground">
        Recorre la demo gratuita con datos ficticios y de solo lectura. No necesitas registrarte ni usar los archivos de tu club.
      </p>
      <Button asChild size="lg" className="mt-6 min-h-12 h-auto max-w-full whitespace-normal px-6 py-3 text-base shadow-none">
        <Link to="/demo" onClick={() => trackEvent("cta_click", { placement: "seo_demo" })}>
          <LayoutDashboard aria-hidden="true" />
          Probar Demo Gratis (Sin Registro)
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}

export function SeoFaqSection({ faqs }: { faqs: readonly LandingFaq[] }) {
  return (
    <section className="mt-12" aria-labelledby="seo-faq-heading">
      <p className="text-sm font-medium text-primary">Preguntas frecuentes</p>
      <h2 id="seo-faq-heading" className="mt-3 text-2xl font-semibold sm:text-3xl">Respuestas para entrenadores y clubes</h2>
      <Accordion type="single" collapsible className="mt-6">
        {faqs.map(({ question, answer }, index) => (
          <AccordionItem key={question} value={`faq-${index}`}>
            <AccordionTrigger className="min-h-12 text-left text-base">{question}</AccordionTrigger>
            <AccordionContent forceMount className="leading-relaxed text-muted-foreground">{answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}

type SeoLandingTemplateProps = {
  eyebrow: string;
  title: string;
  description: string;
  explanation: string;
  faqs: readonly LandingFaq[];
  children?: ReactNode;
};

export function SeoLandingTemplate({ eyebrow, title, description, explanation, faqs, children }: SeoLandingTemplateProps) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <Waves className="size-3.5" aria-hidden="true" />
          {eyebrow}
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{description}</p>
        <p className="mt-8 border-l-2 border-primary pl-5 leading-relaxed text-foreground/90">{explanation}</p>
        {children}
        <SeoFaqSection faqs={faqs} />
        <DemoCta />
      </div>
    </PublicShell>
  );
}
