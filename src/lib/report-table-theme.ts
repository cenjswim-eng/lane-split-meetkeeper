import type { jsPDF } from 'jspdf';
import autoTable, { type UserOptions } from 'jspdf-autotable';
import { reportPrint } from './report-layout';
import { contrastInk, type ReportBrand } from './report-brand';

const brands = new WeakMap<jsPDF, ReportBrand>();
const editorial = new WeakSet<jsPDF>();

export function setProfessionalReportTheme(doc: jsPDF) {
  editorial.add(doc);
}

export function setReportTableBrand(doc: jsPDF, brand?: ReportBrand) {
  if (brand) brands.set(doc, brand);
}

export function brandedTable(doc: jsPDF, options: UserOptions) {
  const brand = brands.get(doc);
  const headFill = brand?.primary ? brand.primary : reportPrint.navy;
  const headText = brand?.primary ? contrastInk(brand.primary) : '#FFFFFF';

  const baseOptions: UserOptions = editorial.has(doc)
    ? {
        ...options,
        theme: options.theme ?? 'striped',
        showHead: options.showHead ?? 'everyPage',
        rowPageBreak: options.rowPageBreak ?? 'avoid',
        margin: {
          left: 14,
          right: 14,
          top: 28,
          bottom: 18,
          ...(typeof options.margin === 'object' ? options.margin : {}),
        },
        styles: {
          font: 'helvetica',
          fontSize: 8,
          textColor: reportPrint.ink,
          cellPadding: 2.6,
          overflow: 'linebreak',
          lineColor: reportPrint.rule,
          lineWidth: 0.15,
          ...options.styles,
        },
        alternateRowStyles: {
          fillColor: reportPrint.surface,
          ...options.alternateRowStyles,
        },
        headStyles: {
          cellPadding: 3,
          fontStyle: 'bold',
          fontSize: 8,
          fillColor: headFill,
          textColor: headText,
          ...options.headStyles,
        },
      }
    : {
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        ...options,
        styles: {
          font: 'helvetica',
          textColor: reportPrint.ink,
          lineColor: reportPrint.rule,
          overflow: 'linebreak',
          ...options.styles,
        },
        alternateRowStyles: {
          fillColor: reportPrint.surface,
          ...options.alternateRowStyles,
        },
        headStyles: {
          fontStyle: 'bold',
          fillColor: headFill,
          textColor: headText,
          ...options.headStyles,
        },
      };

  return autoTable(doc, baseOptions);
}
