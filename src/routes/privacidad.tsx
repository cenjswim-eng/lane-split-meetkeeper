import { createFileRoute, Link } from "@tanstack/react-router";
import { publicHead } from "@/lib/public-seo";
import { LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, LEGAL_VERSIONS } from "@/lib/legal";

export const Route = createFileRoute("/privacidad")({
  staticData: { sitemap: true },
  head: () => publicHead("/privacidad", "Privacidad — Swim Lane Coach", "Privacidad de registros del club, consultas de contacto y reportes compartidos por autorización.", "website", false),
  component: Privacidad,
});

function Privacidad() {
  return (
    <main className="min-h-screen bg-background/60 text-[#061A33]">
      <div className="mx-auto max-w-3xl px-6 py-12 sm:px-10">
        <Link to="/" className="inline-flex items-center gap-2.5 text-lg font-bold tracking-[-0.02em] text-[#061A33]">
          <span className="inline-block h-4 w-1.5 bg-primary" aria-hidden="true" />
          <span>
            Swim Lane <span className="text-[#0057FF]">Coach</span>
          </span>
        </Link>
        <div className="mt-8 rounded-xl border border-slate-200/90 bg-[#FFFFFF] p-6 shadow-xs sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#0057FF]">
            Cumplimiento de Privacidad y Protección de Menores
          </p>
          <h1 className="mt-2 text-3xl font-bold text-[#061A33]">Política de Privacidad</h1>
          <p className="mt-2 font-mono text-xs text-[#475569]">
            Versión vigente: {LEGAL_VERSIONS.privacy} · Última actualización: {LEGAL_LAST_UPDATED}
          </p>
          <div className="mt-6 space-y-6 leading-relaxed text-[#475569]">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">1. Privacidad y aislamiento multiclub</h2>
              <p>
                Cada cuenta de Swim Lane Coach es privada: solo tú y los miembros autorizados de tu club ven los atletas,
                resultados, documentos y registros de tu club. Ninguna otra cuenta puede acceder a ellos.
              </p>
              <p>
                Los documentos que subes (archivos de competencias, registros del club, PDF) se almacenan de forma privada
                y solo se usan para prestarte el servicio.
              </p>
            </section>

            <section className="space-y-2 rounded-lg border border-slate-200/80 bg-background/60 p-4 sm:p-5">
              <h2 className="text-lg font-semibold text-[#061A33]">2. Delimitación de roles SaaS (Responsable vs. Encargado)</h2>
              <p>
                En relación con las fichas de nadadores y registros deportivos cargados en la plataforma, el{" "}
                <strong className="text-[#061A33]">Club o Entrenador titular de la cuenta actúa como Responsable del Tratamiento</strong>,
                decidiendo qué datos incorpora y para qué fines deportivos los utiliza.{" "}
                <strong className="text-[#061A33]">Swim Lane Coach actúa únicamente como Encargado / Procesador de Datos</strong>,
                tratando la información de forma automatizada, segura y estrictamente bajo las instrucciones del club.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">3. Protección de menores de edad (NNA)</h2>
              <p>
                Reconocemos que muchos nadadores competitivos son niños, niñas o adolescentes menores de 18 años. El registro
                de sus datos identificativos y federativos (nombres, fecha de nacimiento <code>birth_date</code>, género y
                código o cédula federativa <code>federation_id</code>) exige obligatoriamente que el club o entrenador cuente
                con la <strong className="text-[#061A33]">autorización previa, expresa y verificable de sus padres o representantes legales</strong>,
                en cumplimiento de la Ley Orgánica para la Protección de Niños, Niñas y Adolescentes (LOPNNA en Venezuela) y
                estándares internacionales equivalentes aplicables a datos de menores (COPPA / GDPR-K).
              </p>
              <p>
                La plataforma no recaba datos directamente de menores de edad ni dirige publicidad o perfilado comercial hacia ellos.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">4. Datos sensibles de salud, discapacidad y asistencia</h2>
              <p>
                Para fines exclusivamente deportivos y de elegibilidad en competencias, la ficha permite registrar la
                clasificación paralímpica del atleta (<code>para_classification</code>) y notas administrativas breves de
                asistencia en piscina (por ejemplo, <em>«Ausencia justificada»</em>).
              </p>
              <p>
                <strong className="text-[#061A33]">Swim Lane Coach no es un sistema de historias clínicas ni de gestión sanitaria.</strong>{" "}
                Los clubes y entrenadores tienen prohibido ingresar diagnósticos médicos, patologías, tratamientos o datos
                clínicos detallados en el campo de notas u observaciones.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">5. Derechos de padres y representantes legales</h2>
              <p>
                Los padres, madres o representantes legales de cualquier atleta menor de edad pueden solicitar en todo momento el
                acceso, rectificación, actualización o eliminación inmediata de la ficha deportiva y registros del menor.
              </p>
              <p>
                Para ejercer estos derechos, el representante debe dirigir la solicitud directamente a la directiva o entrenador
                del club responsable (quien dispone de eliminación inmediata y definitiva dentro de la plataforma) o escribir al
                correo legal oficial{" "}
                <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-semibold text-[#0057FF] underline underline-offset-4">
                  {LEGAL_CONTACT_EMAIL}
                </a>{" "}
                o al canal de soporte oficial de Swim Lane Coach vía WhatsApp desde la página de inicio indicando el nombre del
                club y del atleta.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">6. Propiedad de los datos, respaldos y subprocesadores</h2>
              <p>
                <strong className="text-[#061A33]">El club conserva la propiedad exclusiva</strong> de todos los datos, tiempos,
                listas y documentos de sus atletas. Swim Lane Coach no vende ni cede registros a terceros y conserva evidencia
                técnica inmutable de aceptación de estos documentos legales con fecha y versión vigente.
              </p>
              <p>
                Para prestar el servicio utilizamos infraestructura en la nube con cifrado en tránsito y en reposo y copias de
                seguridad automáticas (incluyendo Supabase para base de datos/almacenamiento, Vercel para despliegue web, Resend
                para avisos administrativos y Sentry para monitoreo técnico libre de datos personales de atletas).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">7. Reportes compartidos, consultas y analítica</h2>
              <p>
                No vendemos tus registros. Las consultas del formulario (nombre, club, país, correo y campaña de origen si está
                presente) se guardan para que el dueño atienda tu solicitud y reciba un aviso por correo. Los planes y pagos se
                acuerdan por WhatsApp.
              </p>
              <p>
                Los reportes solo se comparten cuando el entrenador confirma una copia seleccionada. Quien tenga el enlace podrá
                leerla durante su vigencia; el entrenador puede revocarlo en cualquier momento.
              </p>
              <p>
                La medición de visitas mediante Google Analytics solo se activa cuando se conecta el servicio. Los eventos no
                incluyen nombres, correos ni identificadores de atletas; las páginas privadas y los enlaces de reportes no se
                envían como páginas vistas.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">8. Canal de contacto legal y jurisdicción</h2>
              <p>
                Para notificaciones legales, reclamos sobre privacidad o solicitudes de eliminación definitiva de fichas de
                menores, escribe a{" "}
                <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-semibold text-[#0057FF] underline underline-offset-4">
                  {LEGAL_CONTACT_EMAIL}
                </a>
                . Esta política se interpreta conforme a las leyes aplicables de la República Bolivariana de Venezuela y los
                principios internacionales de protección de datos de menores.
              </p>
            </section>
          </div>
          <Link to="/" className="mt-8 inline-block text-sm font-semibold text-[#0057FF] underline-offset-4 hover:text-[#0B63CE] hover:underline">
            Volver a la página de inicio
          </Link>
        </div>
      </div>
    </main>
  );
}
