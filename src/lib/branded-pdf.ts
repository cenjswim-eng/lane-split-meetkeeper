import { nativeReportLayout, reportPrint } from './report-layout';
import { PDFDocument, StandardFonts, rgb, PDFString } from 'pdf-lib';
import { clubInitials, contrastInk, type ReportBrand } from './report-brand';

export async function brandPdf(file: File, brand: ReportBrand, title: string): Promise<File> {
  if (file.type !== 'application/pdf') return file;
  const source = await PDFDocument.load(await file.arrayBuffer());
  if (source.getKeywords()?.includes(nativeReportLayout)) return file;

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const color = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };

  const navy = color(reportPrint.navy);
  const royal = color(reportPrint.royal);
  const ink = color(reportPrint.ink);
  const muted = color(reportPrint.muted);
  const rule = color(reportPrint.rule);
  const primary = color(brand.primary || reportPrint.navy);
  const secondary = color(brand.secondary || reportPrint.royal);

  const safe = (s: string) => s.replace(/[^\x20-\xff]/g, ' ');
  const clip = (s: string, max: number, size: number) => {
    let v = safe(s);
    while (v && font.widthOfTextAtSize(v, size) > max) v = v.slice(0, -1);
    return v;
  };

  let logo: Awaited<ReturnType<typeof doc.embedPng>> | null = null;
  if (brand.logo) {
    try {
      logo = await doc.embedPng(brand.logo);
    } catch {
      logo = null;
    }
  }

  const pages = await doc.embedPages(source.getPages());
  pages.forEach((embedded, i) => {
    const width = embedded.width;
    const height = embedded.height;
    const page = doc.addPage([width, height]);
    const availableHeight = height - 86;
    const scale = Math.min(1, availableHeight / height);
    const drawW = width * scale;

    page.drawPage(embedded, { x: (width - drawW) / 2, y: 34, width: drawW, height: height * scale });

    // Barra superior corporativa
    page.drawRectangle({ x: 0, y: height - 47, width, height: 47, color: primary });
    page.drawRectangle({ x: 0, y: height - 47, width, height: 2.5, color: secondary });

    let x = 16;
    if (logo) {
      const dims = logo.scaleToFit(62, 30);
      page.drawImage(logo, {
        x: 16 + (62 - dims.width) / 2,
        y: height - 39 + (30 - dims.height) / 2,
        width: dims.width,
        height: dims.height,
      });
      x = 88;
    } else {
      // Fallback monogram badge
      page.drawRectangle({ x: 16, y: height - 38, width: 28, height: 28, color: navy });
      page.drawRectangle({ x: 16, y: height - 38, width: 3, height: 28, color: royal });
      const initials = safe(clubInitials(brand.name));
      const iw = bold.widthOfTextAtSize(initials, 11);
      page.drawText(initials, {
        x: 16 + (28 - iw) / 2 + 1,
        y: height - 28,
        size: 11,
        font: bold,
        color: rgb(1, 1, 1),
      });
      x = 54;
    }

    const headerInk = color(contrastInk(brand.primary || reportPrint.navy));
    page.drawText(clip(brand.name, width - x - 16, 12), {
      x,
      y: height - 20,
      size: 12,
      font: bold,
      color: headerInk,
    });
    page.drawText(clip(title, width - x - 16, 9), {
      x,
      y: height - 34,
      size: 9,
      font,
      color: headerInk,
    });

    page.drawLine({ start: { x: 16, y: 29 }, end: { x: width - 16, y: 29 }, thickness: 0.75, color: rule });
    page.drawText(clip([brand.location, brand.motto, brand.contact].filter(Boolean).join(' · '), width - 32, 7), {
      x: 16,
      y: 19,
      size: 7,
      font,
      color: ink,
    });

    const footerBrand = 'Generado con Swim Lane Coach';
    page.drawText(`${footerBrand} · ${new Date().toLocaleDateString('es-VE')}`, {
      x: 16,
      y: 8,
      size: 7,
      font,
      color: muted,
    });

    const link = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [16, 5, 16 + font.widthOfTextAtSize(footerBrand, 7), 15],
      Border: [0, 0, 0],
      A: { S: 'URI', URI: PDFString.of('https://swimlanecoach.app/?utm_source=report&utm_medium=referral&utm_campaign=pdf') },
    });
    page.node.addAnnot(doc.context.register(link));

    if (brand.demoMode) {
      page.drawText('MODO DEMO', {
        x: width / 2 - 18,
        y: 8,
        size: 6.5,
        font: bold,
        color: royal,
      });
    }

    const number = `Página ${i + 1} de ${pages.length}`;
    page.drawText(number, {
      x: width - 16 - font.widthOfTextAtSize(number, 7),
      y: 8,
      size: 7,
      font: bold,
      color: ink,
    });
  });

  doc.setTitle(safe(title));
  doc.setAuthor(safe(brand.name));
  doc.setCreator('Swim Lane Coach');
  return new File([new Uint8Array(await doc.save())], file.name, { type: 'application/pdf' });
}
