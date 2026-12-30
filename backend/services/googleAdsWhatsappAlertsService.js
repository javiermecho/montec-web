/**
 * ALERTAS AUTOMÁTICAS Y CHAT INTERACTIVO DE GOOGLE ADS POR WHATSAPP
 * Emisor: WhatsApp conectado en Montec Taller (2235444991)
 * Destinatario exclusivo: Javier personal (2236336881)
 */

import { getAccountAlertsSnapshot } from './googleAdsService.js';
import {
  sendWhatsAppMessage,
  getWhatsAppStatus,
  registerIncomingMessageHandler
} from './whatsappService.js';

const OWNER_PHONE = (process.env.ADS_ALERT_WHATSAPP || '5492236336881').replace(/\D/g, '');
const AUTHORIZED_PHONES = Array.from(
  new Set(
    [
      OWNER_PHONE,
      '5492233068281',
      ...(process.env.ADS_ALLOWED_WHATSAPPS || '')
        .split(',')
        .map((p) => p.replace(/\D/g, ''))
        .filter(Boolean)
    ].filter((p) => p.length >= 10)
  )
);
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

function resolveAuthorizedPhone(rawIncomingPhone) {
  const cleanIn = String(rawIncomingPhone || '').replace(/\D/g, '');
  if (!cleanIn) return null;
  for (const authPhone of AUTHORIZED_PHONES) {
    const tail = authPhone.slice(-10);
    if (tail.length >= 10 && cleanIn.endsWith(tail)) {
      return authPhone;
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

async function fetchLiveShopContext(userText) {
  const ctx = {
    pendingOrders: [],
    salesToday: { count: 0, total: 0 },
    sales7d: { count: 0, total: 0 },
    matchedParts: [],
    matchedInventory: [],
    ads: null
  };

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

  const model = (
    process.env.NEMOTRON_MODEL ||
    (isOpenRouter ? 'nvidia/llama-3.1-nemotron-70b-instruct' : 'nvidia/nemotron-3-super-120b-a12b')
  ).trim();

  const arNow = getArNow();
  const history = getChatHistory(phoneKey);
  const systemPrompt = `Sos el asistente personal privado de Montec (servicio técnico y venta de celulares y PC en Mar del Plata, Montes Carballo 943).
Respondé SIEMPRE en español argentino natural, directo y conciso (formato WhatsApp, usando *negritas* y viñetas cortas, máximo ~15 líneas salvo que pida detalle).
Usá ÚNICAMENTE los datos reales del sistema provistos abajo. Si un precio o dato no aparece en el contexto, decilo honestamente sin inventar números.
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
      console.warn(`⚠️ [WA Assistant] Nemotron HTTP ${res.status}:`, errText.slice(0, 180));
      return null;
    }

    const data = await res.json();
    let replyText = data?.choices?.[0]?.message?.content?.trim() || '';
    // Limpiar posibles bloques <think>...</think> de modelos de razonamiento
    replyText = replyText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!replyText) return null;

    history.push({ role: 'user', parts: [{ text: userText }] });
    history.push({ role: 'model', parts: [{ text: replyText }] });
    if (history.length > 16) history.splice(0, history.length - 16);

    return replyText;
  } catch (err) {
    console.warn('⚠️ [WA Assistant] Error llamando a Nemotron:', err.message);
    return null;
  }
}

async function askGeminiOwnerAssistant(userText, ctx, phoneKey) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const arNow = getArNow();
  const history = getChatHistory(phoneKey);

  const systemPrompt = `Sos el asistente personal privado de Montec (servicio técnico y venta de celulares y PC en Mar del Plata, Montes Carballo 943).
Respondé SIEMPRE en español argentino natural, directo y conciso (formato WhatsApp, usando *negritas* y viñetas cortas, máximo ~15 líneas salvo que pida detalle).
Usá ÚNICAMENTE los datos reales del sistema provistos abajo. Si un precio o dato no aparece en el contexto, decilo honestamente sin inventar números.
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
  const authorizedTarget = resolveAuthorizedPhone(fromPhone);
  if (!authorizedTarget) return;

  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  let reply = null;

  const recargaMatch = normalized.match(/^recarga\s+([0-9.,]+)$/);
  const fijarMatch = normalized.match(/^(?:fijar saldo|saldo)\s+([0-9.,]+)$/);

  if (recargaMatch) {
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
  } else if (/^(ayuda|menu|comandos)$/.test(normalized)) {
    reply = [
      '🤖 *Asistente IA Montec (solo tu número)*',
      'Podés hablarme normal sobre el local o usar atajos:',
      '• *"¿Qué reparaciones pendientes tengo?"*',
      '• *"¿Cuánto vendimos hoy?"*',
      '• *"¿Cuánto sale el módulo de A54?"*',
      '• *resumen* / *saldo* / *terminos* (Google Ads)',
      '• *recarga 25000* / *fijar saldo 20657*',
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
      const snap = await getAccountAlertsSnapshot();
      const msg = buildDailyReportMessage(snap, arNow);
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
