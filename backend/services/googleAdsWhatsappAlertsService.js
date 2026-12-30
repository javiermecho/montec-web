/**
 * ALERTAS AUTOMÁTICAS Y CHAT INTERACTIVO DE GOOGLE ADS POR WHATSAPP
 * Emisor: WhatsApp conectado en Montec Taller (2235444991)
 * Destinatario exclusivo: Javier personal (2236336881)
 */

import { getAccountAlertsSnapshot } from './googleAdsService.js';
import {
  searchSupplierParts,
  runDailySupplierScrape,
  getLastPartsScanInfo
} from './supplierCatalogService.js';
import {
  sendWhatsAppMessage,
  getWhatsAppStatus,
  registerIncomingMessageHandler
} from './whatsappService.js';

const OWNER_PHONE = (process.env.ADS_ALERT_WHATSAPP || '5492236336881').replace(/\D/g, '');
const AUTHORIZED_USERS = [
  { phone: OWNER_PHONE, name: 'Javier' },
  { phone: '5492233068281', name: 'Ayelén' },
  ...(process.env.ADS_ALLOWED_WHATSAPPS || '')
    .split(',')
    .map((p) => p.replace(/\D/g, ''))
    .filter((p) => p.length >= 10)
    .map((phone) => ({ phone, name: 'Equipo Montec' }))
];
const DAILY_REPORT_TIME = (process.env.ADS_DAILY_REPORT_TIME || '08:00').trim();
const LOW_BALANCE_ARS = Number(process.env.ADS_LOW_BALANCE_ARS || 10000);
const CRITICAL_BALANCE_ARS = Number(process.env.ADS_CRITICAL_BALANCE_ARS || 5000);
const STATE_DB_KEY = 'google_ads_wa_alerts_state';

// Memoria corta de conversación separada por número autorizado (últimos 8 turnos c/u)
const chatHistoryByPhone = new Map();
function getChatHistory(phoneKey) {
  if (!chatHistoryByPhone.has(phoneKey)) chatHistoryByPhone.set(phoneKey, []);
  return chatHistoryByPhone.get(phoneKey);
}

// Fallback en memoria para tareas si no hay DB
let localTasks = [];
let localTaskSeq = 1;

async function ensureTasksTable() {
  if (!dbQuery || !dbIsConnected()) return;
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS montec_tasks (
      id SERIAL PRIMARY KEY,
      category VARCHAR(30) NOT NULL DEFAULT 'tarea',
      title TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      created_by VARCHAR(60) DEFAULT 'Javier',
      completed_by VARCHAR(60) DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    );
  `);
}

async function addTask({ category = 'tarea', title, createdBy }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) throw new Error('Escribí qué tarea querés anotar.');

  if (dbQuery && dbIsConnected()) {
    await ensureTasksTable();
    const res = await dbQuery(
      `INSERT INTO montec_tasks (category, title, status, created_by)
       VALUES ($1, $2, 'pending', $3)
       RETURNING *`,
      [category, cleanTitle, createdBy || 'Equipo']
    );
    return res.rows[0];
  }

  const item = {
    id: localTaskSeq++,
    category,
    title: cleanTitle,
    status: 'pending',
    created_by: createdBy || 'Equipo',
    completed_by: '',
    created_at: new Date().toISOString(),
    completed_at: null
  };
  localTasks.push(item);
  return item;
}

async function listTasks(status = 'pending', limit = 30) {
  if (dbQuery && dbIsConnected()) {
    await ensureTasksTable();
    const orderCol = status === 'done' ? 'completed_at DESC NULLS LAST, id DESC' : 'id ASC';
    const res = await dbQuery(
      `SELECT * FROM montec_tasks WHERE status = $1 ORDER BY ${orderCol} LIMIT $2`,
      [status, limit]
    );
    return res.rows || [];
  }
  return localTasks.filter((t) => t.status === status).slice(0, limit);
}

async function completeTask(id, completedBy) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return null;

  if (dbQuery && dbIsConnected()) {
    await ensureTasksTable();
    const res = await dbQuery(
      `UPDATE montec_tasks
       SET status = 'done', completed_by = $2, completed_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [numId, completedBy || 'Equipo']
    );
    return res.rows[0] || null;
  }

  const found = localTasks.find((t) => t.id === numId);
  if (!found) return null;
  found.status = 'done';
  found.completed_by = completedBy || 'Equipo';
  found.completed_at = new Date().toISOString();
  return found;
}

async function deleteTask(id) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return null;

  if (dbQuery && dbIsConnected()) {
    await ensureTasksTable();
    const res = await dbQuery('DELETE FROM montec_tasks WHERE id = $1 RETURNING *', [numId]);
    return res.rows[0] || null;
  }

  const idx = localTasks.findIndex((t) => t.id === numId);
  if (idx < 0) return null;
  return localTasks.splice(idx, 1)[0];
}

function categoryIcon(cat) {
  if (cat === 'compra') return '🛒';
  if (cat === 'solucionar') return '🛠️';
  return '📌';
}

function formatPendingTasksMessage(tasks) {
  if (!tasks || tasks.length === 0) {
    return '✅ *Agenda al día:* no hay tareas ni compras pendientes.\n\n_Para agregar: *comprar ...*, *solucionar ...* o *tarea ...*_';
  }
  const compras = tasks.filter((t) => t.category === 'compra');
  const solucionar = tasks.filter((t) => t.category === 'solucionar');
  const otras = tasks.filter((t) => t.category !== 'compra' && t.category !== 'solucionar');

  const lines = [`📋 *Agenda Pendiente — Montec (${tasks.length})*`];
  if (compras.length > 0) {
    lines.push('', '🛒 *Para comprar:*');
    for (const t of compras) lines.push(`• *#${t.id}* ${t.title} _(${t.created_by})_`);
  }
  if (solucionar.length > 0) {
    lines.push('', '🛠️ *Para solucionar:*');
    for (const t of solucionar) lines.push(`• *#${t.id}* ${t.title} _(${t.created_by})_`);
  }
  if (otras.length > 0) {
    lines.push('', '📌 *Tareas generales:*');
    for (const t of otras) lines.push(`• *#${t.id}* ${t.title} _(${t.created_by})_`);
  }
  lines.push('', '_Para marcar hecha: *hecha 1* | Ver hechas: *hechas* | Borrar: *borrar tarea 1*_');
  return lines.join('\n');
}

function formatDoneTasksMessage(tasks) {
  if (!tasks || tasks.length === 0) {
    return '📭 Todavía no hay tareas marcadas como hechas.';
  }
  const lines = [`✅ *Últimas tareas completadas (${tasks.length}):*`];
  for (const t of tasks.slice(0, 15)) {
    const fecha = t.completed_at
      ? new Date(t.completed_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
      : '';
    lines.push(
      `• ${categoryIcon(t.category)} *#${t.id}* ${t.title} — _por ${t.completed_by || t.created_by}${
        fecha ? ` (${fecha})` : ''
      }_`
    );
  }
  return lines.join('\n');
}

let dbQuery = null;
let dbIsConnected = () => false;
let schedulerTimer = null;
let busy = false;
let stateCache = {
  lastDailyReportDate: '',
  lastLowBalanceDate: '',
  lastCriticalBalanceDate: '',
  lastPolicyAlertKey: '',
  lastWatchCheckAt: 0,
  // Ancla de saldo prepago real (verificado el 30/12/2026: ARS 20.657,62)
  balanceAnchorArs: 20657,
  balanceAnchorDate: '2026-12-30'
};

function computeEffectiveBalance(snap) {
  if (snap.remainingBalanceArs !== null && snap.remainingBalanceArs !== undefined) {
    return { amount: snap.remainingBalanceArs, estimated: false };
  }
  const anchor = Number(stateCache.balanceAnchorArs);
  const anchorDate = stateCache.balanceAnchorDate || '';
  if (!isNaN(anchor) && anchorDate) {
    let spentAfterAnchor = 0;
    for (const [d, sp] of Object.entries(snap.dailySpendMap || {})) {
      if (d > anchorDate) spentAfterAnchor += Number(sp || 0);
    }
    return {
      amount: Math.max(0, Math.round(anchor - spentAfterAnchor)),
      estimated: true
    };
  }
  return { amount: null, estimated: true };
}

function getArNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);

  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${hour}:${map.minute}`,
    hourNum: Number(hour),
    displayDate: `${map.day}/${map.month}/${map.year}`,
    displayTime: `${hour}:${map.minute} hs`
  };
}

function fmtArs(num) {
  return `ARS ${Number(num || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })}`;
}

async function loadState() {
  if (!dbQuery || !dbIsConnected()) return;
  try {
    const res = await dbQuery('SELECT value FROM app_settings WHERE key = $1', [STATE_DB_KEY]);
    if (res.rows.length > 0 && res.rows[0].value) {
      const parsed =
        typeof res.rows[0].value === 'string'
          ? JSON.parse(res.rows[0].value)
          : res.rows[0].value;
      stateCache = { ...stateCache, ...parsed };
    }
  } catch (err) {
    console.warn('⚠️ [Ads WA Alerts] No se pudo leer estado:', err.message);
  }
}

async function saveState() {
  if (!dbQuery || !dbIsConnected()) return;
  try {
    await dbQuery(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [STATE_DB_KEY, JSON.stringify(stateCache)]
    );
  } catch (err) {
    console.warn('⚠️ [Ads WA Alerts] No se pudo guardar estado:', err.message);
  }
}

function buildDailyReportMessage(snap, arNow, titulo = '📊 *Resumen Matutino Google Ads — Montec*') {
  const y = snap.yesterday;
  const w = snap.last7Days;
  const lines = [
    titulo,
    `🗓️ ${arNow.displayDate} · ${arNow.displayTime}`,
    '',
    '📈 *Ayer:*',
    `• Impresiones: ${y.impressions} | Clics: ${y.clicks}`,
    `• CPC prom.: ${fmtArs(y.avgCpcArs)} | Gasto: ${fmtArs(y.costArs)}`,
    `• Conversiones WhatsApp: ${y.conversions}`,
    '',
    '📅 *Últimos 7 días:*',
    `• ${w.impressions} impr. | ${w.clicks} clics | ${fmtArs(w.costArs)} | ${w.conversions} conv.`
  ];

  const bal = computeEffectiveBalance(snap);
  if (bal.amount !== null) {
    const dailySpendRef = Math.max(y.costArs || 0, snap.dailyBudgetTotalArs || 5000);
    const estDays = dailySpendRef > 0 ? Math.floor(bal.amount / dailySpendRef) : null;
    const balanceIcon =
      bal.amount <= CRITICAL_BALANCE_ARS
        ? '🔴'
        : bal.amount <= LOW_BALANCE_ARS
        ? '🟡'
        : '🟢';
    lines.push(
      '',
      `${balanceIcon} *Saldo prepago${bal.estimated ? ' (est.)' : ''}:* ${fmtArs(bal.amount)}${
        estDays !== null ? ` (~${estDays} días al ritmo actual)` : ''
      }`
    );
    if (bal.amount <= LOW_BALANCE_ARS) {
      lines.push('⚠️ *Conviene recargar hoy* para evitar que Google pause la campaña al llegar a $0.');
    }
  } else {
    lines.push('', '💳 *Saldo prepago:* consultalo en Google Ads → Facturación');
  }

  if (snap.policyIssues.length > 0) {
    lines.push('', '🚨 *ALERTA DE POLÍTICA EN ANUNCIOS:*');
    for (const issue of snap.policyIssues) {
      lines.push(
        `• ${issue.campaignName} (${issue.adGroupName}): ${issue.status}${
          issue.topics.length ? ` — ${issue.topics.join(', ')}` : ''
        }`
      );
    }
  } else {
    lines.push('', '✅ *Anuncios activos:* 100% Aptos (sin alertas de política)');
  }

  lines.push(
    '',
    '_Comandos rápidos: escribime *resumen*, *saldo* o *terminos* cuando quieras._'
  );

  return lines.join('\n');
}

function buildBalanceMessage(snap) {
  const lines = ['💳 *Estado de Saldo — Google Ads Montec*'];
  const bal = computeEffectiveBalance(snap);
  if (bal.amount !== null) {
    const estDays =
      snap.dailyBudgetTotalArs > 0
        ? Math.floor(bal.amount / snap.dailyBudgetTotalArs)
        : null;
    lines.push(`• Saldo disponible${bal.estimated ? ' (est.)' : ''}: *${fmtArs(bal.amount)}*`);
    if (estDays !== null) {
      lines.push(`• Presupuesto activo: ${fmtArs(snap.dailyBudgetTotalArs)}/día (~${estDays} días)`);
    }
    if (bal.amount <= LOW_BALANCE_ARS) {
      lines.push('⚠️ Saldo bajo: te recomiendo recargar antes de llegar a $0.');
    } else {
      lines.push('🟢 Saldo saludable.');
    }
    lines.push('_Si cargaste plata, escribime: *recarga 25000* o *fijar saldo 20657*._');
  } else {
    lines.push('• No pude leer el saldo prepago en este momento.');
  }
  lines.push(`• Gasto hoy: ${fmtArs(snap.today.costArs)} (${snap.today.clicks} clics)`);
  lines.push(`• Gasto ayer: ${fmtArs(snap.yesterday.costArs)} (${snap.yesterday.clicks} clics)`);
  return lines.join('\n');
}

function buildSearchTermsMessage(snap) {
  if (!snap.topSearchTerms || snap.topSearchTerms.length === 0) {
    return '🔍 Todavía no hay términos de búsqueda nuevos en los últimos 7 días.';
  }
  const lines = ['🔍 *Últimos términos de búsqueda (7 días):*'];
  for (const t of snap.topSearchTerms.slice(0, 8)) {
    const queryTxt = t.query || t.searchTerm || t.term || 'consulta';
    const clicks = t.clicks ?? 0;
    const impr = t.impressions ?? 0;
    lines.push(`• "${queryTxt}" — ${clicks} clics / ${impr} impr.`);
  }
  return lines.join('\n');
}

function resolveAuthorizedUser(rawIncomingPhone) {
  const cleanIn = String(rawIncomingPhone || '').replace(/\D/g, '');
  if (!cleanIn) return null;
  for (const user of AUTHORIZED_USERS) {
    const tail = user.phone.slice(-10);
    if (tail.length >= 10 && cleanIn.endsWith(tail)) {
      return user;
    }
  }
  return null;
}

function extractSearchTokens(text) {
  const stop = new Set([
    'hola', 'che', 'que', 'cual', 'cuales', 'como', 'cuanto', 'sale', 'cuesta', 'precio',
    'presupuesto', 'tengo', 'tenemos', 'hay', 'stock', 'para', 'del', 'las', 'los', 'una',
    'uno', 'con', 'por', 'favor', 'podes', 'decirme', 'cambiar', 'cambio', 'reparacion',
    'reparaciones', 'pendiente', 'pendientes', 'hoy', 'ayer', 'mes', 'semana', 'local',
    'taller', 'venta', 'ventas', 'celular', 'celu', 'pantalla', 'modulo', 'bateria', 'pin'
  ]);
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w))
    .slice(0, 4);
}

async function notifyOtherAuthorizedUsers(senderPhone, message) {
  const senderTail = String(senderPhone || '').replace(/\D/g, '').slice(-10);
  for (const user of AUTHORIZED_USERS) {
    const userTail = user.phone.slice(-10);
    if (userTail && userTail !== senderTail) {
      try {
        await sendWhatsAppMessage(user.phone, message, `${user.name} (Agenda Montec)`);
      } catch (err) {
        console.warn(`⚠️ [Agenda Sync] No se pudo avisar a ${user.name}:`, err.message);
      }
    }
  }
}

async function getPricingRulesFromDb() {
  if (!dbQuery || !dbIsConnected()) return null;
  try {
    const res = await dbQuery("SELECT value FROM app_settings WHERE key = 'pricing_rules'");
    if (res.rows.length > 0 && res.rows[0].value) {
      return typeof res.rows[0].value === 'string'
        ? JSON.parse(res.rows[0].value)
        : res.rows[0].value;
    }
  } catch {}
  return null;
}

async function fetchLiveShopContext(userText) {
  const ctx = {
    pendingOrders: [],
    salesToday: { count: 0, total: 0 },
    sales7d: { count: 0, total: 0 },
    supplierCatalogMatches: [],
    matchedParts: [],
    matchedInventory: [],
    pendingTasks: [],
    recentDoneTasks: [],
    ads: null
  };

  try {
    const customRules = await getPricingRulesFromDb();
    ctx.supplierCatalogMatches = searchSupplierParts(userText, { customRules, limit: 16 });
  } catch (err) {
    console.warn('⚠️ [WA Assistant] Error buscando en proveedores:', err.message);
  }

  try {
    const [pTasks, dTasks] = await Promise.all([listTasks('pending', 20), listTasks('done', 10)]);
    ctx.pendingTasks = pTasks.map((t) => ({
      id: t.id,
      category: t.category,
      title: t.title,
      createdBy: t.created_by
    }));
    ctx.recentDoneTasks = dTasks.map((t) => ({
      id: t.id,
      category: t.category,
      title: t.title,
      completedBy: t.completed_by
    }));
  } catch {}

  const norm = userText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (dbQuery && dbIsConnected()) {
    try {
      const ordRes = await dbQuery(`
        SELECT order_number, client_name, device_model, status, budget_total, balance_due,
               service_data->>'problem' AS problem, updated_at
        FROM repair_orders
        WHERE LOWER(COALESCE(status, '')) NOT IN ('delivered', 'entregado', 'cancelled', 'cancelado', 'retirado')
        ORDER BY updated_at DESC
        LIMIT 25
      `);
      ctx.pendingOrders = ordRes.rows || [];
    } catch (err) {
      console.warn('⚠️ [WA Assistant] Error leyendo repair_orders:', err.message);
    }

    try {
      const sToday = await dbQuery(`
        SELECT COUNT(*)::int AS cnt, COALESCE(SUM(total), 0)::numeric AS tot
        FROM sales
        WHERE COALESCE(is_budget, FALSE) = FALSE
          AND (created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date =
              (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
      `);
      ctx.salesToday = {
        count: Number(sToday.rows?.[0]?.cnt || 0),
        total: Number(sToday.rows?.[0]?.tot || 0)
      };

      const s7d = await dbQuery(`
        SELECT COUNT(*)::int AS cnt, COALESCE(SUM(total), 0)::numeric AS tot
        FROM sales
        WHERE COALESCE(is_budget, FALSE) = FALSE
          AND created_at >= NOW() - INTERVAL '7 days'
      `);
      ctx.sales7d = {
        count: Number(s7d.rows?.[0]?.cnt || 0),
        total: Number(s7d.rows?.[0]?.tot || 0)
      };
    } catch (err) {
      console.warn('⚠️ [WA Assistant] Error leyendo sales:', err.message);
    }

    const tokens = extractSearchTokens(userText);
    if (tokens.length > 0) {
      try {
        const conds = tokens.map((_, i) => `(raw_name ILIKE $${i + 1} OR normalized_model ILIKE $${i + 1} OR brand ILIKE $${i + 1})`);
        const params = tokens.map((t) => `%${t}%`);
        const pRes = await dbQuery(
          `SELECT raw_name, brand, category, base_cost, final_price, in_stock
           FROM replacement_parts
           WHERE ${conds.join(' AND ')}
           ORDER BY in_stock DESC, final_price ASC
           LIMIT 12`,
          params
        );
        ctx.matchedParts = pRes.rows || [];
      } catch (err) {
        console.warn('⚠️ [WA Assistant] Error buscando replacement_parts:', err.message);
      }

      try {
        const condsInv = tokens.map((_, i) => `(name ILIKE $${i + 1} OR category ILIKE $${i + 1} OR COALESCE(compatible,'') ILIKE $${i + 1})`);
        const paramsInv = tokens.map((t) => `%${t}%`);
        const iRes = await dbQuery(
          `SELECT name, category, price, stock
           FROM inventory
           WHERE ${condsInv.join(' AND ')}
           ORDER BY stock DESC, price ASC
           LIMIT 10`,
          paramsInv
        );
        ctx.matchedInventory = iRes.rows || [];
      } catch (err) {
        console.warn('⚠️ [WA Assistant] Error buscando inventory:', err.message);
      }
    }
  }

  if (/(ads|google|campana|clic|saldo|publicidad|pauta|conversion)/.test(norm)) {
    try {
      const snap = await getAccountAlertsSnapshot();
      const bal = computeEffectiveBalance(snap);
      ctx.ads = {
        yesterday: snap.yesterday,
        today: snap.today,
        last7Days: snap.last7Days,
        remainingBalanceArs: bal.amount,
        policyIssues: snap.policyIssues
      };
    } catch {}
  }

  return ctx;
}

async function askNemotronOwnerAssistant(userText, ctx, phoneKey) {
  const apiKey = (
    process.env.NEMOTRON_API_KEY ||
    process.env.NVIDIA_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    ''
  ).trim();
  if (!apiKey) return null;

  const isOpenRouter = apiKey.startsWith('sk-or-') || Boolean(process.env.OPENROUTER_API_KEY);
  const baseUrl = (
    process.env.NEMOTRON_BASE_URL ||
    (isOpenRouter ? 'https://openrouter.ai/api/v1' : 'https://integrate.api.nvidia.com/v1')
  ).replace(/\/+$/, '');

  const customModel = (process.env.NEMOTRON_MODEL || '').trim();
  const candidateModels = isOpenRouter
    ? Array.from(
        new Set(
          [
            customModel,
            'nvidia/nemotron-3.5-lightning:free',
            'nvidia/nemotron-3.5-super-vl:free',
            'openrouter/free'
          ].filter(Boolean)
        )
      )
    : [customModel || 'nvidia/nemotron-3-super-120b-a12b'];

  const arNow = getArNow();
  const history = getChatHistory(phoneKey);
  const systemPrompt = `Sos el asistente personal privado de Montec (servicio técnico y venta de celulares y PC en Mar del Plata, Montes Carballo 943). Hablás con Javier y Ayelén.
Respondé SIEMPRE en español argentino natural, directo y conciso (formato WhatsApp, usando *negritas* y viñetas cortas, máximo ~18 líneas salvo que pida detalle).
Usá ÚNICAMENTE los datos reales del sistema provistos abajo. Si un precio o dato no aparece en el contexto, decilo honestamente sin inventar números.
Reglas clave:
- Si preguntan por un repuesto, quién lo tiene o cuánto cotizar/pasar al cliente, mirá \`supplierCatalogMatches\` (son los catálogos reales de CellStore, Grupo Armar, SmartSupply y SoulFix): indicá claramente el *Proveedor*, si está *En stock*, el *Costo* del repuesto y el *Precio sugerido al cliente* (\`suggestedClientPriceArs\`, que ya incluye la mano de obra y margen de Montec).
- Si preguntan por tareas/compras/agenda, mirá \`pendingTasks\` y \`recentDoneTasks\` (la agenda es compartida entre Javier y Ayelén).
Fecha y hora actual (Argentina): ${arNow.displayDate} ${arNow.displayTime}.

DATOS EN VIVO DE MONTEC:
${JSON.stringify(ctx)}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-8).map((m) => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.parts?.[0]?.text || ''
    })),
    { role: 'user', content: userText }
  ];

  for (const model of candidateModels) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(isOpenRouter ? { 'HTTP-Referer': 'https://taller.montec.ar', 'X-Title': 'Montec Taller' } : {})
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.4,
          max_tokens: 700,
          stream: false
        }),
        signal: AbortSignal.timeout(25000)
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`⚠️ [WA Assistant] OpenRouter/Nemotron (${model}) HTTP ${res.status}:`, errText.slice(0, 180));
        continue;
      }

      const data = await res.json();
      let replyText = data?.choices?.[0]?.message?.content?.trim() || '';
      // Limpiar posibles bloques <think>...</think> de modelos de razonamiento
      replyText = replyText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!replyText) continue;

      history.push({ role: 'user', parts: [{ text: userText }] });
      history.push({ role: 'model', parts: [{ text: replyText }] });
      if (history.length > 16) history.splice(0, history.length - 16);

      return replyText;
    } catch (err) {
      console.warn(`⚠️ [WA Assistant] Error llamando a ${model}:`, err.message);
    }
  }

  return null;
}

async function askGeminiOwnerAssistant(userText, ctx, phoneKey) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const arNow = getArNow();
  const history = getChatHistory(phoneKey);

  const systemPrompt = `Sos el asistente personal privado de Montec (servicio técnico y venta de celulares y PC en Mar del Plata, Montes Carballo 943). Hablás con Javier y Ayelén.
Respondé SIEMPRE en español argentino natural, directo y conciso (formato WhatsApp, usando *negritas* y viñetas cortas, máximo ~18 líneas salvo que pida detalle).
Usá ÚNICAMENTE los datos reales del sistema provistos abajo. Si un precio o dato no aparece en el contexto, decilo honestamente sin inventar números.
Reglas clave:
- Si preguntan por un repuesto, quién lo tiene o cuánto cotizar/pasar al cliente, mirá \`supplierCatalogMatches\` (son los catálogos reales de CellStore, Grupo Armar, SmartSupply y SoulFix): indicá claramente el *Proveedor*, si está *En stock*, el *Costo* del repuesto y el *Precio sugerido al cliente* (\`suggestedClientPriceArs\`, que ya incluye la mano de obra y margen de Montec).
- Si preguntan por tareas/compras/agenda, mirá \`pendingTasks\` y \`recentDoneTasks\` (la agenda es compartida entre Javier y Ayelén).
Fecha y hora actual (Argentina): ${arNow.displayDate} ${arNow.displayTime}.

DATOS EN VIVO DE MONTEC:
${JSON.stringify(ctx)}`;

  const contents = [
    ...history.slice(-8),
    { role: 'user', parts: [{ text: userText }] }
  ];

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 700 }
        }),
        signal: AbortSignal.timeout(20000)
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`⚠️ [WA Assistant] Gemini HTTP ${res.status}:`, errText.slice(0, 160));
      return null;
    }

    const data = await res.json();
    const replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!replyText) return null;

    history.push({ role: 'user', parts: [{ text: userText }] });
    history.push({ role: 'model', parts: [{ text: replyText }] });
    if (history.length > 16) history.splice(0, history.length - 16);

    return replyText;
  } catch (err) {
    console.warn('⚠️ [WA Assistant] Error llamando a Gemini:', err.message);
    return null;
  }
}

function buildFallbackShopReply(userText, ctx) {
  const norm = userText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/(reparacion|pendiente|orden|taller|equipo|trabajo|entregar)/.test(norm)) {
    if (ctx.pendingOrders.length === 0) {
      return '🔧 No tenés órdenes pendientes registradas en este momento en Montec Taller.';
    }
    const lines = [`🔧 *Reparaciones pendientes (${ctx.pendingOrders.length}):*`];
    for (const o of ctx.pendingOrders.slice(0, 12)) {
      const saldoTxt = Number(o.balance_due || 0) > 0 ? ` · Saldo ${fmtArs(o.balance_due)}` : '';
      lines.push(`• *#${o.order_number}* — ${o.device_model} (${o.client_name}) [${o.status}]${saldoTxt}`);
    }
    return lines.join('\n');
  }

  if (/(venta|vendimo|caja|factura|ingreso)/.test(norm)) {
    return [
      '💰 *Ventas Montec:*',
      `• Hoy: *${ctx.salesToday.count}* ventas — *${fmtArs(ctx.salesToday.total)}*`,
      `• Últimos 7 días: *${ctx.sales7d.count}* ventas — *${fmtArs(ctx.sales7d.total)}*`
    ].join('\n');
  }

  if (ctx.supplierCatalogMatches.length > 0) {
    const lines = ['🛠️ *Proveedores y Cotización Montec:*'];
    for (const p of ctx.supplierCatalogMatches.slice(0, 8)) {
      lines.push(
        `• *[${p.provider}]* ${p.name} ${p.inStock ? '✅' : '❌ Sin stock'}\n  Costo: ${fmtArs(
          p.costArs
        )} → *Pasar al cliente: ${fmtArs(p.suggestedClientPriceArs)}*`
      );
    }
    return lines.join('\n');
  }

  if (ctx.matchedParts.length > 0 || ctx.matchedInventory.length > 0) {
    const lines = ['🛠️ *Resultados en catálogo de Montec:*'];
    for (const p of ctx.matchedParts.slice(0, 6)) {
      lines.push(
        `• ${p.raw_name}: *${fmtArs(p.final_price)}* (costo ${fmtArs(p.base_cost)}) ${
          p.in_stock ? '✅' : '⚠️ sin stock'
        }`
      );
    }
    for (const i of ctx.matchedInventory.slice(0, 5)) {
      lines.push(`• [Stock ${i.stock}] ${i.name}: *${fmtArs(i.price)}*`);
    }
    return lines.join('\n');
  }

  return [
    '🤖 Puedo ayudarte con datos reales del local y Google Ads:',
    '• Escribime *"reparaciones pendientes"*, *"ventas de hoy"* o el modelo de un repuesto (ej: *"precio modulo a54"*).',
    '• Comandos Ads: *resumen*, *saldo*, *terminos*, *recarga 25000*.',
    '',
    '_Tip: si cargás `GEMINI_API_KEY` en Railway, además charlamos 100% libre con IA._'
  ].join('\n');
}

async function handleIncomingOwnerCommand({ fromPhone, text }) {
  const authUser = resolveAuthorizedUser(fromPhone);
  if (!authUser) return;
  const authorizedTarget = authUser.phone;
  const senderName = authUser.name;

  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  let reply = null;

  const recargaMatch = normalized.match(/^recarga\s+([0-9.,]+)$/);
  const fijarMatch = normalized.match(/^(?:fijar saldo|saldo)\s+([0-9.,]+)$/);
  const addCompraMatch = text.match(/^(?:comprar|compra)\s+(.+)$/i);
  const addSolucionarMatch = text.match(/^(?:solucionar|arreglar|resolver)\s+(.+)$/i);
  const addTareaMatch = text.match(/^(?:tarea|anotar|agendar|agregar tarea)\s+(.+)$/i);
  const doneTaskMatch = normalized.match(/^(?:hecha|hecho|listo|lista|completar|completada)\s+#?(\d+)$/);
  const delTaskMatch = normalized.match(/^(?:borrar|eliminar)\s+(?:tarea\s+)?#?(\d+)$/);

  if (addCompraMatch) {
    const t = await addTask({ category: 'compra', title: addCompraMatch[1], createdBy: senderName });
    reply = `🛒 *Compra anotada (#${t.id})*\n• ${t.title}\n_Anotado por ${senderName}. Para marcar hecha: *hecha ${t.id}*_`;
    await notifyOtherAuthorizedUsers(
      authorizedTarget,
      `🛒 *${senderName} anotó una compra (#${t.id}):*\n• ${t.title}`
    );
  } else if (addSolucionarMatch) {
    const t = await addTask({ category: 'solucionar', title: addSolucionarMatch[1], createdBy: senderName });
    reply = `🛠️ *Pendiente a solucionar (#${t.id})*\n• ${t.title}\n_Anotado por ${senderName}. Para marcar hecha: *hecha ${t.id}*_`;
    await notifyOtherAuthorizedUsers(
      authorizedTarget,
      `🛠️ *${senderName} anotó algo a solucionar (#${t.id}):*\n• ${t.title}`
    );
  } else if (addTareaMatch) {
    const t = await addTask({ category: 'tarea', title: addTareaMatch[1], createdBy: senderName });
    reply = `📌 *Tarea agendada (#${t.id})*\n• ${t.title}\n_Anotado por ${senderName}. Para marcar hecha: *hecha ${t.id}*_`;
    await notifyOtherAuthorizedUsers(
      authorizedTarget,
      `📌 *${senderName} agendó una tarea (#${t.id}):*\n• ${t.title}`
    );
  } else if (doneTaskMatch) {
    const updated = await completeTask(doneTaskMatch[1], senderName);
    if (updated) {
      reply = `✅ *¡Tarea #${updated.id} completada por ${senderName}!*\n• ${updated.title}`;
      await notifyOtherAuthorizedUsers(
        authorizedTarget,
        `✅ *${senderName} completó la tarea #${updated.id}:*\n• ${updated.title}`
      );
    } else {
      reply = `⚠️ No encontré ninguna tarea con el número *#${doneTaskMatch[1]}*. Escribí *tareas* para ver los números.`;
    }
  } else if (delTaskMatch) {
    const removed = await deleteTask(delTaskMatch[1]);
    reply = removed
      ? `🗑️ *Tarea #${removed.id} eliminada:* ${removed.title}`
      : `⚠️ No encontré ninguna tarea con el número *#${delTaskMatch[1]}*.`;
  } else if (/^(tareas|agenda|lista|compras|pendientes|que hay que hacer)$/.test(normalized)) {
    const pending = await listTasks('pending', 30);
    reply = formatPendingTasksMessage(pending);
  } else if (/^(hechas|completadas|tareas hechas|terminadas)$/.test(normalized)) {
    const done = await listTasks('done', 20);
    reply = formatDoneTasksMessage(done);
  } else if (recargaMatch) {
    const added = Number(recargaMatch[1].replace(/\./g, '').replace(',', '.'));
    if (!isNaN(added) && added > 0) {
      const snap = await getAccountAlertsSnapshot();
      const current = computeEffectiveBalance(snap).amount || 0;
      stateCache.balanceAnchorArs = Math.round(current + added);
      stateCache.balanceAnchorDate = getArNow().dateStr;
      stateCache.lastLowBalanceDate = '';
      stateCache.lastCriticalBalanceDate = '';
      await saveState();
      reply = `✅ *Recarga registrada (+${fmtArs(added)})*\nNuevo saldo estimado: *${fmtArs(
        stateCache.balanceAnchorArs
      )}*.`;
    }
  } else if (fijarMatch) {
    const exact = Number(fijarMatch[1].replace(/\./g, '').replace(',', '.'));
    if (!isNaN(exact) && exact >= 0) {
      stateCache.balanceAnchorArs = Math.round(exact);
      stateCache.balanceAnchorDate = getArNow().dateStr;
      stateCache.lastLowBalanceDate = '';
      stateCache.lastCriticalBalanceDate = '';
      await saveState();
      reply = `✅ *Saldo actualizado:* *${fmtArs(stateCache.balanceAnchorArs)}* (anclado al ${
        getArNow().displayDate
      }).`;
    }
  } else if (/^(resumen|ads|reporte|estado|como va|google ads)$/.test(normalized)) {
    const snap = await getAccountAlertsSnapshot();
    reply = buildDailyReportMessage(snap, getArNow(), '📊 *Reporte en vivo Google Ads — Montec*');
  } else if (/^(saldo|plata|credito|fondos|presupuesto)$/.test(normalized)) {
    const snap = await getAccountAlertsSnapshot();
    reply = buildBalanceMessage(snap);
  } else if (/^(terminos|busquedas|keywords|palabras)$/.test(normalized)) {
    const snap = await getAccountAlertsSnapshot();
    reply = buildSearchTermsMessage(snap);
  } else if (/^(escanear repuestos|actualizar repuestos|scan repuestos)$/.test(normalized)) {
    await sendWhatsAppMessage(
      authorizedTarget,
      '🔄 *Iniciando escaneo en vivo de los 4 proveedores* (CellStore, Grupo Armar, SmartSupply y SoulFix)...\nTe aviso apenas termine (suele tardar 1–2 minutos).',
      'Asistente IA Montec'
    );
    const res = await runDailySupplierScrape({ reason: `whatsapp-${senderName}` });
    if (!res.success) {
      reply = `⚠️ No se pudo ejecutar el escaneo: ${res.error || 'Error desconocido'}`;
    } else {
      const provLines = Object.entries(res.providers || {}).map(
        ([name, info]) =>
          `• ${info.ok ? '✅' : '⚠️'} *${name}:* ${info.count ?? 0} repuestos${
            info.ok ? ` (${info.seconds}s)` : ' (revisar sesión/web)'
          }`
      );
      reply = [
        `✅ *Escaneo completado en ${res.durationSeconds}s*`,
        `📦 Total actualizado: *${res.totalParts} repuestos*`,
        '',
        ...provLines
      ].join('\n');
    }
  } else if (/^(ayuda|menu|comandos)$/.test(normalized)) {
    reply = [
      '🤖 *Asistente IA + Agenda Montec (Javier & Ayelén)*',
      '',
      '📋 *Agenda compartida:*',
      '• *comprar ...* — anota algo para comprar',
      '• *solucionar ...* — anota algo a resolver',
      '• *tarea ...* — anota una tarea general',
      '• *tareas* / *agenda* — ver todo lo pendiente',
      '• *hecha 3* — marcar la #3 como hecha',
      '• *hechas* — ver tareas ya completadas',
      '• *borrar tarea 3* — eliminar la #3',
      '',
      '📊 *Local & Google Ads:*',
      '• Preguntá normal por reparaciones, ventas o precios',
      '• *resumen* / *saldo* / *terminos* / *recarga 25000*',
      '',
      `⏰ Resumen automático todos los días a las ${DAILY_REPORT_TIME} hs.`
    ].join('\n');
  } else {
    // Conversación libre con IA (Nemotron prioritario, luego Gemini, luego fallback directo PostgreSQL)
    const ctx = await fetchLiveShopContext(text);
    const aiReply =
      (await askNemotronOwnerAssistant(text, ctx, authorizedTarget)) ||
      (await askGeminiOwnerAssistant(text, ctx, authorizedTarget));
    reply = aiReply || buildFallbackShopReply(text, ctx);
  }

  if (reply) {
    await sendWhatsAppMessage(authorizedTarget, reply, 'Asistente IA Montec');
  }
}

export async function sendManualGoogleAdsWhatsAppReport(customPhone = '') {
  const target = (customPhone || OWNER_PHONE).replace(/\D/g, '') || OWNER_PHONE;
  const waStatus = getWhatsAppStatus();
  if (waStatus.status !== 'connected') {
    throw new Error('WhatsApp no está conectado en Montec Taller. Escaneá el QR primero.');
  }
  const snap = await getAccountAlertsSnapshot();
  const message = buildDailyReportMessage(snap, getArNow(), '📊 *Reporte Google Ads — Montec*');
  await sendWhatsAppMessage(target, message, 'Javier (Alertas Google Ads)');
  return { sentTo: target, snapshot: snap };
}

async function tickAlerts() {
  if (busy) return;
  busy = true;

  try {
    const waStatus = getWhatsAppStatus();
    if (waStatus.status !== 'connected') return;

    const arNow = getArNow();

    // 1. Resumen matutino diario (08:00 AM AR)
    if (arNow.timeStr === DAILY_REPORT_TIME && stateCache.lastDailyReportDate !== arNow.dateStr) {
      stateCache.lastDailyReportDate = arNow.dateStr;
      await saveState();
      const [snap, pendingTasks] = await Promise.all([
        getAccountAlertsSnapshot(),
        listTasks('pending', 15).catch(() => [])
      ]);
      let msg = buildDailyReportMessage(snap, arNow);
      if (pendingTasks.length > 0) {
        const taskLines = pendingTasks
          .slice(0, 8)
          .map((t) => `• ${categoryIcon(t.category)} *#${t.id}* ${t.title} _(${t.created_by})_`);
        msg += `\n\n📋 *Agenda pendiente (${pendingTasks.length}):*\n${taskLines.join('\n')}`;
      }
      const scanInfo = getLastPartsScanInfo();
      if (scanInfo.totalLoadedInMemory > 0) {
        msg += `\n\n📦 *Catálogo repuestos:* ${scanInfo.totalLoadedInMemory} piezas cargadas${
          scanInfo.lastRunDate ? ` (últ. escaneo: ${scanInfo.lastRunDate})` : ''
        }`;
      }
      await sendWhatsAppMessage(OWNER_PHONE, msg, 'Javier (Resumen Diario Ads)');
      console.log(`📲 [Ads WA Alerts] Resumen diario enviado a ${OWNER_PHONE}`);
      return;
    }

    // 2. Chequeo de saldo bajo y políticas cada 2 horas (solo de 08:00 a 22:00 hs AR)
    const nowMs = Date.now();
    const twoHoursMs = 2 * 60 * 60 * 1000;
    if (
      arNow.hourNum >= 8 &&
      arNow.hourNum <= 22 &&
      nowMs - (stateCache.lastWatchCheckAt || 0) >= twoHoursMs
    ) {
      stateCache.lastWatchCheckAt = nowMs;
      const snap = await getAccountAlertsSnapshot();

      // A) Alerta saldo crítico (< ARS 5.000) o saldo bajo (< ARS 10.000)
      const bal = computeEffectiveBalance(snap);
      if (bal.amount !== null) {
        if (
          bal.amount <= CRITICAL_BALANCE_ARS &&
          stateCache.lastCriticalBalanceDate !== arNow.dateStr
        ) {
          stateCache.lastCriticalBalanceDate = arNow.dateStr;
          stateCache.lastLowBalanceDate = arNow.dateStr;
          await saveState();
          await sendWhatsAppMessage(
            OWNER_PHONE,
            `🚨 *ALERTA CRÍTICA DE SALDO — GOOGLE ADS*\n\nQuedan solo *${fmtArs(
              bal.amount
            )}* en tu cuenta de Montec.\n\nRecargá hoy para evitar que llegue a $0 y se pause/reevalúe la campaña.`,
            'Javier (Alerta Saldo Crítico)'
          );
        } else if (
          bal.amount <= LOW_BALANCE_ARS &&
          stateCache.lastLowBalanceDate !== arNow.dateStr
        ) {
          stateCache.lastLowBalanceDate = arNow.dateStr;
          await saveState();
          await sendWhatsAppMessage(
            OWNER_PHONE,
            `⚠️ *Alerta de saldo bajo — Google Ads*\n\nSaldo prepago actual: *${fmtArs(
              bal.amount
            )}*.\nConviene recargar antes de que llegue a $0 para mantener la campaña corriendo sin pausas.`,
            'Javier (Alerta Saldo Bajo)'
          );
        }
      }

      // B) Alerta si aparece algún problema de política en anuncios activos
      if (snap.policyIssues.length > 0) {
        const key = `${arNow.dateStr}:${snap.policyIssues
          .map((i) => `${i.campaignName}-${i.status}`)
          .join('|')}`;
        if (stateCache.lastPolicyAlertKey !== key) {
          stateCache.lastPolicyAlertKey = key;
          await saveState();
          const detalle = snap.policyIssues
            .map(
              (i) =>
                `• ${i.campaignName}: ${i.status}${i.topics.length ? ` (${i.topics.join(', ')})` : ''}`
            )
            .join('\n');
          await sendWhatsAppMessage(
            OWNER_PHONE,
            `🚨 *ALERTA DE POLÍTICA EN GOOGLE ADS*\n\nSe detectó un problema en tus anuncios activos:\n${detalle}\n\nAvisame en Antigravity para revisarlo antes de tocar nada.`,
            'Javier (Alerta Política Ads)'
          );
        }
      }

      await saveState();
    }
  } catch (err) {
    console.warn('⚠️ [Ads WA Alerts] Error en ciclo:', err.message);
  } finally {
    busy = false;
  }
}

export async function initGoogleAdsWhatsappAlerts({ query, isDbConnected } = {}) {
  dbQuery = query || null;
  dbIsConnected = isDbConnected || (() => false);
  await loadState();
  await ensureTasksTable().catch((err) =>
    console.warn('⚠️ [Ads WA Alerts] Error creando tabla montec_tasks:', err.message)
  );

  registerIncomingMessageHandler(handleIncomingOwnerCommand);

  if (!schedulerTimer) {
    schedulerTimer = setInterval(tickAlerts, 60 * 1000);
  }

  console.log(
    `📲 [Ads WA Alerts] Activo → Destino: ${OWNER_PHONE} | Resumen diario: ${DAILY_REPORT_TIME} hs AR | Alerta saldo < ${fmtArs(
      LOW_BALANCE_ARS
    )}`
  );
}
