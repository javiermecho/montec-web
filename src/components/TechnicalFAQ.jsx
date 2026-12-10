import React, { useState } from 'react';
import {
  BatteryCharging,
  ChevronDown,
  Clock,
  ShieldCheck,
  Database,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Calculator,
  HelpCircle,
  Cpu
} from 'lucide-react';
import { useData } from '../context/DataContext';
import { trackWhatsAppClick } from '../services/analytics';

const BATTERY_OPTIONS = [
  {
    id: 'sin-condicion',
    step: 'Opción 1',
    name: 'Cambio estándar (sin condición)',
    tag: 'Más económica',
    keepsData: true,
    dataLabel: 'No perdés tus datos',
    iosResult: 'Muestra aviso de "Pieza desconocida" (sin % de condición)',
    time: '1 a 2 horas (en el día)',
    summary:
      'Instalamos una batería nueva de calidad seleccionada sin intervenir el flex BMS original. La autonomía y la carga rinden al 100%, pero iOS oculta el porcentaje de salud.',
    bestFor: 'Ideal si querés resolver la autonomía rápido, al menor costo, y no te importa el aviso en Configuración.'
  },
  {
    id: 'flex-perdiendo-datos',
    step: 'Opción 2',
    name: 'Cambio de flex BMS (restaurando datos)',
    tag: 'Condición 100%',
    keepsData: false,
    dataLabel: 'Requiere borrado / backup previo',
    iosResult: 'Condición al 100%, sin aviso de pieza desconocida',
    time: '3 a 4 horas (en el día)',
    summary:
      'Trasplantamos el chip/flex electrónico original de tu batería a una celda nueva con soldadura de precisión y restauramos el sistema para que iOS reconozca el 100% limpio.',
    bestFor: 'Ideal si buscás condición al 100% sin avisos a un valor accesible y ya tenés copia de seguridad en iCloud o PC.'
  },
  {
    id: 'sin-perder-segunda-mano',
    step: 'Opción 3',
    name: 'Sin perder datos (autoprogramable / pieza segunda mano)',
    tag: 'iPhone 12 al 15',
    keepsData: true,
    dataLabel: 'No perdés tus datos',
    iosResult: 'Marca 100% sin soldar flex (o "Usada" 99-100% según pieza e iOS)',
    time: '2 a 3 horas (en el día)',
    summary:
      'Batería autoprogramable (sin migrar flex ni soldar) o pieza original de segunda mano con 99–100% de salud. Disponible para series iPhone 12, 13, 14 y 15 (no existe en XR, XS ni serie 11).',
    bestFor: 'Ideal si tenés un iPhone 12 al 15, no podés borrar el equipo (bancos, WhatsApp) y querés ver la condición funcionando.'
  },
  {
    id: 'sin-perder-original',
    step: 'Opción 4',
    name: 'Sin perder datos (pieza original nueva)',
    tag: 'iPhone 12 al 16 · Máxima reventa',
    keepsData: true,
    dataLabel: 'No perdés tus datos',
    iosResult: 'Condición al 100% + "Pieza original de Apple" en historial',
    time: '2 a 3 hs (en stock) · 24/48 hs a pedido',
    summary:
      'Batería original nueva calibrable sin desoldar el flex ni formatear el equipo. Disponible en series 12 a 16 (en 12 Mini, 13 Mini y algunos 15 Pro/Plus se confirma stock puntual o OEM a pedido).',
    bestFor: 'Ideal para modelos recientes o si pensás vender/permutar el equipo conservando el máximo valor de reventa.'
  }
];

const MODEL_COMPATIBILITY = [
  {
    models: 'iPhone 7, 8 y X',
    status: 'Sin bloqueo de condición',
    detail: 'Con el cambio estándar ya marcan 100% directo en iOS, sin soldadura ni pérdida de datos.'
  },
  {
    models: 'iPhone XR, XS, XS Max, SE 2020 y serie 11',
    status: 'Sin opción autoprogramable',
    detail: 'No existe batería autoprogramable para estos modelos: se realiza cambio estándar (Opción 1) o traspaso de flex BMS (Opción 2).'
  },
  {
    models: 'iPhone 12, 13, 14 y 15 (todas las versiones)',
    status: 'Autoprogramable disponible',
    detail: 'Cuentan con las 4 opciones, incluyendo autoprogramable sin perder datos y pieza original (en 12 Mini, 13 Mini, 15 Plus/Pro/Pro Max consultar disponibilidad puntual de original).'
  },
  {
    models: 'Serie iPhone 16 (16, 16 Pro, 16 Pro Max)',
    status: 'Solo pieza original / OEM',
    detail: 'Aún no existe línea autoprogramable alternativa: se trabajan con batería Original Apple OEM o Original usada (99–100%) sin perder datos.'
  }
];

const IPHONE_BATTERY_FAQS = [
  {
    id: 'que-es-condicion',
    question: '¿Qué es la "condición" de la batería en iPhone y qué representa?',
    answer:
      'La condición (Configuración → Batería → Condición y recarga) es el porcentaje de capacidad máxima que conserva la batería comparado con cuando era nueva (100%). Con los ciclos de carga ese valor baja naturalmente. Por debajo del 80% el equipo dura bastante menos, puede bajar el rendimiento para evitar apagones o apagarse de golpe con batería restante. Desde el iPhone XS/XR en adelante, Apple vincula el chip de la batería (BMS) a la placa madre: por eso, cambiar solo la batería física devuelve la autonomía real, pero iOS solo muestra el 100% si se trasplanta el BMS, se usa una pieza autoprogramable o se calibra una pieza original.'
  },
  {
    id: 'impacto-reventa',
    question: '¿Cómo afecta la condición o el aviso de "Pieza desconocida" en el precio de venta?',
    answer:
      'En el uso diario, una batería nueva rinde igual muestre o no el porcentaje en pantalla. Sin embargo, al momento de vender o entregar el iPhone en parte de pago, muchos compradores y locales revisan el "Historial de piezas y servicio". Un equipo con "Pieza desconocida" suele recibir ofertas más bajas porque el comprador no puede comprobar fácilmente la calidad del repuesto. Si pensás vender tu iPhone dentro de los próximos meses, conviene elegir la Opción 2 (100% limpio) o la Opción 4 (Pieza original) para defender su valor de reventa.'
  },
  {
    id: 'autoprogramables',
    question: '¿Qué son las baterías autoprogramables y para qué iPhone existen?',
    answer:
      'Son baterías nuevas con circuito integrado preparado para mostrar el 100% de condición en iOS sin necesidad de migrar el flex con soldadura ni borrar tus datos. Importante: esta tecnología NO existe para iPhone XR, XS, XS Max, SE 2020 ni la serie iPhone 11 (en esos modelos se hace cambio estándar sin condición o traspaso de flex BMS). Las autoprogramables están disponibles para las series iPhone 12, 13, 14 y 15 (y en la serie 16 se trabaja directamente con pieza Original Apple OEM o usada 99–100%).'
  },
  {
    id: 'tiempos-y-garantia',
    question: '¿Cuánto tarda el cambio de batería y qué garantía tiene?',
    answer:
      'El cambio estándar se realiza en 1 a 2 horas en el día. Las modalidades con traspaso de flex BMS o calibración demoran entre 2 y 4 horas según el modelo. Si necesitás una pieza original específica que no esté en stock ese día, la traemos a pedido en 24 a 48 horas. Todas las opciones incluyen 30 días de garantía escrita sobre el repuesto y la mano de obra.'
  }
];

const GENERAL_FAQS = [
  {
    id: 'diagnostico-costo',
    question: '¿El diagnóstico tiene costo si decido no reparar el equipo?',
    answer:
      'No. Revisamos tu celular o notebook en nuestro local de Montes Carballo 943 y te pasamos el presupuesto exacto antes de intervenir el equipo. Si decidís no repararlo, te lo llevás sin cargo.'
  },
  {
    id: 'perdida-datos',
    question: '¿Pierdo mis fotos, chats o archivos al dejar el celular en reparación?',
    answer:
      'En la gran mayoría de las reparaciones de hardware (pantallas, pines de carga, tapas traseras y 3 de las 4 opciones de batería) tus datos no se tocan. La única excepción es el cambio de batería con restauración de sistema (Opción 2) o fallas graves de software, y siempre te avisamos antes para que puedas hacer respaldo.'
  },
  {
    id: 'tercerizacion',
    question: '¿Reparan los equipos en el local o los envían a otro taller?',
    answer:
      'Todas las reparaciones —desde cambios de módulo hasta microsoldadura en placa madre— se hacen en nuestro propio laboratorio en Mar del Plata. Eso nos permite darte tiempos reales en el día y responder directamente por la garantía.'
  },
  {
    id: 'medios-pago',
    question: '¿Qué medios de pago aceptan y hacen descuento en efectivo?',
    answer:
      'Aceptamos efectivo (con 10% de descuento en reparaciones), transferencia bancaria, Mercado Pago / QR y tarjetas de débito y crédito.'
  }
];

export default function TechnicalFAQ() {
  const { setIsQuoteModalOpen, businessConfig } = useData();
  const [activeTab, setActiveTab] = useState('baterias-iphone');
  const [openFaqId, setOpenFaqId] = useState('que-es-condicion');

  const rawWhatsapp =
    businessConfig?.contact?.quotationWhatsapp ||
    businessConfig?.contact?.supportPhone ||
    '5492235444991';
  const whatsappNumber = rawWhatsapp.replace(/[^0-9]/g, '') || '5492235444991';
  const batteryWhatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    '¡Hola montec! Estuve viendo las 4 opciones de cambio de batería de iPhone en la web y quisiera consultar precio y stock para mi modelo.'
  )}`;

  const currentFaqs = activeTab === 'baterias-iphone' ? IPHONE_BATTERY_FAQS : GENERAL_FAQS;

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setOpenFaqId(tab === 'baterias-iphone' ? 'que-es-condicion' : 'diagnostico-costo');
  };

  return (
    <section
      id="dudas"
      className="py-20 px-4 sm:px-6 lg:px-8 relative bg-[#0A0A0A] border-t border-zinc-900 w-full max-w-full overflow-hidden"
    >
      <div className="max-w-6xl mx-auto">
        {/* Encabezado */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <h2 className="text-3xl sm:text-5xl lg:text-[3.25rem] font-heading font-extrabold text-white tracking-[-0.025em] leading-[1.08] mb-3">
              Respuestas claras antes de <span className="text-[#FF5500]">traer tu equipo</span>
            </h2>
            <p className="text-zinc-400 text-sm sm:text-base leading-relaxed">
              Te explicamos sin vueltas cómo funciona cada reparación para que elijas la opción que mejor se adapta a tu uso y presupuesto.
            </p>
          </div>

          {/* Selector de temas (escalable a más guías técnicas) */}
          <div
            role="tablist"
            aria-label="Temas de preguntas frecuentes"
            className="inline-flex p-1 rounded-xl bg-zinc-900 border border-zinc-800 self-start lg:self-auto"
          >
            <button
              role="tab"
              aria-selected={activeTab === 'baterias-iphone'}
              onClick={() => handleTabChange('baterias-iphone')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'baterias-iphone'
                  ? 'bg-[#FF5500] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <BatteryCharging className="w-4 h-4 shrink-0" />
              <span>Baterías iPhone</span>
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'generales'}
              onClick={() => handleTabChange('generales')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === 'generales'
                  ? 'bg-[#FF5500] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <HelpCircle className="w-4 h-4 shrink-0" />
              <span>Dudas Generales</span>
            </button>
          </div>
        </div>

        {/* Contenido Tab 1: Guía completa de Baterías iPhone */}
        {activeTab === 'baterias-iphone' && (
          <div className="space-y-12">
            {/* Bloque 1: Las 4 opciones de cambio de batería */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
                <h3 className="text-xl sm:text-2xl font-heading font-bold text-white">
                  Las 4 opciones de cambio de batería para iPhone
                </h3>
                <span className="text-xs text-zinc-400">
                  Todas incluyen prueba en banco y 30 días de garantía escrita
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {BATTERY_OPTIONS.map((option) => (
                  <article
                    key={option.id}
                    className="rounded-2xl bg-[#121212] border border-zinc-800 hover:border-[#FF5500]/50 p-6 transition-colors flex flex-col justify-between gap-5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <span className="text-xs font-mono font-bold text-[#FF7A33]">
                          {option.step}
                        </span>
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200">
                          {option.tag}
                        </span>
                      </div>

                      <h4 className="text-lg font-heading font-bold text-white leading-snug mb-2">
                        {option.name}
                      </h4>

                      <p className="text-sm text-zinc-300 leading-relaxed mb-4">
                        {option.summary}
                      </p>

                      {/* Datos clave de la modalidad */}
                      <dl className="space-y-2.5 pt-4 border-t border-zinc-800/80 text-xs sm:text-sm">
                        <div className="flex items-start gap-2.5">
                          {option.keepsData ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <dt className="sr-only">Datos del equipo</dt>
                            <dd className={option.keepsData ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                              {option.dataLabel}
                            </dd>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <Cpu className="w-4 h-4 text-[#FF5500] shrink-0 mt-0.5" />
                          <div>
                            <dt className="sr-only">Cómo queda en iOS</dt>
                            <dd className="text-zinc-200">{option.iosResult}</dd>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <Clock className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                          <div>
                            <dt className="sr-only">Tiempo estimado</dt>
                            <dd className="text-zinc-300">Demora estimada: <strong className="text-white">{option.time}</strong></dd>
                          </div>
                        </div>
                      </dl>
                    </div>

                    <p className="text-xs text-zinc-400 pt-3 border-t border-zinc-800/80 leading-relaxed">
                      <strong className="text-zinc-200">Cuándo conviene:</strong> {option.bestFor}
                    </p>
                  </article>
                ))}
              </div>

              {/* Bloque de compatibilidad real por modelo */}
              <div className="mt-6 rounded-2xl bg-zinc-900/80 border border-zinc-800 p-5 sm:p-6">
                <h4 className="text-base sm:text-lg font-heading font-bold text-white mb-4">
                  Compatibilidad de baterías autoprogramables según tu modelo de iPhone
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  {MODEL_COMPATIBILITY.map((row) => (
                    <div key={row.models} className="pt-3 border-t border-zinc-800/80">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-bold text-white">{row.models}</span>
                        <span className="text-xs font-semibold text-[#FF7A33]">{row.status}</span>
                      </div>
                      <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                        {row.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bloque 2: Preguntas frecuentes en acordeón */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-8 space-y-3">
                <h3 className="text-xl sm:text-2xl font-heading font-bold text-white mb-4">
                  Dudas frecuentes sobre condición, reventa y baterías autoprogramables
                </h3>
                {currentFaqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div
                      key={faq.id}
                      className="rounded-2xl bg-[#121212] border border-zinc-800 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        aria-expanded={isOpen}
                        className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-zinc-900/70 transition-colors cursor-pointer"
                      >
                        <span className="text-sm sm:text-base font-bold text-white leading-snug">
                          {faq.question}
                        </span>
                        <ChevronDown
                          className={`w-5 h-5 text-[#FF5500] shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-5 pt-2 text-sm text-zinc-300 leading-relaxed border-t border-zinc-800/70">
                          <p className="max-w-[62ch]">{faq.answer}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Tarjeta lateral de asesoramiento directo */}
              <aside className="lg:col-span-4 rounded-2xl bg-zinc-900/90 border border-zinc-800 p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-white font-heading font-bold text-lg">
                  <ShieldCheck className="w-5 h-5 text-[#FF5500] shrink-0" />
                  <span>¿No sabés cuál elegir para tu iPhone?</span>
                </div>
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Decinos qué modelo tenés y si pensás quedártelo o venderlo pronto. Te recomendamos la opción más conveniente con precio exacto en el acto.
                </p>
                <div className="flex flex-col gap-2.5 pt-2">
                  <a
                    href={batteryWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackWhatsAppClick({
                        source: 'faq_battery_whatsapp',
                        whatsappUrl: batteryWhatsappUrl
                      })
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#FF5500] hover:bg-[#FF6A1A] text-zinc-950 font-extrabold text-sm transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 fill-current" />
                    <span>Consultar por WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      window.history.pushState({}, '', '/');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                      setIsQuoteModalOpen(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 font-semibold text-sm transition-colors cursor-pointer"
                  >
                    <Calculator className="w-4 h-4 text-[#FF5500]" />
                    <span>Ver precios en el cotizador</span>
                  </button>
                </div>
              </aside>
            </div>
          </div>
        )}

        {/* Contenido Tab 2: Dudas Generales del Taller */}
        {activeTab === 'generales' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-8 space-y-3">
              {currentFaqs.map((faq) => {
                const isOpen = openFaqId === faq.id;
                return (
                  <div
                    key={faq.id}
                    className="rounded-2xl bg-[#121212] border border-zinc-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      aria-expanded={isOpen}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-zinc-900/70 transition-colors cursor-pointer"
                    >
                      <span className="text-sm sm:text-base font-bold text-white leading-snug">
                        {faq.question}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-[#FF5500] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 pt-1 text-sm text-zinc-300 leading-relaxed border-t border-zinc-800/70">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <aside className="lg:col-span-4 rounded-2xl bg-zinc-900/90 border border-zinc-800 p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-white font-heading font-bold text-lg">
                <Database className="w-5 h-5 text-[#FF5500] shrink-0" />
                <span>¿Tenés otra consulta técnica?</span>
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Escribinos directamente con el modelo de tu equipo y lo que le pasa. Te respondemos desde el taller sin vueltas.
              </p>
              <a
                href={batteryWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackWhatsAppClick({
                    source: 'faq_general_whatsapp',
                    whatsappUrl: batteryWhatsappUrl
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#FF5500] hover:bg-[#FF6A1A] text-zinc-950 font-extrabold text-sm transition-colors"
              >
                <MessageCircle className="w-4 h-4 fill-current" />
                <span>Hablar con el taller</span>
              </a>
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}
