/**
 * BUSCADOR DE REPUESTOS EN PROVEEDORES + COTIZADOR MONTEC
 * Lee los catálogos reales (CellStore, Grupo Armar, SmartSupply, SoulFix)
 * y calcula costo + precio sugerido al público según las reglas de Montec.
 */

import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DOLAR_RATE = Number(process.env.DOLAR_FALLBACK_RATE || 1450);
const ANDROID_PARTS_LABOR_ARS = 35000;
const ROUND_STEP = 500;
const SCRAPER_DAILY_TIME = (process.env.SCRAPER_DAILY_TIME || '05:30').trim();
const LIVE_CATALOG_DB_KEY = 'supplier_catalogs_meta';

const CATALOG_FILES = [
  { file: 'cellstoreParts.json', script: 'scrape_cellstore.cjs', provider: 'CellStore' },
  { file: 'grupoarmarParts.json', script: 'scrape_grupoarmar.cjs', provider: 'Grupo Armar' },
  { file: 'smartsupplyParts.json', script: 'scrape_smartsupply.cjs', provider: 'SmartSupply' },
  { file: 'soulfixParts.json', script: 'scrape_soulfix.cjs', provider: 'SoulFix' }
];

let cachedParts = null;
let catalogTokenFreq = new Map();
let scraperBusy = false;
let scraperTimer = null;
let dbQueryRef = null;
let dbIsConnectedRef = () => false;
let lastScanInfo = {
  lastRunDate: '',
  lastRunAt: null,
  totalParts: 0,
  providers: {}
};

function normalizeText(str = '') {
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadSupplierCatalogs() {
  if (cachedParts) return cachedParts;

  const candidateDirs = [
    path.resolve(__dirname, '../data'),
    path.resolve(__dirname, '../../src/data')
  ];
  const dataDir = candidateDirs.find((d) =>
    fs.existsSync(path.join(d, 'grupoarmarParts.json')) || fs.existsSync(path.join(d, 'smartsupplyParts.json'))
  );

  if (!dataDir) {
    console.warn('⚠️ [SupplierCatalog] No se encontró directorio src/data con catálogos JSON.');
    cachedParts = [];
    return cachedParts;
  }

  const all = [];
  for (const { file, provider } of CATALOG_FILES) {
    const fullPath = path.join(dataDir, file);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.parts) ? raw.parts : [];
      for (const p of list) {
        const name = String(p.name || p.raw_name || '').trim();
        if (!name) continue;
        const costUsd = Number(p.price_usd || p.cost_usd || 0);
        const costArs = Number(
          p.price_cash_ars || p.cost_ars || (costUsd > 0 ? Math.round(costUsd * DEFAULT_DOLAR_RATE) : 0)
        );
        const brand = String(p.brand || '').trim();
        all.push({
          provider,
          name,
          brand,
          sku: String(p.sku || ''),
          url: String(p.url || ''),
          costUsd,
          costArs: Math.round(costArs),
          inStock: p.in_stock !== false,
          searchHaystack: normalizeText(`${name} ${brand} ${p.sku || ''}`)
        });
      }
    } catch (err) {
      console.warn(`⚠️ [SupplierCatalog] Error leyendo ${file}:`, err.message);
    }
  }

  cachedParts = all;
  catalogTokenFreq = new Map();
  for (const part of all) {
    const uniq = new Set(part.searchHaystack.split(' '));
    for (const tok of uniq) {
      if (tok) catalogTokenFreq.set(tok, (catalogTokenFreq.get(tok) || 0) + 1);
    }
  }
  console.log(`📦 [SupplierCatalog] Catálogo cargado: ${all.length} repuestos de 4 proveedores.`);
  return cachedParts;
}

function detectPartCategory(upperName) {
  if (/BATERIA/.test(upperName)) return 'bateria';
  if (/PLACA DE CARGA|SUBPLACA|PIN DE CARGA/.test(upperName)) return 'carga';
  if (/PARLANTE|ALTAVOZ|BUZZER/.test(upperName)) return 'parlante';
  if (/MODULO|PANTALLA|DISPLAY/.test(upperName)) return 'modulo';
  if (/TAPA|BACK COVER|VIDRIO TRASERO/.test(upperName)) return 'tapa';
  return 'otro';
}

function calculateSuggestedPrice(part, customRules = null) {
  const costArs = Number(part.costArs || 0);
  if (costArs <= 0) return 0;

  const upper = part.name.toUpperCase();
  const isIphone = /IPHONE|APPLE/.test(upper);
  const category = detectPartCategory(upper);

  const minLabor = Number(customRules?.minLaborArs ?? 35000);
  const maxMargin = Number(customRules?.maxMarginArs ?? 80000);
  const multiplier = Number(customRules?.markupMultiplier ?? 2.0);

  let rawFinal = 0;
  if (category === 'modulo') {
    const markupProfit = costArs * Math.max(0.5, multiplier - 1);
    const ganancia = Math.min(maxMargin, Math.max(minLabor, markupProfit));
    rawFinal = costArs + ganancia;
    const floor = isIphone ? 65000 : 55000;
    if (rawFinal < floor) rawFinal = floor;
  } else if (category === 'bateria' || category === 'carga' || category === 'parlante') {
    const labor = Math.max(ANDROID_PARTS_LABOR_ARS, minLabor);
    rawFinal = costArs + labor;
  } else {
    const ganancia = Math.min(maxMargin, Math.max(minLabor, costArs * 0.7));
    rawFinal = costArs + ganancia;
  }

  return Math.round(rawFinal / ROUND_STEP) * ROUND_STEP;
}

const PART_SYNONYMS = {
  pantalla: ['modulo', 'pantalla', 'display'],
  modulo: ['modulo', 'pantalla', 'display'],
  display: ['modulo', 'pantalla', 'display'],
  bateria: ['bateria'],
  pin: ['pin de carga', 'placa de carga', 'subplaca'],
  carga: ['placa de carga', 'subplaca', 'pin de carga', 'flex de carga'],
  subplaca: ['subplaca', 'placa de carga'],
  tapa: ['tapa', 'trasera', 'cover'],
  camara: ['camara', 'lente'],
  parlante: ['parlante', 'altavoz', 'buzzer'],
  flex: ['flex']
};

const STOP_WORDS = new Set([
  'hola', 'buen', 'buenos', 'buenas', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches',
  'che', 'que', 'cual', 'cuales', 'como', 'cuanto', 'sale', 'cuesta', 'precio', 'valor',
  'presupuesto', 'cotizar', 'cotiza', 'cotizame', 'quien', 'tiene', 'tienen', 'tenes', 'hay',
  'queria', 'quiero', 'saber', 'necesito', 'stock', 'para', 'del', 'las', 'los', 'una',
  'uno', 'con', 'por', 'favor', 'podes', 'podrias', 'buscar', 'busca', 'buscame', 'fijate',
  'repuesto', 'repuestos', 'proveedor', 'proveedores', 'cambiar', 'cambio', 'celular', 'celu',
  'equipo', 'cliente', 'trajo', 'pasar', 'paso', 'pasamos', 'algo', 'estas', 'buscando', 'mal',
  'de', 'el', 'la', 'un', 'en', 'y', 'o', 'me', 'mi', 'al', 'lo', 'a', 'si', 'no', 'es', 'se',
  'placa'
]);

const SINGLE_CHAR_MODEL_TOKENS = new Set(['x', 's', 'e', 'g', 'm', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

export function searchSupplierParts(userQuery, { customRules = null, limit = 16 } = {}) {
  const catalog = loadSupplierCatalogs();
  if (catalog.length === 0) return [];

  // Limpiar URLs si el usuario pegó un link en el mensaje
  const withoutUrls = String(userQuery || '').replace(/https?:\/\/\S+/gi, ' ');
  const norm = normalizeText(withoutUrls);
  const rawTokens = norm
    .split(' ')
    .filter((w) => (w.length >= 2 || SINGLE_CHAR_MODEL_TOKENS.has(w)) && !STOP_WORDS.has(w));
  if (rawTokens.length === 0) return [];

  // Separar tokens de tipo de pieza vs tokens de modelo/marca QUE EXISTEN en el catálogo
  const typeGroups = [];
  const modelTokens = [];
  for (const tok of rawTokens) {
    if (PART_SYNONYMS[tok]) {
      typeGroups.push(PART_SYNONYMS[tok]);
    } else if (catalogTokenFreq.has(tok)) {
      modelTokens.push(tok);
    }
  }

  // Requerir al menos un token de modelo real del catálogo
  if (modelTokens.length === 0) return [];

  const askedForModule = typeGroups.some((g) => g.includes('modulo')) && !/conector|fpc|flex/.test(norm);
  const askedForCharging =
    typeGroups.some((g) => g.includes('placa de carga')) && !/conector|fpc/.test(norm);

  const scored = [];
  for (const part of catalog) {
    const h = part.searchHaystack;

    // Todos los tokens del modelo deben aparecer en el nombre/marca
    let allModelMatch = true;
    for (const mt of modelTokens) {
      if (mt.length === 1) {
        if (!new RegExp(`\\b${mt}\\b`).test(h)) {
          allModelMatch = false;
          break;
        }
      } else if (!h.includes(mt)) {
        allModelMatch = false;
        break;
      }
    }
    if (!allModelMatch) continue;

    // Si especificó tipo de pieza (ej. "pantalla", "bateria", "carga"), al menos uno de sus sinónimos debe coincidir
    let typeMatchScore = 0;
    if (typeGroups.length > 0) {
      let matchedAllGroups = true;
      for (const syns of typeGroups) {
        if (!syns.some((s) => h.includes(s))) {
          matchedAllGroups = false;
          break;
        }
      }
      if (!matchedAllGroups) continue;
      typeMatchScore = 15;
    }

    // Descartar conectores FPC/flex/vidrios si pidió módulo/pantalla o placa/pin de carga
    if (askedForModule && /\b(conector|fpc|flex|glass|vidrio|templado|hidrogel)\b/i.test(part.name)) {
      continue;
    }
    if (askedForCharging && /\b(conector de pantalla|fpc)\b/i.test(part.name)) {
      continue;
    }

    // Score: priorizar en stock, coincidencia exacta de palabra, y menor costo
    const stockScore = part.inStock ? 50 : 0;
    const exactWordBonus = modelTokens.reduce(
      (acc, mt) => acc + (new RegExp(`\\b${mt}\\b`).test(h) ? 10 : 0),
      0
    );
    const incellPenalty = /INCELL|TFT/i.test(part.name) ? -6 : 0;

    scored.push({
      ...part,
      score: stockScore + typeMatchScore + exactWordBonus + incellPenalty
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.costArs || 9999999) - (b.costArs || 9999999);
  });

  return scored.slice(0, limit).map((p) => {
    const suggestedPriceArs = calculateSuggestedPrice(p, customRules);
    return {
      provider: p.provider,
      name: p.name,
      inStock: p.inStock,
      costArs: p.costArs,
      costUsd: p.costUsd,
      suggestedClientPriceArs: suggestedPriceArs,
      estimatedProfitArs: suggestedPriceArs > 0 && p.costArs > 0 ? suggestedPriceArs - p.costArs : 0,
      url: p.url || ''
    };
  });
}

function getArNowSimple() {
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
  const m = {};
  for (const p of parts) m[p.type] = p.value;
  const hour = m.hour === '24' ? '00' : m.hour;
  return {
    dateStr: `${m.year}-${m.month}-${m.day}`,
    timeStr: `${hour}:${m.minute}`
  };
}

export function reloadSupplierCatalogs() {
  cachedParts = null;
  return loadSupplierCatalogs();
}

export function getLastPartsScanInfo() {
  const all = loadSupplierCatalogs();
  return {
    ...lastScanInfo,
    totalLoadedInMemory: all.length,
    isScanning: scraperBusy,
    scheduledTimeAR: SCRAPER_DAILY_TIME
  };
}

export async function runDailySupplierScrape({ reason = 'manual' } = {}) {
  if (scraperBusy) {
    return { success: false, busy: true, error: 'Ya hay un escaneo de repuestos en curso.' };
  }
  scraperBusy = true;

  const backendRoot = path.resolve(__dirname, '..');
  const projectRoot = path.resolve(__dirname, '../..');
  const useBackendScripts = fs.existsSync(path.join(backendRoot, 'scripts', 'scrape_grupoarmar.cjs'));
  const runCwd = useBackendScripts ? backendRoot : projectRoot;
  const scriptsDir = path.join(runCwd, 'scripts');
  const startedAt = Date.now();
  const providerResults = {};

  console.log(`🔄 [SupplierScraper] Iniciando escaneo automático (${reason}) de 4 proveedores...`);

  try {
    for (const { script, provider } of CATALOG_FILES) {
      const scriptPath = path.join(scriptsDir, script);
      if (!fs.existsSync(scriptPath)) {
        providerResults[provider] = { ok: false, error: 'Script no encontrado' };
        continue;
      }
      try {
        const t0 = Date.now();
        await execFileAsync(process.execPath, [scriptPath], {
          cwd: runCwd,
          timeout: 4 * 60 * 1000,
          maxBuffer: 10 * 1024 * 1024
        });
        providerResults[provider] = {
          ok: true,
          seconds: Number(((Date.now() - t0) / 1000).toFixed(1))
        };
      } catch (err) {
        console.warn(`⚠️ [SupplierScraper] ${provider} falló:`, err.message?.slice(0, 180));
        providerResults[provider] = {
          ok: false,
          error: (err.stderr || err.message || 'Error ejecutando script').toString().slice(0, 140)
        };
      }
    }

    const refreshed = reloadSupplierCatalogs();
    const countsByProvider = {};
    for (const p of refreshed) {
      countsByProvider[p.provider] = (countsByProvider[p.provider] || 0) + 1;
    }
    for (const { provider } of CATALOG_FILES) {
      if (!providerResults[provider]) providerResults[provider] = { ok: false };
      providerResults[provider].count = countsByProvider[provider] || 0;
    }

    const ar = getArNowSimple();
    lastScanInfo = {
      lastRunDate: ar.dateStr,
      lastRunAt: new Date().toISOString(),
      durationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      totalParts: refreshed.length,
      providers: providerResults
    };

    if (dbQueryRef && dbIsConnectedRef()) {
      try {
        await dbQueryRef(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [LIVE_CATALOG_DB_KEY, JSON.stringify(lastScanInfo)]
        );
      } catch {}
    }

    console.log(
      `✅ [SupplierScraper] Finalizado en ${lastScanInfo.durationSeconds}s · Total: ${refreshed.length} repuestos.`
    );
    return { success: true, ...lastScanInfo };
  } finally {
    scraperBusy = false;
  }
}

export async function initSupplierCatalogScheduler({ query, isDbConnected } = {}) {
  dbQueryRef = query || null;
  dbIsConnectedRef = isDbConnected || (() => false);

  if (dbQueryRef && dbIsConnectedRef()) {
    try {
      const res = await dbQueryRef('SELECT value FROM app_settings WHERE key = $1', [
        LIVE_CATALOG_DB_KEY
      ]);
      if (res.rows.length > 0 && res.rows[0].value) {
        const parsed =
          typeof res.rows[0].value === 'string'
            ? JSON.parse(res.rows[0].value)
            : res.rows[0].value;
        lastScanInfo = { ...lastScanInfo, ...parsed };
      }
    } catch {}
  }

  loadSupplierCatalogs();

  if (!scraperTimer) {
    scraperTimer = setInterval(async () => {
      const ar = getArNowSimple();
      if (ar.timeStr === SCRAPER_DAILY_TIME && lastScanInfo.lastRunDate !== ar.dateStr && !scraperBusy) {
        lastScanInfo.lastRunDate = ar.dateStr;
        await runDailySupplierScrape({ reason: 'cron-diario' }).catch((e) =>
          console.error('❌ [SupplierScraper] Error en cron diario:', e.message)
        );
      }
    }, 60 * 1000);
  }

  console.log(`⏰ [SupplierScraper] Escaneo diario programado a las ${SCRAPER_DAILY_TIME} hs (AR).`);
}
