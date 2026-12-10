import React, { useEffect } from 'react';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import MontecLogo from '../components/MontecLogo';
import TechnicalFAQ from '../components/TechnicalFAQ';
import Footer from '../components/Footer';
import { useData } from '../context/DataContext';
import { useSEO } from '../hooks/useSEO';
import { trackWhatsAppClick } from '../services/analytics';

export default function FaqPage({ onNavigateHome }) {
  const { businessConfig } = useData();

  useSEO({
    title: 'Guía Técnica y Dudas Frecuentes: Cambio de Batería iPhone | Montec Mar del Plata',
    description:
      'Todo sobre el cambio de batería de iPhone en Mar del Plata: qué es la condición, impacto en la reventa, baterías autoprogramables y las 4 opciones disponibles en Montec.',
    canonical: 'https://montec.ar/dudas',
    noindex: false
  });

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const rawWhatsapp =
    businessConfig?.contact?.quotationWhatsapp ||
    businessConfig?.contact?.supportPhone ||
    '5492235444991';
  const whatsappNumber = rawWhatsapp.replace(/[^0-9]/g, '') || '5492235444991';
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    '¡Hola montec! Estuve leyendo la guía de dudas y baterías de iPhone en la web y quisiera hacer una consulta.'
  )}`;

  const handleGoHome = (e) => {
    if (e) e.preventDefault();
    if (onNavigateHome) {
      onNavigateHome();
    } else {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white flex flex-col">
      {/* Barra superior limpia para volver al inicio */}
      <header className="sticky top-0 z-40 bg-[#0A0A0A]/95 backdrop-blur-xl border-b border-zinc-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <a
              href="/"
              onClick={handleGoHome}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-300 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-[#FF5500]" />
              <span>Volver al inicio</span>
            </a>
            <span className="hidden sm:inline text-zinc-800">|</span>
            <a href="/" onClick={handleGoHome} className="hidden sm:inline-flex items-center">
              <MontecLogo size="sm" />
            </a>
          </div>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackWhatsAppClick({ source: 'faq_page_header', whatsappUrl })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF6A1A] text-zinc-950 font-extrabold text-xs sm:text-sm transition-colors"
          >
            <MessageCircle className="w-4 h-4 fill-current" />
            <span>Consultar por WhatsApp</span>
          </a>
        </div>
      </header>

      {/* Contenido principal de la guía */}
      <main className="flex-1">
        <TechnicalFAQ />
      </main>

      <Footer />
    </div>
  );
}
