import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Printer, 
  Download, 
  MessageSquare, 
  Mail,
  X, 
  CheckCircle2, 
  ShieldCheck, 
  FileText, 
  Receipt,
  Copy,
  Check,
  RefreshCw,
  Send
} from 'lucide-react';
import { generateInvoicePdf } from '../../utils/invoicePdfGenerator';
import { sendWhatsAppDocument, sendInvoiceEmail } from '../../services/api';

/**
 * Mapeo de Códigos de Comprobantes según tablas oficiales de AFIP / ARCA
 */
export const AFIP_DOCUMENT_TYPES = {
  FACTURA_A: {
    letter: 'A',
    code: '001',
    label: 'FACTURA A',
    afipCode: 1,
    discriminatesIva: true
  },
  FACTURA_B: {
    letter: 'B',
    code: '006',
    label: 'FACTURA B',
    afipCode: 6,
    discriminatesIva: false
  },
  FACTURA_C: {
    letter: 'C',
    code: '011',
    label: 'FACTURA C',
    afipCode: 11,
    discriminatesIva: false
  },
  NOTA_CREDITO_A: {
    letter: 'A',
    code: '003',
    label: 'NOTA DE CRÉDITO A',
    afipCode: 3,
    discriminatesIva: true
  },
  NOTA_CREDITO_B: {
    letter: 'B',
    code: '008',
    label: 'NOTA DE CRÉDITO B',
    afipCode: 8,
    discriminatesIva: false
  },
  NOTA_CREDITO_C: {
    letter: 'C',
    code: '013',
    label: 'NOTA DE CRÉDITO C',
    afipCode: 13,
    discriminatesIva: false
  },
  PRESUPUESTO: {
    letter: 'X',
    code: '000',
    label: 'PRESUPUESTO (NO VÁLIDO COMO FACTURA)',
    afipCode: 0,
    discriminatesIva: false
  },
  REMITO: {
    letter: 'R',
    code: '091',
    label: 'REMITO DE ENTREGA',
    afipCode: 91,
    discriminatesIva: false
  },
  TICKET_X: {
    letter: 'X',
    code: '000',
    label: 'TICKET NO FISCAL',
    afipCode: 0,
    discriminatesIva: false
  },
  RECIBO: {
    letter: 'X',
    code: '000',
    label: 'RECIBO DE PAGO',
    afipCode: 0,
    discriminatesIva: false
  }
};

/**
 * Generador de payload y URL oficial de Código QR de AFIP según RG 4892/2020.
 * Solo genera URL cuando existen CUIT emisor y CAE reales (sin fallbacks ficticios).
 */
export function buildAfipQrUrl({
  cuitEmisor,
  puntoVenta = 1,
  tipoComprobante = 6,
  numeroComprobante = 1,
  importeTotal = 0,
  fecha = new Date(),
  tipoDocReceptor = 99,
  nroDocReceptor = 0,
  cae = ''
}) {
  const cleanCuitStr = String(cuitEmisor || '').replace(/[^0-9]/g, '');
  const cleanCaeStr = String(cae || '').replace(/[^0-9]/g, '');
  if (cleanCuitStr.length !== 11 || cleanCaeStr.length < 14) {
    return { qrPayload: null, qrUrl: null };
  }

  const cleanCuitEmisor = parseInt(cleanCuitStr, 10);
  const cleanNroDoc = parseInt(String(nroDocReceptor || '0').replace(/[^0-9]/g, ''), 10) || 0;
  
  let fechaIso = '';
  try {
    const d = new Date(fecha);
    fechaIso = !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
  } catch {
    fechaIso = new Date().toISOString().split('T')[0];
  }

  const qrPayload = {
    ver: 1,
    fecha: fechaIso,
    cuit: cleanCuitEmisor,
    ptoVta: parseInt(puntoVenta, 10) || 1,
    tipoCmp: parseInt(tipoComprobante, 10) || 6,
    nroCmp: parseInt(numeroComprobante, 10) || 1,
    importe: parseFloat(importeTotal) || 0,
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: cleanNroDoc > 0 ? (cleanNroDoc > 99999999 ? 80 : 96) : 99,
    nroDocRec: cleanNroDoc,
    tipoCodAut: 'E',
    codAut: parseInt(cleanCaeStr.slice(0, 14), 10)
  };

  try {
    const jsonStr = JSON.stringify(qrPayload);
    const base64Str = btoa(unescape(encodeURIComponent(jsonStr)));
    return {
      qrPayload,
      qrUrl: `https://www.afip.gob.ar/fe/qr/?p=${base64Str}`
    };
  } catch (err) {
    console.error('Error al generar QR AFIP:', err);
    return {
      qrPayload,
      qrUrl: null
    };
  }
}

export default function OfficialFiscalInvoice({ 
  voucher, 
  businessConfig, 
  onClose, 
  onNewSale,
  initialViewMode = 'a4',
  autoPrint = false
}) {
  const [viewMode, setViewMode] = useState(initialViewMode); // 'a4' | 'ticket'
  const [copiedCae, setCopiedCae] = useState(false);
  const autoPrintedRef = useRef(false);
  const qrContainerRef = useRef(null);

  // Estados para PDF, WhatsApp PDF y Email PDF
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [showWaModal, setShowWaModal] = useState(false);
  const [waPhoneInput, setWaPhoneInput] = useState(voucher?.customer?.phone || '');
  const [waMessageInput, setWaMessageInput] = useState('');
  const [isSendingWa, setIsSendingWa] = useState(false);

  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailToInput, setEmailToInput] = useState(voucher?.customer?.email || '');
  const [emailSubjectInput, setEmailSubjectInput] = useState('');
  const [emailBodyInput, setEmailBodyInput] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  const [actionFeedback, setActionFeedback] = useState(null); // { type: 'success'|'error'|'info', text: '' }

  const showFeedback = (type, text) => {
    setActionFeedback({ type, text });
    setTimeout(() => setActionFeedback(null), 5000);
  };

  // Disparar impresión segura una vez que el DOM y fuentes/SVG hayan pintado completamente
  const triggerSafePrint = () => {
    const run = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
        });
      });
    };
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(run).catch(run);
    } else {
      run();
    }
  };

  useEffect(() => {
    if (autoPrint && voucher && !autoPrintedRef.current) {
      autoPrintedRef.current = true;
      triggerSafePrint();
    }
  }, [autoPrint, voucher]);

  if (!voucher) return null;

  const rawDocType = String(voucher.documentType || 'TICKET_X').toUpperCase();
  const docMeta = AFIP_DOCUMENT_TYPES[rawDocType] || AFIP_DOCUMENT_TYPES.TICKET_X;
  const isFiscal = rawDocType.startsWith('FACTURA') || rawDocType.startsWith('NOTA_CREDITO');

  // Datos de la empresa emisora (sin CUIT ni fechas inventadas)
  const business = businessConfig?.business || {};
  const afip = businessConfig?.afip || {};
  const contact = businessConfig?.contact || {};

  const fantasyName = business.fantasyName || 'MONTEC';
  const legalName = business.legalName || 'MONTEC SERVICIO TÉCNICO';
  const cuitEmisor = business.cuit || afip.cuit || '';
  const iibb = business.iibb || '';
  const address = business.address || 'Montes Carballo 943';
  const city = business.city || 'Mar del Plata';
  const state = business.state || 'Buenos Aires';
  const ivaCondition = business.ivaCondition || 'Sin configurar';
  const startActivityDate = business.startActivityDate 
    ? new Date(business.startActivityDate).toLocaleDateString('es-AR')
    : '—';

  // Punto de venta y número de comprobante
  const puntoVentaNum = parseInt(voucher.puntoVenta || afip.puntoVenta || 1, 10) || 1;
  const ptoVtaStr = String(puntoVentaNum).padStart(5, '0');

  // Extraer número de comprobante o generar secuencial
  let rawNumber = 1;
  const docNumStr = String(voucher.documentNumber || voucher.ticketNumber || '');
  const matchNum = docNumStr.match(/(\d+)$/);
  if (matchNum) {
    rawNumber = parseInt(matchNum[1], 10);
  }
  const nroCmpStr = String(rawNumber).padStart(8, '0');
  const fullDocNumber = `${ptoVtaStr}-${nroCmpStr}`;

  // Fechas
  const emissionDateObj = voucher.createdAt ? new Date(voucher.createdAt) : new Date();
  const emissionDateStr = emissionDateObj.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const emissionTimeStr = emissionDateObj.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit'
  });

  // CAE real únicamente (nunca inventar CAE en frontend)
  const hasRealCae = Boolean(voucher.cae && String(voucher.cae).replace(/[^0-9]/g, '').length >= 14);
  const caeNumber = hasRealCae ? String(voucher.cae).trim() : null;
  const caeVtoStr = hasRealCae ? (voucher.caeVto || '—') : null;

  function cleanNum(val) {
    return String(val || '').replace(/[^0-9]/g, '');
  }

  // Datos del cliente / receptor
  const customer = voucher.customer || {};
  const customerName = customer.name || 'CONSUMIDOR FINAL';
  const customerDocType = customer.docType || (cleanNum(customer.docNumber).length === 11 ? 'CUIT' : 'DNI');
  const customerDocNumber = customer.docNumber || '0';
  const customerTaxCondition = customer.taxCondition || 'CONSUMIDOR FINAL';
  const customerAddress = customer.address || 'Mar del Plata';
  const paymentMethod = voucher.paymentMethod || 'Efectivo';

  // Cálculos de IVA y Netos por alícuota de cada ítem (en Notas de Crédito usar valor absoluto para comprobante y QR ARCA)
  const total = Math.abs(parseFloat(voucher.total || 0));
  const subtotal = Math.abs(parseFloat(voucher.subtotal || total));
  const discountAmount = Math.abs(parseFloat(voucher.discountAmount || 0));
  const advancePayment = Math.abs(parseFloat(voucher.advancePayment || 0));
  const cashCollected = voucher.cashCollected !== undefined && voucher.cashCollected !== null
    ? Math.abs(parseFloat(voucher.cashCollected))
    : Math.max(0, total - advancePayment);

  const ivaBreakdown = (() => {
    if (!docMeta.discriminatesIva) {
      return { netoGravado: subtotal, netoExento: 0, totalIva: 0, byRate: [] };
    }
    const itemsArr = Array.isArray(voucher.items) ? voucher.items : [];
    const rateMap = new Map();
    let netoGrav = 0;
    let netoEx = 0;
    let ivaSum = 0;

    if (itemsArr.length > 0) {
      itemsArr.forEach(item => {
        const qty = Number(item.quantity) || 1;
        const price = Number(item.price) || 0;
        const disc = Number(item.discountPercent) || 0;
        const lineNet = qty * price * (1 - disc / 100);
        const rate = item.ivaPercent !== undefined && item.ivaPercent !== null ? Number(item.ivaPercent) : 21;
        if (rate <= 0) {
          netoEx += lineNet;
        } else {
          const lineIva = lineNet * (rate / 100);
          netoGrav += lineNet;
          ivaSum += lineIva;
          rateMap.set(rate, (rateMap.get(rate) || 0) + lineIva);
        }
      });
    } else {
      netoGrav = Math.round((total / 1.21) * 100) / 100;
      ivaSum = Math.round((total - netoGrav) * 100) / 100;
      rateMap.set(21, ivaSum);
    }

    const byRate = Array.from(rateMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([rate, amount]) => ({ rate, amount: Math.round(amount * 100) / 100 }));

    return {
      netoGravado: Math.round(netoGrav * 100) / 100,
      netoExento: Math.round(netoEx * 100) / 100,
      totalIva: Math.round(ivaSum * 100) / 100,
      byRate
    };
  })();

  // Código QR oficial de AFIP (solo si existe CAE real y CUIT real)
  const { qrUrl } = isFiscal && hasRealCae
    ? buildAfipQrUrl({
        cuitEmisor,
        puntoVenta: puntoVentaNum,
        tipoComprobante: docMeta.afipCode,
        numeroComprobante: rawNumber,
        importeTotal: total,
        fecha: emissionDateObj,
        tipoDocReceptor: customerDocType === 'CUIT' ? 80 : 96,
        nroDocReceptor: customerDocNumber,
        cae: caeNumber
      })
    : { qrUrl: null };

  const handleCopyCae = () => {
    if (!caeNumber) return;
    navigator.clipboard.writeText(caeNumber);
    setCopiedCae(true);
    setTimeout(() => setCopiedCae(false), 2500);
  };

  const handlePrint = () => {
    triggerSafePrint();
  };

  const buildPdfObject = async () => {
    const svgEl = qrContainerRef.current ? qrContainerRef.current.querySelector('svg') : null;
    return await generateInvoicePdf({
      voucher,
      docMeta,
      businessInfo: {
        fantasyName,
        legalName,
        cuitEmisor,
        iibb,
        address,
        city,
        state,
        phone: contact.technicalWhatsapp || contact.supportPhone || '+54 9 223 544-4991',
        ivaCondition,
        startActivityDate
      },
      fullDocNumber,
      ptoVtaStr,
      nroCmpStr,
      emissionDateStr,
      emissionTimeStr,
      customerInfo: {
        name: customerName,
        docType: customerDocType,
        docNumber: customerDocNumber,
        taxCondition: customerTaxCondition,
        address: customerAddress,
        paymentMethod
      },
      ivaBreakdown,
      totals: {
        total,
        subtotal,
        discountAmount,
        advancePayment,
        cashCollected
      },
      caeInfo: {
        isFiscal,
        hasRealCae,
        caeNumber,
        caeVtoStr
      },
      viewMode,
      qrSvgElement: svgEl
    });
  };

  const handleDownloadPdf = async () => {
    setIsGeneratingPdf(true);
    try {
      const { doc, fileName } = await buildPdfObject();
      doc.save(fileName);
      showFeedback('success', `✅ PDF descargado: ${fileName}`);
    } catch (err) {
      showFeedback('error', 'Error al generar PDF: ' + err.message);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const buildDefaultShareMessage = () => (
    `¡Hola ${customerName}! 👋 Te enviamos tu ${docMeta.label} N° ${fullDocNumber} de *${fantasyName}* en formato PDF.\n\n` +
    `📄 *Comprobante:* ${fullDocNumber}\n` +
    `💰 *Total:* $${total.toLocaleString('es-AR')}\n` +
    (advancePayment > 0 ? `💵 *Seña imputada:* -$${advancePayment.toLocaleString('es-AR')} | *Saldo abonado:* $${cashCollected.toLocaleString('es-AR')}\n` : '') +
    (hasRealCae ? `🛡️ *CAE:* ${caeNumber} (Vto: ${caeVtoStr})\n` : '') +
    `📍 ${address}, ${city}\n\n` +
    `¡Muchas gracias por tu confianza!`
  );

  const handleOpenWaModal = () => {
    setWaPhoneInput(customer.phone || '');
    setWaMessageInput(buildDefaultShareMessage());
    setShowWaModal(true);
  };

  const handleSendWhatsAppPdf = async () => {
    const cleanPhone = cleanNum(waPhoneInput);
    if (!cleanPhone || cleanPhone.length < 8) {
      showFeedback('error', 'Ingresá un número de WhatsApp válido del cliente.');
      return;
    }
    setIsSendingWa(true);
    try {
      const { doc, base64, fileName } = await buildPdfObject();
      const res = await sendWhatsAppDocument({
        phone: cleanPhone,
        pdfBase64: base64,
        fileName,
        caption: waMessageInput,
        customerName
      });

      if (res?.success) {
        setShowWaModal(false);
        showFeedback('success', `✅ Comprobante PDF enviado por WhatsApp a ${waPhoneInput}.`);
      } else {
        // Fallback: descargar el PDF y abrir WhatsApp Web para adjuntar
        doc.save(fileName);
        const waFullPhone = cleanPhone.startsWith('549') ? cleanPhone : (cleanPhone.startsWith('54') ? '549' + cleanPhone.slice(2) : '549' + cleanPhone);
        window.open(`https://wa.me/${waFullPhone}?text=${encodeURIComponent(waMessageInput)}`, '_blank', 'noopener,noreferrer');
        setShowWaModal(false);
        showFeedback('info', `ℹ️ WhatsApp directo no vinculado (${res?.error || 'sin sesión'}). Se descargó ${fileName} y se abrió WhatsApp Web.`);
      }
    } catch (err) {
      showFeedback('error', 'Error enviando por WhatsApp: ' + err.message);
    } finally {
      setIsSendingWa(false);
    }
  };

  const handleOpenEmailModal = () => {
    setEmailToInput(customer.email || '');
    setEmailSubjectInput(`${docMeta.label} N° ${fullDocNumber} - ${fantasyName}`);
    setEmailBodyInput(buildDefaultShareMessage().replace(/\*/g, ''));
    setShowEmailModal(true);
  };

  const handleSendEmailPdf = async () => {
    const cleanEmail = String(emailToInput || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      showFeedback('error', 'Ingresá una dirección de correo electrónico válida.');
      return;
    }
    setIsSendingEmail(true);
    try {
      const { doc, base64, fileName } = await buildPdfObject();
      const res = await sendInvoiceEmail({
        to: cleanEmail,
        subject: emailSubjectInput,
        text: emailBodyInput,
        pdfBase64: base64,
        fileName
      });

      if (res?.success) {
        setShowEmailModal(false);
        showFeedback('success', `✅ Comprobante PDF enviado por mail a ${cleanEmail}.`);
      } else {
        // Fallback: descargar PDF y abrir cliente de correo prellenado
        doc.save(fileName);
        const mailto = `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(emailSubjectInput)}&body=${encodeURIComponent(emailBodyInput)}`;
        window.location.href = mailto;
        setShowEmailModal(false);
        showFeedback('info', `ℹ️ Se descargó ${fileName} y se abrió tu cliente de correo listo para adjuntar.`);
      }
    } catch (err) {
      showFeedback('error', 'Error enviando por mail: ' + err.message);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const dynamicPageStyle = viewMode === 'ticket'
    ? '@media print { @page { size: 80mm auto; margin: 2mm; } }'
    : '@media print { @page { size: A4 portrait; margin: 8mm 10mm; } }';

  const modalContent = (
    <div
      id="printable-fiscal-invoice"
      data-print-mode={viewMode}
      className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:p-0 print:bg-white print:static print:inset-auto print:block"
    >
      <style>{dynamicPageStyle}</style>
      
      {/* CONTENEDOR PRINCIPAL */}
      <div className="w-full max-w-4xl bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-300 my-auto print:border-none print:shadow-none print:w-full print:max-w-none print:rounded-none">
        
        {/* ================================================================ */}
        {/* BARRA SUPERIOR DE ACCIONES (SE OCULTA AL IMPRIMIR)               */}
        {/* ================================================================ */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 print:hidden select-none">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold tracking-tight">
                  {isFiscal ? 'Comprobante Fiscal Electrónico' : 'Comprobante Comercial'}
                </h3>
                {isFiscal && hasRealCae ? (
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    ARCA / AFIP OFICIAL
                  </span>
                ) : isFiscal ? (
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    SIN CAE (PENDIENTE ARCA)
                  </span>
                ) : (
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-700 text-slate-200 border border-slate-600">
                    NO FISCAL
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {docMeta.label} • {fullDocNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Selector de vista: Hoja A4 vs Ticket Térmico */}
            <div className="flex bg-slate-800 p-0.5 rounded-xl border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('a4')}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'a4' 
                    ? 'bg-[#FF5500] text-white shadow-xs' 
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Hoja A4</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ticket')}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'ticket' 
                    ? 'bg-[#FF5500] text-white shadow-xs' 
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Ticket 80mm</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-md transition-all disabled:opacity-50"
              title="Descargar comprobante en PDF"
            >
              {isGeneratingPdf ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span className="hidden sm:inline">PDF</span>
            </button>

            <button
              type="button"
              onClick={handleOpenWaModal}
              className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-emerald-500/40 transition-all"
              title="Enviar comprobante en PDF por WhatsApp"
            >
              <MessageSquare className="w-4 h-4" />
              <span className="hidden sm:inline">WhatsApp PDF</span>
            </button>

            <button
              type="button"
              onClick={handleOpenEmailModal}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-indigo-400/40 transition-all"
              title="Enviar comprobante en PDF por Email"
            >
              <Mail className="w-4 h-4" />
              <span className="hidden sm:inline">Mail PDF</span>
            </button>

            {typeof onNewSale === 'function' && (
              <button
                type="button"
                onClick={onNewSale}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer border border-slate-700"
              >
                Nueva Venta
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer ml-1"
              title="Cerrar vista"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* FEEDBACK DE ACCIONES (OCULTO AL IMPRIMIR) */}
        {actionFeedback && (
          <div className={`px-5 py-2.5 text-xs font-semibold flex items-center justify-between print:hidden ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-950 text-emerald-200 border-b border-emerald-700'
              : actionFeedback.type === 'error'
                ? 'bg-rose-950 text-rose-200 border-b border-rose-700'
                : 'bg-sky-950 text-sky-200 border-b border-sky-700'
          }`}>
            <span>{actionFeedback.text}</span>
            <button type="button" onClick={() => setActionFeedback(null)} className="ml-3 opacity-70 hover:opacity-100 cursor-pointer">✕</button>
          </div>
        )}

        {/* ================================================================ */}
        {/* VISTA 1: FORMATO HOJA A4 OFICIAL AFIP (ESTÁNDAR COMPROBANTES)    */}
        {/* ================================================================ */}
        {viewMode === 'a4' ? (
          <div className="p-6 sm:p-8 bg-white font-sans text-slate-900 text-xs leading-tight print:p-0">
            
            {/* RECUADRO GENERAL DE LA FACTURA A4 */}
            <div className="border-2 border-slate-900 rounded-lg overflow-hidden">
              
              {/* CABECERA: EMISOR (IZQ) | LETRA Y CÓDIGO (CENTRO) | DATOS FISCALES (DER) */}
              <div className="grid grid-cols-12 border-b-2 border-slate-900 relative">
                
                {/* LADO IZQUIERDO: DATOS DEL EMISOR */}
                <div className="col-span-12 sm:col-span-5 p-4 flex flex-col justify-between border-b sm:border-b-0 sm:border-r border-slate-300">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-950 uppercase font-heading">
                      {fantasyName}
                    </h1>
                    <p className="font-bold text-slate-800 text-xs mt-0.5">
                      {legalName}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-2">
                      <strong>Domicilio Comercial:</strong> {address} - {city} ({state})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      <strong>Teléfono:</strong> {contact.technicalWhatsapp || contact.supportPhone || '+54 9 223 544-4991'}
                    </p>
                  </div>

                  <div className="mt-4 pt-2 border-t border-slate-200 text-[11px] text-slate-700">
                    <strong>Condición frente al IVA:</strong> {ivaCondition}
                  </div>
                </div>

                {/* CENTRO: CAJA DE LETRA A / B / C Y CÓDIGO DE COMPROBANTE */}
                <div className="col-span-12 sm:col-span-2 flex flex-col items-center justify-center p-2 bg-slate-50 sm:bg-transparent border-b sm:border-b-0 border-slate-300">
                  <div className="w-14 h-14 border-2 border-slate-900 bg-white rounded-md flex items-center justify-center shadow-xs">
                    <span className="text-3xl font-black text-slate-950 font-heading">
                      {docMeta.letter}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono font-bold mt-1 tracking-wider text-slate-800">
                    CÓD. {docMeta.code}
                  </span>
                  <span className="text-[9px] font-bold text-emerald-700 uppercase mt-0.5 text-center">
                    ORIGINAL
                  </span>
                </div>

                {/* LADO DERECHO: DATOS DE FACTURA, NÚMERO Y CUIT */}
                <div className="col-span-12 sm:col-span-5 p-4 flex flex-col justify-between sm:border-l border-slate-300">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-black tracking-tight text-slate-950 uppercase">
                        {docMeta.label}
                      </h2>
                    </div>

                    <div className="mt-2 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-600 font-semibold">Punto de Venta: <strong>{ptoVtaStr}</strong></span>
                        <span className="text-slate-600 font-semibold">Comp. Nro: <strong>{nroCmpStr}</strong></span>
                      </div>
                      <div className="text-slate-800">
                        <strong>Fecha de Emisión:</strong> {emissionDateStr} ({emissionTimeStr})
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-2 border-t border-slate-200 text-[11px] space-y-0.5 text-slate-700">
                    <div><strong>CUIT:</strong> <span className="font-mono">{cuitEmisor || 'Sin configurar'}</span></div>
                    <div><strong>Ingresos Brutos:</strong> <span className="font-mono">{iibb || '—'}</span></div>
                    <div><strong>Fecha de Inicio de Actividades:</strong> {startActivityDate}</div>
                  </div>
                </div>

              </div>

              {/* PERÍODO FACTURADO (REQUERIDO POR AFIP) */}
              <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-300 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>Período Facturado Desde:</strong> {emissionDateStr}
                  <span className="mx-2">•</span>
                  <strong>Hasta:</strong> {emissionDateStr}
                </div>
                <div>
                  <strong>Fecha de Vto. para el pago:</strong> {caeVtoStr || emissionDateStr}
                </div>
              </div>

              {/* DATOS DEL RECEPTOR / CLIENTE */}
              <div className="p-4 border-b-2 border-slate-900 bg-white space-y-1.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-4">
                    <strong>{customerDocType}:</strong> <span className="font-mono font-bold text-slate-900">{customerDocNumber || 'Consumidor Final'}</span>
                  </div>
                  <div className="sm:col-span-8">
                    <strong>Apellido y Nombre / Razón Social:</strong> <span className="font-bold text-slate-950 uppercase">{customerName}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                  <div className="sm:col-span-4">
                    <strong>Condición frente al IVA:</strong> {customerTaxCondition}
                  </div>
                  <div className="sm:col-span-4">
                    <strong>Domicilio Comercial / Particular:</strong> {customerAddress}
                  </div>
                  <div className="sm:col-span-4">
                    <strong>Condición de Venta:</strong> <span className="font-semibold text-slate-900">{paymentMethod}</span>
                  </div>
                </div>

                {(voucher.orderRef || voucher.deviceModel) && (
                  <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 text-[11px] text-slate-700 bg-slate-50/80 p-2 rounded">
                    <div className="sm:col-span-4">
                      <strong>Orden de Taller:</strong> <span className="font-mono font-bold text-slate-950">#{voucher.orderRef}</span>
                    </div>
                    {voucher.deviceModel && (
                      <div className="sm:col-span-4">
                        <strong>Equipo / Modelo:</strong> <span className="font-semibold text-slate-950">{voucher.deviceModel}</span>
                      </div>
                    )}
                    {voucher.deviceImei && (
                      <div className="sm:col-span-4">
                        <strong>IMEI / Serie:</strong> <span className="font-mono text-slate-800">{voucher.deviceImei}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* TABLA DE ÍTEMS / PRODUCTOS Y SERVICIOS SEGÚN NORMATIVA AFIP */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px] border-b border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 text-slate-950 border-b-2 border-slate-900 text-[10px] uppercase tracking-wider font-bold">
                      <th className="py-2.5 px-3 border-r border-slate-300">Código</th>
                      <th className="py-2.5 px-3 border-r border-slate-300">Producto / Servicio</th>
                      <th className="py-2.5 px-2 text-center border-r border-slate-300">Cant.</th>
                      <th className="py-2.5 px-2 text-center border-r border-slate-300">U. Medida</th>
                      <th className="py-2.5 px-3 text-right border-r border-slate-300">Precio Unit.</th>
                      <th className="py-2.5 px-2 text-center border-r border-slate-300">% Bonif.</th>
                      <th className="py-2.5 px-3 text-right">Subtotal</th>
                      {docMeta.discriminatesIva && (
                        <>
                          <th className="py-2.5 px-2 text-center border-l border-slate-300">Alícuota IVA</th>
                          <th className="py-2.5 px-3 text-right border-l border-slate-300">Subtotal c/IVA</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {voucher.items?.map((item, idx) => {
                      const qty = item.quantity || 1;
                      const price = item.price || 0;
                      const disc = item.discountPercent || 0;
                      const itemSubtotal = qty * price * (1 - disc / 100);
                      const ivaRate = item.ivaPercent || 21;
                      const itemWithIva = itemSubtotal * (1 + ivaRate / 100);

                      return (
                        <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}>
                          <td className="py-2 px-3 font-mono font-bold text-slate-700 border-r border-slate-200">{item.sku || `ITEM-${idx + 1}`}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900 border-r border-slate-200">
                            {item.name}
                            {item.color && item.color !== '-' && (
                              <span className="text-slate-500 font-normal ml-1">({item.color})</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-bold border-r border-slate-200">{qty}</td>
                          <td className="py-2 px-2 text-center text-slate-600 border-r border-slate-200">unidades</td>
                          <td className="py-2 px-3 text-right font-mono border-r border-slate-200">${Math.round(price).toLocaleString('es-AR')}</td>
                          <td className="py-2 px-2 text-center text-slate-600 border-r border-slate-200">{disc > 0 ? `${disc}%` : '0%'}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold">${Math.round(itemSubtotal).toLocaleString('es-AR')}</td>
                          {docMeta.discriminatesIva && (
                            <>
                              <td className="py-2 px-2 text-center font-mono border-l border-slate-200">{ivaRate}%</td>
                              <td className="py-2 px-3 text-right font-mono font-bold border-l border-slate-200">${Math.round(itemWithIva).toLocaleString('es-AR')}</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* RESUMEN DE TOTALES E IMPUESTOS */}
              <div className="border-t-2 border-slate-900 p-4 bg-slate-50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="text-xs text-slate-600 space-y-1">
                  {voucher.notes && (
                    <p><strong>Observaciones:</strong> {voucher.notes}</p>
                  )}
                  <p><strong>Operador:</strong> {voucher.seller || 'Mostrador Montec'}</p>
                </div>

                <div className="w-full sm:w-80 space-y-1.5 text-xs text-right">
                  {docMeta.discriminatesIva ? (
                    <>
                      <div className="flex justify-between text-slate-700">
                        <span>Importe Neto Gravado:</span>
                        <span className="font-mono font-bold">${ivaBreakdown.netoGravado.toLocaleString('es-AR')}</span>
                      </div>
                      {ivaBreakdown.netoExento > 0 && (
                        <div className="flex justify-between text-slate-700">
                          <span>Importe Exento / No Gravado:</span>
                          <span className="font-mono font-bold">${ivaBreakdown.netoExento.toLocaleString('es-AR')}</span>
                        </div>
                      )}
                      {ivaBreakdown.byRate.map(({ rate, amount }) => (
                        <div key={rate} className="flex justify-between text-slate-700">
                          <span>IVA {rate}%:</span>
                          <span className="font-mono font-bold">${amount.toLocaleString('es-AR')}</span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-700">
                        <span>Subtotal Neto:</span>
                        <span className="font-mono font-bold">${subtotal.toLocaleString('es-AR')}</span>
                      </div>
                      {discountAmount > 0 && (
                        <div className="flex justify-between text-amber-600 font-bold">
                          <span>Descuento Aplicado:</span>
                          <span className="font-mono">-${discountAmount.toLocaleString('es-AR')}</span>
                        </div>
                      )}
                    </>
                  )}

                  <div className="flex justify-between text-base font-black text-slate-950 pt-2 border-t-2 border-slate-900 font-heading">
                    <span>IMPORTE TOTAL:</span>
                    <span className="font-mono">${total.toLocaleString('es-AR')}</span>
                  </div>

                  {advancePayment > 0 && (
                    <div className="pt-1.5 border-t border-slate-300 space-y-1 text-[11px]">
                      <div className="flex justify-between text-slate-600">
                        <span>Seña / Anticipo imputado:</span>
                        <span className="font-mono font-semibold">-${advancePayment.toLocaleString('es-AR')}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>Saldo abonado en este acto:</span>
                        <span className="font-mono">${cashCollected.toLocaleString('es-AR')}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* PIE FISCAL OFICIAL OBLIGATORIO DE ARCA / AFIP (solo si tiene CAE real) */}
              <div className="border-t-2 border-slate-900 p-4 bg-white flex flex-col sm:flex-row items-center justify-between gap-4">
                {isFiscal && hasRealCae && qrUrl ? (
                  <>
                    {/* CÓDIGO QR REGLAMENTARIO DE AFIP (RG 4892) */}
                    <div className="flex items-center gap-4">
                      <div ref={qrContainerRef} className="p-1.5 bg-white border border-slate-300 rounded-md shrink-0 shadow-2xs">
                        <QRCodeSVG 
                          value={qrUrl} 
                          size={92} 
                          level="M" 
                          includeMargin={false}
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <div className="px-2 py-0.5 rounded bg-blue-900 text-white font-black text-[11px] tracking-wider font-heading">
                            ARCA
                          </div>
                          <span className="text-[11px] font-bold text-slate-800">
                            Comprobante Autorizado
                          </span>
                        </div>
                        <p className="text-[9px] text-slate-500 max-w-xs leading-tight">
                          Esta Administración Federal no se responsabiliza por los datos ingresados en el detalle de la operación.
                        </p>
                        <p className="text-[9px] text-slate-400 font-mono">
                          Resolución General AFIP N° 4291/2018 y 4892/2020
                        </p>
                      </div>
                    </div>

                    {/* BLOQUE DE CAE Y FECHA DE VENCIMIENTO */}
                    <div className="text-right space-y-1 text-xs sm:border-l sm:border-slate-200 sm:pl-6">
                      <div className="flex items-center justify-end gap-2">
                        <span className="font-bold text-slate-900">CAE N°:</span>
                        <span className="font-mono font-black text-sm tracking-wider text-slate-950">
                          {caeNumber}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyCae}
                          className="p-1 text-slate-400 hover:text-slate-800 print:hidden cursor-pointer"
                          title="Copiar CAE"
                        >
                          {copiedCae ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <div>
                        <span className="font-bold text-slate-700">Fecha de Vto. de CAE:</span>{' '}
                        <span className="font-mono font-bold text-slate-900">{caeVtoStr}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        Pág. 1 / 1
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="w-full text-center py-2 space-y-1">
                    <p className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                      {isFiscal
                        ? 'DOCUMENTO NO VÁLIDO COMO FACTURA — PENDIENTE DE AUTORIZACIÓN ARCA (SIN CAE)'
                        : 'COMPROBANTE INTERNO NO FISCAL — NO VÁLIDO COMO FACTURA'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {fantasyName} • {address}, {city} • ¡Muchas gracias por su confianza!
                    </p>
                  </div>
                )}
              </div>

            </div>

          </div>
        ) : (
          /* ================================================================ */
          /* VISTA 2: FORMATO TICKET TÉRMICO 80MM                             */
          /* ================================================================ */
          <div className="p-6 bg-slate-100 flex justify-center print:p-0 print:bg-white">
            <div className="ticket-80mm-sheet w-full max-w-[302px] bg-white p-4 shadow-lg border border-slate-300 font-mono text-[11px] text-slate-900 space-y-2.5 leading-snug print:shadow-none print:border-none print:p-0 print:w-[76mm] print:max-w-[76mm]">
              
              {/* MEMBRETE TICKET */}
              <div className="text-center pb-2.5 border-b border-dashed border-slate-400 space-y-0.5">
                <h2 className="text-base font-black tracking-tight uppercase font-sans">
                  {fantasyName}
                </h2>
                <p className="text-[10px] font-bold text-slate-800">
                  {legalName}
                </p>
                <p className="text-[10px] text-slate-600">
                  {address} • {city} ({state})
                </p>
                {cuitEmisor && (
                  <p className="text-[10px] text-slate-600">
                    CUIT: {cuitEmisor}{iibb ? ` • IIBB: ${iibb}` : ''}
                  </p>
                )}
                <p className="text-[10px] text-slate-600">
                  IVA: {ivaCondition}{startActivityDate !== '—' ? ` • Inicio: ${startActivityDate}` : ''}
                </p>
                <div className="mt-1.5 inline-block px-2.5 py-0.5 bg-slate-900 text-white font-bold text-[11px] rounded uppercase">
                  {docMeta.label}
                </div>
              </div>

              {/* DATOS DE COMPROBANTE Y CLIENTE */}
              <div className="text-[10px] space-y-0.5 pb-2 border-b border-dashed border-slate-400">
                <div>Nro. Comp: <strong>{fullDocNumber}</strong></div>
                {voucher.orderRef && <div>Orden de Taller: <strong>#{voucher.orderRef}</strong></div>}
                {voucher.deviceModel && <div>Equipo: <strong>{voucher.deviceModel}</strong></div>}
                <div>Fecha/Hora: {emissionDateStr} {emissionTimeStr}</div>
                <div>Cliente: <strong>{customerName}</strong></div>
                <div>{customerDocType}: {customerDocNumber || 'Consumidor Final'}</div>
                <div>Cond. IVA: {customerTaxCondition}</div>
                <div>Medio Pago: <strong>{paymentMethod}</strong></div>
              </div>

              {/* ÍTEMS EN FORMATO TICKET */}
              <div className="space-y-1.5 pb-2 border-b border-dashed border-slate-400 text-[10px]">
                <div className="flex justify-between font-bold text-[9px] text-slate-500 uppercase">
                  <span>Cant • Descripción</span>
                  <span>Total</span>
                </div>
                {voucher.items?.map((item, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="break-words">
                      {item.quantity}x {item.name} {item.color && item.color !== '-' ? `(${item.color})` : ''}
                    </span>
                    <span className="font-bold whitespace-nowrap">
                      ${Math.round((item.quantity || 1) * (item.price || 0)).toLocaleString('es-AR')}
                    </span>
                  </div>
                ))}
              </div>

              {/* TOTALES */}
              <div className="space-y-1 text-right text-[11px] pt-1">
                {discountAmount > 0 && (
                  <div className="flex justify-between text-amber-600 font-bold">
                    <span>Descuento:</span>
                    <span>-${discountAmount.toLocaleString('es-AR')}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black pt-1 border-t border-slate-900 font-sans">
                  <span>TOTAL:</span>
                  <span>${total.toLocaleString('es-AR')}</span>
                </div>
                {advancePayment > 0 && (
                  <div className="pt-1 border-t border-dashed border-slate-300 space-y-0.5 text-[10px]">
                    <div className="flex justify-between text-slate-600">
                      <span>Seña imputada:</span>
                      <span>-${advancePayment.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>Saldo abonado:</span>
                      <span>${cashCollected.toLocaleString('es-AR')}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* PIE TÉRMICO CON QR Y CAE (solo si tiene CAE real) */}
              <div className="pt-2.5 border-t border-dashed border-slate-400 text-center space-y-1.5">
                {isFiscal && hasRealCae && qrUrl ? (
                  <>
                    <div className="flex justify-center">
                      <div ref={qrContainerRef} className="p-1.5 bg-white border border-slate-300 rounded shadow-2xs">
                        <QRCodeSVG 
                          value={qrUrl} 
                          size={108} 
                          level="M" 
                          includeMargin={false}
                        />
                      </div>
                    </div>

                    <div className="space-y-0.5 text-[10px]">
                      <div className="font-bold text-[11px]">
                        CAE N°: <span className="font-mono">{caeNumber}</span>
                      </div>
                      <div>
                        Vto. CAE: <strong>{caeVtoStr}</strong>
                      </div>
                      <div className="text-[9px] text-slate-500 pt-1">
                        Comprobante Autorizado por AFIP / ARCA
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-[9px] text-slate-600 font-bold uppercase">
                    {isFiscal
                      ? 'DOCUMENTO NO VÁLIDO COMO FACTURA (SIN CAE)'
                      : 'COMPROBANTE NO FISCAL'}
                  </div>
                )}
                <div className="text-[9px] text-slate-400">
                  ¡Muchas gracias por su compra!
                </div>
              </div>

            </div>
          </div>
        )}

      </div>

      {/* SUBMODAL: ENVIAR PDF POR WHATSAPP */}
      {showWaModal && (
        <div className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 text-white p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-emerald-400" />
                <h4 className="font-bold text-sm">Enviar Comprobante PDF por WhatsApp</h4>
              </div>
              <button type="button" onClick={() => setShowWaModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">WhatsApp del Cliente:</label>
                <input
                  type="text"
                  value={waPhoneInput}
                  onChange={(e) => setWaPhoneInput(e.target.value)}
                  placeholder="Ej: 2235444991"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Mensaje que acompaña al PDF:</label>
                <textarea
                  rows={5}
                  value={waMessageInput}
                  onChange={(e) => setWaMessageInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowWaModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSendingWa}
                onClick={handleSendWhatsAppPdf}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSendingWa ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isSendingWa ? 'Enviando PDF...' : 'Enviar PDF por WhatsApp'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBMODAL: ENVIAR PDF POR EMAIL */}
      {showEmailModal && (
        <div className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 text-white p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="w-5 h-5 text-indigo-400" />
                <h4 className="font-bold text-sm">Enviar Comprobante PDF por Mail</h4>
              </div>
              <button type="button" onClick={() => setShowEmailModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Email del Cliente:</label>
                <input
                  type="email"
                  value={emailToInput}
                  onChange={(e) => setEmailToInput(e.target.value)}
                  placeholder="cliente@correo.com"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Asunto:</label>
                <input
                  type="text"
                  value={emailSubjectInput}
                  onChange={(e) => setEmailSubjectInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Mensaje:</label>
                <textarea
                  rows={4}
                  value={emailBodyInput}
                  onChange={(e) => setEmailBodyInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSendingEmail}
                onClick={handleSendEmailPdf}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSendingEmail ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isSendingEmail ? 'Enviando PDF...' : 'Enviar PDF por Mail'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
