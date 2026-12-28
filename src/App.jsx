import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import QuotationTool from './components/QuotationTool';
import Laboratory from './components/Laboratory';
import StoryTeaser from './components/StoryTeaser';
import InstagramFeed from './components/InstagramFeed';
import LocationContact from './components/LocationContact';
import GoogleReviewsCarousel from './components/GoogleReviewsCarousel';
import Footer from './components/Footer';
import HistoryPage from './pages/HistoryPage';
import FaqPage from './pages/FaqPage';
import StorePage from './pages/StorePage';
import OrderStatusPage from './pages/OrderStatusPage';
import AdsHardwareLandingPage from './pages/AdsHardwareLandingPage';
import OrderTrackerModal from './components/common/OrderTrackerModal';
import AdminPanel from './components/AdminPanel';
import DiagnosticChatbot from './components/DiagnosticChatbot';
import RepairOrderReceiver from './components/taller/RepairOrderReceiver';
import OperatorCockpit from './components/taller/OperatorCockpit';
import TallerLoginScreen from './components/taller/TallerLoginScreen';
import ErrorBoundary from './components/common/ErrorBoundary';
import { DataProvider, useData } from './context/DataContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useSubdomain } from './hooks/useSubdomain';
import { useSEO } from './hooks/useSEO';

function checkIsHistoryPage() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/historia' ||
    path === '/quienes-somos' ||
    path === '/nuestra-historia' ||
    path.startsWith('/historia') ||
    search.includes('page=historia') ||
    search.includes('p=historia') ||
    hash === '#historia' ||
    hash === '#quienes-somos'
  );
}

function checkIsFaqPage() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/dudas' ||
    path.startsWith('/dudas/') ||
    path === '/preguntas' ||
    path.startsWith('/preguntas/') ||
    path === '/guias' ||
    path.startsWith('/guias/') ||
    path === '/baterias' ||
    path.startsWith('/baterias/') ||
    search.includes('page=dudas') ||
    hash === '#dudas'
  );
}

function checkIsOrderStatusPage() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/estado' ||
    path.startsWith('/estado/') ||
    path === '/seguimiento' ||
    path.startsWith('/seguimiento/') ||
    path === '/reparacion' ||
    path.startsWith('/reparacion/') ||
    search.includes('orden=') ||
    search.includes('order=') ||
    search.includes('page=estado') ||
    search.includes('page=seguimiento') ||
    hash === '#estado' ||
    hash === '#seguimiento'
  );
}

function checkIsAdsLandingPage() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/presupuesto' ||
    path.startsWith('/presupuesto/') ||
    path === '/laboratorio' ||
    path.startsWith('/laboratorio/') ||
    hash === '#presupuesto'
  );
}

function AppContent() {
  const { isStore, navigateToStore, navigateToMain } = useSubdomain();
  const { isTallerSubdomain, isAuthenticated, isOperator, isAdmin } = useAuth();
  const { isAdminOpen, setIsAdminOpen, isTallerOpen, setIsTallerOpen, setIsAdminAuthenticated } = useData();
  const [isHistoryPage, setIsHistoryPage] = useState(checkIsHistoryPage);
  const [isFaqPage, setIsFaqPage] = useState(checkIsFaqPage);
  const [isOrderStatusPage, setIsOrderStatusPage] = useState(checkIsOrderStatusPage);
  const [isAdsLandingPage, setIsAdsLandingPage] = useState(checkIsAdsLandingPage);
  const [isTrackerModalOpen, setIsTrackerModalOpen] = useState(false);

  // Control estricto de SEO Canónico para la vista principal y panel de taller
  const isHomeView = !isStore && !isTallerSubdomain && !isHistoryPage && !isFaqPage && !isOrderStatusPage && !isAdsLandingPage;
  useSEO({
    enabled: isHomeView || isTallerSubdomain,
    title: isTallerSubdomain 
      ? 'Panel de Control y Taller | montec' 
      : 'montec | Servicio Técnico Independiente de Celulares, iPhone y Notebooks en Mar del Plata',
    description: isTallerSubdomain
      ? 'Sistema interno de gestión de taller y mostrador de montec.'
      : 'Taller multimarca y servicio técnico independiente en Constitución, Mar del Plata. Reparación de celulares, iPhone, Samsung, Motorola y PC. Montes Carballo 943.',
    canonical: isTallerSubdomain ? 'https://taller.montec.ar/' : 'https://montec.ar/',
    noindex: isTallerSubdomain // No indexar jamás el panel de empleados/taller
  });

  // Escuchar navegación por historial, popstate y hash
  useEffect(() => {
    const handleUrlChange = () => {
      setIsHistoryPage(checkIsHistoryPage());
      setIsFaqPage(checkIsFaqPage());
      setIsOrderStatusPage(checkIsOrderStatusPage());
      setIsAdsLandingPage(checkIsAdsLandingPage());
    };
    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);

    const handleOpenTrackerEvent = () => {
      setIsTrackerModalOpen(true);
    };
    window.addEventListener('montec:openTracker', handleOpenTrackerEvent);

    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
      window.removeEventListener('montec:openTracker', handleOpenTrackerEvent);
    };
  }, []);

  const navigateToHome = () => {
    window.history.pushState({}, '', '/');
    setIsHistoryPage(false);
    setIsFaqPage(false);
    setIsOrderStatusPage(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToHistory = () => {
    window.history.pushState({}, '', '/historia');
    setIsHistoryPage(true);
    setIsFaqPage(false);
    setIsOrderStatusPage(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToFaq = () => {
    window.history.pushState({}, '', '/dudas');
    setIsHistoryPage(false);
    setIsFaqPage(true);
    setIsOrderStatusPage(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToOrderStatus = (orderNumber) => {
    const url = orderNumber ? `/estado?orden=${encodeURIComponent(orderNumber)}` : '/estado';
    window.history.pushState({}, '', url);
    setIsHistoryPage(false);
    setIsOrderStatusPage(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Si el usuario autenticado es Administrador (Dueño), abrir por defecto el Panel de Administrador
  useEffect(() => {
    if (isAdmin && isTallerSubdomain) {
      if (typeof setIsAdminAuthenticated === 'function') {
        setIsAdminAuthenticated(true);
      }
      const viewPref = sessionStorage.getItem('montec_taller_view_preference');
      if (viewPref !== 'mostrador') {
        setIsAdminOpen(true);
      }
    }
  }, [isAdmin, isTallerSubdomain, setIsAdminOpen, setIsAdminAuthenticated]);

  // MODO 0: SUBDOMINIO O ENTORNO EXCLUSIVO DE TIENDA ONLINE (tienda.montec.ar / /tienda)
  if (isStore) {
    return <StorePage />;
  }

  // MODO 1: SUBDOMINIO O ENTORNO EXCLUSIVO DE TALLER (taller.montec.ar / ?taller=1 / #taller)
  if (isTallerSubdomain) {
    if (!isAuthenticated) {
      return <TallerLoginScreen />;
    }

    // Si está abierto el panel de administrador, mostrar la interfaz integral de administración
    if (isAdminOpen) {
      return (
        <ErrorBoundary>
          <AdminPanel />
        </ErrorBoundary>
      );
    }

    // Por defecto en taller, mostrar el Cockpit de Mostrador
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#08080A] text-white">
        <ErrorBoundary>
          <OperatorCockpit />
        </ErrorBoundary>
      </div>
    );
  }

  // MODO 2: PÁGINA INDEPENDIENTE DE NUESTRA HISTORIA (/historia, #historia)
  if (isHistoryPage) {
    return <HistoryPage onNavigateHome={navigateToHome} />;
  }

  // MODO 2.4: PÁGINA DEDICADA DE DUDAS TÉCNICAS Y BATERÍAS IPHONE (/dudas)
  if (isFaqPage) {
    return <FaqPage onNavigateHome={navigateToHome} />;
  }

  // MODO 2.5: PÁGINA PÚBLICA DE SEGUIMIENTO EN VIVO (/estado, /seguimiento, ?orden=...)
  if (isOrderStatusPage) {
    return <OrderStatusPage onNavigateHome={navigateToHome} />;
  }

  // MODO 2.6: LANDING OCULTA PARA GOOGLE ADS (/presupuesto)
  if (isAdsLandingPage) {
    return <AdsHardwareLandingPage onNavigateHome={navigateToHome} />;
  }

  // MODO 3: SITIO WEB PÚBLICO COMERCIAL (montec.ar)
  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#0A0A0A] text-white flex flex-col selection:bg-[#FF5500] selection:text-white">
      {/* Navbar flotante superior con acceso a Tienda, admin y taller */}
      <Navbar 
        onNavigateHistory={navigateToHistory} 
        onNavigateFaq={navigateToFaq}
        onNavigateStore={navigateToStore}
        onNavigateOrderStatus={() => navigateToOrderStatus()}
        onOpenTracker={() => setIsTrackerModalOpen(true)}
      />

      {/* Contenido Principal Comercial de Servicio Técnico y Laboratorio */}
      <main className="flex-1 w-full max-w-full overflow-x-hidden">
        <Hero 
          onOpenTracker={() => setIsTrackerModalOpen(true)}
          onNavigateOrderStatus={navigateToOrderStatus}
        />
        <InstagramFeed />
        <QuotationTool />
        <Laboratory />
        <StoryTeaser onOpenStory={navigateToHistory} />
        <LocationContact />
        <section id="resenas" className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 bg-[#0A0A0A] border-t border-zinc-900">
          <div className="max-w-5xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-8">
              <h2 className="text-3xl sm:text-5xl font-heading font-extrabold text-white tracking-[-0.025em] leading-[1.08] mb-3">
                Lo que dicen quienes ya <span className="text-[#FF5500]">trajeron su equipo</span>
              </h2>
              <p className="text-zinc-400 text-sm sm:text-base">
                Opiniones verificadas en Google Maps de clientes de Mar del Plata.
              </p>
            </div>
            <GoogleReviewsCarousel />
          </div>
        </section>
      </main>

      {/* Footer */}
      <Footer onNavigateStore={navigateToStore} />

      {/* Modal Interactivo de Seguimiento de Reparación */}
      <OrderTrackerModal 
        isOpen={isTrackerModalOpen} 
        onClose={() => setIsTrackerModalOpen(false)}
        onNavigateToStatusPage={navigateToOrderStatus}
      />

      {/* Asistente Virtual Interactivo de Diagnóstico Técnico */}
      <DiagnosticChatbot />

      {/* Módulo Privado de Taller / Cockpit de Mostrador */}
      {isTallerOpen && (
        isAuthenticated ? (
          <ErrorBoundary>
            <OperatorCockpit onClose={() => setIsTallerOpen(false)} />
          </ErrorBoundary>
        ) : (
          <TallerLoginScreen onCancel={() => setIsTallerOpen(false)} />
        )
      )}

      {/* Panel Administrador (Modal overlay cuando se activa) */}
      {isAdminOpen && (
        <ErrorBoundary>
          <AdminPanel />
        </ErrorBoundary>
      )}

      {/* Receptor de Órdenes en caso de llamada directa */}
      <RepairOrderReceiver />
    </div>
  );
}

export default function App() {
  return (
    <DataProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </DataProvider>
  );
}
