import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_LOGO_PATH = path.join(ROOT_DIR, 'public', 'assets', 'bismillah-logo.jpg');
const FONT_REGULAR = path.join(
  ROOT_DIR,
  'node_modules',
  'dejavu-fonts-ttf',
  'ttf',
  'DejaVuSans.ttf'
);
const FONT_BOLD = path.join(
  ROOT_DIR,
  'node_modules',
  'dejavu-fonts-ttf',
  'ttf',
  'DejaVuSans-Bold.ttf'
);

const HAS_DEJAVU = fs.existsSync(FONT_REGULAR) && fs.existsSync(FONT_BOLD);
const CURRENCY_PREFIX = HAS_DEJAVU ? '₹' : 'Rs. ';

const ACCENT = '#0d84e8';
const ACCENT_SOFT = '#eef6fd';
const DARK = '#111827';
const MUTED = '#4b5563';
const BORDER = '#cbd5e1';
const LIGHT_BG = '#f8fafc';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 28;
const USABLE_W = PAGE_W - MARGIN * 2;
const PAGE_BOTTOM = PAGE_H - 44;

function money(val) {
  const num = Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
  return (
    CURRENCY_PREFIX +
    num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).split('-');
  if (!y || !m || !d) return String(iso);
  return `${d}/${m}/${y}`;
}

function resolveLogoBuffer(shopLogo) {
  if (shopLogo && typeof shopLogo === 'string') {
    const m = /^data:image\/[a-z0-9+.-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(shopLogo.trim());
    if (m) {
      try {
        return Buffer.from(m[1], 'base64');
      } catch {}
    }
  }
  try {
    if (fs.existsSync(DEFAULT_LOGO_PATH)) return fs.readFileSync(DEFAULT_LOGO_PATH);
  } catch {}
  return null;
}

function drawDocumentHeader(doc, { fRegular, fBold, shopSettings, title, subtitleLines = [] }) {
  const shopName = shopSettings.shop || 'BISMILLAH MOBILES';
  const shopPhone = shopSettings.phone || '+91 9486475357';
  const shopWebsite = shopSettings.websiteUrl || 'https://bismillahmobiles.in/';
  const shopAddress = shopSettings.shopAddress || '';
  const logoBuf = resolveLogoBuffer(shopSettings.shopLogo);

  let y = MARGIN;
  doc.rect(MARGIN, y, USABLE_W, 3).fill(ACCENT);
  y += 9;

  const rightColW = 205;
  let textX = MARGIN;
  let logoBottom = y;
  if (logoBuf) {
    try {
      doc.image(logoBuf, MARGIN, y, { fit: [56, 56] });
      textX = MARGIN + 66;
      logoBottom = y + 58;
    } catch {}
  }

  const leftW = USABLE_W - (textX - MARGIN) - rightColW - 12;
  let sy = y;
  doc.font(fBold).fontSize(14).fillColor(DARK).text(shopName, textX, sy, { width: leftW });
  sy = doc.y + 2;
  doc.font(fRegular).fontSize(8.2).fillColor(MUTED);
  if (shopAddress) {
    doc.text(shopAddress, textX, sy, { width: leftW });
    sy = doc.y + 1.5;
  }
  const telHref = shopPhone ? `tel:${String(shopPhone).replace(/[^\d+]/g, '')}` : undefined;
  if (shopPhone) {
    doc.text(`Contact: ${shopPhone}`, textX, sy, { width: leftW, link: telHref });
    sy = doc.y + 1.5;
  }
  if (shopWebsite) {
    const webHref = /^https?:\/\//i.test(shopWebsite) ? shopWebsite : `https://${shopWebsite}`;
    doc.fillColor(ACCENT).text(shopWebsite, textX, sy, { width: leftW, link: webHref, underline: true });
    doc.fillColor(MUTED);
    sy = doc.y + 1.5;
  }

  const rx = MARGIN + USABLE_W - rightColW;
  let ry = y;
  doc.font(fBold).fontSize(12.5).fillColor(ACCENT).text(title, rx, ry, { width: rightColW, align: 'right' });
  ry = doc.y + 4;
  doc.font(fRegular).fontSize(8).fillColor(MUTED);
  for (const line of subtitleLines) {
    if (!line) continue;
    doc.text(line, rx, ry, { width: rightColW, align: 'right' });
    ry = doc.y + 2;
  }

  y = Math.max(sy, logoBottom, ry) + 8;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + USABLE_W, y).strokeColor(BORDER).lineWidth(0.75).stroke();
  return y + 10;
}

function finalizeDocument(doc, fRegular, shopSettings) {
  const shopWebsite = shopSettings.websiteUrl || 'https://bismillahmobiles.in/';
  const webHref = /^https?:\/\//i.test(shopWebsite) ? shopWebsite : `https://${shopWebsite}`;
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const prevBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font(fRegular)
      .fontSize(7.2)
      .fillColor(ACCENT)
      .text(`${shopSettings.shop || 'BISMILLAH MOBILES'} · ${shopWebsite}`, MARGIN, PAGE_H - 26, {
        width: USABLE_W - 90,
        link: webHref,
        lineBreak: false,
      });
    doc
      .font(fRegular)
      .fontSize(7.2)
      .fillColor(MUTED)
      .text(`Page ${i + 1} of ${range.count}`, MARGIN, PAGE_H - 26, {
        width: USABLE_W,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = prevBottom;
  }
  doc.end();
}

export function sanitizeSlugFilename(prefix, rawId) {
  const clean = String(rawId || 'doc')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '');
  return `Bismillah-Mobiles-${prefix}-${clean || 'doc'}.pdf`;
}

export function generateWarrantyCertificatePdfBuffer({ warranty, claims = [], shopSettings = {} }) {
  return new Promise((resolve, reject) => {
    try {
      const fRegular = HAS_DEJAVU ? FONT_REGULAR : 'Helvetica';
      const fBold = HAS_DEJAVU ? FONT_BOLD : 'Helvetica-Bold';
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN,
        bufferPages: true,
        info: {
          Title: `Warranty Certificate ${warranty.certificateNo || warranty.id}`,
          Author: shopSettings.shop || 'BISMILLAH MOBILES',
        },
      });
      doc.font(fRegular);
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawDocumentHeader(doc, {
        fRegular,
        fBold,
        shopSettings,
        title: 'WARRANTY CERTIFICATE',
        subtitleLines: [
          `Certificate No: ${warranty.certificateNo || warranty.id.slice(0, 8).toUpperCase()}`,
          `Invoice No: ${warranty.invoiceNo || '—'}`,
          `Status: ${warranty.computedStatus || warranty.status || 'Active'}`,
        ],
      });

      const drawKvBox = (boxTitle, rows) => {
        const lineH = 15;
        const boxH = 26 + rows.length * lineH;
        doc.roundedRect(MARGIN, y, USABLE_W, boxH, 4).fillAndStroke(LIGHT_BG, BORDER);
        doc.font(fBold).fontSize(8.5).fillColor(ACCENT).text(boxTitle, MARGIN + 10, y + 7);
        let ry = y + 22;
        for (const [k, v] of rows) {
          doc.font(fBold).fontSize(8.2).fillColor(MUTED).text(k, MARGIN + 10, ry, { width: 150 });
          doc.font(fRegular).fontSize(8.5).fillColor(DARK).text(String(v || '—'), MARGIN + 165, ry, {
            width: USABLE_W - 175,
          });
          ry += lineH;
        }
        y += boxH + 10;
      };

      drawKvBox('CUSTOMER & PRODUCT DETAILS', [
        ['Customer Name', warranty.customerName || 'Walk-in Customer'],
        ['Customer Mobile', warranty.customerPhone || '—'],
        ['Product Name', warranty.productName || '—'],
        ['IMEI 1 / IMEI 2', [warranty.imei1, warranty.imei2].filter(Boolean).join(' / ') || '—'],
        ['Serial Number', warranty.serialNumber || '—'],
        ['Invoice Reference', warranty.invoiceNo || '—'],
      ]);

      drawKvBox('WARRANTY COVERAGE', [
        ['Warranty Type', warranty.warrantyType || 'Manufacturer'],
        ['Duration', `${warranty.warrantyDuration || 0} ${warranty.warrantyUnit || 'Months'}`],
        ['Start Date', fmtDate(warranty.startDate)],
        ['Expiry Date', fmtDate(warranty.expiryDate)],
        ['Service Provider', warranty.warrantyProvider || shopSettings.shop || 'BISMILLAH MOBILES'],
      ]);

      if (warranty.warrantyTerms || warranty.warrantyExclusions) {
        doc.font(fBold).fontSize(8.5).fillColor(DARK).text('Warranty Terms & Exclusions', MARGIN, y);
        y = doc.y + 4;
        doc.font(fRegular).fontSize(8).fillColor(MUTED);
        if (warranty.warrantyTerms) {
          doc.text(`Terms: ${warranty.warrantyTerms}`, MARGIN, y, { width: USABLE_W });
          y = doc.y + 4;
        }
        if (warranty.warrantyExclusions) {
          doc.text(`Exclusions: ${warranty.warrantyExclusions}`, MARGIN, y, { width: USABLE_W });
          y = doc.y + 6;
        }
      }

      if (claims.length) {
        doc.font(fBold).fontSize(8.8).fillColor(DARK).text(`Claim History (${claims.length})`, MARGIN, y);
        y = doc.y + 4;
        for (const cl of claims) {
          doc.font(fRegular).fontSize(8).fillColor(MUTED).text(
            `• ${cl.claimNo} (${fmtDate(cl.claimDate)}) — Status: ${cl.status} · Issue: ${cl.reportedIssue}`,
            MARGIN + 6,
            y,
            { width: USABLE_W - 12 }
          );
          y = doc.y + 3;
        }
      }

      y += 14;
      doc.font(fBold).fontSize(8.5).fillColor(DARK).text(
        shopSettings.signatureText || 'Authorised Signatory',
        MARGIN,
        y,
        { width: USABLE_W, align: 'right' }
      );
      doc.font(fRegular).fontSize(7.5).fillColor(MUTED).text(
        'Generated electronically from Bismillah Mobiles Store records.',
        MARGIN,
        y + 18,
        { width: USABLE_W, align: 'center' }
      );

      finalizeDocument(doc, fRegular, shopSettings);
    } catch (err) {
      reject(err);
    }
  });
}

export function generateClaimReceiptPdfBuffer({ claim, warranty, shopSettings = {} }) {
  return new Promise((resolve, reject) => {
    try {
      const fRegular = HAS_DEJAVU ? FONT_REGULAR : 'Helvetica';
      const fBold = HAS_DEJAVU ? FONT_BOLD : 'Helvetica-Bold';
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN,
        bufferPages: true,
        info: {
          Title: `Service & Warranty Claim ${claim.claimNo || claim.id}`,
          Author: shopSettings.shop || 'BISMILLAH MOBILES',
        },
      });
      doc.font(fRegular);
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawDocumentHeader(doc, {
        fRegular,
        fBold,
        shopSettings,
        title: 'WARRANTY SERVICE RECEIPT',
        subtitleLines: [
          `Claim No: ${claim.claimNo || claim.id.slice(0, 8).toUpperCase()}`,
          `Claim Date: ${fmtDate(claim.claimDate)}`,
          `Status: ${claim.status}`,
        ],
      });

      const rows = [
        ['Customer Name', claim.customerName || '—'],
        ['Customer Mobile', claim.customerPhone || '—'],
        ['Product Name', claim.productName || '—'],
        ['IMEI / Serial', claim.imei1 || claim.serialNumber || '—'],
        ['Original Invoice', claim.invoiceNo || '—'],
        ['Warranty Certificate', warranty?.certificateNo || '—'],
        ['Reported Issue', claim.reportedIssue || '—'],
        ['Service Centre / Supplier', claim.serviceCentre || '—'],
        ['Expected Completion', fmtDate(claim.expectedCompletionDate)],
        ['Repair Notes', claim.repairNotes || '—'],
        ['Replacement Details', claim.replacementDetails || '—'],
        ['Service Cost', money(claim.serviceCost || 0)],
      ];

      const boxH = 26 + rows.length * 16;
      doc.roundedRect(MARGIN, y, USABLE_W, boxH, 4).fillAndStroke(LIGHT_BG, BORDER);
      doc.font(fBold).fontSize(8.5).fillColor(ACCENT).text('SERVICE CLAIM DETAILS', MARGIN + 10, y + 7);
      let ry = y + 23;
      for (const [k, v] of rows) {
        doc.font(fBold).fontSize(8.2).fillColor(MUTED).text(k, MARGIN + 10, ry, { width: 155 });
        doc.font(fRegular).fontSize(8.4).fillColor(DARK).text(String(v || '—'), MARGIN + 170, ry, {
          width: USABLE_W - 180,
        });
        ry += 16;
      }
      y += boxH + 12;

      if (Array.isArray(claim.history) && claim.history.length) {
        doc.font(fBold).fontSize(8.5).fillColor(DARK).text('Status History', MARGIN, y);
        y = doc.y + 4;
        for (const h of claim.history) {
          doc.font(fRegular).fontSize(7.8).fillColor(MUTED).text(
            `• ${String(h.at || '').slice(0, 10)} [${h.status}] ${h.note || ''}`,
            MARGIN + 6,
            y,
            { width: USABLE_W - 12 }
          );
          y = doc.y + 3;
        }
      }

      finalizeDocument(doc, fRegular, shopSettings);
    } catch (err) {
      reject(err);
    }
  });
}

export function generateBusinessReportPdfBuffer({
  reportName,
  rangeLabel,
  generatedAtIst,
  summaryRows = [],
  columns = [],
  rows = [],
  shopSettings = {},
}) {
  return new Promise((resolve, reject) => {
    try {
      const fRegular = HAS_DEJAVU ? FONT_REGULAR : 'Helvetica';
      const fBold = HAS_DEJAVU ? FONT_BOLD : 'Helvetica-Bold';
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN,
        bufferPages: true,
        info: {
          Title: `${reportName} - Bismillah Mobiles`,
          Author: shopSettings.shop || 'BISMILLAH MOBILES',
        },
      });
      doc.font(fRegular);
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawDocumentHeader(doc, {
        fRegular,
        fBold,
        shopSettings,
        title: String(reportName || 'BUSINESS REPORT').toUpperCase(),
        subtitleLines: [
          `Period: ${rangeLabel || 'Selected Period'}`,
          `Generated: ${generatedAtIst || new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
        ],
      });

      if (summaryRows.length) {
        const colsPerRow = 2;
        const cardW = (USABLE_W - 10) / colsPerRow;
        for (let i = 0; i < summaryRows.length; i += colsPerRow) {
          if (y + 34 > PAGE_BOTTOM) {
            doc.addPage();
            y = MARGIN;
          }
          for (let j = 0; j < colsPerRow; j++) {
            const item = summaryRows[i + j];
            if (!item) continue;
            const cx = MARGIN + j * (cardW + 10);
            doc.roundedRect(cx, y, cardW, 28, 4).fillAndStroke(LIGHT_BG, BORDER);
            doc.font(fRegular).fontSize(7.5).fillColor(MUTED).text(String(item.label), cx + 8, y + 5, {
              width: cardW - 16,
            });
            doc.font(fBold).fontSize(9).fillColor(DARK).text(String(item.value), cx + 8, y + 15, {
              width: cardW - 16,
            });
          }
          y += 34;
        }
        y += 6;
      }

      if (columns.length && rows.length) {
        const totalRatio = columns.reduce((s, c) => s + (c.w || 1), 0);
        const colWidths = columns.map((c) => ((c.w || 1) / totalRatio) * USABLE_W);

        const drawHeaderRow = () => {
          doc.rect(MARGIN, y, USABLE_W, 20).fillAndStroke(ACCENT_SOFT, BORDER);
          let cx = MARGIN;
          doc.font(fBold).fontSize(7.5).fillColor(DARK);
          columns.forEach((c, idx) => {
            doc.text(c.label, cx + 4, y + 6, {
              width: colWidths[idx] - 8,
              align: c.align || 'left',
              lineBreak: false,
            });
            cx += colWidths[idx];
          });
          y += 20;
        };

        if (y + 42 > PAGE_BOTTOM) {
          doc.addPage();
          y = MARGIN;
        }
        drawHeaderRow();

        rows.forEach((r, rIdx) => {
          doc.font(fRegular).fontSize(7.3);
          let maxH = 18;
          columns.forEach((c, idx) => {
            const h = doc.heightOfString(String(r[idx] ?? ''), { width: colWidths[idx] - 8 }) + 8;
            if (h > maxH) maxH = h;
          });
          if (y + maxH > PAGE_BOTTOM) {
            doc.addPage();
            y = MARGIN;
            drawHeaderRow();
          }
          doc.rect(MARGIN, y, USABLE_W, maxH).fillAndStroke(rIdx % 2 ? '#fafcff' : '#ffffff', BORDER);
          let cx = MARGIN;
          columns.forEach((c, idx) => {
            doc.font(fRegular).fontSize(7.3).fillColor(DARK).text(String(r[idx] ?? ''), cx + 4, y + 4, {
              width: colWidths[idx] - 8,
              align: c.align || 'left',
            });
            cx += colWidths[idx];
          });
          y += maxH;
        });
      }

      finalizeDocument(doc, fRegular, shopSettings);
    } catch (err) {
      reject(err);
    }
  });
}
