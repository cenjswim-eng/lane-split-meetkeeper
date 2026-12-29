import type { jsPDF } from 'jspdf';
import { clubInitials, neutralBrand, type ReportBrand } from './report-brand';

/** Print palette aligned 1:1 with the unified Dashboard athletic blue design system. */
export const reportPrint = {
  navy: '#061A33',
  royal: '#0057FF',
  sky: '#0EA5E9',
  ice: '#E8F3FC',
  ink: '#0F172A',
  muted: '#64748B',
  rule: '#E2E8F0',
  surface: '#F8FAFC',
  paper: '#FFFFFF',
  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',
};

export const nativeReportLayout = 'swim-lane-coach-editorial-v1';

const clipText = (doc: jsPDF, text: string, maxWidth: number): string => {
  if (!text) return '';
  if (typeof doc.getTextWidth !== 'function') return text;
  let value = text;
  while (value.length > 3 && doc.getTextWidth(value) > maxWidth) {
    value = value.slice(0, -1);
  }
  return value === text ? text : `${value.slice(0, Math.max(0, value.length - 3))}...`;
};

/** Renders club PNG logo or clean initials emblem fallback when absent or invalid. */
export function drawClubLogoOrInitials(
  doc: jsPDF,
  identity: ReportBrand,
  x: number,
  y: number,
  boxW: number,
  boxH: number
) {
  if (identity.logo) {
    try {
      const image = doc.getImageProperties(identity.logo);
      const scale = Math.min(boxW / image.width, boxH / image.height);
      const drawW = image.width * scale;
      const drawH = image.height * scale;
      doc.addImage(identity.logo, 'PNG', x + (boxW - drawW) / 2, y + (boxH - drawH) / 2, drawW, drawH);
      return;
    } catch {
      /* Fallback to clean initials emblem when stored logo cannot be decoded. */
    }
  }

  doc.setFillColor(reportPrint.navy);
  if (typeof doc.roundedRect === 'function') {
    doc.roundedRect(x, y, boxW, boxH, 1.5, 1.5, 'F');
  } else {
    doc.rect(x, y, boxW, boxH, 'F');
  }
  doc.setFillColor(reportPrint.royal);
  doc.rect(x, y, 1.4, boxH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.min(11, boxH * 0.65));
  doc.setTextColor('#FFFFFF');
  doc.text(clubInitials(identity.name), x + boxW / 2 + 0.5, y + boxH / 2 + 1.8, { align: 'center' });
}

export function reportHeading(doc: jsPDF, title: string, subtitle: string, brand?: ReportBrand) {
  const identity = brand ?? neutralBrand();
  const width = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const accentColor = identity.secondary || reportPrint.royal;

  doc.setProperties({ title, author: identity.name, creator: 'Swim Lane Coach', keywords: nativeReportLayout });

  // Barra superior corporativa: Azul Piscina Profundo + acento Azul Carril
  doc.setFillColor(reportPrint.navy);
  doc.rect(0, 0, width, 2.2, 'F');
  doc.setFillColor(accentColor);
  doc.rect(width - 56, 0, 56, 2.2, 'F');

  // Izquierda: Emblem (Logo / Iniciales) + Nombre del Club + Metadatos
  drawClubLogoOrInitials(doc, identity, marginX, 5.5, 14, 14);
  const leftTextX = marginX + 17.5;
  const leftMaxW = width * 0.42 - 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(reportPrint.navy);
  doc.text(clipText(doc, identity.name.toUpperCase(), leftMaxW), leftTextX, 11);

  const clubSub = [identity.location, identity.motto].filter(Boolean).join(' · ') || 'Club Deportivo · Registro Oficial';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(reportPrint.muted);
  doc.text(clipText(doc, clubSub, leftMaxW), leftTextX, 16);

  // Derecha: Título del reporte + Período/Evento + Fecha de emisión
  const rightX = width - marginX;
  const rightMaxW = width * 0.54;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(reportPrint.navy);
  const titleLines = (doc.splitTextToSize(title, rightMaxW) as string[]).slice(0, 2);
  doc.text(titleLines, rightX, 10.5, { align: 'right' });

  const issuedLabel = `Emitido: ${new Date().toLocaleDateString('es-VE')}`;
  const rightSub = subtitle ? `${subtitle} · ${issuedLabel}` : issuedLabel;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(reportPrint.muted);
  const subY = 10.5 + titleLines.length * 4.6 + 0.5;
  const subLines = (doc.splitTextToSize(rightSub, rightMaxW) as string[]).slice(0, 2);
  doc.text(subLines, rightX, subY, { align: 'right' });

  const ruleY = Math.max(23.5, subY + subLines.length * 3.6 + 1.5);
  doc.setDrawColor(reportPrint.royal);
  doc.setLineWidth(0.5);
  doc.line(marginX, ruleY, rightX, ruleY);

  return ruleY + 5;
}

export function reportMetrics(
  doc: jsPDF,
  metrics: readonly { label: string; value: string }[],
  y: number,
  brand?: ReportBrand
) {
  if (!metrics.length) return y;
  const width = (doc.internal.pageSize.getWidth() - 28) / metrics.length;
  const accent = brand?.primary ?? reportPrint.royal;
  metrics.forEach((metric, i) => {
    const x = 14 + i * width;
    const cardW = width - 3;
    doc.setFillColor(reportPrint.surface);
    doc.setDrawColor(reportPrint.rule);
    doc.setLineWidth(0.25);
    if (typeof doc.roundedRect === 'function') {
      doc.roundedRect(x, y, cardW, 19, 1.2, 1.2, 'FD');
    } else {
      doc.rect(x, y, cardW, 19, 'FD');
    }
    doc.setFillColor(accent);
    doc.rect(x, y + 2, 1.2, 15, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(reportPrint.muted);
    doc.text(clipText(doc, metric.label.toUpperCase(), cardW - 8), x + 4.5, y + 6.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14.5);
    doc.setTextColor(reportPrint.navy);
    doc.text(clipText(doc, metric.value, cardW - 8), x + 4.5, y + 14.5);
  });
  return y + 24.5;
}

export function finishReport(doc: jsPDF, brand?: ReportBrand) {
  const identity = brand ?? neutralBrand();
  const totalPages = doc.getNumberOfPages();
  const accentColor = identity.secondary || reportPrint.royal;

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();

    // Garantizar barra superior consistente en páginas adicionales
    doc.setFillColor(reportPrint.navy);
    doc.rect(0, 0, width, 2.2, 'F');
    doc.setFillColor(accentColor);
    doc.rect(width - 56, 0, 56, 2.2, 'F');

    // Pie de página limpio y alineado
    doc.setDrawColor(reportPrint.rule);
    doc.setLineWidth(0.25);
    doc.line(14, height - 11, width - 14, height - 11);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(reportPrint.navy);
    const footerBrandText = 'Generado con Swim Lane Coach';
    doc.textWithLink(footerBrandText, 14, height - 5.5, {
      url: 'https://swimlanecoach.app/?utm_source=report&utm_medium=referral&utm_campaign=pdf',
    });

    let centerStart = 58;
    if (identity.demoMode) {
      const badgeX = 14 + (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(footerBrandText) + 3 : 40);
      doc.setFillColor(reportPrint.ice);
      if (typeof doc.roundedRect === 'function') {
        doc.roundedRect(badgeX, height - 8.6, 18, 4.2, 0.8, 0.8, 'F');
      } else {
        doc.rect(badgeX, height - 8.6, 18, 4.2, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6);
      doc.setTextColor(reportPrint.royal);
      doc.text('MODO DEMO', badgeX + 9, height - 5.8, { align: 'center' });
      centerStart = badgeX + 22;
    }

    const context = [identity.contact, identity.location].filter(Boolean).join(' · ') || identity.name;
    const generatedAt = `${new Date().toLocaleDateString('es-VE')}`;
    const centerAvailable = Math.max(30, width - 14 - 30 - centerStart);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(reportPrint.muted);
    doc.text(clipText(doc, `${context} · ${generatedAt}`, centerAvailable), centerStart, height - 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(reportPrint.navy);
    doc.text(`Página ${page} de ${totalPages}`, width - 14, height - 5.5, { align: 'right' });
  }
}
