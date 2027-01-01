import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackEvent } from "@/lib/marketing-analytics";
import { LEGAL_VERSIONS, recordLegalAcceptances } from "@/lib/legal";
import { ArrowLeft, ArrowRight, KeyRound, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/auth")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { name: "robots", content: "noindex" },
      { title: "Acceso — Swim Lane Coach" },
      { name: "description", content: "Acceso privado de clubes y entrenadores a Swim Lane Coach." },
      { property: "og:title", content: "Acceso — Swim Lane Coach" },
      { name: "twitter:title", content: "Acceso — Swim Lane Coach" },
      { property: "og:description", content: "Acceso privado de clubes y entrenadores a Swim Lane Coach." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

type AuthMode = "in" | "up" | "reset";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "up" && !acceptedLegal) {
      toast.error("Debes aceptar los Términos de uso y la Política de Privacidad para crear tu cuenta.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        navigate({ to: "/request-access" });
      } else if (mode === "up") {
        const { data: signUpData, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/request-access` },
        });
        if (error) throw error;
        if (signUpData.session?.user) {
          await recordLegalAcceptances({
            userId: signUpData.session.user.id,
            documentTypes: ["terms", "privacy"],
          }).catch(() => undefined);
        }
        trackEvent("sign_up", { method: "email" });
        toast.success("Revisa tu correo para confirmar la cuenta.");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth`,
        });
        if (error) throw error;
        toast.success("Si tu correo existe, recibirás un enlace para restablecer tu clave.");
        setMode("in");
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    if (mode === "up" && !acceptedLegal) {
      toast.error("Debes aceptar los Términos de uso y la Política de Privacidad antes de registrarte.");
      return;
    }
    const r = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/request-access`,
    });
    if (r.error) {
      toast.error(String(r.error.message ?? r.error));
      return;
    }
    if (r.redirected) return;
    navigate({ to: "/request-access" });
  }

  return (
    <main className="grid min-h-screen bg-background text-foreground lg:grid-cols-12">
      {/* PANEL IZQUIERDO (Desktop Split): Lenguaje azul piscina + carriles */}
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-[#061A33] p-12 text-[#FFFFFF] lg:col-span-6 lg:flex">
        <img
          src="/images/swimmer-butterfly-action.webp"
          alt="Nadador de competencia estilo mariposa en carriles azul profundo"
          width={1600}
          height={1067}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0 -z-10"
          style={{ backgroundColor: "rgba(6, 26, 51, 0.76)" }}
          aria-hidden="true"
        />

        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 text-[#FFFFFF] no-underline">
            <span className="inline-block h-4 w-1.5 bg-[#0057FF]" aria-hidden="true" />
            <span className="text-lg font-bold tracking-[-0.02em]">
              Swim Lane <span className="text-[#0EA5E9]">Coach</span>
            </span>
          </Link>
          <span className="time border border-[rgba(14,165,233,0.4)] bg-[rgba(6,26,51,0.72)] px-2.5 py-1 text-[11px] uppercase tracking-[0.08em] text-[#E8F3FC]">
            HY-TEK · SDIF · RLS
          </span>
        </div>

        <div className="max-w-lg space-y-6">
          <p className="time text-xs font-semibold uppercase tracking-[0.08em] text-[#0EA5E9]">
            ENTORNO PRIVADO PARA CLUBES DE NATACIÓN
          </p>
          <h2 className="text-4xl font-bold leading-[1.05] text-[#FFFFFF]">
            Cada carril, atleta y registro aislado bajo el control de tu club.
          </h2>
          <p className="text-sm leading-relaxed text-[#E8F3FC]/90">
            Administra plantillas de nadadores, asistencia en borde de piscina, marcas mínimas y paquetes Hy-Tek (.HY3/.SD3/.ZIP) en un mismo panel.
          </p>

          <div className="grid grid-cols-3 gap-4 border-t border-[rgba(232,243,252,0.18)] pt-6">
            <div>
              <span className="time block text-lg font-semibold text-[#FFFFFF]">130 chars</span>
              <span className="text-xs text-[#E8F3FC]/75">Checksum HY3</span>
            </div>
            <div>
              <span className="time block text-lg font-semibold text-[#0EA5E9]">AQUA</span>
              <span className="text-xs text-[#E8F3FC]/75">Puntuación oficial</span>
            </div>
            <div>
              <span className="time block text-lg font-semibold text-[#FFFFFF]">RLS</span>
              <span className="text-xs text-[#E8F3FC]/75">Aislamiento multiclub</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[rgba(232,243,252,0.18)] pt-6 text-xs text-[#E8F3FC]/85">
          <span>¿Solo quieres inspeccionar datos ficticios primero?</span>
          <Link
            to="/demo"
            className="inline-flex items-center gap-1.5 font-semibold text-[#0EA5E9] hover:text-[#FFFFFF]"
          >
            Entrar a Demo sin registro
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </aside>

      {/* PANEL DERECHO (Desktop) / VISTA PRINCIPAL CENTRADA (Móvil) */}
      <section className="flex flex-col justify-between px-5 py-8 sm:px-8 lg:col-span-6 lg:px-14 lg:py-12">
        <div className="mx-auto flex w-full max-w-md items-center justify-between lg:justify-end">
          <Link to="/" className="flex items-center gap-2 text-foreground lg:hidden">
            <span className="inline-block h-4 w-1.5 bg-[#0057FF]" aria-hidden="true" />
            <span className="text-base font-bold tracking-[-0.02em]">
              Swim Lane <span className="text-[#0057FF]">Coach</span>
            </span>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Volver al inicio
          </Link>
        </div>

        <div className="mx-auto my-8 w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div className="lane-line" aria-hidden="true" />
          <div className="p-6 sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0057FF]">
              {mode === "reset" ? (
                <KeyRound className="size-3.5" />
              ) : (
                <ShieldCheck className="size-3.5" />
              )}
              <span>
                {mode === "in"
                  ? "Acceso del entrenador"
                  : mode === "up"
                  ? "Registro de nueva cuenta"
                  : "Recuperación de acceso"}
              </span>
            </div>

            <h1 className="mt-2 text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-3xl">
              {mode === "in"
                ? "Iniciar sesión"
                : mode === "up"
                ? "Crear cuenta"
                : "Recuperar contraseña"}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {mode === "reset"
                ? "Ingresa tu correo registrado para recibir un enlace de restablecimiento."
                : "Compatible con Meet Manager y Team Manager. Las nuevas cuentas requieren aprobación."}
            </p>

            <form onSubmit={submit} className="mt-6 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold uppercase tracking-wide text-foreground">
                  Correo electrónico
                </Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="entrenador@club.com"
                  className="h-11"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              {mode !== "reset" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="pw" className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Contraseña
                    </Label>
                    {mode === "in" && (
                      <button
                        type="button"
                        onClick={() => setMode("reset")}
                        className="text-xs font-medium text-[#0057FF] hover:underline"
                      >
                        ¿Olvidaste tu clave?
                      </button>
                    )}
                  </div>
                  <Input
                    id="pw"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={mode === "in" ? "current-password" : "new-password"}
                    placeholder="Mínimo 6 caracteres"
                    className="h-11"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}

              {mode === "up" && (
                <label className="flex items-start gap-2.5 rounded-lg border border-border bg-slate-50/80 p-3 text-xs leading-relaxed text-muted-foreground">
                  <Checkbox
                    checked={acceptedLegal}
                    disabled={busy}
                    onCheckedChange={(v) => setAcceptedLegal(v === true)}
                    aria-label="Acepto los Términos de uso y la Política de Privacidad vigentes"
                    className="mt-0.5"
                  />
                  <span>
                    Acepto los{" "}
                    <Link to="/terminos" className="font-semibold text-[#0057FF] underline underline-offset-4">
                      Términos de uso ({LEGAL_VERSIONS.terms})
                    </Link>{" "}
                    y la{" "}
                    <Link to="/privacidad" className="font-semibold text-[#0057FF] underline underline-offset-4">
                      Política de Privacidad ({LEGAL_VERSIONS.privacy})
                    </Link>
                    , incluyendo el cumplimiento LOPNNA / COPPA para atletas menores de edad.
                  </span>
                </label>
              )}

              <Button
                type="submit"
                className="h-11 w-full text-sm font-semibold"
                disabled={busy || (mode === "up" && !acceptedLegal)}
              >
                {busy
                  ? "Procesando..."
                  : mode === "in"
                  ? "Entrar a mi club"
                  : mode === "up"
                  ? "Registrarme"
                  : "Enviar enlace de recuperación"}
              </Button>
            </form>

            {mode !== "reset" && (
              <>
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="time text-[10px] uppercase tracking-wider text-muted-foreground">o</span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full font-medium"
                  onClick={google}
                  disabled={busy}
                >
                  Continuar con Google
                </Button>
              </>
            )}

            <div className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
              {mode === "in" ? (
                <>
                  ¿Aún no tienes cuenta?{" "}
                  <button
                    type="button"
                    onClick={() => setMode("up")}
                    className="font-semibold text-[#0057FF] hover:underline"
                  >
                    Regístrate aquí
                  </button>
                </>
              ) : (
                <>
                  ¿Ya tienes acceso?{" "}
                  <button
                    type="button"
                    onClick={() => setMode("in")}
                    className="font-semibold text-[#0057FF] hover:underline"
                  >
                    Volver a iniciar sesión
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Acceso secundario a /demo en móvil (no compite con el botón primario) */}
        <div className="mx-auto flex w-full max-w-md items-center justify-between text-xs text-muted-foreground lg:justify-center">
          <span className="lg:hidden">¿Explorar antes de registrarte?</span>
          <Link to="/demo" className="font-semibold text-[#0057FF] hover:underline lg:hidden">
            Abrir Demo pública →
          </Link>
          <span className="hidden lg:inline">
            Sesión protegida · Datos cifrados por club
          </span>
        </div>
      </section>
    </main>
  );
}
