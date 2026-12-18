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
const USABLE_W = PAGE_W - MARGIN * 2; // 539.28 pt
const PAGE_BOTTOM = PAGE_H - 44;

function money(val) {
  const num = Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
  return (
    CURRENCY_PREFIX +
    num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function fmtRate(r) {
  const n = Math.round(Number(r || 0) * 100) / 100;
  return Number.isInteger(n) ? `${n}%` : `${n.toFixed(2)}%`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).split('-');
  if (!y || !m || !d) return String(iso);
  return `${d}/${m}/${y}`;
}

export function sanitizeInvoiceFilename(entry) {
  const raw = String(entry?.invoiceNo || entry?.id || 'invoice').trim();
  const stripped = raw.replace(/^inv[-_/\s]*/i, '');
  const cleanNum = (stripped || raw).replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+|-+$/g, '');
  return `Bismillah-Mobiles-INV-${cleanNum || '0000'}.pdf`;
}

function numberToWordsIndian(amount) {
  const num = Math.max(0, Math.round(Number(amount || 0) * 100) / 100);
  const whole = Math.floor(num);
  const paise = Math.round((num - whole) * 100);

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function twoDigits(n) {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`.trim();
  }

  function threeDigits(n) {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const parts = [];
    if (h) parts.push(`${ones[h]} Hundred`);
    if (rem) parts.push(twoDigits(rem));
    return parts.join(' ').trim();
  }

  function wholeWords(n) {
    if (n === 0) return 'Zero';
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    const parts = [];
    if (crore) parts.push(`${wholeWords(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rest) parts.push(threeDigits(rest));
    return parts.join(' ').trim();
  }

  const rupeeStr = `Rupees ${wholeWords(whole)}`;
  if (paise > 0) {
    return `${rupeeStr} and ${twoDigits(paise)} Paise Only`;
  }
  return `${rupeeStr} Only`;
}

function resolveLogoBuffer(shopLogo) {
  if (shopLogo && typeof shopLogo === 'string') {
    const match = /^data:image\/[a-z0-9+.-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(shopLogo.trim());
    if (match) {
      try {
        return Buffer.from(match[1], 'base64');
      } catch {
        // fall through to default logo
      }
    }
  }
  try {
    if (fs.existsSync(DEFAULT_LOGO_PATH)) {
      return fs.readFileSync(DEFAULT_LOGO_PATH);
    }
  } catch {
    return null;
  }
  return null;
}

function invoiceHeading(entry, showGst) {
  const type = String(entry?.type || 'Sale');
  if (type === 'Sale') return showGst ? 'TAX INVOICE' : 'RETAIL INVOICE';
  if (type === 'Sale Order') return 'SALE ORDER';
  if (type === 'Credit Note') return showGst ? 'GST CREDIT NOTE' : 'CREDIT NOTE';
  if (type === 'Purchase') return 'PURCHASE BILL';
  if (type === 'Purchase Order') return 'PURCHASE ORDER';
  if (type === 'Debit Note') return showGst ? 'GST DEBIT NOTE' : 'DEBIT NOTE';
  return type.toUpperCase();
}

function paymentStatusLabel(entry) {
  if (Number(entry.balanceDue || 0) <= 0.005) return 'Paid';
  if (Number(entry.receivedAmount || 0) > 0) return 'Partial';
  return 'Unpaid';
}

function normalizeTelHref(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}

function normalizeWebUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function generateInvoicePdfBuffer({ entry, items, party, shopSettings, warranties = [] }) {
  return new Promise((resolve, reject) => {
    try {
      const fRegular = HAS_DEJAVU ? FONT_REGULAR : 'Helvetica';
      const fBold = HAS_DEJAVU ? FONT_BOLD : 'Helvetica-Bold';
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN,
        bufferPages: true,
        info: {
          Title: sanitizeInvoiceFilename(entry).replace(/\.pdf$/i, ''),
          Author: shopSettings.shop || 'BISMILLAH MOBILES',
        },
      });
      doc.font(fRegular);

      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const shopName = shopSettings.shop || 'BISMILLAH MOBILES';
      const shopPhone = shopSettings.phone || '';
      const shopWebsite = shopSettings.websiteUrl || '';
      const shopAddress = shopSettings.shopAddress || '';
      const shopEmail = shopSettings.email || '';
      const shopGstin = String(shopSettings.gstin || '').trim();
      const isSaleFamily = ['Sale', 'Sale Order', 'Credit Note'].includes(entry.type);
      const showGst = isSaleFamily
        ? Boolean(entry.gstRegistered && shopGstin)
        : Boolean(Number(entry.taxTotal || 0) > 0 || (entry.gstRegistered && shopGstin));
      const heading = invoiceHeading(entry, showGst);
      const logoBuf = resolveLogoBuffer(shopSettings.shopLogo);

      let y = MARGIN;

      // Top accent line
      doc.rect(MARGIN, y, USABLE_W, 3).fill(ACCENT);
      y += 9;

      // Header left: logo + shop details; right: Invoice title + invoice box
      const headerStartY = y;
      const rightColW = 195;
      const leftColX = MARGIN;
      let textX = leftColX;
      let logoBottom = y;

      if (logoBuf) {
        try {
          doc.image(logoBuf, leftColX, y, { fit: [64, 64] });
          textX = leftColX + 74;
          logoBottom = y + 66;
        } catch {
          textX = leftColX;
        }
      }

      const shopTextW = USABLE_W - (textX - leftColX) - rightColW - 14;
      let sy = y;
      doc.font(fBold).fontSize(15).fillColor(DARK).text(shopName, textX, sy, { width: shopTextW });
      sy = doc.y + 2;

      doc.font(fRegular).fontSize(8.2).fillColor(MUTED);
      if (shopAddress) {
        doc.text(shopAddress, textX, sy, { width: shopTextW });
        sy = doc.y + 2;
      }
      if (shopPhone) {
        const telHref = normalizeTelHref(shopPhone);
        doc.text(`Contact: ${shopPhone}`, textX, sy, {
          width: shopTextW,
          link: telHref || undefined,
          underline: false,
        });
        sy = doc.y + 1.5;
      }
      if (shopWebsite) {
        const webHref = normalizeWebUrl(shopWebsite);
        doc.fillColor(ACCENT).text(shopWebsite, textX, sy, {
          width: shopTextW,
          link: webHref || undefined,
          underline: true,
        });
        doc.fillColor(MUTED);
        sy = doc.y + 1.5;
      }
      if (shopEmail) {
        doc.text(`Email: ${shopEmail}`, textX, sy, { width: shopTextW });
        sy = doc.y + 1.5;
      }
      if (showGst && shopGstin) {
        doc.font(fBold).fillColor(DARK).text(`GSTIN: ${shopGstin}`, textX, sy, { width: shopTextW });
        sy = doc.y + 1.5;
      }

      // Header right: Document type & meta info
      const rightX = MARGIN + USABLE_W - rightColW;
      let ry = headerStartY;
      doc.font(fBold).fontSize(13.5).fillColor(ACCENT).text(heading, rightX, ry, {
        width: rightColW,
        align: 'right',
      });
      ry = doc.y + 4;

      const metaRows = [
        ['Invoice No:', entry.invoiceNo || entry.id.slice(0, 8)],
        ['Date:', `${fmtDate(entry.date)}${entry.entryTime ? '  ' + entry.entryTime : ''}`],
        ['Status:', paymentStatusLabel(entry)],
      ];
      if (entry.placeOfSupply || entry.stateOfSupply) {
        metaRows.push(['Place of Supply:', entry.placeOfSupply || entry.stateOfSupply]);
      }
      const metaBoxH = metaRows.length * 13 + 10;
      doc.roundedRect(rightX, ry, rightColW, metaBoxH, 4).fillAndStroke(LIGHT_BG, BORDER);
      let my = ry + 6;
      for (const [label, val] of metaRows) {
        doc.font(fBold).fontSize(7.8).fillColor(MUTED).text(label, rightX + 8, my, { width: 72 });
        doc.font(fBold).fontSize(7.8).fillColor(DARK).text(String(val), rightX + 80, my, {
          width: rightColW - 88,
          align: 'right',
        });
        my += 13;
      }

      y = Math.max(sy, logoBottom, ry + metaBoxH) + 8;

      // Divider
      doc.moveTo(MARGIN, y).lineTo(MARGIN + USABLE_W, y).strokeColor(BORDER).lineWidth(0.75).stroke();
      y += 8;

      // Bill To Box
      const custName = party?.name || 'Walk-in Customer';
      const custPhone = entry.customerPhone || party?.phone || '';
      const custAddress = entry.customerAddress || party?.address || '';
      const custGstin = entry.customerGstin || party?.gstin || '';
      const supplyState = entry.placeOfSupply || entry.stateOfSupply || shopSettings.defaultState || '';

      const leftInfoW = 325;
      const rightInfoW = USABLE_W - leftInfoW - 12;

      doc.font(fBold).fontSize(7.8);
      let billTextH = 12; // label
      doc.font(fBold).fontSize(9.5);
      billTextH += doc.heightOfString(custName, { width: leftInfoW - 16 }) + 2;
      doc.font(fRegular).fontSize(8.2);
      if (custPhone) billTextH += doc.heightOfString(`Phone: ${custPhone}`, { width: leftInfoW - 16 }) + 1;
      if (custAddress) billTextH += doc.heightOfString(`Address: ${custAddress}`, { width: leftInfoW - 16 }) + 1;
      if (custGstin) billTextH += 11;
      const infoBoxH = Math.max(46, billTextH + 10);

      doc.roundedRect(MARGIN, y, USABLE_W, infoBoxH, 4).fillAndStroke('#ffffff', BORDER);
      let by = y + 6;
      doc.font(fBold).fontSize(7.5).fillColor(ACCENT).text('BILL TO / CUSTOMER', MARGIN + 9, by);
      by += 11;
      doc.font(fBold).fontSize(9.5).fillColor(DARK).text(custName, MARGIN + 9, by, { width: leftInfoW - 16 });
      by = doc.y + 1.5;
      doc.font(fRegular).fontSize(8).fillColor(MUTED);
      if (custPhone) {
        doc.text(`Phone: ${custPhone}`, MARGIN + 9, by, { width: leftInfoW - 16 });
        by = doc.y + 1;
      }
      if (custAddress) {
        doc.text(`Address: ${custAddress}`, MARGIN + 9, by, { width: leftInfoW - 16 });
        by = doc.y + 1;
      }
      if (custGstin) {
        doc.font(fBold).fillColor(DARK).text(`Customer GSTIN: ${custGstin}`, MARGIN + 9, by, {
          width: leftInfoW - 16,
        });
      }

      // Right half of Bill To Box
      const rInfoX = MARGIN + leftInfoW + 6;
      let riy = y + 8;
      const taxTypeText = showGst
        ? entry.isInterState
          ? 'Inter-State (IGST)'
          : 'Intra-State (CGST + SGST)'
        : 'Non-GST Retail Supply';
      doc.font(fBold).fontSize(7.5).fillColor(MUTED).text('Payment Method:', rInfoX, riy, {
        width: rightInfoW - 12,
      });
      doc.font(fRegular).fontSize(8).fillColor(DARK).text(entry.paymentType || entry.channel || 'Cash', rInfoX, riy + 9, {
        width: rightInfoW - 12,
      });
      riy += 22;
      if (supplyState) {
        doc.font(fBold).fontSize(7.5).fillColor(MUTED).text(`Supply: ${taxTypeText}`, rInfoX, riy, {
          width: rightInfoW - 12,
        });
      }

      y += infoBoxH + 10;

      // Product Table Columns (Sum = USABLE_W = 539.28)
      const cols = showGst
        ? [
            { key: 'idx', label: '#', w: 20, align: 'center' },
            { key: 'item', label: 'Product / Description / IMEI', w: 127, align: 'left' },
            { key: 'hsn', label: 'HSN', w: 42, align: 'center' },
            { key: 'qty', label: 'Qty', w: 26, align: 'right' },
            { key: 'unit', label: 'Unit', w: 32, align: 'center' },
            { key: 'rate', label: 'Rate', w: 50, align: 'right' },
            { key: 'disc', label: 'Disc', w: 42, align: 'right' },
            { key: 'taxable', label: 'Taxable', w: 54, align: 'right' },
            { key: 'gstPct', label: 'GST %', w: 34, align: 'right' },
            { key: 'gstAmt', label: 'GST Amt', w: 50, align: 'right' },
            { key: 'total', label: 'Amount', w: 62.28, align: 'right' },
          ]
        : [
            { key: 'idx', label: '#', w: 24, align: 'center' },
            { key: 'item', label: 'Product / Description / IMEI', w: 205, align: 'left' },
            { key: 'qty', label: 'Qty', w: 34, align: 'right' },
            { key: 'unit', label: 'Unit', w: 44, align: 'center' },
            { key: 'rate', label: 'Unit Price', w: 74, align: 'right' },
            { key: 'disc', label: 'Discount', w: 64, align: 'right' },
            { key: 'total', label: 'Amount', w: 94.28, align: 'right' },
          ];

      function drawTableHeader(topY) {
        const hdrH = 22;
        doc.rect(MARGIN, topY, USABLE_W, hdrH).fillAndStroke(ACCENT_SOFT, BORDER);
        let cx = MARGIN;
        doc.font(fBold).fontSize(7.2).fillColor(DARK);
        for (const col of cols) {
          doc.text(col.label, cx + 3, topY + 7, {
            width: col.w - 6,
            align: col.align,
            lineBreak: false,
          });
          cx += col.w;
        }
        return topY + hdrH;
      }

      function addContinuationPage() {
        doc.addPage();
        y = MARGIN;
        doc.font(fBold).fontSize(9).fillColor(ACCENT).text(`${shopName} — ${heading}`, MARGIN, y);
        doc
          .font(fRegular)
          .fontSize(8)
          .fillColor(MUTED)
          .text(`Invoice: ${entry.invoiceNo || entry.id.slice(0, 8)} (Continued)`, MARGIN, y, {
            width: USABLE_W,
            align: 'right',
          });
        y = doc.y + 6;
        y = drawTableHeader(y);
      }

      y = drawTableHeader(y);

      const safeItems = Array.isArray(items) && items.length ? items : [];
      const itemCol = cols.find((c) => c.key === 'item');
      const itemTextW = itemCol.w - 6;

      safeItems.forEach((it, idx) => {
        const itemName = String(it.name || 'Item');
        const desc = String(it.description || '').trim();
        const serialList = Array.isArray(it.serialNumbers)
          ? it.serialNumbers.filter(Boolean)
          : [];
        const serialStr = serialList.length ? `IMEI/SL: ${serialList.join(', ')}` : '';
        const batchStr = !showGst && it.hsn ? `HSN: ${it.hsn}` : '';
        const subNotes = [desc, serialStr, batchStr].filter(Boolean).join('\n');

        doc.font(fBold).fontSize(7.4);
        const nameH = doc.heightOfString(itemName, { width: itemTextW });
        doc.font(fRegular).fontSize(6.6);
        const subH = subNotes ? doc.heightOfString(subNotes, { width: itemTextW }) + 2 : 0;
        const rowH = Math.max(20, nameH + subH + 8);

        if (y + rowH > PAGE_BOTTOM) {
          addContinuationPage();
        }

        const fill = idx % 2 === 1 ? '#fafcff' : '#ffffff';
        doc.rect(MARGIN, y, USABLE_W, rowH).fillAndStroke(fill, BORDER);

        // Vertical thin cell dividers
        let vx = MARGIN;
        for (let i = 0; i < cols.length - 1; i++) {
          vx += cols[i].w;
          doc.moveTo(vx, y).lineTo(vx, y + rowH).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
        }

        let cx = MARGIN;
        for (const col of cols) {
          const cellW = col.w - 6;
          if (col.key === 'idx') {
            doc.font(fRegular).fontSize(7.3).fillColor(MUTED).text(String(idx + 1), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'item') {
            let iy = y + 4;
            doc.font(fBold).fontSize(7.4).fillColor(DARK).text(itemName, cx + 3, iy, {
              width: cellW,
            });
            iy = doc.y + 1;
            if (subNotes) {
              doc.font(fRegular).fontSize(6.6).fillColor(MUTED).text(subNotes, cx + 3, iy, {
                width: cellW,
              });
            }
          } else if (col.key === 'hsn') {
            doc.font(fRegular).fontSize(7).fillColor(MUTED).text(it.hsn || '—', cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'qty') {
            doc.font(fBold).fontSize(7.3).fillColor(DARK).text(String(it.qty || 1), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'unit') {
            doc.font(fRegular).fontSize(7).fillColor(MUTED).text(it.unit || 'Pcs', cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'rate') {
            doc.font(fRegular).fontSize(7.1).fillColor(DARK).text(money(it.rate), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'disc') {
            doc.font(fRegular).fontSize(7.1).fillColor(MUTED).text(money(it.discount || 0), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'taxable') {
            const taxableVal = it.taxableAmount !== undefined ? it.taxableAmount : Number(it.total || 0) - Number(it.taxAmount || 0);
            doc.font(fRegular).fontSize(7.1).fillColor(DARK).text(money(taxableVal), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'gstPct') {
            doc.font(fRegular).fontSize(7.1).fillColor(MUTED).text(fmtRate(it.taxRate || 0), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'gstAmt') {
            doc.font(fRegular).fontSize(7.1).fillColor(DARK).text(money(it.taxAmount || 0), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          } else if (col.key === 'total') {
            doc.font(fBold).fontSize(7.3).fillColor(DARK).text(money(it.total), cx + 3, y + 5, {
              width: cellW,
              align: col.align,
            });
          }
          cx += col.w;
        }
        y += rowH;
      });

      y += 10;

      // Estimate summary + footer height before drawing
      const gstRows = showGst && Array.isArray(entry.gstSummary) ? entry.gstSummary : [];
      const sumLinesCount = showGst ? 8 : 6;
      const rightSummaryH = sumLinesCount * 14 + 34;
      const leftSummaryH =
        (gstRows.length ? 30 + gstRows.length * 14 + 8 : 0) + 54;
      const summaryBlockH = Math.max(rightSummaryH, leftSummaryH);

      if (y + summaryBlockH > PAGE_BOTTOM) {
        doc.addPage();
        y = MARGIN;
      }

      const leftBlockW = 305;
      const rightBlockW = USABLE_W - leftBlockW - 14;
      const rightBlockX = MARGIN + leftBlockW + 14;

      // Left column: GST summary grouped by rate + Amount in words + payment list
      let ly = y;
      if (gstRows.length > 0) {
        doc.font(fBold).fontSize(8).fillColor(DARK).text('GST Summary by Tax Rate', MARGIN, ly);
        ly = doc.y + 3;
        const gCols = entry.isInterState
          ? [
              { label: 'Rate', w: 50, align: 'right' },
              { label: 'Taxable', w: 85, align: 'right' },
              { label: 'IGST', w: 85, align: 'right' },
              { label: 'Total Tax', w: 85, align: 'right' },
            ]
          : [
              { label: 'Rate', w: 42, align: 'right' },
              { label: 'Taxable', w: 71, align: 'right' },
              { label: 'CGST', w: 62, align: 'right' },
              { label: 'SGST', w: 62, align: 'right' },
              { label: 'Total Tax', w: 68, align: 'right' },
            ];
        doc.rect(MARGIN, ly, leftBlockW, 15).fillAndStroke(ACCENT_SOFT, BORDER);
        let gx = MARGIN;
        doc.font(fBold).fontSize(6.8).fillColor(DARK);
        for (const gc of gCols) {
          doc.text(gc.label, gx + 3, ly + 4, { width: gc.w - 6, align: gc.align });
          gx += gc.w;
        }
        ly += 15;
        for (const gr of gstRows) {
          doc.rect(MARGIN, ly, leftBlockW, 14).fillAndStroke('#ffffff', BORDER);
          const vals = entry.isInterState
            ? [fmtRate(gr.taxRate), money(gr.taxableAmount), money(gr.igstAmount), money(gr.totalTax)]
            : [
                fmtRate(gr.taxRate),
                money(gr.taxableAmount),
                money(gr.cgstAmount),
                money(gr.sgstAmount),
                money(gr.totalTax),
              ];
          let vx = MARGIN;
          doc.font(fRegular).fontSize(6.8).fillColor(DARK);
          gCols.forEach((gc, i) => {
            doc.text(vals[i], vx + 3, ly + 3.5, { width: gc.w - 6, align: gc.align });
            vx += gc.w;
          });
          ly += 14;
        }
        ly += 8;
      }

      // Amount in Words box
      const wordsStr = numberToWordsIndian(entry.amount);
      doc.font(fRegular).fontSize(7.8);
      const wordsH = doc.heightOfString(wordsStr, { width: leftBlockW - 14 }) + 20;
      doc.roundedRect(MARGIN, ly, leftBlockW, wordsH, 4).fillAndStroke(LIGHT_BG, BORDER);
      doc.font(fBold).fontSize(7.2).fillColor(MUTED).text('TOTAL AMOUNT IN WORDS', MARGIN + 7, ly + 5);
      doc.font(fBold).fontSize(7.8).fillColor(DARK).text(wordsStr, MARGIN + 7, ly + 15, {
        width: leftBlockW - 14,
      });
      ly += wordsH + 8;

      if (Array.isArray(entry.payments) && entry.payments.length > 0) {
        const payText = entry.payments
          .map((p) => `${p.method || p.account}: ${money(p.amount)}${p.reference ? ` (${p.reference})` : ''}`)
          .join('  |  ');
        doc.font(fBold).fontSize(7.2).fillColor(MUTED).text('PAYMENT BREAKDOWN', MARGIN, ly);
        doc.font(fRegular).fontSize(7.5).fillColor(DARK).text(payText, MARGIN, doc.y + 1, {
          width: leftBlockW,
        });
        ly = doc.y + 6;
      }

      // Right column: Billing Summary
      const totalQtyVal =
        Number(entry.totalQty || 0) ||
        safeItems.reduce((s, it) => s + Number(it.qty || 0), 0);
      const billingRows = [
        ['Total Quantity', String(totalQtyVal)],
        ['Subtotal', money(entry.subtotal ?? entry.amount)],
      ];
      if (Number(entry.discountTotal || 0) > 0) {
        billingRows.push(['Total Discount', `-${money(entry.discountTotal)}`]);
      }
      if (showGst) {
        billingRows.push(['Taxable Amount', money(entry.taxableTotal ?? 0)]);
        if (entry.isInterState) {
          billingRows.push(['IGST', money(entry.igstTotal ?? entry.taxTotal ?? 0)]);
        } else {
          billingRows.push(['CGST', money(entry.cgstTotal ?? 0)]);
          billingRows.push(['SGST', money(entry.sgstTotal ?? 0)]);
        }
      }
      if (Number(entry.roundOff || 0) !== 0) {
        const ro = Number(entry.roundOff);
        billingRows.push(['Round Off', `${ro >= 0 ? '+' : '-'}${money(Math.abs(ro))}`]);
      }

      ry = y;
      for (const [label, val] of billingRows) {
        doc.font(fRegular).fontSize(8).fillColor(MUTED).text(label, rightBlockX, ry, {
          width: rightBlockW - 85,
        });
        doc.font(fBold).fontSize(8).fillColor(DARK).text(val, rightBlockX, ry, {
          width: rightBlockW,
          align: 'right',
        });
        ry += 13.5;
      }

      // Grand Total Bar
      ry += 2;
      doc.roundedRect(rightBlockX, ry, rightBlockW, 22, 4).fill(ACCENT);
      doc.font(fBold).fontSize(9.2).fillColor('#ffffff').text('Grand Total', rightBlockX + 8, ry + 6);
      doc.font(fBold).fontSize(9.5).fillColor('#ffffff').text(money(entry.amount), rightBlockX, ry + 6, {
        width: rightBlockW - 8,
        align: 'right',
      });
      ry += 27;

      doc.font(fRegular).fontSize(8).fillColor(MUTED).text('Amount Received', rightBlockX, ry);
      doc.font(fBold).fontSize(8).fillColor('#166534').text(money(entry.receivedAmount || 0), rightBlockX, ry, {
        width: rightBlockW,
        align: 'right',
      });
      ry += 14;

      const balDue = Number(entry.balanceDue || 0);
      doc.font(fBold).fontSize(8.2).fillColor(DARK).text('Balance Due', rightBlockX, ry);
      doc
        .font(fBold)
        .fontSize(8.5)
        .fillColor(balDue > 0 ? '#b91c1c' : '#166534')
        .text(money(balDue), rightBlockX, ry, {
          width: rightBlockW,
          align: 'right',
        });
      ry += 18;

      y = Math.max(ly, ry) + 12;

      // Footer section: Registered Warranties, Shop Warranty, Terms, Signature, Thank You & Website
      const warrantyLines = Array.isArray(warranties)
        ? warranties
            .filter((w) => w.status !== 'Voided')
            .map((w) => {
              const idPart = w.imei1 || w.serialNumber ? ` (IMEI/SL: ${w.imei1 || w.serialNumber})` : '';
              return `${w.certificateNo ? w.certificateNo + ' · ' : ''}${w.productName}${idPart}: ${w.warrantyType} (${w.warrantyDuration} ${w.warrantyUnit}) · Valid ${fmtDate(w.startDate)} to ${fmtDate(w.expiryDate)}${w.warrantyProvider ? ' · ' + w.warrantyProvider : ''}`;
            })
        : [];
      const termsText = entry.terms || shopSettings.invoiceTerms || '';
      const warrantyText = [warrantyLines.join('\n'), shopSettings.warrantyInfo || '']
        .filter(Boolean)
        .join('\n');
      const signText = shopSettings.signatureText || 'Authorised Signatory';
      const thankYou =
        shopSettings.invoiceThankYou || 'Thank you for shopping with Bismillah Mobiles!';

      let estFooterH = 72;
      doc.font(fRegular).fontSize(7.5);
      if (termsText) estFooterH += doc.heightOfString(termsText, { width: 320 }) + 16;
      if (warrantyText) estFooterH += doc.heightOfString(warrantyText, { width: 320 }) + 16;
      if (y + estFooterH > PAGE_BOTTOM) {
        doc.addPage();
        y = MARGIN;
      }

      doc.moveTo(MARGIN, y).lineTo(MARGIN + USABLE_W, y).strokeColor(BORDER).lineWidth(0.75).stroke();
      y += 8;

      const footerStartY = y;
      let fly = footerStartY;
      if (warrantyText) {
        doc.font(fBold).fontSize(7.8).fillColor(DARK).text('Warranty Information', MARGIN, fly);
        fly = doc.y + 1.5;
        doc.font(fRegular).fontSize(7.4).fillColor(MUTED).text(warrantyText, MARGIN, fly, {
          width: 330,
        });
        fly = doc.y + 6;
      }
      if (termsText) {
        doc.font(fBold).fontSize(7.8).fillColor(DARK).text('Terms & Conditions', MARGIN, fly);
        fly = doc.y + 1.5;
        doc.font(fRegular).fontSize(7.4).fillColor(MUTED).text(termsText, MARGIN, fly, {
          width: 330,
        });
        fly = doc.y + 6;
      }

      // Signatory block on right
      const sigBoxW = 175;
      const sigBoxX = MARGIN + USABLE_W - sigBoxW;
      doc.font(fRegular).fontSize(7.5).fillColor(MUTED).text(`For ${shopName}`, sigBoxX, footerStartY, {
        width: sigBoxW,
        align: 'right',
      });
      doc
        .moveTo(sigBoxX + 35, footerStartY + 34)
        .lineTo(sigBoxX + sigBoxW, footerStartY + 34)
        .strokeColor('#94a3b8')
        .lineWidth(0.6)
        .stroke();
      doc.font(fBold).fontSize(7.8).fillColor(DARK).text(signText, sigBoxX, footerStartY + 38, {
        width: sigBoxW,
        align: 'right',
      });

      y = Math.max(fly, footerStartY + 56) + 8;
      doc.font(fBold).fontSize(9).fillColor(ACCENT).text(thankYou, MARGIN, y, {
        width: USABLE_W,
        align: 'center',
      });
      y = doc.y + 3;
      if (shopWebsite) {
        const webHref = normalizeWebUrl(shopWebsite);
        doc
          .font(fRegular)
          .fontSize(7.8)
          .fillColor(ACCENT)
          .text(`Visit our website: ${shopWebsite}`, MARGIN, y, {
            width: USABLE_W,
            align: 'center',
            link: webHref || undefined,
            underline: true,
          });
        y = doc.y + 3;
      }
      doc
        .font(fRegular)
        .fontSize(7.2)
        .fillColor(MUTED)
        .text('This is a computer-generated invoice.', MARGIN, y, {
          width: USABLE_W,
          align: 'center',
        });

      // Stamp Page X of Y on all pages with bottom margin temporarily cleared
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i);
        const prevBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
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
    } catch (err) {
      reject(err);
    }
  });
}
