/**
 * SERVICIO BACKEND DE PUBLICACIÓN, COLA PERSISTENTE Y AUTOPILOTO 24/7 (@montec.arg)
 * Meta Graph API v22.0 + ImgBB + PostgreSQL (con fallback JSON en local)
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const QUEUE_FILE = path.join(DATA_DIR, 'instagram_queue.json');
const CONFIG_FILE = path.join(DATA_DIR, 'instagram_config.json');

let dbQuery = null;
let dbIsConnected = () => false;
let schedulerTimer = null;
let schedulerBusy = false;

const DEFAULT_CONFIG = {
  enabled: false,
  postDays: [1, 3, 5], // Lun, Mié, Vie (0=Dom..6=Sáb)
  postTime: '11:00',
  storyDays: [1, 2, 3, 4, 5, 6], // Lun a Sáb
  storyTime: '10:15',
  lastPostSlot: '',
  lastStorySlot: ''
};

const getEnvConfig = () => ({
  igUserId: (process.env.IG_USER_ID || '').trim(),
  igAccessToken: (process.env.IG_ACCESS_TOKEN || '').trim(),
  metaApiVersion: (process.env.META_API_VERSION || 'v22.0').trim(),
  imgbbApiKey: (process.env.IMGBB_API_KEY || '').trim()
});

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  try {
    ensureDataDir();
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('⚠️ No se pudo escribir archivo local de Instagram:', err.message);
  }
}

function getArgentinaNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);

  const map = {};
  for (const p of parts) map[p.type] = p.value;

  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = map.hour === '24' ? '00' : map.hour;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${hour}:${map.minute}`;

  return {
    dayOfWeek: weekdayMap[map.weekday] ?? now.getDay(),
    dateStr,
    timeStr,
    slotKey: `${dateStr} ${timeStr}`,
    label: `${map.day}/${map.month}/${map.year} ${timeStr} hs (AR)`
  };
}

// =========================================================================
// PERSISTENCIA (PostgreSQL con fallback a JSON local)
// =========================================================================
async function ensureTables() {
  if (!dbQuery || !dbIsConnected()) return;
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS instagram_queue (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'post',
      title TEXT DEFAULT '',
      caption TEXT DEFAULT '',
      image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT DEFAULT '',
      ig_media_id TEXT DEFAULT '',
      scheduled_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      published_at TIMESTAMPTZ
    );
  `);
  await dbQuery(`
    ALTER TABLE instagram_queue ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
  `);
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS instagram_config (
      id INTEGER PRIMARY KEY DEFAULT 1,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      post_days JSONB NOT NULL DEFAULT '[1,3,5]'::jsonb,
      post_time TEXT NOT NULL DEFAULT '11:00',
      story_days JSONB NOT NULL DEFAULT '[1,2,3,4,5,6]'::jsonb,
      story_time TEXT NOT NULL DEFAULT '10:15',
      last_post_slot TEXT DEFAULT '',
      last_story_slot TEXT DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS instagram_media (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function mapQueueRow(row) {
  let urls = row.image_urls ?? row.imageUrls ?? [];
  if (typeof urls === 'string') {
    try { urls = JSON.parse(urls); } catch { urls = []; }
  }
  return {
    id: row.id,
    type: row.type || 'post',
    title: row.title || '',
    caption: row.caption || '',
    imageUrls: Array.isArray(urls) ? urls : [],
    previewUrl: Array.isArray(urls) && urls.length > 0 ? urls[0] : '',
    slidesCount: Array.isArray(urls) ? urls.length : 0,
    status: row.status || 'pending',
    errorMessage: row.error_message ?? row.errorMessage ?? '',
    igMediaId: row.ig_media_id ?? row.igMediaId ?? '',
    scheduledAt: row.scheduled_at ?? row.scheduledAt ?? null,
    createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
    publishedAt: row.published_at ?? row.publishedAt ?? null
  };
}

export async function getAutopilotConfig() {
  if (dbQuery && dbIsConnected()) {
    try {
      const res = await dbQuery('SELECT * FROM instagram_config WHERE id = 1');
      if (res.rows.length > 0) {
        const r = res.rows[0];
        return {
          enabled: Boolean(r.enabled),
          postDays: Array.isArray(r.post_days) ? r.post_days.map(Number) : DEFAULT_CONFIG.postDays,
          postTime: r.post_time || DEFAULT_CONFIG.postTime,
          storyDays: Array.isArray(r.story_days) ? r.story_days.map(Number) : DEFAULT_CONFIG.storyDays,
          storyTime: r.story_time || DEFAULT_CONFIG.storyTime,
          lastPostSlot: r.last_post_slot || '',
          lastStorySlot: r.last_story_slot || ''
        };
      }
      return { ...DEFAULT_CONFIG };
    } catch (err) {
      console.warn('⚠️ Error leyendo instagram_config de DB:', err.message);
    }
  }
  return { ...DEFAULT_CONFIG, ...readJsonFile(CONFIG_FILE, {}) };
}

export async function updateAutopilotConfig(partial = {}) {
  const current = await getAutopilotConfig();
  const next = {
    enabled: partial.enabled !== undefined ? Boolean(partial.enabled) : current.enabled,
    postDays: Array.isArray(partial.postDays)
      ? [...new Set(partial.postDays.map(Number).filter((d) => d >= 0 && d <= 6))].sort()
      : current.postDays,
    postTime: /^\d{2}:\d{2}$/.test(partial.postTime || '') ? partial.postTime : current.postTime,
    storyDays: Array.isArray(partial.storyDays)
      ? [...new Set(partial.storyDays.map(Number).filter((d) => d >= 0 && d <= 6))].sort()
      : current.storyDays,
    storyTime: /^\d{2}:\d{2}$/.test(partial.storyTime || '') ? partial.storyTime : current.storyTime,
    lastPostSlot: partial.lastPostSlot !== undefined ? String(partial.lastPostSlot) : current.lastPostSlot,
    lastStorySlot: partial.lastStorySlot !== undefined ? String(partial.lastStorySlot) : current.lastStorySlot
  };

  if (dbQuery && dbIsConnected()) {
    await dbQuery(
      `INSERT INTO instagram_config (id, enabled, post_days, post_time, story_days, story_time, last_post_slot, last_story_slot, updated_at)
       VALUES (1, $1, $2::jsonb, $3, $4::jsonb, $5, $6, $7, NOW())
       ON CONFLICT (id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         post_days = EXCLUDED.post_days,
         post_time = EXCLUDED.post_time,
         story_days = EXCLUDED.story_days,
         story_time = EXCLUDED.story_time,
         last_post_slot = EXCLUDED.last_post_slot,
         last_story_slot = EXCLUDED.last_story_slot,
         updated_at = NOW()`,
      [
        next.enabled,
        JSON.stringify(next.postDays),
        next.postTime,
        JSON.stringify(next.storyDays),
        next.storyTime,
        next.lastPostSlot,
        next.lastStorySlot
      ]
    );
  } else {
    writeJsonFile(CONFIG_FILE, next);
  }
  return next;
}

export async function listQueueItems() {
  if (dbQuery && dbIsConnected()) {
    const res = await dbQuery(
      'SELECT * FROM instagram_queue ORDER BY created_at ASC LIMIT 200'
    );
    return res.rows.map(mapQueueRow);
  }
  const items = readJsonFile(QUEUE_FILE, []);
  return Array.isArray(items) ? items.map(mapQueueRow) : [];
}

async function saveQueueItem(item) {
  if (dbQuery && dbIsConnected()) {
    await dbQuery(
      `INSERT INTO instagram_queue (id, type, title, caption, image_urls, status, error_message, ig_media_id, scheduled_at, created_at, published_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         error_message = EXCLUDED.error_message,
         ig_media_id = EXCLUDED.ig_media_id,
         scheduled_at = EXCLUDED.scheduled_at,
         published_at = EXCLUDED.published_at`,
      [
        item.id,
        item.type,
        item.title,
        item.caption,
        JSON.stringify(item.imageUrls),
        item.status,
        item.errorMessage || '',
        item.igMediaId || '',
        item.scheduledAt || null,
        item.createdAt,
        item.publishedAt || null
      ]
    );
    return;
  }
  const items = readJsonFile(QUEUE_FILE, []);
  const idx = items.findIndex((x) => x.id === item.id);
  if (idx >= 0) items[idx] = item;
  else items.push(item);
  writeJsonFile(QUEUE_FILE, items.slice(-150));
}

export async function deleteQueueItem(id) {
  if (dbQuery && dbIsConnected()) {
    await dbQuery('DELETE FROM instagram_queue WHERE id = $1', [id]);
    return;
  }
  const items = readJsonFile(QUEUE_FILE, []).filter((x) => x.id !== id);
  writeJsonFile(QUEUE_FILE, items);
}

// =========================================================================
// META GRAPH API + IMGBB
// =========================================================================
async function graphRequest(endpoint, { method = 'GET', params = {} } = {}) {
  const { igAccessToken, metaApiVersion } = getEnvConfig();
  if (!igAccessToken) {
    throw new Error('Falta configurar IG_ACCESS_TOKEN en las variables de entorno del servidor.');
  }

  const url = new URL(`https://graph.facebook.com/${metaApiVersion}/${endpoint.replace(/^\//, '')}`);
  const allParams = { ...params, access_token: igAccessToken };

  const options = { method };
  if (method === 'GET') {
    for (const [k, v] of Object.entries(allParams)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  } else {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(allParams)) {
      if (v !== undefined && v !== null) body.set(k, String(v));
    }
    options.body = body;
  }

  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok || data.error) {
    const msg = data?.error?.message || JSON.stringify(data);
    throw new Error(`Meta Graph API (${res.status}): ${msg}`);
  }
  return data;
}

async function waitForContainer(creationId, maxAttempts = 12) {
  for (let i = 0; i < maxAttempts; i++) {
    const status = await graphRequest(creationId, {
      method: 'GET',
      params: { fields: 'status_code,status' }
    });
    if (!status.status_code || status.status_code === 'FINISHED') return;
    if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
      throw new Error(`Meta rechazó el archivo (${status.status_code}): ${status.status || ''}`);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error('Tiempo agotado esperando que Instagram procese la imagen.');
}

async function uploadBase64ToImgBB(dataUriOrBase64) {
  const { imgbbApiKey } = getEnvConfig();
  if (!imgbbApiKey) {
    throw new Error('Falta configurar IMGBB_API_KEY en el servidor para subir imágenes públicas.');
  }

  const cleanBase64 = String(dataUriOrBase64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const form = new URLSearchParams();
  form.append('image', cleanBase64);

  const res = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbApiKey)}`, {
    method: 'POST',
    body: form
  });

  const data = await res.json();
  if (!res.ok || !data?.success || !data?.data?.url) {
    throw new Error(`Error subiendo imagen a ImgBB: ${data?.error?.message || JSON.stringify(data)}`);
  }
  return data.data.url;
}

function resolvePublicBaseUrl(requestOriginBase = '') {
  const envPublic = (process.env.PUBLIC_BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (envPublic && /^https:\/\//i.test(envPublic)) return envPublic;

  const railwayDomain = (process.env.RAILWAY_PUBLIC_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (railwayDomain) return `https://${railwayDomain}`;

  const cleanReq = String(requestOriginBase || '').trim().replace(/\/+$/, '');
  if (cleanReq && !/localhost|127\.0\.0\.1/i.test(cleanReq)) {
    return cleanReq.replace(/^http:\/\//i, 'https://');
  }
  return '';
}

async function storeImageSelfHosted(dataUriOrBase64, publicBaseUrl) {
  const match = String(dataUriOrBase64).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const mimeType = match ? match[1] : 'image/jpeg';
  const ext = mimeType.includes('png') ? 'png' : 'jpg';
  const cleanBase64 = String(dataUriOrBase64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  const mediaId = `m_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  if (dbQuery && dbIsConnected()) {
    await ensureTables();
    await dbQuery(
      `INSERT INTO instagram_media (id, mime_type, data) VALUES ($1, $2, $3)`,
      [mediaId, mimeType, buffer]
    );
  } else {
    const mediaDir = path.join(DATA_DIR, 'media');
    if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, `${mediaId}.${ext}`), buffer);
  }

  return `${publicBaseUrl}/api/instagram/media/${mediaId}.${ext}`;
}

export async function getHostedMedia(rawId) {
  const cleanId = String(rawId || '').replace(/\.(jpg|jpeg|png|webp)$/i, '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;

  if (dbQuery && dbIsConnected()) {
    const res = await dbQuery('SELECT mime_type, data FROM instagram_media WHERE id = $1', [cleanId]);
    if (res.rows.length > 0) {
      return { mimeType: res.rows[0].mime_type || 'image/jpeg', buffer: res.rows[0].data };
    }
  }

  const mediaDir = path.join(DATA_DIR, 'media');
  for (const ext of ['jpg', 'png', 'jpeg', 'webp']) {
    const filePath = path.join(mediaDir, `${cleanId}.${ext}`);
    if (fs.existsSync(filePath)) {
      const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';
      return { mimeType, buffer: fs.readFileSync(filePath) };
    }
  }
  return null;
}

async function hostImageForInstagram(dataUriOrBase64, requestOriginBase = '') {
  const publicBase = resolvePublicBaseUrl(requestOriginBase);
  if (publicBase) {
    return storeImageSelfHosted(dataUriOrBase64, publicBase);
  }
  return uploadBase64ToImgBB(dataUriOrBase64);
}

async function publishPublicUrlsToInstagram({ type, imageUrls, caption }) {
  const { igUserId, igAccessToken } = getEnvConfig();
  if (!igUserId || !igAccessToken) {
    throw new Error('Instagram no está configurado en el servidor (faltan IG_USER_ID / IG_ACCESS_TOKEN).');
  }
  if (!Array.isArray(imageUrls) || imageUrls.length === 0) {
    throw new Error('No hay imágenes para publicar.');
  }

  if (type === 'story') {
    const container = await graphRequest(`${igUserId}/media`, {
      method: 'POST',
      params: { media_type: 'STORIES', image_url: imageUrls[0] }
    });
    await waitForContainer(container.id);
    const published = await graphRequest(`${igUserId}/media_publish`, {
      method: 'POST',
      params: { creation_id: container.id }
    });
    return published.id;
  }

  if (type === 'carousel' && imageUrls.length >= 2) {
    const childrenIds = [];
    for (const url of imageUrls) {
      const child = await graphRequest(`${igUserId}/media`, {
        method: 'POST',
        params: { image_url: url, is_carousel_item: 'true' }
      });
      await waitForContainer(child.id);
      childrenIds.push(child.id);
    }
    const carousel = await graphRequest(`${igUserId}/media`, {
      method: 'POST',
      params: {
        media_type: 'CAROUSEL',
        children: childrenIds.join(','),
        caption: caption || ''
      }
    });
    await waitForContainer(carousel.id);
    const published = await graphRequest(`${igUserId}/media_publish`, {
      method: 'POST',
      params: { creation_id: carousel.id }
    });
    return published.id;
  }

  const container = await graphRequest(`${igUserId}/media`, {
    method: 'POST',
    params: { image_url: imageUrls[0], caption: caption || '' }
  });
  await waitForContainer(container.id);
  const published = await graphRequest(`${igUserId}/media_publish`, {
    method: 'POST',
    params: { creation_id: container.id }
  });
  return published.id;
}

// =========================================================================
// OPERACIONES PRINCIPALES EXPUESTAS AL API
// =========================================================================
function parseScheduledAtArgentina(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  // Si viene de <input type="datetime-local"> ("YYYY-MM-DDTHH:mm"), asumimos hora Argentina (-03:00)
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(str) ? `${str}-03:00` : str;
  const dt = new Date(normalized);
  return isNaN(dt.getTime()) ? null : dt.toISOString();
}

export async function enqueueInstagramItem({
  type = 'post',
  imagesBase64 = [],
  caption = '',
  title = '',
  scheduledAt = null,
  publicBaseUrl = ''
}) {
  if (!Array.isArray(imagesBase64) || imagesBase64.length === 0) {
    throw new Error('Falta al menos una imagen para agregar a la cola.');
  }

  const imageUrls = [];
  for (const img of imagesBase64) {
    const url = await hostImageForInstagram(img, publicBaseUrl);
    imageUrls.push(url);
  }

  const item = mapQueueRow({
    id: `ig_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    type,
    title: title || (type === 'story' ? 'Historia' : 'Publicación'),
    caption: type === 'story' ? '' : caption,
    image_urls: imageUrls,
    status: 'pending',
    error_message: '',
    ig_media_id: '',
    scheduled_at: parseScheduledAtArgentina(scheduledAt),
    created_at: new Date().toISOString(),
    published_at: null
  });

  await saveQueueItem(item);
  return item;
}

export async function publishQueuedItemNow(id) {
  const all = await listQueueItems();
  const item = all.find((x) => x.id === id);
  if (!item) {
    throw new Error('No se encontró ese elemento en la cola.');
  }

  try {
    const mediaId = await publishPublicUrlsToInstagram({
      type: item.type,
      imageUrls: item.imageUrls,
      caption: item.caption
    });

    const updated = {
      ...item,
      status: 'published',
      errorMessage: '',
      igMediaId: mediaId,
      publishedAt: new Date().toISOString()
    };
    await saveQueueItem(updated);
    return { mediaId, record: updated };
  } catch (err) {
    const failed = {
      ...item,
      status: 'failed',
      errorMessage: err.message
    };
    await saveQueueItem(failed);
    throw err;
  }
}

export async function publishToInstagram({
  type = 'story',
  imagesBase64 = [],
  caption = '',
  title = '',
  publicBaseUrl = ''
}) {
  const item = await enqueueInstagramItem({ type, imagesBase64, caption, title, publicBaseUrl });
  return publishQueuedItemNow(item.id);
}

export async function getInstagramStatus() {
  const { igUserId, igAccessToken, imgbbApiKey } = getEnvConfig();
  const configured = Boolean(igUserId && igAccessToken);
  const [config, allItems] = await Promise.all([
    getAutopilotConfig(),
    listQueueItems().catch(() => [])
  ]);

  const queue = allItems.filter((x) => x.status === 'pending' || x.status === 'failed');
  const history = allItems
    .filter((x) => x.status === 'published')
    .sort((a, b) => new Date(b.publishedAt || b.createdAt) - new Date(a.publishedAt || a.createdAt))
    .slice(0, 30);

  const serverTimeAR = getArgentinaNow().label;

  if (!configured) {
    return {
      connected: false,
      configured: false,
      hasImageHost: Boolean(imgbbApiKey),
      error: 'Faltan IG_USER_ID o IG_ACCESS_TOKEN en el servidor.',
      config,
      queue,
      history,
      recentMedia: [],
      serverTimeAR
    };
  }

  try {
    const profile = await graphRequest(igUserId, {
      method: 'GET',
      params: { fields: 'id,username,name,followers_count,media_count,profile_picture_url' }
    });

    let recentMedia = [];
    try {
      const mediaRes = await graphRequest(`${igUserId}/media`, {
        method: 'GET',
        params: {
          fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp',
          limit: 6
        }
      });
      recentMedia = Array.isArray(mediaRes.data) ? mediaRes.data : [];
    } catch {
      recentMedia = [];
    }

    return {
      connected: true,
      configured: true,
      hasImageHost: Boolean(imgbbApiKey),
      profile,
      recentMedia,
      config,
      queue,
      history,
      serverTimeAR
    };
  } catch (err) {
    return {
      connected: false,
      configured: true,
      hasImageHost: Boolean(imgbbApiKey),
      error: err.message,
      config,
      queue,
      history,
      recentMedia: [],
      serverTimeAR
    };
  }
}

// =========================================================================
// AUTOPILOTO 24/7 (corre cada 60 segundos dentro del backend de Railway)
// =========================================================================
async function tickAutopilot() {
  if (schedulerBusy) return;
  schedulerBusy = true;

  try {
    const allItems = await listQueueItems();
    const pending = allItems.filter((x) => x.status === 'pending');

    // 0. Publicar primero ítems con FECHA Y HORA EXACTA vencida (siempre activos)
    const nowMs = Date.now();
    const dueScheduled = pending.filter(
      (x) => x.scheduledAt && !isNaN(new Date(x.scheduledAt).getTime()) && new Date(x.scheduledAt).getTime() <= nowMs
    );
    for (const item of dueScheduled) {
      try {
        console.log(`🗓️ [Instagram Programado] Publicando ${item.type} agendado: "${item.title}"...`);
        await publishQueuedItemNow(item.id);
        console.log(`🚀 [Instagram Programado] ¡Publicado en @montec.arg!`);
      } catch (err) {
        console.error(`❌ [Instagram Programado] Error publicando "${item.title}":`, err.message);
      }
    }

    const config = await getAutopilotConfig();
    if (!config.enabled) return;

    const now = getArgentinaNow();
    // Los turnos genéricos del autopiloto solo consumen ítems SIN fecha fija
    const unscheduledPending = pending.filter((x) => !x.scheduledAt);

    // 1. Revisar turno de POST / CARRUSEL
    if (
      config.postDays.includes(now.dayOfWeek) &&
      now.timeStr === config.postTime &&
      config.lastPostSlot !== now.slotKey
    ) {
      await updateAutopilotConfig({ lastPostSlot: now.slotKey });
      const nextPost = unscheduledPending.find((x) => x.type === 'post' || x.type === 'carousel');
      if (nextPost) {
        console.log(`🤖 [Instagram Autopiloto] Publicando ${nextPost.type}: "${nextPost.title}"...`);
        await publishQueuedItemNow(nextPost.id);
        console.log(`🚀 [Instagram Autopiloto] ¡Post publicado en @montec.arg!`);
      } else {
        console.log(`ℹ️ [Instagram Autopiloto] Turno de post (${now.slotKey}), pero no hay posts pendientes en cola.`);
      }
    }

    // 2. Revisar turno de HISTORIA
    if (
      config.storyDays.includes(now.dayOfWeek) &&
      now.timeStr === config.storyTime &&
      config.lastStorySlot !== now.slotKey
    ) {
      await updateAutopilotConfig({ lastStorySlot: now.slotKey });
      const nextStory = unscheduledPending.find((x) => x.type === 'story');
      if (nextStory) {
        console.log(`🤖 [Instagram Autopiloto] Publicando historia: "${nextStory.title}"...`);
        await publishQueuedItemNow(nextStory.id);
        console.log(`🚀 [Instagram Autopiloto] ¡Historia publicada en @montec.arg!`);
      } else {
        console.log(`ℹ️ [Instagram Autopiloto] Turno de historia (${now.slotKey}), pero no hay historias pendientes en cola.`);
      }
    }
  } catch (err) {
    console.error('❌ [Instagram Autopiloto] Error en ciclo:', err.message);
  } finally {
    schedulerBusy = false;
  }
}

// =========================================================================
// GENERACIÓN DE IMÁGENES CON IA (Gemini Nano Banana + fallback gratuito Flux)
// =========================================================================
export async function generateAiImage({ prompt = '', format = 'post' }) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt || cleanPrompt.length < 3) {
    throw new Error('Escribí una descripción de la imagen que querés generar.');
  }

  const isStory = format === 'story';
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  const aspectHint = isStory ? 'vertical 9:16 composition for Instagram Story' : 'vertical 4:5 portrait composition for Instagram Post';
  const enhancedPrompt = `${cleanPrompt}. Professional studio photography, clean commercial lighting, high detail, subtle dark tech workshop aesthetic with warm orange accents, ${aspectHint}, no watermark, no random garbled text.`;

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  // 1) Si hay GEMINI_API_KEY en Railway, usar Gemini Nano Banana 2.1 (Interactions API)
  if (geminiKey) {
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: {
          'x-goog-api-key': geminiKey,
          'Content-Type': 'application/json',
          'Api-Revision': '2026-05-20'
        },
        body: JSON.stringify({
          model: 'gemini-nano-banana-2.1',
          input: [{ type: 'text', text: enhancedPrompt }]
        })
      });

      if (res.ok) {
        const data = await res.json();
        const directImg = data?.output_image?.data;
        const outputPart = Array.isArray(data?.outputs)
          ? data.outputs.find((o) => o?.type === 'image' && o?.data)
          : null;
        const b64 = directImg || outputPart?.data;
        const mime = data?.output_image?.mime_type || outputPart?.mime_type || 'image/png';
        if (b64) {
          return {
            imageBase64: `data:${mime};base64,${b64}`,
            provider: 'gemini-nano-banana-2.1'
          };
        }
      } else {
        const errTxt = await res.text().catch(() => '');
        console.warn(`⚠️ Gemini image API devolvió ${res.status}, usando fallback Flux:`, errTxt.slice(0, 160));
      }
    } catch (err) {
      console.warn('⚠️ Error llamando a Gemini image API, usando fallback Flux:', err.message);
    }
  }

  // 2) Fallback gratuito sin API key (Pollinations Flux)
  const seed = Math.floor(Math.random() * 1000000);
  const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
    enhancedPrompt
  )}?width=${width}&height=${height}&nologo=true&enhance=true&model=flux&seed=${seed}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(pollUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'MontecInstagramStudio/1.0' }
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`El generador gratuito devolvió HTTP ${res.status}. Probá de nuevo o cargá GEMINI_API_KEY en Railway.`);
    }

    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      throw new Error('El generador no devolvió una imagen válida. Intentá de nuevo en unos segundos.');
    }

    const arrayBuf = await res.arrayBuffer();
    const base64 = Buffer.from(arrayBuf).toString('base64');
    return {
      imageBase64: `data:${contentType};base64,${base64}`,
      provider: 'flux-free'
    };
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') {
      throw new Error('La generación tardó demasiado. Probá con una descripción más corta.');
    }
    throw err;
  }
}

export async function initInstagramService({ query, isDbConnected } = {}) {
  dbQuery = query || null;
  dbIsConnected = isDbConnected || (() => false);

  try {
    await ensureTables();
    const cfg = await getAutopilotConfig();
    console.log(
      `📸 [Instagram] Servicio listo (${dbIsConnected() ? 'PostgreSQL' : 'JSON local'}) · Autopiloto: ${
        cfg.enabled ? 'ACTIVO' : 'PAUSADO'
      }`
    );
  } catch (err) {
    console.warn('⚠️ [Instagram] Error inicializando tablas:', err.message);
  }

  if (!schedulerTimer) {
    schedulerTimer = setInterval(tickAutopilot, 60 * 1000);
    // Primer chequeo suave a los 15 segundos
    setTimeout(tickAutopilot, 15 * 1000);
  }
}
