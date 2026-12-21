/**
 * SERVICIO CENTRALIZADO DE CONEXIÓN CON LA API REST EN RAILWAY
 * montec.ar • Servicio Técnico y Taller Especializado
 */

const getApiBaseUrl = () => {
  let url = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').trim();
  // Si tiene una barra al final, eliminarla para consistencia
  if (url.endsWith('/')) {
    url = url.slice(0, -1);
  }
  // Si la URL no termina en /api, anexarlo automáticamente
  if (!url.endsWith('/api')) {
    url = `${url}/api`;
  }
  return url;
};

const REQUEST_TIMEOUT_MS = 15000;
const AUTH_TOKEN_KEY = 'montec_auth_token_v1';

export function getAuthToken() {
  try {
    return typeof window !== 'undefined' ? (localStorage.getItem(AUTH_TOKEN_KEY) || '') : '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (typeof window === 'undefined') return;
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
      window.dispatchEvent(new Event('montec-auth-changed'));
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      window.dispatchEvent(new Event('montec-auth-changed'));
    }
  } catch {}
}

export function clearAuthToken() {
  setAuthToken('');
}

/**
 * Cliente HTTP unificado con timeout y manejo robusto de excepciones
 */
async function request(endpoint, options = {}) {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const token = getAuthToken();
  const defaultHeaders = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };

  const config = {
    ...options,
    headers: {
      ...defaultHeaders,
      ...options.headers
    },
    signal: controller.signal
  };

  try {
    const response = await fetch(url, config);
    clearTimeout(timeoutId);

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const isExternalIntegrationEndpoint = /^\/(google|analytics|seo|search-console|afip|whatsapp)/i.test(endpoint);
      if (response.status === 401 && !endpoint.startsWith('/auth/') && !isExternalIntegrationEndpoint) {
        clearAuthToken();
      }
      const errorMessage = data?.error || data?.message || `Error del servidor (${response.status})`;
      return {
        success: false,
        status: response.status,
        error: errorMessage,
        data: null
      };
    }

    return {
      success: true,
      status: response.status,
      data: data
    };
  } catch (err) {
    clearTimeout(timeoutId);

    const isTimeout = err.name === 'AbortError';
    const errorText = isTimeout 
      ? 'Tiempo de espera agotado al conectar con el servidor central'
      : (err.message || 'Error de red o servidor no disponible');

    return {
      success: false,
      status: 0,
      isOffline: true,
      error: errorText,
      data: null
    };
  }
}

// ============================================================================
// 1. ESTADO DEL SERVIDOR (HEALTHCHECK)
// ============================================================================

export async function checkServerHealth() {
  const res = await request('/health', { method: 'GET' });
  if (res.success && res.data) {
    return {
      online: true,
      status: 'online',
      database: res.data.database?.connected ?? true,
      service: res.data.service || 'online',
      data: res.data
    };
  }
  return {
    online: false,
    status: 'offline',
    database: false,
    error: res.error
  };
}

// ============================================================================
// 2. MÓDULO DE ÓRDENES DE TALLER (POSTGRESQL)
// ============================================================================

/**
 * Consulta la lista de órdenes activas con filtros opcionales
 */
export async function getOrdenes(filtros = {}) {
  const queryParams = new URLSearchParams();
  if (filtros.status && filtros.status !== 'all') queryParams.append('status', filtros.status);
  if (filtros.search) queryParams.append('search', filtros.search);
  if (filtros.limit) queryParams.append('limit', filtros.limit);

  const qs = queryParams.toString();
  const res = await request(`/orders${qs ? `?${qs}` : ''}`, { method: 'GET' });

  const ordersList = res.data?.orders || res.data?.data || (Array.isArray(res.data) ? res.data : []);
  if (res.success && Array.isArray(ordersList)) {
    return ordersList;
  }
  return [];
}

/**
 * Obtiene el detalle completo de una orden por ID o correlativo
 */
export async function getOrdenById(id) {
  const res = await request(`/orders/${encodeURIComponent(id)}`, { method: 'GET' });
  if (res.success && (res.data?.order || res.data?.data)) {
    return { success: true, order: res.data?.order || res.data?.data };
  }
  return { success: false, error: res.error };
}

/**
 * Consulta pública de seguimiento de una orden (seguro, sin datos privados ni contraseñas)
 * @param {Object} params
 * @param {string} params.order - N° de orden (ej: "MON-1042", "1042")
 * @param {string} [params.dni] - DNI o Teléfono del cliente para validación
 */
export async function trackPublicOrder({ order, dni } = {}) {
  const params = new URLSearchParams();
  if (order) params.append('order', String(order).trim().replace(/^#/, ''));
  if (dni) params.append('dni', String(dni).trim());

  const res = await request(`/public/orders/track?${params.toString()}`, { method: 'GET' });
  if (res.success && (res.data?.order || res.data?.data)) {
    return { 
      success: true, 
      order: res.data?.order || res.data?.data 
    };
  }
  return { 
    success: false, 
    error: res.error || res.data?.error || 'No se pudo consultar el estado de la reparación' 
  };
}

/**
 * Crea una nueva orden en PostgreSQL y devuelve el número correlativo oficial #MON-XXXX
 */
export async function createOrden(orderData) {
  const res = await request('/orders', {
    method: 'POST',
    body: JSON.stringify(orderData)
  });

  if (res.success && res.data?.order) {
    return {
      success: true,
      order: res.data.order,
      orderNumber: res.data.order.orderNumber || res.data.order.order_number
    };
  }
  return { success: false, error: res.error };
}

/**
 * Actualiza el estado técnico de una orden
 */
export async function updateOrdenEstado(id, estadoData) {
  const res = await request(`/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(estadoData)
  });
  return res;
}

/**
 * Actualiza el costo del repuesto e insumos de una orden en PostgreSQL
 */
export async function updateOrdenPartCost(id, partCostData) {
  const res = await request(`/orders/${encodeURIComponent(id)}/part-cost`, {
    method: 'PATCH',
    body: JSON.stringify(partCostData)
  });
  return res;
}

/**
 * Actualiza el presupuesto / precio total acordado de una orden
 */
export async function updateOrdenPresupuesto(id, budgetData) {
  const res = await request(`/orders/${encodeURIComponent(id)}/budget`, {
    method: 'PATCH',
    body: JSON.stringify(budgetData)
  });
  return res;
}

/**
 * Registra un cobro de saldo o seña adicional
 */
export async function updateOrdenPago(id, pagoData) {
  const res = await request(`/orders/${encodeURIComponent(id)}/payments`, {
    method: 'PATCH',
    body: JSON.stringify(pagoData)
  });
  return res;
}

/**
 * Elimina una orden de la base de datos
 */
export async function deleteOrden(id) {
  const res = await request(`/orders/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  return res;
}

// ============================================================================
// 3. MÓDULO DE INVENTARIO Y PRODUCTOS (POSTGRESQL)
// ============================================================================

/**
 * Consulta el catálogo de productos y stock disponible
 */
export async function getProductos(filtros = {}) {
  const queryParams = new URLSearchParams();
  if (filtros.category && filtros.category !== 'Todos') queryParams.append('category', filtros.category);
  if (filtros.inStockOnly) queryParams.append('inStockOnly', 'true');

  const qs = queryParams.toString();
  const res = await request(`/inventory${qs ? `?${qs}` : ''}`, { method: 'GET' });

  const productList = res.data?.products || res.data?.data || (Array.isArray(res.data) ? res.data : []);
  if (res.success && Array.isArray(productList)) {
    return productList;
  }
  return [];
}

/**
 * Crea un nuevo producto en el catálogo
 */
export async function createProducto(productData) {
  const res = await request('/inventory', {
    method: 'POST',
    body: JSON.stringify(productData)
  });
  return res;
}

/**
 * Actualiza un producto existente
 */
export async function updateProducto(id, productData) {
  const res = await request(`/inventory/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(productData)
  });
  return res;
}

/**
 * Elimina un producto del catálogo de inventario
 */
export async function deleteProducto(id) {
  const res = await request(`/inventory/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  return res;
}

// ============================================================================
// 4. MÓDULO DE VENTAS (PUNTO DE VENTA - POS)
// ============================================================================

/**
 * Obtiene el listado de ventas y comprobantes registrados
 */
export async function getVentas(params = {}) {
  const queryParams = new URLSearchParams();
  if (params.date) queryParams.set('date', params.date);
  if (params.limit) queryParams.set('limit', params.limit);
  const qs = queryParams.toString();

  const res = await request(`/sales${qs ? `?${qs}` : ''}`, { method: 'GET' });
  if (res.success && Array.isArray(res.data?.sales)) {
    return res.data.sales;
  }
  return [];
}

/**
 * Registra una venta en el POS y descuenta el stock atómicamente en PostgreSQL
 */
export async function createVenta(ventaData) {
  const res = await request('/sales', {
    method: 'POST',
    body: JSON.stringify(ventaData)
  });

  if (res.success && res.data?.sale) {
    return {
      success: true,
      sale: res.data.sale,
      ticketNumber: res.data.sale.ticketNumber || res.data.sale.ticket_number
    };
  }
  return { success: false, error: res.error };
}

/**
 * Actualiza el tipo de comprobante, número o datos fiscales de una venta
 */
export async function updateVenta(id, updateData) {
  const res = await request(`/sales/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updateData)
  });
  return res;
}

/**
 * Elimina una venta
 */
export async function deleteVenta(id) {
  const res = await request(`/sales/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  return res;
}

// ============================================================================
// 5. MÓDULO DE CONFIGURACIONES Y BACKUP CENTRALIZADO
// ============================================================================

/**
 * Consulta una configuración o catálogo guardado en PostgreSQL (models, issues, pricing_rules, iphone_configs)
 */
export async function getSetting(key) {
  const res = await request(`/settings/${encodeURIComponent(key)}`, { method: 'GET' });
  if (res.success) {
    return res.data?.data;
  }
  return null;
}

/**
 * Guarda o actualiza una configuración en PostgreSQL
 */
export async function saveSetting(key, value) {
  const res = await request(`/settings/${encodeURIComponent(key)}`, {
    method: 'POST',
    body: JSON.stringify({ value })
  });
  return res;
}

/**
 * Descarga el snapshot de backup completo del sistema desde PostgreSQL
 */
export async function getFullBackup() {
  const res = await request('/backup', { method: 'GET' });
  if (res.success && res.data?.backup) {
    return res.data.backup;
  }
  return null;
}

/**
 * Obtiene la configuración comercial, de contacto y de ARCA/AFIP
 */
export async function getBusinessConfig() {
  const res = await request('/business-config', { method: 'GET' });
  if (res.success && res.data?.config) {
    return res.data.config;
  }
  return null;
}

/**
 * Guarda o actualiza la configuración comercial y de AFIP en PostgreSQL
 */
export async function saveBusinessConfig(config) {
  const res = await request('/business-config', {
    method: 'POST',
    body: JSON.stringify({ config })
  });
  return res;
}

/**
 * Prueba REAL de conexión y autenticación con WSAA / WSFEv1 de ARCA (AFIP)
 */
export async function testAfipConnection(afipData = {}) {
  const res = await request('/afip/test-connection', {
    method: 'POST',
    body: JSON.stringify(afipData)
  });
  return res;
}

/**
 * Genera una clave privada RSA 2048 (guardada cifrada en PostgreSQL) y un pedido CSR (.csr) para ARCA
 */
export async function generateAfipCsr(data) {
  const res = await request('/afip/generate-csr', {
    method: 'POST',
    body: JSON.stringify(data)
  });
  return res;
}

/**
 * Sube y valida el certificado (.crt) y opcionalmente la clave privada (.key) de ARCA
 */
export async function uploadAfipCertificate(data) {
  const res = await request('/afip/upload-certificate', {
    method: 'POST',
    body: JSON.stringify(data)
  });
  return res;
}

/**
 * Emite una Factura A/B/C REAL en ARCA (WSFEv1 FECAESolicitar) y la registra en PostgreSQL
 */
export async function emitAfipInvoice(invoiceData) {
  const res = await request('/afip/emit', {
    method: 'POST',
    body: JSON.stringify(invoiceData)
  });
  return res;
}

/**
 * Emite una Nota de Crédito A/B/C REAL en ARCA (WSFEv1 con CbtesAsoc) asociada a una factura emitida
 */
export async function emitAfipCreditNote({ saleId, reason, clientRequestId }) {
  const res = await request('/afip/credit-note', {
    method: 'POST',
    body: JSON.stringify({ saleId, reason, clientRequestId })
  });
  return res;
}

/**
 * Envía un comprobante PDF adjunto por WhatsApp (Baileys)
 */
export async function sendWhatsAppDocument({ phone, pdfBase64, fileName, caption, customerName }) {
  const res = await request('/whatsapp/send-document', {
    method: 'POST',
    body: JSON.stringify({ phone, pdfBase64, fileName, caption, customerName })
  });
  return res;
}

/**
 * Envía un comprobante PDF adjunto por Email (SMTP)
 */
export async function sendInvoiceEmail({ to, subject, text, pdfBase64, fileName }) {
  const res = await request('/afip/send-email', {
    method: 'POST',
    body: JSON.stringify({ to, subject, text, pdfBase64, fileName })
  });
  return res;
}

/**
 * Desactiva la Facturación Electrónica de ARCA
 */
export async function deactivateAfip(options = {}) {
  const res = await request('/afip/deactivate', {
    method: 'POST',
    body: JSON.stringify(options)
  });
  return res;
}

/**
 * Consulta el padrón fiscal o clientes históricos por DNI o CUIT
 */
export async function lookupPadron(docNumber) {
  const clean = String(docNumber || '').replace(/[^0-9]/g, '');
  if (!clean || clean.length < 6) return null;
  const res = await request(`/afip/padron/${encodeURIComponent(clean)}`, { method: 'GET' });
  if (res.success && res.data) {
    return res.data;
  }
  return null;
}

/**
 * Guarda o actualiza un cliente con sus datos fiscales en el padrón
 */
export async function savePadronClient(clientData) {
  const res = await request('/afip/padron/save-client', {
    method: 'POST',
    body: JSON.stringify(clientData)
  });
  return res;
}

// ============================================================================
// 8. GESTIÓN DE GASTOS Y BALANCE MENSUAL
// ============================================================================

/**
 * Obtiene la lista de gastos filtrados por mes, año, categoría, etc.
 */
export async function getGastos(params = {}) {
  const query = new URLSearchParams();
  if (params.month) query.append('month', params.month);
  if (params.year) query.append('year', params.year);
  if (params.categoria && params.categoria !== 'Todas') query.append('categoria', params.categoria);
  if (params.metodo_pago && params.metodo_pago !== 'Todos') query.append('metodo_pago', params.metodo_pago);
  if (params.search) query.append('search', params.search);
  if (params.limit) query.append('limit', params.limit);

  const qs = query.toString();
  const endpoint = `/gastos${qs ? `?${qs}` : ''}`;
  const res = await request(endpoint, { method: 'GET' });
  if (res.success && res.data) {
    return res.data.gastos || [];
  }
  return [];
}

/**
 * Registra un nuevo gasto
 */
export async function createGasto(gastoData) {
  const res = await request('/gastos', {
    method: 'POST',
    body: JSON.stringify(gastoData)
  });
  return res;
}

/**
 * Actualiza un gasto existente
 */
export async function updateGasto(id, gastoData) {
  const res = await request(`/gastos/${id}`, {
    method: 'PUT',
    body: JSON.stringify(gastoData)
  });
  return res;
}

/**
 * Elimina un gasto
 */
export async function deleteGasto(id) {
  const res = await request(`/gastos/${id}`, {
    method: 'DELETE'
  });
  return res;
}

/**
 * Obtiene el balance y cierre mensual consolidado
 */
export async function getMonthlyBalance(month, year) {
  const query = new URLSearchParams();
  if (month) query.append('month', month);
  if (year) query.append('year', year);

  const qs = query.toString();
  const endpoint = `/finances/monthly-balance${qs ? `?${qs}` : ''}`;
  const res = await request(endpoint, { method: 'GET' });
  if (res.success && res.data) {
    return res.data;
  }
  return null;
}

// ============================================================================
// 0. AUTENTICACIÓN Y SESIÓN JWT
// ============================================================================

export async function loginApi(credential, role = 'auto') {
  const res = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ credential, role })
  });
  if (res.success && res.data?.token && res.data?.user) {
    setAuthToken(res.data.token);
    return { success: true, token: res.data.token, user: res.data.user };
  }
  return { success: false, error: res.error || 'Credenciales incorrectas' };
}

export async function verifySessionApi() {
  if (!getAuthToken()) return { success: false, status: 401 };
  const res = await request('/auth/me', { method: 'GET' });
  if (res.success && res.data?.user) {
    if (res.data?.token) {
      try {
        localStorage.setItem(AUTH_TOKEN_KEY, res.data.token);
      } catch {}
    }
    return { success: true, user: res.data.user, status: 200 };
  }
  if (res.status === 401) {
    clearAuthToken();
  }
  return { success: false, status: res.status || 0, isOffline: res.isOffline };
}

export async function verifyAdminApi(credential) {
  const res = await request('/auth/verify-admin', {
    method: 'POST',
    body: JSON.stringify({ credential })
  });
  return { success: Boolean(res.success && res.data?.success), error: res.error };
}

export async function changeCredentialsApi({ newAdminPassword, newOperatorPin }) {
  const res = await request('/auth/change-credentials', {
    method: 'POST',
    body: JSON.stringify({ newAdminPassword, newOperatorPin })
  });
  return { success: Boolean(res.success && res.data?.success), error: res.error, message: res.data?.message };
}

export const api = {
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  loginApi,
  verifySessionApi,
  verifyAdminApi,
  changeCredentialsApi,
  checkServerHealth,
  getOrdenes,
  getOrdenById,
  createOrden,
  updateOrdenEstado,
  updateOrdenPresupuesto,
  updateOrdenPago,
  deleteOrden,
  getProductos,
  createProducto,
  updateProducto,
  deleteProducto,
  getVentas,
  createVenta,
  updateVenta,
  deleteVenta,
  getSetting,
  saveSetting,
  getFullBackup,
  getBusinessConfig,
  saveBusinessConfig,
  testAfipConnection,
  generateAfipCsr,
  uploadAfipCertificate,
  emitAfipInvoice,
  emitAfipCreditNote,
  sendWhatsAppDocument,
  sendInvoiceEmail,
  deactivateAfip,
  lookupPadron,
  savePadronClient,
  getGastos,
  createGasto,
  updateGasto,
  deleteGasto,
  getMonthlyBalance,
  updateOrderCustomer: async (orderId, customerData) => {
    const res = await fetch(`${getApiBaseUrl()}/orders/${encodeURIComponent(orderId)}/customer`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify(customerData)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudieron actualizar los datos del cliente');
    }
    return data;
  },
  getWhatsAppStatus: async () => {
    const res = await fetch(`${getApiBaseUrl()}/whatsapp/status`, {
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    return res.json();
  },
  connectWhatsAppSession: async () => {
    const res = await fetch(`${getApiBaseUrl()}/whatsapp/connect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    return res.json();
  },
  disconnectWhatsAppSession: async () => {
    const res = await fetch(`${getApiBaseUrl()}/whatsapp/disconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    return res.json();
  },
  sendWhatsAppDirect: async (phone, message, customerName = '') => {
    const res = await fetch(`${getApiBaseUrl()}/whatsapp/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({ phone, message, customerName })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudo enviar por WhatsApp directo');
    }
    return data;
  },
  getWhatsAppHistory: async (limit = 100) => {
    const res = await fetch(`${getApiBaseUrl()}/whatsapp/history?limit=${limit}`, {
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudo cargar el historial de WhatsApp');
    }
    return data.logs || [];
  }
};

export default api;

