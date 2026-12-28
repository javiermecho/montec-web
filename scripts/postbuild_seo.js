import fs from 'fs';
import path from 'path';

const distDir = path.resolve('dist');

if (!fs.existsSync(distDir)) {
  console.error('El directorio dist no existe. Ejecuta vite build primero.');
  process.exit(1);
}

const baseHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

function createPrerenderedPage({ subDir, title, description, canonical, robots = 'index, follow' }) {
  const targetDir = path.join(distDir, subDir);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  let html = baseHtml;

  // Reemplazar Title
  if (title) {
    html = html.replace(/<title>.*?<\/title>/s, `<title>${title}</title>`);
    html = html.replace(/<meta property=["']og:title["'] content=["'].*?["'] \/>/s, `<meta property="og:title" content="${title}" />`);
    html = html.replace(/<meta name=["']twitter:title["'] content=["'].*?["'] \/>/s, `<meta name="twitter:title" content="${title}" />`);
  }

  // Reemplazar Description
  if (description) {
    html = html.replace(/<meta name=["']description["'] content=["'].*?["'] \/>/s, `<meta name="description" content="${description}" />`);
    html = html.replace(/<meta property=["']og:description["'] content=["'].*?["'] \/>/s, `<meta property="og:description" content="${description}" />`);
    html = html.replace(/<meta name=["']twitter:description["'] content=["'].*?["'] \/>/s, `<meta name="twitter:description" content="${description}" />`);
  }

  // Reemplazar Canonical y OG URL
  if (canonical) {
    html = html.replace(/<link rel=["']canonical["'] href=["'].*?["'] \/>/s, `<link rel="canonical" href="${canonical}" />`);
    html = html.replace(/<meta property=["']og:url["'] content=["'].*?["'] \/>/s, `<meta property="og:url" content="${canonical}" />`);
  }

  // Reemplazar Robots
  if (robots) {
    html = html.replace(/<meta name=["']robots["'] content=["'].*?["'] \/>/s, `<meta name="robots" content="${robots}" />`);
  }

  // Para la landing /presupuesto, limpiar keywords, og:image:alt y JSON-LD heredados que mencionan marcas o "servicio tecnico"
  if (subDir === 'presupuesto') {
    html = html.replace(
      /<meta name=["']keywords["'] content=["'].*?["'] \/>/s,
      `<meta name="keywords" content="venta de repuestos celulares mar del plata, cambio de modulo mar del plata, baterias celulares mar del plata, accesorios celulares constitucion, montec" />`
    );
    html = html.replace(
      /<meta property=["']og:image:alt["'] content=["'].*?["'] \/>/s,
      `<meta property="og:image:alt" content="montec | Venta de Repuestos, Pantallas y Accesorios en Mar del Plata" />`
    );
    const cleanJsonLd = `<script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "ElectronicsStore",
      "name": "montec - Repuestos y Accesorios",
      "url": "https://montec.ar/presupuesto",
      "telephone": "+54 9 223 544-4991",
      "address": {
        "@type": "PostalAddress",
        "streetAddress": "Montes Carballo 943",
        "addressLocality": "Mar del Plata",
        "addressRegion": "Buenos Aires",
        "postalCode": "B7600",
        "addressCountry": "AR"
      }
    }
    </script>`;
    html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/i, cleanJsonLd);
  }

  const targetFile = path.join(targetDir, 'index.html');
  fs.writeFileSync(targetFile, html, 'utf8');
  console.log(`✓ Generado prerendering SEO estático: ${subDir}/index.html (${canonical}) [${robots}]`);
}

console.log('--- Iniciando optimización SEO estática post-build ---');

// 1. Historia
createPrerenderedPage({
  subDir: 'historia',
  title: 'Nuestra Historia • 12 Años de Trayectoria | Montec Mar del Plata',
  description: 'Conocé la historia de Montec en Mar del Plata. Desde 2012 reparando celulares, iPhone, Mac y notebooks con laboratorio propio y honestidad técnica.',
  canonical: 'https://montec.ar/historia',
  robots: 'index, follow'
});

// 1.5. Dudas y Guía de Baterías iPhone
createPrerenderedPage({
  subDir: 'dudas',
  title: 'Guía Técnica y Dudas Frecuentes: Cambio de Batería iPhone | Montec Mar del Plata',
  description: 'Todo sobre el cambio de batería de iPhone en Mar del Plata: qué es la condición, impacto en la reventa, baterías autoprogramables y las 4 opciones disponibles en Montec.',
  canonical: 'https://montec.ar/dudas',
  robots: 'index, follow'
});

// 2. Tienda
createPrerenderedPage({
  subDir: 'tienda',
  title: 'Tienda Online de Accesorios y Repuestos | montec Mar del Plata',
  description: 'Comprá fundas, cargadores, vidrios templados y repuestos para celulares en la tienda oficial de montec Mar del Plata.',
  canonical: 'https://montec.ar/tienda',
  robots: 'index, follow'
});

// 3. Estado de Reparación (Privado - NoIndex para Google)
createPrerenderedPage({
  subDir: 'estado',
  title: 'Consulta de Estado de Reparación en Tiempo Real | montec',
  description: 'Consultá el estado y avance de tu equipo en reparación en el laboratorio de Montec Mar del Plata.',
  canonical: 'https://montec.ar/estado',
  robots: 'noindex, nofollow'
});

// 4. Taller (Privado - NoIndex para Google)
createPrerenderedPage({
  subDir: 'taller',
  title: 'Panel de Taller & Gestión de Mostrador | montec',
  description: 'Acceso privado para operadores y técnicos de montec.',
  canonical: 'https://montec.ar/taller',
  robots: 'noindex, nofollow'
});

// 5. Landing Oculta de Presupuestos para Google Ads (/presupuesto - NoIndex orgánico, copy limpio de hardware)
createPrerenderedPage({
  subDir: 'presupuesto',
  title: 'Presupuesto de Repuestos e Instalación de Pantallas | montec Mar del Plata',
  description: 'Comercio físico en Mar del Plata especializado en venta e instalación presencial de módulos de pantalla, baterías y conectores de carga. Montes Carballo 943.',
  canonical: 'https://montec.ar/presupuesto',
  robots: 'noindex, nofollow'
});

console.log('--- ¡Optimización SEO estática finalizada con éxito! ---');
