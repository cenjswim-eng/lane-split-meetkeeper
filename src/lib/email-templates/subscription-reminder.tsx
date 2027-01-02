import { Body, Button, Container, Head, Heading, Hr, Html, Preview, Section, Text } from '@react-email/components';
import type { TemplateEntry } from './registry';

interface SubscriptionReminderProps {
  clubName?: string;
  planLabel?: string;
  expiryLabel?: string;
  daysLabel?: string;
  message?: string;
  renewUrl?: string;
}

function SubscriptionReminder({
  clubName = 'Tu club',
  planLabel = 'Plan Club',
  expiryLabel = 'próximamente',
  daysLabel = 'Quedan 2 días',
  message = 'Te recordamos que tu suscripción de Swim Lane Coach está próxima a vencer.',
  renewUrl = 'https://wa.me/584128503939',
}: SubscriptionReminderProps) {
  return (
    <Html lang="es">
      <Head />
      <Preview>Recordatorio de renovación: {clubName} ({daysLabel})</Preview>
      <Body style={{ backgroundColor: '#0B192C', fontFamily: 'Arial, Helvetica, sans-serif', padding: '24px 12px' }}>
        <Container style={{ backgroundColor: '#11253E', border: '1px solid #234268', borderRadius: '12px', padding: '28px', maxWidth: '580px' }}>
          <Text style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', color: '#38BDF8', textTransform: 'uppercase', margin: '0 0 8px' }}>
            Swim Lane Coach · Recordatorio de Renovación
          </Text>
          <Heading style={{ fontSize: '20px', color: '#F1F5F9', margin: '0 0 12px' }}>
            {clubName}
          </Heading>
          <Section style={{ backgroundColor: '#0E2036', borderLeft: '4px solid #38BDF8', borderRadius: '6px', padding: '12px 16px', marginBottom: '18px' }}>
            <Text style={{ fontSize: '13px', color: '#E2E8F0', margin: '0 0 4px' }}>
              <strong>Plan:</strong> {planLabel}
            </Text>
            <Text style={{ fontSize: '13px', color: '#E2E8F0', margin: '0 0 4px' }}>
              <strong>Estado:</strong> {daysLabel}
            </Text>
            <Text style={{ fontSize: '13px', color: '#E2E8F0', margin: 0 }}>
              <strong>Fecha límite:</strong> {expiryLabel}
            </Text>
          </Section>
          <Text style={{ fontSize: '14px', lineHeight: '1.6', color: '#CBD5E1', whiteSpace: 'pre-line', margin: '0 0 22px' }}>
            {message}
          </Text>
          <Button
            href={renewUrl}
            style={{ backgroundColor: '#059669', color: '#FFFFFF', fontWeight: 700, fontSize: '14px', padding: '12px 22px', borderRadius: '8px', textDecoration: 'none' }}
          >
            Renovar por WhatsApp
          </Button>
          <Hr style={{ borderColor: '#234268', margin: '24px 0 12px' }} />
          <Text style={{ fontSize: '11px', color: '#94A3B8', margin: 0 }}>
            Todos tus atletas, torneos y marcas históricas se conservan de forma segura en la plataforma.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: SubscriptionReminder,
  subject: (data: SubscriptionReminderProps) =>
    `Recordatorio de renovación: ${data.clubName || 'Tu club'} (${data.daysLabel || 'próximo a vencer'})`,
  displayName: 'Recordatorio de renovación (2 días)',
  previewData: {
    clubName: 'Club Horizonte',
    planLabel: 'Plan CLUB',
    expiryLabel: '04 ene 2027',
    daysLabel: 'Quedan 2 días',
    message: 'Hola equipo, te recordamos amablemente que la suscripción de Club Horizonte vence en 2 días. Renueva a tiempo para mantener el servicio activo.',
    renewUrl: 'https://wa.me/584128503939',
  },
} satisfies TemplateEntry;
