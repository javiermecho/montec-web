/**
 * SERVICIO FRONTEND DE ADMINISTRACIÓN Y PUBLICACIÓN DE INSTAGRAM (@montec.arg)
 */

import { getAuthToken } from './api';

const getApiBaseUrl = () => {
  let url = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').trim();
  if (url.endsWith('/')) url = url.slice(0, -1);
  if (!url.endsWith('/api')) url = `${url}/api`;
  return url;
};

export const instagramAdminApi = {
  async getStatus() {
    const token = getAuthToken();
    const res = await fetch(`${getApiBaseUrl()}/instagram/status`, {
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    return res.json();
  },

  async publish({ type, imagesBase64, caption, title }) {
    const token = getAuthToken();
    const res = await fetch(`${getApiBaseUrl()}/instagram/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ type, imagesBase64, caption, title })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudo publicar en Instagram.');
    }
    return data;
  }
};
