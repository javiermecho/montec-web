import { jsPDF } from 'jspdf';

/**
 * Convierte un elemento <svg> (por ejemplo QRCodeSVG de ARCA) en un DataURL PNG nítido para incrustar en jsPDF.
 */
async function svgElementToPngDataUrl(svgEl, pixelSize = 240) {
  if (!svgEl) return null;
  try {
    const serializer = new XMLSerializer();
    let svgString = serializer.serializeToString(svgEl);
    if (!svgString.includes('xmlns=')) {
      svgString = svgString.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const dataUrl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = pixelSize;
          canvas.height = pixelSize;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, pixelSize, pixelSize);
          ctx.drawImage(img, 0, 0, pixelSize, pixelSize);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });

    return dataUrl;
  } catch {
    return null;
  }
}

function money(val) {
  return `$${(Number(val) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Genera el PDF vectorial oficial del comprobante (formato A4 o Ticket 80mm).
 * Devuelve { doc, base64, blob, fileName }.
 */
export async function generateInvoicePdf({
  voucher,
  docMeta,
  businessInfo,
  fullDocNumber,
  ptoVtaStr,
  nroCmpStr,
  emissionDateStr,
  emissionTimeStr,
  customerInfo,
  ivaBreakdown,
  totals,
  caeInfo,
  viewMode = 'a4',
  qrSvgElement = null
}) {
  const safeDocSlug = String(docMeta.label || 'Comprobante').replace(/[^a-zA-Z0-9]+/g, '_');
  const safeNumSlug = String(fullDocNumber || '00001-00000001').replace(/[^0-9-]+/g, '');
  const fileName = `${safeDocSlug}_${safeNumSlug}.pdf`;
  const qrPng = qrSvgElement ? await svgElementToPngDataUrl(qrSvgElement, 260) : null;

  if (viewMode === 'ticket') {
    const itemsList = Array.isArray(voucher.items) ? voucher.items : [];
    const estHeight = Math.max(135, 95 + itemsList.length * 8 + (caeInfo.hasRealCae ? 46 : 16));
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, estHeight] });
    const w = 80;
    let y = 7;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(businessInfo.fantasyName.toUpperCase(), w / 2, y, { align: 'center' });
    y += 4.5;

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text(businessInfo.legalName, w / 2, y, { align: 'center' });
    y += 3.5;
    doc.text(`${businessInfo.address} - ${businessInfo.city}`, w / 2, y, { align: 'center' });
    y += 3.5;
    if (businessInfo.cuitEmisor) {
      doc.text(`CUIT: ${businessInfo.cuitEmisor}${businessInfo.iibb ? ` | IIBB: ${businessInfo.iibb}` : ''}`, w / 2, y, { align: 'center' });
      y += 3.5;
    }
    doc.text(`IVA: ${businessInfo.ivaCondition}`, w / 2, y, { align: 'center' });
    y += 4.5;

    doc.setFillColor(15, 23, 42);
    doc.rect(6, y - 3, w - 12, 5.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(docMeta.label, w / 2, y + 0.8, { align: 'center' });
    doc.setTextColor(0, 0, 0);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`Comp. Nro: ${fullDocNumber}`, 5, y); y += 3.5;
    doc.text(`Fecha: ${emissionDateStr} ${emissionTimeStr}`, 5, y); y += 3.5;
    if (voucher.orderRef) { doc.text(`Orden Taller: #${voucher.orderRef}`, 5, y); y += 3.5; }
    doc.text(`Cliente: ${customerInfo.name.slice(0, 34)}`, 5, y); y += 3.5;
    doc.text(`${customerInfo.docType}: ${customerInfo.docNumber || 'Consumidor Final'}`, 5, y); y += 3.5;
    doc.text(`Pago: ${customerInfo.paymentMethod}`, 5, y); y += 4;

    doc.setDrawColor(160);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(5, y, w - 5, y);
    y += 4;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text('CANT / DESCRIPCIÓN', 5, y);
    doc.text('TOTAL', w - 5, y, { align: 'right' });
    y += 3.5;

    doc.setFont('helvetica', 'normal');
    itemsList.forEach(item => {
      const qty = item.quantity || 1;
      const lineTotal = Math.round(qty * (item.price || 0));
      const label = `${qty}x ${item.name || 'Ítem'}`;
      const wrapped = doc.splitTextToSize(label, 48);
      doc.text(wrapped[0], 5, y);
      doc.text(`$${lineTotal.toLocaleString('es-AR')}`, w - 5, y, { align: 'right' });
      y += 3.8;
      if (wrapped.length > 1) {
        doc.text(wrapped[1], 5, y);
        y += 3.5;
      }
    });

    y += 1.5;
    doc.line(5, y, w - 5, y);
    y += 4.5;

    if (totals.discountAmount > 0) {
      doc.setFontSize(7.5);
      doc.text('Descuento:', 5, y);
      doc.text(`-${money(totals.discountAmount)}`, w - 5, y, { align: 'right' });
      y += 4;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('TOTAL:', 5, y);
    doc.text(money(totals.total), w - 5, y, { align: 'right' });
    y += 4.5;

    if (totals.advancePayment > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text('Seña imputada:', 5, y);
      doc.text(`-${money(totals.advancePayment)}`, w - 5, y, { align: 'right' });
      y += 3.5;
      doc.setFont('helvetica', 'bold');
      doc.text('Saldo abonado:', 5, y);
      doc.text(money(totals.cashCollected), w - 5, y, { align: 'right' });
      y += 4.5;
    }

    doc.line(5, y, w - 5, y);
    y += 4;

    if (caeInfo.isFiscal && caeInfo.hasRealCae) {
      if (qrPng) {
        doc.addImage(qrPng, 'PNG', (w - 28) / 2, y, 28, 28);
        y += 30;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(`CAE N°: ${caeInfo.caeNumber}`, w / 2, y, { align: 'center' });
      y += 3.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(`Vto. CAE: ${caeInfo.caeVtoStr}`, w / 2, y, { align: 'center' });
      y += 4;
      doc.setFontSize(6.5);
      doc.text('Comprobante Autorizado por ARCA / AFIP', w / 2, y, { align: 'center' });
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text('COMPROBANTE NO FISCAL', w / 2, y, { align: 'center' });
    }

    const base64 = doc.output('datauristring').split(',')[1];
    const blob = doc.output('blob');
    return { doc, base64, blob, fileName };
  }

  // ===== FORMATO A4 OFICIAL (210mm x 297mm) =====
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const m = 12;
  const pageW = 210;
  const boxW = pageW - m * 2;
  let y = 12;

  // Borde exterior cabecera
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(m, y, boxW, 42);

  // Línea divisoria vertical central
  const midX = pageW / 2;
  doc.line(midX, y + 18, midX, y + 42);

  // Caja central de Letra A/B/C/X
  doc.setFillColor(255, 255, 255);
  doc.rect(midX - 9, y, 18, 18, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(docMeta.letter, midX, y + 11.5, { align: 'center' });
  doc.setFontSize(7);
  doc.text(`CÓD. ${docMeta.code}`, midX, y + 16, { align: 'center' });

  // Izquierda: Datos del emisor
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(businessInfo.fantasyName.toUpperCase(), m + 4, y + 8);
  doc.setFontSize(8.5);
  doc.text(businessInfo.legalName, m + 4, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Domicilio: ${businessInfo.address} - ${businessInfo.city} (${businessInfo.state})`, m + 4, y + 20);
  doc.text(`Teléfono: ${businessInfo.phone}`, m + 4, y + 25);
  doc.setFont('helvetica', 'bold');
  doc.text(`Condición frente al IVA: ${businessInfo.ivaCondition}`, m + 4, y + 36);

  // Derecha: Tipo, número y CUIT
  const rightX = midX + 12;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(docMeta.label.slice(0, 26), rightX, y + 8);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Punto de Venta: ${ptoVtaStr}   Comp. Nro: ${nroCmpStr}`, rightX, y + 14.5);
  doc.text(`Fecha de Emisión: ${emissionDateStr} (${emissionTimeStr})`, rightX, y + 20);
  doc.text(`CUIT: ${businessInfo.cuitEmisor || 'Sin configurar'}`, rightX, y + 28);
  doc.text(`Ingresos Brutos: ${businessInfo.iibb || '—'}`, rightX, y + 33);
  doc.text(`Inicio de Actividades: ${businessInfo.startActivityDate}`, rightX, y + 38);

  y += 42;

  // Banda Período Facturado
  doc.setFillColor(241, 245, 249);
  doc.rect(m, y, boxW, 8, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(`Período Facturado Desde: ${emissionDateStr}   Hasta: ${emissionDateStr}`, m + 4, y + 5.2);
  doc.text(`Vto. Pago: ${caeInfo.caeVtoStr || emissionDateStr}`, m + boxW - 4, y + 5.2, { align: 'right' });
  y += 8;

  // Datos del Receptor
  const hasOrderInfo = Boolean(voucher.orderRef || voucher.deviceModel);
  const clientBoxH = hasOrderInfo ? 28 : 20;
  doc.rect(m, y, boxW, clientBoxH);
  doc.setFont('helvetica', 'bold');
  doc.text(`${customerInfo.docType}: `, m + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(String(customerInfo.docNumber || 'Consumidor Final'), m + 16, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text('Razón Social / Nombre: ', m + 58, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(customerInfo.name.toUpperCase().slice(0, 48), m + 94, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text('Cond. IVA: ', m + 4, y + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(customerInfo.taxCondition, m + 22, y + 12.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Cond. Venta: ', m + 115, y + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(customerInfo.paymentMethod, m + 136, y + 12.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Domicilio: ', m + 4, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.text(String(customerInfo.address || 'Mar del Plata').slice(0, 75), m + 22, y + 18);

  if (hasOrderInfo) {
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Orden Taller: #${voucher.orderRef || '-'}${voucher.deviceModel ? `  |  Equipo: ${voucher.deviceModel}` : ''}`,
      m + 4,
      y + 24.5
    );
  }
  y += clientBoxH + 4;

  // Tabla de ítems
  doc.setFillColor(241, 245, 249);
  doc.rect(m, y, boxW, 8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('CÓDIGO', m + 3, y + 5.3);
  doc.text('PRODUCTO / SERVICIO', m + 28, y + 5.3);
  doc.text('CANT.', m + 118, y + 5.3, { align: 'center' });
  doc.text('PRECIO UNIT.', m + 148, y + 5.3, { align: 'right' });
  doc.text('SUBTOTAL', m + boxW - 3, y + 5.3, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const itemsList = Array.isArray(voucher.items) ? voucher.items : [];
  itemsList.forEach((item, idx) => {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price) || 0;
    const disc = Number(item.discountPercent) || 0;
    const lineSub = qty * price * (1 - disc / 100);
    const wrappedName = doc.splitTextToSize(String(item.name || 'Servicio'), 82);
    const rowH = Math.max(7, wrappedName.length * 4.2 + 2.5);

    doc.setDrawColor(210);
    doc.line(m, y + rowH, m + boxW, y + rowH);
    doc.setDrawColor(15, 23, 42);

    doc.text(String(item.sku || `ITEM-${idx + 1}`).slice(0, 12), m + 3, y + 4.8);
    doc.text(wrappedName, m + 28, y + 4.8);
    doc.text(String(qty), m + 118, y + 4.8, { align: 'center' });
    doc.text(money(price), m + 148, y + 4.8, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(money(lineSub), m + boxW - 3, y + 4.8, { align: 'right' });
    doc.setFont('helvetica', 'normal');

    y += rowH;
  });

  // Totales (al pie de la tabla o posicionado limpio)
  y = Math.max(y + 8, 195);
  doc.setFillColor(248, 250, 252);
  const totalsBoxH = totals.advancePayment > 0 ? 34 : 25;
  doc.rect(m, y, boxW, totalsBoxH, 'FD');

  doc.setFontSize(8);
  if (voucher.notes) {
    const wrappedNotes = doc.splitTextToSize(`Observaciones: ${voucher.notes}`, 92);
    doc.text(wrappedNotes.slice(0, 3), m + 4, y + 6);
  }
  doc.text(`Operador: ${voucher.seller || 'Mostrador Montec'}`, m + 4, y + totalsBoxH - 4);

  let ty = y + 6;
  const labelX = m + 112;
  const valX = m + boxW - 4;

  if (docMeta.discriminatesIva) {
    doc.text('Importe Neto Gravado:', labelX, ty);
    doc.text(money(ivaBreakdown.netoGravado), valX, ty, { align: 'right' });
    ty += 4.8;
    ivaBreakdown.byRate.forEach(({ rate, amount }) => {
      doc.text(`IVA ${rate}%:`, labelX, ty);
      doc.text(money(amount), valX, ty, { align: 'right' });
      ty += 4.8;
    });
  } else {
    doc.text('Subtotal:', labelX, ty);
    doc.text(money(totals.subtotal), valX, ty, { align: 'right' });
    ty += 4.8;
    if (totals.discountAmount > 0) {
      doc.text('Descuento:', labelX, ty);
      doc.text(`-${money(totals.discountAmount)}`, valX, ty, { align: 'right' });
      ty += 4.8;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('IMPORTE TOTAL:', labelX, ty + 2);
  doc.text(money(totals.total), valX, ty + 2, { align: 'right' });
  ty += 7;

  if (totals.advancePayment > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Seña imputada:', labelX, ty);
    doc.text(`-${money(totals.advancePayment)}`, valX, ty, { align: 'right' });
    ty += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.text('Saldo abonado hoy:', labelX, ty);
    doc.text(money(totals.cashCollected), valX, ty, { align: 'right' });
  }

  y += totalsBoxH + 4;

  // Pie Fiscal ARCA (QR + CAE)
  doc.rect(m, y, boxW, 34);
  if (caeInfo.isFiscal && caeInfo.hasRealCae) {
    if (qrPng) {
      doc.addImage(qrPng, 'PNG', m + 4, y + 3, 28, 28);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('ARCA — Comprobante Autorizado', m + 36, y + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('Esta Administración Federal no se responsabiliza por los datos ingresados en el detalle de la operación.', m + 36, y + 15.5);
    doc.text('Resolución General AFIP N° 4291/2018 y 4892/2020', m + 36, y + 20.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`CAE N°: ${caeInfo.caeNumber}`, m + boxW - 4, y + 12, { align: 'right' });
    doc.setFontSize(8.5);
    doc.text(`Fecha de Vto. de CAE: ${caeInfo.caeVtoStr}`, m + boxW - 4, y + 19, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Pág. 1 / 1', m + boxW - 4, y + 27, { align: 'right' });
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(
      caeInfo.isFiscal
        ? 'DOCUMENTO NO VÁLIDO COMO FACTURA — PENDIENTE DE AUTORIZACIÓN ARCA (SIN CAE)'
        : 'COMPROBANTE INTERNO NO FISCAL — NO VÁLIDO COMO FACTURA',
      pageW / 2,
      y + 15,
      { align: 'center' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`${businessInfo.fantasyName} • ${businessInfo.address}, ${businessInfo.city}`, pageW / 2, y + 22, { align: 'center' });
  }

  const base64 = doc.output('datauristring').split(',')[1];
  const blob = doc.output('blob');
  return { doc, base64, blob, fileName };
}
