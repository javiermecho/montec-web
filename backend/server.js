import './polyfill.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, isDbConnected, initDatabaseSchema } from './db/index.js';
import {
  initWhatsAppService,
  connectWhatsApp,
  disconnectWhatsApp,
  getWhatsAppStatus,
  sendWhatsAppMessage,
  sendWhatsAppDocument,
  getWhatsAppHistory
} from './services/whatsappService.js';
import nodemailer from 'nodemailer';
import {
  initPersistentJwtSecret,
  hashPassword,
  verifyPassword,
  signToken,
  encryptSecret,
  decryptSecret,
  optionalAuth,
  requireAuth,
  requireAdmin,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginRateLimit
} from './utils/security.js';
import { runScraperSync } from './scraper/index.js';
import { normalizeModelName } from './scraper/normalizer.js';
import arcaService from './services/arcaService.js';
import {
  checkConnectionStatus,
  getDashboardMetrics,
  getSearchTerms,
  getNegativeKeywords,
  addNegativeKeywords,
  removeNegativeKeyword,
  testConnection as testGoogleAdsConnection,
  saveCredentials,
  loadCredentialsFromDb,
  getAutoPilotConfig,
  updateAutoPilotConfig,
} from './services/googleAdsService.js';
import {
  getSearchPerformance,
  listVerifiedSites
} from './services/searchConsoleService.js';
import {
  getInstagramStatus,
  publishToInstagram,
  initInstagramService,
  enqueueInstagramItem,
  deleteQueueItem,
  updateQueueItem,
  publishQueuedItemNow,
  updateAutopilotConfig,
  getHostedMedia,
  generateAiImage,
  editAiImage,
  generateAiCaption
} from './services/instagramService.js';
import {
  initGoogleAdsWhatsappAlerts,
  sendManualGoogleAdsWhatsAppReport
} from './services/googleAdsWhatsappAlertsService.js';
import {
  initSupplierCatalogScheduler,
  runDailySupplierScrape,
  getLastPartsScanInfo
} from './services/supplierCatalogService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = process.env.PORT || 5000;

// Middlewares
const DEFAULT_ALLOWED_ORIGINS = [
  'https://montec.ar',
  'https://www.montec.ar',
  'https://taller.montec.ar',
  'https://tienda.montec.ar',
  'https://blue-mule-738753.hostingersite.com',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://taller.localhost:3000',
  'http://taller.localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173'
];
const envOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);
const ALLOWED_ORIGINS = new Set([...DEFAULT_ALLOWED_ORIGINS, ...envOrigins]);
const MONTEC_SUBDOMAIN_REGEX = /^https:\/\/([a-z0-9-]+\.)?montec\.ar$/i;

app.use(cors({
  origin: (origin, callback) => {
    // Permitir requests sin origin (ej. apps móviles, curl, mismo servidor) o de orígenes/subdominios montec.ar autorizados
    if (!origin || ALLOWED_ORIGINS.has(origin) || MONTEC_SUBDOMAIN_REGEX.test(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-scraper-key']
}));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ limit: '25mb', extended: true }));

// Helper para formatear ordenes de DB a estructura frontend
const mapDbOrderToFrontend = (row) => {
  const parseJson = (val, fallback) => {
    if (!val) return fallback;
    if (typeof val === 'object') return val;
    try { return JSON.parse(val); } catch (e) { return fallback; }
  };

  const clientData = parseJson(row.client_data, {});
  const deviceData = parseJson(row.device_data, {});
  const serviceData = parseJson(row.service_data, {});
  const paymentsData = parseJson(row.payments, []);
  const logsData = parseJson(row.logs, []);

  // Normalizar seguridad de desbloqueo (patrón o pin)
  const rawSeq = deviceData.security?.patternSequence || deviceData.patternLock || serviceData.patternLock || '';
  let patternSequence = [];
  if (Array.isArray(rawSeq)) {
    patternSequence = rawSeq.map(Number).filter(n => !isNaN(n) && n >= 1 && n <= 9);
  } else if (typeof rawSeq === 'string' && rawSeq.trim()) {
    try {
      const parsed = JSON.parse(rawSeq);
      if (Array.isArray(parsed)) patternSequence = parsed.map(Number).filter(n => !isNaN(n) && n >= 1 && n <= 9);
      else throw new Error('Not array');
    } catch (e) {
      patternSequence = rawSeq.replace(/[\[\]\s]/g, '').split(/[-,\.]+/).map(Number).filter(n => !isNaN(n) && n >= 1 && n <= 9);
    }
  }

  const patternLockStr = patternSequence.length > 0 ? patternSequence.join('-') : (deviceData.patternLock || serviceData.patternLock || '');
  const pinLockStr = deviceData.security?.pin || deviceData.pinLock || serviceData.pinLock || '';

  let secType = deviceData.security?.type;
  if (!secType) {
    if (patternSequence.length > 0) secType = 'pattern';
    else if (pinLockStr) secType = 'pin';
    else secType = 'none';
  } else if (secType === 'pin' && patternSequence.length > 0 && !pinLockStr) {
    secType = 'pattern';
  }

  const securityObj = {
    ...(deviceData.security || {}),
    type: secType,
    pin: pinLockStr,
    patternSequence,
    patternLock: patternLockStr,
    accountInfo: deviceData.security?.accountInfo || deviceData.accountInfo || ''
  };

  const rawPartCost = serviceData.partCost ?? row.service_data?.partCost ?? 0;
  const partCostNum = Number(rawPartCost) >= 0 ? Number(rawPartCost) : 0;
  const partSupplierStr = String(serviceData.partSupplier || row.service_data?.partSupplier || '').trim();
  const partNameStr = String(serviceData.partName || row.service_data?.partName || '').trim();

  const isFacturadaBool = Boolean(serviceData.isFacturada);
  const facturaNumeroStr = String(serviceData.facturaNumero || '').trim();
  const repairResolutionStr = serviceData.repairResolution || null;
  const isRepairedBool = serviceData.isRepaired !== undefined ? Boolean(serviceData.isRepaired) : undefined;

  const customerObj = {
    name: row.client_name,
    phone: row.client_phone,
    ...clientData
  };
  const serviceObj = {
    ...serviceData,
    partCost: partCostNum,
    partSupplier: partSupplierStr,
    partName: partNameStr,
    isFacturada: isFacturadaBool,
    facturaNumero: facturaNumeroStr,
    repairResolution: repairResolutionStr,
    isRepaired: isRepairedBool,
    status: row.status,
    budgetTotal: parseFloat(row.budget_total || 0),
    deposit: parseFloat(row.deposit || 0),
    balanceDue: parseFloat(row.balance_due || 0),
    patternLock: patternLockStr,
    pinLock: pinLockStr
  };

  return {
    id: row.id,
    orderNumber: row.order_number,
    partCost: partCostNum,
    partSupplier: partSupplierStr,
    partName: partNameStr,
    isFacturada: isFacturadaBool,
    facturaNumero: facturaNumeroStr,
    repairResolution: repairResolutionStr,
    isRepaired: isRepairedBool,
    status: row.status,
    customer: customerObj,
    client: customerObj,
    device: {
      model: row.device_model,
      type: row.device_type,
      ...deviceData,
      patternLock: patternLockStr,
      pinLock: pinLockStr,
      security: securityObj
    },
    service: serviceObj,
    payments: paymentsData,
    logs: logsData,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

// Helper para formatear ordenes de DB para CONSULTA PÚBLICA (Tracking de Clientes)
// IMPORTANTE: Por seguridad NUNCA expone costos internos, proveedores, contraseñas, patrones ni notas privadas de técnicos.
const mapDbOrderToPublicTracking = (row) => {
  const parseJson = (val, fallback) => {
    if (!val) return fallback;
    if (typeof val === 'object') return val;
    try { return JSON.parse(val); } catch (e) { return fallback; }
  };

  const clientData = parseJson(row.client_data, {});
  const deviceData = parseJson(row.device_data, {});
  const serviceData = parseJson(row.service_data, {});
  const logsData = parseJson(row.logs, []);

  // Formato seguro del nombre de cliente (ej: "Martín B.")
  const rawName = String(row.client_name || '').trim();
  const nameParts = rawName.split(/\s+/);
  const safeClientName = nameParts.length > 1
    ? `${nameParts[0]} ${nameParts[1].charAt(0).toUpperCase()}.`
    : (nameParts[0] || 'Cliente');

  const budgetTotal = parseFloat(row.budget_total || serviceData.budgetTotal || 0);
  const deposit = parseFloat(row.deposit || serviceData.deposit || 0);
  const balanceDue = parseFloat(row.balance_due || serviceData.balanceDue || Math.max(0, budgetTotal - deposit));

  const publicLogs = Array.isArray(logsData) ? logsData.map(l => ({
    timestamp: l.timestamp || l.date || l.createdAt,
    status: l.status,
    action: l.action || l.message || 'Actualización de estado en taller'
  })) : [];

  return {
    orderNumber: row.order_number,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    client: {
      name: safeClientName
    },
    device: {
      brand: deviceData.brand || '',
      model: row.device_model || deviceData.model || '',
      type: row.device_type || deviceData.type || 'Dispositivo'
    },
    service: {
      requestedRepair: serviceData.requestedRepair || serviceData.issueDescription || serviceData.problem || serviceData.falla || 'Revisión técnica',
      preliminaryDiagnosis: serviceData.preliminaryDiagnosis || '',
      technicalReport: serviceData.techReport || serviceData.technicalReport || '',
      estimatedDeliveryDate: serviceData.estimatedDeliveryDate || serviceData.estimatedTime || '24 a 48 hs',
      budgetTotal,
      deposit,
      balanceDue,
      warranty: serviceData.warranty || '90 días escrita'
    },
    logs: publicLogs
  };
};

// Helper para formatear productos
const mapDbProductToFrontend = (row) => ({
  id: row.id,
  sku: row.sku,
  barcode: row.barcode,
  name: row.name,
  category: row.category,
  compatible: row.compatible,
  costPrice: parseFloat(row.cost_price || 0),
  price: parseFloat(row.price || 0),
  stock: parseInt(row.stock || 0, 10),
  minStock: parseInt(row.min_stock || 3, 10),
  visibleInWeb: row.visible_in_web !== false,
  image: row.image,
  badge: row.badge
});

// Helper para formatear gastos
const mapDbGastoToFrontend = (row) => ({
  id: row.id,
  concepto: row.concepto,
  descripcion: row.concepto,
  monto: parseFloat(row.monto || 0),
  categoria: row.categoria,
  metodo_pago: row.metodo_pago || 'Efectivo',
  fecha: row.fecha,
  comprobante_url: row.comprobante_url || null,
  notas: row.notas || '',
  creado_en: row.creado_en,
  formattedDate: new Date(row.fecha).toLocaleString('es-AR')
});

// 1. Healthcheck para Railway y monitoreo
app.get('/api/health', async (req, res) => {
  const dbConnected = await isDbConnected();
  res.json({
    status: 'online',
    service: 'montec-backend-api',
    version: '1.0.0',
    location: 'Mar del Plata, Montes Carballo 943',
    database: {
      type: 'PostgreSQL (Railway)',
      connected: dbConnected
    },
    timestamp: new Date().toISOString()
  });
});

// ==========================================
// 1.5 AUTENTICACIÓN Y CONTROL DE ACCESO (JWT + SCRYPT)
// ==========================================

async function ensureInitialUsers() {
  try {
    const dbConnected = await isDbConnected();
    if (!dbConnected) return;

    const existing = await query('SELECT COUNT(*)::int AS total FROM users');
    const hasUsers = (existing.rows[0]?.total || 0) > 0;

    // Permitir reset/sincronización explícita desde variables de entorno en Railway
    const resetAdmin = (process.env.ADMIN_RESET_PASSWORD || (process.env.SYNC_ENV_CREDENTIALS === 'true' ? process.env.ADMIN_INITIAL_PASSWORD : '') || '').trim();
    const resetOp = (process.env.OPERATOR_RESET_PIN || (process.env.SYNC_ENV_CREDENTIALS === 'true' ? process.env.OPERATOR_INITIAL_PIN : '') || '').trim();

    if (hasUsers) {
      if (resetAdmin && resetAdmin.length >= 6) {
        await query(
          "UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE username = 'admin'",
          [hashPassword(resetAdmin)]
        );
        console.log('✅ [Seguridad] Contraseña de Administrador sincronizada desde variable de entorno.');
      }
      if (resetOp && resetOp.length >= 4) {
        await query(
          "UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE username = 'operador'",
          [hashPassword(resetOp)]
        );
        console.log('✅ [Seguridad] PIN de Operador sincronizado desde variable de entorno.');
      }
      return;
    }

    const adminPass = (process.env.ADMIN_INITIAL_PASSWORD || '').trim() || crypto.randomBytes(9).toString('base64url');
    const operatorPin = (process.env.OPERATOR_INITIAL_PIN || '').trim() || String(crypto.randomInt(100000, 999999));

    await query(
      `INSERT INTO users (username, role, display_name, password_hash)
       VALUES ($1, 'admin', 'Administrador (Dueño)', $2),
              ($3, 'operador', 'Operador de Mostrador', $4)
       ON CONFLICT (username) DO NOTHING`,
      ['admin', hashPassword(adminPass), 'operador', hashPassword(operatorPin)]
    );

    if (!process.env.ADMIN_INITIAL_PASSWORD || !process.env.OPERATOR_INITIAL_PIN) {
      console.warn('🔐 [Seguridad] Usuarios iniciales creados sin variables de entorno. Credenciales temporales generadas:');
      if (!process.env.ADMIN_INITIAL_PASSWORD) console.warn(`   -> Admin (username: admin): ${adminPass}`);
      if (!process.env.OPERATOR_INITIAL_PIN) console.warn(`   -> Operador (username: operador): ${operatorPin}`);
      console.warn('   ⚠️ Cambialas inmediatamente desde Configuración o define ADMIN_INITIAL_PASSWORD / OPERATOR_INITIAL_PIN.');
    } else {
      console.log('✅ [Seguridad] Usuarios iniciales creados desde variables de entorno.');
    }
  } catch (err) {
    console.warn('⚠️ No se pudieron inicializar usuarios:', err.message);
  }
}

app.post('/api/auth/login', async (req, res) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const rateCheck = checkLoginRateLimit(ip);
  if (!rateCheck.allowed) {
    return res.status(429).json({
      success: false,
      error: `Demasiados intentos fallidos. Esperá ${Math.ceil(rateCheck.retryAfterSec / 60)} minutos.`
    });
  }

  const { credential, role } = req.body || {};
  const cleanCred = String(credential || '').trim();
  if (!cleanCred) {
    return res.status(400).json({ success: false, error: 'Ingresá tu PIN o clave de acceso' });
  }

  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ success: false, error: 'Servicio de autenticación no disponible (DB offline)' });
  }

  try {
    const usersRes = await query(
      'SELECT id, username, role, display_name, password_hash FROM users WHERE active = TRUE ORDER BY CASE WHEN role = \'admin\' THEN 0 ELSE 1 END'
    );

    let matchedUser = null;
    const preferred = role && role !== 'auto' ? String(role).toLowerCase() : null;

    // 1. Si pidió un rol específico, validar primero contra ese rol (y admin puede entrar como operador si quiere)
    for (const u of usersRes.rows) {
      if (preferred === 'admin' && u.role !== 'admin') continue;
      if (verifyPassword(cleanCred, u.password_hash)) {
        if (preferred === 'operador' && u.role === 'admin') {
          matchedUser = { ...u, effectiveRole: 'operador', effectiveName: 'Operador (Admin)' };
        } else {
          matchedUser = { ...u, effectiveRole: u.role, effectiveName: u.display_name };
        }
        break;
      }
    }

    if (!matchedUser) {
      recordFailedLogin(ip);
      return res.status(401).json({ success: false, error: 'PIN o contraseña incorrecta' });
    }

    clearLoginRateLimit(ip);
    const tokenPayload = {
      id: matchedUser.id,
      username: matchedUser.username,
      role: matchedUser.effectiveRole,
      name: matchedUser.effectiveName
    };
    const token = signToken(tokenPayload);

    return res.json({
      success: true,
      token,
      user: {
        ...tokenPayload,
        loginAt: new Date().toISOString()
      }
    });
  } catch (err) {
    console.error('❌ Error en /api/auth/login:', err);
    return res.status(500).json({ success: false, error: 'Error interno al iniciar sesión' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const userPayload = {
    id: req.user.id,
    username: req.user.username,
    role: req.user.role,
    name: req.user.name
  };
  // Renovación automática (sliding session 365 días) para mantener la sesión iniciada hasta logout manual
  const refreshedToken = signToken(userPayload);
  res.json({
    success: true,
    token: refreshedToken,
    user: userPayload
  });
});

app.post('/api/auth/verify-admin', requireAuth, async (req, res) => {
  const { credential } = req.body || {};
  const cleanCred = String(credential || '').trim();
  if (!cleanCred) {
    return res.status(400).json({ success: false, error: 'Ingresá la contraseña de Administrador' });
  }

  try {
    const adminRes = await query("SELECT id, username, display_name, password_hash FROM users WHERE role = 'admin' AND active = TRUE");
    const valid = adminRes.rows.some(u => verifyPassword(cleanCred, u.password_hash));
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Contraseña de Administrador incorrecta' });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Error verificando credenciales' });
  }
});

app.post('/api/auth/change-credentials', requireAdmin, async (req, res) => {
  const { newAdminPassword, newOperatorPin } = req.body || {};
  try {
    if (newAdminPassword !== undefined && String(newAdminPassword).trim()) {
      const cleanAdmin = String(newAdminPassword).trim();
      if (cleanAdmin.length < 6) {
        return res.status(400).json({ success: false, error: 'La contraseña de Administrador debe tener al menos 6 caracteres.' });
      }
      await query(
        "UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE username = 'admin'",
        [hashPassword(cleanAdmin)]
      );
    }
    if (newOperatorPin !== undefined && String(newOperatorPin).trim()) {
      const cleanOp = String(newOperatorPin).trim();
      if (cleanOp.length < 4) {
        return res.status(400).json({ success: false, error: 'El PIN de Operador debe tener al menos 4 caracteres.' });
      }
      await query(
        "UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE username = 'operador'",
        [hashPassword(cleanOp)]
      );
    }
    return res.json({ success: true, message: 'Credenciales actualizadas correctamente en PostgreSQL.' });
  } catch (err) {
    console.error('❌ Error al actualizar credenciales:', err);
    return res.status(500).json({ success: false, error: 'Error al actualizar credenciales' });
  }
});

// ==========================================
// 2. ENDPOINTS DE ÓRDENES DE TALLER
// ==========================================

// Listar órdenes (con filtros opcionales de status o search)
app.get('/api/orders', requireAuth, async (req, res) => {
  const { status, search } = req.query;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.json({
      source: 'offline_memory',
      orders: []
    });
  }

  try {
    let sql = 'SELECT * FROM repair_orders WHERE 1=1';
    const params = [];
    let counter = 1;

    if (status && status !== 'all') {
      sql += ` AND status = $${counter++}`;
      params.push(status);
    }
    if (search) {
      sql += ` AND (LOWER(order_number) LIKE LOWER($${counter}) OR LOWER(client_name) LIKE LOWER($${counter}) OR LOWER(device_model) LIKE LOWER($${counter}) OR client_phone LIKE $${counter})`;
      params.push(`%${search}%`);
      counter++;
    }

    sql += ' ORDER BY created_at DESC';

    const result = await query(sql, params);
    const orders = result.rows.map(mapDbOrderToFrontend);

    res.json({
      success: true,
      count: orders.length,
      orders
    });
  } catch (error) {
    console.error('❌ Error al consultar órdenes:', error);
    res.status(500).json({ error: 'Error al consultar órdenes en PostgreSQL', details: error.message });
  }
});

// Obtener orden individual por ID o OrderNumber
app.get('/api/orders/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === id;
    const sql = isNum 
      ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
      : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1';

    const result = await query(sql, [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    res.json({
      success: true,
      order: mapDbOrderToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al buscar orden:', error);
    res.status(500).json({ error: 'Error al buscar orden en la base de datos' });
  }
});

// ==========================================
// 2.1 ENDPOINT PÚBLICO DE SEGUIMIENTO (TRACKING)
// ==========================================

// Endpoint público para consulta de estado de reparación por N° de Orden y DNI/Teléfono
app.get('/api/public/orders/track', async (req, res) => {
  const { order, dni } = req.query;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ 
      success: false, 
      error: 'Base de datos temporalmente no disponible. Consultanos por WhatsApp.' 
    });
  }

  const orderQuery = String(order || '').trim().replace(/^#/, '');
  const dniQuery = String(dni || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();

  if (!orderQuery || !dniQuery || dniQuery.length < 4) {
    return res.status(400).json({ 
      success: false, 
      error: 'Por seguridad, indicá tanto el número de orden como tu DNI o teléfono (mínimo 4 caracteres).' 
    });
  }

  try {
    // Coincidencia exacta de número de orden (sin LIKE parcial para evitar enumeración)
    const sql = `
      SELECT * FROM repair_orders 
      WHERE LOWER(order_number) = LOWER($1) 
         OR LOWER(order_number) = LOWER('#' || $1)
         OR LOWER(order_number) = LOWER('MON-' || $1)
         OR LOWER(order_number) = LOWER('#MON-' || $1)
      ORDER BY id DESC
      LIMIT 1
    `;

    const result = await query(sql, [orderQuery]);
    if (result.rowCount === 0) {
      return res.status(404).json({ 
        success: false, 
        error: 'No encontramos una reparación con ese número de orden y DNI o Teléfono.' 
      });
    }

    const row = result.rows[0];

    // Validar coincidencia obligatoria con el titular
    let clientData = {};
    try {
      clientData = typeof row.client_data === 'object' ? (row.client_data || {}) : JSON.parse(row.client_data || '{}');
    } catch (e) {
      clientData = {};
    }

    const phoneRaw = String(row.client_phone || '').replace(/[^0-9]/g, '');
    const docRaw = String(clientData.docNumber || clientData.dni || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();

    const phoneMatches = phoneRaw.length >= 4 && (phoneRaw === dniQuery || (dniQuery.length >= 6 && phoneRaw.endsWith(dniQuery)));
    const docMatches = docRaw.length >= 4 && docRaw === dniQuery;

    if (!phoneMatches && !docMatches) {
      return res.status(404).json({
        success: false,
        error: 'No encontramos una reparación con ese número de orden y DNI o Teléfono. Verificá los datos o consultanos por WhatsApp.'
      });
    }

    return res.json({
      success: true,
      order: mapDbOrderToPublicTracking(row)
    });
  } catch (error) {
    console.error('❌ Error en tracking público de orden:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Error interno al consultar la orden.' 
    });
  }
});

// Endpoint público por parámetro directo en ruta /api/public/orders/:orderNumber (exige ?dni= obligatorio)
app.get('/api/public/orders/:orderNumber', async (req, res) => {
  const { orderNumber } = req.params;
  const { dni } = req.query;
  const dniQuery = String(dni || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();

  if (!dniQuery || dniQuery.length < 4) {
    return res.status(400).json({
      success: false,
      error: 'Por seguridad, se requiere el DNI o teléfono del titular (?dni=...) para consultar la orden.'
    });
  }

  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ success: false, error: 'Base de datos temporalmente no disponible' });
  }

  const cleanNum = String(orderNumber || '').trim().replace(/^#/, '');

  try {
    const sql = `
      SELECT * FROM repair_orders 
      WHERE LOWER(order_number) = LOWER($1) 
         OR LOWER(order_number) = LOWER('#' || $1)
         OR LOWER(order_number) = LOWER('MON-' || $1)
         OR LOWER(order_number) = LOWER('#MON-' || $1)
      ORDER BY id DESC
      LIMIT 1
    `;

    const result = await query(sql, [cleanNum]);
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Orden no encontrada' });
    }

    const row = result.rows[0];
    let clientData = {};
    try {
      clientData = typeof row.client_data === 'object' ? (row.client_data || {}) : JSON.parse(row.client_data || '{}');
    } catch {
      clientData = {};
    }
    const phoneRaw = String(row.client_phone || '').replace(/[^0-9]/g, '');
    const docRaw = String(clientData.docNumber || clientData.dni || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
    const phoneMatches = phoneRaw.length >= 4 && (phoneRaw === dniQuery || (dniQuery.length >= 6 && phoneRaw.endsWith(dniQuery)));
    const docMatches = docRaw.length >= 4 && docRaw === dniQuery;

    if (!phoneMatches && !docMatches) {
      return res.status(404).json({ success: false, error: 'Orden no encontrada o datos de validación incorrectos' });
    }

    res.json({
      success: true,
      order: mapDbOrderToPublicTracking(row)
    });
  } catch (error) {
    console.error('❌ Error al obtener tracking público:', error);
    res.status(500).json({ success: false, error: 'Error al buscar orden' });
  }
});

// Crear nueva orden de reparación (genera #MON-XXXX con secuencia en PostgreSQL)
app.post('/api/orders', requireAuth, async (req, res) => {
  const data = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos PostgreSQL en Railway no conectada' });
  }

  try {
    // Si no trae número oficial de orden, se genera correlativo desde la secuencia de DB
    let orderNumber = data.orderNumber;
    if (!orderNumber || !orderNumber.startsWith('#MON-')) {
      const seqRes = await query("SELECT nextval('repair_order_seq') AS next_num");
      const nextNum = seqRes.rows[0]?.next_num || (1040 + Math.floor(Math.random() * 500));
      orderNumber = `#MON-${nextNum}`;
    }

    const clientName = data.client?.name || data.clientName || 'Cliente Mostrador';
    const clientPhone = data.client?.phone || data.clientPhone || '';
    const deviceModel = data.device?.model || data.deviceModel || 'Dispositivo';
    const deviceType = data.device?.type || data.deviceType || 'Smartphone';
    const status = data.service?.status || data.status || 'received';
    const budgetTotal = parseFloat(data.service?.budgetTotal ?? data.budgetTotal ?? 0);
    const deposit = parseFloat(data.service?.deposit ?? data.deposit ?? 0);
    const balanceDue = budgetTotal - deposit;

    const clientData = data.client || {};
    const deviceData = data.device || {};
    const serviceData = {
      issue: data.service?.issue || data.issue || '',
      diagnosis: data.service?.diagnosis || '',
      patternLock: data.device?.patternLock || data.patternLock || '',
      pinLock: data.device?.pinLock || data.pinLock || '',
      ...(data.service || {})
    };

    const initialPayments = data.payments || (deposit > 0 ? [{
      id: `PAY-${Date.now()}`,
      date: new Date().toISOString(),
      type: 'seña',
      amount: deposit,
      method: data.paymentMethod || 'Efectivo',
      receiver: data.operator || 'Operador Mostrador'
    }] : []);

    const initialLogs = data.logs || [{
      date: new Date().toISOString(),
      action: 'Orden Ingresada',
      details: `Equipo recibido: ${deviceModel} (${serviceData.issue || 'Sin falla especificada'}). Seña: $${deposit}.`,
      user: data.operator || 'Operador Mostrador'
    }];

    const insertSql = `
      INSERT INTO repair_orders (
        order_number, client_name, client_phone, device_model, device_type,
        status, budget_total, deposit, balance_due,
        client_data, device_data, service_data, payments, logs
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
      ) RETURNING *;
    `;

    const values = [
      orderNumber, clientName, clientPhone, deviceModel, deviceType,
      status, budgetTotal, deposit, balanceDue,
      JSON.stringify(clientData), JSON.stringify(deviceData), JSON.stringify(serviceData),
      JSON.stringify(initialPayments), JSON.stringify(initialLogs)
    ];

    const result = await query(insertSql, values);
    const createdOrder = mapDbOrderToFrontend(result.rows[0]);

    console.log(`✅ Orden ${createdOrder.orderNumber} creada exitosamente en PostgreSQL`);
    res.status(201).json({
      success: true,
      message: 'Orden creada exitosamente',
      order: createdOrder
    });
  } catch (error) {
    console.error('❌ Error al crear orden en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al registrar orden en la base de datos', details: error.message });
  }
});

// Actualizar estado e informe técnico de una orden
app.patch('/api/orders/:id/status', requireAuth, async (req, res) => {
  const { id } = req.params;
  const {
    status,
    technicalReport,
    operator,
    internalNotes,
    budgetTotal,
    partCost,
    partSupplier,
    partName,
    isFacturada,
    facturaNumero,
    repairResolution,
    isRepaired,
    deliveredAt
  } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    // 1. Obtener orden existente
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const existingRes = await query(
      isNum 
        ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
        : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1',
      [id]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    const currentOrder = existingRes.rows[0];
    const newStatus = status || currentOrder.status || 'received';
    
    // Si viene un nuevo presupuesto asignado
    let budgetTotalVal = currentOrder.budget_total;
    let balanceDueVal = currentOrder.balance_due;
    if (budgetTotal !== undefined && budgetTotal !== null && budgetTotal !== '') {
      budgetTotalVal = parseFloat(budgetTotal) || 0;
      const depositVal = parseFloat(currentOrder.deposit || 0);
      balanceDueVal = Math.max(0, budgetTotalVal - depositVal);
    }

    const existingServiceData = typeof currentOrder.service_data === 'object' && currentOrder.service_data !== null
      ? currentOrder.service_data
      : (JSON.parse(currentOrder.service_data || '{}'));

    const updatedServiceData = {
      ...existingServiceData,
      status: newStatus,
      technicalReport: technicalReport || existingServiceData.technicalReport,
      internalNotes: internalNotes || existingServiceData.internalNotes,
      budgetTotal: budgetTotalVal,
      balanceDue: balanceDueVal
    };

    if (partCost !== undefined && partCost !== null) {
      updatedServiceData.partCost = Math.max(0, parseFloat(partCost) || 0);
    }
    if (partSupplier !== undefined) {
      updatedServiceData.partSupplier = String(partSupplier).trim();
    }
    if (partName !== undefined) {
      updatedServiceData.partName = String(partName).trim();
    }
    if (isFacturada !== undefined) {
      updatedServiceData.isFacturada = Boolean(isFacturada);
    }
    if (facturaNumero !== undefined && facturaNumero !== null && String(facturaNumero).trim() !== '') {
      updatedServiceData.facturaNumero = String(facturaNumero).trim();
    }
    if (repairResolution !== undefined && repairResolution !== null) {
      updatedServiceData.repairResolution = String(repairResolution);
    }
    if (isRepaired !== undefined) {
      updatedServiceData.isRepaired = Boolean(isRepaired);
    }
    if (newStatus === 'delivered') {
      updatedServiceData.deliveredAt = deliveredAt || updatedServiceData.deliveredAt || new Date().toISOString();
    }

    const currentLogs = Array.isArray(currentOrder.logs) ? currentOrder.logs : [];
    const logDetails = [
      technicalReport || (status ? 'Estado actualizado desde panel de taller' : null),
      (budgetTotal !== undefined && budgetTotal !== null && budgetTotal !== '') ? `Presupuesto asignado: $${Number(budgetTotalVal).toLocaleString('es-AR')}` : null,
      (partCost !== undefined && partCost !== null) ? `Costo de repuesto: $${Number(updatedServiceData.partCost).toLocaleString('es-AR')}` : null
    ].filter(Boolean).join('. ');

    const newLog = {
      date: new Date().toISOString(),
      action: status ? `Cambio de Estado a: ${status}` : 'Actualización de Orden',
      details: logDetails || 'Actualización de datos técnicos',
      user: operator || 'Taller Montec'
    };
    const updatedLogs = [newLog, ...currentLogs];

    const updateSql = `
      UPDATE repair_orders 
      SET status = $1, budget_total = $2, balance_due = $3, service_data = $4, logs = $5, updated_at = CURRENT_TIMESTAMP
      WHERE id = $6
      RETURNING *;
    `;

    const result = await query(updateSql, [
      newStatus,
      budgetTotalVal,
      balanceDueVal,
      JSON.stringify(updatedServiceData), 
      JSON.stringify(updatedLogs), 
      currentOrder.id
    ]);

    console.log(`✅ Orden ${currentOrder.order_number} actualizada en PostgreSQL (Estado: "${newStatus}", Costo: $${updatedServiceData.partCost || 0})`);
    res.json({
      success: true,
      message: 'Estado de orden actualizado',
      order: mapDbOrderToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar estado de orden:', error);
    res.status(500).json({ error: 'Error al actualizar estado en la base de datos', details: error.message });
  }
});

// Actualizar costo de repuesto / proveedor de una orden
app.patch('/api/orders/:id/part-cost', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { partCost, partSupplier, partName, operator } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const existingRes = await query(
      isNum 
        ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
        : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1',
      [id]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    const currentOrder = existingRes.rows[0];
    const costNum = Math.max(0, parseFloat(partCost) || 0);
    const supplierStr = String(partSupplier || '').trim();
    const nameStr = String(partName || '').trim();

    const existingServiceData = typeof currentOrder.service_data === 'object' && currentOrder.service_data !== null
      ? currentOrder.service_data
      : (JSON.parse(currentOrder.service_data || '{}'));

    const updatedServiceData = {
      ...existingServiceData,
      partCost: costNum,
      partSupplier: supplierStr,
      partName: nameStr
    };

    const currentLogs = Array.isArray(currentOrder.logs) 
      ? currentOrder.logs 
      : (typeof currentOrder.logs === 'string' ? JSON.parse(currentOrder.logs || '[]') : []);

    const logDetails = `Costo de repuesto: $${costNum.toLocaleString('es-AR')}${supplierStr ? ` (Proveedor: ${supplierStr})` : ''}${nameStr ? ` - ${nameStr}` : ''}`;
    const newLog = {
      date: new Date().toISOString(),
      action: 'Costo de Repuesto Actualizado',
      details: logDetails,
      user: operator || 'Taller Montec'
    };
    const updatedLogs = [newLog, ...currentLogs];

    const updateSql = `
      UPDATE repair_orders 
      SET service_data = $1, logs = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *;
    `;

    const result = await query(updateSql, [
      JSON.stringify(updatedServiceData),
      JSON.stringify(updatedLogs),
      currentOrder.id
    ]);

    console.log(`✅ Costo de repuesto para orden ${currentOrder.order_number} actualizado a $${costNum} en PostgreSQL`);
    res.json({
      success: true,
      message: 'Costo de repuesto actualizado exitosamente',
      order: mapDbOrderToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar costo de repuesto de orden:', error);
    res.status(500).json({ error: 'Error al actualizar costo de repuesto en la base de datos', details: error.message });
  }
});

// Actualizar presupuesto / valor total acordado de una orden
app.patch('/api/orders/:id/customer', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { name, docNumber, phone, email, operator } = req.body || {};
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const existingRes = await query(
      isNum
        ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
        : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1',
      [id]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    const currentOrder = existingRes.rows[0];
    const existingClientData = typeof currentOrder.client_data === 'object' && currentOrder.client_data !== null
      ? currentOrder.client_data
      : JSON.parse(currentOrder.client_data || '{}');

    const newName = String(name ?? existingClientData.name ?? currentOrder.client_name ?? '').trim() || currentOrder.client_name;
    const newPhone = String(phone ?? existingClientData.phone ?? currentOrder.client_phone ?? '').trim();
    const newDoc = String(docNumber ?? existingClientData.docNumber ?? '').trim();
    const newEmail = String(email ?? existingClientData.email ?? '').trim();

    const updatedClientData = {
      ...existingClientData,
      name: newName,
      phone: newPhone,
      docNumber: newDoc,
      email: newEmail
    };

    const currentLogs = Array.isArray(currentOrder.logs) ? currentOrder.logs : [];
    const newLog = {
      date: new Date().toISOString(),
      action: 'Datos del Cliente Actualizados',
      note: `Cliente actualizado: ${newName}${newPhone ? ` (${newPhone})` : ''}`,
      operator: operator || 'Taller Montec'
    };

    await query(
      `UPDATE repair_orders
       SET client_name = $1,
           client_phone = $2,
           client_data = $3::jsonb,
           logs = $4::jsonb,
           updated_at = NOW()
       WHERE id = $5`,
      [newName, newPhone, JSON.stringify(updatedClientData), JSON.stringify([...currentLogs, newLog]), currentOrder.id]
    );

    res.json({ success: true, customer: updatedClientData });
  } catch (error) {
    console.error('Error actualizando cliente de orden:', error);
    res.status(500).json({ error: error.message || 'Error actualizando datos del cliente' });
  }
});

app.patch('/api/orders/:id/budget', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { budgetTotal, note, operator } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const existingRes = await query(
      isNum 
        ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
        : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1',
      [id]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    const currentOrder = existingRes.rows[0];
    const newBudget = parseFloat(budgetTotal || 0);
    const deposit = parseFloat(currentOrder.deposit || 0);
    const newBalance = Math.max(0, newBudget - deposit);

    const updatedServiceData = {
      ...(currentOrder.service_data || {}),
      budgetTotal: newBudget,
      balanceDue: newBalance
    };

    const currentLogs = Array.isArray(currentOrder.logs) ? currentOrder.logs : [];
    const newLog = {
      date: new Date().toISOString(),
      action: 'Presupuesto Actualizado',
      details: note || `Valor de la reparación establecido en $${newBudget.toLocaleString('es-AR')}. Saldo a abonar: $${newBalance.toLocaleString('es-AR')}.`,
      user: operator || 'Taller Montec'
    };
    const updatedLogs = [newLog, ...currentLogs];

    const updateSql = `
      UPDATE repair_orders 
      SET budget_total = $1, balance_due = $2, service_data = $3, logs = $4, updated_at = CURRENT_TIMESTAMP
      WHERE id = $5
      RETURNING *;
    `;

    const result = await query(updateSql, [
      newBudget,
      newBalance,
      JSON.stringify(updatedServiceData),
      JSON.stringify(updatedLogs),
      currentOrder.id
    ]);

    console.log(`✅ Presupuesto de orden ${currentOrder.order_number} actualizado a $${newBudget} en PostgreSQL`);
    res.json({
      success: true,
      message: 'Presupuesto actualizado exitosamente',
      order: mapDbOrderToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar presupuesto de orden:', error);
    res.status(500).json({ error: 'Error al actualizar presupuesto en la base de datos', details: error.message });
  }
});

// Registrar pago / seña o cobro de saldo
app.patch('/api/orders/:id/payments', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { amount, method, operator, isFinalPayment, note } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const existingRes = await query(
      isNum 
        ? 'SELECT * FROM repair_orders WHERE id = $1 LIMIT 1'
        : 'SELECT * FROM repair_orders WHERE LOWER(order_number) = LOWER($1) LIMIT 1',
      [id]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    const currentOrder = existingRes.rows[0];
    const payAmount = parseFloat(amount || 0);
    const currentDeposit = parseFloat(currentOrder.deposit || 0);
    const currentBudget = parseFloat(currentOrder.budget_total || 0);
    const newDeposit = Math.max(0, currentDeposit + payAmount);
    const newBalance = currentBudget > 0
      ? Math.max(0, currentBudget - newDeposit)
      : Math.max(0, parseFloat(currentOrder.balance_due || 0) - payAmount);
    
    const currentPayments = Array.isArray(currentOrder.payments) ? currentOrder.payments : [];
    const newPayment = {
      id: `PAY-${Date.now()}`,
      date: new Date().toISOString(),
      timestamp: new Date().toISOString(),
      type: isFinalPayment ? 'saldo_final' : 'pago_parcial',
      amount: payAmount,
      method: method || 'Efectivo',
      note: note || (isFinalPayment ? 'Cobro final en entrega' : 'Seña / pago parcial'),
      receiver: operator || 'Operador Mostrador'
    };
    const updatedPayments = [...currentPayments, newPayment];

    const currentLogs = Array.isArray(currentOrder.logs) ? currentOrder.logs : [];
    const newLog = {
      date: new Date().toISOString(),
      action: isFinalPayment ? 'Cobro Final Registrado' : 'Seña / Pago Registrado',
      details: `Cobro de $${payAmount.toLocaleString('es-AR')} por ${method || 'Efectivo'}. Total abonado: $${newDeposit.toLocaleString('es-AR')}. Saldo restante: $${newBalance.toLocaleString('es-AR')}.`,
      user: operator || 'Operador Mostrador'
    };
    const updatedLogs = [newLog, ...currentLogs];

    let newStatus = currentOrder.status;
    if (isFinalPayment && newBalance === 0 && newStatus !== 'delivered') {
      newStatus = 'delivered';
    }

    const existingServiceData = typeof currentOrder.service_data === 'object' && currentOrder.service_data !== null
      ? currentOrder.service_data
      : (JSON.parse(currentOrder.service_data || '{}'));

    const updatedServiceData = {
      ...existingServiceData,
      deposit: newDeposit,
      balanceDue: newBalance,
      status: newStatus
    };

    const updateSql = `
      UPDATE repair_orders 
      SET deposit = $1, balance_due = $2, status = $3, service_data = $4, payments = $5, logs = $6, updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING *;
    `;

    const result = await query(updateSql, [
      newDeposit,
      newBalance,
      newStatus,
      JSON.stringify(updatedServiceData),
      JSON.stringify(updatedPayments),
      JSON.stringify(updatedLogs),
      currentOrder.id
    ]);

    console.log(`✅ Pago/Seña de $${payAmount} registrado en orden ${currentOrder.order_number} (Deposit total: $${newDeposit}, Saldo: $${newBalance})`);
    res.json({
      success: true,
      message: 'Pago registrado exitosamente',
      order: mapDbOrderToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al registrar pago de orden:', error);
    res.status(500).json({ error: 'Error al registrar pago en la base de datos', details: error.message });
  }
});

// Eliminar orden por ID o número correlativo
app.delete('/api/orders/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === id;
    const sql = isNum
      ? 'DELETE FROM repair_orders WHERE id = $1 RETURNING *'
      : 'DELETE FROM repair_orders WHERE LOWER(order_number) = LOWER($1) RETURNING *';

    const result = await query(sql, [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Orden no encontrada' });
    }

    res.json({
      success: true,
      message: 'Orden eliminada exitosamente'
    });
  } catch (error) {
    console.error('❌ Error al eliminar orden:', error);
    res.status(500).json({ error: 'Error al eliminar orden de la base de datos' });
  }
});

// ==========================================
// 3. ENDPOINTS DE INVENTARIO Y PRODUCTOS
// ==========================================

// Listar productos de inventario
app.get('/api/inventory', optionalAuth, async (req, res) => {
  const { category, inStockOnly } = req.query;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.json({
      source: 'offline_memory',
      products: []
    });
  }

  try {
    let sql = 'SELECT * FROM inventory WHERE 1=1';
    const params = [];
    let counter = 1;

    if (category && category !== 'Todos') {
      sql += ` AND LOWER(category) = LOWER($${counter++})`;
      params.push(category);
    }
    if (inStockOnly === 'true') {
      sql += ' AND stock > 0';
    }

    sql += ' ORDER BY category ASC, name ASC';

    const result = await query(sql, params);
    const products = result.rows.map(row => {
      const mapped = mapDbProductToFrontend(row);
      if (!req.user) {
        const { costPrice, supplier, ...publicProduct } = mapped;
        return publicProduct;
      }
      return mapped;
    });

    res.json({
      success: true,
      count: products.length,
      products
    });
  } catch (error) {
    console.error('❌ Error al consultar inventario:', error);
    res.status(500).json({ error: 'Error al consultar inventario en PostgreSQL' });
  }
});

// Crear nuevo producto en inventario
app.post('/api/inventory', requireAdmin, async (req, res) => {
  const {
    name,
    category = 'Cargadores & Fuentes',
    sku,
    barcode,
    compatible,
    costPrice = 0,
    price = 0,
    stock = 0,
    minStock = 3,
    visibleInWeb = true,
    image,
    badge = 'Disponible'
  } = req.body;

  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  if (!name || price === undefined) {
    return res.status(400).json({ error: 'El nombre y el precio del producto son obligatorios' });
  }

  try {
    const generatedSku = (sku || `SKU-${Date.now().toString().slice(-6)}`).toUpperCase().trim();
    const sql = `
      INSERT INTO inventory (
        sku, barcode, name, category, compatible, cost_price, price, stock, min_stock, visible_in_web, image, badge
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (sku) DO UPDATE SET
        name = EXCLUDED.name,
        category = EXCLUDED.category,
        compatible = EXCLUDED.compatible,
        cost_price = EXCLUDED.cost_price,
        price = EXCLUDED.price,
        stock = EXCLUDED.stock,
        min_stock = EXCLUDED.min_stock,
        visible_in_web = EXCLUDED.visible_in_web,
        image = COALESCE(EXCLUDED.image, inventory.image),
        badge = EXCLUDED.badge,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *;
    `;
    const params = [
      generatedSku,
      (barcode || '').trim() || null,
      name.trim(),
      category.trim(),
      compatible || null,
      parseFloat(costPrice) || 0,
      parseFloat(price) || 0,
      parseInt(stock, 10) || 0,
      parseInt(minStock, 10) || 3,
      visibleInWeb !== false,
      image || null,
      badge || 'Disponible'
    ];
    const result = await query(sql, params);
    const product = mapDbProductToFrontend(result.rows[0]);

    res.status(201).json({
      success: true,
      message: 'Producto guardado exitosamente en la base de datos',
      product
    });
  } catch (error) {
    console.error('❌ Error al registrar producto en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al registrar producto en la base de datos', details: error.message });
  }
});

// Actualizar producto (PATCH o PUT)
const handleUpdateProduct = async (req, res) => {
  const { id } = req.params;
  const {
    stock,
    price,
    costPrice,
    name,
    category,
    image,
    compatible,
    badge,
    barcode,
    sku,
    minStock,
    visibleInWeb
  } = req.body;

  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const fields = [];
    const params = [];
    let counter = 1;

    if (stock !== undefined) {
      fields.push(`stock = $${counter++}`);
      params.push(parseInt(stock, 10));
    }
    if (price !== undefined) {
      fields.push(`price = $${counter++}`);
      params.push(parseFloat(price));
    }
    if (costPrice !== undefined) {
      fields.push(`cost_price = $${counter++}`);
      params.push(parseFloat(costPrice));
    }
    if (name !== undefined) {
      fields.push(`name = $${counter++}`);
      params.push(name);
    }
    if (category !== undefined) {
      fields.push(`category = $${counter++}`);
      params.push(category);
    }
    if (image !== undefined) {
      fields.push(`image = $${counter++}`);
      params.push(image);
    }
    if (compatible !== undefined) {
      fields.push(`compatible = $${counter++}`);
      params.push(compatible);
    }
    if (badge !== undefined) {
      fields.push(`badge = $${counter++}`);
      params.push(badge);
    }
    if (barcode !== undefined) {
      fields.push(`barcode = $${counter++}`);
      params.push(barcode);
    }
    if (sku !== undefined) {
      fields.push(`sku = $${counter++}`);
      params.push(sku.toUpperCase().trim());
    }
    if (minStock !== undefined) {
      fields.push(`min_stock = $${counter++}`);
      params.push(parseInt(minStock, 10));
    }
    if (visibleInWeb !== undefined) {
      fields.push(`visible_in_web = $${counter++}`);
      params.push(Boolean(visibleInWeb));
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No se enviaron campos a actualizar' });
    }

    fields.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id);

    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const whereClause = isNum ? `id = $${counter}` : `LOWER(sku) = LOWER($${counter})`;

    const sql = `UPDATE inventory SET ${fields.join(', ')} WHERE ${whereClause} RETURNING *;`;
    const result = await query(sql, params);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    res.json({
      success: true,
      message: 'Producto actualizado exitosamente',
      product: mapDbProductToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar producto:', error);
    res.status(500).json({ error: 'Error al actualizar producto', details: error.message });
  }
};

app.patch('/api/inventory/:id', requireAdmin, handleUpdateProduct);
app.put('/api/inventory/:id', requireAdmin, handleUpdateProduct);

// Eliminar producto de inventario
app.delete('/api/inventory/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const isNum = !isNaN(parseInt(id, 10)) && String(parseInt(id, 10)) === String(id);
    const sql = isNum 
      ? 'DELETE FROM inventory WHERE id = $1 RETURNING *;'
      : 'DELETE FROM inventory WHERE LOWER(sku) = LOWER($1) RETURNING *;';
    const result = await query(sql, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    res.json({
      success: true,
      message: 'Producto eliminado exitosamente',
      deletedProduct: mapDbProductToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al eliminar producto en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al eliminar producto' });
  }
});

// ==========================================
// 4. ENDPOINTS DE VENTAS & COMPROBANTES COMERCIALES
// ==========================================

// Helpers canónicos para comprobantes comerciales
function normalizeDocumentType(raw) {
  const clean = String(raw || 'ticket_x').trim().toLowerCase();
  const map = {
    factura_a: 'factura_a',
    'factura a': 'factura_a',
    factura_b: 'factura_b',
    'factura b': 'factura_b',
    factura_c: 'factura_c',
    'factura c': 'factura_c',
    nota_credito_a: 'nota_credito_a',
    'nota de credito a': 'nota_credito_a',
    nota_credito_b: 'nota_credito_b',
    'nota de credito b': 'nota_credito_b',
    nota_credito_c: 'nota_credito_c',
    'nota de credito c': 'nota_credito_c',
    remito: 'remito',
    recibo: 'recibo',
    presupuesto: 'presupuesto',
    ticket_x: 'ticket_x',
    ticket: 'ticket_x'
  };
  return map[clean] || clean || 'ticket_x';
}

function mapSaleRow(row) {
  const cust = row.customer_data || {};
  const docType = normalizeDocumentType(row.document_type || cust.documentType || 'ticket_x');
  const total = parseFloat(row.total || 0);
  const advancePayment = parseFloat(row.advance_payment || 0);
  const isBudget = Boolean(row.is_budget || docType === 'presupuesto');
  const cashCollected = row.cash_collected !== null && row.cash_collected !== undefined
    ? parseFloat(row.cash_collected)
    : (isBudget ? 0 : Math.max(0, total - advancePayment));

  return {
    id: row.id,
    clientRequestId: row.client_request_id || null,
    ticketNumber: row.ticket_number,
    documentType: docType,
    documentNumber: row.document_number || cust.documentNumber || row.ticket_number,
    cae: row.cae || null,
    caeVto: row.cae_vto || null,
    puntoVenta: row.punto_venta ? parseInt(row.punto_venta, 10) : 1,
    isBudget,
    advancePayment,
    cashCollected,
    balanceDue: Math.max(0, total - advancePayment),
    orderRef: row.order_ref || null,
    notes: row.notes || '',
    items: row.items || [],
    subtotal: parseFloat(row.subtotal || row.total || 0),
    discountAmount: parseFloat(row.discount || 0),
    total,
    paymentMethod: row.payment_method || 'Efectivo',
    customer: cust,
    seller: row.seller || 'Mostrador Montec',
    createdAt: row.created_at,
    formattedDate: new Date(row.created_at).toLocaleString('es-AR')
  };
}

// Listar ventas históricas
app.get('/api/sales', requireAuth, async (req, res) => {
  const { date, limit = 500 } = req.query;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.json({ success: true, sales: [] });
  }

  try {
    let sql = 'SELECT * FROM sales ORDER BY created_at DESC LIMIT $1';
    let params = [parseInt(limit, 10) || 500];

    if (date) {
      sql = 'SELECT * FROM sales WHERE DATE(created_at) = $1 ORDER BY created_at DESC LIMIT $2';
      params = [date, parseInt(limit, 10) || 500];
    }

    const result = await query(sql, params);
    const mapped = result.rows.map(mapSaleRow);

    res.json({
      success: true,
      sales: mapped
    });
  } catch (error) {
    console.error('❌ Error al consultar ventas en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al consultar ventas', details: error.message });
  }
});

// Registrar venta y descontar stock automáticamente (idempotente por clientRequestId)
app.post('/api/sales', requireAuth, async (req, res) => {
  const {
    clientRequestId,
    items,
    subtotal,
    discount,
    total,
    paymentMethod,
    customer,
    seller,
    documentType = 'ticket_x',
    documentNumber,
    ticketNumber: requestedTicketNumber,
    cae = null,
    caeVto = null,
    puntoVenta = 1,
    isBudget = false,
    advancePayment = 0,
    cashCollected = undefined,
    orderRef = null,
    notes = ''
  } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    // 1. Idempotencia: si ya existe una venta con este clientRequestId, devolverla sin duplicar ni volver a descontar stock
    const cleanReqId = clientRequestId ? String(clientRequestId).trim().slice(0, 80) : null;
    if (cleanReqId) {
      const existing = await query('SELECT * FROM sales WHERE client_request_id = $1 LIMIT 1', [cleanReqId]);
      if (existing.rowCount > 0) {
        return res.status(200).json({
          success: true,
          idempotent: true,
          message: 'Venta ya registrada previamente',
          sale: mapSaleRow(existing.rows[0])
        });
      }
    }

    const normalizedDocType = normalizeDocumentType(documentType);
    const finalIsBudget = Boolean(isBudget || normalizedDocType === 'presupuesto');
    const numericTotal = parseFloat(total || 0);
    const numericAdvance = parseFloat(advancePayment || 0);
    const numericCashCollected = finalIsBudget
      ? 0
      : (cashCollected !== undefined && cashCollected !== null
          ? parseFloat(cashCollected)
          : Math.max(0, numericTotal - numericAdvance));
    const numericPuntoVenta = parseInt(puntoVenta, 10) || 1;

    // 2. Resolver ticketNumber / documentNumber sin colisiones UNIQUE(ticket_number)
    let baseTicket = String(requestedTicketNumber || documentNumber || '').trim();
    if (!baseTicket) {
      const ptoStr = String(numericPuntoVenta).padStart(5, '0');
      const seqRes = await query(
        'SELECT COUNT(*)::int AS cnt FROM sales WHERE LOWER(document_type) = $1 AND COALESCE(punto_venta, 1) = $2',
        [normalizedDocType, numericPuntoVenta]
      );
      const nextNum = (seqRes.rows[0]?.cnt || 0) + 1;
      baseTicket = `${ptoStr}-${String(nextNum).padStart(8, '0')}`;
    }

    let finalTicketNumber = baseTicket;
    let finalDocNumber = String(documentNumber || baseTicket).trim();
    const dupCheck = await query('SELECT id FROM sales WHERE ticket_number = $1 LIMIT 1', [finalTicketNumber]);
    if (dupCheck.rowCount > 0) {
      // Generar siguiente número correlativo o sufijo único para evitar fallo UNIQUE
      const ptoStr = String(numericPuntoVenta).padStart(5, '0');
      const countRes = await query('SELECT COALESCE(MAX(id), 0)::int + 1 AS next_id FROM sales');
      const fallbackSeq = countRes.rows[0]?.next_id || Date.now().toString().slice(-6);
      finalTicketNumber = `${ptoStr}-${String(fallbackSeq).padStart(8, '0')}`;
      finalDocNumber = finalTicketNumber;
    }

    // 3. Inserción de venta con todos los campos fiscales y contables
    const insertSaleSql = `
      INSERT INTO sales (
        client_request_id, ticket_number, document_type, document_number,
        cae, cae_vto, punto_venta, is_budget, advance_payment, cash_collected,
        order_ref, notes, items, subtotal, discount, total, payment_method, customer_data, seller
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING *;
    `;

    const saleResult = await query(insertSaleSql, [
      cleanReqId,
      finalTicketNumber,
      normalizedDocType,
      finalDocNumber,
      cae || null,
      caeVto || null,
      numericPuntoVenta,
      finalIsBudget,
      numericAdvance,
      numericCashCollected,
      orderRef || null,
      notes || '',
      JSON.stringify(items || []),
      parseFloat(subtotal || total || 0),
      parseFloat(discount || 0),
      numericTotal,
      paymentMethod || 'Efectivo',
      JSON.stringify(customer || {}),
      seller || 'Mostrador Montec'
    ]);

    // 4. Descontar stock de cada producto vendido (solo si no es presupuesto ni recibo)
    if (!finalIsBudget && normalizedDocType !== 'recibo' && Array.isArray(items)) {
      for (const item of items) {
        if (item.isService) continue;
        if (item.productId || item.id || item.sku) {
          const idCandidate = Number.isInteger(Number(item.productId || item.id))
            ? Number(item.productId || item.id)
            : null;
          await query(`
            UPDATE inventory
            SET stock = GREATEST(0, stock - $1), updated_at = CURRENT_TIMESTAMP
            WHERE ($2::int IS NOT NULL AND id = $2) OR ($3::text IS NOT NULL AND sku = $3)
          `, [Number(item.quantity) || 1, idCandidate, item.sku || null]);
        }
      }
    }

    const createdRow = saleResult.rows[0];
    res.status(201).json({
      success: true,
      message: 'Venta registrada y stock actualizado con éxito',
      sale: mapSaleRow(createdRow)
    });
  } catch (error) {
    console.error('❌ Error al registrar venta:', error);
    res.status(500).json({ error: 'Error al registrar venta en la base de datos', details: error.message });
  }
});

// Actualizar tipo de documento, datos fiscales o cliente de una venta existente
app.patch('/api/sales/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { documentType, documentNumber, customer, cae, caeVto, puntoVenta, notes, orderRef, cashCollected, advancePayment, isBudget } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const fields = [];
    const params = [];
    let idx = 1;

    if (documentType !== undefined) {
      fields.push(`document_type = $${idx++}`);
      params.push(normalizeDocumentType(documentType));
    }
    if (documentNumber !== undefined) {
      fields.push(`document_number = $${idx++}`);
      params.push(documentNumber);
    }
    if (customer !== undefined) {
      fields.push(`customer_data = $${idx++}`);
      params.push(JSON.stringify(customer));
    }
    if (cae !== undefined) {
      fields.push(`cae = $${idx++}`);
      params.push(cae);
    }
    if (caeVto !== undefined) {
      fields.push(`cae_vto = $${idx++}`);
      params.push(caeVto);
    }
    if (puntoVenta !== undefined) {
      fields.push(`punto_venta = $${idx++}`);
      params.push(parseInt(puntoVenta, 10) || 1);
    }
    if (notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      params.push(notes);
    }
    if (orderRef !== undefined) {
      fields.push(`order_ref = $${idx++}`);
      params.push(orderRef);
    }
    if (cashCollected !== undefined) {
      fields.push(`cash_collected = $${idx++}`);
      params.push(parseFloat(cashCollected));
    }
    if (advancePayment !== undefined) {
      fields.push(`advance_payment = $${idx++}`);
      params.push(parseFloat(advancePayment));
    }
    if (isBudget !== undefined) {
      fields.push(`is_budget = $${idx++}`);
      params.push(Boolean(isBudget));
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No hay campos a actualizar' });
    }

    params.push(String(id));
    const sql = `UPDATE sales SET ${fields.join(', ')} WHERE CAST(id AS TEXT) = $${idx} OR ticket_number = $${idx} OR client_request_id = $${idx} RETURNING *;`;
    const result = await query(sql, params);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Venta no encontrada' });
    }

    res.json({
      success: true,
      message: 'Comprobante comercial actualizado',
      sale: mapSaleRow(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar venta:', error);
    res.status(500).json({ error: 'Error al actualizar comprobante en PostgreSQL' });
  }
});

// Eliminar venta
app.delete('/api/sales/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    await query('DELETE FROM sales WHERE CAST(id AS TEXT) = $1 OR ticket_number = $1 OR client_request_id = $1', [String(id)]);
    res.json({ success: true, message: 'Venta eliminada' });
  } catch (error) {
    console.error('❌ Error al eliminar venta:', error);
    res.status(500).json({ error: 'Error al eliminar venta' });
  }
});

// ==========================================
// 5. ENDPOINTS DE GASTOS Y BALANCE MENSUAL
// ==========================================

// Listar gastos con filtros opcionales (mes, año, categoría, método de pago, búsqueda)
app.get('/api/gastos', requireAuth, async (req, res) => {
  const { month, year, categoria, metodo_pago, search, limit = 500 } = req.query;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.json({ success: true, gastos: [], source: 'offline_memory' });
  }

  try {
    let sql = 'SELECT * FROM gastos WHERE 1=1';
    const params = [];
    let counter = 1;

    if (month) {
      sql += ` AND EXTRACT(MONTH FROM fecha) = $${counter++}`;
      params.push(parseInt(month, 10));
    }
    if (year) {
      sql += ` AND EXTRACT(YEAR FROM fecha) = $${counter++}`;
      params.push(parseInt(year, 10));
    }
    if (categoria && categoria !== 'Todas' && categoria !== 'all') {
      sql += ` AND LOWER(categoria) = LOWER($${counter++})`;
      params.push(categoria);
    }
    if (metodo_pago && metodo_pago !== 'Todos' && metodo_pago !== 'all') {
      sql += ` AND LOWER(metodo_pago) = LOWER($${counter++})`;
      params.push(metodo_pago);
    }
    if (search) {
      sql += ` AND (LOWER(concepto) LIKE LOWER($${counter}) OR LOWER(COALESCE(notas, '')) LIKE LOWER($${counter}))`;
      params.push(`%${search}%`);
      counter++;
    }

    sql += ` ORDER BY fecha DESC, id DESC LIMIT $${counter}`;
    params.push(parseInt(limit, 10) || 500);

    const result = await query(sql, params);
    const gastos = result.rows.map(mapDbGastoToFrontend);

    res.json({
      success: true,
      count: gastos.length,
      gastos
    });
  } catch (error) {
    console.error('❌ Error al consultar gastos en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al consultar gastos', details: error.message });
  }
});

// Registrar nuevo gasto
app.post('/api/gastos', requireAuth, async (req, res) => {
  const { concepto, descripcion, monto, categoria, metodo_pago, fecha, comprobante_url, notas } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  const rawConcepto = (concepto || descripcion || '').trim();
  const rawMonto = parseFloat(monto);

  if (!rawConcepto) {
    return res.status(400).json({ error: 'El concepto o descripción del gasto es obligatorio' });
  }
  if (isNaN(rawMonto) || rawMonto <= 0) {
    return res.status(400).json({ error: 'El monto debe ser un número positivo mayor a cero' });
  }

  try {
    const validFecha = fecha ? new Date(fecha).toISOString() : new Date().toISOString();
    const finalCategoria = categoria || 'Varios';
    const finalMetodo = metodo_pago || 'Efectivo';

    // Protección contra doble click / envío duplicado en menos de 10 segundos
    const duplicateCheck = await query(`
      SELECT * FROM gastos 
      WHERE LOWER(concepto) = LOWER($1) 
        AND monto = $2 
        AND categoria = $3 
        AND metodo_pago = $4 
        AND creado_en >= CURRENT_TIMESTAMP - INTERVAL '10 seconds'
      ORDER BY id DESC LIMIT 1;
    `, [rawConcepto, rawMonto, finalCategoria, finalMetodo]);

    if (duplicateCheck.rowCount > 0) {
      console.log(`⚠️ Gasto duplicado detectado (doble click evitado): [${finalCategoria}] ${rawConcepto}`);
      return res.status(200).json({
        success: true,
        message: 'Gasto ya registrado',
        gasto: mapDbGastoToFrontend(duplicateCheck.rows[0])
      });
    }

    const insertSql = `
      INSERT INTO gastos (concepto, monto, categoria, metodo_pago, fecha, comprobante_url, notas)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *;
    `;
    const result = await query(insertSql, [
      rawConcepto,
      rawMonto,
      finalCategoria,
      finalMetodo,
      validFecha,
      comprobante_url || null,
      notas || ''
    ]);

    const createdGasto = mapDbGastoToFrontend(result.rows[0]);
    console.log(`💸 Gasto registrado: [${createdGasto.categoria}] ${createdGasto.concepto} - $${createdGasto.monto}`);

    res.status(201).json({
      success: true,
      message: 'Gasto registrado exitosamente',
      gasto: createdGasto
    });
  } catch (error) {
    console.error('❌ Error al registrar gasto en PostgreSQL:', error);
    res.status(500).json({ error: 'Error al registrar gasto', details: error.message });
  }
});

// Actualizar gasto
const handleUpdateGasto = async (req, res) => {
  const { id } = req.params;
  const { concepto, descripcion, monto, categoria, metodo_pago, fecha, comprobante_url, notas } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const fields = [];
    const params = [];
    let counter = 1;

    if (concepto !== undefined || descripcion !== undefined) {
      fields.push(`concepto = $${counter++}`);
      params.push((concepto || descripcion || '').trim());
    }
    if (monto !== undefined) {
      const parsedMonto = parseFloat(monto);
      if (isNaN(parsedMonto) || parsedMonto <= 0) {
        return res.status(400).json({ error: 'El monto debe ser un número positivo' });
      }
      fields.push(`monto = $${counter++}`);
      params.push(parsedMonto);
    }
    if (categoria !== undefined) {
      fields.push(`categoria = $${counter++}`);
      params.push(categoria);
    }
    if (metodo_pago !== undefined) {
      fields.push(`metodo_pago = $${counter++}`);
      params.push(metodo_pago);
    }
    if (fecha !== undefined) {
      fields.push(`fecha = $${counter++}`);
      params.push(new Date(fecha).toISOString());
    }
    if (comprobante_url !== undefined) {
      fields.push(`comprobante_url = $${counter++}`);
      params.push(comprobante_url);
    }
    if (notas !== undefined) {
      fields.push(`notas = $${counter++}`);
      params.push(notas);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No se enviaron campos a actualizar' });
    }

    params.push(parseInt(id, 10));
    const sql = `UPDATE gastos SET ${fields.join(', ')} WHERE id = $${counter} RETURNING *;`;
    const result = await query(sql, params);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }

    res.json({
      success: true,
      message: 'Gasto actualizado exitosamente',
      gasto: mapDbGastoToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al actualizar gasto:', error);
    res.status(500).json({ error: 'Error al actualizar gasto', details: error.message });
  }
};

app.put('/api/gastos/:id', requireAuth, handleUpdateGasto);
app.patch('/api/gastos/:id', requireAuth, handleUpdateGasto);

// Eliminar gasto
app.delete('/api/gastos/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  try {
    const result = await query('DELETE FROM gastos WHERE id = $1 RETURNING *;', [parseInt(id, 10)]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }

    res.json({
      success: true,
      message: 'Gasto eliminado exitosamente',
      deletedGasto: mapDbGastoToFrontend(result.rows[0])
    });
  } catch (error) {
    console.error('❌ Error al eliminar gasto:', error);
    res.status(500).json({ error: 'Error al eliminar gasto' });
  }
});

// Balance y Cierre Mensual consolidado
app.get('/api/finances/monthly-balance', requireAuth, async (req, res) => {
  const dbConnected = await isDbConnected();
  const currentDate = new Date();
  const month = parseInt(req.query.month || (currentDate.getMonth() + 1), 10);
  const year = parseInt(req.query.year || currentDate.getFullYear(), 10);

  if (!dbConnected) {
    return res.json({
      success: true,
      period: { month, year },
      income: { sales: 0, repairs: 0, total: 0, cash: 0, bank: 0, card: 0 },
      expenses: { total: 0, cash: 0, bank: 0, card: 0, byCategory: [] },
      netBalance: 0,
      cashOnHand: 0,
      bankBalance: 0,
      source: 'offline_default'
    });
  }

  try {
    // 1. Total y desglose de Ventas del mes (excluye presupuestos y usa efectivo real cobrado sin duplicar señas)
    const salesRes = await query(`
      SELECT 
        COALESCE(SUM(COALESCE(cash_collected, GREATEST(0, total - COALESCE(advance_payment, 0)))), 0) AS total_ventas,
        COALESCE(SUM(CASE WHEN LOWER(payment_method) LIKE '%efectivo%' THEN COALESCE(cash_collected, GREATEST(0, total - COALESCE(advance_payment, 0))) ELSE 0 END), 0) AS ventas_efectivo,
        COALESCE(SUM(CASE WHEN LOWER(payment_method) LIKE '%transf%' OR LOWER(payment_method) LIKE '%banco%' OR LOWER(payment_method) LIKE '%mp%' OR LOWER(payment_method) LIKE '%mercado%' THEN COALESCE(cash_collected, GREATEST(0, total - COALESCE(advance_payment, 0))) ELSE 0 END), 0) AS ventas_transferencia,
        COALESCE(SUM(CASE WHEN LOWER(payment_method) LIKE '%tarjet%' OR LOWER(payment_method) LIKE '%debito%' OR LOWER(payment_method) LIKE '%credito%' THEN COALESCE(cash_collected, GREATEST(0, total - COALESCE(advance_payment, 0))) ELSE 0 END), 0) AS ventas_tarjeta,
        COUNT(*) AS count_ventas
      FROM sales
      WHERE COALESCE(is_budget, FALSE) = FALSE
        AND LOWER(COALESCE(document_type, 'ticket_x')) <> 'presupuesto'
        AND EXTRACT(MONTH FROM created_at) = $1 AND EXTRACT(YEAR FROM created_at) = $2;
    `, [month, year]);
    const salesRow = salesRes.rows[0] || {};
    const salesTotal = parseFloat(salesRow.total_ventas || 0);
    const salesCash = parseFloat(salesRow.ventas_efectivo || 0);
    const salesBank = parseFloat(salesRow.ventas_transferencia || 0);
    const salesCard = parseFloat(salesRow.ventas_tarjeta || 0);

    // 2. Pagos de órdenes de taller del mes (evitando duplicar cobros ya asentados en sales para la misma orden)
    const salesOrderRefsRes = await query(`
      SELECT order_ref, ticket_number, document_type, total, cash_collected, items::text AS items_text
      FROM sales
      WHERE COALESCE(is_budget, FALSE) = FALSE
        AND LOWER(COALESCE(document_type, 'ticket_x')) <> 'presupuesto'
        AND EXTRACT(MONTH FROM created_at) = $1 AND EXTRACT(YEAR FROM created_at) = $2;
    `, [month, year]);

    const salesRowsForMonth = salesOrderRefsRes.rows || [];

    const ordersRes = await query(`
      SELECT id, order_number, payments, created_at, updated_at
      FROM repair_orders
      WHERE payments IS NOT NULL AND jsonb_array_length(payments) > 0;
    `);

    let repairsTotal = 0;
    let repairsCash = 0;
    let repairsBank = 0;
    let repairsCard = 0;
    let repairsCount = 0;

    for (const ord of (ordersRes.rows || [])) {
      const ordNum = String(ord.order_number || '').trim();
      const pList = Array.isArray(ord.payments) ? ord.payments : [];
      for (const p of pList) {
        if (!p || !p.amount) continue;
        const pDate = p.timestamp ? new Date(p.timestamp) : (p.date ? new Date(p.date) : (ord.created_at ? new Date(ord.created_at) : null));
        if (!pDate || isNaN(pDate.getTime())) continue;

        if ((pDate.getMonth() + 1) === month && pDate.getFullYear() === year) {
          const amt = parseFloat(p.amount || 0);

          // Evitar duplicación: si esta orden ya tiene un registro en sales este mes que cubre este cobro, no volver a sumarlo
          const alreadyInSales = ordNum && salesRowsForMonth.some(sr => {
            const matchesOrder = (sr.order_ref && String(sr.order_ref).trim() === ordNum) ||
              (sr.items_text && sr.items_text.includes(`Orden ${ordNum}`));
            if (!matchesOrder) return false;
            if (p.type === 'saldo_final') return true;
            const srCash = parseFloat(sr.cash_collected ?? sr.total ?? 0);
            return Math.abs(srCash - amt) < 1;
          });
          if (alreadyInSales) continue;

          const method = String(p.method || '').toLowerCase();
          repairsTotal += amt;
          repairsCount++;

          if (method.includes('efectivo') || method === 'cash') {
            repairsCash += amt;
          } else if (method.includes('transf') || method.includes('banco') || method.includes('mp') || method.includes('mercado')) {
            repairsBank += amt;
          } else if (method.includes('tarjet') || method.includes('debito') || method.includes('credito')) {
            repairsCard += amt;
          } else {
            repairsCash += amt;
          }
        }
      }
    }

    // 3. Gastos del mes y desglose
    const gastosRes = await query(`
      SELECT 
        COALESCE(SUM(monto), 0) AS total_gastos,
        COALESCE(SUM(CASE WHEN LOWER(metodo_pago) LIKE '%efectivo%' THEN monto ELSE 0 END), 0) AS gastos_efectivo,
        COALESCE(SUM(CASE WHEN LOWER(metodo_pago) LIKE '%transf%' OR LOWER(metodo_pago) LIKE '%banco%' OR LOWER(metodo_pago) LIKE '%mp%' OR LOWER(metodo_pago) LIKE '%mercado%' THEN monto ELSE 0 END), 0) AS gastos_transferencia,
        COALESCE(SUM(CASE WHEN LOWER(metodo_pago) LIKE '%tarjet%' OR LOWER(metodo_pago) LIKE '%debito%' OR LOWER(metodo_pago) LIKE '%credito%' THEN monto ELSE 0 END), 0) AS gastos_tarjeta,
        COUNT(*) AS count_gastos
      FROM gastos
      WHERE EXTRACT(MONTH FROM fecha) = $1 AND EXTRACT(YEAR FROM fecha) = $2;
    `, [month, year]);
    const gastosRow = gastosRes.rows[0] || {};
    const gastosTotal = parseFloat(gastosRow.total_gastos || 0);
    const gastosCash = parseFloat(gastosRow.gastos_efectivo || 0);
    const gastosBank = parseFloat(gastosRow.gastos_transferencia || 0);
    const gastosCard = parseFloat(gastosRow.gastos_tarjeta || 0);

    // 4. Gastos por categoría
    const catRes = await query(`
      SELECT 
        categoria,
        COALESCE(SUM(monto), 0) AS total,
        COUNT(*) AS count
      FROM gastos
      WHERE EXTRACT(MONTH FROM fecha) = $1 AND EXTRACT(YEAR FROM fecha) = $2
      GROUP BY categoria
      ORDER BY total DESC;
    `, [month, year]);

    const byCategory = catRes.rows.map(r => ({
      categoria: r.categoria,
      total: parseFloat(r.total || 0),
      count: parseInt(r.count || 0, 10),
      percentage: gastosTotal > 0 ? ((parseFloat(r.total || 0) / gastosTotal) * 100).toFixed(1) : 0
    }));

    // Cálculos consolidados finales
    const totalIncome = salesTotal + repairsTotal;
    const netBalance = totalIncome - gastosTotal;
    const cashOnHand = (salesCash + repairsCash) - gastosCash;
    const bankBalance = (salesBank + repairsBank) - gastosBank;

    res.json({
      success: true,
      period: { month, year },
      income: {
        total: totalIncome,
        sales: salesTotal,
        repairs: repairsTotal,
        cash: salesCash + repairsCash,
        bank: salesBank + repairsBank,
        card: salesCard + repairsCard,
        salesCount: parseInt(salesRow.count_ventas || 0, 10),
        repairsCount
      },
      expenses: {
        total: gastosTotal,
        cash: gastosCash,
        bank: gastosBank,
        card: gastosCard,
        count: parseInt(gastosRow.count_gastos || 0, 10),
        byCategory
      },
      netBalance,
      cashBreakdown: {
        cashOnHand,
        incomeCash: salesCash + repairsCash,
        expenseCash: gastosCash,
        bankBalance,
        incomeBank: salesBank + repairsBank,
        expenseBank: gastosBank,
        cardBalance: (salesCard + repairsCard) - gastosCard
      }
    });
  } catch (error) {
    console.error('❌ Error al calcular balance mensual:', error);
    res.status(500).json({ error: 'Error al calcular balance mensual', details: error.message });
  }
});

// Endpoint para auto-inicializar o verificar esquema en Railway
app.get('/api/db/init', requireAdmin, async (req, res) => {
  const result = await initDatabaseSchema();
  res.json({
    message: 'Inicialización de esquema solicitada',
    ...result
  });
});

// ==========================================
// 6. ENDPOINTS DE CONFIGURACIONES & BACKUP
// ==========================================

const PUBLIC_SETTING_KEYS = new Set(['models', 'issues', 'pricing_rules', 'iphone_configs']);

// Obtener configuración (modelos, fallas/precios, márgenes, configs de iphone)
app.get('/api/settings/:key', optionalAuth, async (req, res) => {
  const { key } = req.params;
  if (!PUBLIC_SETTING_KEYS.has(key) && req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Acceso restringido a Administrador.' });
  }
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  if (key === 'internal_jwt_secret') {
    return res.status(403).json({ success: false, error: 'Clave reservada del sistema.' });
  }
  try {
    const result = await query('SELECT value, updated_at FROM app_settings WHERE key = $1 LIMIT 1', [key]);
    if (result.rowCount === 0) {
      return res.json({ success: true, key, data: null });
    }
    res.json({
      success: true,
      key,
      data: result.rows[0].value,
      updatedAt: result.rows[0].updated_at
    });
  } catch (error) {
    console.error(`❌ Error al obtener setting ${key}:`, error);
    res.status(500).json({ error: 'Error al consultar configuración' });
  }
});

// Guardar o actualizar configuración en PostgreSQL
app.post('/api/settings/:key', requireAdmin, async (req, res) => {
  const { key } = req.params;
  const { value } = req.body;
  const dbConnected = await isDbConnected();

  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible' });
  }

  if (key === 'internal_jwt_secret') {
    return res.status(403).json({ success: false, error: 'Clave reservada del sistema.' });
  }
  if (value === undefined) {
    return res.status(400).json({ error: 'Se requiere el campo value en el cuerpo de la solicitud' });
  }

  try {
    const upsertSql = `
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ($1, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (key) 
      DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
      RETURNING *;
    `;
    const result = await query(upsertSql, [key, JSON.stringify(value)]);
    res.json({
      success: true,
      message: `Configuración '${key}' respaldada exitosamente en PostgreSQL`,
      key,
      data: result.rows[0].value,
      updatedAt: result.rows[0].updated_at
    });
  } catch (error) {
    console.error(`❌ Error al guardar setting ${key}:`, error);
    res.status(500).json({ error: 'Error al respaldar configuración en base de datos' });
  }
});

// Generar backup completo de todo el sistema (Órdenes, Inventario, Ventas, Modelos, Precios)
app.get('/api/backup', requireAdmin, async (req, res) => {
  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ error: 'Base de datos no disponible para generar backup' });
  }

  try {
    const ordersRes = await query('SELECT * FROM repair_orders ORDER BY id ASC');
    const inventoryRes = await query('SELECT * FROM inventory ORDER BY id ASC');
    const salesRes = await query('SELECT * FROM sales ORDER BY id ASC');
    const settingsRes = await query('SELECT * FROM app_settings ORDER BY key ASC');

    const settingsMap = {};
    settingsRes.rows.forEach(r => {
      if (r.key === 'google_ads_credentials' || r.key === 'internal_jwt_secret') return; // Nunca exportar secretos en backup
      if (r.key === 'business_config' && r.value && typeof r.value === 'object') {
        const sanitized = { ...r.value };
        if (sanitized.afip) {
          sanitized.afip = {
            ...sanitized.afip,
            hasClaveFiscalPassword: Boolean(sanitized.afip.claveFiscalPassword),
            claveFiscalPassword: ''
          };
        }
        settingsMap[r.key] = sanitized;
        return;
      }
      settingsMap[r.key] = r.value;
    });

    const backupSnapshot = {
      system: 'montec.ar Taller & POS',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      location: 'Montes Carballo 943, Mar del Plata',
      counts: {
        orders: ordersRes.rowCount,
        inventory: inventoryRes.rowCount,
        sales: salesRes.rowCount,
        settingsKeys: settingsRes.rowCount
      },
      data: {
        repairOrders: ordersRes.rows.map(mapDbOrderToFrontend),
        inventory: inventoryRes.rows.map(mapDbProductToFrontend),
        sales: salesRes.rows,
        settings: settingsMap
      }
    };

    res.json({ success: true, backup: backupSnapshot });
  } catch (error) {
    console.error('❌ Error al generar backup:', error);
    res.status(500).json({ error: 'Error al generar snapshot de backup' });
  }
});

// ==============================================================
// CONFIGURACIÓN DE NEGOCIO & DATOS FISCALES ARCA (AFIP)
// ==============================================================
const DEFAULT_BUSINESS_CONFIG = {
  business: {
    fantasyName: 'MONTEC',
    legalName: 'MONTEC SERVICIO TÉCNICO',
    cuit: '',
    iibb: '',
    ivaCondition: 'Monotributo',
    startActivityDate: '',
    address: 'Montes Carballo 943',
    city: 'Mar del Plata',
    state: 'Buenos Aires',
    zipCode: '7600',
    country: 'Argentina'
  },
  contact: {
    supportPhone: '+54 9 223 544-4991',
    technicalWhatsapp: '+54 9 223 544-4991',
    quotationWhatsapp: '+54 9 223 544-4991',
    contactEmail: 'consultas@montec.ar',
    billingEmail: 'facturacion@montec.ar',
    website: 'https://montec.ar'
  },
  hours: {
    weekdaysLabel: 'Lunes a Viernes',
    weekdaysTime: '09:30 a 19:00 hs',
    saturdayLabel: 'Sábados',
    saturdayTime: '10:00 a 14:00 hs',
    holidaysText: 'Domingos y Feriados: Guardia WhatsApp',
    summaryShort: 'Lun a Vie 09:30 a 19:00 | Sáb 10:00 a 14:00'
  },
  afip: {
    status: 'inactive', // 'active' | 'inactive' | 'pending'
    certificateExpiration: '',
    environment: 'homologacion', // 'homologacion' | 'produccion'
    cuit: '',
    puntoVenta: 1,
    tipoComprobanteDefault: '11',
    claveFiscalCuit: '',
    claveFiscalPassword: '',
    lastTested: null
  },
  whatsappTemplates: {
    quotationWeb: '¡Hola {local}! Estuve cotizando en la web la reparación de mi {equipo} ({falla}):\n\n📱 *Equipo:* {equipo}\n🛠️ *Falla:* {falla}{detalles_repuesto}\n💰 *Presupuesto estimativo web:* {precio}\n⏱️ *Tiempo estimado de trabajo:* {tiempo}\n🛡️ *Garantía:* {garantia}\n\nQuisiera consultar disponibilidad o coordinar un turno para llevarlo al local de {direccion}.',
    orderReceived: '¡Hola {cliente}! 👋 Te contactamos de *{local}*.\n\n📋 *ORDEN DE REPARACIÓN:* {orden}\n📱 *Equipo:* {equipo}\n🛠️ *Trabajo a realizar:* {falla}\n💰 *Total Acordado:* {total}\n💵 *Seña Recibida:* {sena}\n⚖️ *Saldo al Retirar:* {saldo}\n⏱️ *Plazo estimado:* {fecha_entrega}\n📍 *Taller:* {direccion}, {ciudad}\n🛡️ *Garantía:* {garantia}\n\nTe avisaremos por este medio cuando tu equipo esté en mesa de trabajo o listo para retirar. ¡Gracias por confiar en {local}!',
    orderReady: '¡Hola {cliente}! 🎉 Te informamos desde *{local}* que tu equipo *{equipo}* (Orden *{orden}*) ya está *REPARADO* y listo para retirar en nuestro local de {direccion}.\n\n⚖️ *Saldo restante a abonar:* {saldo}\n📍 *Dirección:* {direccion}, {ciudad}\n⏱️ *Horarios:* {horarios}\n\n¡Te esperamos para entregártelo probado y con su garantía escrita!',
    orderWaitingAuth: '¡Hola {cliente}! 👋 Te contactamos de *{local}* por tu equipo *{equipo}* (Orden *{orden}*).\n\n🔬 *Diagnóstico técnico realizado:* {informe_tecnico}\n💰 *Presupuesto total estimado:* {total}\n\n¿Nos confirmás si estás de acuerdo para comenzar la reparación?',
    orderWaitingPart: '¡Hola {cliente}! Te avisamos desde *{local}* que tu equipo *{equipo}* (Orden *{orden}*) se encuentra a la espera del ingreso del repuesto correspondiente desde el distribuidor para continuar con la reparación.\n\nApenas ingrese la pieza a mesa de trabajo te mantendremos informado. ¡Muchas gracias por tu paciencia!',
    orderInProgress: '¡Hola {cliente}! Te avisamos de *{local}* que tu equipo *{equipo}* (Orden *{orden}*) ha ingresado a *mesa de trabajo* y nuestro técnico ya está trabajando en su reparación. Te notificaremos apenas esté listo.',
    orderNoRepair: '¡Hola {cliente}! Te contactamos de *{local}* respecto a tu equipo *{equipo}* (Orden *{orden}*).\n\nTe informamos que el equipo ya está disponible para retirar en nuestro local de {direccion}.\n📋 *Informe:* {informe_tecnico}\n📍 *Retiro:* {direccion}, {ciudad} ({horarios}).',
    orderDelivered: '¡Hola {cliente}! Te agradecemos por confiar en *{local}* para la reparación de tu *{equipo}* (Orden *{orden}*).\n\n🛡️ *Garantía escrita activa:* {garantia}.\nCualquier consulta estamos a tu entera disposición. ¡Que disfrutes tu equipo!'
  }
};

// Helper para sanitizar business_config antes de enviarlo al cliente
function sanitizeBusinessConfigForResponse(cfg, isAuthenticated) {
  const base = cfg || DEFAULT_BUSINESS_CONFIG;
  if (!isAuthenticated) {
    return {
      business: {
        fantasyName: base.business?.fantasyName,
        address: base.business?.address,
        city: base.business?.city,
        state: base.business?.state,
        zipCode: base.business?.zipCode,
        country: base.business?.country
      },
      contact: base.contact,
      hours: base.hours || DEFAULT_BUSINESS_CONFIG.hours,
      whatsappTemplates: {
        quotationWeb: base.whatsappTemplates?.quotationWeb
      }
    };
  }
  return {
    ...base,
    hours: {
      ...DEFAULT_BUSINESS_CONFIG.hours,
      ...(base.hours || {})
    },
    afip: {
      ...(base.afip || {}),
      hasClaveFiscalPassword: Boolean(base.afip?.claveFiscalPassword),
      claveFiscalPassword: '', // Nunca exponer la Clave Fiscal en respuestas HTTP
      hasCertificate: Boolean(base.afip?.certPemEncrypted || process.env.ARCA_CERT_PEM),
      hasPrivateKey: Boolean(base.afip?.keyPemEncrypted || process.env.ARCA_KEY_PEM),
      hasEnvCertificates: Boolean(process.env.ARCA_CERT_PEM && process.env.ARCA_KEY_PEM),
      certPemEncrypted: undefined,
      keyPemEncrypted: undefined
    }
  };
}

// GET /api/business-config
app.get('/api/business-config', optionalAuth, async (req, res) => {
  const isAuthenticated = Boolean(req.user);
  try {
    const dbConnected = await isDbConnected();
    if (!dbConnected) {
      return res.json({ success: true, config: sanitizeBusinessConfigForResponse(DEFAULT_BUSINESS_CONFIG, isAuthenticated), fromFallback: true });
    }

    const result = await query("SELECT value FROM app_settings WHERE key = 'business_config'");
    if (result.rowCount > 0 && result.rows[0].value) {
      const val = result.rows[0].value;
      const merged = {
        business: {
          ...DEFAULT_BUSINESS_CONFIG.business,
          ...(val.business || {})
        },
        contact: {
          ...DEFAULT_BUSINESS_CONFIG.contact,
          ...(val.contact || {})
        },
        hours: {
          ...DEFAULT_BUSINESS_CONFIG.hours,
          ...(val.hours || {})
        },
        afip: {
          ...DEFAULT_BUSINESS_CONFIG.afip,
          ...(val.afip || {})
        },
        whatsappTemplates: {
          ...DEFAULT_BUSINESS_CONFIG.whatsappTemplates,
          ...(val.whatsappTemplates || {})
        }
      };
      return res.json({ success: true, config: sanitizeBusinessConfigForResponse(merged, isAuthenticated) });
    }

    res.json({ success: true, config: sanitizeBusinessConfigForResponse(DEFAULT_BUSINESS_CONFIG, isAuthenticated) });
  } catch (error) {
    console.error('❌ Error al obtener business-config:', error);
    res.json({ success: true, config: sanitizeBusinessConfigForResponse(DEFAULT_BUSINESS_CONFIG, isAuthenticated) });
  }
});

// POST /api/business-config
app.post('/api/business-config', requireAdmin, async (req, res) => {
  try {
    const raw = req.body?.config || req.body || {};
    const dbConnected = await isDbConnected();

    let existingAfipPass = '';
    let existingCertEnc = '';
    let existingKeyEnc = '';
    let existingCertCn = '';
    if (dbConnected) {
      const prevRes = await query("SELECT value FROM app_settings WHERE key = 'business_config'");
      const prevAfip = prevRes.rows[0]?.value?.afip || {};
      existingAfipPass = prevAfip.claveFiscalPassword || '';
      existingCertEnc = prevAfip.certPemEncrypted || '';
      existingKeyEnc = prevAfip.keyPemEncrypted || '';
      existingCertCn = prevAfip.certificateCommonName || '';
    }

    const incomingPass = raw.afip?.claveFiscalPassword ? String(raw.afip.claveFiscalPassword).trim() : '';
    const finalEncryptedPass = incomingPass ? encryptSecret(incomingPass) : existingAfipPass;

    const cleanAfipInput = { ...(raw.afip || {}) };
    delete cleanAfipInput.certPemEncrypted;
    delete cleanAfipInput.keyPemEncrypted;
    delete cleanAfipInput.hasCertificate;
    delete cleanAfipInput.hasPrivateKey;
    delete cleanAfipInput.hasEnvCertificates;
    delete cleanAfipInput.hasClaveFiscalPassword;

    const configToSave = {
      business: {
        ...DEFAULT_BUSINESS_CONFIG.business,
        ...(raw.business || {})
      },
      contact: {
        ...DEFAULT_BUSINESS_CONFIG.contact,
        ...(raw.contact || {})
      },
      hours: {
        ...DEFAULT_BUSINESS_CONFIG.hours,
        ...(raw.hours || {})
      },
      afip: {
        ...DEFAULT_BUSINESS_CONFIG.afip,
        ...cleanAfipInput,
        claveFiscalPassword: finalEncryptedPass,
        certPemEncrypted: existingCertEnc,
        keyPemEncrypted: existingKeyEnc,
        certificateCommonName: cleanAfipInput.certificateCommonName || existingCertCn
      },
      whatsappTemplates: {
        ...DEFAULT_BUSINESS_CONFIG.whatsappTemplates,
        ...(raw.whatsappTemplates || {})
      },
      updatedAt: new Date().toISOString()
    };

    if (dbConnected) {
      await query(
        `INSERT INTO app_settings (key, value, updated_at) 
         VALUES ('business_config', $1, CURRENT_TIMESTAMP) 
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(configToSave)]
      );
    }

    res.json({ success: true, config: sanitizeBusinessConfigForResponse(configToSave, true) });
  } catch (error) {
    console.error('❌ Error al guardar business-config:', error);
    res.status(500).json({ success: false, error: 'Error al guardar configuración del negocio' });
  }
});

// ============================================================================
// INTEGRACIÓN REAL ARCA / AFIP (WSAA + WSFEv1 con Certificado .crt + .key)
// ============================================================================

async function loadArcaConfigAndCredentials() {
  let fullConfig = DEFAULT_BUSINESS_CONFIG;
  if (await isDbConnected()) {
    const res = await query("SELECT value FROM app_settings WHERE key = 'business_config'");
    if (res.rowCount > 0 && res.rows[0].value) {
      const val = res.rows[0].value;
      fullConfig = {
        business: { ...DEFAULT_BUSINESS_CONFIG.business, ...(val.business || {}) },
        contact: { ...DEFAULT_BUSINESS_CONFIG.contact, ...(val.contact || {}) },
        hours: { ...DEFAULT_BUSINESS_CONFIG.hours, ...(val.hours || {}) },
        afip: { ...DEFAULT_BUSINESS_CONFIG.afip, ...(val.afip || {}) },
        whatsappTemplates: { ...DEFAULT_BUSINESS_CONFIG.whatsappTemplates, ...(val.whatsappTemplates || {}) }
      };
    }
  }

  const afip = fullConfig.afip || {};
  const business = fullConfig.business || {};
  const certPem = afip.certPemEncrypted
    ? decryptSecret(afip.certPemEncrypted)
    : String(process.env.ARCA_CERT_PEM || '').replace(/\\n/g, '\n');
  const keyPem = afip.keyPemEncrypted
    ? decryptSecret(afip.keyPemEncrypted)
    : String(process.env.ARCA_KEY_PEM || '').replace(/\\n/g, '\n');

  const cuit = String(business.cuit || afip.cuit || process.env.ARCA_CUIT || '').replace(/[^0-9]/g, '');
  const puntoVenta = parseInt(afip.puntoVenta || process.env.ARCA_PUNTO_VENTA || 1, 10) || 1;
  const environment = (afip.environment || process.env.ARCA_ENV || 'homologacion') === 'produccion'
    ? 'produccion'
    : 'homologacion';

  return { fullConfig, certPem, keyPem, cuit, puntoVenta, environment };
}

// POST /api/afip/generate-csr (Genera clave privada RSA 2048 cifrada en DB + CSR listo para subir a ARCA)
app.post('/api/afip/generate-csr', requireAdmin, async (req, res) => {
  try {
    const { cuit, organizationName, commonName } = req.body || {};
    const { fullConfig } = await loadArcaConfigAndCredentials();
    const targetCuit = String(cuit || fullConfig.business?.cuit || fullConfig.afip?.cuit || '').replace(/[^0-9]/g, '');

    if (targetCuit.length !== 11) {
      return res.status(400).json({
        success: false,
        error: 'Ingresá un CUIT válido de 11 dígitos antes de generar el pedido de certificado (CSR).'
      });
    }

    const org = organizationName || fullConfig.business?.legalName || fullConfig.business?.fantasyName || 'MONTEC';
    const cn = commonName || `montec-wsfe-${targetCuit}`;
    const { privateKeyPem, csrPem } = arcaService.generateKeyAndCsr({
      cuit: targetCuit,
      organizationName: org,
      commonName: cn
    });

    if (await isDbConnected()) {
      fullConfig.afip = {
        ...(fullConfig.afip || {}),
        cuit: targetCuit,
        keyPemEncrypted: encryptSecret(privateKeyPem),
        certificateCommonName: cn,
        updatedAt: new Date().toISOString()
      };
      await query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('business_config', $1, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(fullConfig)]
      );
    }

    res.json({
      success: true,
      cuit: targetCuit,
      commonName: cn,
      csrPem,
      message: 'CSR generado con éxito. La clave privada quedó guardada cifrada en PostgreSQL. Subí este CSR en ARCA para obtener tu archivo .crt.'
    });
  } catch (error) {
    console.error('❌ Error generando CSR ARCA:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/afip/upload-certificate (Valida y guarda .crt y .key cifrados en PostgreSQL)
app.post('/api/afip/upload-certificate', requireAdmin, async (req, res) => {
  try {
    const { certPem, keyPem, cuit, puntoVenta, environment } = req.body || {};
    const { fullConfig, keyPem: existingKeyPem } = await loadArcaConfigAndCredentials();

    const finalCertPem = String(certPem || '').trim();
    const finalKeyPem = String(keyPem || '').trim() || existingKeyPem;

    if (!finalCertPem) {
      return res.status(400).json({ success: false, error: 'Debés pegar o subir el contenido del certificado (.crt) emitido por ARCA.' });
    }
    if (!finalKeyPem) {
      return res.status(400).json({ success: false, error: 'Falta la clave privada (.key). Generá primero un CSR desde acá o subí tu archivo .key.' });
    }

    const validation = arcaService.validateCertificateAndKey(finalCertPem, finalKeyPem);
    if (validation.isExpired) {
      return res.status(400).json({
        success: false,
        error: `El certificado cargado venció el ${validation.expirationFormatted}. Generá uno nuevo en ARCA.`
      });
    }

    const cleanCuit = String(cuit || validation.cuitFromCert || fullConfig.business?.cuit || fullConfig.afip?.cuit || '').replace(/[^0-9]/g, '');
    if (cleanCuit.length !== 11) {
      return res.status(400).json({ success: false, error: 'El CUIT emisor debe tener exactamente 11 dígitos numéricos.' });
    }

    const finalPtoVta = Math.max(1, parseInt(puntoVenta || fullConfig.afip?.puntoVenta || 1, 10) || 1);
    const finalEnv = (environment || fullConfig.afip?.environment || 'homologacion') === 'produccion'
      ? 'produccion'
      : 'homologacion';

    fullConfig.business = {
      ...(fullConfig.business || {}),
      cuit: fullConfig.business?.cuit || cleanCuit
    };
    fullConfig.afip = {
      ...(fullConfig.afip || {}),
      status: 'active',
      cuit: cleanCuit,
      puntoVenta: finalPtoVta,
      environment: finalEnv,
      certificateExpiration: validation.expirationFormatted,
      certificateCommonName: validation.commonName || '',
      certPemEncrypted: encryptSecret(finalCertPem),
      keyPemEncrypted: encryptSecret(finalKeyPem),
      lastTested: new Date().toISOString()
    };

    if (await isDbConnected()) {
      await query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('business_config', $1, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(fullConfig)]
      );
    }

    res.json({
      success: true,
      status: 'active',
      environment: finalEnv,
      cuit: cleanCuit,
      puntoVenta: finalPtoVta,
      certificateExpiration: validation.expirationFormatted,
      commonName: validation.commonName,
      message: `✅ Certificado digital validado y guardado cifrado (vence el ${validation.expirationFormatted}). Ahora ejecutá "Probar conexión ARCA" para verificar WSAA y WSFEv1.`,
      config: sanitizeBusinessConfigForResponse(fullConfig, true)
    });
  } catch (error) {
    console.error('❌ Error guardando certificado ARCA:', error);
    res.status(400).json({ success: false, error: error.message });
  }
});

// POST /api/afip/deactivate (Desactivar facturación electrónica)
app.post('/api/afip/deactivate', requireAdmin, async (req, res) => {
  try {
    const { clearCertificates = false } = req.body || {};
    const updatePayload = {
      status: 'inactive',
      claveFiscalPassword: '',
      lastTested: new Date().toISOString()
    };
    if (clearCertificates) {
      updatePayload.certPemEncrypted = '';
      updatePayload.keyPemEncrypted = '';
      updatePayload.certificateExpiration = '';
    }

    if (await isDbConnected()) {
      const currentRes = await query("SELECT value FROM app_settings WHERE key = 'business_config'");
      let fullConfig = DEFAULT_BUSINESS_CONFIG;
      if (currentRes.rowCount > 0 && currentRes.rows[0].value) {
        fullConfig = { ...fullConfig, ...currentRes.rows[0].value };
      }
      fullConfig.afip = {
        ...(fullConfig.afip || {}),
        ...updatePayload
      };
      await query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('business_config', $1, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(fullConfig)]
      );
    }

    res.json({ success: true, status: 'inactive', message: 'Facturación Electrónica desactivada correctamente.' });
  } catch (error) {
    console.error('❌ Error al desactivar AFIP:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/afip/test-connection (Prueba REAL contra ARCA WSAA + WSFEv1)
app.post('/api/afip/test-connection', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const { certPem, keyPem, cuit: storedCuit, puntoVenta: storedPto, environment: storedEnv } = await loadArcaConfigAndCredentials();
    const env = (b.environment || storedEnv || 'homologacion') === 'produccion' ? 'produccion' : 'homologacion';
    const testCuit = String(b.cuit || storedCuit || '').replace(/[^0-9]/g, '');
    const puntoVenta = Math.max(1, parseInt(b.puntoVenta || storedPto || 1, 10) || 1);

    // 1. Ping real a servidores ARCA (FEDummy)
    const serverStatus = await arcaService.checkServerStatus(env);

    if (testCuit.length !== 11) {
      return res.json({
        success: false,
        ready: false,
        environment: env,
        serverStatus,
        message: 'Servidores ARCA responden OK, pero falta configurar un CUIT válido de 11 dígitos.'
      });
    }

    if (!certPem || !keyPem) {
      return res.json({
        success: false,
        ready: false,
        environment: env,
        serverStatus,
        message: 'Servidores ARCA responden OK, pero falta cargar el certificado (.crt) y la clave privada (.key).'
      });
    }

    // 2. Autenticación real WSAA (LoginCms)
    const ta = await arcaService.getAccessTicket({
      certPem,
      keyPem,
      cuit: testCuit,
      environment: env
    });

    // 3. Consultar puntos de venta habilitados y último comprobante
    let puntosVenta = [];
    try {
      const pvRes = await arcaService.getPuntosVenta({ certPem, keyPem, cuit: testCuit, environment: env });
      puntosVenta = pvRes.puntosVenta || [];
    } catch (pvErr) {
      console.warn('⚠️ FEParamGetPtosVenta aviso:', pvErr.message);
    }

    let ultimoComprobante = null;
    try {
      const cbteTipoTest = parseInt(b.cbteTipo || 11, 10) || 11;
      const lastNro = await arcaService.getUltimoAutorizado({
        certPem,
        keyPem,
        cuit: testCuit,
        environment: env,
        puntoVenta,
        cbteTipo: cbteTipoTest
      });
      ultimoComprobante = { cbteTipo: cbteTipoTest, puntoVenta, ultimoNro: lastNro };
    } catch (ultErr) {
      ultimoComprobante = { error: ultErr.message };
    }

    res.json({
      success: true,
      ready: true,
      status: 'connected',
      environment: env,
      cuit: testCuit,
      puntoVenta,
      serverStatus,
      taExpiration: ta.expirationTime,
      puntosVenta,
      ultimoComprobante,
      message: `✅ Conexión REAL exitosa con ARCA (${env.toUpperCase()}). WSAA autenticado y WSFEv1 operativo.`,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error en test real de conexión ARCA:', error.message);
    res.status(400).json({
      success: false,
      ready: false,
      error: error.message,
      message: error.message
    });
  }
});

// POST /api/afip/emit (Emisión REAL de Factura A/B/C en ARCA + guardado atómico en PostgreSQL)
app.post('/api/afip/emit', requireAuth, async (req, res) => {
  const {
    clientRequestId,
    documentType = 'factura_c',
    items = [],
    subtotal = 0,
    discount = 0,
    total = 0,
    paymentMethod = 'Efectivo',
    customer = {},
    seller = 'Mostrador Montec',
    advancePayment = 0,
    cashCollected = undefined,
    orderRef = null,
    notes = '',
    puntoVenta: requestedPtoVta
  } = req.body || {};

  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ success: false, error: 'Base de datos PostgreSQL no disponible. No se puede emitir factura fiscal sin persistencia.' });
  }

  try {
    // 1. Idempotencia estricta ANTES de llamar a ARCA (evita pedir 2 CAEs por doble clic o reintento)
    const cleanReqId = clientRequestId ? String(clientRequestId).trim().slice(0, 80) : null;
    if (cleanReqId) {
      const existing = await query('SELECT * FROM sales WHERE client_request_id = $1 LIMIT 1', [cleanReqId]);
      if (existing.rowCount > 0) {
        return res.status(200).json({
          success: true,
          idempotent: true,
          message: 'Comprobante ya emitido y registrado previamente',
          sale: mapSaleRow(existing.rows[0])
        });
      }
    }

    const normalizedDocType = normalizeDocumentType(documentType);
    if (!['factura_a', 'factura_b', 'factura_c'].includes(normalizedDocType)) {
      return res.status(400).json({
        success: false,
        error: `El endpoint ARCA solo emite Factura A, B o C (recibido: ${documentType}).`
      });
    }

    // 2. Cargar credenciales reales de ARCA
    const { fullConfig, certPem, keyPem, cuit, puntoVenta: configPtoVta, environment } = await loadArcaConfigAndCredentials();
    if (!certPem || !keyPem) {
      return res.status(400).json({
        success: false,
        error: 'ARCA no tiene certificado (.crt) y clave privada (.key) cargados. Configuralos en "Configuración ARCA & ARBA".'
      });
    }
    if (cuit.length !== 11) {
      return res.status(400).json({
        success: false,
        error: 'Falta configurar un CUIT emisor válido de 11 dígitos.'
      });
    }
    if (fullConfig.afip?.status !== 'active') {
      return res.status(400).json({
        success: false,
        error: 'La Facturación Electrónica ARCA se encuentra desactivada.'
      });
    }

    const finalPtoVta = parseInt(requestedPtoVta || configPtoVta || 1, 10) || 1;

    // 3. Solicitar CAE REAL a ARCA (WSAA + FECompUltimoAutorizado + FECAESolicitar)
    const arcaResult = await arcaService.emitirComprobante({
      certPem,
      keyPem,
      cuit,
      environment,
      puntoVenta: finalPtoVta,
      documentType: normalizedDocType,
      customer,
      items,
      total,
      subtotal,
      discountAmount: discount
    });

    // 4. Persistir venta en PostgreSQL con CAE, CAEFchVto y número oficial de ARCA
    const numericTotal = parseFloat(total || 0);
    const numericAdvance = parseFloat(advancePayment || 0);
    const numericCashCollected = (cashCollected !== undefined && cashCollected !== null)
      ? parseFloat(cashCollected)
      : Math.max(0, numericTotal - numericAdvance);

    const officialDocNumber = arcaResult.documentNumber; // ej. 00002-00000015
    const ticketNumber = `${normalizedDocType.toUpperCase().replace('FACTURA_', 'F')}-${officialDocNumber}`;

    const insertSaleSql = `
      INSERT INTO sales (
        client_request_id, ticket_number, document_type, document_number,
        cae, cae_vto, punto_venta, is_budget, advance_payment, cash_collected,
        order_ref, notes, items, subtotal, discount, total, payment_method, customer_data, seller
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *;
    `;

    const saleResult = await query(insertSaleSql, [
      cleanReqId,
      ticketNumber,
      normalizedDocType,
      officialDocNumber,
      arcaResult.cae,
      arcaResult.caeVto,
      finalPtoVta,
      numericAdvance,
      numericCashCollected,
      orderRef || null,
      notes || '',
      JSON.stringify(items || []),
      parseFloat(subtotal || numericTotal || 0),
      parseFloat(discount || 0),
      numericTotal,
      paymentMethod || 'Efectivo',
      JSON.stringify(customer || {}),
      seller || 'Mostrador Montec'
    ]);

    // 5. Descontar stock de productos vendidos
    if (Array.isArray(items)) {
      for (const item of items) {
        if (item.isService) continue;
        if (item.productId || item.id || item.sku) {
          const idCandidate = Number.isInteger(Number(item.productId || item.id))
            ? Number(item.productId || item.id)
            : null;
          await query(`
            UPDATE inventory
            SET stock = GREATEST(0, stock - $1), updated_at = CURRENT_TIMESTAMP
            WHERE ($2::int IS NOT NULL AND id = $2) OR ($3::text IS NOT NULL AND sku = $3)
          `, [Number(item.quantity) || 1, idCandidate, item.sku || null]);
        }
      }
    }

    const mappedSale = mapSaleRow(saleResult.rows[0]);
    console.log(`✅ [ARCA ${environment.toUpperCase()}] ${normalizedDocType.toUpperCase()} ${officialDocNumber} emitida | CAE: ${arcaResult.cae} (Vto: ${arcaResult.caeVto})`);

    res.status(201).json({
      success: true,
      message: `Comprobante autorizado por ARCA (${environment}). CAE: ${arcaResult.cae}`,
      sale: mappedSale,
      arca: arcaResult
    });
  } catch (error) {
    console.error('❌ Error emitiendo comprobante en ARCA:', error.message);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// POST /api/afip/credit-note (Emite Nota de Crédito A/B/C REAL en ARCA asociada a una factura emitida)
app.post('/api/afip/credit-note', requireAuth, async (req, res) => {
  const { saleId, reason = 'Anulación de comprobante', clientRequestId } = req.body || {};
  const dbConnected = await isDbConnected();
  if (!dbConnected) {
    return res.status(503).json({ success: false, error: 'Base de datos PostgreSQL no disponible.' });
  }

  try {
    // 1. Idempotencia
    const cleanReqId = clientRequestId ? String(clientRequestId).trim().slice(0, 80) : null;
    if (cleanReqId) {
      const existingNc = await query('SELECT * FROM sales WHERE client_request_id = $1 LIMIT 1', [cleanReqId]);
      if (existingNc.rowCount > 0) {
        return res.status(200).json({
          success: true,
          idempotent: true,
          sale: mapSaleRow(existingNc.rows[0])
        });
      }
    }

    if (!saleId) {
      return res.status(400).json({ success: false, error: 'Falta el ID de la factura original a anular.' });
    }

    // 2. Buscar factura original en PostgreSQL
    const origRes = await query(
      'SELECT * FROM sales WHERE CAST(id AS TEXT) = $1 OR ticket_number = $1 OR document_number = $1 LIMIT 1',
      [String(saleId)]
    );
    if (origRes.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Factura original no encontrada en la base de datos.' });
    }

    const orig = origRes.rows[0];
    const origType = normalizeDocumentType(orig.document_type);
    const ncTypeMap = {
      factura_a: { ncDocType: 'nota_credito_a', origAfipTipo: 1 },
      factura_b: { ncDocType: 'nota_credito_b', origAfipTipo: 6 },
      factura_c: { ncDocType: 'nota_credito_c', origAfipTipo: 11 }
    };
    const mapping = ncTypeMap[origType];
    if (!mapping) {
      return res.status(400).json({
        success: false,
        error: `Solo se puede emitir Nota de Crédito sobre Facturas A, B o C (este comprobante es "${origType}").`
      });
    }

    if (!orig.cae || String(orig.cae).replace(/[^0-9]/g, '').length < 14) {
      return res.status(400).json({
        success: false,
        error: 'Este comprobante no tiene CAE de ARCA. Solo las facturas autorizadas por ARCA requieren Nota de Crédito.'
      });
    }

    const origCustomer = orig.customer_data || {};
    if (origCustomer.creditNoteNumber) {
      return res.status(400).json({
        success: false,
        error: `Esta factura ya fue anulada previamente con la Nota de Crédito ${origCustomer.creditNoteNumber}.`
      });
    }

    // 3. Cargar credenciales reales ARCA
    const { fullConfig, certPem, keyPem, cuit, puntoVenta: configPtoVta, environment } = await loadArcaConfigAndCredentials();
    if (!certPem || !keyPem || cuit.length !== 11 || fullConfig.afip?.status !== 'active') {
      return res.status(400).json({
        success: false,
        error: 'ARCA no está activo o faltan certificados para emitir Nota de Crédito.'
      });
    }

    // Extraer punto de venta y número de comprobante originales
    const origDocStr = String(orig.document_number || orig.ticket_number || '');
    const origPtoVta = parseInt(orig.punto_venta || configPtoVta || 1, 10) || 1;
    const matchNum = origDocStr.match(/(\d+)$/);
    const origNro = matchNum ? parseInt(matchNum[1], 10) : 0;
    if (!origNro) {
      return res.status(400).json({ success: false, error: `No se pudo determinar el número de comprobante original (${origDocStr}).` });
    }

    const origDateObj = orig.created_at ? new Date(orig.created_at) : new Date();
    const origCbteFch = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(origDateObj).replace(/-/g, '');

    const absTotal = Math.abs(parseFloat(orig.total || 0));
    const absSubtotal = Math.abs(parseFloat(orig.subtotal || orig.total || 0));
    const absCash = Math.abs(parseFloat(orig.cash_collected ?? orig.total ?? 0));

    // 4. Emitir Nota de Crédito REAL en ARCA (con CbtesAsoc)
    const arcaResult = await arcaService.emitirComprobante({
      certPem,
      keyPem,
      cuit,
      environment,
      puntoVenta: origPtoVta,
      documentType: mapping.ncDocType,
      customer: origCustomer,
      items: Array.isArray(orig.items) ? orig.items : [],
      total: absTotal,
      subtotal: absSubtotal,
      discountAmount: Math.abs(parseFloat(orig.discount || 0)),
      associatedVoucher: {
        tipo: mapping.origAfipTipo,
        ptoVta: origPtoVta,
        nro: origNro,
        cbteFch: origCbteFch
      }
    });

    // 5. Registrar Nota de Crédito en sales con monto negativo (resta de Caja Diaria y Balance Mensual)
    const officialNcNumber = arcaResult.documentNumber;
    const ticketNumber = `NC-${mapping.ncDocType.slice(-1).toUpperCase()}-${officialNcNumber}`;
    const ncNotes = `Anulación de ${origType.toUpperCase().replace('_', ' ')} ${origDocStr} (CAE orig: ${orig.cae}). Motivo: ${String(reason || 'Anulación').trim()}`;

    const ncInsert = await query(
      `INSERT INTO sales (
        client_request_id, ticket_number, document_type, document_number,
        cae, cae_vto, punto_venta, is_budget, advance_payment, cash_collected,
        order_ref, notes, items, subtotal, discount, total, payment_method, customer_data, seller
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, 0, $8, $9, $10, $11, $12, 0, $13, $14, $15, $16)
      RETURNING *;`,
      [
        cleanReqId,
        ticketNumber,
        mapping.ncDocType,
        officialNcNumber,
        arcaResult.cae,
        arcaResult.caeVto,
        origPtoVta,
        -absCash,
        orig.order_ref || null,
        ncNotes,
        JSON.stringify(orig.items || []),
        -absSubtotal,
        -absTotal,
        orig.payment_method || 'Efectivo',
        JSON.stringify({ ...origCustomer, associatedVoucherNumber: origDocStr }),
        orig.seller || 'Administración Montec'
      ]
    );

    // 6. Marcar factura original como anulada con referencia a la Nota de Crédito
    const updatedOrigCustomer = {
      ...origCustomer,
      creditNoteNumber: officialNcNumber,
      creditNoteCae: arcaResult.cae,
      annulledAt: new Date().toISOString()
    };
    await query(
      'UPDATE sales SET customer_data = $1 WHERE id = $2',
      [JSON.stringify(updatedOrigCustomer), orig.id]
    );

    const mappedNc = mapSaleRow(ncInsert.rows[0]);
    console.log(`✅ [ARCA ${environment.toUpperCase()}] ${mapping.ncDocType.toUpperCase()} ${officialNcNumber} emitida (anula ${origDocStr}) | CAE: ${arcaResult.cae}`);

    res.status(201).json({
      success: true,
      message: `Nota de Crédito ${officialNcNumber} autorizada por ARCA (CAE: ${arcaResult.cae}).`,
      sale: mappedNc,
      originalSaleId: orig.id,
      arca: arcaResult
    });
  } catch (error) {
    console.error('❌ Error emitiendo Nota de Crédito ARCA:', error.message);
    res.status(400).json({ success: false, error: error.message });
  }
});

// Algoritmo oficial de Módulo 11 de AFIP para validación y cálculo de CUIL/CUIT
function calculateCuilMod11(dni, preferredGender = 'M') {
  const cleanDni = String(dni || '').replace(/[^0-9]/g, '').padStart(8, '0');
  if (cleanDni.length !== 8) return null;

  const prefix = preferredGender === 'F' ? '27' : (preferredGender === 'empresa' ? '30' : '20');
  const base = `${prefix}${cleanDni}`;
  const multipliers = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += parseInt(base[i], 10) * multipliers[i];
  }

  const mod = sum % 11;
  let verif = 11 - mod;
  if (verif === 11) verif = 0;
  else if (verif === 10) {
    if (prefix === '20') return calculateCuilMod11(dni, 'empresa');
    verif = 9;
  }

  return `${prefix}-${cleanDni}-${verif}`;
}

// GET /api/afip/padron/:doc (Consulta inteligente de Padrón y Clientes por DNI/CUIT)
app.get('/api/afip/padron/:doc', requireAuth, async (req, res) => {
  const { doc } = req.params;
  const cleanDoc = String(doc || '').replace(/[^0-9]/g, '');

  if (!cleanDoc || cleanDoc.length < 6) {
    return res.status(400).json({ success: false, error: 'Documento o CUIT inválido (mínimo 6 dígitos)' });
  }

  try {
    const dbConnected = await isDbConnected();

    // 1. Buscar en PostgreSQL si ya existe este cliente (en sales o repair_orders)
    if (dbConnected) {
      // Buscar en app_settings si fue guardado en padrón
      const cachedRes = await query("SELECT value FROM app_settings WHERE key = $1", [`client_${cleanDoc}`]);
      if (cachedRes.rowCount > 0 && cachedRes.rows[0].value) {
        return res.json({
          success: true,
          found: true,
          source: 'local_padron',
          client: cachedRes.rows[0].value
        });
      }

      // Buscar en repair_orders
      const orderQuery = `
        SELECT client_name, client_phone, client_data, updated_at
        FROM repair_orders
        WHERE (client_data->>'docNumber' = $1 OR client_phone = $1 OR client_data->>'cuit' = $1 OR regexp_replace(client_data->>'cuit', '[^0-9]', '', 'g') = $1)
        ORDER BY updated_at DESC LIMIT 1;
      `;
      const orderRes = await query(orderQuery, [cleanDoc]);

      if (orderRes.rowCount > 0) {
        const row = orderRes.rows[0];
        const cd = row.client_data || {};
        return res.json({
          success: true,
          found: true,
          source: 'local_orders',
          client: {
            name: row.client_name || cd.name || '',
            phone: row.client_phone || cd.phone || '',
            email: cd.email || '',
            address: cd.address || '',
            docType: cd.docType || (cleanDoc.length === 11 ? 'CUIT' : 'DNI'),
            docNumber: cd.docNumber || cleanDoc,
            cuit: cd.cuit || (cleanDoc.length === 11 ? cleanDoc : calculateCuilMod11(cleanDoc)),
            taxCondition: cd.taxCondition || (cleanDoc.length === 11 && (cleanDoc.startsWith('30') || cleanDoc.startsWith('33')) ? 'Responsable Inscripto' : 'Consumidor Final')
          }
        });
      }

      // Buscar en sales
      const salesQuery = `
        SELECT customer_data, created_at
        FROM sales
        WHERE (customer_data->>'docNumber' = $1 OR customer_data->>'cuit' = $1 OR customer_data->>'phone' = $1 OR regexp_replace(customer_data->>'cuit', '[^0-9]', '', 'g') = $1)
        ORDER BY created_at DESC LIMIT 1;
      `;
      const salesRes = await query(salesQuery, [cleanDoc]);

      if (salesRes.rowCount > 0) {
        const row = salesRes.rows[0];
        const cust = row.customer_data || {};
        return res.json({
          success: true,
          found: true,
          source: 'local_sales',
          client: {
            name: cust.name || '',
            phone: cust.phone || '',
            email: cust.email || '',
            address: cust.address || '',
            docType: cust.docType || (cleanDoc.length === 11 ? 'CUIT' : 'DNI'),
            docNumber: cust.docNumber || cleanDoc,
            cuit: cust.cuit || (cleanDoc.length === 11 ? cleanDoc : calculateCuilMod11(cleanDoc)),
            taxCondition: cust.taxCondition || (cleanDoc.length === 11 && (cleanDoc.startsWith('30') || cleanDoc.startsWith('33')) ? 'Responsable Inscripto' : 'Consumidor Final')
          }
        });
      }
    }

    // 2. Si no está en la base local, calcular datos y CUIL oficial (Módulo 11) para cliente nuevo
    const isCuit = cleanDoc.length === 11;
    const isDni = cleanDoc.length >= 7 && cleanDoc.length <= 8;

    if (isDni) {
      const calculatedCuil = calculateCuilMod11(cleanDoc);
      return res.json({
        success: true,
        found: false,
        isNewClient: true,
        client: {
          name: '',
          docType: 'DNI',
          docNumber: cleanDoc,
          cuit: calculatedCuil,
          taxCondition: 'Consumidor Final',
          suggestedInvoiceType: 'FACTURA_B'
        }
      });
    }

    if (isCuit) {
      const isCompany = cleanDoc.startsWith('30') || cleanDoc.startsWith('33');
      return res.json({
        success: true,
        found: false,
        isNewClient: true,
        client: {
          name: '',
          docType: 'CUIT',
          docNumber: cleanDoc,
          cuit: `${cleanDoc.slice(0, 2)}-${cleanDoc.slice(2, 10)}-${cleanDoc.slice(10)}`,
          taxCondition: isCompany ? 'Responsable Inscripto' : 'Consumidor Final',
          suggestedInvoiceType: isCompany ? 'FACTURA_A' : 'FACTURA_B'
        }
      });
    }

    res.json({
      success: true,
      found: false,
      isNewClient: true,
      client: {
        docType: 'DNI',
        docNumber: cleanDoc,
        taxCondition: 'Consumidor Final',
        suggestedInvoiceType: 'FACTURA_B'
      }
    });
  } catch (error) {
    console.error('❌ Error en lookup de padrón:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/afip/padron/save-client (Guardar o actualizar cliente en padrón local)
app.post('/api/afip/padron/save-client', requireAuth, async (req, res) => {
  try {
    const { name, docType = 'DNI', docNumber, cuit, taxCondition = 'Consumidor Final', phone = '', email = '', address = '' } = req.body || {};
    const cleanDoc = String(docNumber || cuit || '').replace(/[^0-9]/g, '');
    const cleanPhone = String(phone || '').replace(/[^0-9]/g, '');
    const primaryKey = cleanDoc || cleanPhone;

    if (!primaryKey) {
      return res.status(400).json({ success: false, error: 'Debe indicar al menos DNI, CUIT o Teléfono' });
    }

    const clientRecord = {
      name: name ? name.toUpperCase() : 'CONSUMIDOR FINAL',
      docType: cleanDoc.length === 11 ? 'CUIT' : (docType || 'DNI'),
      docNumber: cleanDoc || cleanPhone,
      cuit: cuit || (cleanDoc.length === 8 ? calculateCuilMod11(cleanDoc) : (cleanDoc || cleanPhone)),
      taxCondition: taxCondition || 'Consumidor Final',
      phone: phone || '',
      email: email || '',
      address: address || '',
      updatedAt: new Date().toISOString()
    };

    const dbConnected = await isDbConnected();
    if (dbConnected) {
      // Guardar por identificador principal
      await query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
        [`client_${primaryKey}`, JSON.stringify(clientRecord)]
      );

      // Si tiene además teléfono diferente al DNI, guardar acceso rápido por teléfono
      if (cleanPhone && cleanDoc && cleanPhone !== cleanDoc) {
        await query(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES ($1, $2, CURRENT_TIMESTAMP)
           ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
          [`client_${cleanPhone}`, JSON.stringify(clientRecord)]
        ).catch(() => null);
      }
    }

    res.json({ success: true, client: clientRecord });
  } catch (error) {
    console.error('❌ Error al guardar cliente en padrón:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// 12. ENDPOINTS DE GOOGLE ADS & MARKETING
// ==========================================

// Consulta de estado de credenciales y conexión
app.get('/api/ads/status', requireAdmin, async (req, res) => {
  try {
    const status = checkConnectionStatus();
    res.json({ success: true, ...status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Métricas de rendimiento y KPIs (hoy, 7 días, 30 días)
app.get('/api/ads/dashboard', requireAdmin, async (req, res) => {
  try {
    const period = req.query.period || 'last_7_days';
    const data = await getDashboardMetrics(period);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Términos de búsqueda reales de usuarios
app.get('/api/ads/search-terms', requireAdmin, async (req, res) => {
  try {
    const period = req.query.period || 'last_30_days';
    const data = await getSearchTerms(period);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Listado de palabras clave negativas actuales
app.get('/api/ads/negative-keywords', requireAdmin, async (req, res) => {
  try {
    const data = await getNegativeKeywords();
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Agregar palabras clave negativas
app.post('/api/ads/negative-keywords', requireAdmin, async (req, res) => {
  try {
    const { keywords, matchType, campaignId } = req.body;
    const result = await addNegativeKeywords({ keywords, matchType, campaignId });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Eliminar palabra clave negativa
app.delete('/api/ads/negative-keywords', requireAdmin, async (req, res) => {
  try {
    const { id, text } = req.body;
    const result = await removeNegativeKeyword({ id, text });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Probar conexión directa con Google Ads API
app.post('/api/ads/test-connection', requireAdmin, async (req, res) => {
  try {
    const result = await testGoogleAdsConnection();
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Guardar y sincronizar credenciales recibidas desde formulario o archivo JSON
app.post('/api/ads/credentials', requireAdmin, async (req, res) => {
  try {
    const newCreds = req.body || {};
    const updatedStatus = await saveCredentials(newCreds);
    res.json({ success: true, ...updatedStatus });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// 13. AUTO-PILOT & OPTIMIZACIÓN INTELIGENTE
// ==========================================

// Obtener estado y configuración de auto-pilot
app.get('/api/ads/autopilot', requireAdmin, async (req, res) => {
  try {
    const config = await getAutoPilotConfig();
    res.json({ success: true, config });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Actualizar configuración de auto-pilot
app.post('/api/ads/autopilot', requireAdmin, async (req, res) => {
  try {
    const updated = await updateAutoPilotConfig(req.body);
    res.json({ success: true, config: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Disparar motor de optimización y bloqueo automático
app.post('/api/ads/optimize', requireAdmin, async (req, res) => {
  try {
    const result = await runOptimizationEngine();
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// 14. GOOGLE SEARCH CONSOLE API (SEO & ANALYTICS)
// ==========================================

app.get('/api/seo/performance', requireAdmin, async (req, res) => {
  try {
    const days = parseInt(req.query.days || '30', 10);
    const data = await getSearchPerformance({ days });
    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/seo/sites', requireAdmin, async (req, res) => {
  try {
    const sites = await listVerifiedSites();
    res.json({ success: true, sites });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================================
// WHATSAPP DIRECTO (QR + ENVÍO EN SEGUNDO PLANO CON BAILEYS)
// ============================================================================
app.get('/api/whatsapp/status', requireAuth, (req, res) => {
  res.json({ success: true, ...getWhatsAppStatus() });
});

app.post('/api/whatsapp/connect', requireAuth, async (req, res) => {
  try {
    const status = await connectWhatsApp();
    res.json({ success: true, ...status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/whatsapp/disconnect', requireAuth, async (req, res) => {
  try {
    const status = await disconnectWhatsApp();
    res.json({ success: true, ...status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/whatsapp/send', requireAuth, async (req, res) => {
  try {
    const { phone, message, customerName } = req.body || {};
    if (!phone || !message) {
      return res.status(400).json({ success: false, error: 'Falta teléfono o mensaje.' });
    }
    const result = await sendWhatsAppMessage(phone, message, customerName || '');
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Enviar comprobante PDF adjunto por WhatsApp (Baileys)
app.post('/api/whatsapp/send-document', requireAuth, async (req, res) => {
  try {
    const { phone, pdfBase64, fileName, caption, customerName } = req.body || {};
    if (!phone || !pdfBase64) {
      return res.status(400).json({ success: false, error: 'Falta teléfono o archivo PDF.' });
    }
    const result = await sendWhatsAppDocument(phone, pdfBase64, fileName || 'Comprobante.pdf', caption || '', customerName || '');
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Enviar comprobante PDF adjunto por Correo Electrónico (SMTP)
app.post('/api/afip/send-email', requireAuth, async (req, res) => {
  try {
    const { to, subject, text, pdfBase64, fileName } = req.body || {};
    const cleanTo = String(to || '').trim();
    if (!cleanTo || !cleanTo.includes('@')) {
      return res.status(400).json({ success: false, error: 'Ingresá una dirección de email válida.' });
    }
    if (!pdfBase64) {
      return res.status(400).json({ success: false, error: 'Falta el archivo PDF del comprobante.' });
    }

    const smtpHost = process.env.SMTP_HOST || '';
    const smtpUser = process.env.SMTP_USER || '';
    const smtpPass = process.env.SMTP_PASS || '';
    const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
    const smtpSecure = process.env.SMTP_SECURE === 'true' || smtpPort === 465;

    if (!smtpHost || !smtpUser || !smtpPass) {
      return res.status(501).json({
        success: false,
        smtpNotConfigured: true,
        error: 'El servidor de correo (SMTP_HOST / SMTP_USER / SMTP_PASS) aún no está configurado en Railway.'
      });
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: { user: smtpUser, pass: smtpPass }
    });

    const cleanBase64 = String(pdfBase64).replace(/^data:application\/pdf;base64,/, '');
    const safeFileName = String(fileName || 'Comprobante.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');

    await transporter.sendMail({
      from: process.env.SMTP_FROM || `"MONTEC Facturación" <${smtpUser}>`,
      to: cleanTo,
      subject: subject || 'Comprobante de Compra - MONTEC',
      text: text || 'Adjuntamos tu comprobante en formato PDF. ¡Muchas gracias por tu confianza!',
      attachments: [
        {
          filename: safeFileName,
          content: Buffer.from(cleanBase64, 'base64'),
          contentType: 'application/pdf'
        }
      ]
    });

    res.json({ success: true, message: `Comprobante PDF enviado a ${cleanTo}` });
  } catch (error) {
    console.error('❌ Error enviando comprobante por email:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/whatsapp/history', requireAuth, async (req, res) => {
  try {
    const logs = await getWhatsAppHistory(req.query.limit || 100);
    res.json({ success: true, logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// =========================================================================
// INSTAGRAM ADMIN & PUBLICACIÓN (@montec.arg)
// =========================================================================
const getRequestBaseUrl = (req) => {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').toString().split(',')[0].trim();
  const host = req.get('host') || '';
  return host ? `${proto}://${host}` : '';
};

// Endpoint público (sin auth) para que Meta/Instagram descargue las imágenes alojadas en PostgreSQL
app.get('/api/instagram/media/:id', async (req, res) => {
  try {
    const media = await getHostedMedia(req.params.id);
    if (!media) return res.status(404).send('Imagen no encontrada');
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(media.buffer);
  } catch (error) {
    res.status(500).send('Error sirviendo imagen');
  }
});

app.get('/api/instagram/status', requireAuth, async (req, res) => {
  try {
    const status = await getInstagramStatus();
    res.json({ success: true, ...status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/publish', requireAuth, async (req, res) => {
  try {
    const { type, imagesBase64, caption, title } = req.body || {};
    if (!Array.isArray(imagesBase64) || imagesBase64.length === 0) {
      return res.status(400).json({ success: false, error: 'Falta al menos una imagen para publicar.' });
    }
    const result = await publishToInstagram({
      type,
      imagesBase64,
      caption,
      title,
      publicBaseUrl: getRequestBaseUrl(req)
    });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('❌ Error publicando en Instagram:', error.message);
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/queue', requireAuth, async (req, res) => {
  try {
    const { type, imagesBase64, caption, title, scheduledAt } = req.body || {};
    const item = await enqueueInstagramItem({
      type,
      imagesBase64,
      caption,
      title,
      scheduledAt,
      publicBaseUrl: getRequestBaseUrl(req)
    });
    res.json({ success: true, item });
  } catch (error) {
    console.error('❌ Error agregando a cola de Instagram:', error.message);
    res.status(400).json({ success: false, error: error.message });
  }
});

app.delete('/api/instagram/queue/:id', requireAuth, async (req, res) => {
  try {
    await deleteQueueItem(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.patch('/api/instagram/queue/:id', requireAuth, async (req, res) => {
  try {
    const { title, caption, scheduledAt, imagesBase64 } = req.body || {};
    const item = await updateQueueItem(req.params.id, {
      title,
      caption,
      scheduledAt,
      imagesBase64,
      publicBaseUrl: getRequestBaseUrl(req)
    });
    res.json({ success: true, item });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/queue/:id/publish-now', requireAuth, async (req, res) => {
  try {
    const result = await publishQueuedItemNow(req.params.id);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.put('/api/instagram/config', requireAuth, async (req, res) => {
  try {
    const config = await updateAutopilotConfig(req.body || {});
    res.json({ success: true, config });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/generate-image', requireAuth, async (req, res) => {
  try {
    const { prompt, format } = req.body || {};
    const result = await generateAiImage({ prompt, format });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('❌ Error generando imagen IA:', error.message);
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/edit-image', requireAuth, async (req, res) => {
  try {
    const { imageBase64, prompt, format } = req.body || {};
    const result = await editAiImage({ imageBase64, prompt, format });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('❌ Error modificando imagen IA:', error.message);
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/instagram/generate-caption', requireAuth, async (req, res) => {
  try {
    const { title, type, notes } = req.body || {};
    const result = await generateAiCaption({ title, type, notes });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.post('/api/google-ads/send-whatsapp-report', requireAuth, async (req, res) => {
  try {
    const { phone } = req.body || {};
    const result = await sendManualGoogleAdsWhatsAppReport(phone || '');
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

app.get('/api/parts/scan-status', requireAuth, (req, res) => {
  res.json({ success: true, ...getLastPartsScanInfo() });
});

app.post('/api/parts/rescan', requireAuth, async (req, res) => {
  try {
    const result = await runDailySupplierScrape({ reason: 'api-manual' });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Inicio del servidor en 0.0.0.0 para compatibilidad total con contenedores (Railway, Docker)
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`
  ⚡ ======================================================== ⚡
     montec API Server & Scraper Engine
     Puerto: http://localhost:${PORT}
     Ubicación: Montes Carballo 943, Mar del Plata
     Ambiente: ${process.env.NODE_ENV || 'development'}
  ⚡ ======================================================== ⚡
  `);

  // Auto-verificación de tablas e índices en PostgreSQL
  try {
    await initDatabaseSchema();
    await initPersistentJwtSecret(query);
    await ensureInitialUsers();
    await loadCredentialsFromDb();
    await initWhatsAppService({ query });
    await initInstagramService({ query, isDbConnected });
    await initSupplierCatalogScheduler({ query, isDbConnected });
    await initGoogleAdsWhatsappAlerts({ query, isDbConnected });
  } catch (e) {
    console.warn('⚠️ No se pudo auto-inicializar esquema al arranque:', e.message);
  }
});

