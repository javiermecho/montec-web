import React, { useState, useEffect } from 'react';
import api from '../../services/api';

export default function WhatsAppConfirmModal({ isOpen, onClose, phone = '', customerName = 'Cliente', initialMessage = '', fallbackUrl = '' }) {
  const [message, setMessage] = useState(initialMessage);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    setMessage(initialMessage || '');
    setSending(false);
    setErrorMsg(null);
  }, [initialMessage, isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-700 bg-zinc-900 text-white shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h3 className="text-base font-black text-white">Confirmar envío de WhatsApp</h3>
            <p className="text-xs text-zinc-400">
              Para: <strong className="text-emerald-400">{customerName}</strong> ({phone})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white text-sm font-bold px-2 py-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-zinc-300">Mensaje a enviar (podés editarlo):</label>
          <textarea
            rows={7}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-xl bg-zinc-950 border border-zinc-700 focus:border-[#FF5500] px-3.5 py-2.5 text-sm text-white outline-none leading-relaxed"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>⚠️ {errorMsg}</span>
            {fallbackUrl && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
                }}
                className="underline font-bold text-white cursor-pointer"
              >
                Abrir en navegador
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer transition-colors"
          >
            Omitir envío
          </button>
          <button
            type="button"
            disabled={sending || !message.trim()}
            onClick={async () => {
              setSending(true);
              setErrorMsg(null);
              try {
                await api.sendWhatsAppDirect(phone, message, customerName);
                onClose();
              } catch (err) {
                setSending(false);
                setErrorMsg(err?.message || 'No se pudo enviar por WhatsApp directo.');
              }
            }}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer transition-colors"
          >
            {sending ? 'Enviando...' : 'Confirmar y enviar'}
          </button>
        </div>
      </div>
    </div>
  );
}
