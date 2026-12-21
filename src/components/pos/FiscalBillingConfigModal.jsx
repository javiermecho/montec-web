import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  RefreshCw, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldCheck, 
  HelpCircle, 
  Save,
  Trash2,
  Building2,
  Receipt,
  Check,
  KeyRound,
  Upload,
  Download,
  Wifi
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import {
  generateAfipCsr,
  uploadAfipCertificate,
  testAfipConnection,
  deactivateAfip
} from '../../services/api';

export default function FiscalBillingConfigModal({ isOpen = true, onClose, isEmbedded = false }) {
  const { businessConfig, updateBusinessConfig, panelTheme } = useData();
  const isLight = panelTheme === 'light';

  const business = businessConfig?.business || {};
  const afip = businessConfig?.afip || {};

  // Estados locales del formulario (sin datos fiscales ficticios)
  const [companyName, setCompanyName] = useState(business.legalName || business.fantasyName || 'MONTEC SERVICIO TÉCNICO');
  const [cuit, setCuit] = useState(business.cuit || '');
  const [iibb, setIibb] = useState(business.iibb || '');
  const [startActivityDate, setStartActivityDate] = useState(business.startActivityDate || '');
  const [ivaCondition, setIvaCondition] = useState(business.ivaCondition || 'Monotributo');
  const [puntoVenta, setPuntoVenta] = useState(String(afip.puntoVenta || 1));

  // Estados de Facturación Electrónica ARCA (Certificado .crt + Clave Privada .key)
  const [environment, setEnvironment] = useState(afip.environment || 'homologacion');
  const [status, setStatus] = useState(afip.status || 'inactive'); // 'active' | 'inactive'
  const [certificateExpiration, setCertificateExpiration] = useState(afip.certificateExpiration || '');
  const [hasCertificate, setHasCertificate] = useState(Boolean(afip.hasCertificate || afip.hasEnvCertificates));
  const [hasPrivateKey, setHasPrivateKey] = useState(Boolean(afip.hasPrivateKey || afip.hasEnvCertificates));
  const [certPemInput, setCertPemInput] = useState('');
  const [keyPemInput, setKeyPemInput] = useState('');
  const [generatedCsrPem, setGeneratedCsrPem] = useState('');

  // Estados de feedback
  const [isGeneratingCsr, setIsGeneratingCsr] = useState(false);
  const [isUploadingCert, setIsUploadingCert] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [toast, setToast] = useState(null); // { type: 'success'|'error', text: '' }
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Evitar que useEffect sobreescriba lo que el usuario está tipeando
  const isInitialized = useRef(false);

  useEffect(() => {
    if (businessConfig && !isInitialized.current) {
      isInitialized.current = true;
      setCompanyName(businessConfig.business?.legalName || businessConfig.business?.fantasyName || 'MONTEC SERVICIO TÉCNICO');
      setCuit(businessConfig.business?.cuit || '');
      setIibb(businessConfig.business?.iibb || '');
      setStartActivityDate(businessConfig.business?.startActivityDate || '');
      setIvaCondition(businessConfig.business?.ivaCondition || 'Monotributo');
      setPuntoVenta(String(businessConfig.afip?.puntoVenta || 1));
      setEnvironment(businessConfig.afip?.environment || 'homologacion');
      setStatus(businessConfig.afip?.status || 'inactive');
      setCertificateExpiration(businessConfig.afip?.certificateExpiration || '');
      setHasCertificate(Boolean(businessConfig.afip?.hasCertificate || businessConfig.afip?.hasEnvCertificates));
      setHasPrivateKey(Boolean(businessConfig.afip?.hasPrivateKey || businessConfig.afip?.hasEnvCertificates));
    }
  }, [businessConfig]);

  // Manejo de la tecla Escape para cerrar
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      } else if (e.key === 'F1') {
        e.preventDefault();
        setShowHelpModal(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const showToastMsg = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Guardar configuración general
  const handleSaveAll = async () => {
    try {
      const cleanCuit = cuit.trim();
      const updated = {
        business: {
          ...(businessConfig?.business || {}),
          legalName: companyName,
          fantasyName: companyName.split(' ')[0] || companyName,
          cuit: cleanCuit,
          iibb: iibb.trim(),
          startActivityDate: startActivityDate,
          ivaCondition: ivaCondition
        },
        afip: {
          ...(businessConfig?.afip || {}),
          status: status,
          environment: environment,
          certificateExpiration: certificateExpiration,
          cuit: cleanCuit,
          puntoVenta: Math.max(1, parseInt(puntoVenta, 10) || 1)
        }
      };

      await updateBusinessConfig(updated);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
      showToastMsg('success', '✅ Configuración fiscal guardada correctamente.');
    } catch (err) {
      showToastMsg('error', 'Error al guardar configuración: ' + err.message);
    }
  };

  // Paso 1: Generar clave privada RSA 2048 (cifrada en DB) + descargar CSR para subir a ARCA
  const handleGenerateCsr = async () => {
    const cleanNum = cuit.replace(/[^0-9]/g, '');
    if (cleanNum.length !== 11) {
      showToastMsg('error', 'Ingresá primero un CUIT válido de 11 dígitos en la columna izquierda.');
      return;
    }

    setIsGeneratingCsr(true);
    try {
      const res = await generateAfipCsr({
        cuit: cleanNum,
        organizationName: companyName || 'MONTEC',
        commonName: `montec-wsfe-${cleanNum}`
      });

      if (res?.success && res.data?.csrPem) {
        const csrText = res.data.csrPem;
        setGeneratedCsrPem(csrText);
        setHasPrivateKey(true);

        // Descargar automáticamente archivo .csr listo para subir al portal de ARCA
        const blob = new Blob([csrText], { type: 'application/pkcs10' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `montec_${cleanNum}.csr`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showToastMsg('success', `✅ CSR descargado (montec_${cleanNum}.csr). Subilo en ARCA y luego cargá el .crt que te devuelva.`);
      } else {
        showToastMsg('error', res?.error || 'No se pudo generar el CSR.');
      }
    } catch (e) {
      showToastMsg('error', 'Error generando CSR: ' + e.message);
    } finally {
      setIsGeneratingCsr(false);
    }
  };

  // Helper para leer archivos .crt / .key desde disco
  const handleReadPemFile = (e, setter) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setter(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  // Paso 2: Subir y validar certificado .crt (y .key opcional si no se generó CSR acá)
  const handleUploadCertificate = async () => {
    const cleanNum = cuit.replace(/[^0-9]/g, '');
    if (cleanNum.length !== 11) {
      showToastMsg('error', 'Ingresá tu CUIT de 11 dígitos antes de guardar el certificado.');
      return;
    }
    if (!certPemInput.trim()) {
      showToastMsg('error', 'Seleccioná o pegá el contenido del archivo .crt descargado desde ARCA.');
      return;
    }

    setIsUploadingCert(true);
    try {
      const res = await uploadAfipCertificate({
        certPem: certPemInput.trim(),
        keyPem: keyPemInput.trim() || undefined,
        cuit: cleanNum,
        puntoVenta: Math.max(1, parseInt(puntoVenta, 10) || 1),
        environment
      });

      if (res?.success && res.data) {
        const d = res.data;
        setStatus('active');
        setHasCertificate(true);
        setHasPrivateKey(true);
        if (d.certificateExpiration) setCertificateExpiration(d.certificateExpiration);
        setCertPemInput('');
        setKeyPemInput('');

        if (d.config) {
          await updateBusinessConfig(d.config);
        } else {
          await updateBusinessConfig({
            business: { ...(businessConfig?.business || {}), cuit: cuit.trim(), iibb: iibb.trim(), legalName: companyName },
            afip: {
              ...(businessConfig?.afip || {}),
              status: 'active',
              environment,
              cuit: cleanNum,
              puntoVenta: Math.max(1, parseInt(puntoVenta, 10) || 1),
              certificateExpiration: d.certificateExpiration || '',
              hasCertificate: true,
              hasPrivateKey: true
            }
          });
        }
        showToastMsg('success', d.message || '✅ Certificado ARCA validado y guardado correctamente.');
      } else {
        showToastMsg('error', res?.error || 'No se pudo validar el certificado.');
      }
    } catch (e) {
      showToastMsg('error', 'Error guardando certificado: ' + e.message);
    } finally {
      setIsUploadingCert(false);
    }
  };

  // Paso 3: Prueba REAL de conexión WSAA + WSFEv1 contra ARCA
  const handleTestRealConnection = async () => {
    setIsTestingConnection(true);
    setTestResult(null);
    try {
      const res = await testAfipConnection({
        cuit: cuit.replace(/[^0-9]/g, ''),
        puntoVenta: Math.max(1, parseInt(puntoVenta, 10) || 1),
        environment,
        cbteTipo: ivaCondition === 'Monotributo' ? 11 : 6
      });
      if (res?.success && res.data?.ready) {
        setTestResult({ ok: true, data: res.data });
        showToastMsg('success', res.data.message || '✅ Conexión REAL con ARCA verificada.');
      } else {
        const errMsg = res?.data?.message || res?.error || 'La prueba de conexión con ARCA no fue exitosa.';
        setTestResult({ ok: false, message: errMsg, data: res?.data });
        showToastMsg('error', errMsg);
      }
    } catch (e) {
      setTestResult({ ok: false, message: e.message });
      showToastMsg('error', 'Error probando conexión ARCA: ' + e.message);
    } finally {
      setIsTestingConnection(false);
    }
  };

  // Desactivar Facturación Electrónica
  const handleDeactivate = async () => {
    if (!window.confirm('¿Seguro que deseás desactivar la Facturación Electrónica oficial de ARCA?')) {
      return;
    }

    try {
      await deactivateAfip({ clearCertificates: false });
      setStatus('inactive');

      updateBusinessConfig({
        afip: {
          ...(businessConfig?.afip || {}),
          status: 'inactive'
        }
      });

      showToastMsg('success', 'Facturación Electrónica desactivada.');
    } catch (e) {
      showToastMsg('error', 'Error al desactivar: ' + e.message);
    }
  };

  if (!isOpen) return null;

  const content = (
    <div className={`w-full max-w-5xl mx-auto rounded-2xl border shadow-2xl overflow-hidden transition-all ${
      isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#101014] border-zinc-800 text-zinc-100'
    }`}>
      
      {/* BARRA SUPERIOR DE LA VENTANA */}
      <div className={`flex items-center justify-between px-6 py-4 border-b select-none ${
        isLight ? 'bg-slate-50/80 border-slate-200' : 'bg-zinc-900/80 border-zinc-800'
      }`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FF5500]/15 text-[#FF5500] border border-[#FF5500]/30 flex items-center justify-center shadow-md">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h3 className={`font-heading font-bold text-base flex items-center gap-2 ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}>
              <span>Facturación Electrónica & Datos Fiscales</span>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-sans font-semibold">
                ARCA & ARBA
              </span>
            </h3>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Configuración de emisor fiscal y vinculación automática para emisión de comprobantes oficiales
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className={`text-xs px-3 py-1.5 rounded-xl border font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              isLight 
                ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300' 
                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
            }`}
            title="Presione F1 para Ayuda"
          >
            <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
            <span>[F1] Ayuda</span>
          </button>

          {typeof onClose === 'function' && (
            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                isLight
                  ? 'hover:bg-slate-200 text-slate-500 border-slate-200'
                  : 'hover:bg-zinc-800 text-zinc-400 hover:text-white border-zinc-800'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* TOAST FLOTANTE */}
      {toast && (
        <div className={`mx-6 mt-4 px-4 py-3 rounded-xl border text-xs font-semibold flex items-center gap-2.5 animate-fadeIn ${
          toast.type === 'success'
            ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
            : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* CUERPO EN 2 COLUMNAS (MARCO IZQUIERDO Y MARCO DERECHO) */}
      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* ============================================================== */}
        {/* COLUMNA 1: DATOS FACTURACIÓN ELECTRÓNICA & ARBA                */}
        {/* ============================================================== */}
        <div className={`lg:col-span-6 p-5 sm:p-6 rounded-2xl border flex flex-col justify-between space-y-5 ${
          isLight ? 'bg-slate-50/70 border-slate-200' : 'bg-[#15151b] border-zinc-800/90'
        }`}>
          <div>
            <div className="flex items-center gap-2 pb-3 mb-4 border-b border-zinc-800/60">
              <Building2 className="w-4 h-4 text-[#FF5500]" />
              <span className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-700' : 'text-zinc-300'
              }`}>
                Datos Facturación Electrónica & ARBA
              </span>
            </div>

            <div className="space-y-4 text-xs sm:text-sm">
              {/* Nombre de Empresa */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Nombre de Empresa / Razón Social:
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="MONTEC SERVICIO TÉCNICO"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950/80 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                />
              </div>

              {/* ID Fiscal / CUIT */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  ID Fiscal (CUIT):
                </label>
                <input
                  type="text"
                  name="fiscal_cuit"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                  value={cuit}
                  onChange={(e) => setCuit(e.target.value)}
                  placeholder="XX-XXXXXXXX-X"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono font-bold transition-colors outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950/80 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                />
              </div>

              {/* Numero Ingresos Brutos (ARBA) */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Número Ingresos Brutos (ARBA / IIBB):
                </label>
                <input
                  type="text"
                  name="fiscal_iibb"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                  value={iibb}
                  onChange={(e) => setIibb(e.target.value)}
                  placeholder="XX-XXXXXXXX-X"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono font-bold transition-colors outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950/80 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                />
                <span className={`text-[11px] block mt-1 ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                  Inscripción en ARBA (Provincia de Buenos Aires).
                </span>
              </div>

              {/* Fecha Inicio Actividades */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Fecha Inicio Actividades:
                </label>
                <input
                  type="date"
                  value={startActivityDate}
                  onChange={(e) => setStartActivityDate(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950/80 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                />
              </div>

              {/* Punto de Venta ARCA */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Punto de Venta habilitado en ARCA:
                </label>
                <input
                  type="number"
                  min="1"
                  max="99999"
                  value={puntoVenta}
                  onChange={(e) => setPuntoVenta(e.target.value)}
                  placeholder="1"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono font-bold transition-colors outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950/80 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                />
              </div>

              {/* Responsabilidad ante el IVA */}
              <div>
                <label className={`block mb-1.5 font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                  Responsabilidad ante el IVA:
                </label>
                <select
                  value={ivaCondition}
                  onChange={(e) => setIvaCondition(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors cursor-pointer outline-none ${
                    isLight 
                      ? 'bg-white border-slate-300 text-slate-900 focus:border-[#FF5500]' 
                      : 'bg-zinc-950 border-zinc-700/80 text-white focus:border-[#FF5500]'
                  }`}
                >
                  <option value="Responsable Inscripto">Responsable Inscripto</option>
                  <option value="Monotributo">Monotributo</option>
                  <option value="Exento">IVA Exento</option>
                  <option value="No Responsable">No Responsable</option>
                </select>
              </div>
            </div>
          </div>

          <div className={`pt-3 text-[11px] border-t flex items-center justify-between ${
            isLight ? 'border-slate-200 text-slate-500' : 'border-zinc-800/80 text-zinc-500'
          }`}>
            <span>Jurisdicción: <strong className={isLight ? 'text-slate-700' : 'text-zinc-300'}>Buenos Aires (ARBA)</strong></span>
            <span>Mar del Plata</span>
          </div>
        </div>

        {/* ============================================================== */}
        {/* COLUMNA 2: FACTURACIÓN ELECTRÓNICA ARCA (WSAA + WSFEv1 DIRECTO) */}
        {/* ============================================================== */}
        <div className={`lg:col-span-6 p-5 sm:p-6 rounded-2xl border flex flex-col justify-between space-y-4 ${
          isLight ? 'bg-slate-50/70 border-slate-200' : 'bg-[#15151b] border-zinc-800/90'
        }`}>
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800/60">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className={`text-xs font-bold uppercase tracking-wider ${
                  isLight ? 'text-slate-700' : 'text-zinc-300'
                }`}>
                  ARCA Directo (WSAA + WSFEv1)
                </span>
              </div>
              <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                status === 'active' && hasCertificate && hasPrivateKey && cuit.replace(/[^0-9]/g, '').length === 11
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
              }`}>
                {status === 'active' && hasCertificate && hasPrivateKey && cuit.replace(/[^0-9]/g, '').length === 11
                  ? `Activo (${environment === 'produccion' ? 'PROD' : 'HOMO'})`
                  : 'No configurado'}
              </span>
            </div>

            {/* ESTADO Y AMBIENTE */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <div className={`text-xl font-heading font-black tracking-tight ${
                  status === 'active' && hasCertificate && hasPrivateKey ? 'text-emerald-400' : 'text-amber-400'
                }`}>
                  {status === 'active' && hasCertificate && hasPrivateKey ? 'Certificado Activo' : 'Falta Certificado'}
                </div>
                <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  {hasCertificate && certificateExpiration
                    ? <>Vence: <strong className="font-mono">{certificateExpiration}</strong></>
                    : <>Clave privada: <strong>{hasPrivateKey ? 'Cargada' : 'Pendiente'}</strong> • .crt: <strong>{hasCertificate ? 'Cargado' : 'Pendiente'}</strong></>}
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Ambiente ARCA:
                </label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-bold outline-none cursor-pointer ${
                    environment === 'produccion'
                      ? (isLight ? 'bg-emerald-50 border-emerald-400 text-emerald-900' : 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200')
                      : (isLight ? 'bg-amber-50 border-amber-400 text-amber-900' : 'bg-amber-950/40 border-amber-500/50 text-amber-200')
                  }`}
                >
                  <option value="homologacion">Homologación (Pruebas sin valor fiscal)</option>
                  <option value="produccion">Producción (Facturación Oficial)</option>
                </select>
              </div>
            </div>

            {/* PASO 1: GENERAR CSR */}
            <div className={`p-3.5 rounded-xl border space-y-2 ${
              isLight ? 'bg-white border-slate-200' : 'bg-zinc-950/60 border-zinc-800'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#FF5500]" />
                  <span>Paso 1: Generar Pedido de Certificado (.csr)</span>
                </span>
                <button
                  type="button"
                  onClick={handleGenerateCsr}
                  disabled={isGeneratingCsr}
                  className="px-3 py-1.5 rounded-lg bg-[#FF5500] hover:bg-[#FF6600] text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingCsr ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{isGeneratingCsr ? 'Generando...' : 'Generar y Descargar .csr'}</span>
                </button>
              </div>
              <p className={`text-[11px] leading-snug ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Genera tu clave privada RSA 2048 cifrada en PostgreSQL y descarga el archivo <code className="font-mono">.csr</code> para subir en ARCA → <em>Administración de Certificados Digitales</em>.
              </p>
              {generatedCsrPem && (
                <div className="text-[10px] text-emerald-400 font-semibold">
                  ✅ CSR generado y descargado. Ahora subilo en ARCA para bajar tu archivo .crt.
                </div>
              )}
            </div>

            {/* PASO 2: SUBIR .CRT (Y .KEY OPCIONAL) */}
            <div className={`p-3.5 rounded-xl border space-y-2.5 ${
              isLight ? 'bg-white border-slate-200' : 'bg-zinc-950/60 border-zinc-800'
            }`}>
              <span className="text-xs font-bold flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                <span>Paso 2: Cargar Certificado emitido por ARCA (.crt)</span>
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className={`px-3 py-2 rounded-lg border border-dashed text-[11px] font-semibold text-center cursor-pointer transition-colors ${
                  certPemInput
                    ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                    : (isLight ? 'border-slate-300 hover:bg-slate-50 text-slate-700' : 'border-zinc-700 hover:bg-zinc-900 text-zinc-300')
                }`}>
                  <span>{certPemInput ? '✅ .crt cargado (clic para cambiar)' : 'Seleccionar archivo .crt'}</span>
                  <input type="file" accept=".crt,.pem,.cer,.txt" onChange={(e) => handleReadPemFile(e, setCertPemInput)} className="hidden" />
                </label>

                <label className={`px-3 py-2 rounded-lg border border-dashed text-[11px] font-semibold text-center cursor-pointer transition-colors ${
                  keyPemInput
                    ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                    : (isLight ? 'border-slate-300 hover:bg-slate-50 text-slate-500' : 'border-zinc-700 hover:bg-zinc-900 text-zinc-400')
                }`}>
                  <span>{keyPemInput ? '✅ .key cargada' : (hasPrivateKey ? 'Clave .key ya guardada (opcional)' : 'Seleccionar archivo .key')}</span>
                  <input type="file" accept=".key,.pem,.txt" onChange={(e) => handleReadPemFile(e, setKeyPemInput)} className="hidden" />
                </label>
              </div>

              <textarea
                rows={2}
                value={certPemInput}
                onChange={(e) => setCertPemInput(e.target.value)}
                placeholder="...o pegá aquí el contenido de -----BEGIN CERTIFICATE-----"
                className={`w-full px-3 py-1.5 rounded-lg border text-[11px] font-mono outline-none ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-800' : 'bg-zinc-900 border-zinc-700 text-zinc-200'
                }`}
              />

              <button
                type="button"
                onClick={handleUploadCertificate}
                disabled={isUploadingCert || !certPemInput.trim()}
                className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                {isUploadingCert ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{isUploadingCert ? 'Validando certificado...' : 'Validar y Guardar Certificado en PostgreSQL'}</span>
              </button>
            </div>

            {/* RESULTADO DE TEST REAL */}
            {testResult && (
              <div className={`p-3 rounded-xl border text-[11px] space-y-1 ${
                testResult.ok
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}>
                <div className="font-bold">{testResult.ok ? '✅ ARCA Respondió Correctamente' : '❌ Error en Conexión ARCA'}</div>
                <div>{testResult.data?.message || testResult.message}</div>
                {testResult.data?.serverStatus && (
                  <div className="font-mono text-[10px] opacity-85">
                    App: {testResult.data.serverStatus.appServer} • DB: {testResult.data.serverStatus.dbServer} • Auth: {testResult.data.serverStatus.authServer}
                  </div>
                )}
                {Array.isArray(testResult.data?.puntosVenta) && testResult.data.puntosVenta.length > 0 && (
                  <div className="font-mono text-[10px] opacity-90">
                    PVs habilitados: {testResult.data.puntosVenta.map(p => `#${p.nro} (${p.emisionTipo})`).join(', ')}
                  </div>
                )}
                {testResult.data?.ultimoComprobante && !testResult.data.ultimoComprobante.error && (
                  <div className="font-mono text-[10px] opacity-90">
                    Último comprobante autorizado en PV {testResult.data.ultimoComprobante.puntoVenta}: N° {testResult.data.ultimoComprobante.ultimoNro}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PASO 3: PROBAR CONEXIÓN REAL Y DESACTIVAR */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleTestRealConnection}
              disabled={isTestingConnection}
              className="py-2.5 px-3 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md disabled:opacity-50"
            >
              {isTestingConnection ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
              <span>{isTestingConnection ? 'Probando WSAA/WSFE...' : 'Probar Conexión ARCA'}</span>
            </button>

            <button
              type="button"
              onClick={handleDeactivate}
              className="py-2.5 px-3 rounded-xl font-bold text-xs bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition-colors cursor-pointer border border-rose-500/30 flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>Desactivar ARCA</span>
            </button>
          </div>
        </div>

      </div>

      {/* BOTONES DE PIE: SALIR [ESC] Y GUARDAR */}
      <div className={`px-6 py-4 border-t flex items-center justify-between ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-zinc-900/60 border-zinc-800'
      }`}>
        <button
          type="button"
          onClick={onClose}
          className={`px-5 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition-colors cursor-pointer border flex items-center gap-2 ${
            isLight
              ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
              : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border-zinc-700'
          }`}
        >
          <span>Salir [Esc]</span>
        </button>

        <button
          type="button"
          onClick={handleSaveAll}
          className={`px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer flex items-center gap-2 shadow-lg ${
            savedSuccess
              ? 'bg-emerald-600 text-white shadow-emerald-600/30'
              : 'bg-[#FF5500] hover:bg-[#FF6600] text-white shadow-[0_0_20px_rgba(255,85,0,0.4)] hover:shadow-[0_0_30px_rgba(255,85,0,0.6)] hover:-translate-y-0.5'
          }`}
        >
          {savedSuccess ? (
            <>
              <Check className="w-4 h-4" />
              <span>¡Guardado!</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Guardar Cambios</span>
            </>
          )}
        </button>
      </div>

      {/* MODAL DE AYUDA F1 */}
      {showHelpModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className={`border rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4 ${
            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-[#15151b] border-zinc-800 text-white'
          }`}>
            <div className="flex items-center justify-between border-b pb-3 border-zinc-800">
              <h4 className="font-bold text-sm text-amber-400 flex items-center gap-2">
                <HelpCircle className="w-4 h-4" />
                Guía de Activación - Facturación Electrónica ARCA
              </h4>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`text-xs space-y-3 leading-relaxed ${isLight ? 'text-slate-600' : 'text-zinc-300'}`}>
              <p>
                <strong>1. ¿Qué hace el robot automático?</strong><br />
                Ingresa con tu CUIT y Clave Fiscal al portal oficial de ARCA (ex-AFIP), genera un computador fiscal seguro para Montec y suscribe el servicio de Web Services de Facturación Electrónica (WSFE).
              </p>
              <p>
                <strong>2. ¿Qué vigencia tiene el certificado?</strong><br />
                Los certificados digitales de ARCA se emiten con una validez legal de <strong>2 años</strong>. Cuando esté próximo a vencer, presioná <em>"Renovar certificados de ARCA"</em> para renovarlo automáticamente sin interrumpir la emisión de comprobantes.
              </p>
              <p>
                <strong>3. ARBA (Ingresos Brutos):</strong><br />
                Para contribuyentes en la Provincia de Buenos Aires, el número de Ingresos Brutos suele coincidir con el CUIT. Se incluye en el encabezado de las Facturas A, B y C emitidas desde el Punto de Venta.
              </p>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF6600] text-white font-bold text-xs shadow-md"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );

  if (isEmbedded) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fadeIn overflow-y-auto">
      {content}
    </div>
  );
}
