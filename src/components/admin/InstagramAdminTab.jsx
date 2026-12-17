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
  Trash2,
  Sparkles,
  ExternalLink,
  Clock
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { instagramAdminApi } from '../../services/instagramAdminApi';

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

  // Glow naranja superior derecho
  const glow1 = ctx.createRadialGradient(width * 0.86, height * 0.12, 10, width * 0.86, height * 0.12, width * 0.55);
  glow1.addColorStop(0, 'rgba(255, 102, 0, 0.24)');
  glow1.addColorStop(1, 'rgba(255, 102, 0, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  // Glow inferior izquierdo
  const glow2 = ctx.createRadialGradient(width * 0.12, height * 0.88, 10, width * 0.12, height * 0.88, width * 0.45);
  glow2.addColorStop(0, 'rgba(255, 133, 51, 0.12)');
  glow2.addColorStop(1, 'rgba(255, 133, 51, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Grilla técnica sutil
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

function drawBrandHeader(ctx, logoImg, x, y, subtitulo = MARCA.handle) {
  const size = 64;
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, 16);
  ctx.clip();
  if (logoImg) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, size, size);
    drawCoverImage(ctx, logoImg, size, size); // draw at 0,0 via translate
  }
  ctx.restore();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, 16);
    ctx.clip();
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, size, size);
    ctx.drawImage(logoImg, x, y, size, size);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.5)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x, y, size, size, 16);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FF6600';
    drawRoundedRect(ctx, x, y, size, size, 16);
    ctx.fill();
    ctx.fillStyle = '#111111';
    ctx.font = '900 34px "Segoe UI", sans-serif';
    ctx.fillText('M', x + 16, y + 44);
  }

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
  ctx.fillStyle = 'rgba(255, 102, 0, 0.15)';
  drawRoundedRect(ctx, x, y, tw + padX * 2, h, 25);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 102, 0, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FF8533';
  ctx.fillText(label, x + padX, y + 33);
  return h;
}

function renderCanvasDesign(canvas, { mode, storyData, photoImg, carouselSlide, slideIndex, slideTotal, logoImg }) {
  const isStory = mode === 'story';
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1) Modo con foto real del taller (para Story o Post)
  if ((mode === 'story' || mode === 'post') && photoImg) {
    drawCoverImage(ctx, photoImg, width, height);

    // Gradiente de legibilidad
    const overlay = ctx.createLinearGradient(0, 0, 0, height);
    overlay.addColorStop(0, 'rgba(17, 17, 17, 0.80)');
    overlay.addColorStop(0.28, 'rgba(17, 17, 17, 0.14)');
    overlay.addColorStop(0.55, 'rgba(17, 17, 17, 0.28)');
    overlay.addColorStop(1, 'rgba(17, 17, 17, 0.95)');
    ctx.fillStyle = overlay;
    ctx.fillRect(0, 0, width, height);

    const topY = isStory ? 170 : 64;
    const bottomPad = isStory ? 190 : 64;
    drawBrandHeader(ctx, logoImg, 68, topY, MARCA.handle);

    // Bloque inferior de texto
    const maxW = width - 136;
    ctx.font = `900 ${isStory ? 66 : 58}px "Segoe UI", sans-serif`;
    const titleLines = wrapTextLines(ctx, storyData.titulo, maxW);

    ctx.font = `500 ${isStory ? 34 : 30}px "Segoe UI", sans-serif`;
    const bodyLines = wrapTextLines(ctx, storyData.cuerpo, maxW);

    const footerBarH = 74;
    const footerY = height - bottomPad - footerBarH;
    const bodyLineH = isStory ? 46 : 42;
    const bodyStartY = footerY - 36 - bodyLines.length * bodyLineH;
    const titleLineH = isStory ? 74 : 66;
    const titleStartY = bodyStartY - 26 - titleLines.length * titleLineH;
    const pillY = titleStartY - 72;

    drawPill(ctx, storyData.badge || 'TRABAJO EN TALLER', 68, pillY);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${isStory ? 66 : 58}px "Segoe UI", sans-serif`;
    titleLines.forEach((line, i) => {
      ctx.fillText(line, 68, titleStartY + (i + 1) * titleLineH - 12);
    });

    ctx.fillStyle = '#E5E7EB';
    ctx.font = `500 ${isStory ? 34 : 30}px "Segoe UI", sans-serif`;
    bodyLines.forEach((line, i) => {
      ctx.fillText(line, 68, bodyStartY + (i + 1) * bodyLineH - 8);
    });

    // Barra inferior contacto
    ctx.fillStyle = 'rgba(17, 17, 17, 0.88)';
    drawRoundedRect(ctx, 68, footerY, maxW, footerBarH, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 24px "Segoe UI", sans-serif';
    ctx.fillText(`📍 ${MARCA.direccion}`, 94, footerY + 46);

    ctx.fillStyle = '#FF8533';
    ctx.font = '800 25px "Segoe UI", sans-serif';
    const waText = `WA ${MARCA.telefono}`;
    const waW = ctx.measureText(waText).width;
    ctx.fillText(waText, 68 + maxW - waW - 26, footerY + 46);
    return;
  }

  // 2) Fondo base Montec oscuro + naranja
  drawBaseBackground(ctx, width, height);

  if (mode === 'story' || mode === 'post') {
    const padX = 76;
    const maxW = width - padX * 2;
    const topY = isStory ? 180 : 72;
    drawBrandHeader(ctx, logoImg, padX, topY, MARCA.subtitulo);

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

    // Tarjeta de cuerpo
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

    // Botón CTA inferior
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
    const sfW = ctx.measureText(subFooter).width;
    ctx.fillText(subFooter, (width - sfW) / 2, btnY + 136);
    return;
  }

  // 3) Modo Carrusel (1080x1350)
  const slide = carouselSlide || {};
  const padX = 72;
  const maxW = width - padX * 2;
  drawBrandHeader(ctx, logoImg, padX, 72, MARCA.handle);

  // Dots de progreso arriba a la derecha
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
    const lines = wrapTextLines(ctx, slide.titulo, maxW);
    lines.forEach((line) => {
      ctx.fillText(line, padX, y + 62);
      y += 80;
    });
    y += 28;

    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 34px "Segoe UI", sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitulo, maxW * 0.94);
    subLines.forEach((line) => {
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
    const lines = wrapTextLines(ctx, slide.titulo, maxW - 104);
    lines.forEach((line) => {
      ctx.fillText(line, padX + 52, y + 54);
      y += 68;
    });
    y += 22;

    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 32px "Segoe UI", sans-serif';
    const tLines = wrapTextLines(ctx, slide.texto, maxW - 104);
    tLines.forEach((line) => {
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
    const actW = ctx.measureText(act).width;
    ctx.fillText(act, padX + (maxW - actW) / 2, btnY + 54);

    ctx.fillStyle = '#A3A3A3';
    ctx.font = '500 23px "Segoe UI", sans-serif';
    const loc = `${MARCA.direccion} · ${MARCA.horarios}`;
    const locW = ctx.measureText(loc).width;
    ctx.fillText(loc, padX + (maxW - locW) / 2, btnY + 132);
  } else {
    let y = 360;
    ctx.fillStyle = 'rgba(255, 102, 0, 0.25)';
    ctx.font = '900 116px "Segoe UI", sans-serif';
    ctx.fillText(slide.numero || `0${slideIndex}`, padX, y + 84);
    y += 108;

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px "Segoe UI", sans-serif';
    const lines = wrapTextLines(ctx, slide.titulo, maxW);
    lines.forEach((line) => {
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
    tLines.forEach((line, i) => {
      ctx.fillText(line, padX + 44, y + 68 + i * 50);
    });
  }

  // Footer carrusel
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
  const waW = ctx.measureText(wa).width;
  ctx.fillText(wa, width - padX - waW, fY + 10);
}

export default function InstagramAdminTab() {
  const { panelTheme } = useData();
  const isLight = panelTheme === 'light';

  const [status, setStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Modo: 'story' | 'post' | 'carousel'
  const [mode, setMode] = useState('story');
  const [storyData, setStoryData] = useState({
    badge: PLANTILLAS_HISTORIA[0].badge,
    titulo: PLANTILLAS_HISTORIA[0].titulo,
    cuerpo: PLANTILLAS_HISTORIA[0].cuerpo,
    destacado: PLANTILLAS_HISTORIA[0].destacado,
    cta: PLANTILLAS_HISTORIA[0].cta
  });
  const [caption, setCaption] = useState(
    'Otro trabajo realizado en nuestro taller en Mar del Plata.\n\nSi necesitás reparar tu celular, notebook o PC, escribinos por WhatsApp al 223 544-4991.\n\nMontes Carballo 943 (a metros del ex Sobremonte).\n\n#MarDelPlata #ServicioTecnicoMDP #ReparacionCelulares'
  );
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

  const cargarEstado = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await instagramAdminApi.getStatus();
      setStatus(res);
    } catch (err) {
      setStatus({ connected: false, error: err.message });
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

  // Redibujar vista previa en tiempo real
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderCanvasDesign(canvas, {
      mode,
      storyData,
      photoImg,
      carouselSlide: carouselSlides[activeSlideIdx],
      slideIndex: activeSlideIdx,
      slideTotal: carouselSlides.length,
      logoImg
    });
  }, [mode, storyData, photoImg, carouselSlides, activeSlideIdx, logoImg]);

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setPhotoImg(img);
        setPhotoName(file.name);
        const cleanBase = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const isGeneric = /^(whatsapp image|img|pxl|dsc|screenshot|captura)/i.test(cleanBase);
        if (cleanBase && !isGeneric) {
          const niceTitle = cleanBase.charAt(0).toUpperCase() + cleanBase.slice(1);
          setStoryData((prev) => ({
            ...prev,
            badge: 'TRABAJO EN TALLER',
            titulo: niceTitle,
            cuerpo: 'Reparación cuidada, prueba completa y garantía real en Montec.'
          }));
          setCaption(
            `${niceTitle}.\n\nOtro equipo que sale funcionando de nuestro taller en zona Constitución.\n\nConsultanos por WhatsApp al 223 544-4991 o presupuestá en www.montec.ar.\nMontes Carballo 943, Mar del Plata.\n\n#MarDelPlata #ServicioTecnicoMDP #ReparacionCelulares`
          );
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const aplicarPlantillaHistoria = (tpl) => {
    setPhotoImg(null);
    setPhotoName('');
    setStoryData({
      badge: tpl.badge,
      titulo: tpl.titulo,
      cuerpo: tpl.cuerpo,
      destacado: tpl.destacado,
      cta: tpl.cta
    });
  };

  const aplicarPlantillaCarrusel = (tpl) => {
    setCarouselSlides(tpl.slides.map((s) => ({ ...s })));
    setCarouselCaption(tpl.caption);
    setActiveSlideIdx(0);
  };

  const updateActiveSlide = (field, value) => {
    setCarouselSlides((prev) =>
      prev.map((slide, idx) => (idx === activeSlideIdx ? { ...slide, [field]: value } : slide))
    );
  };

  const exportarImagenesBase64 = () => {
    if (mode !== 'carousel') {
      return [canvasRef.current.toDataURL('image/png')];
    }
    const offscreen = document.createElement('canvas');
    return carouselSlides.map((slide, idx) => {
      renderCanvasDesign(offscreen, {
        mode: 'carousel',
        storyData,
        photoImg: null,
        carouselSlide: slide,
        slideIndex: idx,
        slideTotal: carouselSlides.length,
        logoImg
      });
      return offscreen.toDataURL('image/png');
    });
  };

  const handleDescargar = () => {
    const imgs = exportarImagenesBase64();
    imgs.forEach((dataUrl, i) => {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `montec_${mode}${imgs.length > 1 ? `_placa_${i + 1}` : ''}.png`;
      a.click();
    });
  };

  const handlePublicar = async () => {
    const tipoLabel =
      mode === 'story' ? 'Historia' : mode === 'carousel' ? `Carrusel (${carouselSlides.length} placas)` : 'Post de Feed';
    if (!window.confirm(`¿Publicar ahora este ${tipoLabel} en @montec.arg?`)) return;

    setPublishing(true);
    setFeedback(null);
    try {
      const imagesBase64 = exportarImagenesBase64();
      const tituloRegistro =
        mode === 'carousel' ? carouselSlides[0]?.titulo || 'Carrusel Montec' : storyData.titulo;
      const captionFinal = mode === 'story' ? '' : mode === 'carousel' ? carouselCaption : caption;

      const res = await instagramAdminApi.publish({
        type: mode,
        imagesBase64,
        caption: captionFinal,
        title: tituloRegistro
      });

      setFeedback({
        type: 'success',
        message: `¡Publicado en @montec.arg! (Media ID: ${res.mediaId})`
      });
      await cargarEstado();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Error al publicar en Instagram.'
      });
    } finally {
      setPublishing(false);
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

  const currentSlide = carouselSlides[activeSlideIdx] || {};

  return (
    <div className="space-y-6">
      {/* HEADER + ESTADO DE CONEXIÓN */}
      <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${cardBg}`}>
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500 via-pink-500 to-purple-600 flex items-center justify-center text-white shadow-lg">
            <Instagram className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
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
                ? `${status.profile?.name || 'MONTEC'} · ${status.profile?.followers_count ?? 0} seguidores · ${status.profile?.media_count ?? 0} publicaciones`
                : status?.error || 'Verificando conexión con Meta Graph API...'}
            </p>
          </div>
        </div>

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
          Actualizar estado
        </button>
      </div>

      {/* ALERTA DE RESULTADO */}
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

      {/* EDITOR + VISTA PREVIA EN VIVO */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* COLUMNA IZQUIERDA: CONTROLES Y EDITOR */}
        <div className={`lg:col-span-7 rounded-2xl border p-5 space-y-5 ${cardBg}`}>
          {/* SELECTOR DE FORMATO */}
          <div>
            <span className={labelCls}>1. Elegí el formato a publicar</span>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'story', label: 'Historia', sub: '1080×1920', icon: Smartphone },
                { id: 'post', label: 'Post / Foto', sub: '1080×1350', icon: ImageIcon },
                { id: 'carousel', label: 'Carrusel (5)', sub: '1080×1350', icon: Layers }
              ].map((opt) => {
                const Icon = opt.icon;
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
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

          {/* SUBIR FOTO DEL TALLER O PLANTILLAS RÁPIDAS */}
          {mode !== 'carousel' ? (
            <>
              <div className="space-y-2.5">
                <span className={labelCls}>2. Foto del taller (opcional) o plantilla rápida</span>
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
                    {photoImg ? 'Cambiar foto del taller' : 'Subir foto del taller'}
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
                      <Trash2 className="w-3.5 h-3.5" /> Quitar foto ({photoName})
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {PLANTILLAS_HISTORIA.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => aplicarPlantillaHistoria(tpl)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border transition ${
                        isLight
                          ? 'border-zinc-200 hover:border-orange-400 bg-zinc-50 text-zinc-700'
                          : 'border-zinc-800 hover:border-orange-500/60 bg-zinc-950 text-zinc-300'
                      }`}
                    >
                      <Sparkles className="w-3 h-3 text-orange-400" />
                      {tpl.nombre}
                    </button>
                  ))}
                </div>
              </div>

              {/* CAMPOS EDITABLES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelCls}>Etiqueta superior (Badge)</label>
                  <input
                    type="text"
                    value={storyData.badge}
                    onChange={(e) => setStoryData({ ...storyData, badge: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Botón / Llamado a la acción</label>
                  <input
                    type="text"
                    value={storyData.cta}
                    onChange={(e) => setStoryData({ ...storyData, cta: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Título principal en la placa</label>
                <input
                  type="text"
                  value={storyData.titulo}
                  onChange={(e) => setStoryData({ ...storyData, titulo: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Texto / Bajada en la placa</label>
                <textarea
                  rows={2}
                  value={storyData.cuerpo}
                  onChange={(e) => setStoryData({ ...storyData, cuerpo: e.target.value })}
                  className={inputCls}
                />
              </div>

              {!photoImg && (
                <div>
                  <label className={labelCls}>Dato destacado (ubicación / horario)</label>
                  <input
                    type="text"
                    value={storyData.destacado}
                    onChange={(e) => setStoryData({ ...storyData, destacado: e.target.value })}
                    className={inputCls}
                  />
                </div>
              )}

              {mode === 'post' && (
                <div>
                  <label className={labelCls}>Descripción del post (Caption)</label>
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
              {/* PLANTILLAS DE CARRUSEL */}
              <div className="space-y-2">
                <span className={labelCls}>2. Elegí un carrusel listo para editar</span>
                <div className="flex flex-wrap gap-1.5">
                  {PLANTILLAS_CARRUSEL.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => aplicarPlantillaCarrusel(tpl)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border transition ${
                        isLight
                          ? 'border-zinc-200 hover:border-orange-400 bg-zinc-50 text-zinc-700'
                          : 'border-zinc-800 hover:border-orange-500/60 bg-zinc-950 text-zinc-300'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 text-orange-400" />
                      {tpl.nombre}
                    </button>
                  ))}
                </div>
              </div>

              {/* NAVEGADOR DE PLACAS */}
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
                  Editando placa {activeSlideIdx + 1} de {carouselSlides.length} ({currentSlide.tipo})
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
                {(currentSlide.tipo === 'portada' || currentSlide.tipo === 'cta') && (
                  <div>
                    <label className={labelCls}>Etiqueta (Badge)</label>
                    <input
                      type="text"
                      value={currentSlide.badge || ''}
                      onChange={(e) => updateActiveSlide('badge', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                )}

                <div>
                  <label className={labelCls}>Título de la placa {activeSlideIdx + 1}</label>
                  <input
                    type="text"
                    value={currentSlide.titulo || ''}
                    onChange={(e) => updateActiveSlide('titulo', e.target.value)}
                    className={inputCls}
                  />
                </div>

                {currentSlide.tipo === 'portada' ? (
                  <div>
                    <label className={labelCls}>Subtítulo</label>
                    <textarea
                      rows={2}
                      value={currentSlide.subtitulo || ''}
                      onChange={(e) => updateActiveSlide('subtitulo', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                ) : (
                  <div>
                    <label className={labelCls}>Texto explicativo</label>
                    <textarea
                      rows={3}
                      value={currentSlide.texto || ''}
                      onChange={(e) => updateActiveSlide('texto', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                )}

                {currentSlide.tipo === 'cta' && (
                  <div>
                    <label className={labelCls}>Texto del botón CTA</label>
                    <input
                      type="text"
                      value={currentSlide.accion || ''}
                      onChange={(e) => updateActiveSlide('accion', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                )}

                <div>
                  <label className={labelCls}>Descripción del carrusel (Caption)</label>
                  <textarea
                    rows={4}
                    value={carouselCaption}
                    onChange={(e) => setCarouselCaption(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
            </>
          )}

          {/* BOTONES DE ACCIÓN */}
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-zinc-800/70">
            <button
              type="button"
              onClick={handlePublicar}
              disabled={publishing || !status?.connected}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-50 text-zinc-950 font-extrabold text-sm shadow-lg transition"
            >
              <Send className="w-4 h-4" />
              {publishing
                ? 'Subiendo y publicando en Instagram...'
                : mode === 'story'
                ? 'Publicar Historia en @montec.arg'
                : mode === 'carousel'
                ? `Publicar Carrusel (${carouselSlides.length} placas)`
                : 'Publicar Post en @montec.arg'}
            </button>

            <button
              type="button"
              onClick={handleDescargar}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl border text-xs font-bold transition ${
                isLight
                  ? 'border-zinc-300 hover:bg-zinc-100 text-zinc-800'
                  : 'border-zinc-700 hover:bg-zinc-800 text-zinc-200'
              }`}
            >
              <Download className="w-4 h-4" />
              Descargar PNG
            </button>
          </div>
        </div>

        {/* COLUMNA DERECHA: VISTA PREVIA EN VIVO */}
        <div className={`lg:col-span-5 rounded-2xl border p-5 flex flex-col items-center gap-4 ${cardBg}`}>
          <div className="w-full flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-orange-400">
              Vista previa exacta ({mode === 'story' ? '1080×1920' : '1080×1350'})
            </span>
            {mode === 'carousel' && (
              <span className="text-xs text-zinc-400">
                Placa {activeSlideIdx + 1} / {carouselSlides.length}
              </span>
            )}
          </div>

          <div
            className="w-full flex justify-center rounded-2xl overflow-hidden border border-zinc-800 bg-black shadow-2xl"
            style={{ maxWidth: mode === 'story' ? '310px' : '380px' }}
          >
            <canvas
              ref={canvasRef}
              className="w-full h-auto block"
            />
          </div>

          {mode === 'carousel' && (
            <div className="flex items-center gap-2">
              {carouselSlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === activeSlideIdx ? 'w-8 bg-orange-500' : 'w-2.5 bg-zinc-600 hover:bg-zinc-400'
                  }`}
                  aria-label={`Ver placa ${idx + 1}`}
                />
              ))}
            </div>
          )}

          <p className={`text-[11px] text-center ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}>
            Lo que ves acá es exactamente la imagen PNG que se sube a @montec.arg.
          </p>
        </div>
      </div>

      {/* HISTORIAL Y ÚLTIMAS PUBLICACIONES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Historial publicado desde Montec Taller */}
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Clock className="w-4 h-4 text-orange-400" />
            Historial enviado desde este panel
          </h3>
          {status?.history?.length > 0 ? (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {status.history.map((item) => (
                <div
                  key={`${item.id}-${item.publishedAt}`}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border ${
                    isLight ? 'border-zinc-200 bg-zinc-50' : 'border-zinc-800 bg-zinc-950/60'
                  }`}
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
            <p className="text-xs text-zinc-400">
              Todavía no publicaste nada desde esta solapa. Probá con una historia o foto arriba.
            </p>
          )}
        </div>

        {/* Últimas publicaciones reales en Instagram */}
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
            <p className="text-xs text-zinc-400">
              No se encontraron publicaciones recientes para mostrar.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
