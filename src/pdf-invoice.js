import PDFDocument from 'pdfkit';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtMoney(n) {
  return (
    'Rs. ' +
    Number(n || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function fmtDate(val) {
  if (!val) return '';
  const d = new Date(String(val).length === 10 ? `${val}T12:00:00` : val);
  if (Number.isNaN(d.getTime())) return String(val);
  const day = String(d.getDate()).padStart(2, '0');
  return `${day} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function sanitizeInvoiceFilename(entry) {
  const raw = entry.invoiceNo || entry.id.slice(0, 8).toUpperCase();
  return `Invoice-${String(raw).replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
}

/**
 * Render an invoice/bill PDF entirely in memory (returns a Buffer).
 */
export function generateInvoicePdfBuffer({ entry, items, party, shopSettings }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const left = 36;
    const right = pageW - 36;
    const contentW = right - left;
    const isPurchase = ['Purchase', 'Purchase Order', 'Debit Note'].includes(entry.type);
    const accent = isPurchase ? '#0d84e8' : '#ed1c3d';
    const invNo = entry.invoiceNo || entry.id.slice(0, 8).toUpperCase();

    // Header: Blue BM logo badge + Shop Info + Invoice Title
    doc.save();
    doc.roundedRect(left, 36, 44, 44, 9).fill('#0d84e8');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16).text('BM', left, 51, {
      width: 44,
      align: 'center',
    });
    doc.restore();

    const infoX = left + 56;
    let infoY = 35;
    doc
      .fillColor('#18263b')
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(shopSettings.shop || 'Bismillah Mobiles', infoX, infoY, { width: 280 });
    infoY = doc.y + 2;

    doc.font('Helvetica').fontSize(9.5).fillColor('#4a5c70');
    if (shopSettings.shopAddress) {
      doc.text(shopSettings.shopAddress, infoX, infoY, { width: 280 });
      infoY = doc.y + 1;
    }
    const contactParts = [];
    if (shopSettings.phone) contactParts.push(`Phone: ${shopSettings.phone}`);
    if (shopSettings.email) contactParts.push(`Email: ${shopSettings.email}`);
    if (contactParts.length) {
      doc.text(contactParts.join('  |  '), infoX, infoY, { width: 280 });
      infoY = doc.y + 1;
    }
    if (shopSettings.websiteUrl) {
      doc.fillColor('#0d84e8').text(shopSettings.websiteUrl, infoX, infoY, { width: 280 });
      infoY = doc.y + 1;
    }
    if (shopSettings.gstin) {
      doc.fillColor('#4a5c70').text(`GSTIN: ${shopSettings.gstin}`, infoX, infoY, { width: 280 });
      infoY = doc.y + 1;
    }

    // Right side Invoice title & number
    const docLabel =
      entry.type === 'Sale'
        ? 'TAX INVOICE'
        : entry.type === 'Purchase'
        ? 'PURCHASE BILL'
        : entry.type.toUpperCase();
    doc.font('Helvetica-Bold').fontSize(15).fillColor(accent).text(docLabel, left, 36, {
      width: contentW,
      align: 'right',
    });
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#18263b')
      .text(`Invoice No: ${invNo}`, left, 56, { width: contentW, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#4a5c70')
      .text(`Date: ${fmtDate(entry.date)}`, left, 71, { width: contentW, align: 'right' });

    let y = Math.max(infoY, 92) + 10;
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#dce4ee').lineWidth(1).stroke();
    y += 12;

    // Customer & Payment Info Card
    const custName = party?.name || 'Walk-in / Cash Customer';
    const custPhone = entry.customerPhone || party?.phone || 'Not provided';
    const boxH = entry.stateOfSupply ? 68 : 54;
    doc.roundedRect(left, y, contentW, boxH, 6).fill('#f4f8fd');

    doc
      .fillColor('#6b7a8c')
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(isPurchase ? 'SUPPLIER DETAILS' : 'CUSTOMER DETAILS', left + 12, y + 9);
    doc
      .fillColor('#18263b')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(custName, left + 12, y + 21, { width: 250 });
    doc
      .fillColor('#4a5c70')
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Mobile: ${custPhone}`, left + 12, y + 36, { width: 250 });
    if (entry.stateOfSupply) {
      doc.text(`State of Supply: ${entry.stateOfSupply}`, left + 12, y + 49, { width: 250 });
    }

    const payLabel = entry.paymentType || entry.channel || 'Cash';
    const balDue = Number(entry.balanceDue ?? (entry.channel === 'Credit' ? entry.amount : 0));
    const statusText = balDue === 0 ? 'Paid' : entry.receivedAmount > 0 ? 'Partial' : 'Credit';

    doc
      .fillColor('#6b7a8c')
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('PAYMENT DETAILS', left + 270, y + 9, { width: contentW - 282, align: 'right' });
    doc
      .fillColor('#18263b')
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Payment Method: ${payLabel}`, left + 270, y + 23, {
        width: contentW - 282,
        align: 'right',
      });
    doc
      .font('Helvetica-Bold')
      .fillColor(balDue > 0 ? '#ed1c3d' : '#0c9b6e')
      .text(`Status: ${statusText}`, left + 270, y + 38, {
        width: contentW - 282,
        align: 'right',
      });

    y += boxH + 14;

    // Items Table
    const cols = {
      idx: { x: left, w: 24 },
      item: { x: left + 24, w: 205 },
      qty: { x: left + 229, w: 54 },
      rate: { x: left + 283, w: 74 },
      disc: { x: left + 357, w: 55 },
      tax: { x: left + 412, w: 55 },
      total: { x: left + 467, w: contentW - 467 },
    };

    const drawTableHeader = (topY) => {
      doc.rect(left, topY, contentW, 24).fill('#18263b');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
      doc.text('#', cols.idx.x + 6, topY + 8, { width: cols.idx.w - 6 });
      doc.text('Item & IMEI / Serial Details', cols.item.x + 4, topY + 8, { width: cols.item.w });
      doc.text('Qty', cols.qty.x, topY + 8, { width: cols.qty.w - 4, align: 'right' });
      doc.text('Price', cols.rate.x, topY + 8, { width: cols.rate.w - 4, align: 'right' });
      doc.text('Disc', cols.disc.x, topY + 8, { width: cols.disc.w - 4, align: 'right' });
      doc.text('GST', cols.tax.x, topY + 8, { width: cols.tax.w - 4, align: 'right' });
      doc.text('Amount', cols.total.x, topY + 8, { width: cols.total.w - 6, align: 'right' });
      return topY + 24;
    };

    y = drawTableHeader(y);

    const rowsToDraw =
      Array.isArray(items) && items.length
        ? items
        : [
            {
              name: entry.note || entry.type,
              qty: entry.qty || 1,
              unit: 'Piece',
              rate: entry.unitRate ?? entry.amount,
              discount: entry.discountTotal || 0,
              taxAmount: entry.taxTotal || 0,
              taxRate: 0,
              total: entry.amount,
              description: '',
              serialNumbers: [],
              batch: '',
            },
          ];

    rowsToDraw.forEach((it, idx) => {
      const detailLines = [];
      if (it.description) detailLines.push(it.description);
      if (Array.isArray(it.serialNumbers) && it.serialNumbers.length) {
        detailLines.push(`IMEI/Serial: ${it.serialNumbers.join(', ')}`);
      }
      if (it.batch) detailLines.push(`Batch: ${it.batch}`);
      const detailText = detailLines.join(' | ');

      doc.font('Helvetica-Bold').fontSize(9.5);
      const nameH = doc.heightOfString(it.name || 'Item', { width: cols.item.w - 8 });
      doc.font('Helvetica').fontSize(8);
      const detH = detailText ? doc.heightOfString(detailText, { width: cols.item.w - 8 }) + 2 : 0;
      const rowH = Math.max(26, nameH + detH + 12);

      if (y + rowH > 725) {
        doc.addPage();
        y = drawTableHeader(36);
      }

      if (idx % 2 === 1) {
        doc.rect(left, y, contentW, rowH).fill('#fafcff');
      }

      doc.fillColor('#18263b').font('Helvetica').fontSize(9).text(String(idx + 1), cols.idx.x + 6, y + 7);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(it.name || 'Item', cols.item.x + 4, y + 6, { width: cols.item.w - 8 });
      if (detailText) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#576777')
          .text(detailText, cols.item.x + 4, y + 7 + nameH, { width: cols.item.w - 8 });
      }

      doc.fillColor('#18263b').font('Helvetica').fontSize(9);
      doc.text(`${it.qty} ${it.unit || 'Pc'}`, cols.qty.x, y + 7, {
        width: cols.qty.w - 4,
        align: 'right',
      });
      doc.text(fmtMoney(it.rate), cols.rate.x, y + 7, {
        width: cols.rate.w - 4,
        align: 'right',
      });
      doc.text(fmtMoney(it.discount || 0), cols.disc.x, y + 7, {
        width: cols.disc.w - 4,
        align: 'right',
      });
      doc.text(
        fmtMoney(it.taxAmount || 0) + (it.taxRate ? `\n(${it.taxRate}%)` : ''),
        cols.tax.x,
        y + 7,
        { width: cols.tax.w - 4, align: 'right' }
      );
      doc.font('Helvetica-Bold').text(fmtMoney(it.total), cols.total.x, y + 7, {
        width: cols.total.w - 6,
        align: 'right',
      });

      y += rowH;
      doc.moveTo(left, y).lineTo(right, y).strokeColor('#e7eef6').lineWidth(0.7).stroke();
    });

    y += 14;
    if (y > 670) {
      doc.addPage();
      y = 36;
    }

    // Totals Summary (Right Column) + Notes/Payments (Left Column)
    const sumX = left + 300;
    const sumW = contentW - 300;
    const subtotalVal = Number(entry.subtotal ?? entry.amount);
    const discVal = Number(entry.discountTotal ?? 0);
    const taxVal = Number(entry.taxTotal ?? 0);
    const paidVal = Number(
      entry.receivedAmount ?? (entry.channel === 'Credit' ? 0 : entry.amount)
    );

    let leftY = y;
    if (Array.isArray(entry.payments) && entry.payments.length) {
      doc
        .fillColor('#18263b')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text('Payment Breakdown', left, leftY);
      leftY = doc.y + 4;
      doc.font('Helvetica').fontSize(9).fillColor('#4a5c70');
      for (const pm of entry.payments) {
        doc.text(
          `• ${pm.method}: ${fmtMoney(pm.amount)}${pm.reference ? ` (${pm.reference})` : ''}`,
          left,
          leftY,
          { width: 270 }
        );
        leftY = doc.y + 2;
      }
      leftY += 6;
    }

    if (entry.note) {
      doc.fillColor('#18263b').font('Helvetica-Bold').fontSize(9).text('Notes:', left, leftY);
      leftY = doc.y + 2;
      doc.font('Helvetica').fontSize(8.5).fillColor('#576777').text(entry.note, left, leftY, {
        width: 270,
      });
      leftY = doc.y + 6;
    }

    const drawSumRow = (label, val, bold = false, color = '#18263b') => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10.5 : 9.5).fillColor(color);
      doc.text(label, sumX, y, { width: sumW / 2 });
      doc.text(val, sumX + sumW / 2, y, { width: sumW / 2, align: 'right' });
      y += bold ? 18 : 15;
    };

    drawSumRow('Subtotal:', fmtMoney(subtotalVal));
    drawSumRow('Discount:', fmtMoney(discVal));
    drawSumRow('Applicable GST:', fmtMoney(taxVal));
    doc.moveTo(sumX, y - 2).lineTo(right, y - 2).strokeColor('#cbd6e2').lineWidth(0.8).stroke();
    y += 4;
    drawSumRow('Total Amount:', fmtMoney(entry.amount), true, '#18263b');
    drawSumRow('Amount Paid:', fmtMoney(paidVal), false, '#0c9b6e');
    drawSumRow('Balance Due:', fmtMoney(balDue), true, balDue > 0 ? '#ed1c3d' : '#0c9b6e');

    y = Math.max(y, leftY) + 16;

    const termsText = entry.terms || shopSettings.invoiceTerms || '';
    if (termsText) {
      if (y > 730) {
        doc.addPage();
        y = 36;
      }
      doc
        .fillColor('#18263b')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('Terms & Conditions', left, y);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#576777')
        .text(termsText, left, doc.y + 3, { width: contentW });
      y = doc.y + 14;
    }

    if (y > 760) {
      doc.addPage();
      y = 36;
    }
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#e7eef6').lineWidth(0.8).stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#0d84e8')
      .text(
        shopSettings.invoiceThankYou || 'Thank you for shopping with Bismillah Mobiles!',
        left,
        y + 10,
        { width: contentW, align: 'center' }
      );

    doc.end();
  });
}
