import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  Check,
  Clock,
  FileSpreadsheet,
  FileText,
  Layers,
  Menu,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Timer,
  Trophy,
  Upload,
  UserCheck,
  Users,
  Waves,
  X,
  Zap,
} from "lucide-react";
import { publicHead, previewUrl } from "@/lib/public-seo";
import { trackEvent } from "@/lib/marketing-analytics";
import { LandingReveal } from "@/components/landing-reveal";
import { SwimLaneLogo } from "@/components/brand/SwimLaneLogo";

function whatsAppUrl(message: string) {
  return `https://wa.me/584128503939?text=${encodeURIComponent(message)}`;
}

const trialWhatsAppUrl = whatsAppUrl(
  "Hola, quiero activar los 8 días de prueba gratuita de Swim Lane Coach ($20 suscripción + $5/mes mantenimiento).\nNombre: \nClub: \nCorreo de registro: "
);

const homeTitle = "Swim Lane Coach — Centro de Mando y Telemetría para Natación";
const homeDescription =
  "Ecosistema profesional para entrenadores y clubes de natación: importación .HY3/.SD3/.ZIP/.EV3/.STD, parciales y zonas Z1–Z5, torneo en vivo, asistencia, rankings AQUA y reportes PDF con marca propia. Prueba 8 días gratis · $20 suscripción + $5/mes.";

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
              offers: {
                "@type": "Offer",
                price: "20",
                priceCurrency: "USD",
                description: "Suscripción inicial $20 USD + $5 USD/mes de mantenimiento (incluye 8 días de prueba gratuita).",
              },
            },
          ],
        }),
      },
    ],
  }),
  component: Index,
});

const TELEMETRY_SPLITS = [
  { dist: "25m", split: "11.84", lap: "11.84", pct: 68, tag: "SALIDA +0.63" },
  { dist: "50m", split: "24.82", lap: "12.98", pct: 80, tag: "VIRAJE 1" },
  { dist: "75m", split: "38.19", lap: "13.37", pct: 88, tag: "TRAMO 3" },
  { dist: "100m", split: "51.94", lap: "13.75", pct: 100, tag: "Δ -0.64s PB", pb: true },
];

const ZONES = [
  { z: "Z1", label: "REC", pace: "1:24.0", h: 36, active: false },
  { z: "Z2", label: "AER", pace: "1:15.2", h: 52, active: false },
  { z: "Z3", label: "UMB", pace: "1:06.8", h: 68, active: false },
  { z: "Z4", label: "VO2", pace: "0:59.4", h: 84, active: false },
  { z: "Z5", label: "VEL", pace: "0:51.9", h: 100, active: true },
];

interface ModuleShowcase {
  id: string;
  label: string;
  code: string;
  title: string;
  summary: string;
  icon: typeof Upload;
  points: string[];
  route: string;
  cta: string;
  metrics: Array<{ k: string; v: string; tone?: string }>;
  rows: Array<{ left: string; badge: string; right: string }>;
}

const ECOSYSTEM_MODULES: ModuleShowcase[] = [
  {
    id: "import",
    label: "Importación Hy-Tek",
    code: "INGESTA",
    title: "Lee todo tu ecosistema Hy-Tek sin perder un solo parcial",
    summary:
      "Importa paquetes completos (.HY3, .SD3, .CL2, .EV3, .HYV, .STD, .ZIP), bases Access (.MDB) y resultados en PDF con validación anti-duplicados.",
    icon: Upload,
    points: [
      "Decodificación Windows-1252 para conservar tildes y Ñ sin corrupción.",
      "Detección automática de duplicados por ID interno, cédula o nombre y fecha.",
      "Lectura segura de archivos .ZIP con protección anti-archivos maliciosos.",
    ],
    route: "/importar-archivos-hytek",
    cta: "Ver formatos compatibles",
    metrics: [
      { k: "FORMATOS", v: "9+", tone: "text-accent" },
      { k: "DUPLICADOS", v: "0", tone: "text-emerald-400" },
      { k: "CHECKSUM", v: "130c", tone: "text-foreground" },
    ],
    rows: [
      { left: "Paquete_Estadal_2027.zip", badge: "HY3 · EV3 · STD", right: "VALIDADO" },
      { left: "Convocatoria_Liga.ev3", badge: "64 PRUEBAS", right: "LISTO" },
      { left: "Minimas_Nacionales.std", badge: "SCM · LCM", right: "ACTIVO" },
    ],
  },
  {
    id: "club",
    label: "Clubes y Plantilla",
    code: "ROSTER",
    title: "Gestión multiclub privada con categorías al 31 de diciembre",
    summary:
      "Centraliza atletas, representantes, entrenadores y documentos en un entorno aislado por club, con cálculo automático de edad deportiva y transferencias.",
    icon: Building2,
    points: [
      "Aislamiento real por club con control de roles (admin, coach, asistente, vista).",
      "Categorías personalizables y regla oficial al 31/12 de cada temporada.",
      "Exportación instantánea de nóminas compatibles con Team Manager.",
    ],
    route: "/gestion-clubes-natacion",
    cta: "Conocer gestión de clubes",
    metrics: [
      { k: "AISLAMIENTO", v: "RLS", tone: "text-emerald-400" },
      { k: "REGLA EDAD", v: "31/12", tone: "text-accent" },
      { k: "EXPORT", v: "HY3", tone: "text-foreground" },
    ],
    rows: [
      { left: "Juvenil A · Femenino", badge: "14–15 AÑOS", right: "18 ATLETAS" },
      { left: "Juvenil B · Masculino", badge: "16–17 AÑOS", right: "15 ATLETAS" },
      { left: "Infantil B · Mixto", badge: "12–13 AÑOS", right: "22 ATLETAS" },
    ],
  },
  {
    id: "entries",
    label: "Inscripciones y Relevos",
    code: "ENTRIES",
    title: "Arma inscripciones, valida mínimas y optimiza relevos en minutos",
    summary:
      "Prepara pruebas individuales y equipos de relevo con comprobación automática de tiempos mínimos vigentes (9 meses) y genera archivos .SD3/.HY3 listos.",
    icon: FileSpreadsheet,
    points: [
      "Auditoría previa de cada línea antes de descargar el archivo de inscripción.",
      "Optimización matemática de alineaciones de relevos libres y combinados.",
      "Control de pruebas por atleta y verificación automática de edad permitida.",
    ],
    route: "/demo",
    cta: "Probar en la demo",
    metrics: [
      { k: "VIGENCIA", v: "9M", tone: "text-accent" },
      { k: "RELEVOS", v: "AUTO", tone: "text-emerald-400" },
      { k: "SALIDA", v: "SD3/HY3", tone: "text-foreground" },
    ],
    rows: [
      { left: "4×100 Combinado · Masc", badge: "PROY. 4:02.18", right: "LISTO" },
      { left: "100 Libre · Inscripciones", badge: "12 ATLETAS", right: "VALIDADO" },
      { left: "200 Mariposa · Mínima", badge: "1 OBSERVACIÓN", right: "REVISAR" },
    ],
  },
  {
    id: "live",
    label: "Torneo en Vivo y Asistencia",
    code: "POOL DECK",
    title: "Diseñado para usarse con el teléfono al borde de la piscina",
    summary:
      "Pasa asistencia diaria, cronometra series por carril con soporte offline-first y consulta resultados instantáneos desde cualquier móvil como app instalada (PWA).",
    icon: Timer,
    points: [
      "Botones táctiles amplios pensados para operar rápido desde piscina.",
      "Cola local offline para no perder tiempos si falla el Wi-Fi o los datos.",
      "Instalable en Android e iPhone desde el navegador (sin tiendas).",
    ],
    route: "/como-funciona",
    cta: "Ver flujo en piscina",
    metrics: [
      { k: "MODO", v: "PWA", tone: "text-accent" },
      { k: "OFFLINE", v: "SÍ", tone: "text-emerald-400" },
      { k: "SERIES", v: "LIVE", tone: "text-foreground" },
    ],
    rows: [
      { left: "Serie 4 · 50 Libre Final", badge: "CARRILES 1–8", right: "EN CURSO" },
      { left: "Asistencia Matutina", badge: "19/22 PRESENTES", right: "86%" },
      { left: "Sincronización Local", badge: "COLA ACTIVA", right: "AL DÍA" },
    ],
  },
  {
    id: "rankings",
    label: "Rankings AQUA y Mínimas",
    code: "ANALYTICS",
    title: "Convierte cada marca en decisiones claras de entrenamiento",
    summary:
      "Evalúa el progreso por prueba y piscina (LCM/SCM), puntajes World Aquatics (AQUA), evolución de parciales, zonas Z1–Z5 y comparativas internas o estadales.",
    icon: BarChart3,
    points: [
      "Separación estricta entre puntos AQUA y puntos por premiación del torneo.",
      "Curvas cronológicas de evolución y comparación contra mínimas oficiales.",
      "Diagnóstico asistido del club para detectar categorías y estilos a reforzar.",
    ],
    route: "/calculadora-puntos-aqua",
    cta: "Abrir calculadora AQUA",
    metrics: [
      { k: "ZONAS", v: "Z1–Z5", tone: "text-accent" },
      { k: "TABLA", v: "AQUA", tone: "text-emerald-400" },
      { k: "CURSOS", v: "LCM/SCM", tone: "text-foreground" },
    ],
    rows: [
      { left: "100 Libre · LCM", badge: "742 PTS AQUA", right: "−0.84s" },
      { left: "200 Espalda · SCM", badge: "698 PTS AQUA", right: "MÍNIMA ✓" },
      { left: "50 Mariposa · LCM", badge: "665 PTS AQUA", right: "TOP 3" },
    ],
  },
  {
    id: "reports",
    label: "Reportes con Tu Marca",
    code: "BRANDED PDF",
    title: "Informes ejecutivos listos para compartir con atletas y padres",
    summary:
      "Genera PDFs editoriales con el logo y colores de tu club, reportes de progreso individual, nóminas, asistencia y enlaces compartibles con vencimiento y revocación.",
    icon: FileText,
    points: [
      "Logos rasterizados seguros con colores personalizados por club.",
      "Enlaces compartibles protegidos por token hash, expiración y revocación.",
      "Control de privacidad: elige si mostrar apellido completo o fecha de nacimiento.",
    ],
    route: "/funciones",
    cta: "Explorar funciones",
    metrics: [
      { k: "SALIDA", v: "PDF/XLS", tone: "text-accent" },
      { k: "LINKS", v: "REVOCABLES", tone: "text-emerald-400" },
      { k: "MARCA", v: "100%", tone: "text-foreground" },
    ],
    rows: [
      { left: "Informe Individual · Evolución", badge: "CON GRÁFICOS", right: "PDF" },
      { left: "Resumen Ejecutivo del Club", badge: "MARCA PROPIA", right: "LISTO" },
      { left: "Reporte Compartido · Familias", badge: "EXPIRA 30 DÍAS", right: "SEGURO" },
    ],
  },
];

const ADVANTAGES = [
  {
    tone: "blue",
    code: "01 · TIEMPO",
    icon: Zap,
    title: "Cero doble transcripción",
    desc: "Sube tus archivos una sola vez y alimenta fichas, rankings, mínimas, asistencia e inscripciones automáticamente.",
  },
  {
    tone: "cyan",
    code: "02 · PRECISIÓN",
    icon: Activity,
    title: "Tiempos exactos en milisegundos",
    desc: "Cálculos matemáticos exactos para parciales, diferencias contra PB, proyecciones y categorías al 31/12.",
  },
  {
    tone: "emerald",
    code: "03 · SEGURIDAD",
    icon: ShieldCheck,
    title: "Aislamiento privado por club",
    desc: "Cada club opera en su propio espacio protegido con permisos por rol, enlaces revocables y resguardo histórico.",
  },
  {
    tone: "cyan",
    code: "04 · MOVILIDAD",
    icon: Smartphone,
    title: "Listo para el borde de piscina",
    desc: "Interfaz táctil rápida e instalable en tu móvil (PWA) para tomar tiempos, series y asistencia donde estés.",
  },
  {
    tone: "blue",
    code: "05 · COMPATIBLE",
    icon: Layers,
    title: "Habla el idioma Hy-Tek",
    desc: "Compatible con flujos .HY3, .SD3, .CL2, .EV3, .STD, .ZIP y .MDB para integrarse sin fricción con torneos oficiales.",
  },
  {
    tone: "emerald",
    code: "06 · CONTINUIDAD",
    icon: CalendarCheck2,
    title: "Historial protegido siempre",
    desc: "Si una suscripción vence, tus datos no se borran: pasan a modo solo lectura hasta que decidas reactivar.",
  },
];

const AUDIENCES = [
  {
    code: "COACH",
    icon: UserCheck,
    title: "Entrenadores Independientes",
    desc: "Controla la evolución de cada nadador, planifica ritmos Z1–Z5, registra asistencia y genera PDFs profesionales en segundos.",
    bullets: ["Seguimiento PB por piscina", "Alertas de mínimas vigentes", "Reportes listos para WhatsApp"],
    to: "/para-entrenadores",
    cta: "Ver para entrenadores",
  },
  {
    code: "CLUB",
    icon: Building2,
    title: "Clubes de Natación",
    desc: "Unifica todo el cuerpo técnico bajo una sola plataforma segura con nómina completa, inscripciones validadas y marca propia.",
    bullets: ["Multi-entrenador con roles", "Relevos e inscripciones .SD3", "Identidad visual del club en PDFs"],
    to: "/para-clubes",
    cta: "Ver para clubes",
    featured: true,
  },
  {
    code: "MEET",
    icon: Trophy,
    title: "Asociaciones y Organizadores",
    desc: "Organiza eventos, siembra series, consulta rankings estadales y consolida resultados de múltiples clubes sin perder historial.",
    bullets: ["Siembra automática de series", "Consola de torneo en vivo", "Rankings por club y asociación"],
    to: "/demo",
    cta: "Explorar consola",
  },
];

const PLAN_INCLUDED = [
  "Importación ilimitada .HY3, .SD3, .CL2, .EV3, .STD, .ZIP, .MDB y PDF",
  "Gestión privada de club, plantilla, roles y categorías al 31/12",
  "Inscripciones con validador, optimizador de relevos y exportación .SD3",
  "Cronometraje de torneo en vivo y asistencia diaria (PWA móvil)",
  "Rankings AQUA, parciales, zonas Z1–Z5 y control de mínimas (9 meses)",
  "Reportes PDF y Excel con tu logo, colores y enlaces revocables",
  "Recordatorios de renovación (2 días antes) y respaldo histórico seguro",
  "Actualizaciones continuas del ecosistema incluidas en el mantenimiento",
];

function Index() {
  const [activeMod, setActiveMod] = useState(ECOSYSTEM_MODULES[0]!.id);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [liveTick, setLiveTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setLiveTick((t) => (t + 1) % 4), 2600);
    return () => window.clearInterval(id);
  }, []);

  const currentMod = ECOSYSTEM_MODULES.find((m) => m.id === activeMod) ?? ECOSYSTEM_MODULES[0]!;
  const ModIcon = currentMod.icon;

  return (
    <div className="telemetry-landing min-h-screen overflow-x-clip">
      {/* Navegación principal */}
      <header className="sticky top-0 z-40 border-b border-border bg-[#06111F]/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <Link to="/" className="no-underline">
            <SwimLaneLogo size={38} subtitle="Telemetry System" />
          </Link>

          <nav aria-label="Navegación principal" className="hidden items-center gap-6 text-xs font-medium text-muted-foreground lg:flex">
            <a href="#ecosistema" className="transition-colors hover:text-foreground">Ecosistema</a>
            <a href="#ventajas" className="transition-colors hover:text-foreground">Ventajas</a>
            <a href="#publico" className="transition-colors hover:text-foreground">Público</a>
            <a href="#precio" className="transition-colors hover:text-foreground">Precio</a>
            <Link to="/demo" className="transition-colors hover:text-accent">Demo</Link>
          </nav>

          <div className="hidden items-center gap-2.5 sm:flex">
            <Link
              to="/auth"
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 hover:bg-white/5"
            >
              Iniciar sesión
            </Link>
            <a
              href={trialWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent("cta_click")}
              className="tel-shimmer inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white shadow-[0_8px_24px_-8px_rgba(29,114,255,0.85)] transition-transform hover:-translate-y-0.5"
            >
              Probar 8 días gratis
              <ArrowRight className="size-3.5" />
            </a>
          </div>

          <button
            type="button"
            aria-label={mobileMenu ? "Cerrar menú" : "Abrir menú"}
            onClick={() => setMobileMenu((v) => !v)}
            className="flex size-9 items-center justify-center rounded-lg border border-border text-foreground sm:hidden"
          >
            {mobileMenu ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>

        {mobileMenu && (
          <div className="space-y-3 border-t border-border bg-[#071426] px-4 py-4 sm:hidden">
            <div className="grid gap-2 text-sm text-muted-foreground">
              <a href="#ecosistema" onClick={() => setMobileMenu(false)} className="py-1.5 hover:text-foreground">Ecosistema</a>
              <a href="#ventajas" onClick={() => setMobileMenu(false)} className="py-1.5 hover:text-foreground">Ventajas</a>
              <a href="#publico" onClick={() => setMobileMenu(false)} className="py-1.5 hover:text-foreground">Público</a>
              <a href="#precio" onClick={() => setMobileMenu(false)} className="py-1.5 hover:text-foreground">Precio</a>
              <Link to="/demo" onClick={() => setMobileMenu(false)} className="py-1.5 text-accent">Demo interactiva</Link>
            </div>
            <div className="grid gap-2 pt-2">
              <Link to="/auth" className="rounded-lg border border-border px-4 py-2.5 text-center text-xs font-semibold text-foreground">
                Iniciar sesión
              </Link>
              <a
                href={trialWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-white"
              >
                Probar 8 días gratis
              </a>
            </div>
          </div>
        )}
      </header>

      {/* HERO ASIMÉTRICO CON PIZARRA DE TELEMETRÍA ANIMADA */}
      <section className="tel-grid-bg relative overflow-hidden">
        <div
          className="pointer-events-none absolute -left-32 top-16 size-96 rounded-full bg-primary/18 blur-[110px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-24 top-8 size-96 rounded-full bg-accent/14 blur-[110px]"
          aria-hidden="true"
        />

        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-12 lg:px-8 lg:py-24">
          <div className="tel-panel-enter space-y-6">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-accent/35 bg-accent/10 px-3.5 py-1.5">
              <span className="tel-pulse-dot size-2 rounded-full bg-accent" aria-hidden="true" />
              <span className="time text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
                Ecosistema compatible con Hy-Tek · 8 días gratis
              </span>
            </div>

            <h1 className="text-4xl font-extrabold leading-[1.04] tracking-[-0.035em] text-foreground sm:text-5xl lg:text-[58px]">
              El centro de mando de la{" "}
              <span className="bg-gradient-to-r from-[#60A5FA] via-[#38BDF8] to-[#7DD3FC] bg-clip-text text-transparent">
                natación competitiva
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Unifica importación <strong className="text-foreground">.HY3 / .SD3 / .ZIP</strong>, gestión multiclub,
              inscripciones, cronometraje en vivo, asistencia, rankings AQUA y reportes PDF con tu marca en una sola consola de alto rendimiento.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={trialWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent("cta_click")}
                className="tel-shimmer inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-sm font-bold text-white shadow-[0_14px_34px_-10px_rgba(29,114,255,0.9)] transition-transform hover:-translate-y-0.5"
              >
                <Sparkles className="size-4" />
                Activar 8 días de prueba gratis
              </a>
              <Link
                to="/demo"
                onClick={() => trackEvent("cta_click")}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-card/60 px-6 py-3.5 text-sm font-semibold text-foreground backdrop-blur transition-colors hover:border-accent/50 hover:bg-card"
              >
                Explorar demo interactiva
                <ArrowUpRight className="size-4 text-accent" />
              </Link>
            </div>

            {/* Píldoras resumen rápidas */}
            <div className="flex flex-wrap items-center gap-3 pt-3 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card/50 px-3 py-1.5 text-muted-foreground">
                <Check className="size-3.5 text-emerald-400" />
                <strong className="text-foreground">$20</strong> suscripción
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card/50 px-3 py-1.5 text-muted-foreground">
                <Check className="size-3.5 text-emerald-400" />
                <strong className="text-foreground">$5/mes</strong> mantenimiento
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card/50 px-3 py-1.5 text-muted-foreground">
                <ShieldCheck className="size-3.5 text-accent" />
                Multi-club privado
              </span>
            </div>
          </div>

          {/* Live Animated Telemetry Preview Board */}
          <div className="relative">
            <div className="tel-float telemetry-panel overflow-hidden border-accent/30 shadow-[0_30px_70px_-28px_rgba(2,6,23,0.95)]">
              <div className="flex items-center justify-between border-b border-border bg-[#08172B]/80 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="size-2 rounded-full bg-emerald-400" />
                  <span className="time text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    TELEMETRÍA · 100M LIBRE · LCM
                  </span>
                </div>
                <span className="time rounded border border-accent/35 bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent">
                  PB VIGENTE
                </span>
              </div>

              <div className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Marca Oficial Registrada</p>
                    <p className="time mt-1 text-5xl font-bold leading-none tracking-[-0.04em] text-foreground">
                      51.94
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="time inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-xs font-bold text-emerald-400">
                      Δ −0.64s PB
                    </span>
                    <p className="time mt-1.5 text-[11px] text-muted-foreground">742 pts AQUA · Carril 04</p>
                  </div>
                </div>

                {/* Animated splits breakdown */}
                <div className="space-y-2.5 border-y border-border/80 py-4">
                  {TELEMETRY_SPLITS.map((s, idx) => {
                    const active = idx === liveTick;
                    return (
                      <div
                        key={s.dist}
                        className={`rounded-lg border px-3 py-2 transition-all duration-300 ${
                          active
                            ? "border-accent/50 bg-accent/10"
                            : "border-transparent bg-background/35"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="time font-bold text-accent">{s.dist}</span>
                          <span className="time text-[11px] text-muted-foreground">{s.tag}</span>
                          <span className="time font-semibold text-foreground">{s.split}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background/70">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              s.pb
                                ? "bg-gradient-to-r from-emerald-500 to-cyan-300"
                                : active
                                ? "bg-gradient-to-r from-[#1D72FF] to-[#38BDF8]"
                                : "bg-primary/55"
                            }`}
                            style={{ width: `${s.pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Z1-Z5 Mini Zone Chart */}
                <div>
                  <div className="mb-2.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>Zonas de ritmo Z1–Z5</span>
                    <span className="time text-accent">Objetivo VEL</span>
                  </div>
                  <div className="grid grid-cols-5 items-end gap-2 h-20">
                    {ZONES.map((zone, i) => (
                      <div key={zone.z} className="flex h-full flex-col items-center justify-end gap-1">
                        <div
                          className={`tel-bar-grow w-full rounded-t-md ${
                            zone.active
                              ? "bg-gradient-to-t from-[#1D72FF] to-[#7DD3FC] shadow-[0_0_16px_-4px_rgba(56,189,248,0.85)]"
                              : "bg-gradient-to-t from-[#142D4D] to-[#28568C]"
                          }`}
                          style={{ height: `${zone.h}%`, animationDelay: `${i * 90}ms` }}
                        />
                        <span className={`time text-[10px] font-bold ${zone.active ? "text-accent" : "text-muted-foreground"}`}>
                          {zone.z}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Floating mini status card */}
            <div className="tel-float-slow mt-4 inline-flex items-center gap-2.5 rounded-xl border border-emerald-500/35 bg-[#081A2E]/95 px-4 py-2.5 shadow-xl backdrop-blur">
              <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <Check className="size-4" />
              </span>
              <div>
                <p className="time text-[10px] font-semibold uppercase tracking-wider text-emerald-400">Importación .HY3</p>
                <p className="text-xs font-semibold text-foreground">Sin duplicados · 100% intacto</p>
              </div>
            </div>
          </div>
        </div>
        <div className="tel-lane-animated" aria-hidden="true" />
      </section>

      {/* EXPLORADOR INTERACTIVO DEL ECOSISTEMA */}
      <section id="ecosistema" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
        <LandingReveal>
          <div className="max-w-3xl space-y-3">
            <p className="time text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
              Dentro del ecosistema
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              Todo lo que necesitas para dirigir tu club desde un solo lugar
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Explora cada módulo diseñado para trabajar en conjunto: los datos que importas alimentan rankings, mínimas, inscripciones, asistencia y reportes PDF al instante.
            </p>
          </div>
        </LandingReveal>

        <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)]">
          {/* Selector lateral de módulos */}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1" role="tablist" aria-label="Módulos del ecosistema">
            {ECOSYSTEM_MODULES.map((m) => {
              const Icon = m.icon;
              const isActive = m.id === activeMod;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveMod(m.id)}
                  className={`group flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all duration-200 ${
                    isActive
                      ? "border-accent/50 bg-gradient-to-r from-[#133258] to-[#0D223D] shadow-[0_12px_30px_-18px_rgba(56,189,248,0.55)]"
                      : "border-border/80 bg-card/45 hover:border-accent/25 hover:bg-card/80"
                  }`}
                >
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      isActive
                        ? "border-accent/40 bg-accent/15 text-accent"
                        : "border-border bg-background/50 text-muted-foreground group-hover:text-accent"
                    }`}
                  >
                    <Icon className="size-4.5" />
                  </span>
                  <div className="min-w-0">
                    <span className={`time block text-[9px] font-semibold uppercase tracking-[0.12em] ${isActive ? "text-accent" : "text-muted-foreground"}`}>
                      {m.code}
                    </span>
                    <span className="block truncate text-sm font-semibold text-foreground">{m.label}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Tarjeta interactiva animada del módulo activo */}
          <div key={currentMod.id} className="tel-panel-enter telemetry-panel flex flex-col justify-between p-6 sm:p-8">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-11 items-center justify-center rounded-xl border border-accent/35 bg-accent/12 text-accent">
                    <ModIcon className="size-5" />
                  </span>
                  <span className="time rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
                    {currentMod.code}
                  </span>
                </div>
                <Link
                  to={currentMod.route}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent transition-opacity hover:opacity-80"
                >
                  {currentMod.cta}
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>

              <div>
                <h3 className="text-2xl font-bold leading-snug text-foreground">{currentMod.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{currentMod.summary}</p>
              </div>

              {/* 3 mini KPIs */}
              <div className="grid grid-cols-3 gap-3">
                {currentMod.metrics.map((mt) => (
                  <div key={mt.k} className="rounded-xl border border-border bg-background/45 p-3">
                    <span className="time block text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {mt.k}
                    </span>
                    <span className={`time mt-1 block text-lg font-bold sm:text-xl ${mt.tone ?? "text-foreground"}`}>
                      {mt.v}
                    </span>
                  </div>
                ))}
              </div>

              {/* Puntos clave */}
              <ul className="space-y-2 text-xs text-muted-foreground sm:text-sm">
                {currentMod.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Pizarra ejemplo del módulo */}
            <div className="mt-6 divide-y divide-border/70 rounded-xl border border-border bg-background/45 px-4">
              {currentMod.rows.map((r) => (
                <div key={r.left} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <span className="font-medium text-foreground">{r.left}</span>
                  <div className="flex items-center gap-2">
                    <span className="time rounded border border-border bg-card/80 px-2 py-0.5 text-[10px] text-muted-foreground">
                      {r.badge}
                    </span>
                    <span className="time font-bold text-accent">{r.right}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* VENTAJAS DEL SISTEMA */}
      <section id="ventajas" className="scroll-mt-20 border-y border-border/70 bg-[#050F1D]/70">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <LandingReveal>
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl space-y-2">
                <p className="time text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                  Ventajas competitivas
                </p>
                <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                  Hecho para ahorrar horas de oficina y ganar precisión en piscina
                </h2>
              </div>
              <Link to="/demo" className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline">
                Probar ahora sin registro
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </LandingReveal>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ADVANTAGES.map((adv) => {
              const Icon = adv.icon;
              return (
                <LandingReveal key={adv.code}>
                  <article data-tone={adv.tone} className="telemetry-kpi flex h-full flex-col justify-between p-6">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="flex size-10 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-accent">
                          <Icon className="size-5" />
                        </span>
                        <span className="time text-[10px] font-semibold tracking-wider text-muted-foreground">
                          {adv.code}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-foreground">{adv.title}</h3>
                      <p className="text-sm leading-relaxed text-muted-foreground">{adv.desc}</p>
                    </div>
                  </article>
                </LandingReveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* PÚBLICO OBJETIVO */}
      <section id="publico" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
        <LandingReveal>
          <div className="mx-auto max-w-2xl space-y-3 text-center">
            <p className="time text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
              ¿A quién va dirigido?
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              Pensado para cada nivel de la natación organizada
            </h2>
          </div>
        </LandingReveal>

        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {AUDIENCES.map((aud) => {
            const Icon = aud.icon;
            return (
              <LandingReveal key={aud.code}>
                <article
                  className={`flex h-full flex-col justify-between rounded-2xl border p-6 transition-transform duration-200 hover:-translate-y-1 ${
                    aud.featured
                      ? "telemetry-kpi-featured"
                      : "telemetry-panel"
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="flex size-11 items-center justify-center rounded-xl border border-accent/35 bg-accent/12 text-accent">
                        <Icon className="size-5" />
                      </span>
                      <span className="time rounded border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-accent">
                        {aud.code}
                      </span>
                    </div>
                    <h3 className="text-xl font-bold text-foreground">{aud.title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">{aud.desc}</p>
                    <ul className="space-y-2 border-t border-border/70 pt-4 text-xs text-foreground/90">
                      {aud.bullets.map((b) => (
                        <li key={b} className="flex items-center gap-2">
                          <Check className="size-3.5 shrink-0 text-emerald-400" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Link
                    to={aud.to}
                    className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:opacity-80"
                  >
                    {aud.cta}
                    <ArrowRight className="size-3.5" />
                  </Link>
                </article>
              </LandingReveal>
            );
          })}
        </div>
      </section>

      {/* PRECIO: $20 SUSCRIPCIÓN + $5/MES MANTENIMIENTO + 8 DÍAS PRUEBA GRATUITA */}
      <section id="precio" className="scroll-mt-20 relative border-y border-border/70 bg-[#050F1D]/80">
        <div
          className="pointer-events-none absolute left-1/2 top-0 size-[520px] -translate-x-1/2 rounded-full bg-primary/14 blur-[130px]"
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <LandingReveal>
            <div className="mx-auto mb-10 max-w-2xl space-y-3 text-center">
              <p className="time text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                Precio claro y accesible
              </p>
              <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                Pruébalo 8 días gratis antes de pagar
              </h2>
              <p className="text-sm text-muted-foreground sm:text-base">
                Sin cargos ocultos ni comisiones por atleta. Explora todo el ecosistema con tus propios archivos y activa tu licencia cuando compruebes que cumple tus expectativas.
              </p>
            </div>
          </LandingReveal>

          <LandingReveal>
            <div className="tel-price-card p-6 sm:p-10">
              <div className="grid gap-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center">
                <div className="space-y-6">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-3 py-1">
                    <Clock className="size-3.5 text-emerald-400" />
                    <span className="time text-[10px] font-bold uppercase tracking-[0.1em] text-emerald-300">
                      8 días de prueba gratuita incluidos
                    </span>
                  </div>

                  <div>
                    <p className="time text-xs uppercase tracking-[0.12em] text-accent">
                      Plan Completo · Club o Entrenador
                    </p>
                    <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="time text-6xl font-extrabold leading-none tracking-[-0.04em] text-foreground">
                          $20
                        </span>
                        <span className="text-sm font-medium text-muted-foreground">
                          suscripción
                        </span>
                      </div>
                      <span className="text-xl font-bold text-accent">+</span>
                      <div className="flex items-baseline gap-1">
                        <span className="time text-4xl font-bold leading-none text-accent">
                          $5
                        </span>
                        <span className="text-sm font-medium text-muted-foreground">
                          / mes mantenimiento
                        </span>
                      </div>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                      Primero exploras <strong className="text-foreground">8 días sin costo</strong>. Luego realizas el pago de la suscripción inicial (<strong className="text-foreground">$20 USD</strong>) y el mantenimiento mensual (<strong className="text-foreground">$5 USD/mes</strong>) para continuar disfrutando de todos los beneficios.
                    </p>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <a
                      href={trialWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent("cta_click")}
                      className="tel-shimmer inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-3 text-xs font-bold text-white shadow-[0_12px_28px_-10px_rgba(29,114,255,0.85)] transition-transform hover:-translate-y-0.5 sm:text-sm"
                    >
                      <MessageCircle className="size-4" />
                      Activar por WhatsApp
                    </a>
                    <Link
                      to="/auth"
                      className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border bg-background/50 px-4 py-3 text-xs font-semibold text-foreground transition-colors hover:border-accent/45 hover:bg-card sm:text-sm"
                    >
                      Crear mi cuenta
                      <ArrowRight className="size-4" />
                    </Link>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-border bg-background/45 p-5 sm:p-6">
                  <p className="time text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
                    Todo incluido en tu licencia
                  </p>
                  <ul className="space-y-2.5 text-sm text-foreground/90">
                    {PLAN_INCLUDED.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                        <span className="leading-snug">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </LandingReveal>

          {/* 3 pasos para empezar */}
          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            {[
              { n: "01", t: "Activa tu prueba (8 días)", d: "Crea tu cuenta y explora todas las herramientas con tus propios datos o los de prueba." },
              { n: "02", t: "Importa tus archivos", d: "Arrastra tus .HY3, .SD3, .EV3, .STD, .ZIP, .MDB o PDF y verifica la vista previa." },
              { n: "03", t: "Confirma y continúa", d: "Si cumple tus expectativas, abonas $20 de suscripción + $5/mes de mantenimiento." },
            ].map((s) => (
              <div key={s.n} className="rounded-xl border border-border bg-card/50 p-5">
                <span className="time text-xs font-bold tracking-widest text-accent">PASO {s.n}</span>
                <h3 className="mt-1.5 text-base font-bold text-foreground">{s.t}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
        <LandingReveal>
          <div className="telemetry-hero p-8 text-center sm:p-12">
            <p className="time text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
              Siguiente serie
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Lleva la gestión de tu club a nivel profesional
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-muted-foreground sm:text-base">
              Prueba Swim Lane Coach durante <strong className="text-foreground">8 días gratis</strong> o recorre la demo interactiva en este momento sin necesidad de registrarte.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a
                href={trialWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tel-shimmer inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-sm font-bold text-white shadow-[0_12px_30px_-10px_rgba(29,114,255,0.9)]"
              >
                Solicitar prueba de 8 días
                <ArrowRight className="size-4" />
              </a>
              <Link
                to="/demo"
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-card/60 px-6 py-3.5 text-sm font-semibold text-foreground hover:border-accent/45"
              >
                Ver demo interactiva
              </Link>
            </div>
            <div className="telemetry-lane-bar mt-8" aria-hidden="true" />
          </div>
        </LandingReveal>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-border bg-[#050E1A]">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 text-xs text-muted-foreground sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="space-y-2">
            <Link to="/" className="inline-flex no-underline">
              <SwimLaneLogo size={30} compact />
            </Link>
            <p className="max-w-md">
              Software de análisis competitivo, cronometraje y gestión para natación. No es un producto oficial de Hy-Tek.
            </p>
          </div>
          <nav aria-label="Enlaces del pie de página" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/funciones" className="hover:text-foreground">Funciones</Link>
            <Link to="/como-funciona" className="hover:text-foreground">Cómo funciona</Link>
            <Link to="/calculadora-puntos-aqua" className="hover:text-foreground">Calculadora AQUA</Link>
            <Link to="/blog" className="hover:text-foreground">Guías</Link>
            <Link to="/preguntas-frecuentes" className="hover:text-foreground">Preguntas</Link>
            <Link to="/contacto" className="hover:text-foreground">Contacto</Link>
            <Link to="/privacidad" className="hover:text-foreground">Privacidad</Link>
            <Link to="/terminos" className="hover:text-foreground">Términos</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
