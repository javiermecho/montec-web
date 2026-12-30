const fs = require('fs');

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const DEFAULT_API_URL =
  process.env.ARMAR_API_URL ||
  'https://script.google.com/macros/s/AKfycbxVligV3hHeSdgV5FshHb7RzmdYJz5-2kEW0OwWuBpmdz1CjGPUQEqSuVcysmBVaGd08A/exec';

function detectBrand(name, marcaCampo = '') {
  const u = `${name} ${marcaCampo}`.toUpperCase();
  if (u.includes('IPHONE') || u.includes('APPLE') || u.includes('IPAD') || u.includes('MACBOOK')) return 'Apple';
  if (u.includes('SAMSUNG') || u.includes('GALAXY') || /\bSM-[A-Z0-9]+/i.test(u)) return 'Samsung';
  if (u.includes('MOTO') || u.includes('MOTOROLA')) return 'Motorola';
  if (u.includes('XIAOMI') || u.includes('REDMI') || u.includes('POCO')) return 'Xiaomi';
  if (u.includes('TECNO')) return 'Tecno';
  if (u.includes('INFINIX')) return 'Infinix';
  if (u.includes('TCL')) return 'TCL';
  if (u.includes('ZTE') || u.includes('BLADE')) return 'ZTE';
  if (u.includes('LG')) return 'LG';
  if (u.includes('NOKIA')) return 'Nokia';
  if (u.includes('HUAWEI') || u.includes('HONOR')) return 'Huawei';
  if (u.includes('REALME') || u.includes('OPPO')) return 'Realme';
  return marcaCampo ? String(marcaCampo).trim() : 'Otros';
}

function detectPartType(name, categoria = '') {
  const u = `${name} ${categoria}`.toUpperCase();
  if (/MODULO|PANTALLA|DISPLAY|WUZIP/.test(u) && !/BATERIA|FLEX|TAPA|CAMARA|PIN DE CARGA|PLACA DE CARGA|GLASS|VIDRIO/.test(u)) {
    return 'modulo';
  }
  if (/BATERIA/.test(u)) return 'bateria';
  if (/PLACA DE CARGA|SUBPLACA/.test(u)) return 'placa_carga';
  if (/PIN DE CARGA/.test(u)) return 'pin_carga';
  if (/LENTE DE CAMARA|VIDRIO DE CAMARA/.test(u)) return 'lente_camara';
  if (/CAMARA/.test(u)) return 'camara';
  if (/TAPA|BACK COVER|HOUSING|CARCAZA/.test(u)) return 'tapa';
  if (/FLEX/.test(u)) return 'flex';
  if (/PARLANTE|ALTAVOZ|BUZZER|AURICULAR/.test(u)) return 'parlante';
  return 'repuesto';
}

async function resolveApiUrl() {
  try {
    const res = await fetch('https://www.grupoarmar.com.ar/config.js', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000)
    });
    if (res.ok) {
      const txt = await res.text();
      const m = txt.match(/API_URL\s*=\s*['"]([^'"]+)['"]/i);
      if (m && m[1]) return m[1].trim();
    }
  } catch {}
  return DEFAULT_API_URL;
}

async function run() {
  console.log('Iniciando extracción de Grupo Armar (API nueva www.grupoarmar.com.ar)...\n');
  const apiUrl = await resolveApiUrl();
  console.log('1. Consultando catálogo oficial:', apiUrl);

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
      'User-Agent': 'Mozilla/5.0'
    },
    body: JSON.stringify({ accion: 'webCatalogo' }),
    signal: AbortSignal.timeout(30000)
  });

  if (!res.ok) {
    throw new Error(`Grupo Armar devolvió HTTP ${res.status}`);
  }

  const data = await res.json();
  const productos = Array.isArray(data?.productos) ? data.productos : [];
  console.log(`[OK] Total de productos en tienda: ${productos.length}`);

  const DOLAR_VENTA_REF = Number(data?.config?.dolar || process.env.DOLAR_FALLBACK_RATE || 1450);

  const uniqueParts = [];
  const seen = new Set();

  for (const p of productos) {
    const nombre = String(p.nombre || '').trim();
    if (!nombre) continue;

    const rubro = String(p.rubro || '').toLowerCase();
    const categoria = String(p.categoria || '').toLowerCase();
    const isRepuesto =
      rubro.includes('repuesto') ||
      /modulo|pantalla|bateria|placa de carga|subplaca|pin de carga|flex|camara|tapa|wuzip|parlante|buzzer|display/.test(
        `${nombre} ${categoria}`.toLowerCase()
      );

    if (!isRepuesto) continue;

    const precioArs = Math.round(Number(p.precio || 0));
    if (precioArs <= 0) continue;

    const id = String(p.id || p.codigo || nombre).trim();
    if (seen.has(id)) continue;
    seen.add(id);

    uniqueParts.push({
      name: nombre,
      sku: String(p.codigo || p.id || ''),
      brand: detectBrand(nombre, p.marca),
      part_type: detectPartType(nombre, p.categoria),
      category: String(p.categoria || ''),
      price_usd: Number((precioArs / DOLAR_VENTA_REF).toFixed(2)),
      price_lista_ars: precioArs,
      price_cash_ars: precioArs,
      in_stock: !Boolean(p.sinStock),
      url: p.id ? `https://www.grupoarmar.com.ar/?p=${encodeURIComponent(p.id)}` : 'https://www.grupoarmar.com.ar/'
    });
  }

  const inStockCount = uniqueParts.filter((p) => p.in_stock).length;
  console.log(`\n==============================================`);
  console.log(`TOTAL DE REPUESTOS DE GRUPO ARMAR: ${uniqueParts.length}`);
  console.log(`En Stock: ${inStockCount} | Sin Stock: ${uniqueParts.length - inStockCount}`);
  console.log(`==============================================`);

  const outputData = {
    provider: 'Grupo Armar (grupoarmar.com.ar)',
    extracted_at: new Date().toISOString(),
    total_parts: uniqueParts.length,
    in_stock_parts: inStockCount,
    parts: uniqueParts
  };

  fs.writeFileSync('grupoarmar_repuestos.json', JSON.stringify(outputData, null, 2));
  fs.writeFileSync('src/data/grupoarmarParts.json', JSON.stringify(outputData, null, 2));

  const jsContent = `// Catálogo importado de repuestos de Grupo Armar (grupoarmar.com.ar)
// Generado automáticamente el ${new Date().toLocaleString('es-AR')}

export const GRUPOARMAR_PARTS_INFO = {
  provider: ${JSON.stringify(outputData.provider)},
  extracted_at: ${JSON.stringify(outputData.extracted_at)},
  total_parts: ${outputData.total_parts},
  in_stock_parts: ${outputData.in_stock_parts}
};

export const GRUPOARMAR_PARTS = ${JSON.stringify(uniqueParts, null, 2)};
`;

  fs.writeFileSync('src/data/grupoarmarParts.js', jsContent);
  console.log('\nArchivos guardados con éxito:');
  console.log(' - grupoarmar_repuestos.json');
  console.log(' - src/data/grupoarmarParts.json');
  console.log(' - src/data/grupoarmarParts.js');
}

run().catch((err) => {
  console.error('❌ Error scrapeando Grupo Armar:', err.message);
  process.exit(1);
});
