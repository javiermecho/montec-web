import React, { useState, useEffect } from 'react';
import { Edit3, Save, Sparkles, X, Paintbrush } from 'lucide-react';
import { instagramAdminApi } from '../../../services/instagramAdminApi';

function toLocalDatetimeInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export default function InstagramQueueEditModal({
  item,
  onClose,
  isLight,
  onSaved,
  onReopenInCanvasEditor
}) {
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [writingAi, setWritingAi] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (item) {
      setTitle(item.title || '');
      setCaption(item.caption || '');
      setScheduledAt(toLocalDatetimeInput(item.scheduledAt));
      setError('');
    }
  }, [item]);

  if (!item) return null;

  const inputCls = isLight
    ? 'w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-orange-500 focus:outline-none'
    : 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none';

  const handleAiCaption = async () => {
    setWritingAi(true);
    setError('');
    try {
      const res = await instagramAdminApi.generateAiCaption({
        title,
        type: item.type,
        notes: title || caption
      });
      if (res.caption) setCaption(res.caption);
    } catch (err) {
      setError(err.message);
    } finally {
      setWritingAi(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      await instagramAdminApi.updateQueuedItem(item.id, {
        title: title.trim() || item.title,
        caption: item.type === 'story' ? '' : caption,
        scheduledAt: scheduledAt || null
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err.message || 'Error guardando cambios.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto ${
          isLight ? 'bg-white border-zinc-200 text-zinc-900' : 'bg-zinc-900 border-zinc-700 text-zinc-100'
        }`}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold flex items-center gap-2">
            <Edit3 className="w-4 h-4 text-orange-400" />
            Editar publicación en Cola ({item.type.toUpperCase()})
          </h3>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            className="p-1.5 rounded-lg hover:bg-zinc-800/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {item.previewUrl && (
          <div className="flex items-center gap-3 p-2.5 rounded-xl border border-zinc-800 bg-zinc-950/50">
            <img
              src={item.previewUrl}
              alt={item.title}
              className="w-16 h-20 object-cover rounded-lg border border-zinc-700 bg-black shrink-0"
            />
            <div className="flex-1 space-y-1.5">
              <p className="text-xs text-zinc-400">
                Podés cambiar título, fecha o caption acá mismo, o reabrir esta imagen en el Editor Visual para mover textos/logo o modificarla con IA.
              </p>
              {item.type !== 'carousel' && (
                <button
                  type="button"
                  onClick={() => {
                    onReopenInCanvasEditor(item);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/20 border border-orange-500/50 hover:bg-orange-500/30 text-orange-300 text-xs font-bold"
                >
                  <Paintbrush className="w-3.5 h-3.5" /> Reabrir imagen en Editor Visual
                </button>
              )}
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1 text-zinc-400">
            Título interno (se muestra en el Calendario)
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1 text-zinc-400">
            Fecha y hora exacta (vacío = turno automático del Autopiloto)
          </label>
          <div className="flex gap-2">
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className={inputCls}
            />
            {scheduledAt && (
              <button
                type="button"
                onClick={() => setScheduledAt('')}
                className="px-3 rounded-xl border border-zinc-700 text-xs text-zinc-400 hover:text-white"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>

        {item.type !== 'story' && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Descripción del Post (Caption)
              </label>
              <button
                type="button"
                disabled={writingAi}
                onClick={handleAiCaption}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-400 hover:text-purple-300 disabled:opacity-50"
              >
                <Sparkles className={`w-3.5 h-3.5 ${writingAi ? 'animate-spin' : ''}`} />
                {writingAi ? 'Redactando...' : 'Redactar con IA'}
              </button>
            </div>
            <textarea
              rows={4}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className={inputCls}
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-zinc-700 text-xs font-bold hover:bg-zinc-800/40"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-zinc-950 text-xs font-extrabold"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  );
}
