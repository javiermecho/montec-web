import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import os from 'os';

const AUTH_DIR = path.join(os.tmpdir(), 'montec-wa-auth');
const DB_KEY = 'whatsapp_session_files';

let sock = null;
let qrDataUrl = null;
let connectionStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'qr' | 'connected'
let connectedPhone = null;
let connectedName = null;
let lastError = null;
let poolRef = null;
let saveTimer = null;
const incomingMessageHandlers = new Set();

export function registerIncomingMessageHandler(handler) {
  if (typeof handler === 'function') {
    incomingMessageHandlers.add(handler);
  }
}

function formatArPhone(raw = '') {
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!digits.startsWith('54')) {
    if (digits.startsWith('9')) digits = `54${digits}`;
    else digits = `549${digits}`;
  } else if (digits.startsWith('54') && !digits.startsWith('549') && digits.length === 12) {
    digits = `549${digits.slice(2)}`;
  }
  return digits;
}

async function restoreAuthFromDb() {
  if (!poolRef) return;
  try {
    const res = await poolRef.query('SELECT value FROM app_settings WHERE key = $1', [DB_KEY]);
    if (res.rows.length > 0 && res.rows[0].value) {
      const raw = res.rows[0].value;
      const files = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (files && typeof files === 'object') {
        fs.mkdirSync(AUTH_DIR, { recursive: true });
        for (const [name, content] of Object.entries(files)) {
          fs.writeFileSync(path.join(AUTH_DIR, name), typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
        }
        console.log(`✅ [WhatsApp] Sesión restaurada desde PostgreSQL (${Object.keys(files).length} archivos).`);
      }
    }
  } catch (err) {
    console.warn('⚠️ [WhatsApp] No se pudo restaurar sesión desde DB:', err.message);
  }
}

function scheduleSaveAuthToDb() {
  if (!poolRef) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      if (!fs.existsSync(AUTH_DIR)) return;
      const files = {};
      for (const name of fs.readdirSync(AUTH_DIR)) {
        const full = path.join(AUTH_DIR, name);
        if (fs.statSync(full).isFile()) {
          files[name] = fs.readFileSync(full, 'utf8');
        }
      }
      await poolRef.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [DB_KEY, JSON.stringify(files)]
      );
    } catch (err) {
      console.warn('⚠️ [WhatsApp] Error guardando sesión en DB:', err.message);
    }
  }, 1500);
}

async function clearAuthEverywhere() {
  try {
    if (fs.existsSync(AUTH_DIR)) fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  } catch {}
  if (poolRef) {
    try {
      await poolRef.query('DELETE FROM app_settings WHERE key = $1', [DB_KEY]);
    } catch {}
  }
}

export async function initWhatsAppService(pool) {
  poolRef = pool;
  await restoreAuthFromDb();
  // Si ya había credenciales guardadas, reconectar automáticamente en segundo plano
  if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) {
    connectWhatsApp().catch((e) => console.warn('⚠️ [WhatsApp] Auto-reconexión falló:', e.message));
  }
}

export async function connectWhatsApp(force = false) {
  if (connectionStatus === 'connected' && sock) {
    return getWhatsAppStatus();
  }
  if (!force && (connectionStatus === 'connecting' || connectionStatus === 'qr') && sock) {
    return getWhatsAppStatus();
  }

  connectionStatus = 'connecting';
  lastError = null;
  qrDataUrl = null;
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ['Montec Taller', 'Chrome', '1.0.0'],
    syncFullHistory: false
  });

  sock.ev.on('creds.update', async () => {
    await saveCreds();
    scheduleSaveAuthToDb();
  });

  // Actualizar estado de entrega/lectura en tiempo real desde WhatsApp
  sock.ev.on('messages.update', async (updates) => {
    if (!poolRef || !Array.isArray(updates)) return;
    for (const u of updates) {
      const msgId = u?.key?.id;
      const st = u?.update?.status;
      if (!msgId || st == null) continue;
      let nextStatus = null;
      if (st === 3 || st === 'DELIVERY_ACK') nextStatus = 'delivered';
      else if (st === 4 || st === 'READ' || st === 5 || st === 'PLAYED') nextStatus = 'read';
      if (nextStatus) {
        try {
          await poolRef.query(
            `UPDATE whatsapp_logs SET status = $1, updated_at = NOW() WHERE message_id = $2`,
            [nextStatus, msgId]
          );
        } catch {}
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' || !Array.isArray(messages) || incomingMessageHandlers.size === 0) return;
    for (const msg of messages) {
      if (!msg || msg.key?.fromMe) continue;
      const remoteJid = msg.key?.remoteJid || '';
      const remoteJidAlt = msg.key?.remoteJidAlt || '';
      if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') continue;

      const text = (
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        ''
      ).trim();
      if (!text) continue;

      const fromPhone = (remoteJidAlt || remoteJid).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
      for (const handler of incomingMessageHandlers) {
        try {
          await handler({ fromPhone, remoteJid, text });
        } catch (err) {
          console.warn('⚠️ [WhatsApp Handler] Error procesando mensaje entrante:', err.message);
        }
      }
    }
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      connectionStatus = 'qr';
      try {
        qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
      } catch (e) {
        lastError = e.message;
      }
    }

    if (connection === 'open') {
      connectionStatus = 'connected';
      qrDataUrl = null;
      lastError = null;
      const userId = sock?.user?.id || '';
      connectedPhone = userId.split(':')[0].split('@')[0] || null;
      connectedName = sock?.user?.name || 'WhatsApp Vinculado';
      scheduleSaveAuthToDb();
      console.log(`✅ [WhatsApp] Conectado como ${connectedName} (${connectedPhone})`);
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      const restartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;
      sock = null;
      qrDataUrl = null;

      if (loggedOut) {
        connectionStatus = 'disconnected';
        connectedPhone = null;
        connectedName = null;
        await clearAuthEverywhere();
        console.log('ℹ️ [WhatsApp] Sesión cerrada desde el teléfono.');
      } else if (restartRequired) {
        // Después de escanear el QR, WhatsApp exige reiniciar el socket (515): mantener estado 'connecting' y reconectar ya
        connectionStatus = 'connecting';
        console.log('🔄 [WhatsApp] Reinicio requerido tras escaneo (515), reconectando...');
        setTimeout(() => {
          connectWhatsApp(true).catch((e) => {
            connectionStatus = 'disconnected';
            lastError = e.message;
          });
        }, 600);
      } else {
        connectionStatus = 'disconnected';
        console.log(`⚠️ [WhatsApp] Conexión cerrada (code=${statusCode || 'unknown'}).`);
        if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) {
          setTimeout(() => {
            connectWhatsApp(true).catch(() => {});
          }, 3000);
        }
      }
    }
  });

  return getWhatsAppStatus();
}

export async function disconnectWhatsApp() {
  try {
    if (sock) {
      await sock.logout().catch(() => {});
      sock.end(undefined);
    }
  } catch {}
  sock = null;
  qrDataUrl = null;
  connectionStatus = 'disconnected';
  connectedPhone = null;
  connectedName = null;
  await clearAuthEverywhere();
  return getWhatsAppStatus();
}

export function getWhatsAppStatus() {
  return {
    connected: connectionStatus === 'connected',
    status: connectionStatus,
    qrDataUrl,
    phone: connectedPhone,
    name: connectedName,
    error: lastError
  };
}

export async function sendWhatsAppMessage(rawPhone, text, customerName = '') {
  const clean = formatArPhone(rawPhone);
  const safeText = String(text || '');

  if (connectionStatus !== 'connected' || !sock) {
    const errMsg = 'WhatsApp no está vinculado. Escaneá el QR en Configuración primero.';
    if (poolRef) {
      poolRef.query(
        `INSERT INTO whatsapp_logs (message_id, phone, customer_name, message, status, error_message)
         VALUES ($1, $2, $3, $4, 'failed', $5)`,
        [null, clean || String(rawPhone || ''), String(customerName || ''), safeText, errMsg]
      ).catch(() => {});
    }
    throw new Error(errMsg);
  }
  if (!clean || clean.length < 10) {
    throw new Error('Número de teléfono inválido.');
  }
  const jid = `${clean}@s.whatsapp.net`;
  try {
    const result = await sock.sendMessage(jid, { text: safeText });
    const messageId = result?.key?.id || null;
    if (poolRef) {
      poolRef.query(
        `INSERT INTO whatsapp_logs (message_id, phone, customer_name, message, status, error_message)
         VALUES ($1, $2, $3, $4, 'sent', '')`,
        [messageId, clean, String(customerName || ''), safeText]
      ).catch(() => {});
    }
    return {
      ok: true,
      to: clean,
      messageId
    };
  } catch (err) {
    if (poolRef) {
      poolRef.query(
        `INSERT INTO whatsapp_logs (message_id, phone, customer_name, message, status, error_message)
         VALUES ($1, $2, $3, $4, 'failed', $5)`,
        [null, clean, String(customerName || ''), safeText, err.message || 'Error al enviar']
      ).catch(() => {});
    }
    throw err;
  }
}

export async function sendWhatsAppDocument(rawPhone, pdfBase64, fileName = 'Comprobante.pdf', caption = '', customerName = '') {
  const clean = formatArPhone(rawPhone);
  const safeCaption = String(caption || '');
  const safeFileName = String(fileName || 'Comprobante.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');

  if (connectionStatus !== 'connected' || !sock) {
    throw new Error('WhatsApp no está vinculado. Escaneá el QR en Configuración primero.');
  }
  if (!clean || clean.length < 10) {
    throw new Error('Número de teléfono inválido.');
  }
  if (!pdfBase64) {
    throw new Error('Falta el archivo PDF para enviar.');
  }

  const cleanBase64 = String(pdfBase64).replace(/^data:application\/pdf;base64,/, '');
  const pdfBuffer = Buffer.from(cleanBase64, 'base64');
  const jid = `${clean}@s.whatsapp.net`;

  try {
    const result = await sock.sendMessage(jid, {
      document: pdfBuffer,
      mimetype: 'application/pdf',
      fileName: safeFileName,
      caption: safeCaption
    });
    const messageId = result?.key?.id || null;
    if (poolRef) {
      poolRef.query(
        `INSERT INTO whatsapp_logs (message_id, phone, customer_name, message, status, error_message)
         VALUES ($1, $2, $3, $4, 'sent', '')`,
        [messageId, clean, String(customerName || ''), `[PDF: ${safeFileName}] ${safeCaption}`]
      ).catch(() => {});
    }
    return { ok: true, to: clean, messageId, fileName: safeFileName };
  } catch (err) {
    if (poolRef) {
      poolRef.query(
        `INSERT INTO whatsapp_logs (message_id, phone, customer_name, message, status, error_message)
         VALUES ($1, $2, $3, $4, 'failed', $5)`,
        [null, clean, String(customerName || ''), `[PDF: ${safeFileName}] ${safeCaption}`, err.message || 'Error al enviar PDF']
      ).catch(() => {});
    }
    throw err;
  }
}

export async function getWhatsAppHistory(limit = 100) {
  if (!poolRef) return [];
  try {
    const res = await poolRef.query(
      `SELECT id, message_id, phone, customer_name, message, status, error_message, created_at, updated_at
       FROM whatsapp_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [Math.min(Math.max(1, Number(limit) || 100), 300)]
    );
    return res.rows || [];
  } catch (err) {
    console.warn('⚠️ [WhatsApp] Error leyendo historial:', err.message);
    return [];
  }
}
