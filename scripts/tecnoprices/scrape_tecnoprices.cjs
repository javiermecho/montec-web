/**
 * Scraper Tecnoprices → Excel
 * Montec Mar del Plata
 *
 * Uso: node scrape_tecnoprices.cjs
 * Output: tecnoprices_<fecha>_<hora>.xlsx en la misma carpeta
 *
 * Columnas Excel:
 *   Nombre | Código | Parte | Categoría | Costo (c/ IVA) | PVP Sugerido (Shopiall) | Margen % | Disponibles | URL
 *
 * Estructura real de Tecnoprices (PHP propio, no WooCommerce):
 *   - Login: https://www.tecnoprices.com/login.php
 *   - Input usuario: name="usuario" (text)
 *   - Input pass:    name="password" / id="v2-login-pass"
 *   - Form action:   https://www.tecnoprices.com/control.php
 *   - Precio grande = costo con IVA incluido
 *   - "P.V.P. SUGERIDO: $38.871,86  Margen aprox.: 24.0%"
 */

'use strict';

const { chromium } = require('playwright');
const ExcelJS = require('exceljs');
const path = require('path');

// ─── Configuración ────────────────────────────────────────────────────────────
const CONFIG = {
  baseUrl:  'https://www.tecnoprices.com',
  loginUrl: 'https://www.tecnoprices.com/login.php',
  email:    'javier.mecho@gmail.com',
  password: '73238660',
  headless: false,   // false = ves el navegador (útil para debug)
  delayMs:  600,     // pausa entre páginas para no saturar
  timeoutMs: 30000,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** "$31.356,63" → 31356.63  |  null si no parseable */
function parsePrecio(str) {
  if (!str) return null;
  // Eliminar todo excepto dígitos, puntos y comas
  let s = str.replace(/[^\d,\.]/g, '');
  // En Argentina: punto = separador miles, coma = decimal
  // Estrategia: si hay coma, todo lo antes son los enteros con puntos de miles
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const num = parseFloat(s);
  return isNaN(num) ? null : Math.round(num * 100) / 100;
}

// ─── LOGIN ────────────────────────────────────────────────────────────────────
async function login(page) {
  console.log('🔐 Iniciando sesión en Tecnoprices...');
  await page.goto(CONFIG.loginUrl, { waitUntil: 'networkidle', timeout: 45000 });
  await sleep(2000);

  const url = page.url();
  console.log(`   URL actual: ${url}`);

  // ¿Ya logueado? (redirigió a inicio o dashboard)
  if (!url.includes('login.php') && !url.includes('mi-cuenta')) {
    console.log('✅ Sesión ya activa');
    return;
  }

  // Completar formulario con selectores exactos confirmados por inspección
  // - Email usa input[placeholder="tu@email.com"] (hay 2 .form-input en la página, uno es el buscador)
  // - Password usa #v2-login-pass (ID único)
  // - Botón es type="button" (no "submit"), manejado por JS
  await page.locator('input[placeholder="tu@email.com"]').fill(CONFIG.email);
  await sleep(400);
  await page.locator('#v2-login-pass').fill(CONFIG.password);
  await sleep(400);

  // Click en botón "INGRESAR" (type=button, manejado por JS del sitio)
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle', timeout: 20000 }).catch(() => {}),
    page.locator('button.btn.btn-primary, button:has-text("INGRESAR"), button:has-text("Ingresar")').first().click(),
  ]);

  await sleep(2000);
  const urlPost = page.url();
  console.log(`   URL post-login: ${urlPost}`);

  // Detectar error
  const errorTexto = await page.locator('.error, .alert-danger, .mensaje-error, [class*="error"]').first().textContent().catch(() => '');
  if (errorTexto && errorTexto.length > 3) {
    throw new Error(`Login fallido: ${errorTexto.trim()}`);
  }

  if (urlPost.includes('login.php')) {
    throw new Error('Sigue en la página de login — verificar credenciales o si el CAPTCHA bloqueó el acceso.');
  }

  console.log('✅ Sesión iniciada correctamente');
}

// ─── OBTENER TODAS LAS URLs DE PRODUCTOS ──────────────────────────────────────
async function obtenerTodasLasUrls(page) {
  const todasUrls = new Set();

  // Ir al inicio para ver el menú
  await page.goto(CONFIG.baseUrl, { waitUntil: 'domcontentloaded', timeout: CONFIG.timeoutMs });
  await sleep(1500);

  // Recolectar URLs de categorías desde el menú
  const catUrls = await page.evaluate((base) => {
    const links = Array.from(document.querySelectorAll('nav a[href], .menu a[href], header a[href], .navbar a[href]'));
    const result = [];
    const seen = new Set();
    const EXCLUIR = ['login', 'cuenta', 'carrito', 'cart', 'checkout', 'wishlist', 'favorito', 'contacto', 'nosotros', 'buscar'];
    
    links.forEach(a => {
      const href = a.href;
      if (!href || seen.has(href)) return;
      if (EXCLUIR.some(ex => href.toLowerCase().includes(ex))) return;
      if (!href.startsWith(base) && !href.startsWith(base.replace('www.', ''))) return;
      if (href === base || href === base + '/') return;
      seen.add(href);
      result.push(href);
    });
    return result;
  }, CONFIG.baseUrl);

  console.log(`\n📂 Categorías en menú: ${catUrls.length}`);

  // Fallback con categorías conocidas del menú visible
  const catsFallback = [
    `${CONFIG.baseUrl}/accesorios`,
    `${CONFIG.baseUrl}/electronica`,
    `${CONFIG.baseUrl}/informatica`,
    `${CONFIG.baseUrl}/repuestos`,
    `${CONFIG.baseUrl}/insumos`,
    `${CONFIG.baseUrl}/ferreteria`,
  ];

  const urlsACrawlear = catUrls.length >= 3 ? catUrls : catsFallback;

  // Paginación por categoría
  for (const catUrl of urlsACrawlear) {
    const nombre = catUrl.split('/').filter(Boolean).pop() || catUrl;
    let pagina = 1;
    let productosEnCat = 0;
    process.stdout.write(`  📋 ${nombre} `);

    while (true) {
      // Tecnoprices usa ?pagina=N o /page/N — probar ambos
      const urlPag = pagina === 1
        ? catUrl
        : `${catUrl}?pagina=${pagina}`;

      try {
        const resp = await page.goto(urlPag, { waitUntil: 'domcontentloaded', timeout: CONFIG.timeoutMs });
        if (!resp || resp.status() === 404) break;
        await sleep(CONFIG.delayMs);

        // Recolectar links de productos — excluir cart.php y URLs de acción
        const links = await page.evaluate((base) => {
          const urls = new Set();
          const EXCLUIR_URL = ['cart.php', 'login', 'buscar', 'carrito', 'checkout',
                               'contacto', 'panel', 'compra', 'despacho', 'rma',
                               'notific', 'salir', 'listados', 'todas', 'miscompras',
                               'misdespachos', '.php?', 'javascript:'];

          document.querySelectorAll('a[href]').forEach(a => {
            const h = a.href;
            if (!h) return;
            if (!h.includes(window.location.hostname)) return;
            if (/\.(jpg|png|css|js|pdf|gif|svg)$/i.test(h)) return;
            if (EXCLUIR_URL.some(ex => h.toLowerCase().includes(ex))) return;
            // URLs de ficha de producto: /NUMERO/slug o /NUMERO/ 
            if (/\/\d{3,}(\/|$)/.test(h)) {
              // Normalizar: quedarse solo con la parte numérica /NUMERO/
              const match = h.match(/\/((\d+)\/)/) || h.match(/\/(\d+)$/);
              if (match) {
                const numericUrl = `${window.location.origin}/${match[2] || match[1]}/`;
                urls.add(numericUrl);
              }
            }
          });
          return Array.from(urls);
        }, CONFIG.baseUrl);

        const prevSize = todasUrls.size;
        links.forEach(l => todasUrls.add(l));
        const nuevos = todasUrls.size - prevSize;
        productosEnCat += nuevos;

        if (nuevos === 0) break;
        process.stdout.write(`·`);

        // Verificar paginación siguiente
        const hayNext = await page.locator(
          'a:has-text("Siguiente"), a:has-text("›"), a[rel="next"], .paginacion .siguiente, [class*="next"]'
        ).count();
        if (hayNext === 0) break;

        pagina++;
        if (pagina > 100) break;
      } catch (err) {
        break;
      }
    }
    console.log(` → ${productosEnCat} productos`);
  }

  return todasUrls;
}

// ─── SCRAPING DE DETALLE ───────────────────────────────────────────────────────
async function scrapeDetalle(page, url) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: CONFIG.timeoutMs });
    await sleep(300);

    return await page.evaluate(() => {
      const body = document.body.innerText || '';

      // ── Stock ──────────────────────────────────────────────────────────────
      const inStock = body.includes('EN STOCK') && !body.includes('SIN STOCK') && !body.includes('AGOTADO');
      if (!inStock) return { inStock: false };

      // ── Nombre ─────────────────────────────────────────────────────────────
      const h1 = document.querySelector('h1');
      const nombre = h1 ? h1.textContent.trim() : '';

      // ── Código (Cod: 19688) y Parte (Parte: TP-19688) ──────────────────────
      let codigo = '', parte = '';
      const codMatch = body.match(/\bCod[:\s]+([A-Za-z0-9\-]+)/i);
      if (codMatch) codigo = codMatch[1].trim();
      const parteMatch = body.match(/\bParte[:\s]+([A-Za-z0-9\-]+)/i);
      if (parteMatch) parte = parteMatch[1].trim();

      // ── Categoría (breadcrumb) ─────────────────────────────────────────────
      let categoria = '';
      const breadEl = document.querySelector('.breadcrumb, [class*="breadcrumb"], nav[aria-label], .ruta');
      if (breadEl) {
        const partes = Array.from(breadEl.querySelectorAll('a, span, li'))
          .map(e => e.textContent.trim())
          .filter(t => t && t !== '/' && t !== '›' && t !== '>');
        // Eliminar "Inicio" al principio y el nombre del producto al final
        if (partes.length > 2) categoria = partes.slice(1, -1).join(' > ');
        else if (partes.length === 2) categoria = partes[0];
      }
      // Fallback: categoría desde URL
      if (!categoria) {
        const urlParts = window.location.pathname.split('/').filter(Boolean);
        if (urlParts.length >= 2) categoria = urlParts[urlParts.length - 2];
      }

      // ── Precio con IVA (Costo) ─────────────────────────────────────────────
      // El precio grande que aparece antes de "EN STOCK"
      // Patrón: "$ 31.356,63 EN STOCK" o "$ 31.356,63\n EN STOCK"
      let costo = '';
      const costoMatch = body.match(/\$\s*([\d\.]+,\d+)\s*[\r\n ]*EN STOCK/i);
      if (costoMatch) {
        costo = costoMatch[1].trim();
      } else {
        // Buscar el primer precio grande en el área de precio
        const priceEl = document.querySelector('[class*="precio"][class*="principal"], [class*="price-main"], .precio-con-iva, .precio-venta');
        if (priceEl) costo = priceEl.textContent.replace(/[^0-9,\.]/g, '').trim();
      }

      // ── PVP Sugerido ───────────────────────────────────────────────────────
      let pvpSugerido = '';
      const pvpMatch = body.match(/P\.V\.P\.?\s*SUGERIDO[:\s]*\$\s*([\d\.]+,\d+)/i);
      if (pvpMatch) pvpSugerido = pvpMatch[1].trim();

      // ── Margen aproximado ──────────────────────────────────────────────────
      let margen = '';
      const margenMatch = body.match(/[Mm]argen\s*aprox\.?[:\s]*([\d\.,]+%)/i);
      if (margenMatch) margen = margenMatch[1].trim();

      // ── Disponibles ────────────────────────────────────────────────────────
      let disponibles = '';
      const dispMatch = body.match(/[Dd]isponibles[:\s]*(\d+)/i);
      if (dispMatch) disponibles = dispMatch[1].trim();

      return { inStock: true, nombre, codigo, parte, categoria, costo, pvpSugerido, margen, disponibles };
    });

  } catch (err) {
    if (!err.message.includes('ERR_ABORTED') && !err.message.includes('closed')) {
      console.warn(`\n  ⚠️  ${url.split('/').pop()}: ${err.message.slice(0, 60)}`);
    }
    return null;
  }
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('  🛒 TECNOPRICES SCRAPER — Montec Mar del Plata');
  console.log(`  ${new Date().toLocaleString('es-AR')}`);
  console.log('═══════════════════════════════════════════════════════════\n');

  const browser = await chromium.launch({
    headless: CONFIG.headless,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 900 },
    locale: 'es-AR',
  });
  const page = await context.newPage();

  try {
    // 1. Login
    await login(page);

    // 2. Recolectar URLs
    console.log('\n🔍 Recolectando catálogo de productos...');
    const todasUrls = await obtenerTodasLasUrls(page);

    console.log(`\n✅ Total URLs únicas encontradas: ${todasUrls.size}`);

    if (todasUrls.size === 0) {
      console.log('⚠️  Sin productos. Verificar login o estructura del sitio.');
      await browser.close();
      return;
    }

    // 3. Detalles de cada producto
    console.log('\n📊 Extrayendo detalles (solo EN STOCK)...\n');
    const productos = [];
    const urlsList = Array.from(todasUrls);
    let procesados = 0;

    for (const url of urlsList) {
      procesados++;
      const pct = String(Math.round((procesados / urlsList.length) * 100)).padStart(3);

      const detalle = await scrapeDetalle(page, url);

      if (!detalle || !detalle.inStock) {
        process.stdout.write(`  [${procesados}/${urlsList.length}]${pct}% ⬜\r`);
        continue;
      }

      console.log(`  [${procesados}/${urlsList.length}]${pct}% ✅ ${(detalle.nombre || url.split('/').pop()).slice(0, 70)}`);

      productos.push({
        nombre:        detalle.nombre      || '',
        codigo:        detalle.codigo      || '',
        parte:         detalle.parte       || '',
        categoria:     detalle.categoria   || '',
        costo:         parsePrecio(detalle.costo),
        pvpSugerido:   parsePrecio(detalle.pvpSugerido),
        margen:        detalle.margen      || '',
        disponibles:   detalle.disponibles || '',
        url,
      });

      if (procesados % 20 === 0) await sleep(500);
    }

    // ── Resumen ───────────────────────────────────────────────────────────
    console.log('\n');
    console.log('═══════════════════════════════════════════════════════════');
    console.log(`  Total procesados:   ${procesados}`);
    console.log(`  EN STOCK:           ${productos.length}`);
    console.log(`  Sin stock/error:    ${procesados - productos.length}`);
    console.log(`  Con costo:          ${productos.filter(p => p.costo).length}`);
    console.log(`  Con PVP Shopiall:   ${productos.filter(p => p.pvpSugerido).length}`);
    console.log('═══════════════════════════════════════════════════════════');

    if (productos.length === 0) {
      console.log('\n⚠️  No hubo productos en stock para exportar.');
      await browser.close();
      return;
    }

    // 4. Generar Excel
    const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const hora  = new Date().toTimeString().slice(0, 5).replace(':', '');
    const outputPath = path.join(__dirname, `tecnoprices_${fecha}_${hora}.xlsx`);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Montec Scraper';
    wb.created = new Date();

    // ── Hoja principal ─────────────────────────────────────────────────────
    const ws = wb.addWorksheet('Tecnoprices EN STOCK', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    ws.columns = [
      { header: 'Nombre',                    key: 'nombre',      width: 55 },
      { header: 'Código',                     key: 'codigo',      width: 10 },
      { header: 'Parte',                      key: 'parte',       width: 14 },
      { header: 'Categoría',                  key: 'categoria',   width: 22 },
      { header: 'Costo (c/ IVA)',             key: 'costo',       width: 16 },
      { header: 'PVP Sugerido (Shopiall)',     key: 'pvpSugerido', width: 20 },
      { header: 'Margen %',                   key: 'margen',      width: 10 },
      { header: 'Disponibles',               key: 'disponibles', width: 12 },
      { header: 'URL',                        key: 'url',         width: 55 },
    ];

    // Encabezado
    const hdr = ws.getRow(1);
    hdr.height = 24;
    hdr.eachCell(cell => {
      cell.font      = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1a1a2e' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border    = { bottom: { style: 'medium', color: { argb: 'FFFF6B35' } } };
    });

    // Datos
    productos.forEach((p, i) => {
      const row = ws.addRow(p);
      row.height = 18;
      const bg = i % 2 === 0 ? 'FFF9F9F9' : 'FFFFFFFF';

      row.eachCell(cell => {
        cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.alignment = { vertical: 'middle' };
        cell.border    = { bottom: { style: 'hair', color: { argb: 'FFE0E0E0' } } };
      });

      // Formato numérico pesos
      row.getCell('costo').numFmt = '"$"#,##0.00';
      row.getCell('pvpSugerido').numFmt = '"$"#,##0.00';
      row.getCell('costo').font = { color: { argb: 'FF1B5E20' }, bold: true };
      row.getCell('pvpSugerido').font = { color: { argb: 'FF0D47A1' } };

      // Hipervínculo
      const uc = row.getCell('url');
      uc.value = { text: p.url.split('/').filter(Boolean).slice(-2).join('/'), hyperlink: p.url };
      uc.font  = { color: { argb: 'FF1565C0' }, underline: true, size: 9 };
    });

    ws.autoFilter = { from: 'A1', to: `I${productos.length + 1}` };

    // ── Hoja resumen ───────────────────────────────────────────────────────
    const rs = wb.addWorksheet('Resumen');
    rs.columns = [{ header: 'Dato', key: 'dato', width: 32 }, { header: 'Valor', key: 'valor', width: 30 }];
    rs.getRow(1).font = { bold: true };
    rs.addRows([
      { dato: 'Fecha de extracción',         valor: new Date().toLocaleString('es-AR') },
      { dato: 'Proveedor',                   valor: 'Tecnoprices (tecnoprices.com)' },
      { dato: 'Cuenta',                      valor: CONFIG.email },
      { dato: 'Total EN STOCK exportados',   valor: productos.length },
      { dato: 'Total URLs procesadas',       valor: urlsList.length },
      { dato: 'Con precio costo (IVA incl)', valor: productos.filter(p => p.costo).length },
      { dato: 'Con PVP Shopiall',            valor: productos.filter(p => p.pvpSugerido).length },
    ]);

    await wb.xlsx.writeFile(outputPath);
    console.log(`\n📊 Excel guardado: ${outputPath}`);
    console.log(`   ${productos.length} productos con stock exportados.\n`);

  } catch (err) {
    console.error('\n❌ Error:', err.message);
    if (err.stack) console.error(err.stack.split('\n').slice(0, 5).join('\n'));
  } finally {
    await browser.close();
    console.log('✅ ¡Listo!');
  }
}

main().catch(err => { console.error('Error fatal:', err); process.exit(1); });
