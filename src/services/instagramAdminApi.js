/**
 * SERVICIO FRONTEND DE ADMINISTRACIÓN, COLA Y AUTOPILOTO DE INSTAGRAM (@montec.arg)
 */

import { getAuthToken } from './api';

const getApiBaseUrl = () => {
  let url = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').trim();
  if (url.endsWith('/')) url = url.slice(0, -1);
  if (!url.endsWith('/api')) url = `${url}/api`;
  return url;
};

async function apiRequest(path, options = {}) {
  const token = getAuthToken();
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Error ${res.status} en servidor de Instagram.`);
  }
  return data;
}

export const instagramAdminApi = {
  getStatus() {
    return apiRequest('/instagram/status');
  },
  publish({ type, imagesBase64, caption, title }) {
    return apiRequest('/instagram/publish', {
      method: 'POST',
      body: JSON.stringify({ type, imagesBase64, caption, title })
    });
  },
  enqueue({ type, imagesBase64, caption, title, scheduledAt }) {
    return apiRequest('/instagram/queue', {
      method: 'POST',
      body: JSON.stringify({ type, imagesBase64, caption, title, scheduledAt })
    });
  },
  removeFromQueue(id) {
    return apiRequest(`/instagram/queue/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },
  updateQueuedItem(id, payload) {
    return apiRequest(`/instagram/queue/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },
  publishQueuedNow(id) {
    return apiRequest(`/instagram/queue/${encodeURIComponent(id)}/publish-now`, {
      method: 'POST'
    });
  },
  saveConfig(config) {
    return apiRequest('/instagram/config', {
      method: 'PUT',
      body: JSON.stringify(config)
    });
  },
  generateAiImage({ prompt, format }) {
    return apiRequest('/instagram/generate-image', {
      method: 'POST',
      body: JSON.stringify({ prompt, format })
    });
  },
  editAiImage({ imageBase64, prompt, format }) {
    return apiRequest('/instagram/edit-image', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, prompt, format })
    });
  },
  generateAiCaption({ title, type, notes }) {
    return apiRequest('/instagram/generate-caption', {
      method: 'POST',
      body: JSON.stringify({ title, type, notes })
    });
  }
};
