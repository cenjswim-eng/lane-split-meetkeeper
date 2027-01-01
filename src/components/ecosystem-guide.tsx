import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Building2,
  Upload,
  ClipboardList,
  Trophy,
  Timer,
  ArrowRight,
  Sparkles,
  HelpCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const workflowSteps = [
  {
    num: "1",
    title: "Tu Club y Plantilla",
    icon: Building2,
    badge: "Base de Datos",
    desc: "Crea tu club y registra a tus nadadores con sus fechas de nacimiento, sexo y cédula. Exporta la plantilla directamente a Meet Manager (.CL2 / .HY3).",
    action: { label: "Ir a Mi Club", to: "/clubs" },
    tag: "Team Manager / Meet Manager",
  },
  {
    num: "2",
    title: "Importar Convocatoria",
    icon: Upload,
    badge: "Pre-torneo",
    desc: "Sube las pruebas oficiales del torneo desde archivos de eventos (.EV3 / .HYV) o PDF para configurar distancias, estilos y categorías de edad.",
    action: { label: "Importar Pruebas", to: "/import" },
    tag: "Archivos EV3 / HYV",
  },
  {
    num: "3",
    title: "Inscripciones y Relevos",
    icon: ClipboardList,
    badge: "Inscripción",
    desc: "Inscribe atletas asociando automáticamente sus mejores marcas personales (PB) de los últimos 9 meses y arma relevos. Exporta el archivo .SD3 listo.",
    action: { label: "Nueva Inscripción", to: "/entries" },
    tag: "Exportación SDIF .SD3",
  },
  {
    num: "4",
    title: "Torneo en Vivo y Sembrado",
    icon: Timer,
    badge: "Competencia",
    desc: "Organiza series y carriles con siembra estándar (circular/finales por tiempo) y utiliza el cronómetro multicarril durante el torneo.",
    action: { label: "Organizar Torneo", to: "/seeding" },
    tag: "Consola en Vivo",
  },
  {
    num: "5",
    title: "Rankings y Rendimiento",
    icon: Trophy,
    badge: "Post-torneo",
    desc: "Analiza el rendimiento con puntuaciones World Aquatics (AQUA), verificación de marcas mínimas oficiales y reportes ejecutivos.",
    action: { label: "Ver Rankings AQUA", to: "/rankings" },
    tag: "Puntos AQUA & Mínimas",
  },
];

export function EcosystemGuide() {
  const [open, setOpen] = useState(false);

  return (
    <Card className="border-slate-200/90 bg-white shadow-xs">
      <CardHeader className="cursor-pointer pb-3" onClick={() => setOpen(!open)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-[#E8F3FC] text-[#0057FF]">
              <Sparkles className="size-4.5" />
            </span>
            <div>
              <CardTitle className="text-base font-bold text-[#061A33]">
                Ecosistema Swim Lane Coach
              </CardTitle>
              <CardDescription className="text-xs text-[#475569]">
                Guía práctica de flujo de trabajo: de la plantilla del club a los resultados oficiales
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-[#0057FF]/30 bg-[#E8F3FC]/60 text-xs font-medium text-[#0057FF]">
              Compatible con Meet Manager & Team Manager
            </Badge>
            <Button variant="ghost" size="sm" className="size-8 p-0 text-[#061A33]" aria-label="Alternar guía del ecosistema">
              {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
          </div>
        </div>
      </CardHeader>

      {open && (
        <CardContent className="space-y-5 border-t border-slate-200/70 pt-4">
          <p className="text-xs leading-relaxed text-[#475569]">
            Este sistema está diseñado para integrarse con el ciclo completo de la natación competitiva. Sigue estos 5 pasos para gestionar tu equipo sin escribir datos dos veces:
          </p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {workflowSteps.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.num}
                  className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-[#F8FAFC]/70 p-3.5 transition-all hover:border-[#0057FF]/40 hover:bg-white hover:shadow-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="time flex size-6 items-center justify-center rounded-full bg-[#0057FF] text-[11px] font-bold text-white">
                        {step.num}
                      </span>
                      <span className="time text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
                        {step.badge}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <Icon className="size-4 shrink-0 text-[#0057FF]" />
                      <h4 className="text-xs font-semibold leading-snug text-[#061A33]">{step.title}</h4>
                    </div>

                    <p className="text-[11px] leading-snug text-[#475569]">
                      {step.desc}
                    </p>
                  </div>

                  <div className="mt-3 space-y-2 border-t border-slate-200/80 pt-2">
                    <span className="block truncate text-[10px] font-semibold text-[#0057FF]">
                      {step.tag}
                    </span>
                    <Button asChild size="sm" variant="outline" className="h-8 w-full justify-between border-slate-200 bg-white px-2.5 text-xs text-[#061A33] hover:border-[#0057FF]/40 hover:bg-[#E8F3FC] hover:text-[#0057FF]">
                      <Link to={step.action.to}>
                        <span>{step.action.label}</span>
                        <ArrowRight className="size-3" />
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#0057FF]/15 bg-[#E8F3FC]/55 p-3 text-xs text-[#061A33]">
            <div className="flex items-center gap-2">
              <HelpCircle className="size-4 shrink-0 text-[#0057FF]" />
              <span>
                <strong>¿Archivos Hy-Tek que puedes intercambiar?</strong> Exporta plantillas (.CL2, .HY3), exporta inscripciones (.SD3) e importa resultados oficiales (.HY3, .CL2, .ZIP, Access y PDF).
              </span>
            </div>
            <Button asChild size="sm" variant="ghost" className="h-7 text-xs font-semibold text-[#0057FF] hover:bg-white">
              <Link to="/import">Ir al centro de importación &rarr;</Link>
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
