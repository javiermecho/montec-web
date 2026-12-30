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
const DAILY_REPORT_TIME = (process.env.ADS_DAILY_REPORT_TIME || '08:00').trim();
const LOW_BALANCE_ARS = Number(process.env.ADS_LOW_BALANCE_ARS || 10000);
const CRITICAL_BALANCE_ARS = Number(process.env.ADS_CRITICAL_BALANCE_ARS || 5000);
const STATE_DB_KEY = 'google_ads_wa_alerts_state';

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

function isOwnerPhone(rawIncomingPhone) {
  const cleanIn = String(rawIncomingPhone || '').replace(/\D/g, '');
  const ownerTail = OWNER_PHONE.slice(-10);
  return ownerTail.length >= 10 && cleanIn.endsWith(ownerTail);
}

async function handleIncomingOwnerCommand({ fromPhone, text }) {
  if (!isOwnerPhone(fromPhone)) return;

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
      '🤖 *Asistente Google Ads Montec*',
      'Escribime cualquiera de estas palabras:',
      '• *resumen* — métricas, saldo y estado de anuncios',
      '• *saldo* — saldo prepago disponible y gasto de hoy/ayer',
      '• *terminos* — búsquedas reales de clientes (7 días)',
      '• *recarga 25000* — suma una recarga a tu saldo',
      '• *fijar saldo 20657* — fija tu saldo exacto de Facturación',
      '',
      `⏰ Además te mando el resumen automático todos los días a las ${DAILY_REPORT_TIME} hs y te aviso si el saldo baja de ${fmtArs(LOW_BALANCE_ARS)}.`
    ].join('\n');
  }

  if (reply) {
    await sendWhatsAppMessage(OWNER_PHONE, reply, 'Javier (Alertas Google Ads)');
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
