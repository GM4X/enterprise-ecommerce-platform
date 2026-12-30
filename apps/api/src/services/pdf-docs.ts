import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { formatMinorCurrency } from '@ecommerce/shared';
import type { DbExecutor } from '../db/client.js';
import type { ResolvedAuthContext } from '../security/sessions.js';
import { getOrderDetailForTracking } from './oms.js';

const require = createRequire(import.meta.url);

interface ArabicReshaperModule {
  convertArabic(text: string): string;
}

interface BidiInstance {
  getEmbeddingLevels(text: string, dir?: 'ltr' | 'rtl' | 'auto'): unknown;
  getReorderedString(text: string, embeddingLevels: unknown): string;
}

type BidiFactory = () => BidiInstance;

const arabicReshaper = require('arabic-reshaper') as ArabicReshaperModule;
const bidiFactory = require('bidi-js') as BidiFactory;
const bidi = bidiFactory();

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function shapePdfText(text: string): string {
  if (!text) return '';
  if (!ARABIC_CHAR_REGEX.test(text)) {
    return text;
  }
  const reshaped = arabicReshaper.convertArabic(text);
  const levels = bidi.getEmbeddingLevels(reshaped, 'rtl');
  return bidi.getReorderedString(reshaped, levels);
}

function resolveFontPaths(): { regular: string; bold: string } {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts'),
    path.resolve(process.cwd(), 'apps/api/assets/fonts'),
    path.resolve(process.cwd(), 'assets/fonts'),
  ];

  for (const dir of candidates) {
    const regular = path.join(dir, 'tahoma.ttf');
    const bold = path.join(dir, 'tahomabd.ttf');
    if (fs.existsSync(regular)) {
      return {
        regular,
        bold: fs.existsSync(bold) ? bold : regular,
      };
    }
  }

  throw new Error('Arabic-capable Tahoma TTF font not found in apps/api/assets/fonts');
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));
    doc.end();
  });
}

async function loadBusinessHeader(db: DbExecutor) {
  const row = await db.get<{
    name_en: string;
    name_ar: string;
    support_email: string | null;
    support_phone: string | null;
    address_en: string | null;
    address_ar: string | null;
  }>(
    'SELECT name_en, name_ar, support_email, support_phone, address_en, address_ar FROM business_profile LIMIT 1'
  );
  return {
    nameEn: row?.name_en ?? 'Enterprise Store',
    nameAr: row?.name_ar ?? 'المتجر الإلكتروني',
    supportEmail: row?.support_email ?? '',
    supportPhone: row?.support_phone ?? '',
    addressEn: row?.address_en ?? '',
    addressAr: row?.address_ar ?? '',
  };
}

export async function generateInvoicePdf(
  db: DbExecutor,
  orderNumber: string,
  ctx: { auth?: ResolvedAuthContext | null; trackingToken?: string | null }
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = await getOrderDetailForTracking(db, orderNumber, ctx);
  const business = await loadBusinessHeader(db);
  const fonts = resolveFontPaths();

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.registerFont('Tahoma', fonts.regular);
  doc.registerFont('Tahoma-Bold', fonts.bold);

  const { order, branch, items, payments } = detail;

  // Header Banner
  doc.font('Tahoma-Bold').fontSize(18).fillColor('#0f766e').text(business.nameEn, 40, 40, {
    width: 260,
  });
  doc
    .font('Tahoma-Bold')
    .fontSize(16)
    .fillColor('#0f766e')
    .text(shapePdfText(business.nameAr), 300, 40, {
      width: 255,
      align: 'right',
    });

  doc
    .font('Tahoma')
    .fontSize(9)
    .fillColor('#475569')
    .text(`${business.addressEn} | ${business.supportPhone} | ${business.supportEmail}`, 40, 68, {
      width: 515,
    });

  doc.moveTo(40, 88).lineTo(555, 88).strokeColor('#cbd5e1').stroke();

  // Title
  doc.font('Tahoma-Bold').fontSize(15).fillColor('#0f172a').text('TAX INVOICE', 40, 100);
  doc
    .font('Tahoma-Bold')
    .fontSize(15)
    .fillColor('#0f172a')
    .text(shapePdfText('فاتورة الطلب'), 300, 100, { width: 255, align: 'right' });

  // Order Metadata
  doc.font('Tahoma').fontSize(10).fillColor('#1e293b');
  let y = 128;
  doc.text(`Order Number: ${order.orderNumber}`, 40, y);
  doc.text(shapePdfText(`رقم الطلب: ${order.orderNumber}`), 300, y, {
    width: 255,
    align: 'right',
  });
  y += 16;

  const placedDate = order.placedAt.slice(0, 19).replace('T', ' ') + ' UTC';
  doc.text(`Date: ${placedDate}`, 40, y);
  doc.text(
    shapePdfText(`الفرع: ${branch?.nameAr ?? ''}`),
    300,
    y,
    { width: 255, align: 'right' }
  );
  y += 16;

  doc.text(`Customer: ${order.customerName ?? 'Guest'} (${order.customerPhone ?? order.customerEmail ?? '-'})`, 40, y);
  doc.text(
    shapePdfText(`حالة الدفع: ${order.paymentStatus}`),
    300,
    y,
    { width: 255, align: 'right' }
  );
  y += 16;

  const addr = order.shippingAddress;
  const addrText = [addr.governorate, addr.district, addr.area, addr.street, addr.building]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .join(', ');
  if (addrText) {
    doc.text(shapePdfText(`Address / العنوان: ${addrText}`), 40, y, { width: 515 });
    y += 20;
  } else {
    y += 8;
  }

  // Table Header
  doc.rect(40, y, 515, 22).fill('#f1f5f9');
  doc.font('Tahoma-Bold').fontSize(9).fillColor('#0f172a');
  doc.text('SKU', 46, y + 6, { width: 80 });
  doc.text(shapePdfText('Item / الصنف'), 130, y + 6, { width: 210 });
  doc.text(shapePdfText('Qty'), 345, y + 6, { width: 45, align: 'right' });
  doc.text(shapePdfText('Unit'), 395, y + 6, { width: 75, align: 'right' });
  doc.text(shapePdfText('Total'), 475, y + 6, { width: 75, align: 'right' });
  y += 26;

  doc.font('Tahoma').fontSize(9).fillColor('#1e293b');
  for (const item of items) {
    if (y > 720) {
      doc.addPage();
      y = 40;
    }
    const label = item.titleAr
      ? `${item.titleEn} / ${shapePdfText(item.titleAr)}`
      : item.titleEn;

    doc.text(item.sku, 46, y, { width: 80 });
    doc.text(label, 130, y, { width: 210 });
    doc.text(String(item.qty), 345, y, { width: 45, align: 'right' });
    doc.text(formatMinorCurrency(item.unitPriceMinor, order.currency, 'en'), 395, y, {
      width: 75,
      align: 'right',
    });
    doc.text(formatMinorCurrency(item.lineTotalMinor, order.currency, 'en'), 475, y, {
      width: 75,
      align: 'right',
    });
    y += 24;
    doc.moveTo(40, y - 4).lineTo(555, y - 4).strokeColor('#e2e8f0').stroke();
  }

  y += 10;
  const totalsX = 330;
  const drawTotalLine = (labelEn: string, labelAr: string, amountMinor: number, bold = false) => {
    doc.font(bold ? 'Tahoma-Bold' : 'Tahoma').fontSize(bold ? 11 : 9).fillColor('#0f172a');
    doc.text(`${labelEn} (${shapePdfText(labelAr)})`, totalsX, y, { width: 140 });
    doc.text(formatMinorCurrency(amountMinor, order.currency, 'en'), 475, y, {
      width: 75,
      align: 'right',
    });
    y += bold ? 20 : 16;
  };

  drawTotalLine('Subtotal', 'المجموع الفرعي', order.subtotalMinor);
  if (order.discountMinor > 0) {
    drawTotalLine('Discounts', 'الخصم', -order.discountMinor);
  }
  if (order.loyaltyDiscountMinor > 0) {
    drawTotalLine('Loyalty', 'نقاط الولاء', -order.loyaltyDiscountMinor);
  }
  drawTotalLine('Delivery Fee', 'رسوم التوصيل', order.deliveryFeeMinor);
  drawTotalLine('Tax', 'الضريبة', order.taxMinor);
  doc.moveTo(totalsX, y - 2).lineTo(555, y - 2).strokeColor('#94a3b8').stroke();
  y += 4;
  drawTotalLine('Grand Total', 'الإجمالي النهائي', order.totalMinor, true);

  if (payments.length > 0) {
    const p = payments[0]!;
    y += 8;
    doc.font('Tahoma').fontSize(9).fillColor('#475569');
    doc.text(
      shapePdfText(
        `Payment Method: ${p.methodNameEn} (${p.methodNameAr}) — Status: ${p.status}${p.transactionReference ? ` | Ref: ${p.transactionReference}` : ''}`
      ),
      40,
      y,
      { width: 515 }
    );
  }

  const buffer = await collectPdfBuffer(doc);
  return {
    buffer,
    filename: `invoice-${order.orderNumber}.pdf`,
  };
}

export async function generatePackingSlipPdf(
  db: DbExecutor,
  orderNumber: string,
  ctx: { auth?: ResolvedAuthContext | null; trackingToken?: string | null }
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = await getOrderDetailForTracking(db, orderNumber, ctx);
  const business = await loadBusinessHeader(db);
  const fonts = resolveFontPaths();

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.registerFont('Tahoma', fonts.regular);
  doc.registerFont('Tahoma-Bold', fonts.bold);

  const { order, branch, items, delivery } = detail;

  doc.font('Tahoma-Bold').fontSize(16).fillColor('#0f172a').text('PACKING SLIP', 40, 40);
  doc
    .font('Tahoma-Bold')
    .fontSize(16)
    .fillColor('#0f172a')
    .text(shapePdfText('بيان تعبئة وتغليف'), 300, 40, { width: 255, align: 'right' });

  doc.font('Tahoma').fontSize(10).fillColor('#475569');
  doc.text(`${business.nameEn} — ${shapePdfText(business.nameAr)}`, 40, 64);
  doc.moveTo(40, 82).lineTo(555, 82).strokeColor('#cbd5e1').stroke();

  let y = 96;
  doc.font('Tahoma-Bold').fontSize(11).fillColor('#0f172a');
  doc.text(`Order: ${order.orderNumber} | Fulfillment: ${order.fulfillmentType}`, 40, y);
  y += 18;
  doc.font('Tahoma').fontSize(10);
  doc.text(
    `Branch: ${branch?.nameEn ?? order.branchId} (${shapePdfText(branch?.nameAr ?? '')})`,
    40,
    y
  );
  y += 16;
  doc.text(
    `Recipient: ${order.customerName ?? 'Guest'} | Phone: ${order.customerPhone ?? '-'}`,
    40,
    y
  );
  y += 16;

  const addr = order.shippingAddress;
  const addrLine = [addr.governorate, addr.district, addr.area, addr.street, addr.building, addr.notes]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .join(', ');
  if (addrLine) {
    doc.text(shapePdfText(`Destination / الوجهة: ${addrLine}`), 40, y, { width: 515 });
    y += 22;
  }

  if (delivery) {
    doc.text(
      shapePdfText(
        `Courier: ${delivery.courierName} (${delivery.vehicleType}${delivery.plateNumber ? ` - ${delivery.plateNumber}` : ''})`
      ),
      40,
      y
    );
    y += 18;
  }

  y += 6;
  doc.rect(40, y, 515, 22).fill('#f1f5f9');
  doc.font('Tahoma-Bold').fontSize(9).fillColor('#0f172a');
  doc.text('[ ]', 46, y + 6, { width: 25 });
  doc.text('SKU', 75, y + 6, { width: 95 });
  doc.text(shapePdfText('Item / الصنف'), 175, y + 6, { width: 230 });
  doc.text('Qty', 410, y + 6, { width: 55, align: 'right' });
  doc.text('Weight (g)', 470, y + 6, { width: 80, align: 'right' });
  y += 26;

  let totalWeightGrams = 0;
  let totalUnits = 0;
  doc.font('Tahoma').fontSize(9).fillColor('#1e293b');
  for (const item of items) {
    if (y > 740) {
      doc.addPage();
      y = 40;
    }
    const lineWeight = item.weightGrams * item.qty;
    totalWeightGrams += lineWeight;
    totalUnits += item.qty;
    const label = item.titleAr
      ? `${item.titleEn} / ${shapePdfText(item.titleAr)}`
      : item.titleEn;

    doc.text('[  ]', 46, y, { width: 25 });
    doc.text(item.sku, 75, y, { width: 95 });
    doc.text(label, 175, y, { width: 230 });
    doc.text(String(item.qty), 410, y, { width: 55, align: 'right' });
    doc.text(String(lineWeight), 470, y, { width: 80, align: 'right' });
    y += 24;
    doc.moveTo(40, y - 4).lineTo(555, y - 4).strokeColor('#e2e8f0').stroke();
  }

  y += 12;
  doc.font('Tahoma-Bold').fontSize(10).fillColor('#0f172a');
  doc.text(
    shapePdfText(`Total Units: ${totalUnits} | Total Weight: ${totalWeightGrams} g`),
    40,
    y
  );

  const buffer = await collectPdfBuffer(doc);
  return {
    buffer,
    filename: `packing-slip-${order.orderNumber}.pdf`,
  };
}
