import { createFileRoute, Link } from "@tanstack/react-router";
import { publicHead } from "@/lib/public-seo";
import { LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, LEGAL_VERSIONS } from "@/lib/legal";

export const Route = createFileRoute("/terminos")({
  staticData: { sitemap: true },
  head: () => publicHead("/terminos", "Términos de uso — Swim Lane Coach", "Términos del software de natación, acceso por suscripción y activación del dueño.", "website", false),
  component: Terminos,
});

function Terminos() {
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
            Condiciones de Uso del Servicio
          </p>
          <h1 className="mt-2 text-3xl font-bold text-[#061A33]">Términos de uso</h1>
          <p className="mt-2 font-mono text-xs text-[#475569]">
            Versión vigente: {LEGAL_VERSIONS.terms} · Última actualización: {LEGAL_LAST_UPDATED}
          </p>
          <div className="mt-6 space-y-6 leading-relaxed text-[#475569]">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">1. Objeto, acceso y suscripción</h2>
              <p>
                Swim Lane Coach es un software de gestión para entrenadores y clubes de natación, compatible con archivos de
                Meet Manager y Team Manager.
              </p>
              <p>
                El acceso es por suscripción y requiere la aprobación del dueño del software. Cada cuenta gestiona exclusivamente
                sus propios clubes, atletas y registros. El pago y la duración del plan se acuerdan directamente por WhatsApp; si
                una suscripción no se renueva, el acceso puede suspenderse conservando los datos hasta regularizar el pago.
              </p>
            </section>

            <section className="space-y-2 rounded-lg border border-slate-200/80 bg-background/60 p-4 sm:p-5">
              <h2 className="text-lg font-semibold text-[#061A33]">2. Autorización parental obligatoria para menores de edad</h2>
              <p>
                Al crear o actualizar la ficha de cualquier nadador menor de 18 años, el Club o Entrenador{" "}
                <strong className="text-[#061A33]">declara y garantiza contractualmente</strong> que cuenta con el
                consentimiento expreso, previo, verificable y documentado de los padres o representantes legales del menor para
                registrar y procesar sus datos personales, fecha de nacimiento, documento o ID federativo y datos deportivos
                (incluida su clasificación deportiva paralímpica, si aplica) conforme a la LOPNNA (Venezuela), COPPA y GDPR-K.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">3. Prohibición de datos clínicos en notas libres</h2>
              <p>
                El Club o Entrenador se obliga a utilizar los campos de notas libres y observaciones de asistencia únicamente
                para anotaciones administrativas y operativas breves (por ejemplo, <em>«Ausencia justificada»</em>). Queda{" "}
                <strong className="text-[#061A33]">estrictamente prohibido</strong> registrar diagnósticos médicos, historiales
                clínicos, patologías o información sanitaria sensible de los atletas dentro de la plataforma.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">4. Propiedad de los datos y propiedad intelectual</h2>
              <p>
                El Club o Entrenador conserva en todo momento la <strong className="text-[#061A33]">propiedad exclusiva de los datos, nóminas, tiempos y reportes</strong>{" "}
                cargados en su espacio multiclub. Swim Lane Coach conserva la titularidad exclusiva sobre el software, código
                fuente, diseño de interfaz, algoritmos de cálculo, exportación y marcas propias.
              </p>
              <p className="text-xs text-[#475569]">
                Nota sobre interoperabilidad: Hy-Tek®, Meet Manager® y Team Manager® son marcas registradas de sus respectivos
                titulares; World Aquatics (AQUA), FEVEDA y ADAEL corresponden a sus respectivos organismos. Swim Lane Coach es
                una herramienta independiente de interoperabilidad no afiliada ni patrocinada por dichos titulares.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">5. Limitación de responsabilidad deportiva</h2>
              <p>
                Swim Lane Coach es una <strong className="text-[#061A33]">herramienta de apoyo técnico y administrativo</strong>.
                Los tiempos oficiales de competencia, la validación de marcas mínimas, el envío definitivo de inscripciones
                federativas y cualquier decisión médica, física o deportiva son responsabilidad exclusiva del club, sus entrenadores
                y la federación o autoridad organizadora correspondiente.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">6. Disponibilidad, respaldos y terceros</h2>
              <p>
                Mantenemos copias de seguridad periódicas y redundancia en infraestructura en la nube; ante mantenimientos
                programados o interrupciones ajenas ocasionadas por proveedores externos (conectividad en piscina, servicios de
                alojamiento, correo o autenticación), la responsabilidad de Swim Lane Coach se limita a restablecer el servicio
                razonablemente conforme a la vigencia del plan contratado.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-[#061A33]">7. Responsabilidad, indemnidad, jurisdicción y contacto legal</h2>
              <p>
                El Club o Entrenador asume la responsabilidad exclusiva por la licitud, exactitud y base legal de todos los datos
                e importaciones que incorpore a su espacio privado, obligándose a mantener indemne a Swim Lane Coach frente a
                cualquier reclamo administrativo, civil o de representantes legales derivado de haber cargado datos de menores de
                edad o datos sensibles sin la autorización legal correspondiente o en contravención de estos términos.
              </p>
              <p>
                Estos términos se rigen por las leyes aplicables de la República Bolivariana de Venezuela. Para notificaciones
                legales, reclamos o solicitudes de eliminación de datos de menores, escribe a{" "}
                <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-semibold text-[#0057FF] underline underline-offset-4">
                  {LEGAL_CONTACT_EMAIL}
                </a>{" "}
                o contáctanos por WhatsApp desde la página de inicio.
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
