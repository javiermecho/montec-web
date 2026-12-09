import React, { useState, useEffect } from 'react';
import { MessageSquare, RefreshCw, Search, CheckCheck, Check, AlertTriangle } from 'lucide-react';
import api from '../../services/api';
import { useData } from '../../context/DataContext';

export default function WhatsAppHistoryTab() {
  const { panelTheme } = useData();
  const isLight = panelTheme === 'light';
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');

  const loadLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await api.getWhatsAppHistory(150);
      setLogs(rows);
    } catch (err) {
      setError(err?.message || 'Error al cargar historial');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const filtered = logs.filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(l.customer_name || '').toLowerCase().includes(q) ||
      String(l.phone || '').toLowerCase().includes(q) ||
      String(l.message || '').toLowerCase().includes(q)
    );
  });

  const deliveredCount = logs.filter((l) => l.status === 'delivered' || l.status === 'read').length;
  const sentCount = logs.filter((l) => l.status === 'sent').length;
  const failedCount = logs.filter((l) => l.status === 'failed').length;

  const renderStatusBadge = (status, errMsg) => {
    if (status === 'read') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">
          <CheckCheck className="w-3.5 h-3.5" /> Leído
        </span>
      );
    }
    if (status === 'delivered') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
          <CheckCheck className="w-3.5 h-3.5" /> Entregado
        </span>
      );
    }
    if (status === 'sent') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
          <Check className="w-3.5 h-3.5" /> Enviado
        </span>
      );
    }
    return (
      <span
        title={errMsg || 'Error al enviar'}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30"
      >
        <AlertTriangle className="w-3.5 h-3.5" /> Error
      </span>
    );
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <h2 className={`text-lg font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Historial de WhatsApp Enviados
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Seguimiento en vivo de mensajes enviados por Baileys y confirmación de entrega.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e64d00] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-3 gap-3">
        <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-zinc-900/70 border-zinc-800'}`}>
          <div className="text-[11px] font-bold text-emerald-500 uppercase">Entregados / Leídos</div>
          <div className={`text-2xl font-black mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>{deliveredCount}</div>
        </div>
        <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-zinc-900/70 border-zinc-800'}`}>
          <div className="text-[11px] font-bold text-amber-500 uppercase">Enviados (pendiente acuse)</div>
          <div className={`text-2xl font-black mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>{sentCount}</div>
        </div>
        <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-zinc-900/70 border-zinc-800'}`}>
          <div className="text-[11px] font-bold text-rose-500 uppercase">Con Error</div>
          <div className={`text-2xl font-black mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>{failedCount}</div>
        </div>
      </div>

      {/* Buscador */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cliente, teléfono o contenido del mensaje..."
          className={`w-full pl-10 pr-4 py-2.5 rounded-xl border text-xs outline-none ${
            isLight
              ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]'
              : 'bg-zinc-900 border-zinc-700 text-white focus:border-[#FF5500]'
          }`}
        />
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs">
          ⚠️ {error}
        </div>
      )}

      {/* Tabla */}
      <div className={`rounded-2xl border overflow-hidden ${isLight ? 'bg-white border-slate-200' : 'bg-zinc-900/70 border-zinc-800'}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className={`border-b text-[11px] uppercase ${isLight ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-zinc-950/70 border-zinc-800 text-zinc-400'}`}>
                <th className="py-3 px-4">Fecha / Hora</th>
                <th className="py-3 px-4">Cliente / Teléfono</th>
                <th className="py-3 px-4">Mensaje</th>
                <th className="py-3 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-zinc-800/80'}`}>
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-zinc-500">Cargando historial...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-zinc-500">Todavía no hay envíos registrados.</td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-zinc-800/30'}>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-zinc-400">
                      {new Date(item.created_at).toLocaleString('es-AR', {
                        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                      })}
                    </td>
                    <td className="py-3 px-4">
                      <div className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        {item.customer_name || 'Cliente'}
                      </div>
                      <div className="font-mono text-[11px] text-emerald-500">{item.phone}</div>
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <p className={`line-clamp-2 whitespace-pre-line leading-snug ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                        {item.message}
                      </p>
                      {item.error_message && (
                        <p className="text-[11px] text-rose-400 mt-1">Error: {item.error_message}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {renderStatusBadge(item.status, item.error_message)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
