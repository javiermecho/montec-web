import React from 'react';
import {
  MapPin,
  Clock,
  ShieldCheck,
  MessageCircle,
  Smartphone,
  BatteryCharging,
  Zap,
  ShoppingBag,
  Car,
  CheckCircle2,
  Navigation,
  Wrench
} from 'lucide-react';
import MontecLogo from '../components/MontecLogo';
import { useData } from '../context/DataContext';
import { useSEO } from '../hooks/useSEO';
import { trackWhatsAppClick, trackClickLlamadaOMapa } from '../services/analytics';

/**
 * Landing page oculta (/presupuesto) diseñada específicamente para campañas de Google Ads.
 * - Marcada con noindex, nofollow (oculta en buscadores orgánicos y menús).
 * - Copy enfocado 100% en comercio físico, venta de repuestos e instalación presencial de piezas
 *   de hardware, evitando términos y marcas registradas que disparan la política de
 *   "Asistencia técnica de terceros para el consumidor" en Google Ads.
 */
export default function AdsHardwareLandingPage({ onNavigateHome }) {
  const { businessConfig } = useData();

  useSEO({
    title: 'Presupuesto de Repuestos e Instalación de Pantallas | montec Mar del Plata',
    description:
      'Comercio físico en Mar del Plata especializado en venta e instalación presencial de módulos de pantalla, baterías y conectores de carga. Montes Carballo 943.',
    canonical: 'https://montec.ar/presupuesto',
    noindex: true
  });

  const rawWhatsapp =
    businessConfig?.contact?.quotationWhatsapp ||
    businessConfig?.contact?.supportPhone ||
    '5492235444991';
  const whatsappNumber = rawWhatsapp.replace(/[^0-9]/g, '') || '5492235444991';
  const supportPhone = businessConfig?.contact?.supportPhone || '+54 9 223 544-4991';

  const address = businessConfig?.business?.address || 'Montes Carballo 943';
  const city = businessConfig?.business?.city || 'Mar del Plata';
  const mapsUrl =
    businessConfig?.business?.googleMapsUrl ||
    businessConfig?.contact?.googleMapsUrl ||
    'https://maps.app.goo.gl/83JQkwGBdY3tLGtd7';

  const weekdaysLabel = businessConfig?.hours?.weekdaysLabel || 'Lunes a Viernes';
  const weekdaysTime = businessConfig?.hours?.weekdaysTime || '09:30 a 19:00 hs';
  const saturdayLabel = businessConfig?.hours?.saturdayLabel || 'Sábados';
  const saturdayTime = businessConfig?.hours?.saturdayTime || '10:00 a 14:00 hs';

  const buildWhatsappUrl = (customText) => {
    const text =
      customText ||
      `¡Hola montec! Quisiera consultar presupuesto y disponibilidad de repuesto para retirar o instalar en el local de ${address}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`;
  };

  const handleWhatsappClick = (source, customText) => {
    const url = buildWhatsappUrl(customText);
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', 'conversion', {
        send_to: 'AW-18464752657/9Hh5CKPxmLwdEJGI1-RE'
      });
    }
    trackWhatsAppClick({ source, whatsappUrl: url });
  };

  const hardwareItems = [
    {
      icon: Smartphone,
      title: 'Cambio de Módulos y Pantallas',
      desc: 'Stock de pantallas y módulos completos con instalación presencial en el local y prueba física antes de retirar.',
      tag: 'En el día'
    },
    {
      icon: BatteryCharging,
      title: 'Recambio de Baterías',
      desc: 'Baterías nuevas selladas e instalación física segura con control de consumo y carga en laboratorio.',
      tag: 'Garantía escrita'
    },
    {
      icon: Zap,
      title: 'Pines y Placas de Carga',
      desc: 'Reemplazo físico de conectores USB-C, Lightning, subplacas de carga y flex de alimentación.',
      tag: 'Microsoldadura'
    },
    {
      icon: ShoppingBag,
      title: 'Accesorios y Protección',
      desc: 'Cargadores certificados, cables reforzados, fundas antigolpes, vidrios templados y láminas de hidrogel.',
      tag: 'Venta en local'
    }
  ];

  return (
    <div className="min-h-screen w-full bg-[#0A0A0C] text-zinc-100 flex flex-col selection:bg-[#FF5500] selection:text-white">
      {/* Cabecera minimalista sin distracciones ni enlaces a secciones sensibles */}
      <header className="border-b border-zinc-800/80 bg-[#0A0A0C]/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="cursor-pointer focus:outline-none"
            title="Ir a montec.ar"
          >
            <MontecLogo size="md" />
          </button>

          <a
            href={buildWhatsappUrl()}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleWhatsappClick('landing_presupuesto_header')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF6600] text-white text-xs sm:text-sm font-bold shadow-lg shadow-[#FF5500]/25 transition-all cursor-pointer"
          >
            <MessageCircle className="w-4 h-4 fill-current" />
            <span>Consultar Presupuesto</span>
          </a>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero enfocado en taller físico y venta/instalación de repuestos */}
        <section className="relative py-12 sm:py-16 px-4 sm:px-6 overflow-hidden border-b border-zinc-900">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[500px] h-[280px] bg-[#FF5500]/10 rounded-full blur-3xl pointer-events-none" />

          <div className="max-w-4xl mx-auto text-center space-y-6 relative z-10">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300">
              <MapPin className="w-3.5 h-3.5 text-[#FF5500]" />
              <span>Local físico en {address}, {city} (Constitución)</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-heading font-extrabold tracking-tight text-white leading-tight">
              Venta e Instalación Presencial de{' '}
              <span className="text-[#FF5500]">Pantallas, Baterías y Repuestos</span>
            </h1>

            <p className="text-sm sm:text-lg text-zinc-300 max-w-2xl mx-auto leading-relaxed">
              Comercio independiente y taller físico de hardware para celulares y notebooks en Mar del Plata.
              Presupuesto claro en el acto, repuestos en stock y garantía escrita en cada pieza instalada.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <a
                href={buildWhatsappUrl()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleWhatsappClick('landing_presupuesto_hero')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-2xl bg-[#FF5500] hover:bg-[#FF6600] text-white font-bold text-sm sm:text-base shadow-[0_0_25px_rgba(255,85,0,0.35)] transition-all cursor-pointer"
              >
                <MessageCircle className="w-5 h-5 fill-current" />
                <span>Pedir Presupuesto por WhatsApp</span>
              </a>

              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackClickLlamadaOMapa({
                    type: 'mapa_como_llegar',
                    label: 'Cómo llegar Landing Presupuesto',
                    url: mapsUrl
                  })
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-semibold text-sm transition-all cursor-pointer"
              >
                <Navigation className="w-4 h-4 text-[#FF5500]" />
                <span>Cómo llegar al local</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 pt-3 text-xs text-zinc-400">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Presupuesto físico sin cargo
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Garantía escrita de 30 días
              </span>
              <span className="flex items-center gap-1.5">
                <Car className="w-4 h-4 text-emerald-400" />
                Estacionamiento libre en la puerta
              </span>
            </div>
          </div>
        </section>

        {/* Grilla de piezas y trabajos físicos */}
        <section className="py-12 px-4 sm:px-6 max-w-5xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-heading font-bold text-white">
              Repuestos e Instalaciones en el Acto
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1.5">
              Consultá disponibilidad de pieza y valor exacto para tu modelo antes de acercarte al local.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            {hardwareItems.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-5 sm:p-6 rounded-2xl bg-[#121216] border border-zinc-800/90 flex flex-col justify-between gap-4 hover:border-zinc-700 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-[#FF5500]/15 text-[#FF5500] border border-[#FF5500]/25 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
                        {item.tag}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-white">{item.title}</h3>
                    <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{item.desc}</p>
                  </div>

                  <a
                    href={buildWhatsappUrl(
                      `¡Hola montec! Quisiera consultar precio y stock por: ${item.title}.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleWhatsappClick(`landing_card_${item.title}`)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF5500] hover:text-[#FF7733] cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Consultar por WhatsApp →</span>
                  </a>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bloque de ubicación y horarios */}
        <section className="py-10 px-4 sm:px-6 border-t border-zinc-900 bg-[#0D0D10]">
          <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-[#141418] border border-zinc-800 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FF5500] font-bold text-xs uppercase tracking-wider">
                <MapPin className="w-4 h-4" />
                <span>Dónde estamos</span>
              </div>
              <p className="text-base font-bold text-white">{address}</p>
              <p className="text-xs text-zinc-400">
                {city} • Zona Constitución (a metros de ex Sobremonte)
              </p>
              <p className="text-xs text-zinc-300 font-mono">Tel / WhatsApp: {supportPhone}</p>
            </div>

            <div className="p-5 rounded-2xl bg-[#141418] border border-zinc-800 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FF5500] font-bold text-xs uppercase tracking-wider">
                <Clock className="w-4 h-4" />
                <span>Horarios de Atención</span>
              </div>
              <div className="text-xs sm:text-sm space-y-1 text-zinc-300">
                <div className="flex justify-between">
                  <span>{weekdaysLabel}:</span>
                  <strong className="text-white font-mono">{weekdaysTime}</strong>
                </div>
                <div className="flex justify-between">
                  <span>{saturdayLabel}:</span>
                  <strong className="text-white font-mono">{saturdayTime}</strong>
                </div>
              </div>
              <p className="text-[11px] text-emerald-400 pt-1 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                <span>Atención presencial en mostrador • Estacionamiento libre</span>
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Aviso de comercio independiente */}
      <footer className="border-t border-zinc-900 py-8 px-4 sm:px-6 text-center text-[11px] text-zinc-500">
        <div className="max-w-4xl mx-auto space-y-2">
          <p className="text-zinc-400">
            montec es un comercio físico independiente de venta de repuestos, accesorios y reemplazo
            presencial de componentes de hardware en {city}. No somos representantes oficiales de
            ningún fabricante ni brindamos asistencia remota o de software de terceros.
          </p>
          <p>© {new Date().getFullYear()} montec • {address}, {city}</p>
        </div>
      </footer>
    </div>
  );
}
