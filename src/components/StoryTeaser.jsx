import React from 'react';
import { History, ArrowRight, Sparkles } from 'lucide-react';

export default function StoryTeaser({ onOpenStory }) {
  const handleNavigate = (e) => {
    if (e) e.preventDefault();
    if (onOpenStory) {
      onOpenStory();
    } else {
      window.history.pushState({}, '', '/historia');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <section className="py-10 px-4 sm:px-6 lg:px-8 bg-zinc-950/40 border-y border-zinc-900 w-full max-w-full overflow-hidden">
      <div className="max-w-6xl mx-auto">
        <div 
          onClick={handleNavigate}
          className="group relative rounded-2xl bg-zinc-900/95 border border-zinc-800 hover:border-[#FF5500]/50 p-5 sm:p-6 shadow-xl shadow-black/50 transition-all duration-200 flex flex-col md:flex-row md:items-center justify-between gap-5 cursor-pointer"
        >
          <div className="flex items-start sm:items-center gap-4 relative z-10">
            <div className="w-12 h-12 rounded-xl bg-[#FF5500]/10 border border-[#FF5500]/30 flex items-center justify-center text-[#FF5500] shrink-0 group-hover:bg-[#FF5500] group-hover:text-zinc-950 transition-colors duration-200">
              <History className="w-6 h-6" />
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold text-[#FF7A33]">
                  Quiénes Somos • 12 Años
                </span>
                <span className="text-xs text-zinc-400 hidden sm:inline">•</span>
                <span className="text-xs text-zinc-400 hidden sm:inline">Trayectoria y Oficio</span>
              </div>
              <h3 className="text-base sm:text-lg font-heading font-bold text-white group-hover:text-[#FF7A33] transition-colors">
                El camino que forjó a montec: la historia de Javier Villar
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1 leading-relaxed">
                De los primeros pasos en Mechongué al laboratorio de microelectrónica en Mar del Plata.
              </p>
            </div>
          </div>

          <div className="relative z-10 self-start md:self-auto shrink-0">
            <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 group-hover:bg-[#FF5500] text-zinc-100 group-hover:text-zinc-950 font-bold text-xs shadow-md transition-colors">
              <span>Leer historia completa</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
