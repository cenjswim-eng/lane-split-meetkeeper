import { createFileRoute, Link } from "@tanstack/react-router";
import { publicHead, previewUrl } from "@/lib/public-seo";
import { trackEvent } from "@/lib/marketing-analytics";

function whatsAppUrl(message: string) {
  return `https://wa.me/584128503939?text=${encodeURIComponent(message)}`;
}

const plansWhatsAppUrl = whatsAppUrl(
  "Hola, soy entrenador y quiero solicitar acceso a Swim Lane Coach.\nMi nombre: \nClub: \nPaís: \nQuisiera conocer los planes y pasos para activar mi club."
);

function planWhatsAppUrl(plan: string) {
  return whatsAppUrl(
    `Hola, soy entrenador y me interesa el plan ${plan} de Swim Lane Coach.\nMi nombre: \nClub: \nPaís: \nQuisiera confirmar capacidad de atletas y activación.`
  );
}

const homeTitle = "Swim Lane Coach — Sistema de Cronometraje y Análisis para Natación";
const homeDescription =
  "Instrumento técnico para entrenadores y clubes: ingesta directa HY3/SD3/ZIP, parciales tabulares, puntos AQUA, zonas Z1-Z5, control RLS multiclub y reportes PDF.";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  head: () => ({
    ...publicHead("/", homeTitle, homeDescription),
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": "https://swimlanecoach.app/#organization",
              name: "Swim Lane Coach",
              url: "https://swimlanecoach.app",
            },
            {
              "@type": "SoftwareApplication",
              name: "Swim Lane Coach",
              url: "https://swimlanecoach.app",
              applicationCategory: "SportsApplication",
              operatingSystem: "Web",
              description: homeDescription,
              publisher: { "@id": "https://swimlanecoach.app/#organization" },
              screenshot: previewUrl,
            },
          ],
        }),
      },
    ],
  }),
  component: Index,
});

const TELEMETRY_SPLITS = [
  { dist: "25m", split: "11.84", lap: "11.84", pace100: "47.36", note: "SALIDA RT +0.63" },
  { dist: "50m", split: "24.82", lap: "12.98", pace100: "49.64", note: "VIRAJE 1" },
  { dist: "75m", split: "38.19", lap: "13.37", pace100: "50.92", note: "TRAMO 3" },
  { dist: "100m", split: "51.94", lap: "13.75", pace100: "51.94", note: "PB // Δ -0.64s", pb: true },
];

const TELEMETRY_ZONES = [
  { zone: "Z1", label: "REC", range: "1:24.0", active: false },
  { zone: "Z2", label: "AER", range: "1:15.2", active: false },
  { zone: "Z3", label: "UMB", range: "1:06.8", active: false },
  { zone: "Z4", label: "VO2", range: "0:59.4", active: false },
  { zone: "Z5", label: "VEL", range: "0:51.9", active: true },
];

const TECHNICAL_SPECS = [
  {
    code: "HY3 / SD3 / ZIP",
    title: "Ingesta y exportación directa",
    detail: "Lectura Windows-1252 con validación estructural, checksums de 130 caracteres y deduplicación por ID federado.",
  },
  {
    code: "RLS",
    title: "Aislamiento multiclub",
    detail: "Row Level Security en PostgreSQL por club_id. Cero mezcla de registros entre delegaciones o clubes vecinos.",
  },
  {
    code: "Z1–Z5",
    title: "Zonas de ritmo y parciales",
    detail: "Cálculo automático de cadencia, parciales acumulados vs. tramo y puntuación oficial World Aquatics (AQUA).",
  },
  {
    code: "PDF",
    title: "Reportes de competencia",
    detail: "Fichas individuales, control de asistencia en borde de piscina y listados de inscripción listos para imprimir.",
  },
];

const IMPORT_FLOW_STEPS = [
  {
    step: "01",
    title: "Ingesta de paquete Hy-Tek (.HY3 / .SD3 / .CL2 / .ZIP)",
    detail: "Validación automática de cabecera A1/A0, longitud fija, codificación de tildes y límite anti-corrupción antes de escribir en base.",
  },
  {
    step: "02",
    title: "Cruce de identidad y cálculo federativo",
    detail: "Emparejamiento en cascada por ID federado, fecha de nacimiento y nombre normalizado, preservando el club de origen en torneos estadales.",
  },
  {
    step: "03",
    title: "Salida analítica e inscripciones verificadas",
    detail: "Actualización inmediata de marcas personales, distancia a mínima nacional por edad al 31/12 y exportación .SD3/.HY3 validada.",
  },
];

const PARSED_RESULTS_SAMPLE = [
  { event: "#04 100m Libre", athlete: "Mendoza, Carlos", club: "JSWIM", mark: "51.94", delta: "-0.64s", aqua: "742", qualified: true },
  { event: "#07 200m Pecho", athlete: "Rivas, Valeria", club: "JSWIM", mark: "2:41.18", delta: "-1.12s", aqua: "658", qualified: true },
  { event: "#12 400m Libre", athlete: "Bracho, Mateo", club: "LAR", mark: "4:18.45", delta: "-0.38s", aqua: "689", qualified: true },
  { event: "#18 50m Mariposa", athlete: "Silva, Camila", club: "JSWIM", mark: "29.84", delta: "+0.11s", aqua: "612", qualified: false },
  { event: "#22 200m Comb.", athlete: "Navas, Andrés", club: "ADAEL", mark: "2:19.02", delta: "-0.95s", aqua: "674", qualified: true },
];

const RBAC_MATRIX = [
  {
    capability: "Lectura de atletas, tiempos y parciales del club",
    superadmin: "GLOBAL",
    clubAdmin: "CLUB",
    coach: "CLUB",
    viewer: "CLUB",
  },
  {
    capability: "Registro de asistencia en borde de piscina y eventos",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "OPERATIVO",
    viewer: "BLOQUEADO",
  },
  {
    capability: "Importación .ZIP / .HY3 y resolución de conflictos",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
  {
    capability: "Configuración de club, logo y borrado histórico",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
  {
    capability: "Gestión de planes, cuotas y suspensión de acceso",
    superadmin: "EXCLUSIVO",
    clubAdmin: "SOLO LECTURA",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
];

function Index() {
  return (
    <div className="swiss-landing min-h-screen selection:bg-[#FF4D00] selection:text-[#111111]">
      {/* HEADER MINIMALISTA */}
      <header className="sticky top-0 z-30 border-b swiss-rule bg-[#F7F7F4]">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-12">
          <a href="#inicio" className="flex items-center gap-2.5 text-[#111111] no-underline">
            <span className="inline-block size-2.5 bg-[#FF4D00]" aria-hidden="true" />
            <span className="text-sm font-bold tracking-[-0.02em] uppercase sm:text-base">
              Swim Lane Coach
            </span>
            <span className="swiss-mono hidden border border-[rgba(17,17,17,0.2)] px-1.5 py-0.5 text-[10px] font-medium text-[#555550] sm:inline-block">
              SYS.03
            </span>
          </a>

          <nav aria-label="Navegación principal" className="hidden items-center gap-8 md:flex">
            <a
              href="#flujo"
              className="swiss-mono text-xs uppercase tracking-[0.06em] text-[#555550] hover:text-[#111111]"
            >
              Flujo Hy-Tek
            </a>
            <a
              href="#arquitectura"
              className="swiss-mono text-xs uppercase tracking-[0.06em] text-[#555550] hover:text-[#111111]"
            >
              Arquitectura RLS
            </a>
            <a
              href="#planes"
              className="swiss-mono text-xs uppercase tracking-[0.06em] text-[#555550] hover:text-[#111111]"
            >
              Planes
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/dashboard"
              className="swiss-btn-secondary swiss-mono inline-flex h-9 items-center px-3.5 text-xs font-medium uppercase tracking-[0.04em]"
            >
              Acceder
            </Link>
            <Link
              to="/demo"
              onClick={() => trackEvent("cta_click", { placement: "home_demo_nav" })}
              className="swiss-btn-primary swiss-mono inline-flex h-9 items-center px-3.5 text-xs font-semibold uppercase tracking-[0.04em]"
            >
              Ver Demo
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* HERO ASIMÉTRICO 60/40 */}
        <section id="inicio" className="border-b swiss-rule">
          <div className="mx-auto grid max-w-[1360px] lg:grid-cols-12">
            {/* COLUMNA IZQUIERDA (60% -> 7/12) */}
            <div className="flex flex-col justify-between px-5 py-12 sm:px-8 sm:py-16 lg:col-span-7 lg:border-r lg:swiss-rule lg:px-12 lg:py-20">
              <div>
                <p className="swiss-mono inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#555550]">
                  <span className="inline-block size-2 bg-[#FF4D00]" aria-hidden="true" />
                  SISTEMA DE ANÁLISIS COMPETITIVO · HY-TEK / SDIF / AQUA
                </p>

                <h1 className="mt-6 max-w-2xl text-4xl font-bold leading-[0.98] text-[#111111] sm:text-5xl lg:text-[62px]">
                  Cronometraje, parciales y control técnico para clubes de natación.
                </h1>

                <p className="mt-6 max-w-xl text-base leading-relaxed text-[#555550] sm:text-lg">
                  Importa resultados .HY3, .SD3, .CL2 y .ZIP; calcula puntos AQUA, zonas de ritmo y marcas mínimas sin hojas de cálculo dispersas.
                </p>

                <div className="mt-9 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                  <Link
                    to="/demo"
                    onClick={() => trackEvent("cta_click", { placement: "home_demo" })}
                    className="swiss-btn-primary swiss-mono inline-flex min-h-12 items-center justify-center px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em]"
                  >
                    Abrir Demo Interactiva
                  </Link>
                  <a
                    href={plansWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent("cta_click", { placement: "home_whatsapp_hero" })}
                    className="swiss-btn-secondary swiss-mono inline-flex min-h-12 items-center justify-center px-6 py-3 text-xs font-medium uppercase tracking-[0.06em]"
                  >
                    Solicitar Acceso
                  </a>
                </div>
              </div>

              <div className="mt-12 grid grid-cols-2 gap-4 border-t swiss-rule pt-6 sm:grid-cols-3">
                <div>
                  <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                    FORMATO DE INTERCAMBIO
                  </span>
                  <span className="swiss-mono mt-1 block text-xs font-semibold text-[#111111]">
                    HY3 · SD3 · CL2 · MDB · ZIP
                  </span>
                </div>
                <div>
                  <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                    EDAD FEDERATIVA
                  </span>
                  <span className="swiss-mono mt-1 block text-xs font-semibold text-[#111111]">
                    CORTE 31-DIC / AGE-UP
                  </span>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                    ACCESO DEMO
                  </span>
                  <span className="swiss-mono mt-1 block text-xs font-semibold text-[#111111]">
                    INMEDIATO · SIN REGISTRO
                  </span>
                </div>
              </div>
            </div>

            {/* COLUMNA DERECHA (40% -> 5/12): TABLERO DE TELEMETRÍA REAL */}
            <div className="swiss-surface flex flex-col justify-between border-t swiss-rule px-5 py-10 sm:px-8 lg:col-span-5 lg:border-t-0 lg:px-10 lg:py-12">
              <div className="border border-[#111111] bg-[#F7F7F4]">
                {/* Cabecera técnica de hoja oficial */}
                <div className="flex items-center justify-between border-b swiss-rule px-4 py-2.5">
                  <span className="swiss-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                    TELEMETRÍA // CARR. 04
                  </span>
                  <span className="swiss-mono text-[11px] uppercase tracking-[0.06em] text-[#555550]">
                    PISCINA 50M LCM
                  </span>
                </div>

                {/* Prueba y lectura principal */}
                <div className="border-b swiss-rule px-4 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="swiss-mono text-xs font-semibold uppercase text-[#111111]">
                      EV.04 · 100m LIBRE · VAR. 15–16
                    </span>
                    <span className="swiss-mono bg-[#FF4D00] px-1.5 py-0.5 text-[11px] font-semibold text-[#111111]">
                      Δ -0.64s PB
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 border border-[rgba(17,17,17,0.14)]">
                    <div className="border-r swiss-rule p-3">
                      <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                        PARCIAL 50M
                      </span>
                      <span className="swiss-mono mt-1 block text-2xl font-semibold text-[#111111] sm:text-3xl">
                        24.82
                      </span>
                    </div>
                    <div className="p-3">
                      <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                        FINAL 100M
                      </span>
                      <span className="swiss-mono mt-1 block text-2xl font-semibold text-[#111111] sm:text-3xl">
                        51.94
                      </span>
                    </div>
                  </div>

                  <div className="swiss-mono mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555550]">
                    <span>ATLETA: MENDOZA, C. (JSWIM)</span>
                    <span className="font-semibold text-[#111111]">AQUA 742 PTS</span>
                  </div>
                </div>

                {/* Tabla oficial de parciales */}
                <div className="overflow-x-auto border-b swiss-rule">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b swiss-rule bg-[#EFEFEA]">
                        <th className="swiss-mono px-3 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                          DIST
                        </th>
                        <th className="swiss-mono px-3 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                          ACUM
                        </th>
                        <th className="swiss-mono px-3 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                          TRAMO
                        </th>
                        <th className="swiss-mono px-3 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                          RITMO/100
                        </th>
                        <th className="swiss-mono px-3 py-2 text-right text-[10px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                          REF
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y swiss-rule">
                      {TELEMETRY_SPLITS.map((row) => (
                        <tr key={row.dist}>
                          <td className="swiss-mono px-3 py-2 text-xs font-semibold text-[#111111]">
                            {row.dist}
                          </td>
                          <td className="swiss-mono px-3 py-2 text-xs font-medium text-[#111111]">
                            {row.split}
                          </td>
                          <td className="swiss-mono px-3 py-2 text-xs text-[#555550]">
                            ({row.lap})
                          </td>
                          <td className="swiss-mono px-3 py-2 text-xs text-[#555550]">
                            {row.pace100}
                          </td>
                          <td className="swiss-mono px-3 py-2 text-right text-[10px] font-medium text-[#111111]">
                            {row.pb ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <span className="inline-block size-1.5 bg-[#FF4D00]" aria-hidden="true" />
                                {row.note}
                              </span>
                            ) : (
                              <span className="text-[#555550]">{row.note}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Banda de Zonas Z1-Z5 */}
                <div className="p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="swiss-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                      ZONAS DE ENTRENAMIENTO / BASE 100M
                    </span>
                    <span className="swiss-mono text-[10px] text-[#555550]">
                      MÍNIMA NAC: CUMPLIDA
                    </span>
                  </div>
                  <div className="grid grid-cols-5 border border-[rgba(17,17,17,0.14)]">
                    {TELEMETRY_ZONES.map((z, idx) => (
                      <div
                        key={z.zone}
                        className={`p-2 ${idx < TELEMETRY_ZONES.length - 1 ? "border-r swiss-rule" : ""} ${
                          z.active ? "bg-[#EFEFEA]" : "bg-[#F7F7F4]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="swiss-mono text-[10px] font-semibold text-[#111111]">
                            {z.zone}
                          </span>
                          {z.active && <span className="inline-block size-1.5 bg-[#FF4D00]" aria-hidden="true" />}
                        </div>
                        <span className="swiss-mono mt-0.5 block text-[10px] text-[#555550]">
                          {z.label}
                        </span>
                        <span className="swiss-mono mt-1 block text-[11px] font-semibold text-[#111111]">
                          {z.range}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <p className="swiss-mono mt-4 text-[11px] uppercase tracking-[0.05em] text-[#555550]">
                REGISTRO DE EJEMPLO · PARCIALES DESGLOSADOS EN MILISEGUNDOS Y BASE TABULAR
              </p>
            </div>
          </div>
        </section>

        {/* BANDA DE ESPECIFICACIONES TÉCNICAS */}
        <section aria-label="Especificaciones técnicas del sistema" className="border-b swiss-rule bg-[#EFEFEA]">
          <div className="mx-auto grid max-w-[1360px] divide-y swiss-rule sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {TECHNICAL_SPECS.map((spec, idx) => (
              <div
                key={spec.code}
                className={`px-5 py-7 sm:px-8 ${idx < 2 ? "sm:border-b lg:border-b-0 swiss-rule" : ""} ${
                  idx % 2 === 0 ? "sm:border-r lg:border-r-0 swiss-rule" : ""
                }`}
              >
                <p className="swiss-mono text-sm font-semibold tracking-[0.04em] text-[#111111]">
                  {spec.code}
                </p>
                <h2 className="mt-2 text-base font-semibold tracking-[-0.02em] text-[#111111]">
                  {spec.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#555550]">{spec.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* SECCIÓN 1 (SPLIT 40/60): DE ARCHIVO HY-TEK A ANÁLISIS EN SEGUNDOS */}
        <section id="flujo" className="border-b swiss-rule">
          <div className="mx-auto grid max-w-[1360px] lg:grid-cols-12">
            {/* 40% (5/12): FLUJO EN 3 PASOS NUMERADOS */}
            <div className="px-5 py-14 sm:px-8 lg:col-span-5 lg:border-r lg:swiss-rule lg:px-12 lg:py-20">
              <p className="swiss-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                01 // PROCESAMIENTO DE ARCHIVOS
              </p>
              <h2 className="mt-3 text-3xl font-bold leading-[1.05] text-[#111111] sm:text-4xl">
                De archivo Hy-Tek a análisis en segundos.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#555550] sm:text-base">
                Sin captura manual de tiempos ni duplicación de perfiles cuando un nadador compite por su club, asociación o estado.
              </p>

              <ol className="mt-10 divide-y swiss-rule border-y swiss-rule">
                {IMPORT_FLOW_STEPS.map((item) => (
                  <li key={item.step} className="grid grid-cols-[44px_1fr] gap-4 py-6">
                    <span className="swiss-mono text-sm font-semibold text-[#111111]">
                      {item.step}
                    </span>
                    <div>
                      <h3 className="text-base font-semibold tracking-[-0.02em] text-[#111111]">
                        {item.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#555550]">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* 60% (7/12): TABLA DE RESULTADOS PARSEADOS */}
            <div className="px-5 py-14 sm:px-8 lg:col-span-7 lg:px-12 lg:py-20">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b swiss-rule pb-4">
                <div>
                  <span className="swiss-mono block text-[10px] uppercase tracking-[0.08em] text-[#555550]">
                    SALIDA DEL PARSER · COMPETENCIA ESTADAL LCM
                  </span>
                  <h3 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-[#111111]">
                    Tabla de resultados normalizados y marcas mínimas
                  </h3>
                </div>
                <span className="swiss-mono border border-[rgba(17,17,17,0.2)] px-2 py-1 text-[11px] font-medium text-[#111111]">
                  5 REGISTROS · DEDUP OK
                </span>
              </div>

              <div className="mt-6 overflow-x-auto border swiss-rule">
                <table className="w-full min-w-[600px] border-collapse text-left">
                  <thead>
                    <tr className="border-b swiss-rule bg-[#EFEFEA]">
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Prueba
                      </th>
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Atleta
                      </th>
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Rep.
                      </th>
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Tiempo
                      </th>
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Mejora
                      </th>
                      <th className="swiss-mono px-4 py-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        AQUA
                      </th>
                      <th className="swiss-mono px-4 py-3 text-right text-[11px] font-medium uppercase tracking-[0.06em] text-[#555550]">
                        Clasificación
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y swiss-rule">
                    {PARSED_RESULTS_SAMPLE.map((row) => (
                      <tr key={`${row.event}-${row.athlete}`} className="hover:bg-[#EFEFEA]/60">
                        <td className="swiss-mono px-4 py-3.5 text-xs font-medium text-[#111111]">
                          {row.event}
                        </td>
                        <td className="px-4 py-3.5 text-sm font-medium text-[#111111]">
                          {row.athlete}
                        </td>
                        <td className="swiss-mono px-4 py-3.5 text-xs text-[#555550]">
                          {row.club}
                        </td>
                        <td className="swiss-mono px-4 py-3.5 text-xs font-semibold text-[#111111]">
                          {row.mark}
                        </td>
                        <td className="swiss-mono px-4 py-3.5 text-xs text-[#111111]">
                          {row.delta}
                        </td>
                        <td className="swiss-mono px-4 py-3.5 text-xs text-[#555550]">
                          {row.aqua}
                        </td>
                        <td className="swiss-mono px-4 py-3.5 text-right text-[11px]">
                          {row.qualified ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#111111]">
                              <span className="inline-block size-2 bg-[#FF4D00]" aria-hidden="true" />
                              MÍNIMA
                            </span>
                          ) : (
                            <span className="text-[#555550]">EN RANGO</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-8 grid gap-6 border-t swiss-rule pt-6 sm:grid-cols-2">
                <div>
                  <span className="swiss-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                    EXPORTACIÓN HY-TEK VERIFICADA
                  </span>
                  <p className="mt-2 text-sm leading-relaxed text-[#555550]">
                    Pre-flight automático antes de descargar: verifica códigos de equipo de hasta 5 caracteres, sanitiza acentos/eñes y valida checksums HY3 y líneas SD3 de 160 caracteres.
                  </p>
                </div>
                <div className="flex flex-col justify-between gap-4 sm:items-end">
                  <div className="sm:text-right">
                    <span className="swiss-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                      TRAZABILIDAD DE CLUB BASE
                    </span>
                    <p className="mt-2 text-sm text-[#555550]">
                      Los resultados bajo <span className="swiss-mono text-xs text-[#111111]">ADAEL / LAR</span> quedan vinculados al historial del atleta sin alterar su club de origen.
                    </p>
                  </div>
                  <Link
                    to="/demo"
                    className="swiss-btn-secondary swiss-mono inline-flex h-10 items-center px-4 text-xs font-medium uppercase tracking-[0.05em]"
                  >
                    Inspeccionar Demo en Vivo
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECCIÓN 2 (EDITORIAL / FULL-WIDTH): CONTROL MULTICLUB Y ROLES */}
        <section id="arquitectura" className="border-b swiss-rule bg-[#EFEFEA]">
          <div className="mx-auto max-w-[1360px] px-5 py-16 sm:px-8 lg:px-12 lg:py-20">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-7">
                <p className="swiss-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                  02 // ARQUITECTURA MULTICLUB Y PERMISOS (RBAC + RLS)
                </p>
                <h2 className="mt-3 text-3xl font-bold leading-[1.05] text-[#111111] sm:text-4xl">
                  Control estricto por rol y aislamiento de base de datos.
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-[#555550] lg:col-span-5">
                Cada tabla operativa aplica políticas Row Level Security vinculadas a <span className="swiss-mono text-xs text-[#111111]">club_id</span> y buckets privados mediante URLs firmadas temporales.
              </p>
            </div>

            <div className="mt-10 overflow-x-auto border swiss-rule bg-[#F7F7F4]">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead>
                  <tr className="border-b swiss-rule bg-[#EFEFEA]">
                    <th className="swiss-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                      Capacidad / Módulo
                    </th>
                    <th className="swiss-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                      Superadmin
                    </th>
                    <th className="swiss-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                      Club Admin
                    </th>
                    <th className="swiss-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                      Coach
                    </th>
                    <th className="swiss-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#111111]">
                      Viewer
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y swiss-rule">
                  {RBAC_MATRIX.map((row) => (
                    <tr key={row.capability}>
                      <td className="px-4 py-4 text-sm font-medium text-[#111111]">
                        {row.capability}
                      </td>
                      {[row.superadmin, row.clubAdmin, row.coach, row.viewer].map((cell, index) => (
                        <td key={`${row.capability}-${index}`} className="swiss-mono px-4 py-4 text-xs">
                          <span
                            className={
                              cell === "BLOQUEADO"
                                ? "text-[#555550]"
                                : "font-semibold text-[#111111]"
                            }
                          >
                            {cell === "EXCLUSIVO" || cell === "COMPLETO" ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block size-1.5 bg-[#FF4D00]" aria-hidden="true" />
                                {cell}
                              </span>
                            ) : (
                              cell
                            )}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* SUB-FILA DE PLANES COMERCIALES EN LÍNEA */}
            <div id="planes" className="mt-14 border-t swiss-rule pt-12">
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <span className="swiss-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#555550]">
                    LICENCIAMIENTO POR CLUB
                  </span>
                  <h3 className="mt-2 text-2xl font-bold tracking-[-0.02em] text-[#111111]">
                    Activación directa según tamaño de plantilla
                  </h3>
                </div>
                <span className="swiss-mono text-xs text-[#555550]">
                  SUSPENSIÓN SIN PÉRDIDA DE HISTORIAL · SOPORTE POR WHATSAPP
                </span>
              </div>

              <div className="mt-8 grid border swiss-rule bg-[#F7F7F4] md:grid-cols-2 md:divide-x">
                <div className="flex flex-col justify-between border-b swiss-rule p-6 sm:p-8 md:border-b-0">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="swiss-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#111111]">
                        PLAN 01 // ENTRENADOR
                      </span>
                      <span className="swiss-mono text-xs text-[#555550]">1 CUENTA TÉCNICA</span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-[#555550]">
                      Control de marcas, progresión por prueba, cálculo de puntos AQUA, metas mínimas por categoría y exportación PDF/Excel.
                    </p>
                  </div>
                  <div className="mt-6">
                    <a
                      href={planWhatsAppUrl("Entrenador")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="swiss-btn-secondary swiss-mono inline-flex h-10 items-center px-4 text-xs font-medium uppercase tracking-[0.05em]"
                    >
                      Consultar Plan Entrenador
                    </a>
                  </div>
                </div>

                <div className="flex flex-col justify-between p-6 sm:p-8">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="swiss-mono inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[#111111]">
                        <span className="inline-block size-2 bg-[#FF4D00]" aria-hidden="true" />
                        PLAN 02 // CLUB MULTICATEGORÍA
                      </span>
                      <span className="swiss-mono text-xs font-semibold text-[#111111]">MULTIUSUARIO RLS</span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-[#555550]">
                      Incluye asistencia en piscina, constructor de inscripciones y relevos Hy-Tek (.HY3/.ZIP), documentos privados del club y rankings por asociación o estado.
                    </p>
                  </div>
                  <div className="mt-6">
                    <a
                      href={planWhatsAppUrl("Club")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="swiss-btn-primary swiss-mono inline-flex h-10 items-center px-4 text-xs font-semibold uppercase tracking-[0.05em]"
                    >
                      Activar Plan Club
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECCIÓN 3 (CIERRE DE ALTO CONTRASTE #111111) */}
        <section className="bg-[#111111] text-[#F7F7F4]">
          <div className="mx-auto max-w-[1360px] px-5 py-16 sm:px-8 lg:px-12 lg:py-24">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-8">
                <p className="swiss-mono inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#F7F7F4]/75">
                  <span className="inline-block size-2 bg-[#FF4D00]" aria-hidden="true" />
                  ENTORNO DE EVALUACIÓN INMEDIATA
                </p>
                <h2 className="mt-4 max-w-3xl text-3xl font-bold leading-[1.02] tracking-[-0.03em] !text-[#F7F7F4] sm:text-5xl">
                  Inspecciona el flujo completo con datos reales de temporada en <span className="swiss-mono text-[#FF4D00]">/demo</span>.
                </h2>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-[#F7F7F4]/75">
                  Sin registro ni carga inicial: recorre perfiles, asistencia, tabla de tiempos, marcas mínimas y vistas previas PDF en modo lectura.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row lg:col-span-4 lg:flex-col">
                <Link
                  to="/demo"
                  onClick={() => trackEvent("cta_click", { placement: "home_footer_demo" })}
                  className="swiss-btn-primary swiss-mono inline-flex min-h-12 items-center justify-center px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em]"
                >
                  Entrar a Demo Sin Registro
                </Link>
                <Link
                  to="/dashboard"
                  className="swiss-btn-inverse swiss-mono inline-flex min-h-12 items-center justify-center px-6 py-3 text-xs font-medium uppercase tracking-[0.06em]"
                >
                  Acceder a Mi Club
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER MINIMALISTA */}
      <footer className="border-t border-[#111111] bg-[#F7F7F4] text-[#555550]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-5 py-7 sm:px-8 lg:px-12">
          <div className="flex items-center gap-3">
            <span className="inline-block size-2 bg-[#FF4D00]" aria-hidden="true" />
            <span className="swiss-mono text-xs font-semibold uppercase text-[#111111]">
              SWIM LANE COACH
            </span>
            <span className="swiss-mono text-xs text-[#555550]">
              · HY-TEK / SDIF / AQUA
            </span>
          </div>

          <nav aria-label="Enlaces de pie de página" className="swiss-mono flex flex-wrap items-center gap-6 text-xs uppercase tracking-[0.04em]">
            <Link to="/funciones" className="hover:text-[#111111]">Funciones</Link>
            <Link to="/calculadora-puntos-aqua" className="hover:text-[#111111]">Calculadora AQUA</Link>
            <Link to="/blog" className="hover:text-[#111111]">Recursos</Link>
            <Link to="/contacto" className="hover:text-[#111111]">Contacto</Link>
            <Link to="/terminos" className="hover:text-[#111111]">Términos</Link>
            <Link to="/privacidad" className="hover:text-[#111111]">Privacidad</Link>
          </nav>

          <p className="swiss-mono text-xs text-[#555550]">© 2026 SWIM LANE COACH</p>
        </div>
      </footer>
    </div>
  );
}
