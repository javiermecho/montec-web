import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Instagram,
  Upload,
  Send,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Layers,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Trash2,
  Sparkles,
  ExternalLink,
  Clock,
  Power,
  CalendarPlus,
  FolderUp,
  Save,
  Play,
  ListChecks,
  Calendar,
  Wand2,
  X,
  Eye,
  Edit3,
  RotateCcw,
  Move
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { instagramAdminApi } from '../../services/instagramAdminApi';
import InstagramAiModal from './instagram/InstagramAiModal';
import InstagramQueueEditModal from './instagram/InstagramQueueEditModal';

const MARCA = {
  nombre: 'MONTEC',
  handle: '@montec.arg',
  subtitulo: 'Servicio Técnico Especializado · Celulares y PC',
  direccion: 'Montes Carballo 943, Mar del Plata',
  zona: 'A metros del ex Sobremonte',
  telefono: '223 544-4991',
  web: 'www.montec.ar',
  horarios: 'Lun a Vie 10 a 18 hs · Sáb 10 a 14 hs'
};

const DIAS_SEMANA = [
  { id: 1, label: 'L' },
  { id: 2, label: 'M' },
  { id: 3, label: 'X' },
  { id: 4, label: 'J' },
  { id: 5, label: 'V' },
  { id: 6, label: 'S' },
  { id: 0, label: 'D' }
];

const ARCHIVOS_IGNORADOS = /^(montec|logo|folleto|banner)\./i;
const NOMBRE_GENERICO = /^(whatsapp image|img[_-]|pxl[_-]|dsc[_-]|screenshot|captura)/i;

const PROMPTS_RAPIDOS_IA = [
  'Técnico reparando pantalla de iPhone 15 en mesa de laboratorio moderna con herramientas de precisión y luz cálida naranja',
  'Notebook gamer abierta en escritorio técnico recibiendo limpieza interna y pasta térmica nueva, iluminación profesional',
  'Primer plano cinematográfico de smartphone moderno cargando sobre escritorio oscuro elegante con reflejos naranjas',
  'Accesorios tecnológicos premium: cargador rápido, cable trenzado y vidrio templado sobre mesa negra minimalista'
];

const MESES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

function buildScheduledCalendarMap(queue = [], history = [], config = {}) {
  const byDate = {};
  const addEvent = (dateKey, ev) => {
    if (!byDate[dateKey]) byDate[dateKey] = [];
    byDate[dateKey].push(ev);
  };

  // 1) Eventos ya publicados (historial)
  for (const item of history) {
    const dt = new Date(item.publishedAt || item.createdAt);
    if (isNaN(dt.getTime())) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const time = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    addEvent(key, {
      ...item,
      calendarState: 'published',
      scheduledTime: time
    });
  }

  // 2) Ítems pendientes con FECHA Y HORA FIJA
  const fixedPending = queue.filter((q) => q.status === 'pending' && q.scheduledAt);
  for (const item of fixedPending) {
    const dt = new Date(item.scheduledAt);
    if (isNaN(dt.getTime())) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const time = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    addEvent(key, {
      ...item,
      calendarState: 'scheduled_fixed',
      scheduledTime: time
    });
  }

  // 3) Proyección futura de la cola pendiente SIN fecha fija según Autopiloto
  const pendingPosts = queue.filter((q) => q.status === 'pending' && !q.scheduledAt && q.type !== 'story');
  const pendingStories = queue.filter((q) => q.status === 'pending' && !q.scheduledAt && q.type === 'story');
  const postDays = Array.isArray(config.postDays) ? config.postDays : [1, 3, 5];
  const storyDays = Array.isArray(config.storyDays) ? config.storyDays : [1, 2, 3, 4, 5, 6];
  const postTime = config.postTime || '11:00';
  const storyTime = config.storyTime || '10:15';

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const toMinutes = (hhmm) => {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  let pIdx = 0;
  let sIdx = 0;

  for (let offset = 0; offset < 120 && (pIdx < pendingPosts.length || sIdx < pendingStories.length); offset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dow = d.getDay();
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    if (pIdx < pendingPosts.length && postDays.includes(dow)) {
      if (offset > 0 || toMinutes(postTime) > nowMinutes) {
        addEvent(key, {
          ...pendingPosts[pIdx++],
          calendarState: 'scheduled',
          scheduledTime: postTime
        });
      }
    }

    if (sIdx < pendingStories.length && storyDays.includes(dow)) {
      if (offset > 0 || toMinutes(storyTime) > nowMinutes) {
        addEvent(key, {
          ...pendingStories[sIdx++],
          calendarState: 'scheduled',
          scheduledTime: storyTime
        });
      }
    }
  }

  return byDate;
}

const PLANTILLAS_HISTORIA = [
  {
    id: 'horarios',
    nombre: 'Abierto en Constitución',
    badge: 'ABIERTO EN CONSTITUCIÓN',
    titulo: '¿Tu celu o PC anda mal?',
    cuerpo: 'Traelo hoy a nuestro taller. Hacemos diagnóstico claro y presupuesto antes de tocar nada.',
    destacado: 'Lun a Vie 10 a 18 hs · Sáb 10 a 14 hs',
    cta: 'Mandanos WhatsApp al 223 544-4991'
  },
  {
    id: 'pin-carga',
    nombre: 'Falla de pin de carga',
    badge: 'FALLA MUY COMÚN',
    titulo: '¿Tenés que mover el cable para que cargue?',
    cuerpo: 'Muchas veces es suciedad compactada en el puerto o el pin de carga flojo. Lo revisamos rápido en el local.',
    destacado: 'No fuerces el cable que podés dañar la placa',
    cta: 'Escribinos al 223 544-4991'
  },
  {
    id: 'mantenimiento-pc',
    nombre: 'Limpieza PC + SSD',
    badge: 'TALLER DE PC Y NOTEBOOKS',
    titulo: 'Limpieza + pasta térmica + SSD',
    cuerpo: 'Si tu compu calienta, hace ruido o tarda una eternidad en abrir programas, la dejamos volando.',
    destacado: 'Montes Carballo 943 · Mar del Plata',
    cta: 'Pedí tu presupuesto al 223 544-4991'
  },
  {
    id: 'cambio-modulo',
    nombre: 'Cambio de pantalla',
    badge: 'CAMBIO DE PANTALLA',
    titulo: '¿Se rompió el módulo de tu celu?',
    cuerpo: 'Pasame la marca y modelo por mensaje y te confirmo stock y precio en el momento.',
    destacado: 'Repuestos probados y garantía real',
    cta: 'WhatsApp: 223 544-4991'
  },
  {
    id: 'accesorios',
    nombre: 'Cargadores e Hidrogel',
    badge: 'VENTA EN EL LOCAL',
    titulo: 'Hidrogel, cargadores y cables que duran',
    cuerpo: 'No arruines la batería con cables truchos. Pasá por el local y llevate algo probado y seguro.',
    destacado: 'Montes Carballo 943 · A metros del ex Sobremonte',
    cta: 'Consultá stock al 223 544-4991'
  }
];

const PLANTILLAS_CARRUSEL = [
  {
    id: 'notebook-calienta',
    nombre: 'Notebook caliente (5 placas)',
    slides: [
      {
        tipo: 'portada',
        badge: 'SERVICIO TÉCNICO PC',
        titulo: '4 señales de que tu notebook pide limpieza urgente',
        subtitulo: 'Ignorar esto termina quemando la placa madre (y sale mucho más caro).'
      },
      {
        tipo: 'contenido',
        numero: '01',
        titulo: 'El ventilador suena como turbina',
        texto: 'Si apenas abrís dos pestañas el cooler arranca al máximo, la rejilla interna está tapada de pelusa y el calor no sale.'
      },
      {
        tipo: 'contenido',
        numero: '02',
        titulo: 'Quema el teclado o la base',
        texto: 'La pasta térmica seca deja de transferir calor. El procesador supera los 90°C y baja el rendimiento para no fundirse.'
      },
      {
        tipo: 'contenido',
        numero: '03',
        titulo: 'Se apaga sola de golpe',
        texto: 'Es la protección térmica actuando al límite. Si te pasa seguido, cada apagón arriesga el disco y la placa.'
      },
      {
        tipo: 'cta',
        badge: 'MANTENIMIENTO PREVENTIVO',
        titulo: 'Limpieza interna + cambio de pasta térmica',
        texto: 'Tu equipo vuelve a trabajar frío, silencioso y rápido. Traelo sin turno a nuestro local.',
        accion: 'WhatsApp directo: 223 544-4991'
      }
    ],
    caption:
      'Si tu notebook calienta al punto de quemar o hace ruido a turbina, no esperes a que se apague sola.\n\nCon una limpieza interna completa y pasta térmica nueva baja la temperatura, deja de trabarse y le alargás años de vida útil.\n\nTraela a Montec (Montes Carballo 943, Mar del Plata) o mandanos un WhatsApp al 223 544-4991.\n\n#MarDelPlata #ServicioTecnicoMDP #ReparacionPC'
  },
  {
    id: 'pantalla-rota',
    nombre: 'Pantalla rota: qué NO hacer (5 placas)',
    slides: [
      {
        tipo: 'portada',
        badge: 'REPARACIÓN DE CELULARES',
        titulo: '¿Se te cayó el celu y se astilló la pantalla?',
        subtitulo: '3 cosas que NO tenés que hacer si querés salvar el equipo.'
      },
      {
        tipo: 'contenido',
        numero: '01',
        titulo: 'No lo sigas apretando fuerte',
        texto: 'Aunque el táctil todavía ande, presionar sobre el vidrio partido puede perforar el display interno y manchar la pantalla.'
      },
      {
        tipo: 'contenido',
        numero: '02',
        titulo: 'Ojo con la humedad y la lluvia',
        texto: 'Con el vidrio fisurado el celular pierde el sellado. Una gota de agua o vapor del baño entra directo a la placa.'
      },
      {
        tipo: 'contenido',
        numero: '03',
        titulo: 'No pongas pegamento casero',
        texto: 'La gotita o cintas raras se filtran en los flex y complican el cambio de módulo. Usá solo un film transparente provisorio.'
      },
      {
        tipo: 'cta',
        badge: 'CAMBIO DE MÓDULO',
        titulo: 'Lo dejamos como nuevo y rápido',
        texto: 'Trabajamos con repuestos probados y garantía. Pasame el modelo y te cotizamos en el momento.',
        accion: 'WhatsApp directo: 223 544-4991'
      }
    ],
    caption:
      'A todos nos pasó: se cae el celular boca abajo y aparece la telaraña en el vidrio.\n\nAntes de seguir usándolo así y que termine fallando el táctil o entrando humedad, conviene revisar el módulo a tiempo.\n\nMandanos el modelo exacto de tu equipo al 223 544-4991 y te cotizamos en el momento. Montes Carballo 943, Mar del Plata.\n\n#MarDelPlata #ReparacionCelulares #ServicioTecnicoMDP'
  },
  {
    id: 'pc-ssd',
    nombre: 'PC lenta → Disco SSD (5 placas)',
    slides: [
      {
        tipo: 'portada',
        badge: 'ACTUALIZACIÓN DE PC',
        titulo: '¿Tu PC tarda 5 minutos en prender?',
        subtitulo: 'No hace falta comprar una nueva: casi siempre el problema es el disco.'
      },
      {
        tipo: 'contenido',
        numero: '01',
        titulo: 'El cuello de botella clásico',
        texto: 'Muchas notebooks y PCs siguen teniendo disco mecánico (HDD). Aunque el procesador sirva, Windows 10/11 se arrastra.'
      },
      {
        tipo: 'contenido',
        numero: '02',
        titulo: 'El cambio a disco sólido (SSD)',
        texto: 'Pasás de esperar minutos a prender la compu en menos de 20 segundos. Todo abre al instante.'
      },
      {
        tipo: 'contenido',
        numero: '03',
        titulo: 'Cuidamos tus archivos',
        texto: 'Respaldamos tus fotos, documentos y programas para que recibas la PC lista para seguir trabajando.'
      },
      {
        tipo: 'cta',
        badge: 'UPGRADE EN MONTEC',
        titulo: 'Reviví tu compu hoy mismo',
        texto: 'Te decimos si conviene SSD, sumar memoria RAM o ambos antes de gastar un peso.',
        accion: 'Consultanos por WhatsApp: 223 544-4991'
      }
    ],
    caption:
      'Antes de gastar una fortuna en una notebook nueva, probá actualizar el disco a SSD.\n\nEs el cambio que más se nota en el día a día: la compu prende en segundos y deja de tildarse.\n\nEscribinos al 223 544-4991 con el modelo de tu PC o notebook. Montes Carballo 943, Mar del Plata.\n\n#MarDelPlata #ReparacionPC #ServicioTecnicoMDP'
  }
];

function inferirTituloDeArchivo(fileName) {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base || NOMBRE_GENERICO.test(base)) {
    return 'Equipo listo en el taller';
  }
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function construirCaptionTaller(titulo) {
  return `${titulo}.\n\nOtro equipo que sale funcionando de nuestro taller en zona Constitución.\n\nConsultanos por WhatsApp al 223 544-4991 o presupuestá en www.montec.ar.\nMontes Carballo 943, Mar del Plata.\n\n#MarDelPlata #ServicioTecnicoMDP #ReparacionCelulares`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCoverImage(ctx, img, width, height) {
  const imgRatio = img.width / img.height;
  const canvasRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;
  if (imgRatio > canvasRatio) {
    drawW = height * imgRatio;
    offsetX = -(drawW - width) / 2;
  } else {
    drawH = width / imgRatio;
    offsetY = -(drawH - height) / 2;
  }
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

function drawBaseBackground(ctx, width, height) {
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#111111');
  grad.addColorStop(1, '#1A1A1D');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const glow1 = ctx.createRadialGradient(width * 0.86, height * 0.12, 10, width * 0.86, height * 0.12, width * 0.55);
  glow1.addColorStop(0, 'rgba(255, 102, 0, 0.24)');
  glow1.addColorStop(1, 'rgba(255, 102, 0, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(width * 0.12, height * 0.88, 10, width * 0.12, height * 0.88, width * 0.45);
  glow2.addColorStop(0, 'rgba(255, 133, 51, 0.12)');
  glow2.addColorStop(1, 'rgba(255, 133, 51, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function drawLogoTile(ctx, logoImg, x, y, size = 64) {
  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.24));
    ctx.clip();
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, size, size);
    ctx.drawImage(logoImg, x, y, size, size);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.6)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.24));
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FF6600';
    drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.24));
    ctx.fill();
    ctx.fillStyle = '#111111';
    ctx.font = `900 ${Math.round(size * 0.52)}px "Segoe UI", sans-serif`;
    ctx.fillText('M', x + size * 0.24, y + size * 0.7);
  }
}

function drawBrandHeader(ctx, logoImg, x, y, subtitulo = MARCA.handle) {
  const size = 64;
  drawLogoTile(ctx, logoImg, x, y, size);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px "Segoe UI", sans-serif';
  ctx.fillText(MARCA.nombre, x + size + 18, y + 31);

  ctx.fillStyle = '#A3A3A3';
  ctx.font = '500 21px "Segoe UI", sans-serif';
  ctx.fillText(subtitulo, x + size + 18, y + 58);
}

function drawPill(ctx, text, x, y) {
  const label = String(text || '').toUpperCase();
  ctx.font = '700 23px "Segoe UI", sans-serif';
  const tw = ctx.measureText(label).width;
  const padX = 26;
  const h = 50;
  ctx.fillStyle = 'rgba(255, 102, 0, 0.16)';
  drawRoundedRect(ctx, x, y, tw + padX * 2, h, 25);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 102, 0, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FF8533';
  ctx.fillText(label, x + padX, y + 33);
  return h;
}

/**
 * visualStyle: 'clean' (foto limpia + logo discreto) | 'branded' (placa con título) | 'carousel'
 * format: 'story' | 'post'
 */
function getDefaultCanvasLayout(isStory) {
  return {
    logoX: 48,
    logoY: isStory ? 168 : 48,
    textX: 64,
    textY: isStory ? 1240 : 880,
    footerY: isStory ? 1660 : 1220,
    fontSize: isStory ? 60 : 52,
    textColor: '#FFFFFF',
    textBgOpacity: 0.45,
    darkenBg: 0.2,
    showSafeZones: true
  };
}

function renderCanvasDesign(
  canvas,
  {
    format = 'story',
    visualStyle = 'clean',
    storyData,
    photoImg,
    carouselSlide,
    slideIndex,
    slideTotal,
    logoImg,
    overlayOpts,
    layout,
    forExport = false
  }
) {
  const isStory = format === 'story' && visualStyle !== 'carousel';
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const hitBoxes = {};

  // MODO CON FOTO REAL O IA: respeta los 4 switches + posiciones arrastrables (Drag & Drop)
  if (visualStyle !== 'carousel' && photoImg) {
    const opts = overlayOpts || {
      showLogo: true,
      showText: visualStyle === 'branded',
      showAddress: true,
      showWhatsapp: true
    };
    const lay = { ...getDefaultCanvasLayout(isStory), ...(layout || {}) };
    const hasFooter = opts.showAddress || opts.showWhatsapp;
    const hasText = opts.showText && (storyData?.titulo?.trim() || storyData?.cuerpo?.trim());

    drawCoverImage(ctx, photoImg, width, height);

    // Oscurecimiento general ajustable
    if (lay.darkenBg > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.75, Math.max(0, lay.darkenBg))})`;
      ctx.fillRect(0, 0, width, height);
    }

    // 1) LOGO ARRASTRABLE
    if (opts.showLogo) {
      const badgeW = 276;
      const badgeH = 74;
      const bx = Math.max(16, Math.min(width - badgeW - 16, lay.logoX));
      const by = Math.max(16, Math.min(height - badgeH - 16, lay.logoY));

      ctx.fillStyle = 'rgba(17, 17, 17, 0.82)';
      drawRoundedRect(ctx, bx, by, badgeW, badgeH, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 102, 0, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawLogoTile(ctx, logoImg, bx + 10, by + 10, 54);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 26px "Segoe UI", sans-serif';
      ctx.fillText(MARCA.nombre, bx + 78, by + 38);
      ctx.fillStyle = '#FF8533';
      ctx.font = '600 18px "Segoe UI", sans-serif';
      ctx.fillText(MARCA.handle, bx + 78, by + 60);

      hitBoxes.logo = { x: bx, y: by, w: badgeW, h: badgeH };
    }

    const maxW = width - 128;

    // 2) TEXTO PERSONALIZADO ARRASTRABLE
    if (hasText) {
      const tituloTxt = (storyData?.titulo || '').trim();
      const cuerpoTxt = (storyData?.cuerpo || '').trim();
      const titleSize = Math.max(30, Math.min(96, Number(lay.fontSize || 58)));
      const bodySize = Math.max(22, Math.round(titleSize * 0.56));
      const titleLineH = Math.round(titleSize * 1.16);
      const bodyLineH = Math.round(bodySize * 1.32);

      const boxMaxTextW = maxW - 48;
      ctx.font = `900 ${titleSize}px "Segoe UI", sans-serif`;
      const titleLines = tituloTxt ? wrapTextLines(ctx, tituloTxt, boxMaxTextW) : [];

      ctx.font = `500 ${bodySize}px "Segoe UI", sans-serif`;
      const bodyLines = cuerpoTxt ? wrapTextLines(ctx, cuerpoTxt, boxMaxTextW) : [];

      const padX = 28;
      const padY = 24;
      const gap = titleLines.length > 0 && bodyLines.length > 0 ? 16 : 0;
      const boxH = titleLines.length * titleLineH + bodyLines.length * bodyLineH + gap + padY * 2;
      const boxW = maxW;
      const tx = Math.max(16, Math.min(width - boxW - 16, lay.textX));
      const ty = Math.max(16, Math.min(height - boxH - 16, lay.textY));

      if (lay.textBgOpacity > 0.02) {
        ctx.fillStyle = `rgba(12, 12, 14, ${Math.min(0.92, lay.textBgOpacity)})`;
        drawRoundedRect(ctx, tx, ty, boxW, boxH, 22);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 102, 0, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      let curY = ty + padY;
      if (titleLines.length > 0) {
        ctx.fillStyle = lay.textColor || '#FFFFFF';
        ctx.font = `900 ${titleSize}px "Segoe UI", sans-serif`;
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = 10;
        titleLines.forEach((line) => {
          ctx.fillText(line, tx + padX, curY + titleSize * 0.9);
          curY += titleLineH;
        });
        ctx.shadowBlur = 0;
      }

      if (bodyLines.length > 0) {
        curY += gap;
        ctx.fillStyle = lay.textColor === '#111111' ? '#27272A' : '#E5E7EB';
        ctx.font = `500 ${bodySize}px "Segoe UI", sans-serif`;
        bodyLines.forEach((line) => {
          ctx.fillText(line, tx + padX, curY + bodySize * 0.95);
          curY += bodyLineH;
        });
      }

      hitBoxes.text = { x: tx, y: ty, w: boxW, h: boxH };
    }

    // 3) BARRA INFERIOR (DIRECCIÓN / WHATSAPP) ARRASTRABLE VERTICALMENTE
    if (hasFooter) {
      const footerBarH = 74;
      const fy = Math.max(16, Math.min(height - footerBarH - 16, lay.footerY));
      ctx.fillStyle = 'rgba(17, 17, 17, 0.86)';
      drawRoundedRect(ctx, 64, fy, maxW, footerBarH, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 102, 0, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (opts.showAddress && opts.showWhatsapp) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 24px "Segoe UI", sans-serif';
        ctx.fillText(`📍 ${MARCA.direccion}`, 90, fy + 46);

        ctx.fillStyle = '#FF8533';
        ctx.font = '800 25px "Segoe UI", sans-serif';
        const waText = `WA ${MARCA.telefono}`;
        const waW = ctx.measureText(waText).width;
        ctx.fillText(waText, 64 + maxW - waW - 26, fy + 46);
      } else if (opts.showAddress) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 25px "Segoe UI", sans-serif';
        const addrText = `📍 ${MARCA.direccion}`;
        ctx.fillText(addrText, (width - ctx.measureText(addrText).width) / 2, fy + 46);
      } else if (opts.showWhatsapp) {
        ctx.fillStyle = '#FF8533';
        ctx.font = '800 27px "Segoe UI", sans-serif';
        const waText = `WhatsApp ${MARCA.telefono}`;
        ctx.fillText(waText, (width - ctx.measureText(waText).width) / 2, fy + 46);
      }

      hitBoxes.footer = { x: 64, y: fy, w: maxW, h: footerBarH };
    }

    // GUÍAS DE ZONA SEGURA DE INSTAGRAM (solo en vista previa, NUNCA al exportar)
    if (!forExport && lay.showSafeZones && isStory) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 133, 51, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(0, 220);
      ctx.lineTo(width, 220);
      ctx.moveTo(0, 1660);
      ctx.lineTo(width, 1660);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255, 133, 51, 0.75)';
      ctx.font = '700 18px "Segoe UI", sans-serif';
      ctx.fillText('▲ Zona interfaz Instagram (perfil)', 24, 208);
      ctx.fillText('▼ Zona interfaz Instagram (responder)', 24, 1692);
      ctx.restore();
    }

    return hitBoxes;
  }

  // FONDO BASE MONTEC (para placas sin foto o carruseles)
  drawBaseBackground(ctx, width, height);

  if (visualStyle !== 'carousel') {
    const padX = 76;
    const maxW = width - padX * 2;
    const topY = isStory ? 180 : 72;
    drawBrandHeader(ctx, logoImg, padX, topY, MARCA.subtitulo);

    if (visualStyle === 'clean' && !photoImg) {
      // Estado vacío invitando a subir foto
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      drawRoundedRect(ctx, padX, height / 2 - 140, maxW, 280, 28);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,102,0,0.4)';
      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 38px "Segoe UI", sans-serif';
      const msg = 'Subí una foto real del taller';
      ctx.fillText(msg, (width - ctx.measureText(msg).width) / 2, height / 2 - 10);

      ctx.fillStyle = '#A3A3A3';
      ctx.font = '500 26px "Segoe UI", sans-serif';
      const sub = 'Se mostrará limpia con solo el sello de Montec';
      ctx.fillText(sub, (width - ctx.measureText(sub).width) / 2, height / 2 + 46);
      return;
    }

    let y = isStory ? 560 : 280;
    drawPill(ctx, storyData.badge || 'MONTEC MDP', padX, y);
    y += 88;

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${isStory ? 78 : 66}px "Segoe UI", sans-serif`;
    const titleLines = wrapTextLines(ctx, storyData.titulo, maxW);
    const titleLH = isStory ? 88 : 74;
    titleLines.forEach((line) => {
      ctx.fillText(line, padX, y + titleLH * 0.78);
      y += titleLH;
    });
    y += 34;

    ctx.font = `500 ${isStory ? 36 : 32}px "Segoe UI", sans-serif`;
    const bodyLines = wrapTextLines(ctx, storyData.cuerpo, maxW - 84);
    const bodyLH = isStory ? 52 : 46;
    const cardH = Math.max(150, bodyLines.length * bodyLH + 72);

    ctx.fillStyle = '#1C1C1E';
    drawRoundedRect(ctx, padX, y, maxW, cardH, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#F5F5F5';
    bodyLines.forEach((line, i) => {
      ctx.fillText(line, padX + 42, y + 66 + i * bodyLH);
    });
    y += cardH + 42;

    if (storyData.destacado) {
      ctx.fillStyle = '#FF8533';
      ctx.font = '700 29px "Segoe UI", sans-serif';
      ctx.fillText(`📍 ${storyData.destacado}`, padX, y + 26);
    }

    const btnY = isStory ? height - 300 : height - 195;
    const btnGrad = ctx.createLinearGradient(padX, btnY, padX + maxW, btnY);
    btnGrad.addColorStop(0, '#FF6600');
    btnGrad.addColorStop(1, '#FF8533');
    ctx.fillStyle = btnGrad;
    drawRoundedRect(ctx, padX, btnY, maxW, 92, 22);
    ctx.fill();

    ctx.fillStyle = '#111111';
    ctx.font = '900 32px "Segoe UI", sans-serif';
    const ctaText = storyData.cta || `Escribinos al ${MARCA.telefono}`;
    const ctaW = ctx.measureText(ctaText).width;
    ctx.fillText(ctaText, padX + (maxW - ctaW) / 2, btnY + 57);

    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 23px "Segoe UI", sans-serif';
    const subFooter = `${MARCA.handle} · ${MARCA.web}`;
    ctx.fillText(subFooter, (width - ctx.measureText(subFooter).width) / 2, btnY + 136);
    return;
  }

  // ESTILO 3: CARRUSEL (1080x1350)
  const slide = carouselSlide || {};
  const padX = 72;
  const maxW = width - padX * 2;
  drawBrandHeader(ctx, logoImg, padX, 72, MARCA.handle);

  let dotX = width - padX;
  for (let i = slideTotal - 1; i >= 0; i--) {
    const active = i === slideIndex;
    const wDot = active ? 34 : 10;
    dotX -= wDot;
    ctx.fillStyle = active ? '#FF8533' : 'rgba(255,255,255,0.28)';
    drawRoundedRect(ctx, dotX, 98, wDot, 10, 5);
    ctx.fill();
    dotX -= 10;
  }

  if (slide.tipo === 'portada') {
    let y = 390;
    drawPill(ctx, slide.badge || 'MONTEC TIPS', padX, y);
    y += 90;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 72px "Segoe UI", sans-serif';
    wrapTextLines(ctx, slide.titulo, maxW).forEach((line) => {
      ctx.fillText(line, padX, y + 62);
      y += 80;
    });
    y += 28;
    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 34px "Segoe UI", sans-serif';
    wrapTextLines(ctx, slide.subtitulo, maxW * 0.94).forEach((line) => {
      ctx.fillText(line, padX, y + 38);
      y += 48;
    });
    ctx.fillStyle = '#FF8533';
    ctx.font = '800 28px "Segoe UI", sans-serif';
    ctx.fillText('Deslizá para ver  →', padX, y + 72);
  } else if (slide.tipo === 'cta') {
    const boxY = 300;
    const boxH = 740;
    ctx.fillStyle = '#1C1C1E';
    drawRoundedRect(ctx, padX, boxY, maxW, boxH, 32);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();

    let y = boxY + 56;
    drawPill(ctx, slide.badge || 'MONTEC MAR DEL PLATA', padX + 52, y);
    y += 88;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 58px "Segoe UI", sans-serif';
    wrapTextLines(ctx, slide.titulo, maxW - 104).forEach((line) => {
      ctx.fillText(line, padX + 52, y + 54);
      y += 68;
    });
    y += 22;
    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 32px "Segoe UI", sans-serif';
    wrapTextLines(ctx, slide.texto, maxW - 104).forEach((line) => {
      ctx.fillText(line, padX + 52, y + 36);
      y += 46;
    });

    const btnY = boxY + boxH - 190;
    const btnGrad = ctx.createLinearGradient(padX + 52, btnY, padX + maxW - 52, btnY);
    btnGrad.addColorStop(0, '#FF6600');
    btnGrad.addColorStop(1, '#FF8533');
    ctx.fillStyle = btnGrad;
    drawRoundedRect(ctx, padX + 52, btnY, maxW - 104, 86, 20);
    ctx.fill();

    ctx.fillStyle = '#111111';
    ctx.font = '900 30px "Segoe UI", sans-serif';
    const act = slide.accion || `WhatsApp: ${MARCA.telefono}`;
    ctx.fillText(act, padX + (maxW - ctx.measureText(act).width) / 2, btnY + 54);

    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 23px "Segoe UI", sans-serif';
    const loc = `${MARCA.direccion} · ${MARCA.horarios}`;
    ctx.fillText(loc, padX + (maxW - ctx.measureText(loc).width) / 2, btnY + 132);
  } else {
    let y = 360;
    ctx.fillStyle = 'rgba(255, 102, 0, 0.25)';
    ctx.font = '900 116px "Segoe UI", sans-serif';
    ctx.fillText(slide.numero || `0${slideIndex}`, padX, y + 84);
    y += 108;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px "Segoe UI", sans-serif';
    wrapTextLines(ctx, slide.titulo, maxW).forEach((line) => {
      ctx.fillText(line, padX, y + 54);
      y += 68;
    });
    y += 30;
    ctx.font = '500 34px "Segoe UI", sans-serif';
    const tLines = wrapTextLines(ctx, slide.texto, maxW - 84);
    const cardH = Math.max(170, tLines.length * 50 + 76);
    ctx.fillStyle = '#1C1C1E';
    drawRoundedRect(ctx, padX, y, maxW, cardH, 20);
    ctx.fill();
    ctx.fillStyle = '#FF6600';
    ctx.fillRect(padX, y, 8, cardH);
    ctx.fillStyle = '#F5F5F5';
    tLines.forEach((line, i) => ctx.fillText(line, padX + 44, y + 68 + i * 50));
  }

  const fY = height - 92;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, fY - 26);
  ctx.lineTo(width - padX, fY - 26);
  ctx.stroke();

  ctx.fillStyle = '#A3A3A3';
  ctx.font = '600 22px "Segoe UI", sans-serif';
  ctx.fillText(`${MARCA.direccion} · ${MARCA.zona}`, padX, fY + 10);

  const wa = `WhatsApp ${MARCA.telefono}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.fillText(wa, width - padX - ctx.measureText(wa).width, fY + 10);
}

function leerImagenDesdeArchivo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Imagen inválida: ${file.name}`));
      img.onload = () => resolve(img);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function InstagramAdminTab() {
  const { panelTheme } = useData();
  const isLight = panelTheme === 'light';

  const [status, setStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Autopiloto 24/7
  const [config, setConfig] = useState({
    enabled: false,
    postDays: [1, 3, 5],
    postTime: '11:00',
    storyDays: [1, 2, 3, 4, 5, 6],
    storyTime: '10:15'
  });

  // Carga masiva a la cola con personalización por foto antes de enviar
  const [bulkTarget, setBulkTarget] = useState('story'); // 'post' | 'story' | 'carousel' | 'both'
  const [bulkOpts, setBulkOpts] = useState({
    showText: false,
    customText: '',
    customCaption: '',
    showLogo: true,
    showAddress: true,
    showWhatsapp: true,
    scheduledAt: ''
  });
  const [bulkCarouselTitle, setBulkCarouselTitle] = useState('');
  const [bulkCarouselCaption, setBulkCarouselCaption] = useState('');
  const [bulkDrafts, setBulkDrafts] = useState([]); // [{ id, fileName, img, previewSrc, showText, customText, showLogo, showAddress, showWhatsapp, scheduledAt }]
  const [bulkProgress, setBulkProgress] = useState('');
  const bulkInputRef = useRef(null);

  // Editor individual
  const [visualStyle, setVisualStyle] = useState('branded'); // 'clean' | 'branded' | 'carousel'
  const [format, setFormat] = useState('story'); // 'story' | 'post'
  const [editorOverlay, setEditorOverlay] = useState({
    showText: true,
    showLogo: true,
    showAddress: true,
    showWhatsapp: true
  });
  const [editorScheduledAt, setEditorScheduledAt] = useState('');
  const [storyData, setStoryData] = useState({
    badge: PLANTILLAS_HISTORIA[0].badge,
    titulo: PLANTILLAS_HISTORIA[0].titulo,
    cuerpo: PLANTILLAS_HISTORIA[0].cuerpo,
    destacado: PLANTILLAS_HISTORIA[0].destacado,
    cta: PLANTILLAS_HISTORIA[0].cta
  });
  const [caption, setCaption] = useState(construirCaptionTaller('Otro trabajo listo en nuestro taller'));
  const [photoImg, setPhotoImg] = useState(null);
  const [photoName, setPhotoName] = useState('');

  // Carrusel editable
  const [carouselSlides, setCarouselSlides] = useState(() =>
    PLANTILLAS_CARRUSEL[0].slides.map((s) => ({ ...s }))
  );
  const [carouselCaption, setCarouselCaption] = useState(PLANTILLAS_CARRUSEL[0].caption);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  const [logoImg, setLogoImg] = useState(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);

  // Cuadro de diálogo IA para generar imágenes
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  // Calendario visual con hover
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [hoveredDayKey, setHoveredDayKey] = useState(null);

  // Modal de vista previa completa para ítems de la Cola o Historial
  const [previewModalItem, setPreviewModalItem] = useState(null);
  const [previewModalSlide, setPreviewModalSlide] = useState(0);

  // Editor visual interactivo (Drag & Drop de texto, logo y barra) + edición de ítems en cola
  const [canvasLayout, setCanvasLayout] = useState(() => getDefaultCanvasLayout(true));
  const hitBoxesRef = useRef({});
  const dragStateRef = useRef(null);
  const editorSectionRef = useRef(null);
  const [queueEditItem, setQueueEditItem] = useState(null);
  const [editingQueueId, setEditingQueueId] = useState(null);
  const [writingAiCaption, setWritingAiCaption] = useState(false);

  const cargarEstado = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await instagramAdminApi.getStatus();
      setStatus(res);
      if (res.config) {
        setConfig({
          enabled: Boolean(res.config.enabled),
          postDays: res.config.postDays || [1, 3, 5],
          postTime: res.config.postTime || '11:00',
          storyDays: res.config.storyDays || [1, 2, 3, 4, 5, 6],
          storyTime: res.config.storyTime || '10:15'
        });
      }
    } catch (err) {
      setStatus({ connected: false, error: err.message, queue: [], history: [], recentMedia: [] });
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    cargarEstado();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setLogoImg(img);
    img.src = '/montec-logo-ig.jpeg';
  }, [cargarEstado]);

  // Ajustar layout por defecto al cambiar entre Historia y Post
  useEffect(() => {
    setCanvasLayout((prev) => ({
      ...getDefaultCanvasLayout(format === 'story'),
      textColor: prev.textColor,
      textBgOpacity: prev.textBgOpacity,
      darkenBg: prev.darkenBg,
      showSafeZones: prev.showSafeZones
    }));
  }, [format]);

  // Redibujar vista previa
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const boxes = renderCanvasDesign(canvas, {
      format,
      visualStyle,
      storyData,
      photoImg,
      carouselSlide: carouselSlides[activeSlideIdx],
      slideIndex: activeSlideIdx,
      slideTotal: carouselSlides.length,
      logoImg,
      overlayOpts: editorOverlay,
      layout: canvasLayout,
      forExport: false
    });
    hitBoxesRef.current = boxes || {};
  }, [format, visualStyle, storyData, photoImg, carouselSlides, activeSlideIdx, logoImg, editorOverlay, canvasLayout]);

  const getCanvasPointerCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const handleCanvasPointerDown = (e) => {
    if (!photoImg || visualStyle === 'carousel') return;
    const pt = getCanvasPointerCoords(e);
    if (!pt) return;
    const boxes = hitBoxesRef.current || {};
    const order = ['text', 'logo', 'footer'];
    for (const key of order) {
      const b = boxes[key];
      if (b && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragStateRef.current = {
          key,
          startX: pt.x,
          startY: pt.y,
          origLogoX: canvasLayout.logoX,
          origLogoY: canvasLayout.logoY,
          origTextX: canvasLayout.textX,
          origTextY: canvasLayout.textY,
          origFooterY: canvasLayout.footerY
        };
        return;
      }
    }
  };

  const handleCanvasPointerMove = (e) => {
    const d = dragStateRef.current;
    if (!d) return;
    const pt = getCanvasPointerCoords(e);
    if (!pt) return;
    const dx = pt.x - d.startX;
    const dy = pt.y - d.startY;

    setCanvasLayout((prev) => {
      if (d.key === 'logo') {
        return { ...prev, logoX: Math.round(d.origLogoX + dx), logoY: Math.round(d.origLogoY + dy) };
      }
      if (d.key === 'text') {
        return { ...prev, textX: Math.round(d.origTextX + dx), textY: Math.round(d.origTextY + dy) };
      }
      if (d.key === 'footer') {
        return { ...prev, footerY: Math.round(d.origFooterY + dy) };
      }
      return prev;
    });
  };

  const handleCanvasPointerUp = () => {
    dragStateRef.current = null;
  };

  const handleReopenQueuedInEditor = (item) => {
    if (!item?.previewUrl) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setPhotoImg(img);
      setPhotoName(`En cola: ${item.title}`);
      setFormat(item.type === 'story' ? 'story' : 'post');
      setVisualStyle('clean');
      setEditorOverlay({ showText: false, showLogo: false, showAddress: false, showWhatsapp: false });
      setStoryData((prev) => ({ ...prev, titulo: item.title || '', cuerpo: '' }));
      if (item.caption) setCaption(item.caption);
      if (item.scheduledAt) {
        const dt = new Date(item.scheduledAt);
        if (!isNaN(dt.getTime())) {
          const pad = (n) => String(n).padStart(2, '0');
          setEditorScheduledAt(
            `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(
              dt.getMinutes()
            )}`
          );
        }
      } else {
        setEditorScheduledAt('');
      }
      setEditingQueueId(item.id);
      setFeedback({
        type: 'success',
        message: `✏️ Editando "${item.title}" en el Editor Visual. Arrastrá textos/logo o modificala con IA y tocá "Guardar cambios en la Cola".`
      });
      editorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    img.onerror = () => {
      setFeedback({ type: 'error', message: 'No se pudo cargar la imagen de la cola en el editor.' });
    };
    img.src = item.previewUrl;
  };

  const handleWriteAiCaption = async (target = 'post') => {
    setWritingAiCaption(true);
    setFeedback(null);
    try {
      const notes =
        target === 'carousel'
          ? carouselSlides.map((s) => s.titulo).filter(Boolean).join(' · ')
          : storyData.titulo || photoName || 'Trabajo en taller Montec';
      const res = await instagramAdminApi.generateAiCaption({
        title: storyData.titulo || photoName,
        type: target,
        notes
      });
      if (res.caption) {
        if (target === 'carousel') setCarouselCaption(res.caption);
        else setCaption(res.caption);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setWritingAiCaption(false);
    }
  };

  const toggleDay = (field, dayId) => {
    setConfig((prev) => {
      const list = prev[field] || [];
      const next = list.includes(dayId) ? list.filter((d) => d !== dayId) : [...list, dayId].sort();
      return { ...prev, [field]: next };
    });
  };

  const handleGuardarConfig = async (overrideEnabled) => {
    const payload =
      typeof overrideEnabled === 'boolean' ? { ...config, enabled: overrideEnabled } : config;
    setBusyAction('config');
    setFeedback(null);
    try {
      const res = await instagramAdminApi.saveConfig(payload);
      setConfig(res.config);
      setFeedback({
        type: 'success',
        message: res.config.enabled
          ? '✅ Autopiloto ACTIVADO en Railway. Publicará automáticamente en los horarios elegidos.'
          : '⏸️ Autopiloto pausado y horarios guardados.'
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // Seleccionar fotos en la tarjeta de carga -> las deja en bandeja para personalizar antes de encolar
  const handleBulkSelectFiles = async (e) => {
    const files = Array.from(e.target.files || []).filter(
      (f) => f.type.startsWith('image/') && !ARCHIVOS_IGNORADOS.test(f.name)
    );
    e.target.value = '';
    if (files.length === 0) {
      setFeedback({
        type: 'error',
        message: 'No se seleccionaron fotos válidas (se ignoran automáticamente logo/montec/folleto).'
      });
      return;
    }

    const nuevos = [];
    for (const file of files) {
      try {
        const img = await leerImagenDesdeArchivo(file);
        const titulo = inferirTituloDeArchivo(file.name);
        nuevos.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          img,
          previewSrc: img.src,
          showText: bulkOpts.showText,
          customText: bulkOpts.customText || titulo,
          caption: bulkOpts.customCaption?.trim() || construirCaptionTaller(titulo),
          showLogo: bulkOpts.showLogo,
          showAddress: bulkOpts.showAddress,
          showWhatsapp: bulkOpts.showWhatsapp,
          scheduledAt: bulkOpts.scheduledAt || ''
        });
      } catch (err) {
        console.error('Error leyendo imagen:', file.name, err);
      }
    }
    setBulkDrafts((prev) => {
      const merged = [...prev, ...nuevos];
      if (!bulkCarouselTitle && merged.length > 0) {
        const firstTitle = merged[0].customText || inferirTituloDeArchivo(merged[0].fileName);
        setBulkCarouselTitle(firstTitle);
        setBulkCarouselCaption((cur) => cur || construirCaptionTaller(firstTitle));
      }
      return merged;
    });
  };

  const updateBulkDraft = (id, field, value) => {
    setBulkDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, [field]: value } : d)));
  };

  const moveBulkDraft = (index, direction) => {
    setBulkDrafts((prev) => {
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleConfirmBulkEnqueue = async (publishNowCarousel = false) => {
    if (bulkDrafts.length === 0) return;

    // MODO CARRUSEL: agrupa todas las fotos seleccionadas (2 a 10) en una sola publicación
    if (bulkTarget === 'carousel') {
      if (bulkDrafts.length < 2) {
        setFeedback({
          type: 'error',
          message: 'Un carrusel necesita al menos 2 fotos. Seleccioná otra foto para continuar.'
        });
        return;
      }
      if (bulkDrafts.length > 10) {
        setFeedback({
          type: 'error',
          message: 'Instagram permite hasta 10 fotos por carrusel. Quitá algunas fotos de la lista.'
        });
        return;
      }

      const carouselTitle = (
        bulkCarouselTitle ||
        bulkDrafts[0]?.customText ||
        inferirTituloDeArchivo(bulkDrafts[0]?.fileName)
      ).trim();
      const carouselCap = (bulkCarouselCaption || construirCaptionTaller(carouselTitle)).trim();

      if (publishNowCarousel) {
        if (!window.confirm(`¿Publicar ahora este Carrusel (${bulkDrafts.length} fotos) en @montec.arg?`)) {
          return;
        }
      }

      setBusyAction('bulk');
      setFeedback(null);
      try {
        const offscreen = document.createElement('canvas');
        const imagesBase64 = [];

        for (let i = 0; i < bulkDrafts.length; i++) {
          const draft = bulkDrafts[i];
          setBulkProgress(`Preparando placa ${i + 1} de ${bulkDrafts.length}: ${draft.fileName}...`);
          renderCanvasDesign(offscreen, {
            format: 'post',
            visualStyle: 'clean',
            storyData: {
              badge: 'TRABAJO EN TALLER',
              titulo: draft.customText || '',
              cuerpo: ''
            },
            photoImg: draft.img,
            logoImg,
            overlayOpts: {
              showLogo: draft.showLogo,
              showText: draft.showText,
              showAddress: draft.showAddress,
              showWhatsapp: draft.showWhatsapp
            }
          });
          imagesBase64.push(offscreen.toDataURL('image/jpeg', 0.92));
        }

        if (publishNowCarousel) {
          setBulkProgress(`Publicando carrusel de ${imagesBase64.length} fotos en @montec.arg...`);
          const res = await instagramAdminApi.publish({
            type: 'carousel',
            imagesBase64,
            caption: carouselCap,
            title: carouselTitle
          });
          setFeedback({
            type: 'success',
            message: `🚀 ¡Carrusel de ${imagesBase64.length} fotos publicado en @montec.arg! (Media ID: ${res.mediaId})`
          });
        } else {
          setBulkProgress(`Subiendo carrusel de ${imagesBase64.length} fotos a la cola...`);
          await instagramAdminApi.enqueue({
            type: 'carousel',
            imagesBase64,
            caption: carouselCap,
            title: carouselTitle,
            scheduledAt: bulkOpts.scheduledAt || null
          });
          setFeedback({
            type: 'success',
            message: bulkOpts.scheduledAt
              ? `📅 Carrusel (${imagesBase64.length} fotos) programado para ${new Date(bulkOpts.scheduledAt).toLocaleString('es-AR')}.`
              : `✅ ¡Listo! Se agregó el Carrusel (${imagesBase64.length} fotos) a tu Cola Automática.`
          });
        }

        setBulkDrafts([]);
        setBulkCarouselTitle('');
        setBulkCarouselCaption('');
        await cargarEstado();
      } catch (err) {
        console.error('Error subiendo carrusel:', err);
        setFeedback({ type: 'error', message: err.message || 'No se pudo procesar el carrusel.' });
      } finally {
        setBulkProgress('');
        setBusyAction('');
      }
      return;
    }

    setBusyAction('bulk');
    setFeedback(null);
    const offscreen = document.createElement('canvas');
    const targets = bulkTarget === 'both' ? ['post', 'story'] : [bulkTarget];
    const totalJobs = bulkDrafts.length * targets.length;
    let done = 0;
    let errors = 0;

    for (const draft of bulkDrafts) {
      try {
        const titulo = (draft.customText || inferirTituloDeArchivo(draft.fileName)).trim();
        const captionFinal = (draft.caption || bulkOpts.customCaption || '').trim() || construirCaptionTaller(titulo);
        const datos = {
          badge: 'TRABAJO EN TALLER',
          titulo: draft.customText || '',
          cuerpo: ''
        };

        for (const t of targets) {
          done++;
          setBulkProgress(`Subiendo ${done} de ${totalJobs}: ${draft.fileName} (${t})...`);
          renderCanvasDesign(offscreen, {
            format: t,
            visualStyle: 'clean',
            storyData: datos,
            photoImg: draft.img,
            logoImg,
            overlayOpts: {
              showLogo: draft.showLogo,
              showText: draft.showText,
              showAddress: draft.showAddress,
              showWhatsapp: draft.showWhatsapp
            }
          });
          const dataUrl = offscreen.toDataURL('image/jpeg', 0.92);
          await instagramAdminApi.enqueue({
            type: t,
            imagesBase64: [dataUrl],
            caption: t === 'story' ? '' : captionFinal,
            title: titulo,
            scheduledAt: draft.scheduledAt || null
          });
        }
      } catch (err) {
        console.error('Error en carga masiva:', draft.fileName, err);
        errors++;
      }
    }

    setBulkProgress('');
    setBusyAction('');
    if (errors === 0) setBulkDrafts([]);
    await cargarEstado();
    setFeedback({
      type: errors === 0 ? 'success' : 'error',
      message:
        errors === 0
          ? `✅ ¡Listo! Se agregaron ${done} publicaciones a tu Cola Automática.`
          : `Se procesaron ${done - errors} publicaciones y fallaron ${errors}.`
    });
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await leerImagenDesdeArchivo(file);
      setPhotoImg(img);
      setPhotoName(file.name);
      const titulo = inferirTituloDeArchivo(file.name);
      setStoryData((prev) => ({
        ...prev,
        badge: 'TRABAJO EN TALLER',
        titulo,
        cuerpo: 'Reparación cuidada, prueba completa y garantía real en Montec.'
      }));
      setCaption(construirCaptionTaller(titulo));
      if (visualStyle === 'carousel') setVisualStyle('clean');
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    }
  };

  const exportarImagenesBase64 = () => {
    const offscreen = document.createElement('canvas');
    if (visualStyle !== 'carousel') {
      renderCanvasDesign(offscreen, {
        format,
        visualStyle,
        storyData,
        photoImg,
        logoImg,
        overlayOpts: editorOverlay,
        layout: canvasLayout,
        forExport: true
      });
      return [offscreen.toDataURL('image/jpeg', 0.92)];
    }
    return carouselSlides.map((slide, idx) => {
      renderCanvasDesign(offscreen, {
        format: 'post',
        visualStyle: 'carousel',
        storyData,
        photoImg: null,
        carouselSlide: slide,
        slideIndex: idx,
        slideTotal: carouselSlides.length,
        logoImg,
        forExport: true
      });
      return offscreen.toDataURL('image/jpeg', 0.92);
    });
  };

  const handleDescargar = () => {
    const imgs = exportarImagenesBase64();
    const tipo = visualStyle === 'carousel' ? 'carrusel' : format;
    imgs.forEach((dataUrl, i) => {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `montec_${tipo}${imgs.length > 1 ? `_placa_${i + 1}` : ''}.jpg`;
      a.click();
    });
  };

  const handleEnviarEditor = async (publishNow) => {
    if (visualStyle === 'clean' && !photoImg) {
      setFeedback({ type: 'error', message: 'Subí una foto real primero para usar el estilo "Foto limpia".' });
      return;
    }
    const type = visualStyle === 'carousel' ? 'carousel' : format;
    const title = visualStyle === 'carousel' ? carouselSlides[0]?.titulo || 'Carrusel Montec' : storyData.titulo;
    const captionFinal = type === 'story' ? '' : type === 'carousel' ? carouselCaption : caption;

    if (publishNow) {
      const label = type === 'story' ? 'Historia' : type === 'carousel' ? `Carrusel (${carouselSlides.length} placas)` : 'Post';
      if (!window.confirm(`¿Publicar ahora este ${label} en @montec.arg?`)) return;
    }

    setBusyAction(publishNow ? 'publish' : 'enqueue');
    setFeedback(null);
    try {
      const imagesBase64 = exportarImagenesBase64();
      if (publishNow) {
        const res = await instagramAdminApi.publish({ type, imagesBase64, caption: captionFinal, title });
        setFeedback({ type: 'success', message: `🚀 ¡Publicado en @montec.arg! (Media ID: ${res.mediaId})` });
      } else if (editingQueueId) {
        await instagramAdminApi.updateQueuedItem(editingQueueId, {
          title,
          caption: captionFinal,
          scheduledAt: editorScheduledAt || null,
          imagesBase64
        });
        setEditingQueueId(null);
        setEditorScheduledAt('');
        setFeedback({
          type: 'success',
          message: `✅ Cambios guardados en la Cola Automática para "${title}".`
        });
      } else {
        await instagramAdminApi.enqueue({
          type,
          imagesBase64,
          caption: captionFinal,
          title,
          scheduledAt: editorScheduledAt || null
        });
        setFeedback({
          type: 'success',
          message: editorScheduledAt
            ? `📅 Programado para ${new Date(editorScheduledAt).toLocaleString('es-AR')}: "${title}".`
            : `📅 Agregado a la Cola Automática: "${title}".`
        });
        setEditorScheduledAt('');
      }
      await cargarEstado();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handlePublishQueued = async (item) => {
    if (!window.confirm(`¿Publicar ahora "${item.title}" en @montec.arg?`)) return;
    setBusyAction(`pub_${item.id}`);
    setFeedback(null);
    try {
      const res = await instagramAdminApi.publishQueuedNow(item.id);
      setFeedback({ type: 'success', message: `🚀 ¡Publicado "${item.title}"! (Media ID: ${res.mediaId})` });
      await cargarEstado();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
      await cargarEstado();
    } finally {
      setBusyAction('');
    }
  };

  const handleDeleteQueued = async (item) => {
    setBusyAction(`del_${item.id}`);
    try {
      await instagramAdminApi.removeFromQueue(item.id);
      await cargarEstado();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleGenerateAiImage = async () => {
    if (!aiPrompt.trim()) {
      setAiError('Describí qué imagen querés que genere la IA.');
      return;
    }
    setAiGenerating(true);
    setAiError('');
    try {
      const targetFormat = visualStyle === 'carousel' ? 'post' : format;
      const res = await instagramAdminApi.generateAiImage({
        prompt: aiPrompt.trim(),
        format: targetFormat
      });
      const img = await new Promise((resolve, reject) => {
        const imageObj = new Image();
        imageObj.onload = () => resolve(imageObj);
        imageObj.onerror = () => reject(new Error('No se pudo cargar la imagen generada.'));
        imageObj.src = res.imageBase64;
      });
      setPhotoImg(img);
      setPhotoName(`IA (${res.provider || 'generada'})`);
      if (visualStyle === 'carousel') setVisualStyle('clean');
      setStoryData((prev) => ({
        ...prev,
        badge: 'MONTEC MAR DEL PLATA',
        titulo: aiPrompt.trim().slice(0, 56)
      }));
      setAiModalOpen(false);
      setFeedback({
        type: 'success',
        message: '✨ ¡Imagen generada con IA! Ya la tenés en la vista previa lista para encolar o publicar.'
      });
    } catch (err) {
      setAiError(err.message || 'No se pudo generar la imagen.');
    } finally {
      setAiGenerating(false);
    }
  };

  const cardBg = isLight
    ? 'bg-white border-zinc-200 text-zinc-900'
    : 'bg-zinc-900/80 border-zinc-800 text-zinc-100';
  const inputCls = isLight
    ? 'w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-orange-500 focus:outline-none'
    : 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none';
  const labelCls = `block text-xs font-semibold uppercase tracking-wider mb-1.5 ${
    isLight ? 'text-zinc-600' : 'text-zinc-400'
  }`;

  const queue = status?.queue || [];
  const history = status?.history || [];
  const pendingPosts = queue.filter((q) => q.status === 'pending' && q.type !== 'story').length;
  const pendingStories = queue.filter((q) => q.status === 'pending' && q.type === 'story').length;
  const currentSlide = carouselSlides[activeSlideIdx] || {};
  const isPreviewStory = format === 'story' && visualStyle !== 'carousel';

  // Construcción del calendario mensual
  const calendarEventsMap = buildScheduledCalendarMap(queue, history, config);
  const calYear = calendarMonth.getFullYear();
  const calMonthIdx = calendarMonth.getMonth();
  const firstDayDow = new Date(calYear, calMonthIdx, 1).getDay(); // 0=Dom..6=Sáb
  const startOffset = firstDayDow === 0 ? 6 : firstDayDow - 1; // Lunes = 0
  const daysInMonth = new Date(calYear, calMonthIdx + 1, 0).getDate();
  const todayObj = new Date();
  const todayKey = `${todayObj.getFullYear()}-${String(todayObj.getMonth() + 1).padStart(2, '0')}-${String(
    todayObj.getDate()
  ).padStart(2, '0')}`;
  const calendarCells = [];
  for (let i = 0; i < startOffset; i++) calendarCells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${calYear}-${String(calMonthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    calendarCells.push({ day, key, events: calendarEventsMap[key] || [] });
  }

  return (
    <div className="space-y-6">
      {/* 1. HEADER DE ESTADO */}
      <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${cardBg}`}>
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500 via-pink-500 to-purple-600 flex items-center justify-center text-white shadow-lg">
            <Instagram className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold flex flex-wrap items-center gap-2">
              Instagram Studio · @montec.arg
              {status?.connected && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Conectado
                </span>
              )}
              {!loadingStatus && !status?.connected && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
                  <AlertCircle className="w-3.5 h-3.5" /> Sin conexión
                </span>
              )}
            </h2>
            <p className={`text-xs ${isLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
              {status?.connected
                ? `${status.profile?.followers_count ?? 0} seguidores · ${status.profile?.media_count ?? 0} publicaciones · ${pendingPosts} posts y ${pendingStories} historias en cola`
                : status?.error || 'Verificando conexión con Meta Graph API...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {status?.serverTimeAR && (
            <span className="text-xs text-zinc-400 hidden sm:inline">🕒 {status.serverTimeAR}</span>
          )}
          <button
            type="button"
            onClick={cargarEstado}
            disabled={loadingStatus}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              isLight
                ? 'border-zinc-300 hover:bg-zinc-100 text-zinc-700'
                : 'border-zinc-700 hover:bg-zinc-800 text-zinc-200'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* ALERTA */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* 2. AUTOPILOTO 24/7 + CARGA MASIVA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* AUTOPILOTO */}
        <div className={`lg:col-span-6 rounded-2xl border p-5 space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Power className={`w-4 h-4 ${config.enabled ? 'text-emerald-400' : 'text-zinc-400'}`} />
                Autopiloto 24/7 (Railway)
              </h3>
              <p className="text-xs text-zinc-400">
                Publica solo desde la cola en los horarios elegidos, aunque tu PC esté apagada.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction === 'config'}
              onClick={() => handleGuardarConfig(!config.enabled)}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition shrink-0 ${
                config.enabled
                  ? 'bg-emerald-500 hover:bg-emerald-600 text-zinc-950'
                  : 'bg-zinc-700 hover:bg-zinc-600 text-white'
              }`}
            >
              {config.enabled ? 'ACTIVO (ON)' : 'PAUSADO (OFF)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {/* Posts */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Posts / Carruseles</span>
              <div className="flex gap-1">
                {DIAS_SEMANA.map((d) => {
                  const on = config.postDays.includes(d.id);
                  return (
                    <button
                      key={`p_${d.id}`}
                      type="button"
                      onClick={() => toggleDay('postDays', d.id)}
                      className={`w-8 h-8 rounded-lg text-xs font-bold border transition ${
                        on
                          ? 'bg-orange-500 border-orange-500 text-zinc-950'
                          : 'border-zinc-700 text-zinc-400 hover:bg-zinc-800'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <input
                type="time"
                value={config.postTime}
                onChange={(e) => setConfig({ ...config, postTime: e.target.value })}
                className={inputCls}
              />
            </div>

            {/* Historias */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Historias</span>
              <div className="flex gap-1">
                {DIAS_SEMANA.map((d) => {
                  const on = config.storyDays.includes(d.id);
                  return (
                    <button
                      key={`s_${d.id}`}
                      type="button"
                      onClick={() => toggleDay('storyDays', d.id)}
                      className={`w-8 h-8 rounded-lg text-xs font-bold border transition ${
                        on
                          ? 'bg-pink-500 border-pink-500 text-white'
                          : 'border-zinc-700 text-zinc-400 hover:bg-zinc-800'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <input
                type="time"
                value={config.storyTime}
                onChange={(e) => setConfig({ ...config, storyTime: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction === 'config'}
            onClick={() => handleGuardarConfig()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-orange-500/40 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 text-xs font-bold transition"
          >
            <Save className="w-3.5 h-3.5" />
            {busyAction === 'config' ? 'Guardando...' : 'Guardar horarios'}
          </button>
        </div>

        {/* CARGA DE FOTOS CON OPCIONES PERSONALIZADAS Y FECHA/HORA */}
        <div className={`lg:col-span-6 rounded-2xl border p-5 space-y-4 ${cardBg}`}>
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <FolderUp className="w-4 h-4 text-orange-400" />
              Cargar fotos a la Cola (con opciones y fecha/hora)
            </h3>
            <p className="text-xs text-zinc-400">
              Elegí qué elementos querés sobre las imágenes, la fecha/hora de subida (opcional) y seleccioná tus fotos de <code>Montec-IG</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Enviar como</label>
              <select
                value={bulkTarget}
                onChange={(e) => setBulkTarget(e.target.value)}
                className={inputCls}
              >
                <option value="story">Solo Historia (1080×1920)</option>
                <option value="post">Solo Post Feed (1080×1350)</option>
                <option value="carousel">Carrusel Feed (2 a 10 fotos · 1080×1350)</option>
                <option value="both">Ambos (Post + Historia)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Fecha y hora de subida (opcional)</label>
              <input
                type="datetime-local"
                value={bulkOpts.scheduledAt}
                onChange={(e) => setBulkOpts({ ...bulkOpts, scheduledAt: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          {/* 4 CHECKBOXES SOBRE IMAGEN */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {[
              { key: 'showText', label: 'Agregar texto sobre imagen' },
              { key: 'showLogo', label: 'Agregar logo Montec' },
              { key: 'showAddress', label: 'Agregar dirección (943)' },
              { key: 'showWhatsapp', label: 'Agregar WhatsApp' }
            ].map((opt) => (
              <label
                key={opt.key}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer select-none transition ${
                  bulkOpts[opt.key]
                    ? 'border-orange-500/60 bg-orange-500/10 font-semibold'
                    : isLight
                    ? 'border-zinc-200 bg-zinc-50'
                    : 'border-zinc-800 bg-zinc-950/60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={bulkOpts[opt.key]}
                  onChange={(e) => setBulkOpts({ ...bulkOpts, [opt.key]: e.target.checked })}
                  className="accent-orange-500 w-4 h-4"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {bulkOpts.showText && (
            <div>
              <label className={labelCls}>Texto personalizado sobre la imagen</label>
              <input
                type="text"
                value={bulkOpts.customText}
                onChange={(e) => setBulkOpts({ ...bulkOpts, customText: e.target.value })}
                placeholder="Ej: Cambio de módulo en el día · Garantía real"
                className={inputCls}
              />
            </div>
          )}

          {(bulkTarget === 'post' || bulkTarget === 'both') && (
            <div>
              <label className={labelCls}>Descripción de la publicación de Feed (Caption)</label>
              <textarea
                rows={3}
                value={bulkOpts.customCaption}
                onChange={(e) => setBulkOpts({ ...bulkOpts, customCaption: e.target.value })}
                placeholder="Escribí la descripción que va debajo de la publicación en el Feed (si queda vacío usa el texto automático de Montec)..."
                className={inputCls}
              />
            </div>
          )}

          <input
            ref={bulkInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleBulkSelectFiles}
            className="hidden"
          />

          <button
            type="button"
            disabled={busyAction === 'bulk'}
            onClick={() => bulkInputRef.current?.click()}
            className="w-full py-3 px-4 rounded-xl border-2 border-dashed border-orange-500/50 hover:border-orange-400 bg-orange-500/10 hover:bg-orange-500/15 text-orange-400 font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {bulkTarget === 'carousel' ? <Layers className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
            {bulkTarget === 'carousel'
              ? 'Seleccionar fotos para el Carrusel (2 a 10)'
              : 'Seleccionar foto(s) para preparar'}
          </button>

          {/* BANDEJA DE FOTOS SELECCIONADAS (EDITABLES UNA POR UNA ANTES DE ENCOLAR) */}
          {bulkDrafts.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-zinc-800/40">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-orange-400">
                  {bulkTarget === 'carousel'
                    ? `Carrusel: ${bulkDrafts.length}/10 ${bulkDrafts.length === 1 ? 'foto' : 'fotos'} (podés reordenarlas)`
                    : `${bulkDrafts.length} ${bulkDrafts.length === 1 ? 'foto lista' : 'fotos listas'} para encolar`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setBulkDrafts([]);
                    setBulkCarouselTitle('');
                    setBulkCarouselCaption('');
                  }}
                  className="text-zinc-400 hover:text-rose-400 underline"
                >
                  Limpiar lista
                </button>
              </div>

              {bulkTarget === 'carousel' && (
                <div className="space-y-2">
                  {bulkDrafts.length < 2 && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500 font-medium">
                      Agregá al menos 1 foto más para formar un carrusel (mínimo 2, máximo 10).
                    </div>
                  )}
                  {bulkDrafts.length > 10 && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-medium">
                      Instagram permite hasta 10 fotos por carrusel. Quitá {bulkDrafts.length - 10} foto(s).
                    </div>
                  )}
                  <input
                    type="text"
                    value={bulkCarouselTitle}
                    onChange={(e) => setBulkCarouselTitle(e.target.value)}
                    placeholder="Título del carrusel (ej: Antes y después cambio de pantalla iPhone 13)"
                    className={inputCls}
                  />
                  <textarea
                    rows={3}
                    value={bulkCarouselCaption}
                    onChange={(e) => setBulkCarouselCaption(e.target.value)}
                    placeholder="Descripción / caption del carrusel para Instagram..."
                    className={inputCls}
                  />
                </div>
              )}

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {bulkDrafts.map((d, idx) => (
                  <div
                    key={d.id}
                    className={`p-2.5 rounded-xl border space-y-2 ${
                      isLight ? 'border-zinc-200 bg-zinc-50' : 'border-zinc-800 bg-zinc-950/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={d.previewSrc}
                        alt={d.fileName}
                        className="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {bulkTarget === 'carousel' && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-400 shrink-0">
                              Placa {idx + 1}
                            </span>
                          )}
                          <div className="text-xs font-bold truncate">{d.fileName}</div>
                        </div>
                        {bulkTarget !== 'carousel' && (
                          <input
                            type="datetime-local"
                            value={d.scheduledAt}
                            onChange={(e) => updateBulkDraft(d.id, 'scheduledAt', e.target.value)}
                            className={`mt-1 w-full rounded-lg border px-2 py-1 text-[11px] ${
                              isLight
                                ? 'border-zinc-300 bg-white text-zinc-900'
                                : 'border-zinc-700 bg-zinc-900 text-white'
                            }`}
                          />
                        )}
                      </div>
                      {bulkTarget === 'carousel' && (
                        <div className="flex flex-col gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveBulkDraft(idx, -1)}
                            className="p-1 rounded hover:bg-zinc-800/30 text-zinc-400 hover:text-orange-400 disabled:opacity-25"
                            title="Subir placa"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === bulkDrafts.length - 1}
                            onClick={() => moveBulkDraft(idx, 1)}
                            className="p-1 rounded hover:bg-zinc-800/30 text-zinc-400 hover:text-orange-400 disabled:opacity-25"
                            title="Bajar placa"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setBulkDrafts((prev) => prev.filter((x) => x.id !== d.id))}
                        className="p-1.5 text-zinc-400 hover:text-rose-400"
                        title="Quitar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {[
                        { k: 'showText', l: 'Texto' },
                        { k: 'showLogo', l: 'Logo' },
                        { k: 'showAddress', l: 'Dirección' },
                        { k: 'showWhatsapp', l: 'WhatsApp' }
                      ].map((opt) => (
                        <label key={opt.k} className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d[opt.k]}
                            onChange={(e) => updateBulkDraft(d.id, opt.k, e.target.checked)}
                            className="accent-orange-500"
                          />
                          <span>{opt.l}</span>
                        </label>
                      ))}
                    </div>

                    {d.showText && (
                      <input
                        type="text"
                        value={d.customText}
                        onChange={(e) => updateBulkDraft(d.id, 'customText', e.target.value)}
                        placeholder="Texto personalizado sobre esta foto..."
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                          isLight
                            ? 'border-zinc-300 bg-white text-zinc-900'
                            : 'border-zinc-700 bg-zinc-900 text-white'
                        }`}
                      />
                    )}

                    {(bulkTarget === 'post' || bulkTarget === 'both') && (
                      <textarea
                        rows={2}
                        value={d.caption || ''}
                        onChange={(e) => updateBulkDraft(d.id, 'caption', e.target.value)}
                        placeholder="Descripción del post de Feed (Caption)..."
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                          isLight
                            ? 'border-zinc-300 bg-white text-zinc-900'
                            : 'border-zinc-700 bg-zinc-900 text-white'
                        }`}
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    busyAction === 'bulk' ||
                    (bulkTarget === 'carousel' && (bulkDrafts.length < 2 || bulkDrafts.length > 10))
                  }
                  onClick={() => handleConfirmBulkEnqueue(false)}
                  className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                >
                  <CalendarPlus className="w-4 h-4" />
                  {busyAction === 'bulk'
                    ? bulkProgress || 'Subiendo a la cola...'
                    : bulkTarget === 'carousel'
                    ? `Agregar Carrusel (${bulkDrafts.length} fotos) a la Cola`
                    : `Confirmar y agregar ${bulkDrafts.length} a la Cola`}
                </button>

                {bulkTarget === 'carousel' && (
                  <button
                    type="button"
                    disabled={
                      busyAction === 'bulk' ||
                      !status?.connected ||
                      bulkDrafts.length < 2 ||
                      bulkDrafts.length > 10
                    }
                    onClick={() => handleConfirmBulkEnqueue(true)}
                    className="py-3 px-4 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-500 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <Send className="w-4 h-4" />
                    Publicar ya
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. CALENDARIO VISUAL DE PUBLICACIONES (CON HOVER) */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-orange-400" />
              Calendario de Publicaciones (apoyá el cursor sobre un día)
            </h3>
            <p className="text-xs text-zinc-400">
              Proyección automática según tu Cola ({pendingPosts} posts · {pendingStories} historias) y los horarios del Autopiloto.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCalendarMonth(new Date(calYear, calMonthIdx - 1, 1))}
              className={`p-1.5 rounded-lg border ${
                isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-zinc-700 hover:bg-zinc-800'
              }`}
              aria-label="Mes anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold min-w-[130px] text-center">
              {MESES_ES[calMonthIdx]} {calYear}
            </span>
            <button
              type="button"
              onClick={() => setCalendarMonth(new Date(calYear, calMonthIdx + 1, 1))}
              className={`p-1.5 rounded-lg border ${
                isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-zinc-700 hover:bg-zinc-800'
              }`}
              aria-label="Mes siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Leyenda */}
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> Post / Carrusel programado
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-pink-500" /> Historia programada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Ya publicado
          </span>
        </div>

        {/* Grilla del mes */}
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
            <div key={d} className="text-[11px] font-bold uppercase text-zinc-400 py-1">
              {d}
            </div>
          ))}

          {calendarCells.map((cell, idx) => {
            if (!cell) return <div key={`empty_${idx}`} className="h-16 rounded-xl" />;
            const isToday = cell.key === todayKey;
            const hasEvents = cell.events.length > 0;
            const isHovered = hoveredDayKey === cell.key;
            const colPos = idx % 7;
            const tooltipAlign =
              colPos <= 1 ? 'left-0' : colPos >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';

            return (
              <div
                key={cell.key}
                onMouseEnter={() => hasEvents && setHoveredDayKey(cell.key)}
                onMouseLeave={() => setHoveredDayKey((cur) => (cur === cell.key ? null : cur))}
                onClick={() => hasEvents && setHoveredDayKey((cur) => (cur === cell.key ? null : cell.key))}
                className={`relative h-16 sm:h-20 rounded-xl border p-1.5 flex flex-col justify-between text-left transition ${
                  hasEvents ? 'cursor-pointer' : ''
                } ${
                  isToday
                    ? 'border-orange-500 bg-orange-500/10'
                    : hasEvents
                    ? isLight
                      ? 'border-zinc-300 bg-zinc-50 hover:border-orange-400'
                      : 'border-zinc-700 bg-zinc-950/70 hover:border-orange-500/70'
                    : isLight
                    ? 'border-zinc-200/70 bg-white'
                    : 'border-zinc-800/70 bg-zinc-950/30'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold ${isToday ? 'text-orange-400' : ''}`}>
                    {cell.day}
                  </span>
                  {hasEvents && (
                    <span className="text-[10px] font-bold text-zinc-400">{cell.events.length}</span>
                  )}
                </div>

                {/* Indicadores dentro del día */}
                <div className="flex flex-wrap gap-1">
                  {cell.events.slice(0, 3).map((ev, ei) => (
                    <span
                      key={`${ev.id}_${ei}`}
                      className={`h-2 rounded-full ${
                        ev.calendarState === 'published'
                          ? 'w-2 bg-emerald-500'
                          : ev.type === 'story'
                          ? 'w-4 bg-pink-500'
                          : 'w-4 bg-orange-500'
                      }`}
                    />
                  ))}
                </div>

                {/* POPOVER FLOTANTE AL APOYAR EL CURSOR */}
                {hasEvents && isHovered && (
                  <div
                    className={`absolute z-50 bottom-full mb-2 w-72 rounded-2xl border p-3 shadow-2xl pointer-events-none ${tooltipAlign} ${
                      isLight
                        ? 'bg-white border-zinc-300 text-zinc-900'
                        : 'bg-zinc-950 border-zinc-700 text-zinc-100'
                    }`}
                  >
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-400 mb-2">
                      {cell.day} de {MESES_ES[calMonthIdx]} · {cell.events.length}{' '}
                      {cell.events.length === 1 ? 'publicación' : 'publicaciones'}
                    </div>
                    <div className="space-y-2">
                      {cell.events.map((ev, ei) => (
                        <div
                          key={`${ev.id}_tip_${ei}`}
                          className={`flex items-center gap-2.5 p-2 rounded-xl border ${
                            isLight ? 'border-zinc-200 bg-zinc-50' : 'border-zinc-800 bg-zinc-900/80'
                          }`}
                        >
                          {ev.previewUrl && (
                            <img
                              src={ev.previewUrl}
                              alt={ev.title}
                              className="w-10 h-12 object-cover rounded-lg border border-zinc-700 shrink-0 bg-black"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded uppercase ${
                                  ev.calendarState === 'published'
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : ev.type === 'story'
                                    ? 'bg-pink-500/20 text-pink-400'
                                    : 'bg-orange-500/20 text-orange-400'
                                }`}
                              >
                                {ev.type} · {ev.scheduledTime} hs
                              </span>
                            </div>
                            <div className="text-xs font-bold truncate mt-0.5">{ev.title}</div>
                            <div className="text-[10px] text-zinc-400">
                              {ev.calendarState === 'published' ? 'Publicado' : 'Programado (Autopiloto)'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. COLA AUTOMÁTICA (PENDIENTES) */}
      <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-orange-400" />
            Cola Automática ({queue.length} en espera)
          </h3>
          <span className="text-xs text-zinc-400">
            Se publican en orden de llegada cuando llega el horario del autopiloto.
          </span>
        </div>

        {queue.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {queue.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border overflow-hidden flex flex-col ${
                  item.status === 'failed'
                    ? 'border-rose-500/50 bg-rose-950/20'
                    : isLight
                    ? 'border-zinc-200 bg-zinc-50'
                    : 'border-zinc-800 bg-zinc-950/70'
                }`}
              >
                {item.previewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewModalItem(item);
                      setPreviewModalSlide(0);
                    }}
                    className="group relative w-full h-44 bg-black overflow-hidden block text-left"
                    title="Ver imagen completa"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/80 text-white text-xs font-bold border border-white/20">
                        <Eye className="w-3.5 h-3.5" /> Ver completa
                      </span>
                    </div>
                  </button>
                )}
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                          item.type === 'story'
                            ? 'bg-pink-500/20 text-pink-300'
                            : item.type === 'carousel'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-orange-500/20 text-orange-300'
                        }`}
                      >
                        {item.type} {item.slidesCount > 1 ? `(${item.slidesCount})` : ''}
                      </span>
                      {item.status === 'failed' && (
                        <span className="text-[10px] font-bold text-rose-400">ERROR</span>
                      )}
                    </div>
                    <p className="text-xs font-bold line-clamp-2">{item.title}</p>
                    {item.scheduledAt && (
                      <p className="text-[10px] font-semibold text-orange-400 mt-0.5">
                        📅 {new Date(item.scheduledAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })} hs
                      </p>
                    )}
                    {item.errorMessage && (
                      <p className="text-[10px] text-rose-400 mt-1 line-clamp-2">{item.errorMessage}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 pt-2">
                    <button
                      type="button"
                      disabled={busyAction !== ''}
                      onClick={() => handlePublishQueued(item)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-zinc-950 text-[11px] font-extrabold disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      {busyAction === `pub_${item.id}` ? 'Subiendo...' : 'Publicar ya'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueEditItem(item)}
                      className="p-1.5 rounded-lg border border-zinc-700 hover:bg-sky-500/20 hover:border-sky-500/40 text-zinc-400 hover:text-sky-400"
                      title="Editar publicación antes de subir"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewModalItem(item);
                        setPreviewModalSlide(0);
                      }}
                      className="p-1.5 rounded-lg border border-zinc-700 hover:bg-orange-500/20 hover:border-orange-500/40 text-zinc-400 hover:text-orange-400"
                      title="Ver vista previa completa"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== ''}
                      onClick={() => handleDeleteQueued(item)}
                      className="p-1.5 rounded-lg border border-zinc-700 hover:bg-rose-500/20 hover:border-rose-500/40 text-zinc-400 hover:text-rose-300"
                      title="Quitar de la cola"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-400 py-2">
            La cola está vacía. Usá <strong>“Seleccionar varias fotos y encolar”</strong> arriba o creá una pieza en el editor de abajo.
          </p>
        )}
      </div>

      {/* 4. EDITOR INDIVIDUAL + VISTA PREVIA EN VIVO */}
      <div ref={editorSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className={`lg:col-span-7 rounded-2xl border p-5 space-y-5 ${cardBg}`}>
          {editingQueueId && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-sky-300">
              <span>
                ✏️ <strong>Editando publicación en Cola:</strong> ajustá texto, posición o IA y guardá los cambios.
              </span>
              <button
                type="button"
                onClick={() => setEditingQueueId(null)}
                className="px-2.5 py-1 rounded-lg border border-sky-500/40 hover:bg-sky-500/20 font-bold"
              >
                Cancelar
              </button>
            </div>
          )}
          <div>
            <span className={labelCls}>Editor individual · Elegí estilo visual</span>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'clean', label: 'Foto limpia', sub: 'Solo logo Montec', icon: ImageIcon },
                { id: 'branded', label: 'Placa con título', sub: 'Con texto y CTA', icon: Sparkles },
                { id: 'carousel', label: 'Carrusel (5)', sub: '1080×1350', icon: Layers }
              ].map((opt) => {
                const Icon = opt.icon;
                const active = visualStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisualStyle(opt.id)}
                    className={`flex flex-col items-center justify-center gap-1 p-3 rounded-xl border text-center transition ${
                      active
                        ? 'bg-orange-500/15 border-orange-500 text-orange-400'
                        : isLight
                        ? 'border-zinc-200 hover:bg-zinc-50 text-zinc-700'
                        : 'border-zinc-800 hover:bg-zinc-800/60 text-zinc-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span className="text-[10px] opacity-70">{opt.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {visualStyle !== 'carousel' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFormat('story')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                  format === 'story'
                    ? 'bg-pink-500/20 border-pink-500 text-pink-300'
                    : 'border-zinc-700 text-zinc-400'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Historia (1080×1920)
              </button>
              <button
                type="button"
                onClick={() => setFormat('post')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                  format === 'post'
                    ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                    : 'border-zinc-700 text-zinc-400'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" /> Post Feed (1080×1350)
              </button>
            </div>
          )}

          {visualStyle !== 'carousel' ? (
            <>
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-zinc-950 font-bold text-xs transition"
                  >
                    <Upload className="w-4 h-4" />
                    {photoImg ? 'Cambiar foto' : 'Subir foto del taller'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiError('');
                      setAiModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-700 hover:to-pink-600 text-white font-bold text-xs shadow transition"
                  >
                    <Wand2 className="w-4 h-4" />
                    {photoImg ? 'IA: Modificar o Crear imagen' : 'Generar imagen con IA'}
                  </button>
                  {photoImg && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoImg(null);
                        setPhotoName('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-700 hover:bg-zinc-800 text-xs text-zinc-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Quitar ({photoName})
                    </button>
                  )}
                </div>

                {visualStyle === 'branded' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {PLANTILLAS_HISTORIA.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setPhotoImg(null);
                          setPhotoName('');
                          setStoryData({
                            badge: tpl.badge,
                            titulo: tpl.titulo,
                            cuerpo: tpl.cuerpo,
                            destacado: tpl.destacado,
                            cta: tpl.cta
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-800 hover:border-orange-500/60 bg-zinc-950 text-zinc-300"
                      >
                        <Sparkles className="w-3 h-3 text-orange-400" />
                        {tpl.nombre}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {photoImg && (
                <div className="space-y-2.5 pt-1">
                  <span className={labelCls}>Qué mostrar sobre la imagen (en vivo)</span>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { key: 'showText', label: 'Agregar texto sobre imagen' },
                      { key: 'showLogo', label: 'Agregar logo Montec' },
                      { key: 'showAddress', label: 'Agregar dirección (943)' },
                      { key: 'showWhatsapp', label: 'Agregar WhatsApp' }
                    ].map((opt) => (
                      <label
                        key={opt.key}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer select-none ${
                          editorOverlay[opt.key]
                            ? 'border-orange-500/60 bg-orange-500/10 font-semibold'
                            : isLight
                            ? 'border-zinc-200 bg-zinc-50'
                            : 'border-zinc-800 bg-zinc-950/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={editorOverlay[opt.key]}
                          onChange={(e) =>
                            setEditorOverlay((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                          }
                          className="accent-orange-500 w-4 h-4"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {(visualStyle === 'branded' || (photoImg && editorOverlay.showText)) && (
                <>
                  {!photoImg && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className={labelCls}>Etiqueta (Badge)</label>
                        <input
                          type="text"
                          value={storyData.badge}
                          onChange={(e) => setStoryData({ ...storyData, badge: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Llamado a la acción</label>
                        <input
                          type="text"
                          value={storyData.cta}
                          onChange={(e) => setStoryData({ ...storyData, cta: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  )}
                  <div>
                    <label className={labelCls}>Texto principal sobre la imagen</label>
                    <input
                      type="text"
                      value={storyData.titulo}
                      onChange={(e) => setStoryData({ ...storyData, titulo: e.target.value })}
                      placeholder="Escribí el texto que querés ver sobre la foto..."
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Bajada / subtítulo (opcional)</label>
                    <textarea
                      rows={2}
                      value={storyData.cuerpo}
                      onChange={(e) => setStoryData({ ...storyData, cuerpo: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </>
              )}

              {format === 'post' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Descripción del post (Caption)
                    </label>
                    <button
                      type="button"
                      disabled={writingAiCaption}
                      onClick={() => handleWriteAiCaption('post')}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-400 hover:text-purple-300 disabled:opacity-50"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${writingAiCaption ? 'animate-spin' : ''}`} />
                      {writingAiCaption ? 'Redactando...' : 'Redactar caption con IA'}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    className={inputCls}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {PLANTILLAS_CARRUSEL.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setCarouselSlides(tpl.slides.map((s) => ({ ...s })));
                      setCarouselCaption(tpl.caption);
                      setActiveSlideIdx(0);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-zinc-800 hover:border-orange-500/60 bg-zinc-950 text-zinc-300"
                  >
                    <Layers className="w-3.5 h-3.5 text-orange-400" />
                    {tpl.nombre}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2">
                <button
                  type="button"
                  onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                  disabled={activeSlideIdx === 0}
                  className="p-1.5 rounded-lg hover:bg-zinc-800 disabled:opacity-30"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-orange-400">
                  Placa {activeSlideIdx + 1} de {carouselSlides.length} ({currentSlide.tipo})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSlideIdx((i) => Math.min(carouselSlides.length - 1, i + 1))}
                  disabled={activeSlideIdx === carouselSlides.length - 1}
                  className="p-1.5 rounded-lg hover:bg-zinc-800 disabled:opacity-30"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className={labelCls}>Título placa {activeSlideIdx + 1}</label>
                  <input
                    type="text"
                    value={currentSlide.titulo || ''}
                    onChange={(e) =>
                      setCarouselSlides((prev) =>
                        prev.map((s, i) => (i === activeSlideIdx ? { ...s, titulo: e.target.value } : s))
                      )
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {currentSlide.tipo === 'portada' ? 'Subtítulo' : 'Texto explicativo'}
                  </label>
                  <textarea
                    rows={3}
                    value={currentSlide.tipo === 'portada' ? currentSlide.subtitulo || '' : currentSlide.texto || ''}
                    onChange={(e) => {
                      const field = currentSlide.tipo === 'portada' ? 'subtitulo' : 'texto';
                      setCarouselSlides((prev) =>
                        prev.map((s, i) => (i === activeSlideIdx ? { ...s, [field]: e.target.value } : s))
                      );
                    }}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Caption del carrusel</label>
                  <textarea
                    rows={3}
                    value={carouselCaption}
                    onChange={(e) => setCarouselCaption(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
            </>
          )}

          {/* FECHA Y HORA EXACTA DE SUBIDA (OPCIONAL) */}
          <div className="pt-2 border-t border-zinc-800/40">
            <label className={labelCls}>Fecha y hora exacta de subida (opcional — vacío usa el Autopiloto)</label>
            <input
              type="datetime-local"
              value={editorScheduledAt}
              onChange={(e) => setEditorScheduledAt(e.target.value)}
              className={inputCls}
            />
          </div>

          {/* BOTONES */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-zinc-800/70">
            <button
              type="button"
              onClick={() => handleEnviarEditor(false)}
              disabled={busyAction !== ''}
              className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-50 text-zinc-950 font-extrabold text-xs sm:text-sm shadow-lg transition"
            >
              <CalendarPlus className="w-4 h-4" />
              {busyAction === 'enqueue'
                ? 'Guardando...'
                : editingQueueId
                ? 'Guardar cambios en la Cola'
                : 'Agregar a la Cola Automática'}
            </button>

            <button
              type="button"
              onClick={() => handleEnviarEditor(true)}
              disabled={busyAction !== '' || !status?.connected}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 font-bold text-xs transition"
            >
              <Send className="w-4 h-4" />
              {busyAction === 'publish' ? 'Publicando...' : 'Publicar ya'}
            </button>

            <button
              type="button"
              onClick={handleDescargar}
              className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-zinc-700 hover:bg-zinc-800 text-zinc-200 text-xs font-bold transition"
            >
              <Download className="w-4 h-4" />
              JPG
            </button>
          </div>
        </div>

        {/* VISTA PREVIA */}
        <div className={`lg:col-span-5 rounded-2xl border p-5 flex flex-col items-center gap-4 ${cardBg}`}>
          <div className="w-full flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-orange-400">
              Vista previa ({isPreviewStory ? '1080×1920' : '1080×1350'})
            </span>
            {photoImg && visualStyle !== 'carousel' ? (
              <button
                type="button"
                onClick={() => setCanvasLayout(getDefaultCanvasLayout(isPreviewStory))}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-400 hover:text-orange-400"
                title="Centrar y resetear posiciones"
              >
                <RotateCcw className="w-3 h-3" /> Resetear
              </button>
            ) : (
              visualStyle === 'carousel' && (
                <span className="text-xs text-zinc-400">
                  Placa {activeSlideIdx + 1} / {carouselSlides.length}
                </span>
              )
            )}
          </div>

          {photoImg && visualStyle !== 'carousel' && (
            <div className="w-full text-[11px] text-center text-zinc-400 flex items-center justify-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-orange-400" />
              <span>Arrastrá el texto, el logo o la barra directo sobre la imagen</span>
            </div>
          )}

          <div
            className="w-full flex justify-center rounded-2xl overflow-hidden border border-zinc-800 bg-black shadow-2xl"
            style={{ maxWidth: isPreviewStory ? '300px' : '380px' }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
              className={`w-full h-auto block select-none touch-none ${
                photoImg && visualStyle !== 'carousel' ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            />
          </div>

          {/* CONTROLES RÁPIDOS DE ESTILO VISUAL SOBRE FOTO */}
          {photoImg && visualStyle !== 'carousel' && (
            <div className="w-full space-y-2.5 pt-1 text-xs border-t border-zinc-800/60">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] font-bold uppercase text-zinc-400">
                    Tamaño texto ({canvasLayout.fontSize}px)
                  </span>
                  <input
                    type="range"
                    min={34}
                    max={92}
                    value={canvasLayout.fontSize}
                    onChange={(e) => setCanvasLayout((p) => ({ ...p, fontSize: Number(e.target.value) }))}
                    className="w-full accent-orange-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-bold uppercase text-zinc-400">
                    Oscurecer foto ({Math.round(canvasLayout.darkenBg * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={70}
                    value={Math.round(canvasLayout.darkenBg * 100)}
                    onChange={(e) => setCanvasLayout((p) => ({ ...p, darkenBg: Number(e.target.value) / 100 }))}
                    className="w-full accent-orange-500"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-zinc-400">Color:</span>
                  {['#FFFFFF', '#FF8533', '#FACC15', '#111111'].map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setCanvasLayout((p) => ({ ...p, textColor: col }))}
                      className={`w-5 h-5 rounded-full border-2 ${
                        canvasLayout.textColor === col ? 'border-orange-500 scale-110' : 'border-zinc-600'
                      }`}
                      style={{ backgroundColor: col }}
                      aria-label={`Color ${col}`}
                    />
                  ))}
                </div>

                {isPreviewStory && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canvasLayout.showSafeZones}
                      onChange={(e) => setCanvasLayout((p) => ({ ...p, showSafeZones: e.target.checked }))}
                      className="accent-orange-500"
                    />
                    <span>Guías IG</span>
                  </label>
                )}
              </div>
            </div>
          )}

          {visualStyle === 'carousel' && (
            <div className="flex items-center gap-2">
              {carouselSlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === activeSlideIdx ? 'w-8 bg-orange-500' : 'w-2.5 bg-zinc-600'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 5. HISTORIAL + ÚLTIMOS POSTEOS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Clock className="w-4 h-4 text-orange-400" />
            Historial publicado desde Montec Taller
          </h3>
          {status?.history?.length > 0 ? (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {status.history.map((item) => (
                <div
                  key={`${item.id}-${item.publishedAt}`}
                  className="flex items-center gap-3 p-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60"
                >
                  {item.previewUrl && (
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      className="w-11 h-14 object-cover rounded-lg border border-zinc-700 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{item.title}</div>
                    <div className="text-[11px] text-zinc-400">
                      {item.type.toUpperCase()} · {new Date(item.publishedAt).toLocaleString('es-AR')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">Todavía no hay envíos registrados desde este panel.</p>
          )}
        </div>

        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Instagram className="w-4 h-4 text-pink-400" />
            Últimos posteos en @montec.arg
          </h3>
          {status?.recentMedia?.length > 0 ? (
            <div className="grid grid-cols-3 gap-2.5">
              {status.recentMedia.map((m) => (
                <a
                  key={m.id}
                  href={m.permalink}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative aspect-square rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950"
                >
                  {(m.thumbnail_url || m.media_url) && (
                    <img
                      src={m.thumbnail_url || m.media_url}
                      alt={m.caption?.slice(0, 40) || 'Post Montec'}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                  )}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                    <ExternalLink className="w-4 h-4 text-white" />
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">No se encontraron publicaciones recientes.</p>
          )}
        </div>
      </div>

      {/* MODAL DE VISTA PREVIA COMPLETA (COLA / HISTORIAL) */}
      {previewModalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setPreviewModalItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-xl rounded-2xl border p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto ${
              isLight ? 'bg-white border-zinc-200 text-zinc-900' : 'bg-zinc-900 border-zinc-700 text-zinc-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                      previewModalItem.type === 'story'
                        ? 'bg-pink-500/20 text-pink-400'
                        : previewModalItem.type === 'carousel'
                        ? 'bg-sky-500/20 text-sky-400'
                        : 'bg-orange-500/20 text-orange-400'
                    }`}
                  >
                    {previewModalItem.type}
                  </span>
                  {previewModalItem.scheduledAt && (
                    <span className="text-xs font-semibold text-orange-400">
                      📅{' '}
                      {new Date(previewModalItem.scheduledAt).toLocaleString('es-AR', {
                        dateStyle: 'short',
                        timeStyle: 'short'
                      })}{' '}
                      hs
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-extrabold mt-1">{previewModalItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalItem(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-800/40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Imagen completa sin recorte */}
            {(() => {
              const urls =
                previewModalItem.imageUrls?.length > 0
                  ? previewModalItem.imageUrls
                  : previewModalItem.previewUrl
                  ? [previewModalItem.previewUrl]
                  : [];
              const currentUrl = urls[previewModalSlide] || urls[0];
              return (
                <div className="space-y-2">
                  <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center">
                    {currentUrl && (
                      <img
                        src={currentUrl}
                        alt={previewModalItem.title}
                        className="max-h-[62vh] w-auto object-contain mx-auto"
                      />
                    )}
                    {urls.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewModalSlide((i) => Math.max(0, i - 1))}
                          disabled={previewModalSlide === 0}
                          className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/70 text-white disabled:opacity-30"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewModalSlide((i) => Math.min(urls.length - 1, i + 1))}
                          disabled={previewModalSlide === urls.length - 1}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/70 text-white disabled:opacity-30"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                  {urls.length > 1 && (
                    <div className="text-center text-xs text-zinc-400">
                      Placa {previewModalSlide + 1} de {urls.length}
                    </div>
                  )}
                </div>
              );
            })()}

            {previewModalItem.caption && (
              <div
                className={`rounded-xl border p-3 text-xs whitespace-pre-wrap ${
                  isLight ? 'border-zinc-200 bg-zinc-50 text-zinc-800' : 'border-zinc-800 bg-zinc-950 text-zinc-300'
                }`}
              >
                {previewModalItem.caption}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {previewModalItem.status !== 'published' && (
                <button
                  type="button"
                  disabled={busyAction !== ''}
                  onClick={async () => {
                    const target = previewModalItem;
                    setPreviewModalItem(null);
                    await handlePublishQueued(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-zinc-950 text-xs font-extrabold"
                >
                  <Play className="w-3.5 h-3.5" /> Publicar ya
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewModalItem(null)}
                className="px-4 py-2 rounded-xl border border-zinc-700 text-xs font-bold hover:bg-zinc-800/40"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EDICIÓN DE ÍTEM EN COLA */}
      <InstagramQueueEditModal
        item={queueEditItem}
        onClose={() => setQueueEditItem(null)}
        isLight={isLight}
        onSaved={cargarEstado}
        onReopenInCanvasEditor={handleReopenQueuedInEditor}
      />

      {/* MODAL UNIFICADO DE IA: CREAR DESDE CERO O MODIFICAR FOTO REAL */}
      <InstagramAiModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        isLight={isLight}
        format={visualStyle === 'carousel' ? 'post' : format}
        currentPhotoImg={photoImg}
        onImageReady={({ img, provider, prompt: usedPrompt, mode: aiMode }) => {
          setPhotoImg(img);
          setPhotoName(`IA ${aiMode === 'edit' ? 'editada' : 'generada'} (${provider})`);
          if (visualStyle === 'carousel') setVisualStyle('clean');
          if (aiMode === 'create' && !storyData.titulo) {
            setStoryData((prev) => ({
              ...prev,
              badge: 'MONTEC MAR DEL PLATA',
              titulo: usedPrompt.slice(0, 56)
            }));
          }
          setFeedback({
            type: 'success',
            message:
              aiMode === 'edit'
                ? '🎨 ¡Foto modificada con IA! Ya la tenés en la vista previa para mover textos/logo y guardar.'
                : '✨ ¡Imagen generada con IA! Ya la tenés en la vista previa lista para encolar o publicar.'
          });
        }}
      />
    </div>
  );
}
