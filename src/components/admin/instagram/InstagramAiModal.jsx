import React, { useState, useEffect } from 'react';
import { Wand2, Sparkles, X, Image as ImageIcon } from 'lucide-react';
import { instagramAdminApi } from '../../../services/instagramAdminApi';

const PROMPTS_CREAR = [
  'Técnico reparando pantalla de iPhone 15 en mesa de laboratorio moderna con herramientas de precisión y luz cálida naranja',
  'Notebook gamer abierta en escritorio técnico recibiendo limpieza interna y pasta térmica nueva, iluminación profesional',
  'Primer plano cinematográfico de smartphone moderno cargando sobre escritorio oscuro elegante con reflejos naranjas',
  'Accesorios tecnológicos premium: cargador rápido, cable trenzado y vidrio templado sobre mesa negra minimalista'
];

const PROMPTS_MODIFICAR = [
  'Mantené el equipo/producto intacto y cambiá el fondo por un escritorio técnico oscuro minimalista con luz ambiental naranja suave',
  'Mejorá la iluminación, nitidez y contraste como fotografía comercial de estudio profesional, sin deformar el equipo',
  'Eliminá el desorden y objetos del fondo dejando una superficie limpia gris oscura desenfocada tipo bokeh profesional',
  'Dale estética publicitaria moderna con fondo negro mate, reflejos sutiles y realce en los detalles del dispositivo'
];

function imageObjToBase64(img) {
  const c = document.createElement('canvas');
  const maxSide = 1280;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxSide || h > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.9);
}

export default function InstagramAiModal({
  open,
  onClose,
  isLight,
  format,
  currentPhotoImg,
  onImageReady
}) {
  const [tab, setTab] = useState(currentPhotoImg ? 'edit' : 'create');
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTab(currentPhotoImg ? 'edit' : 'create');
      setError('');
    }
  }, [open, currentPhotoImg]);

  if (!open) return null;

  const inputCls = isLight
    ? 'w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-purple-500 focus:outline-none'
    : 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white focus:border-purple-500 focus:outline-none';

  const handleRun = async () => {
    if (!prompt.trim()) {
      setError(
        tab === 'edit'
          ? 'Escribí qué modificación querés aplicar sobre tu foto.'
          : 'Describí qué imagen querés que genere la IA.'
      );
      return;
    }
    if (tab === 'edit' && !currentPhotoImg) {
      setError('Primero subí una foto real en el editor para poder modificarla.');
      return;
    }

    setGenerating(true);
    setError('');
    try {
      let res;
      if (tab === 'edit') {
        const imageBase64 = imageObjToBase64(currentPhotoImg);
        res = await instagramAdminApi.editAiImage({
          imageBase64,
          prompt: prompt.trim(),
          format
        });
      } else {
        res = await instagramAdminApi.generateAiImage({
          prompt: prompt.trim(),
          format
        });
      }

      const img = await new Promise((resolve, reject) => {
        const obj = new Image();
        obj.onload = () => resolve(obj);
        obj.onerror = () => reject(new Error('No se pudo decodificar la imagen generada.'));
        obj.src = res.imageBase64;
      });

      onImageReady({
        img,
        provider: res.provider || 'IA',
        prompt: prompt.trim(),
        mode: tab
      });
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo procesar la imagen con IA.');
    } finally {
      setGenerating(false);
    }
  };

  const presets = tab === 'edit' ? PROMPTS_MODIFICAR : PROMPTS_CREAR;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-xl rounded-2xl border p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto ${
          isLight ? 'bg-white border-zinc-200 text-zinc-900' : 'bg-zinc-900 border-zinc-700 text-zinc-100'
        }`}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-purple-400" />
            Estudio IA · Generar o Modificar Imagen
          </h3>
          <button
            type="button"
            onClick={() => !generating && onClose()}
            className="p-1.5 rounded-lg hover:bg-zinc-800/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector de modo: Crear vs Modificar foto real */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={() => {
              setTab('create');
              setError('');
            }}
            className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              tab === 'create'
                ? 'bg-purple-500/20 border-purple-500 text-purple-300'
                : isLight
                ? 'border-zinc-200 text-zinc-600'
                : 'border-zinc-800 text-zinc-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Crear desde cero
          </button>
          <button
            type="button"
            disabled={generating || !currentPhotoImg}
            onClick={() => {
              setTab('edit');
              setError('');
            }}
            className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-40 ${
              tab === 'edit'
                ? 'bg-pink-500/20 border-pink-500 text-pink-300'
                : isLight
                ? 'border-zinc-200 text-zinc-600'
                : 'border-zinc-800 text-zinc-400'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" /> Modificar foto actual
          </button>
        </div>

        {tab === 'edit' && currentPhotoImg && (
          <div className="flex items-center gap-3 p-2.5 rounded-xl border border-pink-500/30 bg-pink-500/10">
            <img
              src={currentPhotoImg.src}
              alt="Foto base"
              className="w-14 h-14 rounded-lg object-cover border border-zinc-700 shrink-0"
            />
            <p className="text-xs text-zinc-300">
              La IA tomará esta foto real como base y aplicará los cambios que pidas (fondo, luz, limpieza visual) manteniendo el producto.
            </p>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5 text-zinc-400">
            {tab === 'edit' ? '¿Qué querés modificar en esta foto?' : '¿Qué imagen querés que cree la IA?'}
          </label>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              tab === 'edit'
                ? 'Ej: Dejá el celular intacto, sacá el desorden del fondo y poné un escritorio oscuro con luz naranja...'
                : 'Ej: Un celular iPhone siendo reparado en un taller técnico moderno con luces naranjas...'
            }
            className={inputCls}
            disabled={generating}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold text-zinc-400">Presets rápidos para Montec:</span>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((idea, i) => (
              <button
                key={i}
                type="button"
                disabled={generating}
                onClick={() => setPrompt(idea)}
                className={`text-left text-[11px] px-2.5 py-1.5 rounded-lg border transition ${
                  isLight
                    ? 'border-zinc-200 hover:border-purple-400 bg-zinc-50 text-zinc-700'
                    : 'border-zinc-800 hover:border-purple-500/60 bg-zinc-950 text-zinc-300'
                }`}
              >
                ✨ {idea.slice(0, 56)}...
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-zinc-700 text-xs font-bold hover:bg-zinc-800/50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={generating}
            onClick={handleRun}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-700 hover:to-pink-600 disabled:opacity-50 text-white text-xs font-extrabold shadow-lg"
          >
            <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
            {generating
              ? 'Procesando con IA (10-25 seg)...'
              : tab === 'edit'
              ? 'Modificar foto ahora'
              : 'Generar imagen'}
          </button>
        </div>
      </div>
    </div>
  );
}
