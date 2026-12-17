/**
 * SERVICIO BACKEND DE PUBLICACIÓN Y GESTIÓN DE INSTAGRAM (@montec.arg)
 * Meta Graph API v22.0 + ImgBB hosting público
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HISTORY_PATH = path.resolve(__dirname, '../data/instagram_history.json');

const getConfig = () => ({
  igUserId: (process.env.IG_USER_ID || '').trim(),
  igAccessToken: (process.env.IG_ACCESS_TOKEN || '').trim(),
  metaApiVersion: (process.env.META_API_VERSION || 'v22.0').trim(),
  imgbbApiKey: (process.env.IMGBB_API_KEY || '').trim()
});

function readHistory() {
  try {
    if (!fs.existsSync(HISTORY_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendHistory(entry) {
  try {
    const dir = path.dirname(HISTORY_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const list = readHistory();
    list.unshift(entry);
    fs.writeFileSync(HISTORY_PATH, JSON.stringify(list.slice(0, 50), null, 2), 'utf8');
  } catch (err) {
    console.warn('⚠️ No se pudo guardar historial de Instagram:', err.message);
  }
}

async function graphRequest(endpoint, { method = 'GET', params = {} } = {}) {
  const { igAccessToken, metaApiVersion } = getConfig();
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
  const { imgbbApiKey } = getConfig();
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

export async function getInstagramStatus() {
  const { igUserId, igAccessToken, imgbbApiKey } = getConfig();
  const configured = Boolean(igUserId && igAccessToken);

  if (!configured) {
    return {
      connected: false,
      configured: false,
      hasImageHost: Boolean(imgbbApiKey),
      error: 'Faltan IG_USER_ID o IG_ACCESS_TOKEN en el servidor.',
      history: readHistory()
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
      history: readHistory()
    };
  } catch (err) {
    return {
      connected: false,
      configured: true,
      hasImageHost: Boolean(imgbbApiKey),
      error: err.message,
      history: readHistory()
    };
  }
}

export async function publishToInstagram({ type = 'story', imagesBase64 = [], caption = '', title = '' }) {
  const { igUserId, igAccessToken } = getConfig();
  if (!igUserId || !igAccessToken) {
    throw new Error('Instagram no está configurado en el servidor (faltan IG_USER_ID / IG_ACCESS_TOKEN).');
  }
  if (!Array.isArray(imagesBase64) || imagesBase64.length === 0) {
    throw new Error('No se recibió ninguna imagen para publicar.');
  }

  // 1. Subir imágenes a hosting público (ImgBB)
  const publicUrls = [];
  for (const img of imagesBase64) {
    const url = await uploadBase64ToImgBB(img);
    publicUrls.push(url);
  }

  let igMediaId = '';

  // 2. Publicar según tipo
  if (type === 'story') {
    const container = await graphRequest(`${igUserId}/media`, {
      method: 'POST',
      params: {
        media_type: 'STORIES',
        image_url: publicUrls[0]
      }
    });
    await waitForContainer(container.id);
    const published = await graphRequest(`${igUserId}/media_publish`, {
      method: 'POST',
      params: { creation_id: container.id }
    });
    igMediaId = published.id;
  } else if (type === 'carousel' && publicUrls.length >= 2) {
    const childrenIds = [];
    for (const url of publicUrls) {
      const child = await graphRequest(`${igUserId}/media`, {
        method: 'POST',
        params: {
          image_url: url,
          is_carousel_item: 'true'
        }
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
    igMediaId = published.id;
  } else {
    const container = await graphRequest(`${igUserId}/media`, {
      method: 'POST',
      params: {
        image_url: publicUrls[0],
        caption: caption || ''
      }
    });
    await waitForContainer(container.id);
    const published = await graphRequest(`${igUserId}/media_publish`, {
      method: 'POST',
      params: { creation_id: container.id }
    });
    igMediaId = published.id;
  }

  const record = {
    id: igMediaId,
    type,
    title: title || (type === 'story' ? 'Historia' : 'Publicación'),
    caption: type === 'story' ? '' : caption,
    slidesCount: publicUrls.length,
    previewUrl: publicUrls[0],
    publishedAt: new Date().toISOString()
  };

  appendHistory(record);

  return {
    mediaId: igMediaId,
    publicUrls,
    record
  };
}
