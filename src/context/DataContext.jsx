import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { MODELS_DATABASE, ISSUE_TYPES, MINIMUM_REPAIR_PRICES, getMinimumRepairPrice, getRepairTimeInfo } from '../data/repairData';
import { ACCESSORIES_DATABASE } from '../data/accessoriesData';
import { fetchDolarBlueRate, DEFAULT_FALLBACK_RATE } from '../services/dolarService';
import { calculateModuleEstimate, calculateAndroidPartEstimate, PRICING_RULES } from '../services/partsPricingEngine';
import { 
  getIphoneGenerationInfo,
  getIphoneModalities,
  IPHONE_SCREEN_MODALITIES_PRE_11,
  IPHONE_SCREEN_MODALITIES_POST_11,
  IPHONE_BATTERY_MODALITIES_PRE_XS,
  IPHONE_BATTERY_MODALITIES_POST_XS,
  buildDefaultIphoneConfigs,
  getMontecIphoneMarginUsd,
  getGuildPlacaCost,
  getGuildBateriaCost,
  getGuildTapaCost
} from '../data/iphonePricingData';
import { api } from '../services/api';
import { getDeviceSecurity } from '../components/taller/PatternLockInput';

const DataContext = createContext(null);

const STORAGE_KEYS = {
  MODELS: 'montec_models_v7', // v7: catálogo limpio y canónico de teléfonos reales (sin conectores FPC, sin cadenas compuestas)
  ISSUES: 'montec_issues_v5', // v5: pisos separados Android e iPhone ($55k en placa, $35k en tapa Android, térmico y SSD en PC)
  ACCESSORIES: 'montec_accessories_v2', // v2 para actualizar datos de fotos
  INVENTORY: 'montec_inventory_v1', // Inventario general de accesorios y productos
  SALES: 'montec_sales_v1', // Registro de ventas del Punto de Venta (POS)
  PRICING_RULES: 'montec_pricing_rules_v1', // Reglas de márgenes y mano de obra Android
  IPHONE_CONFIGS: 'montec_iphone_configs_v3', // v3: Modalidades condicionales por modelo iPhone (Baterías pre-XS vs post-XS, Pantallas pre-11 vs post-11)
  AUTH: 'montec_admin_auth',
  EMPLOYEE_AUTH: 'montec_employee_auth_v1',
  ORDERS: 'montec_repair_orders_v1',
  BUSINESS_CONFIG: 'montec_business_config_v1',
  EXPENSES: 'montec_expenses_v1'
};

export const DEFAULT_BUSINESS_CONFIG = {
  business: {
    fantasyName: 'MONTEC',
    legalName: 'MONTEC SERVICIO TÉCNICO',
    googleBusinessName: 'Montec - Servicio Técnico Celulares',
    googleMapsUrl: 'https://maps.app.goo.gl/83JQkwGBdY3tLGtd7',
    latitude: -37.9578329,
    longitude: -57.5701852,
    cuit: '',
    iibb: '',
    ivaCondition: 'Monotributo', // Monotributo | Responsable Inscripto | Exento
    startActivityDate: '',
    address: 'Montes Carballo 943',
    city: 'Mar del Plata',
    state: 'Buenos Aires',
    zipCode: 'B7600',
    country: 'Argentina'
  },
  contact: {
    supportPhone: '+54 9 223 544-4991',
    technicalWhatsapp: '+54 9 223 544-4991',
    quotationWhatsapp: '+54 9 223 544-4991',
    googleMapsUrl: 'https://maps.app.goo.gl/83JQkwGBdY3tLGtd7',
    instagramUrl: 'https://instagram.com/montec.arg',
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
    tipoComprobanteDefault: '11', // Factura C (11), Factura B (6), Factura A (1)
    claveFiscalCuit: '',
    claveFiscalPassword: '',
    lastTested: null
  },
  whatsappTemplates: {
    quotationWeb: '¡Hola {local}! Estuve cotizando en la web la reparación de mi {equipo} ({falla}):\n\n📱 *Equipo:* {equipo}\n🛠️ *Falla:* {falla}{detalles_repuesto}\n💰 *Presupuesto estimativo web:* {precio}\n⏱️ *Tiempo estimado de trabajo:* {tiempo}\n🛡️ *Garantía:* {garantia}\n\nQuisiera consultar disponibilidad o coordinar un turno para llevarlo al local de {direccion}.',
    orderReceived: '¡Hola {cliente}! 👋 Te contactamos de *{local}*.\n\n📋 *ORDEN DE REPARACIÓN:* {orden}\n📱 *Equipo:* {equipo}\n🛠️ *Trabajo a realizar:* {falla}\n💰 *Total Acordado:* {total}\n💵 *Seña Recibida:* {sena}\n⚖️ *Saldo al Retirar:* {saldo}\n⏱️ *Plazo estimado:* {fecha_entrega}\n📍 *Taller:* {direccion}, {ciudad}\n🛡️ *Garantía:* {garantia}\n\n🔍 *Seguí el estado de tu reparación en vivo desde acá:*\n{link_seguimiento}\n\nTe avisaremos por este medio cuando tu equipo esté en mesa de trabajo o listo para retirar. ¡Gracias por confiar en {local}!',
    orderReady: '¡Hola {cliente}! 🎉 Te informamos desde *{local}* que tu equipo *{equipo}* (Orden *{orden}*) ya está *REPARADO* y listo para retirar en nuestro local de {direccion}.\n\n⚖️ *Saldo restante a abonar:* {saldo}\n📍 *Dirección:* {direccion}, {ciudad}\n⏱️ *Horarios:* {horarios}\n🔍 *Ficha de seguimiento y saldo:* {link_seguimiento}\n\n¡Te esperamos para entregártelo probado y con su garantía escrita!',
    orderWaitingAuth: '¡Hola {cliente}! 👋 Te contactamos de *{local}* por tu equipo *{equipo}* (Orden *{orden}*).\n\n🔬 *Diagnóstico técnico realizado:* {informe_tecnico}\n💰 *Presupuesto total estimado:* {total}\n🔍 *Ficha de la orden:* {link_seguimiento}\n\n¿Nos confirmás si estás de acuerdo para comenzar la reparación?',
    orderWaitingPart: '¡Hola {cliente}! Te avisamos desde *{local}* que tu equipo *{equipo}* (Orden *{orden}*) se encuentra a la espera del ingreso del repuesto correspondiente desde el distribuidor para continuar con la reparación.\n\n🔍 *Seguí el estado en vivo:* {link_seguimiento}\n\nApenas ingrese la pieza a mesa de trabajo te mantendremos informado. ¡Muchas gracias por tu paciencia!',
    orderInProgress: '¡Hola {cliente}! Te avisamos de *{local}* que tu equipo *{equipo}* (Orden *{orden}*) ha ingresado a *mesa de trabajo* y nuestro técnico ya está trabajando en su reparación.\n\n🔍 *Seguimiento en vivo:* {link_seguimiento}\n\nTe notificaremos apenas esté listo.',
    orderNoRepair: '¡Hola {cliente}! Te contactamos de *{local}* respecto a tu equipo *{equipo}* (Orden *{orden}*).\n\nTe informamos que el equipo ya está disponible para retirar en nuestro local de {direccion}.\n📋 *Informe:* {informe_tecnico}\n📍 *Retiro:* {direccion}, {ciudad} ({horarios}).\n🔍 *Ficha de orden:* {link_seguimiento}',
    orderDelivered: '¡Hola {cliente}! Te agradecemos por confiar en *{local}* para la reparación de tu *{equipo}* (Orden *{orden}*).\n\n🛡️ *Garantía escrita activa:* {garantia}.\n🔍 *Ficha y comprobante digital:* {link_seguimiento}\n\nCualquier consulta estamos a tu entera disposición. ¡Que disfrutes tu equipo!'
  }
};

/**
 * Helper para sustituir de manera segura etiquetas dinámicas {variable} en plantillas
 */
export function formatWhatsAppTemplate(template, vars = {}) {
  if (!template) return '';
  const mergedVars = {
    ...vars,
    link_estado: vars.link_estado || vars.link_seguimiento || '',
    link_seguimiento: vars.link_seguimiento || vars.link_estado || ''
  };
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    return mergedVars[key] !== undefined && mergedVars[key] !== null ? String(mergedVars[key]) : '';
  });
}

const DEFAULT_PRICING_RULES = {
  minLaborArs: 30000,
  maxMarginArs: 80000,
  markupMultiplier: 2.0
};

export function DataProvider({ children }) {
  // 1. Modelos de equipos
  const [models, setModels] = useState(() => {
    try {
      // Limpiar versiones obsoletas para forzar actualización con el catálogo limpio
      localStorage.removeItem('montec_models_v6');
      localStorage.removeItem('montec_models_v5');
      localStorage.removeItem('montec_models_v4');
      localStorage.removeItem('montec_models_v3');
      localStorage.removeItem('montec_models_v2');
      localStorage.removeItem('montec_models_v1');

      const saved = localStorage.getItem(STORAGE_KEYS.MODELS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= MODELS_DATABASE.length) {
          return parsed;
        }
      }
      return MODELS_DATABASE;
    } catch {
      return MODELS_DATABASE;
    }
  });

  // 2. Fallas y precios de reparación
  const [issues, setIssues] = useState(() => {
    try {
      localStorage.removeItem('montec_issues_v4');
      localStorage.removeItem('montec_issues_v3');
      localStorage.removeItem('montec_issues_v2');
      localStorage.removeItem('montec_issues_v1');
      const saved = localStorage.getItem(STORAGE_KEYS.ISSUES);
      return saved ? JSON.parse(saved) : ISSUE_TYPES;
    } catch {
      return ISSUE_TYPES;
    }
  });

  // 3. Catálogo de Inventario & Accesorios
  const [inventory, setInventory] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.INVENTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
      // Fallback: verificar si había accesorios guardados en versiones anteriores
      const savedAcc = localStorage.getItem(STORAGE_KEYS.ACCESSORIES);
      if (savedAcc) {
        const parsed = JSON.parse(savedAcc);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item, idx) => {
            const def = ACCESSORIES_DATABASE[idx] || {};
            return {
              ...def,
              ...item,
              sku: item.sku || def.sku || `SKU-${idx + 101}`,
              barcode: item.barcode || def.barcode || `779123400${idx + 101}`,
              costPrice: Number(item.costPrice || def.costPrice || Math.round((item.price || 10000) * 0.45)),
              price: Number(item.price || def.price || 15000),
              stock: item.stock !== undefined ? Number(item.stock) : (def.stock ?? 10),
              minStock: item.minStock !== undefined ? Number(item.minStock) : (def.minStock ?? 3),
              visibleInWeb: item.visibleInWeb !== undefined ? Boolean(item.visibleInWeb) : true
            };
          });
        }
      }
      return ACCESSORIES_DATABASE;
    } catch {
      return ACCESSORIES_DATABASE;
    }
  });

  // Guardar siempre el inventario en localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.INVENTORY, JSON.stringify(inventory));
      // Mantener sincronizado STORAGE_KEYS.ACCESSORIES para compatibilidad
      localStorage.setItem(STORAGE_KEYS.ACCESSORIES, JSON.stringify(inventory));
    } catch (e) {
      console.error('Error guardando inventario en localStorage:', e);
    }
  }, [inventory]);

  // accessories es un alias reactivo que alimenta el catálogo público filtrando los visibles
  const accessories = inventory.filter(item => item.visibleInWeb !== false);

  // 3.1 Ventas y movimientos de caja del Punto de Venta (POS)
  const [sales, setSales] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SALES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(sales));
    } catch (e) {
      console.error('Error guardando ventas en localStorage:', e);
    }
  }, [sales]);

  // 3.2 Gastos operativos y egresos del taller
  const [expenses, setExpenses] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.EXPENSES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
    } catch (e) {
      console.error('Error guardando gastos en localStorage:', e);
    }
  }, [expenses]);

  // 4. Estado de autenticación del administrador (validado con JWT)
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(() => {
    try {
      if (!api.getAuthToken()) return false;
      const sessionStr = localStorage.getItem('montec_auth_session_v2');
      if (sessionStr) {
        const session = JSON.parse(sessionStr);
        if (session && session.role === 'admin') return true;
      }
      return false;
    } catch {
      return false;
    }
  });

  // 4.1 Estado de autenticación de empleados / taller (validado con JWT)
  const [isEmployeeAuthenticated, setIsEmployeeAuthenticated] = useState(() => {
    return Boolean(api.getAuthToken() && localStorage.getItem('montec_auth_session_v2'));
  });

  // 4.2 Órdenes de reparación de taller
  const [orders, setOrders] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ORDERS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  });

  // 5. Estado de apertura del modal de admin
  const [isAdminOpen, setIsAdminOpen] = useState(() => {
    try {
      const sessionStr = localStorage.getItem('montec_auth_session_v2');
      if (sessionStr) {
        const session = JSON.parse(sessionStr);
        if (session && session.role === 'admin') {
          const pref = sessionStorage.getItem('montec_taller_view_preference');
          return pref !== 'mostrador';
        }
      }
      return false;
    } catch {
      return false;
    }
  });

  // 5.1 Estado de apertura del modal de cotizador interactivo
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);

  // 5.2 Estado de apertura del sistema de taller / mostrador
  const [isTallerOpen, setIsTallerOpen] = useState(() => {
    return typeof window !== 'undefined' && (window.location.hash === '#taller' || window.location.hash === '#empleados');
  });

  // Escuchar cambios de hash para abrir módulo taller directamente
  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash === '#taller' || window.location.hash === '#empleados') {
        setIsTallerOpen(true);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // 6. Cotización del Dólar Blue Venta (Bluelytics API)
  const [dolarRate, setDolarRate] = useState(DEFAULT_FALLBACK_RATE);
  const [dolarInfo, setDolarInfo] = useState({
    rate: DEFAULT_FALLBACK_RATE,
    lastUpdate: null,
    isLive: false,
    fromCache: false,
    loading: true
  });

  const updateDolar = async () => {
    try {
      const res = await fetchDolarBlueRate();
      if (res && res.rate) {
        setDolarRate(res.rate);
        setDolarInfo({
          rate: res.rate,
          lastUpdate: res.lastUpdate,
          isLive: res.isLive,
          fromCache: res.fromCache,
          loading: false
        });
      }
    } catch (e) {
      console.warn('⚠️ Error actualizando cotización de dólar:', e);
      setDolarInfo(prev => ({ ...prev, loading: false }));
    }
  };

  useEffect(() => {
    updateDolar();
    const interval = setInterval(updateDolar, 30 * 60 * 1000); // Actualización cada 30 min
    return () => clearInterval(interval);
  }, []);

  // 6.1 Monitoreo de Conexión con Railway / PostgreSQL
  const [serverStatus, setServerStatus] = useState('checking'); // 'checking' | 'online' | 'offline'
  const [serverHealth, setServerHealth] = useState(null);
  const isSyncingRef = useRef(false);

  const syncWithServer = async (silent = false) => {
    if (isSyncingRef.current) return false;
    isSyncingRef.current = true;
    try {
      if (!silent) setServerStatus('checking');
      const health = await api.checkServerHealth();
      
      if (health && (health.online || health.status === 'online')) {
        setServerStatus('online');
        setServerHealth(health);

        // Helper para normalizar ordenes y asegurar compatibilidad de campos
        const normalizeOrderData = (ord) => {
          if (!ord) return ord;
          const customerObj = ord.customer || ord.client || {};
          const statusVal = ord.status || ord.service?.status || 'received';
          const sec = getDeviceSecurity(ord.device, ord.service);

          const rawPartCost = ord.partCost ?? ord.service?.partCost ?? ord.service_data?.partCost ?? 0;
          const partCostNum = Number(rawPartCost);
          const cleanPartCost = (!isNaN(partCostNum) && partCostNum >= 0) ? partCostNum : 0;
          const cleanPartSupplier = ord.partSupplier || ord.service?.partSupplier || ord.service_data?.partSupplier || '';
          const cleanPartName = ord.partName || ord.service?.partName || ord.service_data?.partName || '';
          const aestheticCondition = ord.device?.aestheticCondition 
            || ord.device?.aesthetic 
            || ord.device?.estadoEstetico 
            || ord.aestheticCondition 
            || ord.estadoEstetico 
            || ord.detallesEsteticos 
            || '';

          return {
            ...ord,
            partCost: cleanPartCost,
            partSupplier: cleanPartSupplier,
            partName: cleanPartName,
            status: statusVal,
            customer: {
              ...customerObj,
              name: customerObj.name || ord.clientName || 'Cliente Mostrador',
              phone: customerObj.phone || ord.clientPhone || ''
            },
            client: customerObj,
            device: {
              ...(ord.device || {}),
              model: ord.device?.model || ord.deviceModel || 'Dispositivo',
              color: ord.device?.color || ord.color || '',
              aestheticCondition: aestheticCondition,
              patternLock: sec.patternLock || ord.device?.patternLock || ord.service?.patternLock || '',
              pinLock: sec.pin || ord.device?.pinLock || ord.service?.pinLock || '',
              security: sec
            },
            service: {
              ...(ord.service || {}),
              partCost: cleanPartCost,
              partSupplier: cleanPartSupplier,
              partName: cleanPartName,
              status: statusVal,
              requestedRepair: ord.service?.requestedRepair || ord.service?.issue || ord.issue || 'Reparación',
              patternLock: sec.patternLock || ord.service?.patternLock || ''
            }
          };
        };

        // 1. Sincronizar órdenes desde PostgreSQL en segundo plano (solo si hay sesión autenticada)
        if (api.getAuthToken()) {
        try {
          const remoteOrders = await api.getOrdenes();
          if (Array.isArray(remoteOrders) && remoteOrders.length > 0) {
            const normalizedRemote = remoteOrders.map(normalizeOrderData);
            setOrders(prev => {
              // Si hay órdenes reales en PostgreSQL, filtramos la orden de ejemplo de muestra inicial
              const filteredPrev = prev.filter(o => o.id !== 'order-sample-1' && o.orderNumber !== '#MON-1041');
              
              // MERGE INTELIGENTE: Si la orden en el servidor tiene partCost 0 o vacío, pero localmente
              // ya tenía un costo asignado, preservar el costo local para no perderlo por latencia.
              // Igualmente preservar aestheticCondition si el backend no lo devolvió.
              const merged = normalizedRemote.map(serverOrd => {
                const localMatch = filteredPrev.find(l => l.orderNumber === serverOrd.orderNumber || String(l.id) === String(serverOrd.id));
                const localAesthetic = localMatch?.device?.aestheticCondition || localMatch?.aestheticCondition || '';
                const finalAesthetic = serverOrd.device?.aestheticCondition || localAesthetic;

                let updatedOrd = serverOrd;
                if (finalAesthetic && !serverOrd.device?.aestheticCondition) {
                  updatedOrd = {
                    ...updatedOrd,
                    device: {
                      ...(updatedOrd.device || {}),
                      aestheticCondition: finalAesthetic
                    }
                  };
                }

                if (localMatch && (!serverOrd.partCost || serverOrd.partCost === 0) && localMatch.partCost > 0) {
                  updatedOrd = {
                    ...updatedOrd,
                    partCost: localMatch.partCost,
                    partSupplier: localMatch.partSupplier || serverOrd.partSupplier,
                    partName: localMatch.partName || serverOrd.partName,
                    service: {
                      ...(updatedOrd.service || {}),
                      partCost: localMatch.partCost,
                      partSupplier: localMatch.partSupplier || serverOrd.service?.partSupplier,
                      partName: localMatch.partName || serverOrd.service?.partName
                    }
                  };
                }
                return updatedOrd;
              });

              filteredPrev.forEach(localOrd => {
                if (!merged.some(m => m.orderNumber === localOrd.orderNumber || String(m.id) === String(localOrd.id))) {
                  merged.push(normalizeOrderData(localOrd));
                }
              });
              try {
                localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        } catch (e) {
          console.warn('⚠️ No se pudieron cargar órdenes de PostgreSQL:', e);
        }
        }

        // 2. Sincronizar productos de inventario desde PostgreSQL si existen
        try {
          const remoteProducts = await api.getProductos();
          if (Array.isArray(remoteProducts) && remoteProducts.length > 0) {
            setInventory(prev => {
              const merged = [...remoteProducts];
              try {
                localStorage.setItem(STORAGE_KEYS.INVENTORY, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        } catch (e) {
          console.warn('⚠️ No se pudo sincronizar inventario de PostgreSQL:', e);
        }

        // 2.b Sincronizar Ventas y Comprobantes Comerciales desde PostgreSQL (fuente única de verdad)
        if (api.getAuthToken()) {
        try {
          const remoteSales = await api.getVentas();
          if (Array.isArray(remoteSales)) {
            setSales(prev => {
              const normalizeTicket = (val) => String(val || '').trim().toUpperCase();
              const remoteReqIds = new Set(remoteSales.map(s => s.clientRequestId).filter(Boolean));
              const remoteTickets = new Set(
                remoteSales.flatMap(s => [normalizeTicket(s.ticketNumber), normalizeTicket(s.documentNumber)]).filter(Boolean)
              );

              // Conservar de localStorage únicamente ventas pendientes de sincronizar que aún no estén en PostgreSQL
              const pendingLocal = prev.filter(s => {
                if (!s || !s.pendingSync) return false;
                if (s.clientRequestId && remoteReqIds.has(s.clientRequestId)) return false;
                const tkt = normalizeTicket(s.ticketNumber);
                const doc = normalizeTicket(s.documentNumber);
                if (tkt && remoteTickets.has(tkt)) return false;
                if (doc && remoteTickets.has(doc)) return false;
                return true;
              });

              const merged = [...pendingLocal, ...remoteSales].sort(
                (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
              );
              try {
                localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        } catch (e) {
          console.warn('⚠️ No se pudo sincronizar ventas de PostgreSQL:', e);
        }
        }

        // 2.c Sincronizar Gastos Operativos desde PostgreSQL (solo autenticado)
        if (api.getAuthToken()) {
        try {
          const remoteGastos = await api.getGastos({ limit: 1000 });
          if (Array.isArray(remoteGastos)) {
            setExpenses(prev => {
              // PostgreSQL es la fuente oficial. Guardar en mapa por ID
              const map = new Map();
              remoteGastos.forEach(g => {
                map.set(String(g.id), g);
              });

              // Solo conservar de prev gastos offline pendientes (exp-) que AÚN NO existan en Postgres
              prev.forEach(localG => {
                const isTemp = String(localG.id).startsWith('exp-');
                if (isTemp) {
                  const alreadySaved = remoteGastos.some(rg => 
                    rg.concepto?.toLowerCase() === localG.concepto?.toLowerCase() &&
                    Math.abs(Number(rg.monto) - Number(localG.monto)) < 0.01 &&
                    Math.abs(new Date(rg.fecha || 0).getTime() - new Date(localG.fecha || 0).getTime()) < 300000
                  );
                  if (!alreadySaved) {
                    map.set(String(localG.id), localG);
                  }
                }
              });

              // Limpieza de duplicados accidentales (mismo concepto, monto y minuto)
              const rawList = Array.from(map.values());
              const uniqueList = [];
              const seenContent = new Set();

              for (const item of rawList) {
                const dateKey = item.fecha ? new Date(item.fecha).toISOString().slice(0, 16) : '';
                const fingerprint = `${(item.concepto || '').toLowerCase().trim()}_${Number(item.monto)}_${item.categoria}_${dateKey}`;
                
                if (seenContent.has(fingerprint)) {
                  // Si ya existe pero el actual tiene ID numérico y el previo era exp-, reemplazar
                  const existingIdx = uniqueList.findIndex(u => {
                    const uDate = u.fecha ? new Date(u.fecha).toISOString().slice(0, 16) : '';
                    return `${(u.concepto || '').toLowerCase().trim()}_${Number(u.monto)}_${u.categoria}_${uDate}` === fingerprint;
                  });
                  if (existingIdx !== -1 && String(uniqueList[existingIdx].id).startsWith('exp-') && !String(item.id).startsWith('exp-')) {
                    uniqueList[existingIdx] = item;
                  }
                  continue;
                }

                seenContent.add(fingerprint);
                uniqueList.push(item);
              }

              uniqueList.sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
              try {
                localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(uniqueList));
              } catch (e) {}
              return uniqueList;
            });
          }
        } catch (e) {
          console.warn('⚠️ No se pudo sincronizar gastos de PostgreSQL:', e);
        }
        }

        // 3. Sincronizar y Respaldar Modelos Soportados en PostgreSQL
        try {
          const remoteModels = await api.getSetting('models');
          if (Array.isArray(remoteModels) && remoteModels.length > 0) {
            setModels(remoteModels);
            try {
              localStorage.setItem(STORAGE_KEYS.MODELS, JSON.stringify(remoteModels));
            } catch (e) {}
          } else {
            // Backup inicial en PostgreSQL
            api.saveSetting('models', models).catch(() => {});
          }
        } catch (e) {
          console.warn('⚠️ Error sincronizando modelos de PostgreSQL:', e);
        }

        // 4. Sincronizar y Respaldar Precios y Tipos de Falla en PostgreSQL
        try {
          const remoteIssues = await api.getSetting('issues');
          if (Array.isArray(remoteIssues) && remoteIssues.length > 0) {
            setIssues(remoteIssues);
            try {
              localStorage.setItem(STORAGE_KEYS.ISSUES, JSON.stringify(remoteIssues));
            } catch (e) {}
          } else {
            // Backup inicial en PostgreSQL
            api.saveSetting('issues', issues).catch(() => {});
          }
        } catch (e) {
          console.warn('⚠️ Error sincronizando fallas/precios de PostgreSQL:', e);
        }

        // 5. Sincronizar Reglas de Precios y Márgenes en PostgreSQL
        try {
          const remotePricing = await api.getSetting('pricing_rules');
          if (remotePricing && typeof remotePricing === 'object' && remotePricing.markupMultiplier) {
            setPricingRules(remotePricing);
            try {
              localStorage.setItem(STORAGE_KEYS.PRICING_RULES, JSON.stringify(remotePricing));
            } catch (e) {}
          } else {
            api.saveSetting('pricing_rules', pricingRules).catch(() => {});
          }
        } catch (e) {}

        // 6. Sincronizar Configuraciones de iPhone en PostgreSQL
        try {
          const remoteIphoneConfigs = await api.getSetting('iphone_configs');
          if (remoteIphoneConfigs && typeof remoteIphoneConfigs === 'object') {
            setIphoneConfigs(remoteIphoneConfigs);
            try {
              localStorage.setItem(STORAGE_KEYS.IPHONE_CONFIGS, JSON.stringify(remoteIphoneConfigs));
            } catch (e) {}
          } else {
            api.saveSetting('iphone_configs', iphoneConfigs).catch(() => {});
          }
        } catch (e) {}

        // 7. Sincronizar Configuración de Negocio, Horarios, Plantillas y AFIP en PostgreSQL
        try {
          const remoteBusinessConfig = await api.getBusinessConfig();
          if (remoteBusinessConfig && typeof remoteBusinessConfig === 'object') {
            setBusinessConfig(prev => {
              const merged = {
                business: { ...DEFAULT_BUSINESS_CONFIG.business, ...(remoteBusinessConfig.business || {}) },
                contact: { ...DEFAULT_BUSINESS_CONFIG.contact, ...(remoteBusinessConfig.contact || {}) },
                hours: { ...DEFAULT_BUSINESS_CONFIG.hours, ...(prev?.hours || {}), ...(remoteBusinessConfig.hours || {}) },
                afip: { ...DEFAULT_BUSINESS_CONFIG.afip, ...(remoteBusinessConfig.afip || {}) },
                whatsappTemplates: {
                  ...DEFAULT_BUSINESS_CONFIG.whatsappTemplates,
                  ...(prev?.whatsappTemplates || {}),
                  ...(remoteBusinessConfig.whatsappTemplates || {})
                }
              };
              try {
                if (prev && JSON.stringify(prev) === JSON.stringify(merged)) {
                  return prev;
                }
                localStorage.setItem(STORAGE_KEYS.BUSINESS_CONFIG, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        } catch (e) {}

        return true;
      } else {
        setServerStatus('offline');
        setServerHealth(null);
        return false;
      }
    } catch (err) {
      setServerStatus('offline');
      setServerHealth(null);
      return false;
    } finally {
      isSyncingRef.current = false;
    }
  };

  useEffect(() => {
    syncWithServer();
    // Polling inteligente cada 10 segundos para sincronización instantánea entre celular y PC
    const syncInterval = setInterval(() => syncWithServer(true), 10 * 1000);
    const handleOnline = () => syncWithServer();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncWithServer(true);
      }
    };
    const handleAuthChanged = () => {
      if (api.getAuthToken()) {
        syncWithServer();
      } else {
        setIsAdminAuthenticated(false);
        setIsEmployeeAuthenticated(false);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('montec-auth-changed', handleAuthChanged);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(syncInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('montec-auth-changed', handleAuthChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // 7. Reglas de márgenes y mano de obra (Android / Global)
  const [pricingRules, setPricingRules] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PRICING_RULES);
      return saved ? { ...DEFAULT_PRICING_RULES, ...JSON.parse(saved) } : DEFAULT_PRICING_RULES;
    } catch {
      return DEFAULT_PRICING_RULES;
    }
  });

  const updatePricingRules = (newRules) => {
    setPricingRules(prev => {
      const updated = { ...prev, ...newRules };
      try {
        localStorage.setItem(STORAGE_KEYS.PRICING_RULES, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('pricing_rules', updated).catch(() => {});
      return updated;
    });
  };

  const resetPricingRules = () => {
    setPricingRules(DEFAULT_PRICING_RULES);
    try {
      localStorage.setItem(STORAGE_KEYS.PRICING_RULES, JSON.stringify(DEFAULT_PRICING_RULES));
    } catch (e) {}
    api.saveSetting('pricing_rules', DEFAULT_PRICING_RULES).catch(() => {});
  };

  // 8. Configuración especializada de iPhone (Mano de obra y microelectrónica por modelo)
  const [iphoneConfigs, setIphoneConfigs] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.IPHONE_CONFIGS);
      return saved ? JSON.parse(saved) : buildDefaultIphoneConfigs();
    } catch {
      return buildDefaultIphoneConfigs();
    }
  });

  const updateIphoneConfig = (modelId, newFields) => {
    setIphoneConfigs(prev => {
      const updated = {
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          ...newFields
        }
      };
      try {
        localStorage.setItem(STORAGE_KEYS.IPHONE_CONFIGS, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('iphone_configs', updated).catch(() => {});
      return updated;
    });
  };

  const resetIphoneConfigs = () => {
    const defaults = buildDefaultIphoneConfigs();
    setIphoneConfigs(defaults);
    try {
      localStorage.setItem(STORAGE_KEYS.IPHONE_CONFIGS, JSON.stringify(defaults));
    } catch (e) {}
    api.saveSetting('iphone_configs', defaults).catch(() => {});
  };

  // 8.1 Configuración de Local, Facturación y ARCA (AFIP)
  const [businessConfig, setBusinessConfig] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BUSINESS_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          business: { ...DEFAULT_BUSINESS_CONFIG.business, ...(parsed.business || {}) },
          contact: { ...DEFAULT_BUSINESS_CONFIG.contact, ...(parsed.contact || {}) },
          hours: { ...DEFAULT_BUSINESS_CONFIG.hours, ...(parsed.hours || {}) },
          afip: { ...DEFAULT_BUSINESS_CONFIG.afip, ...(parsed.afip || {}) },
          whatsappTemplates: { ...DEFAULT_BUSINESS_CONFIG.whatsappTemplates, ...(parsed.whatsappTemplates || {}) }
        };
      }
      return DEFAULT_BUSINESS_CONFIG;
    } catch {
      return DEFAULT_BUSINESS_CONFIG;
    }
  });

  const updateBusinessConfig = async (newConfig) => {
    const base = businessConfig || DEFAULT_BUSINESS_CONFIG;
    const merged = {
      business: {
        ...(base.business || DEFAULT_BUSINESS_CONFIG.business),
        ...(newConfig?.business || {})
      },
      contact: {
        ...(base.contact || DEFAULT_BUSINESS_CONFIG.contact),
        ...(newConfig?.contact || {})
      },
      hours: {
        ...(base.hours || DEFAULT_BUSINESS_CONFIG.hours),
        ...(newConfig?.hours || {})
      },
      afip: {
        ...(base.afip || DEFAULT_BUSINESS_CONFIG.afip),
        ...(newConfig?.afip || {})
      },
      whatsappTemplates: {
        ...(base.whatsappTemplates || DEFAULT_BUSINESS_CONFIG.whatsappTemplates),
        ...(newConfig?.whatsappTemplates || {})
      }
    };

    setBusinessConfig(merged);
    try {
      localStorage.setItem(STORAGE_KEYS.BUSINESS_CONFIG, JSON.stringify(merged));
    } catch (e) {}

    try {
      await api.saveBusinessConfig(merged);
    } catch (err) {
      console.warn('⚠️ No se pudo sincronizar configuración con el servidor:', err);
      throw err;
    }
  };

  const resetBusinessConfig = () => {
    setBusinessConfig(DEFAULT_BUSINESS_CONFIG);
    try {
      localStorage.setItem(STORAGE_KEYS.BUSINESS_CONFIG, JSON.stringify(DEFAULT_BUSINESS_CONFIG));
    } catch (e) {}
    api.saveBusinessConfig(DEFAULT_BUSINESS_CONFIG).catch(() => {});
  };

  // ============================================================================
  // AUTENTICACIÓN DE PANELES CONTRA BACKEND (JWT + SCRYPT)
  // ============================================================================

  // Autenticación por Clave Administrador
  const loginAdmin = async (pin) => {
    const cleanPin = (pin || '').trim();
    if (!cleanPin) return false;
    const res = await api.loginApi(cleanPin, 'admin');
    if (res.success && res.user?.role === 'admin') {
      localStorage.setItem('montec_auth_session_v2', JSON.stringify(res.user));
      localStorage.setItem(STORAGE_KEYS.AUTH, 'true');
      localStorage.setItem(STORAGE_KEYS.EMPLOYEE_AUTH, 'true');
      setIsAdminAuthenticated(true);
      setIsEmployeeAuthenticated(true);
      return true;
    }
    return false;
  };

  const logoutAdmin = () => {
    api.clearAuthToken();
    setIsAdminAuthenticated(false);
    localStorage.removeItem(STORAGE_KEYS.AUTH);
    localStorage.removeItem('montec_auth_session_v2');
  };

  // Autenticación por Clave Empleados / Taller
  const loginEmployee = async (pin) => {
    const cleanPin = (pin || '').trim();
    if (!cleanPin) return false;
    const res = await api.loginApi(cleanPin, 'auto');
    if (res.success && res.user) {
      localStorage.setItem('montec_auth_session_v2', JSON.stringify(res.user));
      localStorage.setItem(STORAGE_KEYS.EMPLOYEE_AUTH, 'true');
      setIsEmployeeAuthenticated(true);
      if (res.user.role === 'admin') {
        localStorage.setItem(STORAGE_KEYS.AUTH, 'true');
        setIsAdminAuthenticated(true);
      }
      return true;
    }
    return false;
  };

  const logoutEmployee = () => {
    api.clearAuthToken();
    setIsEmployeeAuthenticated(false);
    setIsAdminAuthenticated(false);
    localStorage.removeItem(STORAGE_KEYS.EMPLOYEE_AUTH);
    localStorage.removeItem(STORAGE_KEYS.AUTH);
    localStorage.removeItem('montec_auth_session_v2');
  };

  // Helper para persistir clientes en el padrón / base de datos general de clientes
  const saveClientToPadron = (customer) => {
    if (!customer) return;
    const name = (customer.name || '').trim();
    if (!name || name.toUpperCase() === 'CONSUMIDOR FINAL') return;

    const docClean = String(customer.docNumber || customer.cuit || '').replace(/[^0-9]/g, '');
    const phoneClean = String(customer.phone || '').replace(/[^0-9]/g, '');
    const targetDoc = docClean || phoneClean;
    if (!targetDoc) return;

    if (api && typeof api.savePadronClient === 'function') {
      api.savePadronClient({
        name: name.toUpperCase(),
        docType: customer.docType || (docClean.length === 11 ? 'CUIT' : 'DNI'),
        docNumber: targetDoc,
        taxCondition: customer.taxCondition || 'Consumidor Final',
        phone: customer.phone || '',
        email: customer.email || '',
        address: customer.address || ''
      }).catch(() => null);
    }
  };

  // --- Operaciones de Órdenes de Reparación ---
  const createRepairOrder = async (orderData) => {
    // Registrar automáticamente cliente en padrón general
    saveClientToPadron(orderData.customer || orderData.client);

    const cleanPartCost = Math.max(0, Number(orderData.partCost ?? orderData.service?.partCost ?? 0) || 0);
    const cleanPartSupplier = (orderData.partSupplier || orderData.service?.partSupplier || '').trim();
    const cleanPartName = (orderData.partName || orderData.service?.partName || '').trim();

    // 1. Intentar registrar en PostgreSQL mediante Railway si la API está accesible
    try {
      const response = await api.createOrden({
        client: {
          name: orderData.customer?.name || orderData.client?.name || 'Cliente Mostrador',
          phone: orderData.customer?.phone || orderData.client?.phone || '',
          docNumber: orderData.customer?.docNumber || '',
          docType: orderData.customer?.docType || 'DNI',
          email: orderData.customer?.email || '',
          address: orderData.customer?.address || '',
          internalNotes: orderData.customer?.internalNotes || ''
        },
        device: {
          model: orderData.device?.model || '',
          brand: orderData.device?.brand || '',
          type: orderData.device?.type || 'Smartphone',
          imei: orderData.device?.imei || '',
          color: orderData.device?.color || '',
          aestheticCondition: orderData.device?.aestheticCondition || orderData.device?.aesthetic || orderData.aestheticCondition || '',
          patternLock: orderData.device?.security?.patternSequence?.join('-') || orderData.device?.patternLock || '',
          pinLock: orderData.device?.security?.pin || orderData.device?.pinLock || '',
          security: orderData.device?.security || {},
          checklist: orderData.device?.checklist || {}
        },
        service: {
          requestedRepair: orderData.service?.requestedRepair || '',
          issue: orderData.service?.requestedRepair || orderData.service?.issue || '',
          diagnosis: orderData.service?.diagnosis || '',
          budgetTotal: parseFloat(orderData.service?.budgetTotal || 0),
          deposit: parseFloat(orderData.service?.deposit || 0),
          balanceDue: parseFloat(orderData.service?.balanceDue || 0),
          warranty: orderData.service?.warranty || '90 días de garantía escrita',
          status: orderData.status || orderData.service?.status || 'received',
          technician: orderData.service?.technician || orderData.technician || 'Sin Asignar',
          partCost: cleanPartCost,
          partSupplier: cleanPartSupplier,
          partName: cleanPartName
        },
        partCost: cleanPartCost,
        partSupplier: cleanPartSupplier,
        operator: orderData.service?.technician || 'Operador Mostrador'
      });

      if (response && response.success && response.order) {
        const savedOrder = {
          ...orderData,
          id: String(response.order.id),
          orderNumber: response.order.orderNumber, // Ej: #MON-1042 oficial desde PostgreSQL
          createdAt: response.order.createdAt || new Date().toISOString(),
          updatedAt: response.order.updatedAt || new Date().toISOString(),
          status: response.order.service?.status || 'received',
          isFacturada: Boolean(orderData.isFacturada || orderData.service?.isFacturada || response.order.isFacturada),
          facturaNumero: orderData.facturaNumero || orderData.service?.facturaNumero || response.order.facturaNumero || '',
          partCost: cleanPartCost,
          partSupplier: cleanPartSupplier,
          partName: cleanPartName,
          customer: {
            ...orderData.customer,
            name: response.order.client?.name || orderData.customer?.name,
            phone: response.order.client?.phone || orderData.customer?.phone
          },
          device: {
            ...orderData.device,
            model: response.order.device?.model || orderData.device?.model,
            aestheticCondition: orderData.device?.aestheticCondition || response.order.device?.aestheticCondition || ''
          },
          service: {
            ...orderData.service,
            ...response.order.service,
            isFacturada: Boolean(orderData.isFacturada || orderData.service?.isFacturada || response.order.isFacturada),
            facturaNumero: orderData.facturaNumero || orderData.service?.facturaNumero || response.order.facturaNumero || '',
            partCost: cleanPartCost,
            partSupplier: cleanPartSupplier,
            partName: cleanPartName
          },
          logs: response.order.logs || [
            {
              timestamp: new Date().toISOString(),
              action: `Recepción e ingreso de orden a taller (PostgreSQL)${cleanPartCost > 0 ? ` - Costo repuesto: $${cleanPartCost.toLocaleString('es-AR')}` : ''}`,
              status: 'received'
            }
          ]
        };

        // Si se recibió una seña o pago por adelantado, registrar en Caja Diaria / Ventas
        const depositAmount = parseFloat(savedOrder.service?.deposit || 0);
        if (depositAmount > 0) {
          const cleanNum = (savedOrder.orderNumber || '').replace(/[^0-9]/g, '');
          const isDepositInvoiced = Boolean(savedOrder.isFacturada);
          const depositDocNum = savedOrder.facturaNumero || `#REC-SEÑA-${cleanNum || Date.now()}`;

          const depositReqId = `deposit-${savedOrder.id || Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const depositSale = {
            id: `sale-deposit-${savedOrder.id || Date.now()}`,
            clientRequestId: depositReqId,
            pendingSync: true,
            ticketNumber: depositDocNum,
            documentType: isDepositInvoiced ? 'factura_c' : 'recibo',
            documentNumber: depositDocNum,
            isDeposit: true,
            isBudget: false,
            orderId: savedOrder.id,
            orderRef: savedOrder.orderNumber,
            client: savedOrder.customer,
            customer: {
              name: savedOrder.customer?.name || 'Cliente Mostrador',
              phone: savedOrder.customer?.phone || '',
              docNumber: savedOrder.customer?.docNumber || ''
            },
            items: [
              {
                id: `dep-${savedOrder.id}`,
                name: `Seña / Anticipo: ${savedOrder.service?.requestedRepair || 'Reparación'} (${savedOrder.device?.brand || ''} ${savedOrder.device?.model || ''}) - Orden ${savedOrder.orderNumber}`,
                category: 'Servicio Técnico / Taller',
                price: depositAmount,
                quantity: 1,
                isService: true
              }
            ],
            subtotal: depositAmount,
            total: depositAmount,
            advancePayment: 0,
            cashCollected: depositAmount,
            paymentMethod: orderData.service?.paymentMethod || 'Efectivo',
            source: 'taller_deposit',
            seller: 'Operador Mostrador (Ingreso Taller)',
            createdAt: savedOrder.createdAt || new Date().toISOString(),
            formattedDate: new Date(savedOrder.createdAt || Date.now()).toLocaleString('es-AR')
          };

          setSales(prevSales => {
            const updated = [depositSale, ...prevSales];
            try {
              localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
            } catch (e) {}
            return updated;
          });

          try {
            api.createVenta({
              clientRequestId: depositReqId,
              ticketNumber: depositDocNum,
              documentType: isDepositInvoiced ? 'factura_c' : 'recibo',
              documentNumber: depositDocNum,
              items: depositSale.items,
              subtotal: depositAmount,
              discount: 0,
              total: depositAmount,
              advancePayment: 0,
              cashCollected: depositAmount,
              isBudget: false,
              orderRef: savedOrder.orderNumber,
              paymentMethod: orderData.service?.paymentMethod || 'Efectivo',
              customer: depositSale.customer,
              seller: 'Operador Mostrador (Ingreso Taller)'
            }).then(res => {
              if (res?.success && res.sale) {
                setSales(prevSales => {
                  const reconciled = prevSales.map(s =>
                    (s.clientRequestId === depositReqId || s.id === depositSale.id)
                      ? { ...res.sale, pendingSync: false }
                      : s
                  );
                  try {
                    localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(reconciled));
                  } catch (e) {}
                  return reconciled;
                });
              }
            }).catch(() => null);
          } catch (err) {}
        }

        setOrders(prev => {
          const updated = [savedOrder, ...prev];
          try {
            localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });

        return savedOrder;
      }
    } catch (apiErr) {
      console.warn('⚠️ Guardando orden localmente por falla de red con Railway:', apiErr.message);
    }

    // Fallback a correlativo local si la API estuviera offline o inaccesible
    const nextNumber = orders.reduce((max, o) => {
      const num = parseInt((o.orderNumber || '').replace(/[^0-9]/g, ''), 10);
      return !isNaN(num) && num > max ? num : max;
    }, 1041) + 1;

    const orderNumber = `#MON-${nextNumber}`;
    const newOrder = {
      ...orderData,
      id: `order-${Date.now()}`,
      orderNumber,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: orderData.status || 'received',
      isFacturada: Boolean(orderData.isFacturada || orderData.service?.isFacturada),
      facturaNumero: orderData.facturaNumero || orderData.service?.facturaNumero || '',
      partCost: cleanPartCost,
      partSupplier: cleanPartSupplier,
      partName: cleanPartName,
      device: {
        ...(orderData.device || {}),
        aestheticCondition: orderData.device?.aestheticCondition || ''
      },
      service: {
        ...(orderData.service || {}),
        isFacturada: Boolean(orderData.isFacturada || orderData.service?.isFacturada),
        facturaNumero: orderData.facturaNumero || orderData.service?.facturaNumero || '',
        partCost: cleanPartCost,
        partSupplier: cleanPartSupplier,
        partName: cleanPartName
      },
      logs: [
        {
          timestamp: new Date().toISOString(),
          action: `Recepción e ingreso de orden a taller (Local)${cleanPartCost > 0 ? ` - Costo repuesto: $${cleanPartCost.toLocaleString('es-AR')}` : ''}`,
          status: orderData.status || 'received'
        }
      ]
    };

    // Registrar seña en caja para guardado local si la hubo
    const localDepositAmount = parseFloat(newOrder.service?.deposit || 0);
    if (localDepositAmount > 0) {
      const cleanNum = (newOrder.orderNumber || '').replace(/[^0-9]/g, '');
      const isDepositInvoiced = Boolean(newOrder.isFacturada);
      const depositDocNum = newOrder.facturaNumero || `#REC-SEÑA-${cleanNum || Date.now()}`;

      const localDepositSale = {
        id: `sale-deposit-${newOrder.id}`,
        ticketNumber: depositDocNum,
        documentType: isDepositInvoiced ? 'factura_c' : 'recibo',
        documentNumber: depositDocNum,
        isDeposit: true,
        orderId: newOrder.id,
        orderRef: newOrder.orderNumber,
        client: newOrder.customer,
        customer: {
          name: newOrder.customer?.name || 'Cliente Mostrador',
          phone: newOrder.customer?.phone || '',
          docNumber: newOrder.customer?.docNumber || ''
        },
        items: [
          {
            id: `dep-${newOrder.id}`,
            name: `Seña / Anticipo: ${newOrder.service?.requestedRepair || 'Reparación'} (${newOrder.device?.brand || ''} ${newOrder.device?.model || ''}) - Orden ${newOrder.orderNumber}`,
            category: 'Servicio Técnico / Taller',
            price: localDepositAmount,
            quantity: 1,
            isService: true
          }
        ],
        subtotal: localDepositAmount,
        total: localDepositAmount,
        cashCollected: localDepositAmount,
        paymentMethod: orderData.service?.paymentMethod || 'Efectivo',
        source: 'taller_deposit',
        seller: 'Operador Mostrador (Ingreso Taller)',
        createdAt: newOrder.createdAt,
        formattedDate: new Date(newOrder.createdAt).toLocaleString('es-AR')
      };

      setSales(prevSales => {
        const updated = [localDepositSale, ...prevSales];
        try {
          localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
    }

    setOrders(prev => {
      const updated = [newOrder, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando orden en localStorage:', e);
      }
      return updated;
    });

    return newOrder;
  };

  /**
   * Actualiza el costo del repuesto de una orden existente y sincroniza con PostgreSQL
   */
  const updateOrderPartCost = async (orderId, { partCost, partSupplier = '', partName = '' }) => {
    const costNum = Math.max(0, Number(partCost) || 0);
    const supplierStr = (partSupplier || '').trim();
    const nameStr = (partName || '').trim();

    // 1. Actualización optimista en memoria y localStorage
    setOrders(prev => {
      const updated = prev.map(o => {
        const isMatch = String(o.id) === String(orderId) || o.orderNumber === orderId || (orderId && typeof orderId === 'object' && String(o.id) === String(orderId.id));
        if (!isMatch) return o;
        
        const logAction = `Costo de repuesto actualizado: $${costNum.toLocaleString('es-AR')}${supplierStr ? ` (${supplierStr})` : ''}${nameStr ? ` - ${nameStr}` : ''}`;
        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: new Date().toISOString(),
            action: logAction,
            status: o.status
          }
        ];

        return {
          ...o,
          partCost: costNum,
          partSupplier: supplierStr,
          partName: nameStr,
          service: {
            ...(o.service || {}),
            partCost: costNum,
            partSupplier: supplierStr,
            partName: nameStr
          },
          updatedAt: new Date().toISOString(),
          logs: newLogs
        };
      });

      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando costo de orden localmente:', e);
      }
      return updated;
    });

    // 2. Persistencia en PostgreSQL mediante Railway
    try {
      const targetId = (typeof orderId === 'object' && orderId?.id) ? orderId.id : orderId;
      if (typeof api.updateOrdenPartCost === 'function') {
        const res = await api.updateOrdenPartCost(targetId, {
          partCost: costNum,
          partSupplier: supplierStr,
          partName: nameStr,
          operator: 'Taller Montec'
        });
        if (!res?.success && typeof api.updateOrdenEstado === 'function') {
          await api.updateOrdenEstado(targetId, {
            partCost: costNum,
            partSupplier: supplierStr,
            partName: nameStr,
            technicalReport: `Costo de repuesto actualizado a $${costNum.toLocaleString('es-AR')}${supplierStr ? ` (${supplierStr})` : ''}`,
            operator: 'Taller Montec'
          });
        }
      } else if (typeof api.updateOrdenEstado === 'function') {
        await api.updateOrdenEstado(targetId, {
          partCost: costNum,
          partSupplier: supplierStr,
          partName: nameStr,
          technicalReport: `Costo de repuesto actualizado a $${costNum.toLocaleString('es-AR')}${supplierStr ? ` (${supplierStr})` : ''}`,
          operator: 'Taller Montec'
        });
      }
    } catch (err) {
      console.warn('⚠️ No se pudo sincronizar costo de repuesto con Railway:', err.message);
    }
  };

  const updateRepairOrder = (orderId, updatedFields) => {
    if (updatedFields.customer) {
      saveClientToPadron(updatedFields.customer);
    }
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        return {
          ...o,
          ...updatedFields,
          device: updatedFields.device ? { ...(o.device || {}), ...updatedFields.device } : o.device,
          service: updatedFields.service ? { ...(o.service || {}), ...updatedFields.service } : o.service,
          customer: updatedFields.customer ? { ...(o.customer || {}), ...updatedFields.customer } : o.customer,
          updatedAt: new Date().toISOString()
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error actualizando orden:', e);
      }
      return updated;
    });
  };

  const updateRepairOrderStatus = async (orderId, newStatus, note = '', extraData = {}) => {
    // 1. Actualización optimista inmediata en state y localStorage
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        
        let serviceUpdates = {};
        if (extraData.budgetTotal !== undefined && extraData.budgetTotal !== null && extraData.budgetTotal !== '') {
          const newBudget = parseFloat(extraData.budgetTotal) || 0;
          const currentDeposit = Number(o.service?.deposit) || 0;
          serviceUpdates = {
            budgetTotal: newBudget,
            balanceDue: Math.max(0, newBudget - currentDeposit)
          };
        }

        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: new Date().toISOString(),
            action: note || `Estado cambiado a: ${newStatus}`,
            status: newStatus
          }
        ];
        return {
          ...o,
          ...extraData,
          status: newStatus,
          service: {
            ...(o.service || {}),
            ...serviceUpdates
          },
          updatedAt: new Date().toISOString(),
          logs: newLogs
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error actualizando orden:', e);
      }
      return updated;
    });

    // 2. Persistencia en PostgreSQL (Railway)
    try {
      const res = await api.updateOrdenEstado(orderId, {
        status: newStatus,
        technicalReport: note,
        operator: 'Taller Montec',
        ...extraData
      });
      if (res && res.success && (res.order || res.data?.order)) {
        const remoteOrder = res.order || res.data.order;
        const normalized = normalizeOrderData(remoteOrder);
        setOrders(prev => {
          const updated = prev.map(o => (o.id === normalized.id || o.orderNumber === normalized.orderNumber) ? normalized : o);
          try {
            localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }
    } catch (e) {
      console.warn('⚠️ No se pudo sincronizar estado con PostgreSQL:', e.message);
    }
  };

  const updateOrderCustomer = async (orderId, customerData) => {
    const cleanCustomer = {
      name: String(customerData?.name || '').trim(),
      docNumber: String(customerData?.docNumber || '').trim(),
      phone: String(customerData?.phone || '').trim(),
      email: String(customerData?.email || '').trim()
    };

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        return {
          ...o,
          customer: {
            ...(o.customer || {}),
            ...cleanCustomer
          }
        };
      })
    );

    try {
      await api.updateOrderCustomer(orderId, cleanCustomer);
    } catch (err) {
      console.warn('⚠️ Error sincronizando datos del cliente en backend:', err.message);
      throw err;
    }
  };

  const updateOrderBudget = async (orderId, newBudgetTotal, note = '', operator = 'Taller Montec') => {
    const budgetNum = parseFloat(newBudgetTotal) || 0;

    // 1. Actualización optimista inmediata
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        const currentDeposit = Number(o.service?.deposit) || 0;
        const newBalance = Math.max(0, budgetNum - currentDeposit);
        const logAction = note || `Presupuesto asignado/modificado: $${budgetNum.toLocaleString('es-AR')}. Saldo restante: $${newBalance.toLocaleString('es-AR')}`;
        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: new Date().toISOString(),
            action: logAction,
            status: o.status
          }
        ];
        return {
          ...o,
          service: {
            ...(o.service || {}),
            budgetTotal: budgetNum,
            balanceDue: newBalance
          },
          updatedAt: new Date().toISOString(),
          logs: newLogs
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando presupuesto localmente:', e);
      }
      return updated;
    });

    // 2. Persistencia en PostgreSQL (Railway)
    try {
      const res = await api.updateOrdenPresupuesto(orderId, {
        budgetTotal: budgetNum,
        note: note || `Presupuesto actualizado a $${budgetNum.toLocaleString('es-AR')}`,
        operator
      });
      if (res && res.success && res.order) {
        const normalized = normalizeOrderData(res.order);
        setOrders(prev => {
          const updated = prev.map(o => (o.id === normalized.id || o.orderNumber === normalized.orderNumber) ? normalized : o);
          try {
            localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }
    } catch (e) {
      console.warn('⚠️ No se pudo sincronizar presupuesto con PostgreSQL:', e.message);
    }
  };

  const addOrderInternalNote = (orderId, noteText, author = 'Taller Montec') => {
    if (!noteText || !noteText.trim()) return;
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        const newNotes = [
          ...(o.internalNotesList || []),
          {
            id: `note-${Date.now()}`,
            timestamp: new Date().toISOString(),
            author,
            text: noteText.trim()
          }
        ];
        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: new Date().toISOString(),
            action: `Nota interna (${author}): "${noteText.trim().slice(0, 60)}${noteText.trim().length > 60 ? '...' : ''}"`,
            status: o.status
          }
        ];
        return {
          ...o,
          internalNotesList: newNotes,
          updatedAt: new Date().toISOString(),
          logs: newLogs
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando nota interna:', e);
      }
      return updated;
    });
  };

  const recordOrderPayment = (orderId, paymentAmount, paymentMethod = 'Efectivo', note = '') => {
    const amount = Number(paymentAmount) || 0;
    if (amount <= 0) return;

    // 1. Actualización optimista local
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        const currentDeposit = Number(o.service?.deposit) || 0;
        const currentBudget = Number(o.service?.budgetTotal) || 0;
        const newDeposit = currentDeposit + amount;
        const newBalance = Math.max(0, currentBudget - newDeposit);

        const newPaymentEntry = {
          id: `pay-${Date.now()}`,
          timestamp: new Date().toISOString(),
          amount,
          method: paymentMethod,
          note: note || 'Cobro registrado en taller'
        };

        const newPayments = [...(o.payments || []), newPaymentEntry];
        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: new Date().toISOString(),
            action: `Cobro registrado: +$${amount.toLocaleString('es-AR')} (${paymentMethod}). Saldo restante: $${newBalance.toLocaleString('es-AR')}`,
            status: o.status
          }
        ];

        return {
          ...o,
          payments: newPayments,
          service: {
            ...o.service,
            deposit: newDeposit,
            balanceDue: newBalance
          },
          updatedAt: new Date().toISOString(),
          logs: newLogs
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error registrando cobro:', e);
      }
      return updated;
    });

    // 2. Sincronizar cobro/seña con PostgreSQL y reconciliar estado con la respuesta oficial del servidor
    api.updateOrdenPago(orderId, {
      amount,
      method: paymentMethod,
      note: note || 'Seña / pago registrado en taller',
      operator: 'Operador Mostrador'
    }).then(res => {
      if (res?.success && res.order) {
        setOrders(prev => {
          const reconciled = prev.map(o =>
            (o.id === orderId || o.orderNumber === orderId || o.id === res.order.id)
              ? { ...o, ...res.order }
              : o
          );
          try {
            localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(reconciled));
          } catch (e) {}
          return reconciled;
        });
      }
    }).catch(e => {
      console.warn('⚠️ No se pudo sincronizar cobro con PostgreSQL:', e.message);
    });
  };

  const deleteRepairOrder = (orderId) => {
    setOrders(prev => {
      const updated = prev.filter(o => o.id !== orderId && o.orderNumber !== orderId);
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error eliminando orden:', e);
      }
      return updated;
    });

    api.deleteOrden(orderId).catch(e => {
      console.warn('⚠️ No se pudo eliminar orden en Railway:', e.message);
    });
  };

  // Búsqueda rápida de clientes históricos (en órdenes de taller y ventas)
  const searchClients = (query) => {
    if (!query || query.trim().length < 2) return [];
    const q = query.toLowerCase().trim();
    const cleanQ = q.replace(/[^0-9]/g, '');
    const clientMap = new Map();

    // 1. Buscar en órdenes de reparación
    orders.forEach(o => {
      const c = o.customer;
      if (!c) return;
      const key = `${c.docNumber || ''}_${c.name || ''}_${c.phone || ''}`;
      const cDocClean = String(c.docNumber || '').replace(/[^0-9]/g, '');
      const cPhoneClean = String(c.phone || '').replace(/[^0-9]/g, '');
      if (
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.docNumber && c.docNumber.includes(q)) ||
        (cleanQ && cDocClean.includes(cleanQ)) ||
        (c.phone && c.phone.includes(q)) ||
        (cleanQ && cPhoneClean.includes(cleanQ))
      ) {
        if (!clientMap.has(key)) {
          clientMap.set(key, c);
        }
      }
    });

    // 2. Buscar en ventas y comprobantes históricos
    sales.forEach(s => {
      const c = s.customer;
      if (!c) return;
      const key = `${c.docNumber || ''}_${c.name || ''}_${c.phone || ''}`;
      const cDocClean = String(c.docNumber || '').replace(/[^0-9]/g, '');
      const cPhoneClean = String(c.phone || '').replace(/[^0-9]/g, '');
      if (
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.docNumber && c.docNumber.includes(q)) ||
        (cleanQ && cDocClean.includes(cleanQ)) ||
        (c.phone && c.phone.includes(q)) ||
        (cleanQ && cPhoneClean.includes(cleanQ))
      ) {
        if (!clientMap.has(key)) {
          clientMap.set(key, c);
        }
      }
    });

    return Array.from(clientMap.values());
  };

  // Consulta fiscal inteligente por DNI o CUIT (base local + padrón fiscal)
  const lookupClientByDoc = async (docInput) => {
    if (!docInput) return null;
    const clean = String(docInput).replace(/[^0-9]/g, '');
    if (!clean || clean.length < 6) return null;

    // 1. Buscar en clientes de órdenes de taller
    for (const o of orders) {
      const c = o.customer;
      if (!c) continue;
      const cDoc = String(c.docNumber || c.cuit || '').replace(/[^0-9]/g, '');
      if (cDoc === clean && c.name) {
        return {
          found: true,
          source: 'orders',
          client: {
            name: c.name.toUpperCase(),
            phone: c.phone || '',
            email: c.email || '',
            address: c.address || '',
            docType: c.docType || (clean.length === 11 ? 'CUIT' : 'DNI'),
            docNumber: c.docNumber || clean,
            cuit: c.cuit || clean,
            taxCondition: c.taxCondition || 'Consumidor Final'
          }
        };
      }
    }

    // 2. Buscar en clientes de ventas previas
    for (const s of sales) {
      const c = s.customer;
      if (!c) continue;
      const cDoc = String(c.docNumber || c.cuit || '').replace(/[^0-9]/g, '');
      if (cDoc === clean && c.name) {
        return {
          found: true,
          source: 'sales',
          client: {
            name: c.name.toUpperCase(),
            phone: c.phone || '',
            email: c.email || '',
            address: c.address || '',
            docType: c.docType || (clean.length === 11 ? 'CUIT' : 'DNI'),
            docNumber: c.docNumber || clean,
            cuit: c.cuit || clean,
            taxCondition: c.taxCondition || 'Consumidor Final'
          }
        };
      }
    }

    // 3. Consultar al endpoint backend de padrón de AFIP / clientes
    try {
      if (typeof api.lookupPadron === 'function') {
        const res = await api.lookupPadron(clean);
        if (res && res.client) {
          return {
            found: Boolean(res.found),
            source: res.source || 'padron',
            client: res.client
          };
        }
      }
    } catch (e) {
      console.warn('Lookup padrón warning:', e.message);
    }

    // 4. Fallback si no fue hallado aún pero es DNI o CUIT válido
    if (clean.length >= 7 && clean.length <= 8) {
      return {
        found: false,
        isNewClient: true,
        client: {
          name: '',
          docType: 'DNI',
          docNumber: clean,
          taxCondition: 'Consumidor Final',
          suggestedInvoiceType: 'FACTURA_B'
        }
      };
    }

    if (clean.length === 11) {
      const isCompany = clean.startsWith('30') || clean.startsWith('33');
      return {
        found: false,
        isNewClient: true,
        client: {
          name: '',
          docType: 'CUIT',
          docNumber: clean,
          taxCondition: isCompany ? 'Responsable Inscripto' : 'Consumidor Final',
          suggestedInvoiceType: isCompany ? 'FACTURA_A' : 'FACTURA_B'
        }
      };
    }

    return null;
  };

  // 9. Tema visual de paneles (Claro / Oscuro)
  const [panelTheme, setPanelTheme] = useState(() => {
    return localStorage.getItem('montec_panel_theme') || 'dark';
  });

  const togglePanelTheme = () => {
    setPanelTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('montec_panel_theme', next);
      return next;
    });
  };

  // --- Operaciones de Modelos ---
  const addModel = (newModel) => {
    const modelWithId = {
      ...newModel,
      id: newModel.id || `custom-${Date.now()}`,
      year: parseInt(newModel.year, 10) || new Date().getFullYear()
    };
    setModels(prev => {
      const updated = [modelWithId, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.MODELS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando modelo:', e);
      }
      api.saveSetting('models', updated).catch(() => {});
      return updated;
    });
    return modelWithId;
  };

  const updateModel = (id, updatedFields) => {
    setModels(prev => {
      const updated = prev.map(m => m.id === id ? { ...m, ...updatedFields } : m);
      try {
        localStorage.setItem(STORAGE_KEYS.MODELS, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('models', updated).catch(() => {});
      return updated;
    });
  };

  const deleteModel = (id) => {
    setModels(prev => {
      const updated = prev.filter(m => m.id !== id);
      try {
        localStorage.setItem(STORAGE_KEYS.MODELS, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('models', updated).catch(() => {});
      return updated;
    });
  };

  // --- Operaciones de Fallas y Precios ---
  const updateIssuePrices = (issueId, deviceType, minPrice, maxPrice) => {
    setIssues(prev => {
      const updated = prev.map(issue => {
        if (issue.id !== issueId) return issue;
        return {
          ...issue,
          basePrices: {
            ...issue.basePrices,
            [deviceType]: {
              min: parseInt(minPrice, 10) || 0,
              max: parseInt(maxPrice, 10) || 0
            }
          }
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ISSUES, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('issues', updated).catch(() => {});
      return updated;
    });
  };

  const updateIssueMeta = (issueId, fields) => {
    setIssues(prev => {
      const updated = prev.map(issue => {
        if (issue.id !== issueId) return issue;
        return { ...issue, ...fields };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ISSUES, JSON.stringify(updated));
      } catch (e) {}
      api.saveSetting('issues', updated).catch(() => {});
      return updated;
    });
  };

  // --- Operaciones de Inventario & Productos ---
  const addProduct = async (item) => {
    const cost = Number(item.costPrice) || 0;
    const price = Number(item.price) || 0;
    const newProduct = {
      id: item.id || `prod-${Date.now()}`,
      sku: (item.sku || `SKU-${Date.now().toString().slice(-6)}`).toUpperCase().trim(),
      barcode: (item.barcode || '').trim(),
      name: item.name || 'Nuevo Accesorio',
      category: item.category || 'Cargadores & Fuentes',
      compatible: item.compatible || '',
      features: Array.isArray(item.features) ? item.features : (item.features ? item.features.split('\n').filter(Boolean) : []),
      costPrice: cost,
      price: price,
      stock: parseInt(item.stock, 10) >= 0 ? parseInt(item.stock, 10) : 0,
      minStock: parseInt(item.minStock, 10) >= 0 ? parseInt(item.minStock, 10) : 3,
      visibleInWeb: item.visibleInWeb !== undefined ? Boolean(item.visibleInWeb) : true,
      badge: item.badge || 'Disponible',
      image: item.image || ''
    };

    setInventory(prev => [newProduct, ...prev]);

    // Sincronizar inmediatamente con PostgreSQL / Railway
    try {
      const res = await api.createProducto(newProduct);
      if (res?.success && res.product) {
        setInventory(prev => prev.map(p => p.sku === newProduct.sku ? { ...newProduct, id: res.product.id } : p));
        return res.product;
      }
    } catch (e) {
      console.warn('⚠️ No se pudo sincronizar producto con Railway:', e.message);
    }

    return newProduct;
  };

  const updateProduct = (id, updatedFields) => {
    setInventory(prev => prev.map(p => {
      if (p.id !== id && p.sku !== id) return p;
      return {
        ...p,
        ...updatedFields,
        costPrice: updatedFields.costPrice !== undefined ? Number(updatedFields.costPrice) : p.costPrice,
        price: updatedFields.price !== undefined ? Number(updatedFields.price) : p.price,
        stock: updatedFields.stock !== undefined ? parseInt(updatedFields.stock, 10) : p.stock,
        minStock: updatedFields.minStock !== undefined ? parseInt(updatedFields.minStock, 10) : p.minStock,
        visibleInWeb: updatedFields.visibleInWeb !== undefined ? Boolean(updatedFields.visibleInWeb) : p.visibleInWeb,
        image: updatedFields.image !== undefined ? updatedFields.image : p.image
      };
    }));

    // Sincronizar con PostgreSQL
    api.updateProducto(id, updatedFields).catch(e => {
      console.warn('⚠️ No se pudo sincronizar producto con Railway:', e.message);
    });
  };

  const updateProductStock = (id, amount, isDelta = false) => {
    let finalStock = 0;
    setInventory(prev => prev.map(p => {
      if (p.id !== id && p.sku !== id) return p;
      const newStock = isDelta ? Math.max(0, (p.stock || 0) + Number(amount)) : Math.max(0, Number(amount));
      finalStock = newStock;
      return { ...p, stock: newStock };
    }));

    // Sincronizar stock con PostgreSQL
    api.updateProducto(id, { stock: finalStock }).catch(e => {
      console.warn('⚠️ No se pudo actualizar stock en Railway:', e.message);
    });
  };

  const deleteProduct = (id) => {
    setInventory(prev => prev.filter(p => p.id !== id && p.sku !== id));
    api.deleteProducto(id).catch(e => {
      console.warn('⚠️ No se pudo eliminar producto en Railway:', e.message);
    });
  };

  /**
   * Carga masiva de productos (desde Google Sheets o CSV)
   * Soporta actualización por SKU/código o agregado único
   */
  const addMultipleProducts = async (productsList, options = { mode: 'update_or_add' }) => {
    if (!Array.isArray(productsList) || productsList.length === 0) {
      return { total: 0, added: 0, updated: 0 };
    }

    let addedCount = 0;
    let updatedCount = 0;

    const formattedList = productsList.map((item, idx) => {
      const cost = Number(item.costPrice) || Number(item.cost) || 0;
      const price = Number(item.price) || Math.round(cost * 1.5) || 1000;
      const sku = String(item.sku || '').trim() || `PROD-${Date.now().toString().slice(-4)}-${idx + 1}`;
      const barcode = String(item.barcode || '').trim() || sku;

      return {
        id: item.id || `prod_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
        name: String(item.name || item.nombre || item.title || 'Producto sin nombre').trim(),
        category: String(item.category || item.categoria || 'Varios').trim(),
        sku: sku,
        barcode: barcode,
        compatible: String(item.compatible || item.compatibilidad || 'Universal').trim(),
        costPrice: cost,
        price: price,
        stock: parseInt(item.stock, 10) >= 0 ? parseInt(item.stock, 10) : 10,
        minStock: parseInt(item.minStock, 10) >= 0 ? parseInt(item.minStock, 10) : 3,
        visibleInWeb: item.visibleInWeb !== undefined ? Boolean(item.visibleInWeb) : true,
        badge: item.badge || 'Disponible',
        image: item.image || item.imagen || '',
        features: Array.isArray(item.features) ? item.features : (item.features ? String(item.features).split('\n').filter(Boolean) : [])
      };
    });

    setInventory(prev => {
      if (options.mode === 'replace_all') {
        addedCount = formattedList.length;
        return formattedList;
      }

      const existingMap = new Map();
      prev.forEach((p, i) => {
        if (p.sku) existingMap.set(String(p.sku).toLowerCase(), i);
        if (p.barcode) existingMap.set(String(p.barcode).toLowerCase(), i);
        if (p.id) existingMap.set(String(p.id).toLowerCase(), i);
      });

      const nextList = [...prev];

      formattedList.forEach(newProd => {
        const keySku = newProd.sku ? String(newProd.sku).toLowerCase() : null;
        const keyBar = newProd.barcode ? String(newProd.barcode).toLowerCase() : null;

        let existingIdx = undefined;
        if (keySku && existingMap.has(keySku)) existingIdx = existingMap.get(keySku);
        else if (keyBar && existingMap.has(keyBar)) existingIdx = existingMap.get(keyBar);

        if (existingIdx !== undefined && options.mode !== 'add_only') {
          nextList[existingIdx] = {
            ...nextList[existingIdx],
            ...newProd,
            id: nextList[existingIdx].id
          };
          updatedCount++;
        } else if (existingIdx === undefined) {
          nextList.unshift(newProd);
          if (keySku) existingMap.set(keySku, 0);
          addedCount++;
        }
      });

      return nextList;
    });

    // Sincronizar en lote ligero con PostgreSQL en segundo plano
    try {
      const sample = formattedList.slice(0, 30);
      sample.forEach(p => {
        api.createProducto(p).catch(() => {});
      });
    } catch (e) {
      console.warn('⚠️ Sincronización en lote con Railway omitida:', e);
    }

    return { total: formattedList.length, added: addedCount, updated: updatedCount };
  };

  // Aliases para retrocompatibilidad con componentes existentes
  const addAccessory = addProduct;
  const updateAccessory = updateProduct;
  const deleteAccessory = deleteProduct;

  // --- Operaciones de Ventas & Comprobantes Comerciales (POS / Administración) ---
  const normalizeDocType = (raw) => {
    const clean = String(raw || 'ticket_x').trim().toLowerCase();
    const map = {
      factura_a: 'factura_a',
      'factura a': 'factura_a',
      factura_b: 'factura_b',
      'factura b': 'factura_b',
      factura_c: 'factura_c',
      'factura c': 'factura_c',
      remito: 'remito',
      recibo: 'recibo',
      presupuesto: 'presupuesto',
      ticket_x: 'ticket_x',
      ticket: 'ticket_x'
    };
    return map[clean] || clean || 'ticket_x';
  };

  const generateClientRequestId = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  const buildAndPersistSale = (saleData) => {
    const clientRequestId = saleData.clientRequestId || generateClientRequestId();
    const saleId = saleData.id || `sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const dateNow = new Date();
    const docType = normalizeDocType(saleData.documentType || 'ticket_x');
    const isBudget = Boolean(saleData.isBudget || docType === 'presupuesto');
    const defaultPrefix = {
      factura_b: 'FAC-B',
      factura_a: 'FAC-A',
      factura_c: 'FAC-C',
      remito: 'REM',
      recibo: 'REC',
      presupuesto: 'PRE',
      ticket_x: 'TCK'
    }[docType] || 'TCK';

    const ticketNumber = saleData.documentNumber || saleData.ticketNumber || `#${defaultPrefix}-${1000 + sales.length + 1}`;
    const numericTotal = Number(saleData.total) || 0;
    const numericAdvance = Number(saleData.advancePayment) || 0;
    const numericCashCollected = isBudget
      ? 0
      : (saleData.cashCollected !== undefined && saleData.cashCollected !== null
          ? Number(saleData.cashCollected)
          : Math.max(0, numericTotal - numericAdvance));

    const puntoVenta = parseInt(saleData.puntoVenta || businessConfig?.afip?.puntoVenta || 1, 10) || 1;

    const newSale = {
      id: saleId,
      clientRequestId,
      pendingSync: true,
      ticketNumber,
      documentType: docType,
      documentNumber: saleData.documentNumber || ticketNumber,
      documentStatus: saleData.documentStatus || 'emitido',
      cae: saleData.cae || null,
      caeVto: saleData.caeVto || null,
      puntoVenta,
      isBudget,
      advancePayment: numericAdvance,
      cashCollected: numericCashCollected,
      balanceDue: Math.max(0, numericTotal - numericAdvance),
      orderRef: saleData.orderRef || null,
      createdAt: saleData.createdAt || dateNow.toISOString(),
      formattedDate: dateNow.toLocaleString('es-AR'),
      items: saleData.items || [],
      subtotal: Number(saleData.subtotal || saleData.total) || 0,
      discountType: saleData.discountType || 'none',
      discountValue: Number(saleData.discountValue) || 0,
      discountAmount: Number(saleData.discountAmount) || 0,
      total: numericTotal,
      paymentMethod: saleData.paymentMethod || 'Efectivo',
      cashGiven: Number(saleData.cashGiven) || 0,
      changeDue: Number(saleData.changeDue) || 0,
      customer: {
        name: saleData.customer?.name?.trim() || 'Consumidor Final',
        phone: saleData.customer?.phone?.trim() || '',
        email: saleData.customer?.email?.trim() || '',
        address: saleData.customer?.address?.trim() || '',
        docType: saleData.customer?.docType || 'DNI',
        docNumber: saleData.customer?.docNumber || '',
        taxCondition: saleData.customer?.taxCondition || 'Consumidor Final'
      },
      seller: saleData.seller || 'Mostrador Montec',
      notes: saleData.notes || ''
    };

    // 1. Descontar stock de cada producto vendido localmente (solo si no es presupuesto/recibo y no fue ya descontado)
    if (!saleData.skipLocalStockUpdate && !isBudget && docType !== 'recibo' && Array.isArray(saleData.items) && saleData.items.length > 0) {
      setInventory(prev => {
        return prev.map(prod => {
          const soldItem = saleData.items.find(it => !it.isService && (it.productId === prod.id || it.id === prod.id || (it.sku && it.sku === prod.sku)));
          if (soldItem) {
            const qty = Number(soldItem.quantity) || 1;
            return {
              ...prod,
              stock: Math.max(0, (prod.stock || 0) - qty)
            };
          }
          return prod;
        });
      });
    }

    // 2. Registrar venta en el historial local (evitando duplicados por clientRequestId) y en padrón de clientes
    setSales(prev => {
      if (prev.some(s => s.clientRequestId && s.clientRequestId === clientRequestId)) {
        return prev;
      }
      const updated = [newSale, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
    saveClientToPadron(newSale.customer);

    // 3. Sincronizar venta en PostgreSQL y reconciliar el registro temporal con el registro oficial de BD
    const persistPromise = api.createVenta({
      clientRequestId: newSale.clientRequestId,
      ticketNumber: newSale.ticketNumber,
      documentType: newSale.documentType,
      documentNumber: newSale.documentNumber,
      cae: newSale.cae,
      caeVto: newSale.caeVto,
      puntoVenta: newSale.puntoVenta,
      isBudget: newSale.isBudget,
      advancePayment: newSale.advancePayment,
      cashCollected: newSale.cashCollected,
      orderRef: newSale.orderRef,
      notes: newSale.notes,
      items: newSale.items,
      subtotal: newSale.subtotal,
      discount: newSale.discountAmount,
      total: newSale.total,
      paymentMethod: newSale.paymentMethod,
      customer: newSale.customer,
      seller: newSale.seller
    }).then(res => {
      if (res?.success && res.sale) {
        const syncedSale = { ...res.sale, pendingSync: false };
        setSales(prev => {
          const replaced = prev.map(s =>
            (s.clientRequestId === clientRequestId || s.id === saleId) ? syncedSale : s
          );
          try {
            localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(replaced));
          } catch (e) {}
          return replaced;
        });
        return syncedSale;
      }
      return newSale;
    }).catch(e => {
      console.warn('⚠️ No se pudo registrar venta en PostgreSQL:', e.message);
      return newSale;
    });

    return { newSale, persistPromise };
  };

  const recordSale = (saleData) => {
    const { newSale } = buildAndPersistSale(saleData);
    return newSale;
  };

  const recordSaleAsync = async (saleData) => {
    const { persistPromise } = buildAndPersistSale(saleData);
    return await persistPromise;
  };

  /**
   * Emite una Factura A/B/C REAL en ARCA (WSFEv1) y sincroniza la venta oficial en estado local.
   * Si ARCA rechaza, lanza Error sin descontar stock ni registrar la venta.
   */
  const emitFiscalSaleAsync = async (saleData) => {
    const clientRequestId = saleData.clientRequestId || generateClientRequestId();
    const docType = normalizeDocType(saleData.documentType || 'factura_c');
    const numericTotal = Number(saleData.total) || 0;
    const numericAdvance = Number(saleData.advancePayment) || 0;
    const numericCashCollected = saleData.cashCollected !== undefined && saleData.cashCollected !== null
      ? Number(saleData.cashCollected)
      : Math.max(0, numericTotal - numericAdvance);
    const puntoVenta = parseInt(saleData.puntoVenta || businessConfig?.afip?.puntoVenta || 1, 10) || 1;

    const res = await api.emitAfipInvoice({
      clientRequestId,
      documentType: docType,
      puntoVenta,
      items: saleData.items || [],
      subtotal: Number(saleData.subtotal || numericTotal) || 0,
      discount: Number(saleData.discountAmount) || 0,
      total: numericTotal,
      advancePayment: numericAdvance,
      cashCollected: numericCashCollected,
      orderRef: saleData.orderRef || null,
      notes: saleData.notes || '',
      paymentMethod: saleData.paymentMethod || 'Efectivo',
      customer: saleData.customer || {},
      seller: saleData.seller || 'Mostrador Montec'
    });

    if (!res?.success || !res.data?.sale) {
      throw new Error(res?.error || 'ARCA no autorizó el comprobante.');
    }

    const officialSale = { ...res.data.sale, pendingSync: false };

    // Descontar stock local únicamente tras aprobación real de ARCA
    if (!saleData.skipLocalStockUpdate && Array.isArray(saleData.items) && saleData.items.length > 0) {
      setInventory(prev => {
        return prev.map(prod => {
          const soldItem = saleData.items.find(it => !it.isService && (it.productId === prod.id || it.id === prod.id || (it.sku && it.sku === prod.sku)));
          if (soldItem) {
            const qty = Number(soldItem.quantity) || 1;
            return { ...prod, stock: Math.max(0, (prod.stock || 0) - qty) };
          }
          return prod;
        });
      });
    }

    setSales(prev => {
      const filtered = prev.filter(s =>
        s.id !== officialSale.id &&
        (!officialSale.clientRequestId || s.clientRequestId !== officialSale.clientRequestId)
      );
      const updated = [officialSale, ...filtered];
      try {
        localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    saveClientToPadron(officialSale.customer);
    return officialSale;
  };

  /**
   * Emite una Nota de Crédito A/B/C REAL en ARCA (asociada a una factura existente) y actualiza Caja Diaria.
   */
  const emitCreditNoteAsync = async (saleId, reason = 'Anulación de comprobante') => {
    const clientRequestId = generateClientRequestId();
    const res = await api.emitAfipCreditNote({ saleId, reason, clientRequestId });
    if (!res?.success || !res.data?.sale) {
      throw new Error(res?.error || 'ARCA no autorizó la Nota de Crédito.');
    }

    const ncSale = { ...res.data.sale, pendingSync: false };
    setSales(prev => {
      const updated = prev.map(s => {
        if (String(s.id) === String(saleId) || String(s.id) === String(res.data.originalSaleId)) {
          return {
            ...s,
            customer: {
              ...(s.customer || {}),
              creditNoteNumber: ncSale.documentNumber,
              creditNoteCae: ncSale.cae
            }
          };
        }
        return s;
      });
      const finalSales = [ncSale, ...updated.filter(s => s.id !== ncSale.id)];
      try {
        localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(finalSales));
      } catch (e) {}
      return finalSales;
    });

    return ncSale;
  };

  const updateSale = (saleId, updatedFields) => {
    if (updatedFields.customer) {
      saveClientToPadron(updatedFields.customer);
    }
    setSales(prev => {
      const updated = prev.map(s => {
        if (s.id !== saleId && s.ticketNumber !== saleId) return s;
        return {
          ...s,
          ...updatedFields,
          updatedAt: new Date().toISOString()
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    api.updateVenta(saleId, updatedFields).catch(e => {
      console.warn('⚠️ No se pudo actualizar comprobante en PostgreSQL:', e.message);
    });
  };

  const deleteSale = (saleId) => {
    setSales(prev => {
      const updated = prev.filter(s => s.id !== saleId && s.ticketNumber !== saleId);
      try {
        localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    api.deleteVenta(saleId).catch(e => {
      console.warn('⚠️ No se pudo eliminar venta en PostgreSQL:', e.message);
    });
  };

  // --- Operación de Entrega Unificada (Reparación + Venta de Accesorios) ---
  const recordUnifiedDelivery = async (deliveryData) => {
    const {
      orderId,
      orderNumber,
      clientName,
      clientPhone,
      deviceModel,
      repairName,
      balancePaid = 0,
      accessories = [],
      accessoriesTotal = 0,
      discount = 0,
      totalAmount = 0,
      paymentMethod = 'cash',
      cashGiven,
      changeDue,
      notes = '',
      deliveredAt = new Date().toISOString()
    } = deliveryData;

    const paymentLabel = {
      cash: 'Efectivo',
      transfer: 'Transferencia / Alias',
      card: 'Tarjeta Débito/Crédito',
      qr: 'Mercado Pago QR'
    }[paymentMethod] || paymentMethod;

    // 1. Actualizar orden de taller (Marcar entregado, saldar deuda, registrar pago y log)
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId && o.orderNumber !== orderNumber) return o;
        const currentDeposit = Number(o.service?.deposit) || 0;
        const newDeposit = currentDeposit + balancePaid;
        const newPayments = [
          ...(o.payments || []),
          {
            id: `pay-delivery-${Date.now()}`,
            timestamp: deliveredAt,
            amount: balancePaid,
            method: paymentLabel,
            note: `Cobro final de saldo en entrega (${paymentLabel})${accessories.length > 0 ? ` + ${accessories.length} accesorios` : ''}`
          }
        ];

        const resolutionText = deliveryData.repairResolution === 'ready' 
          ? '🟢 Reparado OK' 
          : '🔴 Sin Reparación / Devolución';

        const accSummary = accessories.map(a => `${a.quantity}x ${a.name}`).join(', ');
        const logAction = `Entrega finalizada en mostrador (${resolutionText}). Saldo cobrado: $${balancePaid.toLocaleString('es-AR')}${
          accessories.length > 0 ? ` + Accesorios: ${accSummary} ($${accessoriesTotal.toLocaleString('es-AR')})` : ''
        }. Total abonado: $${totalAmount.toLocaleString('es-AR')} vía ${paymentLabel}.${notes ? ` Nota: ${notes}` : ''}`;

        const newLogs = [
          ...(o.logs || []),
          {
            timestamp: deliveredAt,
            action: logAction,
            status: 'delivered'
          }
        ];

        const finalPartCost = deliveryData.partCost !== undefined ? Number(deliveryData.partCost) : Number(o.partCost || o.service?.partCost || 0);
        const finalPartSupplier = deliveryData.partSupplier !== undefined ? deliveryData.partSupplier : (o.partSupplier || o.service?.partSupplier || '');
        const finalPartName = deliveryData.partName !== undefined ? deliveryData.partName : (o.partName || o.service?.partName || '');
        const orderIsInvoiced = deliveryData.isFacturada !== undefined ? Boolean(deliveryData.isFacturada) : Boolean(o.isFacturada || o.service?.isFacturada);
        const orderFacturaNum = deliveryData.facturaNumero || o.facturaNumero || o.service?.facturaNumero || '';

        return {
          ...o,
          status: 'delivered',
          repairResolution: deliveryData.repairResolution || 'ready',
          isRepaired: deliveryData.isRepaired !== undefined ? deliveryData.isRepaired : true,
          isFacturada: orderIsInvoiced,
          facturaNumero: orderFacturaNum,
          partCost: finalPartCost,
          partSupplier: finalPartSupplier,
          partName: finalPartName,
          payments: newPayments,
          service: {
            ...o.service,
            status: 'delivered',
            repairResolution: deliveryData.repairResolution || 'ready',
            isRepaired: deliveryData.isRepaired !== undefined ? deliveryData.isRepaired : true,
            isFacturada: orderIsInvoiced,
            facturaNumero: orderFacturaNum,
            partCost: finalPartCost,
            partSupplier: finalPartSupplier,
            partName: finalPartName,
            deposit: newDeposit,
            balanceDue: 0,
            deliveredAt: deliveredAt
          },
          updatedAt: deliveredAt,
          logs: newLogs
        };
      });

      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {
        console.error('Error guardando orden entregada:', e);
      }
      return updated;
    });

    // 1.b Sincronizar estado 'delivered', facturación y pago en PostgreSQL de forma SECUENCIAL (sin race conditions)
    const targetOrderKey = orderId || orderNumber;
    let serverSynced = false;
    try {
      const resText = deliveryData.repairResolution === 'ready' ? 'Reparado OK' : 'Sin Reparación / Devolución';
      const statusRes = await api.updateOrdenEstado(targetOrderKey, {
        status: 'delivered',
        technicalReport: `Entrega realizada: ${resText}. Saldo: $${balancePaid}. Vía ${paymentLabel}${deliveryData.isFacturada ? ` (Factura: ${deliveryData.facturaNumero || 'Emitida'})` : ''}`,
        operator: 'Mostrador Montec',
        repairResolution: deliveryData.repairResolution || 'ready',
        isRepaired: deliveryData.isRepaired !== undefined ? deliveryData.isRepaired : true,
        isFacturada: deliveryData.isFacturada !== undefined ? Boolean(deliveryData.isFacturada) : undefined,
        facturaNumero: deliveryData.facturaNumero || undefined,
        deliveredAt,
        partCost: deliveryData.partCost !== undefined ? Number(deliveryData.partCost) : undefined,
        partSupplier: deliveryData.partSupplier || undefined,
        partName: deliveryData.partName || undefined
      });
      serverSynced = Boolean(statusRes?.success);

      if (balancePaid > 0) {
        await api.updateOrdenPago(targetOrderKey, {
          amount: balancePaid,
          method: paymentLabel,
          isFinalPayment: true,
          note: `Cobro final en mostrador (${resText})`
        }).catch(err => console.warn('⚠️ No se pudo sincronizar pago a PostgreSQL:', err.message));
      }
    } catch (apiErr) {
      console.warn('⚠️ Error al contactar API para entrega:', apiErr);
    }

    // 2. Si se vendieron accesorios, descontar su stock de inventory
    if (Array.isArray(accessories) && accessories.length > 0) {
      setInventory(prev => {
        return prev.map(prod => {
          const sold = accessories.find(a => a.id === prod.id || a.sku === prod.sku);
          if (sold) {
            const qty = Number(sold.quantity) || 1;
            return {
              ...prod,
              stock: Math.max(0, (prod.stock || 0) - qty)
            };
          }
          return prod;
        });
      });
    }

    // 3. Registrar venta en el libro de Ventas Diarias (sales)
    // NOTA CONTABLE: Si la factura ya fue emitida desde CommercialInvoicePOS (alreadyRecordedInSales === true),
    // NO duplicar la venta en sales para mantener la integridad de Caja Diaria.
    if (!deliveryData.alreadyRecordedInSales && (totalAmount > 0 || balancePaid > 0 || (Array.isArray(accessories) && accessories.length > 0))) {
      const saleItems = [];

      // A. Ítem del servicio de reparación si se cobró saldo
      if (balancePaid > 0) {
        saleItems.push({
          id: `rep-${orderId || Date.now()}`,
          name: `Reparación: ${repairName || 'Servicio técnico'} (${deviceModel || 'Equipo'}) - Orden ${orderNumber}`,
          category: 'Servicio Técnico / Taller',
          price: balancePaid,
          quantity: 1,
          isService: true
        });
      }

      // B. Ítems de accesorios agregados
      if (Array.isArray(accessories) && accessories.length > 0) {
        accessories.forEach(a => {
          saleItems.push({
            id: a.id,
            name: a.name,
            category: a.category || 'Accesorios',
            price: Number(a.price) || 0,
            quantity: Number(a.quantity) || 1,
            sku: a.sku
          });
        });
      }

      const saleId = `sale-delivery-${Date.now()}`;
      const deliveryReqId = generateClientRequestId();
      const cleanOrderNum = (orderNumber || '').replace(/[^0-9]/g, '');
      const ticketNum = `#TCK-ENT-${cleanOrderNum || (1000 + sales.length + 1)}`;
      const subtotalCalc = balancePaid + accessoriesTotal;

      const newSale = {
        id: saleId,
        clientRequestId: deliveryReqId,
        pendingSync: true,
        ticketNumber: ticketNum,
        documentType: 'ticket_x',
        documentNumber: ticketNum,
        isBudget: false,
        advancePayment: 0,
        createdAt: deliveredAt,
        formattedDate: new Date(deliveredAt).toLocaleString('es-AR'),
        items: saleItems,
        subtotal: subtotalCalc,
        discountType: discount > 0 ? 'fixed' : 'none',
        discountValue: discount,
        discountAmount: discount,
        total: totalAmount,
        cashCollected: totalAmount,
        paymentMethod: paymentLabel,
        cashGiven: cashGiven || 0,
        changeDue: changeDue || 0,
        customer: {
          name: clientName,
          phone: clientPhone
        },
        orderRef: orderNumber,
        seller: 'Mostrador Montec (Entrega Taller)'
      };

      setSales(prev => {
        const updatedSales = [newSale, ...prev];
        try {
          localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updatedSales));
        } catch (e) {}
        return updatedSales;
      });

      // Sincronizar venta comercial en PostgreSQL (Railway) y reconciliar ID real
      try {
        api.createVenta({
          clientRequestId: deliveryReqId,
          ticketNumber: ticketNum,
          documentType: 'ticket_x',
          documentNumber: ticketNum,
          isBudget: false,
          advancePayment: 0,
          cashCollected: totalAmount,
          orderRef: orderNumber,
          items: saleItems,
          subtotal: subtotalCalc,
          discount: discount,
          total: totalAmount,
          paymentMethod: paymentLabel,
          customer: { name: clientName, phone: clientPhone },
          seller: 'Mostrador Montec (Entrega Taller)'
        }).then(res => {
          if (res?.success && res.sale) {
            setSales(prev => {
              const reconciled = prev.map(s =>
                (s.clientRequestId === deliveryReqId || s.id === saleId)
                  ? { ...res.sale, pendingSync: false }
                  : s
              );
              try {
                localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(reconciled));
              } catch (e) {}
              return reconciled;
            });
          }
        }).catch(err => console.warn('⚠️ No se pudo sincronizar venta de entrega con PostgreSQL:', err.message));
      } catch (err) {}

      saveClientToPadron({ name: clientName, phone: clientPhone });
    } else {
      saveClientToPadron({ name: clientName, phone: clientPhone });
    }

    return true;
  };

  /**
   * Marca una orden de reparación como facturada con su número de comprobante fiscal
   */
  const markOrderAsInvoiced = (orderId, facturaNumero = '') => {
    setOrders(prev => {
      const updated = prev.map(o => {
        if (o.id !== orderId && o.orderNumber !== orderId) return o;
        return {
          ...o,
          isFacturada: true,
          facturaNumero: facturaNumero || o.facturaNumero || 'FAC-OK',
          service: {
            ...o.service,
            isFacturada: true,
            facturaNumero: facturaNumero || o.service?.facturaNumero || 'FAC-OK'
          }
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    try {
      api.updateOrdenEstado(orderId, {
        isFacturada: true,
        facturaNumero: facturaNumero || 'FAC-OK'
      }).catch(() => null);
    } catch (e) {}
  };

  // --- Operaciones de Gastos Operativos y Cierre Mensual ---
  const addExpense = async (expenseData) => {
    const rawConcepto = (expenseData.concepto || expenseData.descripcion || '').trim();
    const rawMonto = Number(expenseData.monto) || 0;
    const dateStr = expenseData.fecha ? new Date(expenseData.fecha).toISOString() : new Date().toISOString();

    const payload = {
      concepto: rawConcepto || 'Gasto General',
      descripcion: rawConcepto || 'Gasto General',
      monto: rawMonto,
      categoria: expenseData.categoria || 'Varios',
      metodo_pago: expenseData.metodo_pago || 'Efectivo',
      fecha: dateStr,
      comprobante_url: expenseData.comprobante_url || null,
      notas: expenseData.notas || ''
    };

    // 1. Intentar registrar en PostgreSQL directamente para tener el ID real del servidor
    try {
      const res = await api.createGasto(payload);
      if (res?.success && res.gasto) {
        const serverGasto = res.gasto;
        setExpenses(prev => {
          // Filtrar cualquier gasto duplicado previo con el mismo ID o concepto+monto similar
          const filtered = prev.filter(e => {
            if (String(e.id) === String(serverGasto.id)) return false;
            if (String(e.id).startsWith('exp-') && 
                e.concepto?.toLowerCase() === serverGasto.concepto?.toLowerCase() && 
                Math.abs(Number(e.monto) - Number(serverGasto.monto)) < 0.01) {
              return false;
            }
            return true;
          });
          const updated = [serverGasto, ...filtered];
          try {
            localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
        return serverGasto;
      }
    } catch (e) {
      console.warn('⚠️ No se pudo registrar gasto en PostgreSQL (modo offline):', e.message);
    }

    // 2. Fallback offline: se guarda localmente con ID temporal solo si falló la API
    const offlineExpense = {
      id: `exp-${Date.now()}`,
      ...payload,
      formattedDate: new Date(dateStr).toLocaleString('es-AR'),
      creado_en: new Date().toISOString()
    };

    setExpenses(prev => {
      const updated = [offlineExpense, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    return offlineExpense;
  };

  const updateExpense = (id, updatedFields) => {
    setExpenses(prev => {
      const updated = prev.map(e => {
        if (String(e.id) !== String(id)) return e;
        const finalFecha = updatedFields.fecha ? new Date(updatedFields.fecha).toISOString() : e.fecha;
        return {
          ...e,
          ...updatedFields,
          monto: updatedFields.monto !== undefined ? Number(updatedFields.monto) : e.monto,
          fecha: finalFecha,
          formattedDate: new Date(finalFecha).toLocaleString('es-AR'),
          updatedAt: new Date().toISOString()
        };
      });
      try {
        localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });

    api.updateGasto(id, updatedFields).catch(e => {
      console.warn('⚠️ No se pudo actualizar gasto en PostgreSQL:', e.message);
    });
  };

  const deleteExpense = (id) => {
    setExpenses(prev => {
      const updated = prev.filter(e => String(e.id) !== String(id));
      try {
        localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });

    api.deleteGasto(id).catch(e => {
      console.warn('⚠️ No se pudo eliminar gasto en PostgreSQL:', e.message);
    });
  };

  /**
   * Calcula el balance financiero consolidado para un período libre o mensual:
   * 1. Utilidad de Reparaciones (Taller): Facturación - Costo de Repuestos
   * 2. Utilidad de Productos (Mostrador): Facturación - CMV Costo de Mercadería
   * 3. Gastos Fijos y Operativos
   * 4. Resultado Neto Final Real de Bolsillo
   */
  const getPeriodFinancialSummary = (params = {}) => {
    // Soporte para firma polimórfica: (targetMonth, targetYear) o ({ startDate, endDate, month, year })
    let startDate = null;
    let endDate = null;
    let month = null;
    let year = null;

    if (typeof params === 'number' || typeof arguments[1] === 'number') {
      month = parseInt(params, 10);
      year = parseInt(arguments[1], 10);
    } else if (params && typeof params === 'object') {
      startDate = params.startDate;
      endDate = params.endDate;
      month = params.month !== undefined ? parseInt(params.month, 10) : (params.targetMonth !== undefined ? parseInt(params.targetMonth, 10) : null);
      year = params.year !== undefined ? parseInt(params.year, 10) : (params.targetYear !== undefined ? parseInt(params.targetYear, 10) : null);
    }

    const parseLocalDateBound = (val, isEnd = false) => {
      if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
        const [y, m, d] = val.trim().split('-').map(Number);
        return isEnd
          ? new Date(y, m - 1, d, 23, 59, 59, 999)
          : new Date(y, m - 1, d, 0, 0, 0, 0);
      }
      const dt = new Date(val);
      if (isEnd) dt.setHours(23, 59, 59, 999);
      else dt.setHours(0, 0, 0, 0);
      return dt;
    };

    let startMs = 0;
    let endMs = Infinity;

    if (startDate && endDate) {
      startMs = parseLocalDateBound(startDate, false).getTime();
      endMs = parseLocalDateBound(endDate, true).getTime();
    } else {
      const now = new Date();
      const targetMonth = month || (now.getMonth() + 1);
      const targetYear = year || now.getFullYear();

      const s = new Date(targetYear, targetMonth - 1, 1, 0, 0, 0, 0);
      const e = new Date(targetYear, targetMonth, 0, 23, 59, 59, 999);
      startMs = s.getTime();
      endMs = e.getTime();
      month = targetMonth;
      year = targetYear;
    }

    // Helper para verificar si un timestamp o fecha YYYY-MM-DD cae en el período (en hora local)
    const isTimestampInPeriod = (timestamp) => {
      if (!timestamp) return false;
      if (typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(timestamp.trim())) {
        const [y, m, d] = timestamp.trim().split('-').map(Number);
        const t = new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
        return !isNaN(t) && t >= startMs && t <= endMs;
      }
      const t = new Date(timestamp).getTime();
      return !isNaN(t) && t >= startMs && t <= endMs;
    };

    // ──────────────────────────────────────────────────────────────────────────
    // 1. REPARACIONES (TALLER TÉCNICO) & ÓRDENES ENTREGADAS
    // ──────────────────────────────────────────────────────────────────────────
    let repairsRevenue = 0;
    let repairsCash = 0;
    let repairsBank = 0;
    let repairsCard = 0;
    let repairsPartsCost = 0;
    let missingCostCount = 0;

    const deliveredOrdersInPeriod = [];

    (orders || []).forEach(o => {
      if (!o) return;

      // Fecha representativa de la entrega / resolución
      const deliveryTime = o.service?.deliveredAt || o.deliveredAt || o.updatedAt || o.createdAt;
      const isDelivered = o.status === 'delivered';
      const isDeliveredInPeriod = isDelivered && isTimestampInPeriod(deliveryTime);

      // 1.a Sumar cobros realizados en el período
      const pList = Array.isArray(o.payments) ? o.payments : [];
      pList.forEach(p => {
        if (!p || !p.amount) return;
        const pDate = p.timestamp || o.createdAt;
        if (isTimestampInPeriod(pDate)) {
          const amt = Number(p.amount || 0);
          repairsRevenue += amt;
          const method = String(p.method || '').toLowerCase();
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
      });

      // 1.b Si la orden fue entregada en este período, incluirla en la lista detallada y computar su costo de repuesto
      if (isDeliveredInPeriod) {
        const rawCost = o.partCost ?? o.service?.partCost ?? o.service_data?.partCost ?? 0;
        const partCostNum = Math.max(0, Number(rawCost) || 0);
        repairsPartsCost += partCostNum;

        if (partCostNum === 0) {
          missingCostCount++;
        }

        // Total cobrado por la reparación
        const budgetTotal = Number(o.service?.budgetTotal || 0);
        const paymentsTotal = pList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        const effectiveCharged = budgetTotal > 0 ? budgetTotal : paymentsTotal;
        const netUtility = effectiveCharged - partCostNum;
        const marginPct = effectiveCharged > 0 ? Math.round((netUtility / effectiveCharged) * 100) : 0;

        deliveredOrdersInPeriod.push({
          id: o.id,
          orderNumber: o.orderNumber || `#ORD-${o.id}`,
          deliveredAt: deliveryTime,
          clientName: o.customer?.name || o.client?.name || 'Cliente Mostrador',
          clientPhone: o.customer?.phone || o.client?.phone || '',
          deviceModel: `${o.device?.brand || ''} ${o.device?.model || ''}`.trim() || 'Dispositivo',
          requestedRepair: o.service?.requestedRepair || o.service?.issue || 'Servicio Técnico',
          issue: o.service?.issue || o.service?.requestedRepair || 'Servicio Técnico',
          budgetTotal: effectiveCharged,
          charged: effectiveCharged,
          partCost: partCostNum,
          hasCost: partCostNum > 0,
          partSupplier: o.partSupplier || o.service?.partSupplier || '',
          partName: o.partName || o.service?.partName || '',
          netUtility,
          netProfit: netUtility,
          marginPct,
          marginPercent: marginPct,
          repairResolution: o.repairResolution || o.service?.repairResolution || 'ready',
          status: o.status
        });
      }
    });

    // Ordenar órdenes entregadas cronológicamente más recientes primero
    deliveredOrdersInPeriod.sort((a, b) => new Date(b.deliveredAt || 0) - new Date(a.deliveredAt || 0));

    const repairsNetProfit = repairsRevenue - repairsPartsCost;
    const repairsMarginPercent = repairsRevenue > 0 ? Number(((repairsNetProfit / repairsRevenue) * 100).toFixed(1)) : 0;

    // ──────────────────────────────────────────────────────────────────────────
    // 2. VENTAS DE PRODUCTOS (MOSTRADOR / ACCESORIOS / POS)
    // ──────────────────────────────────────────────────────────────────────────
    let productsRevenue = 0;
    let productsCost = 0; // CMV
    let productsCash = 0;
    let productsBank = 0;
    let productsCard = 0;
    let productsSalesCount = 0;
    const soldProductsInPeriod = [];
    const invoicesInPeriod = [];

    // Mapa rápido de costos de inventario para lookup de CMV
    const inventoryCostMap = new Map();
    (inventory || []).forEach(prod => {
      if (prod) {
        if (prod.sku) inventoryCostMap.set(String(prod.sku).toLowerCase(), Number(prod.costPrice || 0));
        if (prod.id) inventoryCostMap.set(String(prod.id), Number(prod.costPrice || 0));
        if (prod.barcode) inventoryCostMap.set(String(prod.barcode), Number(prod.costPrice || 0));
      }
    });

    (sales || []).forEach(s => {
      if (!s) return;
      const sDate = s.createdAt || s.fecha;
      if (!isTimestampInPeriod(sDate)) return;

      const docNumber = s.documentNumber || s.ticketNumber || `#VENTA-${s.id}`;
      const docType = s.documentType || 'ticket_x';
      const customerName = s.customer?.name || s.customerName || 'Consumidor Final';
      const paymentMethod = s.paymentMethod || 'Efectivo';

      let saleHasProducts = false;
      let saleHasServices = false;
      const items = Array.isArray(s.items) ? s.items : [];

      if (items.length > 0) {
        items.forEach((it, idx) => {
          // Si el ítem es servicio técnico de taller, se excluye de la venta de productos comerciales
          if (it.isService === true || it.category === 'Servicio Técnico / Taller' || (it.name && it.name.startsWith('Reparación:'))) {
            saleHasServices = true;
            return;
          }

          saleHasProducts = true;
          const qty = Number(it.quantity) || 1;
          const unitPrice = Number(it.price || 0);
          const itemPrice = unitPrice * qty;
          productsRevenue += itemPrice;

          // Calcular CMV real del producto (si es SERV-01 / sin costo cargado, queda en $0 sin inventar 45%)
          const skuUpper = String(it.sku || '').trim().toUpperCase();
          let unitCost = 0;
          if (!skuUpper.startsWith('SERV-')) {
            unitCost = Number(it.costPrice || 0);
            if (unitCost <= 0) {
              const bySku = it.sku ? inventoryCostMap.get(String(it.sku).toLowerCase()) : null;
              const byId = it.id ? inventoryCostMap.get(String(it.id)) : null;
              unitCost = Number(bySku || byId || 0);
            }
          }
          const totalCost = unitCost * qty;
          productsCost += totalCost;

          const itemNetProfit = itemPrice - totalCost;
          const itemMarginPct = itemPrice > 0 ? Math.round((itemNetProfit / itemPrice) * 100) : 0;

          soldProductsInPeriod.push({
            id: `${s.id}_${idx}`,
            saleId: s.id,
            date: sDate,
            documentNumber: docNumber,
            documentType: docType,
            cae: s.cae || null,
            customerName,
            paymentMethod,
            productName: it.name || it.title || 'Producto Mostrador',
            sku: it.sku || '',
            category: it.category || 'Mostrador',
            quantity: qty,
            unitPrice,
            subtotal: itemPrice,
            unitCost,
            totalCost,
            netProfit: itemNetProfit,
            marginPercent: itemMarginPct
          });
        });
      } else {
        // Venta sin desglose de ítems (venta directa sin costo cargado -> CMV $0)
        saleHasProducts = true;
        const totalAmt = Number(s.total || 0);
        const estCost = 0;
        productsRevenue += totalAmt;
        productsCost += estCost;

        const itemNetProfit = totalAmt - estCost;
        const itemMarginPct = totalAmt > 0 ? Math.round((itemNetProfit / totalAmt) * 100) : 0;

        soldProductsInPeriod.push({
          id: `${s.id}_direct`,
          saleId: s.id,
          date: sDate,
          documentNumber: docNumber,
          documentType: docType,
          cae: s.cae || null,
          customerName,
          paymentMethod,
          productName: s.notes || 'Venta Directa Mostrador',
          sku: '',
          category: 'Mostrador',
          quantity: 1,
          unitPrice: totalAmt,
          subtotal: totalAmt,
          unitCost: estCost,
          totalCost: estCost,
          netProfit: itemNetProfit,
          marginPercent: itemMarginPct
        });
      }

      // Registrar factura / comprobante del período
      const itemsSummary = items.length > 0
        ? items.map(it => `${Number(it.quantity) || 1}x ${it.name || it.title || 'Ítem'}`).join(' · ')
        : (s.notes || 'Venta directa mostrador');

      invoicesInPeriod.push({
        id: s.id,
        date: sDate,
        documentNumber: docNumber,
        documentType: docType,
        documentStatus: s.documentStatus || 'emitido',
        cae: s.cae || null,
        caeVto: s.caeVto || null,
        isBudget: Boolean(s.isBudget),
        orderRef: s.orderRef || null,
        customerName,
        customerDoc: s.customer?.docNumber ? `${s.customer?.docType || 'DNI'} ${s.customer.docNumber}` : '',
        paymentMethod,
        itemsCount: items.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0) || 1,
        itemsSummary,
        hasProducts: saleHasProducts,
        hasServices: saleHasServices,
        total: Number(s.total || 0)
      });

      if (saleHasProducts) {
        productsSalesCount++;
        const amt = Number(s.total || 0);
        const method = String(s.paymentMethod || '').toLowerCase();
        if (method.includes('efectivo') || method === 'cash') {
          productsCash += amt;
        } else if (method.includes('transf') || method.includes('banco') || method.includes('mp') || method.includes('mercado')) {
          productsBank += amt;
        } else if (method.includes('tarjet') || method.includes('debito') || method.includes('credito')) {
          productsCard += amt;
        } else {
          productsCash += amt;
        }
      }
    });

    soldProductsInPeriod.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    invoicesInPeriod.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    const productsNetProfit = productsRevenue - productsCost;
    const productsMarginPercent = productsRevenue > 0 ? Number(((productsNetProfit / productsRevenue) * 100).toFixed(1)) : 0;

    // ──────────────────────────────────────────────────────────────────────────
    // 3. GASTOS OPERATIVOS DEL PERÍODO
    // ──────────────────────────────────────────────────────────────────────────
    let expensesTotal = 0;
    let expensesCash = 0;
    let expensesBank = 0;
    let expensesCard = 0;
    let expensesCount = 0;
    const categoryTotals = {};
    const seenExpenseKeys = new Set();

    (expenses || []).forEach(e => {
      if (!e) return;
      const eDate = e.fecha || e.creado_en;
      if (!isTimestampInPeriod(eDate)) return;

      const idKey = String(e.id);
      const minStr = new Date(eDate).toISOString().slice(0, 16);
      const contentKey = `${(e.concepto || '').toLowerCase().trim()}_${Number(e.monto)}_${e.categoria}_${minStr}`;

      if (seenExpenseKeys.has(idKey) || seenExpenseKeys.has(contentKey)) {
        return;
      }
      seenExpenseKeys.add(idKey);
      seenExpenseKeys.add(contentKey);

      const amt = Number(e.monto || 0);
      expensesTotal += amt;
      expensesCount++;

      const method = String(e.metodo_pago || '').toLowerCase();
      if (method.includes('efectivo') || method === 'cash') {
        expensesCash += amt;
      } else if (method.includes('transf') || method.includes('banco') || method.includes('mp') || method.includes('mercado')) {
        expensesBank += amt;
      } else if (method.includes('tarjet') || method.includes('debito') || method.includes('credito')) {
        expensesCard += amt;
      } else {
        expensesCash += amt;
      }

      const cat = e.categoria || 'Varios';
      categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
    });

    const byCategory = Object.entries(categoryTotals).map(([categoria, total]) => ({
      categoria,
      total,
      percentage: expensesTotal > 0 ? ((total / expensesTotal) * 100).toFixed(1) : 0
    })).sort((a, b) => b.total - a.total);

    // ──────────────────────────────────────────────────────────────────────────
    // 4. RESUMEN EJECUTIVO Y RESULTADO NETO FINAL
    // ──────────────────────────────────────────────────────────────────────────
    const totalRevenue = repairsRevenue + productsRevenue;
    const totalDirectCost = repairsPartsCost + productsCost;
    const grossProfit = repairsNetProfit + productsNetProfit; // Ganancia bruta consolidada (Taller + Productos)
    const finalNetProfit = grossProfit - expensesTotal; // Ganancia Limpia Real de Bolsillo

    const totalCashIn = repairsCash + productsCash;
    const totalBankIn = repairsBank + productsBank;
    const totalCardIn = repairsCard + productsCard;

    const cashOnHand = totalCashIn - expensesCash;
    const bankBalance = totalBankIn - expensesBank;

    return {
      period: {
        startDate,
        endDate,
        month,
        year,
        startMs,
        endMs
      },
      // 1. Taller Técnico (Reparaciones)
      repairs: {
        revenue: repairsRevenue,
        partsCost: repairsPartsCost,
        netProfit: repairsNetProfit,
        marginPercent: repairsMarginPercent,
        deliveredCount: deliveredOrdersInPeriod.length,
        count: deliveredOrdersInPeriod.length,
        missingCostCount,
        deliveredOrders: deliveredOrdersInPeriod
      },
      repairsProfitability: {
        revenue: repairsRevenue,
        partsCost: repairsPartsCost,
        netProfit: repairsNetProfit,
        marginPercent: repairsMarginPercent,
        count: deliveredOrdersInPeriod.length,
        deliveredCount: deliveredOrdersInPeriod.length,
        missingCostCount,
        deliveredOrders: deliveredOrdersInPeriod
      },
      // 2. Venta de Productos (Mostrador / Accesorios)
      products: {
        revenue: productsRevenue,
        cost: productsCost,
        cogs: productsCost,
        netProfit: productsNetProfit,
        marginPercent: productsMarginPercent,
        salesCount: productsSalesCount,
        count: productsSalesCount,
        soldProducts: soldProductsInPeriod
      },
      salesProfitability: {
        revenue: productsRevenue,
        cost: productsCost,
        cogs: productsCost,
        netProfit: productsNetProfit,
        marginPercent: productsMarginPercent,
        salesCount: productsSalesCount,
        count: productsSalesCount,
        soldProducts: soldProductsInPeriod
      },
      invoices: invoicesInPeriod,
      // 3. Gastos Operativos
      operationalExpenses: expensesTotal,
      finalNetPocketProfit: finalNetProfit,
      expenses: {
        total: expensesTotal,
        cash: expensesCash,
        bank: expensesBank,
        card: expensesCard,
        count: expensesCount,
        byCategory
      },
      // 4. Resultado Consolidado Ejecutivo
      executive: {
        totalRevenue,
        totalDirectCost,
        grossProfit,
        operatingExpenses: expensesTotal,
        finalNetProfit,
        marginPercent: totalRevenue > 0 ? Number(((finalNetProfit / totalRevenue) * 100).toFixed(1)) : 0
      },
      // Compatibilidad con vistas previas
      income: {
        total: totalRevenue,
        sales: productsRevenue,
        repairs: repairsRevenue,
        cash: totalCashIn,
        bank: totalBankIn,
        card: totalCardIn,
        salesCount: productsSalesCount,
        repairsCount: deliveredOrdersInPeriod.length
      },
      netBalance: finalNetProfit,
      cashBreakdown: {
        cashOnHand,
        incomeCash: totalCashIn,
        expenseCash: expensesCash,
        bankBalance,
        incomeBank: totalBankIn,
        expenseBank: expensesBank,
        cardBalance: totalCardIn - expensesCard
      }
    };
  };

  /**
   * Wrapper retrocompatible para getMonthlyFinancialSummary
   */
  const getMonthlyFinancialSummary = (targetMonth, targetYear) => {
    return getPeriodFinancialSummary({ targetMonth, targetYear });
  };

  // --- Restaurar valores de fábrica ---
  const resetToDefaults = () => {
    setModels(MODELS_DATABASE);
    setIssues(ISSUE_TYPES);
    setInventory(ACCESSORIES_DATABASE);
    setAccessories(ACCESSORIES_DATABASE);
  };

  // --- Función calculadora de cotizaciones reactiva con los datos actuales ---
  const calculateCurrentEstimate = (deviceType, modelId, issueId, customModel = '', extraOptions = {}) => {
    const model = models.find(m => m.id === modelId);
    const issue = issues.find(i => i.id === issueId);

    if (!issue) return null;

    const targetModelName = customModel && customModel.trim() !== '' ? customModel.trim() : (model ? model.model : '');
    const targetBrand = model ? model.brand : '';

    // A. LÓGICA ESPECIALIZADA PARA IPHONE (PANTALLAS & BATERÍAS CON MICROELECTRÓNICA)
    if (deviceType === 'iphone' && model) {
      const genInfo = getIphoneGenerationInfo(targetModelName);
      const modelCfg = iphoneConfigs[model.id] || (buildDefaultIphoneConfigs()[model.id]) || {
        screenLabor: { compatible_unknown: 32000, ic_transplant: 55000, screen_premium: 30000, screen_incell_oled_premium: 30000 },
        batteryLabor: { standard_unknown: 28000, bms_transplant: 48000, battery_standard_100: 25000 }
      };

      // 1. MÓDULO / PANTALLA IPHONE:
      // - iPhone 6 al 8 Plus / X / XS / XR: Calidad Premium con reprogramación True Tone incluida.
      // - iPhone 11 en adelante: Opción 1 Calidad Premium vs Opción 2 Calidad Original sin avisos.
      if (issueId === 'screen') {
        const moduleEstimate = calculateModuleEstimate(targetModelName, 'Apple', dolarRate, pricingRules);
        const basePartCostArs = moduleEstimate && moduleEstimate.bestOption 
          ? moduleEstimate.bestOption.cost_ars 
          : Math.round(35 * dolarRate);

        const screenFloor = getMinimumRepairPrice('iphone', 'screen');
        const availableModalities = genInfo.isScreenBefore11 
          ? IPHONE_SCREEN_MODALITIES_PRE_11 
          : IPHONE_SCREEN_MODALITIES_POST_11;

        const modalities = availableModalities.map(mod => {
          const labor = modelCfg.screenLabor?.[mod.key] || mod.defaultLabor;
          const totalRaw = basePartCostArs + labor;
          const finalPrice = Math.max(screenFloor, Math.round(totalRaw / 500) * 500);
          return {
            ...mod,
            labor,
            partCostArs: Math.round(basePartCostArs),
            finalPrice
          };
        });

        // Selección activa: si la clave enviada existe en las modalidades del modelo, usarla; si no, la primera válida
        const selectedKey = extraOptions.iphoneOptionKey;
        const activeMod = modalities.find(m => m.key === selectedKey) || modalities[0];

        const modTime = getRepairTimeInfo('iphone', 'screen', activeMod.key);
        return {
          minPrice: activeMod.finalPrice,
          maxPrice: activeMod.finalPrice,
          duration: modTime.label,
          timeCondition: modTime.condition,
          timeFullText: modTime.fullText,
          repairTime: modTime,
          warranty: '30 días de garantía escrita',
          issueName: 'Módulo / Pantalla Completa',
          issueBadge: activeMod.badge,
          qualityLabel: activeMod.name,
          iosNotice: activeMod.iosNotice,
          isIphoneSpecialized: true,
          modalities,
          selectedModality: activeMod,
          modelName: targetModelName,
          brand: 'Apple',
          isDirectMatch: true,
          dolarRate,
          dolarInfo
        };
      }

      // 2. BATERÍA IPHONE:
      // - iPhone 6 al 8 Plus / X: Opción estándar de Cambio de Batería (Calidad Original) con 100% automático.
      // - iPhone XS, XR, SE 2020 en adelante: Opción 1 Premium (económica) vs Opción 2 Traspaso de Flex & Reprogramación 100%.
      if (issueId === 'battery') {
        const guildBatteryUsd = modelCfg.guildBateriaUsd || getGuildBateriaCost(targetModelName);
        const marginUsd = modelCfg.montecMarginUsd || getMontecIphoneMarginUsd(targetModelName);
        const baseBatteryCostArs = Math.round(guildBatteryUsd * dolarRate);
        const batteryFloor = getMinimumRepairPrice('iphone', 'battery');

        const availableModalities = genInfo.isBatteryWithoutBmsLock
          ? IPHONE_BATTERY_MODALITIES_PRE_XS
          : IPHONE_BATTERY_MODALITIES_POST_XS;

        const modalities = availableModalities.map(mod => {
          let labor = modelCfg.batteryLabor?.[mod.key];
          if (!labor) {
            if (mod.key === 'standard_unknown') labor = Math.round((marginUsd * 0.85 * dolarRate) / 500) * 500;
            else if (mod.key === 'bms_transplant') labor = Math.round((marginUsd * 1.15 * dolarRate) / 500) * 500;
            else labor = Math.round((marginUsd * 0.9 * dolarRate) / 500) * 500;
          }
          const tagOnBonus = mod.key === 'bms_transplant' ? 8000 : 0; // Insumo flex tag-on reprogramable
          const totalRaw = baseBatteryCostArs + labor + tagOnBonus;
          const finalPrice = Math.max(batteryFloor, Math.round(totalRaw / 500) * 500);
          return {
            ...mod,
            labor,
            partCostArs: Math.round(baseBatteryCostArs),
            finalPrice
          };
        });

        // Selección activa: para XS en adelante preseleccionar bms_transplant; para pre-XS la única modalidad
        const selectedKey = extraOptions.iphoneOptionKey;
        const activeMod = modalities.find(m => m.key === selectedKey) 
          || modalities.find(m => m.key === 'bms_transplant') 
          || modalities[0];

        const batteryTime = getRepairTimeInfo('iphone', 'battery', activeMod.key);
        return {
          minPrice: activeMod.finalPrice,
          maxPrice: activeMod.finalPrice,
          duration: batteryTime.label,
          timeCondition: batteryTime.condition,
          timeFullText: batteryTime.fullText,
          repairTime: batteryTime,
          warranty: '30 días de garantía escrita',
          issueName: 'Cambio de Batería Original / Premium',
          issueBadge: activeMod.badge,
          qualityLabel: activeMod.name,
          iosNotice: activeMod.iosNotice,
          isIphoneSpecialized: true,
          modalities,
          selectedModality: activeMod,
          modelName: targetModelName,
          brand: 'Apple',
          isDirectMatch: true,
          dolarRate,
          dolarInfo
        };
      }

      // 3. REPARACIÓN EN PLACA (Sonido, Señal, Mojado, En Corto, Face ID, etc.)
      if (issueId === 'motherboard') {
        const guildPlacaUsd = modelCfg.guildPlacaUsd || getGuildPlacaCost(targetModelName);
        const marginUsd = modelCfg.montecMarginUsd || getMontecIphoneMarginUsd(targetModelName);
        const totalUsd = guildPlacaUsd + marginUsd;
        const placaFloor = getMinimumRepairPrice('iphone', 'motherboard');
        const finalPrice = Math.max(placaFloor, Math.round((totalUsd * dolarRate) / 1000) * 1000);

        const mbTime = getRepairTimeInfo('iphone', 'motherboard');
        return {
          minPrice: finalPrice,
          maxPrice: finalPrice,
          duration: mbTime.label,
          timeCondition: mbTime.condition,
          timeFullText: mbTime.fullText,
          repairTime: mbTime,
          warranty: '30 días escrita',
          issueName: issue.name,
          issueBadge: 'Garantía Escrita',
          qualityLabel: 'Diagnóstico y Reparación de Placa Madre (Solución a fallas complejas, encendido o reinicios)',
          modelName: targetModelName,
          brand: 'Apple',
          isDirectMatch: true,
          dolarRate,
          dolarInfo,
          notes: `Gremio: $${guildPlacaUsd} USD + Ganancia Montec: $${marginUsd} USD`
        };
      }

      // 4. CAMBIO DE TAPA TRASERA DE VIDRIO (Láser / Proceso Térmico)
      // iPhone 6 al 7 Plus son chasis de aluminio, no tienen vidrio trasero
      if (issueId === 'back-glass') {
        if (!genInfo.hasBackGlass) {
          return null;
        }

        const guildTapaUsd = modelCfg.guildTapaUsd || getGuildTapaCost(targetModelName);
        const marginUsd = modelCfg.montecMarginUsd || getMontecIphoneMarginUsd(targetModelName);
        const totalUsd = guildTapaUsd + marginUsd;
        const tapaFloor = getMinimumRepairPrice('iphone', 'back-glass');
        const finalPrice = Math.max(tapaFloor, Math.round((totalUsd * dolarRate) / 1000) * 1000);

        const bgTime = getRepairTimeInfo('iphone', 'back-glass');
        return {
          minPrice: finalPrice,
          maxPrice: finalPrice,
          duration: bgTime.label,
          timeCondition: bgTime.condition,
          timeFullText: bgTime.fullText,
          repairTime: bgTime,
          warranty: '30 días escrita',
          issueName: 'Cambio de Tapa Trasera de Vidrio (Láser / Proceso Térmico)',
          issueBadge: 'Láser & Precisión',
          qualityLabel: 'Vidrio Trasero de Alta Resistencia y Acabado Original (Compatible con Carga Inalámbrica / MagSafe)',
          modelName: targetModelName,
          brand: 'Apple',
          isDirectMatch: true,
          dolarRate,
          dolarInfo,
          notes: `Gremio: $${guildTapaUsd} USD + Ganancia Montec: $${marginUsd} USD`
        };
      }
    }

    // B. LÓGICA PARA ANDROID & NOTEBOOKS (MÓDULOS CON REGLAS DINÁMICAS)
    if (issueId === 'screen' && targetModelName) {
      const moduleEstimate = calculateModuleEstimate(targetModelName, targetBrand, dolarRate, pricingRules);
      if (moduleEstimate && moduleEstimate.success) {
        const screenTime = getRepairTimeInfo(deviceType, 'screen');
        return {
          minPrice: moduleEstimate.minPrice,
          maxPrice: moduleEstimate.maxPrice,
          duration: screenTime.label,
          timeCondition: screenTime.condition,
          timeFullText: screenTime.fullText,
          repairTime: screenTime,
          warranty: '30 días escrita',
          issueName: issue.name,
          issueBadge: moduleEstimate.badge,
          qualityLabel: moduleEstimate.qualityLabel,
          options: moduleEstimate.options,
          optionsCount: moduleEstimate.optionsCount,
          bestOption: moduleEstimate.bestOption,
          modelName: targetModelName,
          brand: targetBrand || (moduleEstimate.bestOption ? moduleEstimate.bestOption.brand : 'Genérico'),
          isDirectMatch: true,
          dolarRate: dolarRate,
          dolarInfo: dolarInfo
        };
      }
    }

    // B.2 LÓGICA ESPECIALIZADA PARA ANDROID: BATERÍAS, PLACAS DE CARGA Y PARLANTES (Mano de obra fija $35.000)
    if (deviceType === 'android' && ['battery', 'charging-port', 'speaker'].includes(issueId) && targetModelName) {
      const partEstimate = calculateAndroidPartEstimate(issueId, targetModelName, targetBrand, dolarRate);
      if (partEstimate && partEstimate.success) {
        const partTime = getRepairTimeInfo('android', issueId);
        return {
          minPrice: partEstimate.minPrice,
          maxPrice: partEstimate.maxPrice,
          duration: partTime.label,
          timeCondition: partTime.condition,
          timeFullText: partTime.fullText,
          repairTime: partTime,
          warranty: '30 días escrita',
          issueName: issue.name,
          issueBadge: partEstimate.badge,
          qualityLabel: partEstimate.qualityLabel,
          partCostArs: partEstimate.partCostArs,
          laborArs: partEstimate.laborArs,
          notes: partEstimate.notes,
          bestOption: partEstimate.bestOption,
          modelName: targetModelName,
          brand: targetBrand || 'Genérico',
          isDirectMatch: partEstimate.isDirectMatch,
          dolarRate: dolarRate,
          dolarInfo: dolarInfo
        };
      }
    }

    // C. Fallback estándar para otras fallas
    const baseRange = issue.basePrices[deviceType] || issue.basePrices.android || { min: pricingRules.minLaborArs, max: pricingRules.minLaborArs + 20000 };
    let multiplier = 1.0;

    if (model) {
      const isRecent = model.year >= 2023;
      const isApple = model.brand === 'Apple';
      const isPro = (model.model || '').toLowerCase().includes('pro') || (model.model || '').toLowerCase().includes('ultra');

      if (isApple && isPro) multiplier = 1.35;
      else if (isApple) multiplier = 1.15;
      else if (isPro) multiplier = 1.25;
      else if (isRecent) multiplier = 1.1;
    }

    const fallbackQualityMap = {
      'screen': 'Calidad Premium (Excelente brillo, color y respuesta táctil)',
      'battery': 'Batería Nueva de Alta Capacidad y Rendimiento',
      'back-glass': 'Vidrio Trasero de Alta Resistencia y Acabado Original (Compatible con Carga Inalámbrica / MagSafe)',
      'charging-port': 'Repuesto Nuevo y Limpieza Profunda (Carga rápida y conexión estable)',
      'speaker': 'Reemplazo de Altavoz / Parlante (Audio limpio y volumen potente sin distorsión)',
      'motherboard': 'Diagnóstico y Reparación de Placa Madre (Solución a fallas complejas, encendido o reinicios)',
      'software': 'Restauración y Optimización de Sistema (Solución a lentitud y bloqueos)'
    };
    const resolvedQualityLabel = fallbackQualityMap[issueId] || 'Repuesto Seleccionado Calidad Premium';

    const floorMin = getMinimumRepairPrice(deviceType, issueId);
    const min = Math.max(floorMin, Math.round((baseRange.min * multiplier) / 500) * 500);
    const max = Math.max(min, Math.round((baseRange.max * multiplier) / 500) * 500);

    const fallbackTime = getRepairTimeInfo(deviceType, issueId, extraOptions?.iphoneOptionKey);

    return {
      minPrice: min,
      maxPrice: max,
      duration: fallbackTime.label,
      timeCondition: fallbackTime.condition,
      timeFullText: fallbackTime.fullText,
      repairTime: fallbackTime,
      warranty: '30 días escrita',
      issueName: issue.name,
      issueBadge: 'Instalación Incluida',
      qualityLabel: resolvedQualityLabel,
      modelName: targetModelName || (model ? model.model : 'Modelo Personalizado'),
      brand: targetBrand || (model ? model.brand : 'Genérico'),
      isDirectMatch: false,
      dolarRate: dolarRate,
      dolarInfo: dolarInfo
    };
  };

  const triggerManualBackup = async () => {
    try {
      // 1. Respaldar en PostgreSQL todas las configuraciones actuales
      await Promise.allSettled([
        api.saveSetting('models', models),
        api.saveSetting('issues', issues),
        api.saveSetting('pricing_rules', pricingRules),
        api.saveSetting('iphone_configs', iphoneConfigs),
        api.saveBusinessConfig(businessConfig)
      ]);

      // 2. Obtener el snapshot completo desde PostgreSQL
      const backup = await api.getFullBackup();
      if (backup) {
        // Descargar copia física JSON al dispositivo
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backup, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", `montec_backup_cloud_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        return { success: true, message: 'Copia de seguridad en la nube y archivo JSON generados con éxito' };
      }
      return { success: true, message: 'Datos respaldados exitosamente en PostgreSQL' };
    } catch (e) {
      console.error('Error generando backup:', e);
      return { success: false, error: e.message };
    }
  };

  return (
    <DataContext.Provider value={{
      models,
      issues,
      accessories,
      inventory,
      products: inventory,
      addProduct,
      addMultipleProducts,
      updateProduct,
      updateProductStock,
      deleteProduct,
      sales,
      recordSale,
      recordSaleAsync,
      emitFiscalSaleAsync,
      emitCreditNoteAsync,
      updateSale,
      recordUnifiedDelivery,
      deleteSale,
      expenses,
      addExpense,
      updateExpense,
      deleteExpense,
      getMonthlyFinancialSummary,
      getPeriodFinancialSummary,
      dolarRate,
      dolarInfo,
      refreshDolarRate: updateDolar,
      pricingRules,
      updatePricingRules,
      resetPricingRules,
      iphoneConfigs,
      updateIphoneConfig,
      resetIphoneConfigs,
      isAdminAuthenticated,
      setIsAdminAuthenticated,
      isAdminOpen,
      setIsAdminOpen,
      isQuoteModalOpen,
      setIsQuoteModalOpen,
      loginAdmin,
      logoutAdmin,
      addModel,
      updateModel,
      deleteModel,
      updateIssuePrices,
      updateIssueMeta,
      addAccessory,
      updateAccessory,
      deleteAccessory,
      resetToDefaults,
      calculateCurrentEstimate,
      orders,
      isEmployeeAuthenticated,
      isTallerOpen,
      setIsTallerOpen,
      loginEmployee,
      logoutEmployee,
      createRepairOrder,
      updateRepairOrder,
      updateOrderCustomer,
      updateOrderPartCost,
      updateOrderBudget,
      markOrderAsInvoiced,
      updateRepairOrderStatus,
      addOrderInternalNote,
      recordOrderPayment,
      deleteRepairOrder,
      searchClients,
      lookupClientByDoc,
      serverStatus,
      serverHealth,
      refreshConnection: syncWithServer,
      triggerManualBackup,
      api,
      panelTheme,
      togglePanelTheme,
      setPanelTheme,
      businessConfig,
      updateBusinessConfig,
      resetBusinessConfig,
      formatWhatsAppTemplate
    }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData debe utilizarse dentro de un DataProvider');
  }
  return context;
}
