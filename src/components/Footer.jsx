import React from 'react';
import { MessageCircle, Instagram, MapPin, ShieldCheck, ArrowUp, Clock, Phone, Car, Search } from 'lucide-react';
import MontecLogo from './MontecLogo';
import { useData } from '../context/DataContext';
import { getStoreTargetUrl } from '../hooks/useSubdomain';
import { trackClickLlamadaOMapa, trackWhatsAppClick } from '../services/analytics';

export default function Footer({ onNavigateStore }) {
  const { businessConfig } = useData();
  const rawWhatsapp = businessConfig?.contact?.quotationWhatsapp || businessConfig?.contact?.supportPhone || '5492235444991';
  const whatsappNumber = rawWhatsapp.replace(/[^0-9]/g, '') || '5492235444991';
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent('¡Hola montec! Quisiera hacer una consulta sobre servicio técnico.')}`;
  const address = businessConfig?.business?.address || 'Montes Carballo 943';
  const city = businessConfig?.business?.city || 'Mar del Plata';
  const mapsUrl = businessConfig?.business?.googleMapsUrl || businessConfig?.contact?.googleMapsUrl || 'https://maps.app.goo.gl/83JQkwGBdY3tLGtd7';
  const supportPhone = businessConfig?.contact?.supportPhone || '+54 9 223 544-4991';
  const weekdaysLabel = businessConfig?.hours?.weekdaysLabel || 'Lun a Vie';
  const weekdaysTime = businessConfig?.hours?.weekdaysTime || '09:30 a 19:00 hs';
  const saturdayLabel = businessConfig?.hours?.saturdayLabel || 'Sábados';
  const saturdayTime = businessConfig?.hours?.saturdayTime || '10:00 a 14:00 hs';

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-[#0A0A0A] border-t border-zinc-900 pt-16 pb-12 px-4 sm:px-6 lg:px-8 text-zinc-400 text-sm w-full max-w-full overflow-hidden">
      <div className="max-w-6xl mx-auto">
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-zinc-900">
          
          {/* Col 1 & 2: Branding y Propuesta de Valor */}
          <div className="lg:col-span-2 space-y-4">
            <a href="#inicio" className="inline-block">
              <MontecLogo size="lg" />
            </a>
            <p className="text-zinc-400 text-xs sm:text-sm leading-relaxed max-w-sm">
              Servicio Técnico Independiente y Laboratorio Multimarca en Mar del Plata. Especialistas en reparación de hardware físico de celulares, iPhone y notebooks con repuestos de calidad y garantía escrita.
            </p>
            <div className="flex items-center gap-3 pt-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (typeof window.gtag === 'function') {
                    window.gtag('event', 'conversion', { 'send_to': 'AW-18464752657/9Hh5CKPxmLwdEJGI1-RE' });
                  }
                  trackWhatsAppClick({ source: 'footer', whatsappUrl });
                  trackClickLlamadaOMapa({ type: 'whatsapp_footer', label: 'WhatsApp Footer', url: whatsappUrl });
                }}
                className="p-2.5 rounded-xl bg-zinc-900 hover:bg-[#FF5500] text-zinc-300 hover:text-white transition-colors border border-zinc-800"
                aria-label="WhatsApp"
              >
                <MessageCircle className="w-4 h-4" />
              </a>
              <a
                href="https://instagram.com/montec.arg"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackClickLlamadaOMapa({ type: 'instagram_footer', label: 'Instagram Footer', url: 'https://instagram.com/montec.arg' })}
                className="p-2.5 rounded-xl bg-zinc-900 hover:bg-pink-600 text-zinc-300 hover:text-white transition-colors border border-zinc-800"
                aria-label="Instagram"
              >
                <Instagram className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Col 3: Navegación Rápida */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-white mb-4 font-heading">
              Navegación
            </h4>
            <ul className="space-y-2 text-xs sm:text-sm">
              <li>
                <a href="#inicio" className="hover:text-white transition-colors">Inicio</a>
              </li>
              <li>
                <a href="#cotizador" className="hover:text-[#FF5500] transition-colors">Cotizador de Reparación</a>
              </li>
              <li>
                <a 
                  href="/estado" 
                  onClick={(e) => {
                    e.preventDefault();
                    window.history.pushState({}, '', '/estado');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[#FF7A33] text-[#FF7A33] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span>Estado de Reparación</span>
                  <span className="text-xs px-1.5 py-0.5 rounded bg-[#FF5500]/15 text-[#FF7A33] font-bold">EN VIVO</span>
                </a>
              </li>
              <li>
                <a href="#laboratorio" className="hover:text-white transition-colors">Laboratorio Propio</a>
              </li>
              <li>
                <a
                  href="/dudas"
                  onClick={(e) => {
                    e.preventDefault();
                    window.history.pushState({}, '', '/dudas');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  Dudas: Baterías iPhone
                </a>
              </li>
              <li>
                <a 
                  href="/historia" 
                  onClick={(e) => {
                    e.preventDefault();
                    window.history.pushState({}, '', '/historia');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  Nuestra Historia (12 Años)
                </a>
              </li>
              <li>
                <a href="#instagram" className="hover:text-white transition-colors">Instagram @montec.arg</a>
              </li>
              <li>
                <a 
                  href={getStoreTargetUrl()} 
                  onClick={(e) => {
                    if (onNavigateStore) {
                      e.preventDefault();
                      onNavigateStore();
                    }
                  }}
                  className="hover:text-[#FF5500] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Tienda Online Montec</span>
                  <span className="text-xs px-1.5 py-0.5 rounded bg-[#FF5500]/15 text-[#FF7A33] font-bold">STORE</span>
                </a>
              </li>
              <li>
                <a href="#ubicacion" className="hover:text-white transition-colors">Ubicación y Contacto</a>
              </li>
            </ul>
          </div>

          {/* Col 4: Servicios Físicos de Hardware */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-white mb-4 font-heading">
              Servicios de Hardware
            </h4>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li>Cambio de Módulo y Pantalla</li>
              <li>Baterías Calidad Premium / OEM</li>
              <li>Reparación Pines de Carga</li>
              <li>Microsoldadura en Placa Madre</li>
              <li>Mantenimiento Térmico PC/Notebook</li>
              <li>Actualización Memoria y SSD</li>
            </ul>
          </div>

          {/* Col 5: Local, Contacto Directo & Horarios */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white mb-3 font-heading">
              Local & Contacto Directo
            </h4>
            <div className="space-y-2.5 text-xs">
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackClickLlamadaOMapa({ type: 'mapa_como_llegar', label: 'Google Maps Footer', url: mapsUrl })}
                className="flex items-start gap-2 hover:text-[#FF5500] transition-colors group"
                title="Ver ubicación en Google Maps"
              >
                <MapPin className="w-4 h-4 text-[#FF5500] shrink-0 mt-0.5" />
                <span className="text-zinc-300 group-hover:text-white leading-relaxed transition-colors">
                  <strong className="text-white block group-hover:text-[#FF5500] transition-colors">{address}</strong>
                  {city} (Montec - Servicio Técnico Celulares)
                </span>
              </a>
              <div className="flex items-start gap-2">
                <Car className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="text-emerald-300 text-xs font-medium leading-relaxed">
                  Estacionamiento libre y gratuito en la puerta
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="w-4 h-4 text-[#FF5500] shrink-0 mt-0.5" />
                <span className="text-zinc-300 text-xs leading-relaxed">
                  {weekdaysLabel}: {weekdaysTime}<br />
                  {saturdayLabel}: {saturdayTime}
                </span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Phone className="w-4 h-4 text-[#FF5500] shrink-0" />
                <a href={`tel:+${whatsappNumber}`} className="text-white hover:text-[#FF5500] font-mono font-semibold">
                  {supportPhone}
                </a>
              </div>
              <div className="pt-2">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (typeof window.gtag === 'function') {
                      window.gtag('event', 'conversion', { 'send_to': 'AW-18464752657/9Hh5CKPxmLwdEJGI1-RE' });
                    }
                    trackWhatsAppClick({ source: 'footer_cta', whatsappUrl });
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF6A1A] text-zinc-950 font-extrabold text-xs shadow-md transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5 fill-current" />
                  <span>Pedir Turno por WhatsApp</span>
                </a>
              </div>
            </div>
          </div>

        </div>

        {/* Bloque Obligatorio de Compliance para Google Ads & Descargo de Responsabilidad Legal */}
        <div className="my-8 p-5 sm:p-6 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-400 leading-relaxed space-y-2.5">
          <p className="font-bold text-zinc-200 text-sm flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#FF5500]"></span>
            <span>Aviso Legal y Descargo de Responsabilidad:</span>
          </p>
          <p className="text-zinc-300 max-w-xl leading-relaxed">
            Montec es un taller de reparación electrónica y servicio técnico independiente y multimarca ubicado en Montes Carballo 943, Mar del Plata, Argentina. No somos servicio técnico oficial ni poseemos afiliación, patrocinio, certificación ni vinculación comercial directa con Apple Inc., Samsung Electronics Co., Ltd., Motorola Mobility LLC, Xiaomi Inc., ni con ninguna de las marcas comerciales mencionadas.
          </p>
          <p className="text-zinc-400 max-w-xl leading-relaxed">
            Los nombres de marcas, marcas registradas, logotipos y modelos se citan única y exclusivamente a título informativo y descriptivo para indicar la compatibilidad técnica de nuestros servicios de reparación de hardware y repuestos ofrecidos.
          </p>
        </div>

        {/* Barra Inferior con Enlaces Legales Requeridos por Google Ads */}
        <div className="pt-6 border-t border-zinc-900 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-400">
          <div>
            © {new Date().getFullYear()} <strong className="text-zinc-300">montec</strong>. Taller multimarca independiente de hardware. Montes Carballo 943, Mar del Plata, Argentina.
          </div>

          <div className="flex items-center gap-4 text-xs">
            <a
              href="/privacidad.html"
              className="text-zinc-400 hover:text-[#FF5500] underline transition-colors"
            >
              Política de Privacidad
            </a>
            <span className="text-zinc-700">•</span>
            <a
              href="/terminos.html"
              className="text-zinc-400 hover:text-[#FF5500] underline transition-colors"
            >
              Términos del Servicio y Garantías
            </a>
          </div>
          
          <button
            onClick={scrollToTop}
            className="flex items-center gap-1 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <span>Volver arriba</span>
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>

      </div>
    </footer>
  );
}
