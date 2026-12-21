import https from 'https';
import crypto from 'crypto';
import forge from 'node-forge';
import axios from 'axios';
import { query, isDbConnected } from '../db/index.js';

// Los servidores de producción de ARCA (AFIP) usan claves DH de 1024 bits que OpenSSL 3 (Node 20+) rechaza sin SECLEVEL=0
const arcaHttpsAgent = new https.Agent({
  ciphers: 'DEFAULT:@SECLEVEL=0',
  secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT
});

/**
 * Servicio oficial nativo de integración directa con ARCA (ex AFIP)
 * Implementa WSAA (LoginCms con firma CMS/PKCS#7) y WSFEv1 (Facturación Electrónica Nacional)
 * Sin intermediarios ni SDKs pagos — soporta Homologación (Testing) y Producción.
 */

const ARCA_ENDPOINTS = {
  homologacion: {
    wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx'
  },
  produccion: {
    wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx'
  }
};

export const CBTE_TIPOS = {
  factura_a: 1,
  factura_b: 6,
  factura_c: 11,
  nota_credito_a: 3,
  nota_credito_b: 8,
  nota_credito_c: 13
};

// Códigos oficiales de Alícuota IVA en WSFEv1
const IVA_ALICUOTA_IDS = {
  0: 3,
  10.5: 4,
  21: 5,
  27: 6,
  5: 8,
  2.5: 9
};

// Códigos oficiales de Condición frente al IVA del Receptor (RG 5616/2024 ARCA)
export function mapCondicionIvaReceptor(taxCondition) {
  const upper = String(taxCondition || 'CONSUMIDOR FINAL').toUpperCase();
  if (upper.includes('INSCRIPTO')) return 1; // IVA Responsable Inscripto
  if (upper.includes('EXENTO')) return 4; // IVA Sujeto Exento
  if (upper.includes('MONOTRIBUTO') || upper.includes('MONOTRIBUTISTA')) return 6; // Responsable Monotributo
  if (upper.includes('NO RESPONSABLE') || upper.includes('NO CATEGORIZADO')) return 7; // Sujeto No Categorizado
  return 5; // Consumidor Final
}

// Caché en memoria de Tickets de Acceso (TA) por ambiente + CUIT + servicio
const taMemoryCache = new Map();

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function getArgentinaDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = formatter.formatToParts(date);
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '01';
  const d = parts.find(p => p.type === 'day')?.value || '01';
  return { y, m, d, yyyymmdd: `${y}${m}${d}`, ddmmyyyy: `${d}/${m}/${y}` };
}

function formatAfipDateToDisplay(yyyymmdd) {
  const s = String(yyyymmdd || '').replace(/[^0-9]/g, '');
  if (s.length !== 8) return yyyymmdd || '';
  return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml, tagName) {
  const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, 'i');
  const match = String(xml || '').match(regex);
  return match ? match[1].trim() : null;
}

function extractAllXmlTags(xml, tagName) {
  const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, 'gi');
  const matches = [];
  let m;
  while ((m = regex.exec(String(xml || ''))) !== null) {
    matches.push(m[1].trim());
  }
  return matches;
}

function parseAfipErrorsAndObs(xml) {
  const errors = [];
  const errBlocks = extractAllXmlTags(xml, 'Err');
  for (const block of errBlocks) {
    const code = extractXmlTag(block, 'Code');
    const msg = unescapeXml(extractXmlTag(block, 'Msg') || '');
    if (code || msg) errors.push(`[${code || '?'}] ${msg}`);
  }

  const obs = [];
  const obsBlocks = extractAllXmlTags(xml, 'Obs');
  for (const block of obsBlocks) {
    const code = extractXmlTag(block, 'Code');
    const msg = unescapeXml(extractXmlTag(block, 'Msg') || '');
    if (code || msg) obs.push(`[${code || '?'}] ${msg}`);
  }
  return { errors, obs };
}

/**
 * 1. Genera un par de claves RSA 2048 bits y un CSR (PKCS#10) listo para subir en ARCA
 */
export function generateKeyAndCsr({ cuit, organizationName = 'MONTEC', commonName = 'montec-wsfe' }) {
  const cleanCuit = String(cuit || '').replace(/[^0-9]/g, '');
  if (cleanCuit.length !== 11) {
    throw new Error('El CUIT debe contener exactamente 11 dígitos numéricos para generar el CSR.');
  }

  const keys = forge.pki.rsa.generateKeyPair(2048);
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = keys.publicKey;
  csr.setSubject([
    { name: 'countryName', value: 'AR' },
    { name: 'organizationName', value: String(organizationName || 'MONTEC').trim().slice(0, 60) },
    { name: 'commonName', value: String(commonName || 'montec-wsfe').trim().slice(0, 60) },
    { type: '2.5.4.5', value: `CUIT ${cleanCuit}` } // serialNumber requerido por ARCA
  ]);
  csr.sign(keys.privateKey, forge.md.sha256.create());

  const privateKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
  const csrPem = forge.pki.certificationRequestToPem(csr);

  return {
    cuit: cleanCuit,
    privateKeyPem,
    csrPem
  };
}

/**
 * 2. Valida un certificado .crt (PEM) y una clave privada .key (PEM) y verifica que coincidan
 */
export function validateCertificateAndKey(certPem, keyPem) {
  if (!certPem || !String(certPem).includes('BEGIN CERTIFICATE')) {
    throw new Error('El certificado (.crt) no tiene formato PEM válido (debe comenzar con -----BEGIN CERTIFICATE-----).');
  }
  if (!keyPem || !String(keyPem).includes('PRIVATE KEY')) {
    throw new Error('La clave privada (.key) no tiene formato PEM válido (debe comenzar con -----BEGIN PRIVATE KEY----- o RSA PRIVATE KEY).');
  }

  let cert;
  let privateKey;
  try {
    cert = forge.pki.certificateFromPem(String(certPem).trim());
  } catch (e) {
    throw new Error(`No se pudo leer el certificado .crt: ${e.message}`);
  }

  try {
    privateKey = forge.pki.privateKeyFromPem(String(keyPem).trim());
  } catch (e) {
    throw new Error(`No se pudo leer la clave privada .key: ${e.message}`);
  }

  // Verificar que el módulo RSA público del certificado coincida con el de la clave privada
  const certMod = cert.publicKey?.n?.toString(16);
  const keyMod = privateKey?.n?.toString(16);
  if (!certMod || !keyMod || certMod !== keyMod) {
    throw new Error('El certificado (.crt) NO corresponde a esta clave privada (.key). Asegurate de subir el .crt generado a partir de este mismo CSR/clave.');
  }

  const notBefore = cert.validity?.notBefore ? new Date(cert.validity.notBefore) : null;
  const notAfter = cert.validity?.notAfter ? new Date(cert.validity.notAfter) : null;
  const isExpired = notAfter ? notAfter.getTime() < Date.now() : false;

  const subjectAttrs = cert.subject?.attributes || [];
  const cnAttr = subjectAttrs.find(a => a.shortName === 'CN' || a.name === 'commonName');
  const serialAttr = subjectAttrs.find(a => a.type === '2.5.4.5' || a.shortName === 'serialNumber');
  const cuitMatch = String(serialAttr?.value || '').match(/(\d{11})/);

  const expFormatted = notAfter
    ? `${String(notAfter.getDate()).padStart(2, '0')}/${String(notAfter.getMonth() + 1).padStart(2, '0')}/${notAfter.getFullYear()}`
    : '';

  return {
    valid: !isExpired,
    isExpired,
    commonName: cnAttr?.value || '',
    cuitFromCert: cuitMatch ? cuitMatch[1] : '',
    notBefore: notBefore ? notBefore.toISOString() : null,
    notAfter: notAfter ? notAfter.toISOString() : null,
    expirationFormatted: expFormatted
  };
}

/**
 * 3. Firma el TRA XML en CMS/PKCS#7 DER en Base64 para enviar a WSAA LoginCms
 */
function buildSignedTraCmsBase64({ certPem, keyPem, service = 'wsfe' }) {
  const now = new Date();
  const genTime = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const expTime = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const uniqueId = Math.floor(now.getTime() / 1000);

  const traXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<loginTicketRequest version="1.0">',
    '  <header>',
    `    <uniqueId>${uniqueId}</uniqueId>`,
    `    <generationTime>${genTime}</generationTime>`,
    `    <expirationTime>${expTime}</expirationTime>`,
    '  </header>',
    `  <service>${escapeXml(service)}</service>`,
    '</loginTicketRequest>'
  ].join('\n');

  const cert = forge.pki.certificateFromPem(String(certPem).trim());
  const privateKey = forge.pki.privateKeyFromPem(String(keyPem).trim());

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(traXml, 'utf8');
  p7.addCertificate(cert);
  p7.addSigner({
    key: privateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() }
    ]
  });
  p7.sign();

  const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(derBytes);
}

/**
 * 4. Obtiene (o reutiliza cacheado) el Ticket de Acceso (TA: token + sign) desde WSAA
 */
export async function getAccessTicket({
  certPem,
  keyPem,
  cuit,
  environment = 'homologacion',
  service = 'wsfe',
  forceRefresh = false
}) {
  const env = environment === 'produccion' ? 'produccion' : 'homologacion';
  const cleanCuit = String(cuit || '').replace(/[^0-9]/g, '');
  const cacheKey = `arca_ta_${env}_${cleanCuit}_${service}`;
  const SAFETY_MARGIN_MS = 10 * 60 * 1000; // Renovar si faltan menos de 10 minutos

  if (!forceRefresh) {
    // 1. Revisar caché en memoria
    const memTa = taMemoryCache.get(cacheKey);
    if (memTa && memTa.expirationMs - Date.now() > SAFETY_MARGIN_MS) {
      return memTa;
    }

    // 2. Revisar caché en PostgreSQL (persiste entre reinicios de Railway y evita coe.alreadyAuthenticated)
    try {
      if (await isDbConnected()) {
        const res = await query('SELECT value FROM app_settings WHERE key = $1 LIMIT 1', [cacheKey]);
        if (res.rowCount > 0 && res.rows[0]?.value?.token && res.rows[0]?.value?.sign) {
          const dbTa = res.rows[0].value;
          const expMs = new Date(dbTa.expirationTime).getTime();
          if (!Number.isNaN(expMs) && expMs - Date.now() > SAFETY_MARGIN_MS) {
            const cached = { ...dbTa, expirationMs: expMs };
            taMemoryCache.set(cacheKey, cached);
            return cached;
          }
        }
      }
    } catch (e) {
      console.warn('⚠️ No se pudo leer caché TA de ARCA en PostgreSQL:', e.message);
    }
  }

  // 3. Solicitar nuevo TA a WSAA
  const cmsBase64 = buildSignedTraCmsBase64({ certPem, keyPem, service });
  const soapBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">',
    '  <soapenv:Header/>',
    '  <soapenv:Body>',
    '    <wsaa:loginCms>',
    `      <wsaa:in0>${cmsBase64}</wsaa:in0>`,
    '    </wsaa:loginCms>',
    '  </soapenv:Body>',
    '</soapenv:Envelope>'
  ].join('\n');

  const url = ARCA_ENDPOINTS[env].wsaa;
  let responseXml = '';
  try {
    const resp = await axios.post(url, soapBody, {
      httpsAgent: arcaHttpsAgent,
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: ''
      },
      timeout: 20000,
      validateStatus: () => true
    });
    responseXml = String(resp.data || '');

    if (resp.status >= 400 || responseXml.includes('Fault>')) {
      const faultString = unescapeXml(extractXmlTag(responseXml, 'faultstring') || `Error HTTP ${resp.status} en WSAA`);
      throw new Error(`ARCA WSAA (${env}): ${faultString}`);
    }
  } catch (err) {
    if (err.message?.startsWith('ARCA WSAA')) throw err;
    throw new Error(`Error de red conectando con ARCA WSAA (${env}): ${err.message}`);
  }

  const loginCmsReturn = unescapeXml(extractXmlTag(responseXml, 'loginCmsReturn') || '');
  const token = extractXmlTag(loginCmsReturn, 'token');
  const sign = extractXmlTag(loginCmsReturn, 'sign');
  const expirationTime = extractXmlTag(loginCmsReturn, 'expirationTime');

  if (!token || !sign) {
    throw new Error('ARCA WSAA no devolvió token/sign válidos.');
  }

  const expirationMs = expirationTime ? new Date(expirationTime).getTime() : Date.now() + 11 * 3600 * 1000;
  const ta = {
    token,
    sign,
    expirationTime: expirationTime || new Date(expirationMs).toISOString(),
    expirationMs,
    environment: env,
    service
  };

  taMemoryCache.set(cacheKey, ta);
  try {
    if (await isDbConnected()) {
      await query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
        [cacheKey, JSON.stringify(ta)]
      );
    }
  } catch (e) {
    console.warn('⚠️ No se pudo guardar caché TA de ARCA en PostgreSQL:', e.message);
  }

  return ta;
}

/**
 * Helper SOAP para llamadas a WSFEv1
 */
async function callWsfe(environment, methodName, innerBodyXml) {
  const env = environment === 'produccion' ? 'produccion' : 'homologacion';
  const url = ARCA_ENDPOINTS[env].wsfe;
  const soapBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">',
    '  <soap:Body>',
    `    <${methodName} xmlns="http://ar.gov.afip.dif.FEV1/">`,
    innerBodyXml,
    `    </${methodName}>`,
    '  </soap:Body>',
    '</soap:Envelope>'
  ].join('\n');

  const resp = await axios.post(url, soapBody, {
    httpsAgent: arcaHttpsAgent,
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: `http://ar.gov.afip.dif.FEV1/${methodName}`
    },
    timeout: 25000,
    validateStatus: () => true
  });

  const xml = String(resp.data || '');
  if (resp.status >= 400 || xml.includes('Fault>')) {
    const fault = unescapeXml(extractXmlTag(xml, 'faultstring') || `HTTP ${resp.status}`);
    throw new Error(`ARCA WSFEv1 (${methodName}): ${fault}`);
  }
  return xml;
}

/**
 * 5. Verifica salud real de los servidores WSFEv1 de ARCA (FEDummy - no requiere certificado)
 */
export async function checkServerStatus(environment = 'homologacion') {
  const xml = await callWsfe(environment, 'FEDummy', '');
  return {
    environment: environment === 'produccion' ? 'produccion' : 'homologacion',
    appServer: extractXmlTag(xml, 'AppServer') || 'ERROR',
    dbServer: extractXmlTag(xml, 'DbServer') || 'ERROR',
    authServer: extractXmlTag(xml, 'AuthServer') || 'ERROR'
  };
}

/**
 * 6. Consulta puntos de venta habilitados para Web Services en ARCA (FEParamGetPtosVenta)
 */
export async function getPuntosVenta({ certPem, keyPem, cuit, environment = 'homologacion' }) {
  const cleanCuit = String(cuit || '').replace(/[^0-9]/g, '');
  const ta = await getAccessTicket({ certPem, keyPem, cuit: cleanCuit, environment });

  const authXml = [
    '      <Auth>',
    `        <Token>${escapeXml(ta.token)}</Token>`,
    `        <Sign>${escapeXml(ta.sign)}</Sign>`,
    `        <Cuit>${cleanCuit}</Cuit>`,
    '      </Auth>'
  ].join('\n');

  const xml = await callWsfe(environment, 'FEParamGetPtosVenta', authXml);
  const { errors } = parseAfipErrorsAndObs(xml);
  const ptoBlocks = extractAllXmlTags(xml, 'PtoVenta');
  const puntosVenta = ptoBlocks.map(b => ({
    nro: parseInt(extractXmlTag(b, 'Nro') || '0', 10),
    emisionTipo: extractXmlTag(b, 'EmisionTipo') || '',
    bloqueado: extractXmlTag(b, 'Bloqueado') === 'S',
    fchBaja: extractXmlTag(b, 'FchBaja') || null
  })).filter(p => p.nro > 0);

  return { puntosVenta, errors };
}

/**
 * 7. Consulta último comprobante autorizado en ARCA (FECompUltimoAutorizado)
 */
export async function getUltimoAutorizado({ certPem, keyPem, cuit, environment = 'homologacion', puntoVenta, cbteTipo }) {
  const cleanCuit = String(cuit || '').replace(/[^0-9]/g, '');
  const ta = await getAccessTicket({ certPem, keyPem, cuit: cleanCuit, environment });

  const bodyXml = [
    '      <Auth>',
    `        <Token>${escapeXml(ta.token)}</Token>`,
    `        <Sign>${escapeXml(ta.sign)}</Sign>`,
    `        <Cuit>${cleanCuit}</Cuit>`,
    '      </Auth>',
    `      <PtoVta>${parseInt(puntoVenta, 10) || 1}</PtoVta>`,
    `      <CbteTipo>${parseInt(cbteTipo, 10) || 11}</CbteTipo>`
  ].join('\n');

  const xml = await callWsfe(environment, 'FECompUltimoAutorizado', bodyXml);
  const { errors } = parseAfipErrorsAndObs(xml);
  if (errors.length > 0) {
    throw new Error(`ARCA FECompUltimoAutorizado: ${errors.join(' | ')}`);
  }

  const cbteNro = parseInt(extractXmlTag(xml, 'CbteNro') || '0', 10);
  return Number.isNaN(cbteNro) ? 0 : cbteNro;
}

/**
 * 8. Emite un comprobante real en ARCA (FECAESolicitar) y devuelve el CAE oficial
 */
export async function emitirComprobante({
  certPem,
  keyPem,
  cuit,
  environment = 'homologacion',
  puntoVenta = 1,
  documentType = 'factura_c',
  customer = {},
  items = [],
  total = 0,
  subtotal = 0,
  discountAmount = 0,
  concepto = null,
  associatedVoucher = null // { tipo: 11, ptoVta: 5, nro: 1, cbteFch: 'YYYYMMDD' } obligatorio para Notas de Crédito
}) {
  const cleanCuit = String(cuit || '').replace(/[^0-9]/g, '');
  if (cleanCuit.length !== 11) {
    throw new Error('CUIT emisor inválido para ARCA (debe tener 11 dígitos).');
  }

  const docTypeKey = String(documentType || '').trim().toLowerCase();
  const cbteTipo = CBTE_TIPOS[docTypeKey];
  if (!cbteTipo) {
    throw new Error(`Tipo de comprobante "${documentType}" no es un comprobante fiscal ARCA válido.`);
  }

  const ptoVta = parseInt(puntoVenta, 10) || 1;
  const numericTotal = round2(Math.abs(Number(total) || 0));
  if (numericTotal <= 0) {
    throw new Error('El importe total del comprobante debe ser mayor a $0 para solicitar CAE.');
  }

  const isCreditNote = [3, 8, 13].includes(cbteTipo);
  if (isCreditNote && (!associatedVoucher || !associatedVoucher.tipo || !associatedVoucher.nro)) {
    throw new Error('Para emitir una Nota de Crédito en ARCA es obligatorio indicar el comprobante original asociado.');
  }

  // Documento del receptor
  const rawDocNum = String(customer.docNumber || customer.cuit || customer.dni || '').replace(/[^0-9]/g, '');
  let docTipo = 99; // Sin identificar / Consumidor Final
  let docNro = 0;

  if (cbteTipo === 1 || cbteTipo === 3) {
    // Factura A / Nota de Crédito A exige CUIT (80) de 11 dígitos
    if (rawDocNum.length !== 11) {
      throw new Error('Para emitir Factura A / Nota de Crédito A es obligatorio un CUIT válido del cliente (11 dígitos).');
    }
    docTipo = 80;
    docNro = rawDocNum;
  } else if (rawDocNum.length === 11) {
    docTipo = 80;
    docNro = rawDocNum;
  } else if (rawDocNum.length >= 7 && rawDocNum.length <= 8) {
    docTipo = 96; // DNI
    docNro = rawDocNum;
  }

  const condicionIvaReceptorId = (cbteTipo === 1 || cbteTipo === 3) ? 1 : mapCondicionIvaReceptor(customer.taxCondition);

  // Determinar Concepto: 1=Productos, 2=Servicios, 3=Productos y Servicios
  let finalConcepto = concepto ? parseInt(concepto, 10) : 0;
  if (![1, 2, 3].includes(finalConcepto)) {
    const arr = Array.isArray(items) ? items : [];
    const hasService = arr.some(it => it.isService || String(it.sku || '').startsWith('REP-') || String(it.sku || '').startsWith('SERV-') || String(it.name || '').toLowerCase().includes('reparaci'));
    const hasProduct = arr.some(it => !(it.isService || String(it.sku || '').startsWith('REP-') || String(it.sku || '').startsWith('SERV-') || String(it.name || '').toLowerCase().includes('reparaci')));
    if (hasService && hasProduct) finalConcepto = 3;
    else if (hasService) finalConcepto = 2;
    else finalConcepto = 1;
  }

  const todayAr = getArgentinaDateParts(new Date());
  const cbteFch = todayAr.yyyymmdd;

  // Calcular importes impositivos según tipo de factura
  let impNeto = 0;
  let impOpEx = 0;
  let impIVA = 0;
  let ivaXml = '';

  if (cbteTipo === 11 || cbteTipo === 13) {
    // Factura C / NC C (Monotributo): sin discriminación de IVA y SIN bloque <Iva>
    impNeto = numericTotal;
    impOpEx = 0;
    impIVA = 0;
    ivaXml = '';
  } else {
    // Factura A (1) o Factura B (6) (Responsable Inscripto)
    const rateTotals = new Map(); // id -> { base, iva }
    const arr = Array.isArray(items) ? items : [];

    if ((cbteTipo === 1 || cbteTipo === 3) && arr.length > 0) {
      // En Factura A los precios unitarios del POS son netos + IVA por ítem
      let rawBaseSum = 0;
      arr.forEach(item => {
        const qty = Number(item.quantity) || 1;
        const price = Number(item.price) || 0;
        const disc = Number(item.discountPercent) || 0;
        const lineNet = qty * price * (1 - disc / 100);
        const rate = item.ivaPercent !== undefined && item.ivaPercent !== null ? Number(item.ivaPercent) : 21;
        rawBaseSum += lineNet;
        if (rate <= 0) {
          impOpEx += lineNet;
        } else {
          const id = IVA_ALICUOTA_IDS[rate] || 5;
          const prev = rateTotals.get(id) || { rate, base: 0 };
          prev.base += lineNet;
          rateTotals.set(id, prev);
        }
      });

      // Ajustar por descuento global proporcional si hubo diferencia
      const targetNetPlusEx = round2(subtotal > 0 ? subtotal : rawBaseSum);
      const scale = rawBaseSum > 0 ? targetNetPlusEx / rawBaseSum : 1;
      impOpEx = round2(impOpEx * scale);

      const alicNodes = [];
      for (const [id, entry] of rateTotals.entries()) {
        const base = round2(entry.base * scale);
        const ivaAmt = round2(base * (entry.rate / 100));
        impNeto = round2(impNeto + base);
        impIVA = round2(impIVA + ivaAmt);
        alicNodes.push(
          `            <AlicIva><Id>${id}</Id><BaseImp>${base.toFixed(2)}</BaseImp><Importe>${ivaAmt.toFixed(2)}</Importe></AlicIva>`
        );
      }

      // Ajuste fino de 1 centavo para que ImpNeto + ImpOpEx + ImpIVA === ImpTotal exacto
      const diff = round2(numericTotal - (impNeto + impOpEx + impIVA));
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05) {
        impNeto = round2(impNeto + diff);
      }

      if (alicNodes.length > 0) {
        ivaXml = ['          <Iva>', ...alicNodes, '          </Iva>'].join('\n');
      }
    } else {
      // Factura B (precios finales con IVA incluido)
      const base21 = round2(numericTotal / 1.21);
      const iva21 = round2(numericTotal - base21);
      impNeto = base21;
      impIVA = iva21;
      ivaXml = [
        '          <Iva>',
        `            <AlicIva><Id>5</Id><BaseImp>${base21.toFixed(2)}</BaseImp><Importe>${iva21.toFixed(2)}</Importe></AlicIva>`,
        '          </Iva>'
      ].join('\n');
    }
  }

  const impTotalFinal = round2(impNeto + impOpEx + impIVA);

  // 1. Obtener TA (cacheado o nuevo)
  const ta = await getAccessTicket({ certPem, keyPem, cuit: cleanCuit, environment });

  // 2. Consultar último comprobante autorizado en ARCA
  const lastAuthorized = await getUltimoAutorizado({
    certPem,
    keyPem,
    cuit: cleanCuit,
    environment,
    puntoVenta: ptoVta,
    cbteTipo
  });
  const nextCbteNro = lastAuthorized + 1;

  // 3. Solicitar CAE con FECAESolicitar
  const serviceDatesXml = (finalConcepto === 2 || finalConcepto === 3)
    ? [
        `          <FchServDesde>${cbteFch}</FchServDesde>`,
        `          <FchServHasta>${cbteFch}</FchServHasta>`,
        `          <FchVtoPago>${cbteFch}</FchVtoPago>`
      ].join('\n')
    : '';

  const cbtesAsocXml = (isCreditNote && associatedVoucher)
    ? [
        '          <CbtesAsoc>',
        '            <CbteAsoc>',
        `              <Tipo>${parseInt(associatedVoucher.tipo, 10)}</Tipo>`,
        `              <PtoVta>${parseInt(associatedVoucher.ptoVta || ptoVta, 10)}</PtoVta>`,
        `              <Nro>${parseInt(associatedVoucher.nro, 10)}</Nro>`,
        `              <Cuit>${cleanCuit}</Cuit>`,
        associatedVoucher.cbteFch ? `              <CbteFch>${String(associatedVoucher.cbteFch).replace(/[^0-9]/g, '').slice(0, 8)}</CbteFch>` : '',
        '            </CbteAsoc>',
        '          </CbtesAsoc>'
      ].filter(Boolean).join('\n')
    : '';

  const requestXml = [
    '      <Auth>',
    `        <Token>${escapeXml(ta.token)}</Token>`,
    `        <Sign>${escapeXml(ta.sign)}</Sign>`,
    `        <Cuit>${cleanCuit}</Cuit>`,
    '      </Auth>',
    '      <FeCAEReq>',
    '        <FeCabReq>',
    '          <CantReg>1</CantReg>',
    `          <PtoVta>${ptoVta}</PtoVta>`,
    `          <CbteTipo>${cbteTipo}</CbteTipo>`,
    '        </FeCabReq>',
    '        <FeDetReq>',
    '          <FECAEDetRequest>',
    `            <Concepto>${finalConcepto}</Concepto>`,
    `            <DocTipo>${docTipo}</DocTipo>`,
    `            <DocNro>${docNro}</DocNro>`,
    `            <CbteDesde>${nextCbteNro}</CbteDesde>`,
    `            <CbteHasta>${nextCbteNro}</CbteHasta>`,
    `            <CbteFch>${cbteFch}</CbteFch>`,
    `            <ImpTotal>${impTotalFinal.toFixed(2)}</ImpTotal>`,
    '            <ImpTotConc>0.00</ImpTotConc>',
    `            <ImpNeto>${impNeto.toFixed(2)}</ImpNeto>`,
    `            <ImpOpEx>${impOpEx.toFixed(2)}</ImpOpEx>`,
    '            <ImpTrib>0.00</ImpTrib>',
    `            <ImpIVA>${impIVA.toFixed(2)}</ImpIVA>`,
    serviceDatesXml,
    '            <MonId>PES</MonId>',
    '            <MonCotiz>1</MonCotiz>',
    `            <CondicionIVAReceptorId>${condicionIvaReceptorId}</CondicionIVAReceptorId>`,
    cbtesAsocXml,
    ivaXml,
    '          </FECAEDetRequest>',
    '        </FeDetReq>',
    '      </FeCAEReq>'
  ].filter(Boolean).join('\n');

  const xml = await callWsfe(environment, 'FECAESolicitar', requestXml);
  const { errors, obs } = parseAfipErrorsAndObs(xml);

  const detResp = extractXmlTag(xml, 'FECAEDetResponse') || xml;
  const resultado = extractXmlTag(detResp, 'Resultado') || extractXmlTag(xml, 'Resultado');
  const cae = extractXmlTag(detResp, 'CAE');
  const caeFchVtoRaw = extractXmlTag(detResp, 'CAEFchVto');

  if (resultado !== 'A' || !cae) {
    const details = [...errors, ...obs].filter(Boolean).join(' | ') || 'Comprobante rechazado por ARCA sin detalle adicional.';
    throw new Error(`ARCA rechazó el comprobante: ${details}`);
  }

  const ptoVtaStr = String(ptoVta).padStart(5, '0');
  const cbteNroStr = String(nextCbteNro).padStart(8, '0');

  return {
    approved: true,
    cae,
    caeVto: formatAfipDateToDisplay(caeFchVtoRaw),
    caeVtoRaw: caeFchVtoRaw,
    cbteNro: nextCbteNro,
    cbteTipo,
    puntoVenta: ptoVta,
    documentNumber: `${ptoVtaStr}-${cbteNroStr}`,
    environment: environment === 'produccion' ? 'produccion' : 'homologacion',
    observaciones: obs
  };
}

export default {
  CBTE_TIPOS,
  generateKeyAndCsr,
  validateCertificateAndKey,
  getAccessTicket,
  checkServerStatus,
  getPuntosVenta,
  getUltimoAutorizado,
  emitirComprobante
};
