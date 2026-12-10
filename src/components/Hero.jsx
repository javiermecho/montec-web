import React from 'react';
import {
  Wrench,
  ArrowRight,
  CheckCircle2,
  MessageCircle,
  MapPin,
  ExternalLink,
  Search
} from 'lucide-react';
import { useData } from '../context/DataContext';
import { trackWhatsAppClick, trackClickLlamadaOMapa } from '../services/analytics';

export default function Hero({ onOpenTracker, onNavigateOrderStatus }) {
  const { setIsQuoteModalOpen, businessConfig } = useData();

  const brands = ['Apple', 'Samsung', 'Motorola', 'Xiaomi', 'Lenovo', 'HP'];

  const rawWhatsapp = businessConfig?.contact?.quotationWhatsapp || businessConfig?.contact?.supportPhone || '5492235444991';
  const whatsappNumber = rawWhatsapp.replace(/[^0-9]/g, '') || '5492235444991';
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent('¡Hola montec! Quisiera consultar por el diagnóstico/reparación de mi equipo.')}`;
  const googleMapsUrl = businessConfig?.business?.googleMapsUrl || 'https://maps.app.goo.gl/83JQkwGBdY3tLGtd7';

  return (
    <section
      id="inicio"
      className="relative w-full max-w-full flex flex-col justify-center pt-36 pb-14 sm:pb-20 px-4 sm:px-6 lg:px-8 overflow-hidden bg-[#0A0A0A]"
    >
      {/* Luz ambiental sutil */}
      <div className="absolute top-0 left-1/4 w-[500px] h-[360px] bg-[#FF5500]/10 blur-[140px] rounded-full pointer-events-none -z-0" />

      <div className="max-w-6xl mx-auto w-full relative z-10">

        {/* HERO SPLIT: Propuesta directa a la izquierda | Ficha Real de Google a la derecha */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_365px] gap-8 lg:gap-10 items-center">

          {/* Columna Izquierda: Mensaje directo, sin relleno ni repeticiones */}
          <div className="text-center lg:text-left">

            <h1 className="text-4xl sm:text-6xl lg:text-[3.75rem] xl:text-[4.25rem] font-black font-heading text-white tracking-[-0.03em] leading-[1.04] mb-4">
              Arreglamos tu celular o notebook en el día
              <span className="block text-xl sm:text-3xl lg:text-[1.95rem] xl:text-[2.25rem] font-bold text-[#FF5500] mt-3 leading-snug tracking-[-0.015em]">
                Taller propio en Constitución, Mar del Plata
              </span>
            </h1>

            <p className="max-w-2xl mx-auto lg:mx-0 text-base sm:text-lg xl:text-xl text-zinc-300 font-normal leading-relaxed mb-8">
              Traelo a <strong className="text-white">Montes Carballo 943</strong> y lo revisamos sin cargo frente a vos. Repuestos seleccionados, laboratorio propio sin terceros y <strong className="text-white">30 días de garantía escrita</strong>.
            </p>

            {/* Botones de Acción Principales */}
            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3.5 mb-6">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (typeof window.gtag === 'function') {
                    window.gtag('event', 'conversion', { 'send_to': 'AW-18464752657/9Hh5CKPxmLwdEJGI1-RE' });
                  }
                  trackWhatsAppClick({ source: 'hero_primary_whatsapp', whatsappUrl });
                  trackClickLlamadaOMapa({ type: 'whatsapp_hero', label: 'Consultar por WhatsApp Hero', url: whatsappUrl });
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-4 text-base font-extrabold text-zinc-950 bg-[#FF5500] hover:bg-[#FF6A1A] rounded-xl shadow-xl shadow-black/50 transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0"
              >
                <MessageCircle className="w-5 h-5 fill-zinc-950 text-transparent" />
                <span>Consultar por WhatsApp</span>
              </a>

              <button
                onClick={() => setIsQuoteModalOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-4 text-base font-semibold text-zinc-100 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 hover:border-zinc-500 rounded-xl transition-colors duration-200 cursor-pointer"
              >
                <Wrench className="w-4 h-4 text-[#FF5500]" />
                <span>Calcular presupuesto</span>
              </button>
            </div>

            {/* Acceso discreto a seguimiento de orden (sin caja duplicada gigante) */}
            <div className="flex justify-center lg:justify-start mb-8">
              <button
                onClick={() => {
                  if (onOpenTracker) onOpenTracker();
                  else if (onNavigateOrderStatus) onNavigateOrderStatus();
                  else {
                    window.history.pushState({}, '', '/estado');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white transition-colors py-1.5 group cursor-pointer"
              >
                <Search className="w-4 h-4 text-[#FF5500] shrink-0" />
                <span>¿Ya dejaste tu equipo?</span>
                <span className="text-[#FF7A33] font-semibold group-hover:underline">Consultá el estado de tu orden</span>
                <ArrowRight className="w-4 h-4 text-[#FF7A33] group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>

            {/* Marcas que reparamos (una sola línea limpia, sin cajas repetitivas) */}
            <div className="pt-6 border-t border-zinc-800/80 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Reparamos:
              </span>
              {brands.map((brand) => (
                <span key={brand} className="text-sm font-heading font-bold text-zinc-200">
                  {brand}
                </span>
              ))}
            </div>
          </div>

          {/* Columna Derecha: Ficha Real del Local en Google */}
          <div className="flex justify-center lg:justify-end">
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackClickLlamadaOMapa({ type: 'hero_google_maps', label: 'Ficha Google Local Hero', url: googleMapsUrl })}
              className="group block w-full max-w-[365px] rounded-2xl bg-[#1E1F20] border border-zinc-700/80 hover:border-[#FF5500]/70 shadow-2xl shadow-black/75 overflow-hidden transition-all duration-200 hover:-translate-y-0.5"
              title="Abrir ficha oficial de Montec en Google Maps"
            >
              {/* Encabezado de verificación */}
              <div className="px-4 py-2.5 bg-zinc-950/90 border-b border-zinc-800 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Local físico verificado en Google</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#FF5500] transition-colors" />
              </div>

              {/* Imagen real de la ficha de Google del local */}
              <div className="bg-[#202124]">
                <img
                  src="/local-google.jpg"
                  alt="Ficha de Google Maps de Montec - Servicio Técnico y Venta en Mar del Plata con fotos reales del local y 43 opiniones 5 estrellas"
                  className="w-full h-auto block"
                />
              </div>

              {/* Pie interactivo hacia Google Maps */}
              <div className="px-4 py-3 bg-zinc-950/95 border-t border-zinc-800 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200 group-hover:text-white transition-colors">
                  <MapPin className="w-4 h-4 text-[#FF5500] shrink-0" />
                  <span>Abrir mapa, fotos y 43 reseñas</span>
                </span>
                <ArrowRight className="w-4 h-4 text-[#FF5500] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </div>
            </a>
          </div>

        </div>
      </div>
    </section>
  );
}
