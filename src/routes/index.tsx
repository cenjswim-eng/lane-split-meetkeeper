import { createFileRoute, Link } from "@tanstack/react-router";
import { publicHead, previewUrl } from "@/lib/public-seo";
import { trackEvent } from "@/lib/marketing-analytics";
import { LandingReveal } from "@/components/landing-reveal";

function whatsAppUrl(message: string) {
  return `https://wa.me/584128503939?text=${encodeURIComponent(message)}`;
}

const accessWhatsAppUrl = whatsAppUrl(
  "Hola, soy entrenador y quiero solicitar acceso para mi club en Swim Lane Coach.\nMi nombre: \nClub: \nPaís: "
);

const homeTitle = "Swim Lane Coach — Análisis Competitivo y Cronometraje para Natación";
const homeDescription =
  "Software deportivo para entrenadores y clubes de natación: ingesta directa .HY3/.SD3/.ZIP, parciales tabulares, puntos AQUA, zonas Z1-Z5 y arquitectura multiclub.";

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
  { dist: "25m", split: "11.84", lap: "11.84", pace: "47.36", tag: "SALIDA +0.63" },
  { dist: "50m", split: "24.82", lap: "12.98", pace: "49.64", tag: "VIRAJE 1" },
  { dist: "75m", split: "38.19", lap: "13.37", pace: "50.92", tag: "TRAMO 3" },
  { dist: "100m", split: "51.94", lap: "13.75", pace: "51.94", tag: "Δ -0.64s PB", record: true },
];

const TRAINING_ZONES = [
  { zone: "Z1", name: "REC", target: "1:24.0", active: false },
  { zone: "Z2", name: "AER", target: "1:15.2", active: false },
  { zone: "Z3", name: "UMB", target: "1:06.8", active: false },
  { zone: "Z4", name: "VO2", target: "0:59.4", active: false },
  { zone: "Z5", name: "VEL", target: "0:51.9", active: true },
];

const SPEC_ITEMS = [
  {
    code: "HY3 · SD3 · ZIP",
    label: "Importación y exportación oficial",
    detail: "Lectura Windows-1252 con checksums de 130 caracteres y detección anti-duplicados.",
  },
  {
    code: "Z1 – Z5",
    label: "Parciales y zonas de ritmo",
    detail: "Desglose acumulado por tramo, diferencia contra marca mínima y cadencia en piscina 25m/50m.",
  },
  {
    code: "AQUA · 31/12",
    label: "Puntuación y edad federativa",
    detail: "Cálculo automático World Aquatics y edad exacta al cierre de temporada o fecha Age-Up.",
  },
  {
    code: "RLS · MULTICLUB",
    label: "Aislamiento PostgreSQL estricto",
    detail: "Cada club opera aislado por club_id con almacenamiento privado mediante enlaces firmados.",
  },
];

const IMPORT_STEPS = [
  {
    num: "01",
    title: "Carga de archivo .HY3, .SD3, .CL2, .MDB o .ZIP",
    text: "Validación automática de cabecera, longitudes fijas y límites anti-corrupción antes de registrar datos.",
  },
  {
    num: "02",
    title: "Cruce inteligente sin duplicar atletas",
    text: "Coincidencia por ID federado, fecha de nacimiento y nombre normalizado, conservando el club base en selecciones estadales.",
  },
  {
    num: "03",
    title: "Tablas de evolución, inscripciones y PDF",
    text: "Generación directa de listados .SD3/.HY3 validados, control de asistencia en piscina y fichas listas para competencia.",
  },
];

const PARSED_RESULTS = [
  { event: "#04 100m Libre", swimmer: "Mendoza, Carlos", team: "JSWIM", mark: "51.94", diff: "-0.64s", aqua: "742", met: true },
  { event: "#07 200m Pecho", swimmer: "Rivas, Valeria", team: "JSWIM", mark: "2:41.18", diff: "-1.12s", aqua: "658", met: true },
  { event: "#12 400m Libre", swimmer: "Bracho, Mateo", team: "LAR", mark: "4:18.45", diff: "-0.38s", aqua: "689", met: true },
  { event: "#18 50m Mariposa", swimmer: "Silva, Camila", team: "JSWIM", mark: "29.84", diff: "+0.11s", aqua: "612", met: false },
  { event: "#22 200m Comb.", swimmer: "Navas, Andrés", team: "ADAEL", mark: "2:19.02", diff: "-0.95s", aqua: "674", met: true },
];

const ROLE_MATRIX = [
  {
    module: "Atletas, marcas históricas y parciales del club",
    superadmin: "GLOBAL",
    clubAdmin: "CLUB",
    coach: "CLUB",
    viewer: "CLUB",
  },
  {
    module: "Asistencia en borde de piscina e inscripciones de eventos",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "OPERATIVO",
    viewer: "BLOQUEADO",
  },
  {
    module: "Importación .ZIP / .HY3 y resolución de conflictos",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
  {
    module: "Configuración del club, logo privado y borrado de registros",
    superadmin: "COMPLETO",
    clubAdmin: "COMPLETO",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
  {
    module: "Control de planes, cuotas y suspensión con historial intacto",
    superadmin: "EXCLUSIVO",
    clubAdmin: "SOLO LECTURA",
    coach: "BLOQUEADO",
    viewer: "BLOQUEADO",
  },
];

function Index() {
  return (
    <div className="swim-blue-landing min-h-screen bg-[#FFFFFF] text-[#061A33] selection:bg-[#0057FF] selection:text-[#FFFFFF]">
      {/* NAVBAR: Logo izquierda | máx 3 enlaces centro | único botón derecha (Acceder) */}
      <header className="sticky top-0 z-30 border-b border-[rgba(6,26,51,0.12)] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-12">
          <a href="#inicio" className="flex items-center gap-2.5 text-[#061A33] no-underline">
            <span className="inline-block h-4 w-1.5 bg-[#0057FF]" aria-hidden="true" />
            <span className="text-base font-bold tracking-[-0.02em]">
              Swim Lane <span className="text-[#0057FF]">Coach</span>
            </span>
          </a>

          <nav aria-label="Navegación de secciones" className="hidden items-center gap-8 md:flex">
            <a
              href="#telemetria"
              className="text-sm font-medium text-[#475569] transition-colors hover:text-[#061A33]"
            >
              Telemetría
            </a>
            <a
              href="#flujo"
              className="text-sm font-medium text-[#475569] transition-colors hover:text-[#061A33]"
            >
              Importación Hy-Tek
            </a>
            <a
              href="#multiclub"
              className="text-sm font-medium text-[#475569] transition-colors hover:text-[#061A33]"
            >
              Multiclub
            </a>
          </nav>

          <Link
            to="/dashboard"
            className="swim-btn-navy-outline inline-flex h-10 items-center px-5 text-sm font-semibold"
          >
            Acceder
          </Link>
        </div>
      </header>

      <main>
        {/* HERO INMERSIVO CON FOTOGRAFÍA REAL Y TABLERO DE CRONOMETRAJE */}
        <section
          id="inicio"
          className="relative isolate overflow-hidden bg-[#061A33] text-[#FFFFFF]"
        >
          <img
            src="/images/swimmer-butterfly-action.webp"
            alt="Nadador de competencia estilo mariposa rompiendo el agua entre carriles azul profundo"
            width={1600}
            height={1067}
            fetchPriority="high"
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
          <div
            className="absolute inset-0 -z-10"
            style={{ backgroundColor: "rgba(6, 26, 51, 0.68)" }}
            aria-hidden="true"
          />

          <div className="mx-auto grid max-w-[1360px] items-center gap-10 px-5 py-14 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:px-12 lg:py-20">
            {/* IZQUIERDA (6/12): Titular, subtítulo de 1 línea y único CTA primario */}
            <div className="swim-hero-enter lg:col-span-6">
              <p className="swim-mono inline-flex items-center gap-2 border border-[rgba(14,165,233,0.4)] bg-[rgba(6,26,51,0.72)] px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#E8F3FC]">
                <span className="inline-block size-2 bg-[#0EA5E9]" aria-hidden="true" />
                ANÁLISIS COMPETITIVO · HY-TEK / SDIF / AQUA
              </p>

              <h1 className="mt-6 text-4xl font-bold leading-[1.02] text-[#FFFFFF] sm:text-5xl lg:text-[56px]">
                Control de tiempos, parciales y marcas mínimas para clubes de natación.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#E8F3FC] sm:text-lg">
                Importa archivos .HY3, .SD3, .CL2 y .ZIP; calcula puntos AQUA, zonas Z1–Z5 y genera reportes PDF de competencia.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-6">
                <Link
                  to="/demo"
                  onClick={() => trackEvent("cta_click", { placement: "home_demo_hero" })}
                  className="swim-btn-royal inline-flex min-h-12 items-center justify-center px-7 py-3 text-sm font-semibold tracking-[0.01em]"
                >
                  Explorar Demo
                </Link>

                <a
                  href="#flujo"
                  className="text-sm font-medium text-[#E8F3FC] underline decoration-[#0EA5E9] underline-offset-4 transition-colors hover:text-[#FFFFFF]"
                >
                  Ver flujo de importación ↓
                </a>
              </div>
            </div>

            {/* DERECHA (6/12): TABLERO DINÁMICO DE CRONOMETRAJE SUPERPUESTO */}
            <div className="swim-board-enter lg:col-span-6">
              <div className="border border-[rgba(14,165,233,0.38)] bg-[#061A33]">
                <div className="flex items-center justify-between border-b border-[rgba(232,243,252,0.14)] px-4 py-3 sm:px-5">
                  <span className="swim-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0EA5E9]">
                    CRONOMETRAJE OFICIAL // CARRIL 04
                  </span>
                  <span className="swim-mono text-[11px] uppercase tracking-[0.06em] text-[#E8F3FC]/80">
                    50M LCM · EV. 04
                  </span>
                </div>

                {/* Encabezado de marca */}
                <div className="border-b border-[rgba(232,243,252,0.14)] px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="swim-mono text-xs font-semibold uppercase text-[#FFFFFF]">
                      100m LIBRE · MENDOZA, C. (JSWIM)
                    </span>
                    <span className="swim-mono bg-[#0057FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#FFFFFF]">
                      Δ -0.64s PB · AQUA 742
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 border border-[rgba(232,243,252,0.16)]">
                    <div className="border-r border-[rgba(232,243,252,0.16)] p-3.5">
                      <span className="swim-mono block text-[10px] uppercase tracking-[0.08em] text-[#E8F3FC]/75">
                        PARCIAL 50M
                      </span>
                      <span className="swim-mono mt-1 block text-2xl font-semibold text-[#FFFFFF] sm:text-3xl">
                        24.82
                      </span>
                    </div>
                    <div className="p-3.5">
                      <span className="swim-mono block text-[10px] uppercase tracking-[0.08em] text-[#E8F3FC]/75">
                        TIEMPO FINAL 100M
                      </span>
                      <span className="swim-mono mt-1 block text-2xl font-semibold text-[#0EA5E9] sm:text-3xl">
                        51.94
                      </span>
                    </div>
                  </div>
                </div>

                {/* Parciales */}
                <div className="overflow-x-auto border-b border-[rgba(232,243,252,0.14)]">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[rgba(232,243,252,0.14)] bg-[rgba(232,243,252,0.05)]">
                        <th className="swim-mono px-4 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#E8F3FC]/75">
                          DIST
                        </th>
                        <th className="swim-mono px-4 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#E8F3FC]/75">
                          ACUM
                        </th>
                        <th className="swim-mono px-4 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#E8F3FC]/75">
                          TRAMO
                        </th>
                        <th className="swim-mono px-4 py-2 text-[10px] font-medium uppercase tracking-[0.06em] text-[#E8F3FC]/75">
                          RITMO/100
                        </th>
                        <th className="swim-mono px-4 py-2 text-right text-[10px] font-medium uppercase tracking-[0.06em] text-[#E8F3FC]/75">
                          REF
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(232,243,252,0.1)]">
                      {TELEMETRY_SPLITS.map((row) => (
                        <tr key={row.dist} className="transition-colors hover:bg-[rgba(14,165,233,0.08)]">
                          <td className="swim-mono px-4 py-2 text-xs font-semibold text-[#FFFFFF]">
                            {row.dist}
                          </td>
                          <td className="swim-mono px-4 py-2 text-xs font-medium text-[#FFFFFF]">
                            {row.split}
                          </td>
                          <td className="swim-mono px-4 py-2 text-xs text-[#E8F3FC]/75">
                            ({row.lap})
                          </td>
                          <td className="swim-mono px-4 py-2 text-xs text-[#E8F3FC]/75">
                            {row.pace}
                          </td>
                          <td className="swim-mono px-4 py-2 text-right text-[10px]">
                            {row.record ? (
                              <span className="font-semibold text-[#0EA5E9]">{row.tag}</span>
                            ) : (
                              <span className="text-[#E8F3FC]/70">{row.tag}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Zonas Z1-Z5 */}
                <div className="p-4 sm:px-5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="swim-mono text-[10px] uppercase tracking-[0.08em] text-[#E8F3FC]/75">
                      ZONAS DE RITMO (BASE 100M)
                    </span>
                    <span className="swim-mono text-[10px] font-semibold text-[#0EA5E9]">
                      MÍNIMA NACIONAL CUMPLIDA
                    </span>
                  </div>
                  <div className="grid grid-cols-5 border border-[rgba(232,243,252,0.16)]">
                    {TRAINING_ZONES.map((z, idx) => (
                      <div
                        key={z.zone}
                        className={`p-2 ${
                          idx < TRAINING_ZONES.length - 1
                            ? "border-r border-[rgba(232,243,252,0.16)]"
                            : ""
                        } ${z.active ? "bg-[#0057FF]" : "bg-[rgba(232,243,252,0.03)]"}`}
                      >
                        <span className="swim-mono block text-[10px] font-semibold text-[#FFFFFF]">
                          {z.zone} · {z.name}
                        </span>
                        <span className="swim-mono mt-1 block text-xs font-semibold text-[#FFFFFF]">
                          {z.target}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* LÍNEA ANIMADA ESTILO CARRIL */}
        <div className="swim-lane-divider" aria-hidden="true" />

        {/* BANDA TÉCNICA SIN TARJETAS REPETITIVAS */}
        <section id="telemetria" className="border-b swim-rule bg-[#FFFFFF]">
          <div className="mx-auto grid max-w-[1360px] divide-y swim-rule sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {SPEC_ITEMS.map((item, idx) => (
              <div
                key={item.code}
                className={`px-5 py-8 sm:px-8 ${
                  idx < 2 ? "sm:border-b lg:border-b-0 swim-rule" : ""
                } ${idx % 2 === 0 ? "sm:border-r lg:border-r-0 swim-rule" : ""}`}
              >
                <p className="swim-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#0057FF]">
                  {item.code}
                </p>
                <h2 className="mt-2 text-lg font-semibold text-[#061A33]">{item.label}</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* SECCIÓN DE PRODUCTO: FOTOGRAFÍA REAL DE CARRILES + DATOS REALES */}
        <LandingReveal>
          <section id="flujo" className="border-b swim-rule bg-[#FFFFFF]">
            <div className="mx-auto grid max-w-[1360px] lg:grid-cols-12">
              {/* Columna fotográfica (5/12) */}
              <div className="min-w-0 flex flex-col justify-between bg-[#E8F3FC] lg:col-span-5 lg:border-r lg:swim-rule">
                <figure className="relative flex-1 overflow-hidden">
                  <img
                    src="/images/hero-competition-lanes.webp"
                    alt="Nadadores avanzando en estilo libre dentro de carriles de piscina de competencia"
                    width={1600}
                    height={853}
                    loading="lazy"
                    className="h-full min-h-[280px] w-full object-cover object-center"
                  />
                  <figcaption className="border-t swim-rule bg-[#061A33] px-5 py-3 text-xs text-[#E8F3FC]">
                    <span className="swim-mono font-semibold text-[#0EA5E9]">REGISTRO DE CARRILES // </span>
                    Lectura directa de torneos en piscina corta (25m) y olímpica (50m).
                  </figcaption>
                </figure>

                <div className="grid grid-cols-3 border-t swim-rule bg-[#FFFFFF] px-5 py-5 sm:px-6">
                  <div>
                    <span className="swim-mono block text-[10px] uppercase tracking-[0.06em] text-[#475569]">
                      CODIFICACIÓN
                    </span>
                    <span className="swim-mono mt-1 block text-xs font-semibold text-[#061A33]">
                      WIN-1252 / UTF-8
                    </span>
                  </div>
                  <div>
                    <span className="swim-mono block text-[10px] uppercase tracking-[0.06em] text-[#475569]">
                      CHECKSUM HY3
                    </span>
                    <span className="swim-mono mt-1 block text-xs font-semibold text-[#061A33]">
                      130 CHARS EXACTOS
                    </span>
                  </div>
                  <div>
                    <span className="swim-mono block text-[10px] uppercase tracking-[0.06em] text-[#475569]">
                      SDIF v3
                    </span>
                    <span className="swim-mono mt-1 block text-xs font-semibold text-[#061A33]">
                      160 CHARS / LÍNEA
                    </span>
                  </div>
                </div>
              </div>

              {/* Columna de flujo y tabla de resultados (7/12) */}
              <div className="min-w-0 px-5 py-14 sm:px-8 lg:col-span-7 lg:px-12 lg:py-16">
                <p className="swim-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">
                  DE ARCHIVO HY-TEK A ANÁLISIS REAL
                </p>
                <h2 className="mt-3 text-3xl font-bold leading-[1.08] text-[#061A33] sm:text-4xl">
                  Procesa resultados completos sin duplicar perfiles de atletas.
                </h2>

                <ol className="mt-8 divide-y swim-rule border-y swim-rule">
                  {IMPORT_STEPS.map((s) => (
                    <li key={s.num} className="grid grid-cols-[40px_1fr] gap-4 py-5">
                      <span className="swim-mono text-sm font-semibold text-[#0057FF]">
                        {s.num}
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-[#061A33]">{s.title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">{s.text}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {/* Tabla de datos procesados (sin botones extra) */}
                <div className="mt-9">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="swim-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                      MUESTRA DE RESULTADOS NORMALIZADOS (.HY3 / .ZIP)
                    </span>
                    <span className="swim-mono text-[11px] text-[#475569]">
                      CRUCE CLUB BASE · ASOCIACIÓN · ESTADO
                    </span>
                  </div>

                  <div className="overflow-x-auto border swim-rule">
                    <table className="w-full min-w-[580px] border-collapse text-left">
                      <thead>
                        <tr className="border-b swim-rule bg-[#E8F3FC]">
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Prueba
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Atleta
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Rep.
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Marca
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Mejora
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            AQUA
                          </th>
                          <th className="swim-mono px-3.5 py-2.5 text-right text-[10px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                            Mínima
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y swim-rule bg-[#FFFFFF]">
                        {PARSED_RESULTS.map((row) => (
                          <tr
                            key={`${row.event}-${row.swimmer}`}
                            className="transition-colors hover:bg-[#E8F3FC]/55"
                          >
                            <td className="swim-mono px-3.5 py-3 text-xs font-medium text-[#061A33]">
                              {row.event}
                            </td>
                            <td className="px-3.5 py-3 text-sm font-medium text-[#061A33]">
                              {row.swimmer}
                            </td>
                            <td className="swim-mono px-3.5 py-3 text-xs text-[#475569]">
                              {row.team}
                            </td>
                            <td className="swim-mono px-3.5 py-3 text-xs font-semibold text-[#061A33]">
                              {row.mark}
                            </td>
                            <td className="swim-mono px-3.5 py-3 text-xs text-[#0057FF]">
                              {row.diff}
                            </td>
                            <td className="swim-mono px-3.5 py-3 text-xs text-[#475569]">
                              {row.aqua}
                            </td>
                            <td className="swim-mono px-3.5 py-3 text-right text-[11px]">
                              {row.met ? (
                                <span className="inline-block bg-[#E8F3FC] px-2 py-0.5 font-semibold text-[#0057FF]">
                                  CUMPLIDA
                                </span>
                              ) : (
                                <span className="text-[#475569]">EN RANGO</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </LandingReveal>

        {/* SECCIÓN MULTICLUB Y ROLES EN FONDO AZUL HIELO (#E8F3FC) CON FOTOGRAFÍA AÉREA */}
        <LandingReveal>
          <section id="multiclub" className="border-b swim-rule bg-[#E8F3FC]">
            <div className="mx-auto max-w-[1360px] px-5 py-16 sm:px-8 lg:px-12 lg:py-20">
              <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-7">
                  <p className="swim-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">
                    ARQUITECTURA MULTICLUB · AISLAMIENTO RLS
                  </p>
                  <h2 className="mt-3 text-3xl font-bold leading-[1.08] text-[#061A33] sm:text-4xl">
                    Cada club administra su piscina y sus datos con separación estricta.
                  </h2>
                  <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#475569]">
                    Los entrenadores registran asistencia en borde de piscina y preparan inscripciones sin acceder a la configuración administrativa ni a registros de otros clubes. Si un club suspende su ciclo mensual, el historial completo se conserva intacto para su reactivación.
                  </p>
                </div>

                <figure className="overflow-hidden border swim-rule bg-[#FFFFFF] lg:col-span-5">
                  <img
                    src="/images/aerial-olympic-pool.webp"
                    alt="Vista aérea cenital de piscina olímpica dividida en carriles azules"
                    width={1600}
                    height={900}
                    loading="lazy"
                    className="h-52 w-full object-cover object-center sm:h-60"
                  />
                  <figcaption className="border-t swim-rule px-4 py-2.5 text-xs text-[#475569]">
                    <span className="swim-mono font-semibold text-[#061A33]">AISLAMIENTO POR CARRIL // </span>
                    Políticas Row Level Security + URLs firmadas privadas.
                  </figcaption>
                </figure>
              </div>

              {/* Matriz limpia 1px sin tarjetas repetitivas ni botones */}
              <div className="mt-10 overflow-x-auto border swim-rule bg-[#FFFFFF]">
                <table className="w-full min-w-[660px] border-collapse text-left">
                  <thead>
                    <tr className="border-b swim-rule bg-[#FFFFFF]">
                      <th className="swim-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                        Módulo / Operación
                      </th>
                      <th className="swim-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                        Superadmin
                      </th>
                      <th className="swim-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0057FF]">
                        Club Admin
                      </th>
                      <th className="swim-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#061A33]">
                        Coach
                      </th>
                      <th className="swim-mono px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#475569]">
                        Viewer
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y swim-rule">
                    {ROLE_MATRIX.map((row) => (
                      <tr key={row.module} className="transition-colors hover:bg-[#E8F3FC]/40">
                        <td className="px-4 py-4 text-sm font-medium text-[#061A33]">
                          {row.module}
                        </td>
                        {[row.superadmin, row.clubAdmin, row.coach, row.viewer].map((perm, i) => (
                          <td key={`${row.module}-${i}`} className="swim-mono px-4 py-4 text-xs">
                            <span
                              className={
                                perm === "BLOQUEADO"
                                  ? "text-[#475569]"
                                  : perm === "EXCLUSIVO" || perm === "COMPLETO"
                                  ? "font-semibold text-[#0057FF]"
                                  : "font-semibold text-[#061A33]"
                              }
                            >
                              {perm}
                            </span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </LandingReveal>

        {/* CIERRE FOTOGRÁFICO EN AZUL PROFUNDO CON ÚNICO BOTÓN FINAL */}
        <section className="relative isolate overflow-hidden bg-[#061A33] text-[#FFFFFF]">
          <img
            src="/images/swimmer-freestyle-surface.webp"
            alt="Nadador rompiendo la superficie del agua en competencia entre carriles"
            width={1600}
            height={1067}
            loading="lazy"
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
          <div
            className="absolute inset-0 -z-10"
            style={{ backgroundColor: "rgba(6, 26, 51, 0.78)" }}
            aria-hidden="true"
          />

          <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-8 px-5 py-16 sm:px-8 lg:flex-row lg:items-center lg:px-12 lg:py-24">
            <div className="max-w-2xl">
              <p className="swim-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0EA5E9]">
                ACTIVACIÓN PARA CLUBES Y ENTRENADORES
              </p>
              <h2 className="mt-3 text-3xl font-bold leading-[1.06] text-[#FFFFFF] sm:text-4xl lg:text-5xl">
                Lleva el historial competitivo de tu equipo con precisión de cronometraje.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[#E8F3FC]">
                Configuramos tu espacio multiclub según la cantidad de nadadores y entrenadores de tu plantilla, preservando todos tus registros temporada tras temporada.
              </p>
            </div>

            <a
              href={accessWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent("cta_click", { placement: "home_closing_whatsapp" })}
              className="swim-btn-royal inline-flex min-h-12 shrink-0 items-center justify-center px-7 py-3 text-sm font-semibold"
            >
              Solicitar acceso para tu club
            </a>
          </div>
        </section>
      </main>

      {/* FOOTER SOBRIO (Solo enlaces de texto, sin botones redundantes) */}
      <footer className="border-t border-[rgba(232,243,252,0.14)] bg-[#061A33] text-[#E8F3FC]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-5 py-7 sm:px-8 lg:px-12">
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-3.5 w-1 bg-[#0EA5E9]" aria-hidden="true" />
            <span className="text-sm font-bold text-[#FFFFFF]">Swim Lane Coach</span>
            <span className="swim-mono text-xs text-[#E8F3FC]/70">· Meet Manager &amp; Team Manager</span>
          </div>

          <nav aria-label="Enlaces de pie de página" className="flex flex-wrap items-center gap-6 text-xs text-[#E8F3FC]/80">
            <Link to="/funciones" className="hover:text-[#FFFFFF]">Funciones</Link>
            <Link to="/calculadora-puntos-aqua" className="hover:text-[#FFFFFF]">Calculadora AQUA</Link>
            <Link to="/blog" className="hover:text-[#FFFFFF]">Recursos</Link>
            <Link to="/contacto" className="hover:text-[#FFFFFF]">Contacto</Link>
            <Link to="/terminos" className="hover:text-[#FFFFFF]">Términos</Link>
            <Link to="/privacidad" className="hover:text-[#FFFFFF]">Privacidad</Link>
          </nav>

          <p className="swim-mono text-xs text-[#E8F3FC]/70">© 2026 SWIM LANE COACH</p>
        </div>
      </footer>
    </div>
  );
}
