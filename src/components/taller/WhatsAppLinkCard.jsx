import React, { useState, useEffect, useRef } from 'react';
import { MessageCircle, QrCode, RefreshCw, Unlink, CheckCircle2, AlertTriangle } from 'lucide-react';
import api from '../../services/api';

export default function WhatsAppLinkCard({ isLight = false }) {
  const [waState, setWaState] = useState({
    connected: false,
    status: 'disconnected',
    qrDataUrl: null,
    phone: null,
    name: null,
    error: null
  });
  const [loading, setLoading] = useState(false);
  const pollRef = useRef(null);

  const fetchStatus = async () => {
    try {
      const res = await api.getWhatsAppStatus();
      if (res?.success) {
        setWaState({
          connected: Boolean(res.connected),
          status: res.status || 'disconnected',
          qrDataUrl: res.qrDataUrl || null,
          phone: res.phone || null,
          name: res.name || null,
          error: res.error || null
        });
      }
    } catch {}
  };

  useEffect(() => {
    fetchStatus();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (waState.status === 'connecting' || waState.status === 'qr') {
      pollRef.current = setInterval(fetchStatus, 2500);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [waState.status]);

  const handleConnect = async () => {
    setLoading(true);
    try {
      const res = await api.connectWhatsAppSession();
      if (res?.success) {
        setWaState((prev) => ({
          ...prev,
          connected: Boolean(res.connected),
          status: res.status || 'connecting',
          qrDataUrl: res.qrDataUrl || prev.qrDataUrl,
          phone: res.phone || null,
          name: res.name || null
        }));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      await api.disconnectWhatsAppSession();
      await fetchStatus();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`p-5 rounded-2xl border transition-colors ${
      isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-zinc-950/60 border-zinc-800'
    }`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
            waState.connected ? 'bg-emerald-500/15 text-emerald-500' : 'bg-[#FF5500]/15 text-[#FF5500]'
          }`}>
            <MessageCircle className="w-5 h-5" />
          </div>
          <div>
            <h3 className={`text-sm font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
              WhatsApp Directo (Notificaciones sin abrir pestañas)
            </h3>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Vinculá tu WhatsApp escaneando el QR para enviar avisos directo en segundo plano.
            </p>
          </div>
        </div>

        <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
          waState.connected
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
            : waState.status === 'qr' || waState.status === 'connecting'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              : 'bg-zinc-500/10 border-zinc-500/30 text-zinc-400'
        }`}>
          {waState.connected
            ? `🟢 Conectado (${waState.phone || waState.name || 'Activo'})`
            : waState.status === 'qr'
              ? '📱 Escaneá el QR'
              : waState.status === 'connecting'
                ? '⏳ Generando QR...'
                : '⚪ Desconectado'}
        </span>
      </div>

      {waState.error && (
        <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{waState.error}</span>
        </div>
      )}

      {waState.qrDataUrl && !waState.connected && (
        <div className="mb-4 p-4 rounded-xl bg-white inline-flex flex-col items-center gap-2 border border-slate-200">
          <img src={waState.qrDataUrl} alt="QR WhatsApp" className="w-52 h-52" />
          <span className="text-[11px] font-bold text-slate-700">
            Abrí WhatsApp en tu celular → Dispositivos vinculados → Vincular dispositivo
          </span>
        </div>
      )}

      {waState.connected && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Sesión activa y guardada en base de datos. Los mensajes del taller se envían directo sin abrir el navegador.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!waState.connected ? (
          <button
            type="button"
            onClick={handleConnect}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e64d00] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
            <span>{waState.qrDataUrl ? 'Actualizar QR' : 'Generar QR / Vincular WhatsApp'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDisconnect}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Unlink className="w-4 h-4" />
            <span>Desvincular WhatsApp</span>
          </button>
        )}
        <button
          type="button"
          onClick={fetchStatus}
          className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            isLight ? 'border-slate-300 text-slate-700 hover:bg-slate-50' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-900'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refrescar estado</span>
        </button>
      </div>
    </div>
  );
}
