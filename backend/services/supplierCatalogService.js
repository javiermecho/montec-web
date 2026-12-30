/**
 * BUSCADOR DE REPUESTOS EN PROVEEDORES + COTIZADOR MONTEC
 * Lee los catálogos reales (CellStore, Grupo Armar, SmartSupply, SoulFix)
 * y calcula costo + precio sugerido al público según las reglas de Montec.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DOLAR_RATE = Number(process.env.DOLAR_FALLBACK_RATE || 1450);
const ANDROID_PARTS_LABOR_ARS = 35000;
const ROUND_STEP = 500;

const CATALOG_FILES = [
  { file: 'cellstoreParts.json', provider: 'CellStore' },
  { file: 'grupoarmarParts.json', provider: 'Grupo Armar' },
  { file: 'smartsupplyParts.json', provider: 'SmartSupply' },
  { file: 'soulfixParts.json', provider: 'SoulFix' }
];

let cachedParts = null;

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
    path.resolve(__dirname, '../../src/data'),
    path.resolve(__dirname, '../data')
  ];
  const dataDir = candidateDirs.find((d) => fs.existsSync(path.join(d, 'smartsupplyParts.json')));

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
      const list = Array.isArray(raw) ? raw : [];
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
  pin: ['pin', 'placa', 'carga', 'subplaca'],
  carga: ['carga', 'subplaca', 'pin'],
  tapa: ['tapa', 'trasera', 'cover'],
  camara: ['camara', 'lente'],
  parlante: ['parlante', 'altavoz', 'buzzer'],
  flex: ['flex']
};

const STOP_WORDS = new Set([
  'hola', 'che', 'que', 'cual', 'cuales', 'como', 'cuanto', 'sale', 'cuesta', 'precio',
  'presupuesto', 'cotizar', 'cotiza', 'cotizame', 'quien', 'tiene', 'tienen', 'hay',
  'stock', 'para', 'del', 'las', 'los', 'una', 'uno', 'con', 'por', 'favor', 'podes',
  'buscar', 'busca', 'buscame', 'repuesto', 'repuestos', 'proveedor', 'proveedores',
  'cambiar', 'cambio', 'celular', 'celu', 'equipo', 'cliente', 'pasar', 'paso', 'pasamos',
  'de', 'el', 'la', 'un', 'en', 'y', 'o', 'me', 'mi', 'al', 'lo', 'a'
]);

export function searchSupplierParts(userQuery, { customRules = null, limit = 16 } = {}) {
  const catalog = loadSupplierCatalogs();
  if (catalog.length === 0) return [];

  const norm = normalizeText(userQuery);
  const rawTokens = norm.split(' ').filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  if (rawTokens.length === 0) return [];

  // Separar tokens de tipo de pieza vs tokens de modelo/marca
  const typeGroups = [];
  const modelTokens = [];
  for (const tok of rawTokens) {
    if (PART_SYNONYMS[tok]) {
      typeGroups.push(PART_SYNONYMS[tok]);
    } else {
      modelTokens.push(tok);
    }
  }

  // Requerir al menos un token de modelo (para no devolver 5000 "modulos" genéricos)
  if (modelTokens.length === 0) return [];

  const scored = [];
  for (const part of catalog) {
    const h = part.searchHaystack;

    // Todos los tokens del modelo deben aparecer en el nombre/marca
    let allModelMatch = true;
    for (const mt of modelTokens) {
      if (!h.includes(mt)) {
        allModelMatch = false;
        break;
      }
    }
    if (!allModelMatch) continue;

    // Si especificó tipo de pieza (ej. "pantalla", "bateria"), al menos uno de sus sinónimos debe coincidir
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
      typeMatchScore = 10;
    }

    // Si pidió pantalla/módulo (sin pedir conector/fpc/flex), descartar conectores FPC y flex de placa
    const askedForModule = typeGroups.some((g) => g.includes('modulo')) && !/conector|fpc|flex/.test(norm);
    if (askedForModule && /\b(conector|fpc|flex|glass|vidrio|templado|hidrogel)\b/i.test(part.name)) {
      continue;
    }

    // Score: priorizar en stock, coincidencia exacta de palabra, y menor costo
    const stockScore = part.inStock ? 50 : 0;
    const exactWordBonus = modelTokens.reduce(
      (acc, mt) => acc + (new RegExp(`\\b${mt}\\b`).test(h) ? 8 : 0),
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
      estimatedProfitArs: suggestedPriceArs > 0 && p.costArs > 0 ? suggestedPriceArs - p.costArs : 0
    };
  });
}
