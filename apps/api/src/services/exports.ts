import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Bidi } from 'bidi-js';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { AnalyticsSummaryDTO } from './analytics.js';

const require = createRequire(import.meta.url);
const arabicReshaper = require('arabic-reshaper') as {
  convertArabic: (text: string) => string;
};
const bidiFactory = require('bidi-js') as () => Bidi;
const bidi = bidiFactory();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveArabicFontPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts/tahoma.ttf'),
    path.resolve(process.cwd(), 'apps/api/assets/fonts/tahoma.ttf'),
    path.resolve(process.cwd(), 'assets/fonts/tahoma.ttf'),
    'C:\\Windows\\Fonts\\tahoma.ttf',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function resolveArabicBoldFontPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts/tahomabd.ttf'),
    path.resolve(process.cwd(), 'apps/api/assets/fonts/tahomabd.ttf'),
    path.resolve(process.cwd(), 'assets/fonts/tahomabd.ttf'),
    'C:\\Windows\\Fonts\\tahomabd.ttf',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Reshapes Arabic glyphs and applies Unicode Bidirectional reordering for PDFKit rendering.
 */
export function shapeArabicForPdf(text: string): string {
  if (!text) return '';
  if (!ARABIC_CHAR_RE.test(text)) return text;
  const shaped = arabicReshaper.convertArabic(text);
  const levels = bidi.getEmbeddingLevels(shaped, 'rtl');
  return bidi.getReorderedString(shaped, levels);
}

function fmtMoney(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (raw.includes('"') || raw.includes(',') || raw.includes('\n') || raw.includes('\r')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Generates UTF-8 BOM CSV for Arabic/English Excel compatibility.
 */
export function buildAnalyticsCsv(
  summary: AnalyticsSummaryDTO,
  locale: 'en' | 'ar' = 'en'
): Buffer {
  const isAr = locale === 'ar';
  const lines: string[] = [];

  lines.push(
    [
      isAr ? 'القسم' : 'Section',
      isAr ? 'المؤشر / البند' : 'Metric / Item',
      isAr ? 'القيمة' : 'Value',
      isAr ? 'العملة' : 'Currency',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const k = summary.kpis;
  const kpiRows: Array<[string, string | number, string]> = [
    [isAr ? 'إجمالي المدفوعات المؤكدة' : 'Gross Paid Revenue', (k.grossPaidMinor / 100).toFixed(2), summary.currency],
    [isAr ? 'المبالغ المستردة' : 'Refunded Amount', (k.refundedMinor / 100).toFixed(2), summary.currency],
    [isAr ? 'صافي الإيرادات' : 'Net Revenue', (k.netRevenueMinor / 100).toFixed(2), summary.currency],
    [isAr ? 'إجمالي الطلبات' : 'Total Orders', k.totalOrders, ''],
    [isAr ? 'الطلبات النشطة' : 'Active Orders', k.activeOrders, ''],
    [isAr ? 'الطلبات المكتملة' : 'Completed Orders', k.completedOrders, ''],
    [isAr ? 'الطلبات الملغاة' : 'Cancelled Orders', k.cancelledOrders, ''],
    [isAr ? 'الطلبات المرتجعة' : 'Returned Orders', k.returnedOrders, ''],
    [isAr ? 'متوسط قيمة الطلب' : 'Average Order Value', (k.averageOrderValueMinor / 100).toFixed(2), summary.currency],
    [isAr ? 'حوالات قيد المراجعة' : 'Pending Verifications', k.pendingVerificationCount, ''],
    [isAr ? 'تنبيهات انخفاض المخزون' : 'Low Stock Alerts', k.lowStockCount, ''],
  ];

  for (const [label, val, curr] of kpiRows) {
    lines.push([isAr ? 'ملخص الأداء' : 'KPI Summary', label, val, curr].map(escapeCsvCell).join(','));
  }

  lines.push('');
  lines.push(
    [
      isAr ? 'الفرع' : 'Branch',
      isAr ? 'عدد الطلبات' : 'Orders',
      isAr ? 'إجمالي المدفوعات' : 'Gross Paid',
      isAr ? 'المرتجعات/الاسترداد' : 'Refunded',
      isAr ? 'صافي الإيرادات' : 'Net Revenue',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const b of summary.revenueByBranch) {
    lines.push(
      [
        `${b.branchCode} - ${isAr ? b.branchNameAr : b.branchNameEn}`,
        b.orderCount,
        (b.grossPaidMinor / 100).toFixed(2),
        (b.refundedMinor / 100).toFixed(2),
        (b.netRevenueMinor / 100).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(
    [
      isAr ? 'التاريخ' : 'Date',
      isAr ? 'الطلبات' : 'Orders',
      isAr ? 'إجمالي المدفوعات' : 'Gross Paid',
      isAr ? 'المسترد' : 'Refunded',
      isAr ? 'صافي الإيرادات' : 'Net Revenue',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const d of summary.dailyRevenue) {
    lines.push(
      [
        d.date,
        d.ordersCount,
        (d.grossPaidMinor / 100).toFixed(2),
        (d.refundedMinor / 100).toFixed(2),
        (d.netRevenueMinor / 100).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csvBody = '\uFEFF' + lines.join('\r\n');
  return Buffer.from(csvBody, 'utf8');
}

/**
 * Generates a real multi-sheet XLSX workbook using ExcelJS.
 */
export async function buildAnalyticsXlsx(
  summary: AnalyticsSummaryDTO,
  locale: 'en' | 'ar' = 'en'
): Promise<Buffer> {
  const isAr = locale === 'ar';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Enterprise E-Commerce Platform';
  wb.created = new Date();

  // Sheet 1: KPI Summary
  const summarySheet = wb.addWorksheet(isAr ? 'ملخص الأداء' : 'KPI Summary', {
    views: [{ rightToLeft: isAr }],
  });
  summarySheet.columns = [
    { header: isAr ? 'المؤشر' : 'Metric', key: 'metric', width: 34 },
    { header: isAr ? 'القيمة' : 'Value', key: 'value', width: 22 },
    { header: isAr ? 'الوحدة' : 'Unit', key: 'unit', width: 14 },
  ];
  summarySheet.getRow(1).font = { bold: true };

  const k = summary.kpis;
  summarySheet.addRows([
    { metric: isAr ? 'إجمالي المدفوعات المؤكدة' : 'Gross Paid Revenue', value: Number((k.grossPaidMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'إجمالي المبالغ المستردة' : 'Refunded Amount', value: Number((k.refundedMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'صافي الإيرادات' : 'Net Revenue', value: Number((k.netRevenueMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'إجمالي الطلبات' : 'Total Orders', value: k.totalOrders, unit: 'orders' },
    { metric: isAr ? 'الطلبات النشطة' : 'Active Orders', value: k.activeOrders, unit: 'orders' },
    { metric: isAr ? 'الطلبات المكتملة' : 'Completed Orders', value: k.completedOrders, unit: 'orders' },
    { metric: isAr ? 'الطلبات الملغاة' : 'Cancelled Orders', value: k.cancelledOrders, unit: 'orders' },
    { metric: isAr ? 'الطلبات المرتجعة' : 'Returned Orders', value: k.returnedOrders, unit: 'orders' },
    { metric: isAr ? 'متوسط قيمة الطلب' : 'Average Order Value', value: Number((k.averageOrderValueMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'حوالات بانتظار التحقق' : 'Pending Payment Verifications', value: k.pendingVerificationCount, unit: 'tx' },
    { metric: isAr ? 'قيمة الحوالات قيد المراجعة' : 'Pending Verification Value', value: Number((k.pendingVerificationMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'الدفع عند الاستلام المحصل' : 'COD Collected', value: Number((k.codCollectedMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'الدفع عند الاستلام المعلق' : 'COD Pending', value: Number((k.codPendingMinor / 100).toFixed(2)), unit: summary.currency },
    { metric: isAr ? 'تنبيهات انخفاض المخزون' : 'Low Stock Alerts', value: k.lowStockCount, unit: 'SKUs' },
  ]);

  // Sheet 2: Branches & Payment Methods
  const branchSheet = wb.addWorksheet(isAr ? 'الفروع وطرق الدفع' : 'Branches & Methods', {
    views: [{ rightToLeft: isAr }],
  });
  branchSheet.columns = [
    { header: isAr ? 'الرمز' : 'Code', key: 'code', width: 16 },
    { header: isAr ? 'الاسم' : 'Name', key: 'name', width: 32 },
    { header: isAr ? 'الطلبات / المعاملات' : 'Count', key: 'count', width: 16 },
    { header: isAr ? 'الإجمالي المدفوع' : 'Gross Paid', key: 'gross', width: 18 },
    { header: isAr ? 'المسترد' : 'Refunded', key: 'refunded', width: 18 },
    { header: isAr ? 'صافي الإيرادات' : 'Net Revenue', key: 'net', width: 18 },
  ];
  branchSheet.getRow(1).font = { bold: true };
  for (const b of summary.revenueByBranch) {
    branchSheet.addRow({
      code: b.branchCode,
      name: isAr ? b.branchNameAr : b.branchNameEn,
      count: b.orderCount,
      gross: Number((b.grossPaidMinor / 100).toFixed(2)),
      refunded: Number((b.refundedMinor / 100).toFixed(2)),
      net: Number((b.netRevenueMinor / 100).toFixed(2)),
    });
  }
  branchSheet.addRow({});
  for (const m of summary.revenueByPaymentMethod) {
    branchSheet.addRow({
      code: m.methodCode,
      name: isAr ? m.methodNameAr : m.methodNameEn,
      count: m.txCount,
      gross: Number((m.grossPaidMinor / 100).toFixed(2)),
      refunded: Number((m.refundedMinor / 100).toFixed(2)),
      net: Number((m.netRevenueMinor / 100).toFixed(2)),
    });
  }

  // Sheet 3: Daily Revenue & Top Products
  const dailySheet = wb.addWorksheet(isAr ? 'الإيرادات اليومية' : 'Daily & Products', {
    views: [{ rightToLeft: isAr }],
  });
  dailySheet.columns = [
    { header: isAr ? 'التاريخ / SKU' : 'Date / SKU', key: 'col1', width: 22 },
    { header: isAr ? 'البيان' : 'Detail', key: 'col2', width: 32 },
    { header: isAr ? 'الطلبات / الكمية' : 'Orders / Units', key: 'col3', width: 16 },
    { header: isAr ? 'الإجمالي' : 'Gross', key: 'col4', width: 16 },
    { header: isAr ? 'المسترد' : 'Refunded', key: 'col5', width: 16 },
    { header: isAr ? 'الصافي' : 'Net', key: 'col6', width: 16 },
  ];
  dailySheet.getRow(1).font = { bold: true };
  for (const d of summary.dailyRevenue) {
    dailySheet.addRow({
      col1: d.date,
      col2: isAr ? 'إيراد يومي' : 'Daily Revenue',
      col3: d.ordersCount,
      col4: Number((d.grossPaidMinor / 100).toFixed(2)),
      col5: Number((d.refundedMinor / 100).toFixed(2)),
      col6: Number((d.netRevenueMinor / 100).toFixed(2)),
    });
  }
  if (summary.topProducts.length > 0) {
    dailySheet.addRow({});
    for (const p of summary.topProducts) {
      dailySheet.addRow({
        col1: p.sku,
        col2: isAr ? p.productNameAr : p.productNameEn,
        col3: p.unitsSold,
        col4: Number((p.revenueMinor / 100).toFixed(2)),
        col5: 0,
        col6: Number((p.revenueMinor / 100).toFixed(2)),
      });
    }
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

/**
 * Generates a bilingual Arabic/English PDF analytics report with embedded Tahoma TTF,
 * arabic-reshaper, and bidi-js.
 */
export async function buildAnalyticsPdf(
  summary: AnalyticsSummaryDTO,
  locale: 'en' | 'ar' = 'en',
  businessName?: { nameEn: string; nameAr: string }
): Promise<Buffer> {
  const isAr = locale === 'ar';
  const regularFont = resolveArabicFontPath();
  const boldFont = resolveArabicBoldFontPath() ?? regularFont;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (regularFont) {
      doc.registerFont('Regular', regularFont);
      doc.registerFont('Bold', boldFont ?? regularFont);
      doc.font('Regular');
    }

    const txt = (s: string) => (isAr ? shapeArabicForPdf(s) : s);
    const align = isAr ? 'right' : 'left';

    const title = isAr
      ? `تقرير تحليلات الإيرادات والأداء — ${businessName?.nameAr ?? 'المتجر الإلكتروني'}`
      : `Net Revenue & Commerce Analytics Report — ${businessName?.nameEn ?? 'Enterprise Store'}`;

    if (boldFont) doc.font('Bold');
    doc.fontSize(16).fillColor('#0f172a').text(txt(title), { align });
    if (regularFont) doc.font('Regular');

    doc.moveDown(0.3);
    const subtitle = isAr
      ? `تاريخ التقرير: ${new Date().toISOString().slice(0, 10)} | العملة: ${summary.currency}`
      : `Generated: ${new Date().toISOString().slice(0, 10)} | Currency: ${summary.currency}`;
    doc.fontSize(10).fillColor('#475569').text(txt(subtitle), { align });
    doc.moveDown(1);

    // KPI section
    if (boldFont) doc.font('Bold');
    doc.fontSize(12).fillColor('#0f766e').text(txt(isAr ? 'مؤشرات الأداء الرئيسية (صافي الإيرادات)' : 'Key Performance Indicators (Net Revenue)'), { align });
    if (regularFont) doc.font('Regular');
    doc.moveDown(0.4);

    const k = summary.kpis;
    const kpiLines = isAr
      ? [
          `إجمالي المدفوعات المؤكدة: ${fmtMoney(k.grossPaidMinor, summary.currency)}`,
          `إجمالي المبالغ المستردة: ${fmtMoney(k.refundedMinor, summary.currency)}`,
          `صافي الإيرادات (مستثنياً الملغى والمسترد والمرفوض): ${fmtMoney(k.netRevenueMinor, summary.currency)}`,
          `إجمالي الطلبات: ${k.totalOrders} (مكتمل: ${k.completedOrders} | نشط: ${k.activeOrders} | ملغى: ${k.cancelledOrders} | مرتجع: ${k.returnedOrders})`,
          `متوسط قيمة الطلب: ${fmtMoney(k.averageOrderValueMinor, summary.currency)}`,
          `حوالات بانتظار المراجعة: ${k.pendingVerificationCount} (${fmtMoney(k.pendingVerificationMinor, summary.currency)})`,
        ]
      : [
          `Gross Paid Revenue: ${fmtMoney(k.grossPaidMinor, summary.currency)}`,
          `Refunded Amount: ${fmtMoney(k.refundedMinor, summary.currency)}`,
          `Net Revenue (excl. cancelled/returned/declined/expired): ${fmtMoney(k.netRevenueMinor, summary.currency)}`,
          `Orders: ${k.totalOrders} total (${k.completedOrders} completed, ${k.activeOrders} active, ${k.cancelledOrders} cancelled, ${k.returnedOrders} returned)`,
          `Average Order Value: ${fmtMoney(k.averageOrderValueMinor, summary.currency)}`,
          `Pending Manual Verifications: ${k.pendingVerificationCount} (${fmtMoney(k.pendingVerificationMinor, summary.currency)})`,
        ];

    doc.fontSize(10).fillColor('#1e293b');
    for (const line of kpiLines) {
      doc.text(txt(line), { align });
      doc.moveDown(0.25);
    }

    doc.moveDown(0.8);
    if (boldFont) doc.font('Bold');
    doc.fontSize(12).fillColor('#0f766e').text(txt(isAr ? 'الإيرادات حسب الفرع' : 'Revenue by Branch'), { align });
    if (regularFont) doc.font('Regular');
    doc.moveDown(0.4);

    doc.fontSize(10).fillColor('#1e293b');
    if (summary.revenueByBranch.length === 0) {
      doc.text(txt(isAr ? 'لا توجد فروع مسجلة.' : 'No branches found.'), { align });
    } else {
      for (const b of summary.revenueByBranch) {
        const line = isAr
          ? `${b.branchCode} (${b.branchNameAr}): طلبات ${b.orderCount} | إجمالي ${fmtMoney(b.grossPaidMinor, summary.currency)} | صافي ${fmtMoney(b.netRevenueMinor, summary.currency)}`
          : `${b.branchCode} (${b.branchNameEn}): ${b.orderCount} orders | Gross ${fmtMoney(b.grossPaidMinor, summary.currency)} | Refunded ${fmtMoney(b.refundedMinor, summary.currency)} | Net ${fmtMoney(b.netRevenueMinor, summary.currency)}`;
        doc.text(txt(line), { align });
        doc.moveDown(0.25);
      }
    }

    if (summary.revenueByPaymentMethod.length > 0) {
      doc.moveDown(0.8);
      if (boldFont) doc.font('Bold');
      doc.fontSize(12).fillColor('#0f766e').text(txt(isAr ? 'الإيرادات حسب وسيلة الدفع' : 'Revenue by Payment Method'), { align });
      if (regularFont) doc.font('Regular');
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#1e293b');
      for (const m of summary.revenueByPaymentMethod) {
        const line = isAr
          ? `${m.methodNameAr} (${m.methodCode}): ${m.txCount} معاملة | صافي ${fmtMoney(m.netRevenueMinor, summary.currency)}`
          : `${m.methodNameEn} (${m.methodCode}): ${m.txCount} tx | Net ${fmtMoney(m.netRevenueMinor, summary.currency)}`;
        doc.text(txt(line), { align });
        doc.moveDown(0.25);
      }
    }

    if (summary.topProducts.length > 0) {
      doc.moveDown(0.8);
      if (boldFont) doc.font('Bold');
      doc.fontSize(12).fillColor('#0f766e').text(txt(isAr ? 'أكثر المنتجات مبيعاً' : 'Top Selling Products'), { align });
      if (regularFont) doc.font('Regular');
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#1e293b');
      for (const p of summary.topProducts) {
        const line = isAr
          ? `${p.productNameAr} (${p.sku}): ${p.unitsSold} قطعة | ${fmtMoney(p.revenueMinor, summary.currency)}`
          : `${p.productNameEn} (${p.sku}): ${p.unitsSold} units | ${fmtMoney(p.revenueMinor, summary.currency)}`;
        doc.text(txt(line), { align });
        doc.moveDown(0.25);
      }
    }

    doc.end();
  });
}
