import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { Button } from './ui/button';
import preview from '@/assets/swim-lane-coach-preview.asset.json';
import { trackEvent } from '@/lib/marketing-analytics';

export const contactWhatsApp =
  'https://wa.me/584128503939?text=' +
  encodeURIComponent('Hola, quiero conocer los planes de Swim Lane Coach. Nombre: Club: País:');

export function FloatingWhatsApp() {
  return (
    <Button
      asChild
      size="icon"
      className="fixed bottom-6 right-5 z-30 size-12 rounded-full bg-[#0057FF] text-white shadow-md hover:bg-[#0B63CE]"
      title="Consultar por WhatsApp"
    >
      <a
        aria-label="Consultar por WhatsApp"
        href={contactWhatsApp}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackEvent('cta_click', { placement: 'floating_whatsapp' })}
      >
        <MessageCircle className="size-6" />
      </a>
    </Button>
  );
}

export function PublicCta() {
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        asChild
        size="lg"
        className="min-h-12 bg-[#0057FF] text-white hover:bg-[#0B63CE]"
        onClick={() => trackEvent('cta_click', { placement: 'public_demo' })}
      >
        <Link to="/demo">
          Explorar demo
          <ArrowRight />
        </Link>
      </Button>
      <Button
        asChild
        variant="outline"
        size="lg"
        className="min-h-12 border-[#061A33]/20 text-[#061A33] hover:bg-[#E8F3FC]"
      >
        <Link to="/contacto">Solicitar información</Link>
      </Button>
    </div>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#061A33] selection:bg-[#0057FF] selection:text-[#FFFFFF]">
      <header className="sticky top-0 z-20 border-b border-[rgba(6,26,51,0.12)] bg-[#FFFFFF]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-10">
          <Link to="/" className="flex items-center gap-2.5 font-bold tracking-[-0.02em] text-[#061A33]">
            <span className="inline-block h-4 w-1.5 bg-[#0057FF]" aria-hidden="true" />
            <span>
              Swim Lane <span className="text-[#0057FF]">Coach</span>
            </span>
          </Link>
          <nav aria-label="Páginas públicas" className="flex flex-wrap items-center gap-1">
            <Button asChild variant="ghost" className="text-[#475569] hover:bg-[#E8F3FC] hover:text-[#061A33]">
              <Link to="/funciones">Funciones</Link>
            </Button>
            <Button asChild variant="ghost" className="text-[#475569] hover:bg-[#E8F3FC] hover:text-[#061A33]">
              <Link to="/calculadora-puntos-aqua">Calculadora AQUA</Link>
            </Button>
            <Button asChild variant="ghost" className="text-[#475569] hover:bg-[#E8F3FC] hover:text-[#061A33]">
              <Link to="/blog">Recursos</Link>
            </Button>
            <Button asChild className="ml-1 bg-[#0057FF] text-white hover:bg-[#0B63CE]">
              <Link to="/demo">Demo</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main className="bg-[#F8FAFC]">{children}</main>
      <footer className="border-t border-[rgba(6,26,51,0.12)] bg-[#FFFFFF]">
        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-10">
          <figure className="mb-6 max-w-sm">
            <Link to="/demo">
              <img
                src={preview.url}
                alt="Panel de la demo Swim Lane Coach con datos ficticios"
                width={1200}
                height={630}
                loading="lazy"
                className="w-full rounded-md border border-[rgba(6,26,51,0.12)]"
              />
            </Link>
            <figcaption className="mt-2 text-xs text-[#475569]">Demo pública · Datos ficticios</figcaption>
          </figure>
          <p className="font-semibold text-[#061A33]">Swim Lane Coach</p>
          <p className="mt-2 text-xs text-[#475569]">Compatible con Meet Manager y Team Manager</p>
          <nav aria-label="Recursos y contacto" className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm text-[#475569]">
            <Link to="/calculadora-puntos-aqua" className="hover:text-[#0057FF]">Calculadora AQUA</Link>
            <Link to="/para-entrenadores" className="hover:text-[#0057FF]">Para entrenadores</Link>
            <Link to="/para-clubes" className="hover:text-[#0057FF]">Para clubes</Link>
            <Link to="/como-funciona" className="hover:text-[#0057FF]">Cómo funciona</Link>
            <Link to="/preguntas-frecuentes" className="hover:text-[#0057FF]">Preguntas frecuentes</Link>
            <Link to="/contacto" className="hover:text-[#0057FF]">Contacto</Link>
            <Link to="/blog" className="hover:text-[#0057FF]">Blog</Link>
            <Link to="/privacidad" className="hover:text-[#0057FF]">Privacidad</Link>
            <Link to="/terminos" className="hover:text-[#0057FF]">Términos</Link>
          </nav>
        </div>
      </footer>
      <FloatingWhatsApp />
    </div>
  );
}
