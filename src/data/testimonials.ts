export type Testimonial = {
  name: string;
  club: string;
  quote: string;
  logo?: string;
};

// Añade aquí únicamente testimonios reales con autorización de su autor.
// La portada mantiene la sección oculta mientras esta lista esté vacía.
export const testimonials: Testimonial[] = [];
