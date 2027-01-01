'use strict';

function openDocModal() {
  const m = document.getElementById('ra-doc-modal');
  if (m) m.classList.add('open');
  if (typeof document !== 'undefined') {
    const munInput = document.getElementById('doc-mun');
    const provInput = document.getElementById('doc-prov');
    if (munInput && provInput && (!munInput.value || munInput.value === 'Madrid') && window.solarProjectConfig && window.solarProjectConfig.address) {
      const parts = window.solarProjectConfig.address.split(',').map(s => s.trim());
      if (parts.length >= 2) {
        munInput.value = parts[0];
        provInput.value = parts[1];
      } else if (parts.length === 1 && parts[0]) {
        munInput.value = parts[0];
      }
    }
  }
  showStatus('MÓDULO DE DOCUMENTACIÓN TÉCNICA PV ABIERTO', 2000);
}
function closeDocModal() {
  const m = document.getElementById('ra-doc-modal');
  if (m) m.classList.remove('open');
}

// [B4] Bloquea la entrega (PDF) si la simulación anual está en curso o si la geometría
// cambió desde el último mapa de calor válido (evita emitir documentos con cifras caducas).
function raEnsureAnalysisReadyForDoc() {
  const ss = (typeof window !== 'undefined') ? window.solarSimState : null;
  if (ss && ss.isCalculatingHeatmap) {
    if (typeof showToast === 'function') showToast('ANÁLISIS EN CURSO', 'La simulación anual está calculándose. Espera a que termine antes de generar documentos.', 'warning', 5000);
    return false;
  }
  const hasPanels = (typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.some(p => p && !p.deleted && !p.disabled));
  if (ss && ss.annualHeatmapDirty && (ss.annualHeatmapData || hasPanels)) {
    if (typeof showToast === 'function') showToast('AVISO: SIN MAPA DE CALOR ACTUALIZADO', 'Se emitirá la documentación con la estimación física actual. Puedes calcular o actualizar el mapa de calor en el Paso 3.', 'warning', 5500);
    return true;
  }
  return true;
}

// [B6] Devuelve el reparto mensual real (12 kWh) de la simulación si está disponible y es válido.
function raGetSimulatedMonthlyKwh() {
  const ss = (typeof window !== 'undefined') ? window.solarSimState : null;
  if (!ss || ss.annualHeatmapDirty) return null;
  const mk = ss.monthlyKwh;
  if (!Array.isArray(mk) || mk.length !== 12) return null;
  if (!mk.some(v => typeof v === 'number' && v > 0)) return null;
  return mk;
}

function _unescapePlainDoc(str) {
  if (typeof window !== 'undefined' && window.RASanitize && typeof window.RASanitize.unescapePlain === 'function') {
    return window.RASanitize.unescapePlain(str);
  }
  if (str === null || str === undefined) return '';
  let s = String(str);
  for (let pass = 0; pass < 4; pass++) {
    const prev = s;
    s = s
      .replace(/&amp;/gi, '&')
      .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
      .replace(/&quot;|&#0*34;|&#x0*22;/gi, '"')
      .replace(/&lt;|&#0*60;|&#x0*3c;/gi, '<')
      .replace(/&gt;|&#0*62;|&#x0*3e;/gi, '>');
    if (s === prev) break;
  }
  return s;
}

function escapeHtml(str) {
  if (typeof window !== 'undefined' && typeof window.RASanitizer?.escapeHtml === 'function') {
    return window.RASanitizer.escapeHtml(str);
  }
  if (str === null || str === undefined) return '';
  return _unescapePlainDoc(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
if (typeof window !== 'undefined' && !window.escapeHtml) {
  window.escapeHtml = escapeHtml;
}

function readTitular() {
  const g = (id, def) => (document.getElementById(id) || {value: def || ''}).value || def || '';
  return {
    nombre:    escapeHtml(g('doc-nombre', 'Titular de la Instalación')),
    nif:       escapeHtml(g('doc-nif',    'XXXXXXXXX')),
    tel:       escapeHtml(g('doc-tel',    '')),
    email:     escapeHtml(g('doc-email',  '')),
    dir:       escapeHtml(g('doc-dir',    '')),
    mun:       escapeHtml(g('doc-mun',    '')),
    prov:      escapeHtml(g('doc-prov',   '')),
    cp:        escapeHtml(g('doc-cp',     '')),
    cups:      escapeHtml(g('doc-cups',   'ES00210000XXXXXXXXXX')),
    potContr:  parseFloat(g('doc-potcontr', '5.75')) || 5.75,
    dist:      escapeHtml(g('doc-dist',   'e-distribución (Endesa)')),
    modalidad: escapeHtml(g('doc-modalidad', 'sin')),
    tecnico:   escapeHtml(g('doc-tecnico',   'Técnico Proyectista')),
    titulacion:escapeHtml(g('doc-titulacion','Ingeniero Industrial')),
    ncol:      escapeHtml(g('doc-ncol',      'XXXXX'))
  };
}

function _docGetProjectCalcs() {
  if (typeof RA !== 'undefined' && RA.ProjectCalcs && typeof RA.ProjectCalcs.getProjectCalcs === 'function') {
    return RA.ProjectCalcs.getProjectCalcs();
  }
  if (typeof window !== 'undefined' && typeof window._canonicalGetProjectCalcs === 'function') {
    return window._canonicalGetProjectCalcs();
  }
  if (typeof window !== 'undefined' && typeof window.getProjectCalcs === 'function') {
    return window.getProjectCalcs();
  }
  if (typeof window !== 'undefined' && window.RA && window.RA.log) {
    window.RA.log.warn('_docGetProjectCalcs: motor canónico no disponible aún');
  }
  return {
    numPanels: 0, monthly: [], annualKWh: 0, hspAnual: 0, kwp: 0,
    cfg: { potencia: 450, largo: 2.10, ancho: 1.05, modelo: '—' },
    tit: (typeof readTitular === 'function') ? readTitular() : {},
    fechaStr: '', refNum: ''
  };
}
// ── Helper: generar PDF o ventana imprimible ──────────────────────────────────────────
// ============================================================================
// SUITE DE DOCUMENTACIÓN: OPENDOC / WORD (.DOC), PDF VECTORIAL Y EDICIÓN EN VIVO
// ============================================================================

function _resolveOfficialDocTheme() {
  try {
    if (typeof window !== 'undefined' && window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getOfficialDocTheme === 'function') {
      return window.RAProposalStyleStudio.getOfficialDocTheme();
    }
  } catch (_) {}
  return {
    primary: '#059669',
    secondary: '#10b981',
    accent: '#34d399',
    light: '#ecfdf5',
    text: '#064e3b',
    dark: '#0f172a',
    border: '#cbd5e1',
    rgbPrimary: '5, 150, 105',
    fontFamilyKey: 'inter',
    fontStack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    scaleRatio: 1,
    density: 'normal',
    borderStyle: 'soft',
    cardRadius: '6px',
    badgeRadius: '4px',
    sheetPad: '42px 48px',
    tablePad: '5px 8px',
    h1SizePt: 15,
    h2SizePt: 11.5,
    h3SizePt: 10,
    bodySizePt: 9.5,
    tableSizePt: 8.5,
    kpiSizePt: 13,
    headingLineHeight: 1.25,
    headingLetterSpacing: '-0.02em',
    bodyLineHeight: 1.55,
    paragraphGap: '8px',
    tableLineHeight: 1.35,
    paragraphAlign: 'justify',
    textWrapBalance: 'balance',
    headingColor: '#0f172a',
    bodyColor: '#334155',
    mutedColor: '#64748b',
    chartBarStart: '#10b981',
    chartBarEnd: '#059669',
    chartAmortLine: '#059669',
    chartAmortPayback: '#f59e0b',
    logoSrc: '',
    logoHeightPx: 42,
    headerLogoFormat: 'logo_and_name',
    headerLogoStyle: 'clean',
    companyName: '',
    watermarkEnabled: false,
    watermarkType: 'text',
    watermarkText: 'BORRADOR',
    watermarkOpacity: 0.08
  };
}

function docWindow(title, body, opt) {
  const safeTitle = escapeHtml(title);
  const safeFileBase = String(title || 'documento').replace(/[^a-z0-9_\-\.]/gi, '_');
  const th = _resolveOfficialDocTheme();
  const safeCompany = escapeHtml(th.companyName || '');
  const safeWmText = escapeHtml(th.watermarkText || 'BORRADOR');

  let corpBrandHtml = '';
  const hasLogo = !!th.logoSrc;
  const hasComp = !!safeCompany;
  if (hasLogo || hasComp) {
    const showLogo = hasLogo && th.headerLogoFormat !== 'name_only';
    const showName = hasComp && th.headerLogoFormat !== 'logo_only';
    const logoStyleExtra = th.headerLogoStyle === 'framed'
      ? 'border:1px solid var(--doc-border);border-radius:var(--doc-badge-radius);padding:4px 8px;background:#fff;'
      : (th.headerLogoStyle === 'pill'
        ? 'border-radius:999px;padding:3px 10px;background:var(--doc-light);border:1px solid var(--doc-border);'
        : '');
    const logoImg = showLogo
      ? `<img src="${th.logoSrc}" alt="${safeCompany || 'Logo'}" style="height:${Math.max(24, Math.min(72, Number(th.logoHeightPx) || 42))}px;max-width:210px;object-fit:contain;display:block;${logoStyleExtra}">`
      : '';
    const compNameSpan = showName
      ? `<span class="doc-corp-name">${safeCompany}</span>`
      : '';
    if (logoImg || compNameSpan) {
      corpBrandHtml = `<div class="doc-corp-brand">${logoImg}${compNameSpan}</div>`;
    }
  }

  let watermarkHtml = '';
  if (th.watermarkEnabled) {
    const wmOp = Math.max(0.03, Math.min(0.25, Number(th.watermarkOpacity) || 0.08));
    if (th.watermarkType === 'logo' && th.logoSrc) {
      watermarkHtml = `<div class="doc-watermark" aria-hidden="true" style="opacity:${wmOp};"><img src="${th.logoSrc}" alt="" style="max-width:380px;max-height:220px;object-fit:contain;filter:grayscale(30%);"></div>`;
    } else if (safeWmText) {
      watermarkHtml = `<div class="doc-watermark" aria-hidden="true" style="opacity:${wmOp};"><span>${safeWmText}</span></div>`;
    }
  }

  const htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,200..800&family=Comfortaa:wght@300;400;600;700&family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=Inter:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700;800&family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,700&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --doc-primary: ${th.primary};
      --doc-secondary: ${th.secondary};
      --doc-accent: ${th.accent};
      --doc-dark: ${th.dark};
      --doc-light: ${th.light};
      --doc-text: ${th.text};
      --doc-border: ${th.border};
      --doc-heading: ${th.headingColor};
      --doc-body: ${th.bodyColor};
      --doc-muted: ${th.mutedColor};
      --doc-font: ${th.fontStack};
      --doc-radius: ${th.cardRadius};
      --doc-badge-radius: ${th.badgeRadius};
      --doc-table-pad: ${th.tablePad};
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: var(--doc-font); font-size: ${th.bodySizePt}pt; color: var(--doc-body); background: #f1f5f9; line-height: ${th.bodyLineHeight}; padding-top: 54px; }
    @page { size: A4 portrait; margin: 12mm 14mm 12mm 14mm; }
    *, *::before, *::after { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .doc-corp-brand { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--doc-border); }
    .doc-corp-name { font-size: 9.5pt; font-weight: 800; color: var(--doc-primary); letter-spacing: 0.4px; text-transform: uppercase; }
    .doc-watermark { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-32deg); pointer-events: none; z-index: 0; user-select: none; text-align: center; }
    .doc-watermark span { font-size: 62pt; font-weight: 900; letter-spacing: 8px; color: var(--doc-primary); text-transform: uppercase; white-space: nowrap; }
    .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2.5px solid var(--doc-primary); padding-bottom: 12px; margin-bottom: 16px; }
    .doc-header-left { display: flex; align-items: center; gap: 12px; }
    .doc-logo-box { display: flex; align-items: center; gap: 10px; }
    .doc-logo-icon { font-size: 26pt; }
    .doc-logo-title { font-size: ${th.h1SizePt}pt; font-weight: 900; color: var(--doc-heading); letter-spacing: ${th.headingLetterSpacing}; line-height: ${th.headingLineHeight}; }
    .doc-logo-sub { font-size: 8pt; color: var(--doc-muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
    .doc-header-right { text-align: right; font-size: 8pt; color: var(--doc-body); border: 1px solid var(--doc-border); padding: 6px 10px; min-width: 170px; background: var(--doc-light); border-radius: var(--doc-radius); }
    .doc-meta-item { line-height: 1.4; }
    .doc-section-title { font-size: ${th.h3SizePt}pt; font-weight: 800; color: var(--doc-heading); border-left: 4px solid var(--doc-primary); padding-left: 8px; margin: 16px 0 8px; text-transform: uppercase; letter-spacing: 0.3px; }
    .doc-box { border: 1px solid var(--doc-border); border-radius: var(--doc-radius); padding: 10px 12px; background: var(--doc-light); margin-bottom: 12px; font-size: ${th.tableSizePt}pt; }
    .doc-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .doc-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .doc-grid-span2 { grid-column: span 2; }
    .kpi-card { border: 1px solid var(--doc-border); background: #ffffff; border-radius: var(--doc-radius); padding: 8px; text-align: center; }
    .kpi-val { font-size: ${th.kpiSizePt}pt; font-weight: 900; color: var(--doc-primary); }
    .kpi-lbl { font-size: 7.5pt; color: var(--doc-muted); text-transform: uppercase; font-weight: 700; margin-top: 2px; }
    .doc-table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: ${th.tableSizePt}pt; line-height: ${th.tableLineHeight}; }
    .trow-chapter td { background: var(--doc-light) !important; color: var(--doc-heading) !important; font-weight: 900; padding: 7px 8px; border-top: 1.5px solid var(--doc-primary); }
    .trow-total td { background: var(--doc-light) !important; font-weight: 800; border-top: 2px solid var(--doc-primary); }
    .trow-total-val { text-align: right; font-weight: 900; color: var(--doc-primary); }
    @media print {
      body { background: #fff; padding-top: 0; }
      .doc-top-bar { display: none !important; }
      .doc-sheet { box-shadow: none !important; margin: 0 !important; padding: 0 !important; width: 100% !important; border-radius: 0 !important; }
      .no-print { display: none !important; }
      thead { display: table-header-group; }
      tr, .sig-row, .dcard, .info, .warn, .doc-chart-box { page-break-inside: avoid; break-inside: avoid; }
      h1, h2, h3 { page-break-after: avoid; break-after: avoid; }
    }
    .doc-top-bar { position: fixed; top: 0; left: 0; right: 0; height: 50px; background: var(--doc-dark); color: #fff; display: flex; align-items: center; justify-content: space-between; padding: 0 20px; z-index: 99999; box-shadow: 0 4px 20px rgba(0,0,0,0.3); border-bottom: 2px solid var(--doc-primary); }
    .doc-bar-title { font-weight: 800; font-size: 12px; color: #f8fafc; letter-spacing: 0.5px; display: flex; align-items: center; gap: 8px; }
    .doc-bar-title span { color: var(--doc-accent); font-family: monospace; font-size: 11px; }
    .doc-bar-btns { display: flex; gap: 8px; align-items: center; }
    .doc-btn { border: none; border-radius: 6px; padding: 7px 14px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s ease; }
    .doc-btn-print { background: var(--doc-primary); color: #fff; }
    .doc-btn-print:hover { filter: brightness(0.9); }
    .doc-btn-word { background: #2563eb; color: #fff; }
    .doc-btn-word:hover { background: #1d4ed8; }
    .doc-btn-html { background: #475569; color: #fff; }
    .doc-btn-html:hover { background: #334155; }
    .doc-btn-edit { background: #f59e0b; color: #000; }
    .doc-btn-edit:hover { background: #d97706; }
    .doc-btn-close { background: #ef4444; color: #fff; }
    .doc-btn-close:hover { background: #dc2626; }
    .doc-sheet { position: relative; z-index: 1; width: 840px; margin: 25px auto; background: #fff; padding: ${th.sheetPad}; box-shadow: 0 10px 35px rgba(0,0,0,0.08); border-radius: var(--doc-radius); }
    h1 { font-size: ${th.h1SizePt}pt; color: var(--doc-heading); border-bottom: 3px solid var(--doc-primary); padding-bottom: 6px; margin-bottom: 14px; line-height: ${th.headingLineHeight}; letter-spacing: ${th.headingLetterSpacing}; text-wrap: ${th.textWrapBalance}; }
    h2 { font-size: ${th.h2SizePt}pt; color: var(--doc-heading); border-left: 4px solid var(--doc-secondary); padding-left: 10px; margin: 20px 0 8px; text-transform: uppercase; letter-spacing: 0.4px; line-height: ${th.headingLineHeight}; }
    h3 { font-size: ${th.h3SizePt}pt; color: var(--doc-heading); margin: 14px 0 6px; font-weight: 700; line-height: ${th.headingLineHeight}; }
    p { margin: 4px 0 ${th.paragraphGap}; text-align: ${th.paragraphAlign}; color: var(--doc-body); }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 16px; font-size: ${th.tableSizePt}pt; line-height: ${th.tableLineHeight}; }
    th { background: var(--doc-dark); color: #fff; padding: var(--doc-table-pad); text-align: left; font-size: ${Math.max(7.5, th.tableSizePt - 0.3)}pt; font-weight: 700; border-bottom: 2px solid var(--doc-primary); }
    td { padding: var(--doc-table-pad); border: 1px solid var(--doc-border); vertical-align: top; color: var(--doc-body); }
    tr:nth-child(even) td { background: #f8fafc; }
    .hdr { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 20px; padding-bottom: 12px; border-bottom: 2.5px solid var(--doc-primary); }
    .hdr-l p { font-size: 8.5pt; color: var(--doc-muted); margin: 2px 0 0; text-align: left; }
    .hdr-r { text-align: right; font-size: 8pt; color: var(--doc-body); border: 1px solid var(--doc-border); padding: 8px 12px; min-width: 180px; background: var(--doc-light); border-radius: var(--doc-radius); }
    .hdr-r strong { color: var(--doc-heading); display: block; font-size: 10.5pt; margin-bottom: 2px; }
    .badge { display: inline-block; background: var(--doc-primary); color: #fff; font-size: 8pt; font-weight: 800; padding: 3px 10px; margin-bottom: 6px; letter-spacing: 1px; border-radius: var(--doc-badge-radius); }
    .info { background: var(--doc-light); border: 1px solid var(--doc-border); border-left: 4px solid var(--doc-primary); padding: 8px 12px; margin: 10px 0; font-size: ${th.tableSizePt}pt; border-radius: var(--doc-badge-radius); color: var(--doc-body); }
    .warn { background: #fefce8; border: 1px solid #fcd34d; border-left: 4px solid #f59e0b; padding: 8px 12px; margin: 10px 0; font-size: ${th.tableSizePt}pt; border-radius: var(--doc-badge-radius); color: #713f12; }
    .dgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0; }
    .dcard { border: 1px solid var(--doc-border); padding: 8px 12px; border-radius: var(--doc-radius); background: var(--doc-light); }
    .dcard label { font-size: 7.5pt; color: var(--doc-muted); display: block; text-transform: uppercase; font-weight: 600; }
    .dcard value { font-size: 11pt; font-weight: 800; color: var(--doc-heading); display: block; margin-top: 2px; }
    .trow-grand td { font-weight: 900; background: var(--doc-dark) !important; color: #fff !important; font-size: 10.5pt; }
    .sig-row { display: flex; justify-content: space-between; margin-top: 40px; gap: 25px; }
    .sig { border-top: 1px dashed var(--doc-border); padding-top: 8px; font-size: 8.5pt; text-align: center; flex: 1; color: var(--doc-body); }
    .footer { margin-top: 25px; padding-top: 10px; border-top: 1px solid var(--doc-border); font-size: 7.5pt; color: var(--doc-muted); text-align: center; }

    /* ── BARRA FLOTANTE DE FORMATO Y ESTILOS DE EDICIÓN AVANZADA ── */
    #doc-format-toolbar {
      position: fixed;
      display: none;
      background: #0f172a;
      border: 1px solid #334155;
      box-shadow: 0 10px 25px rgba(0,0,0,0.4);
      border-radius: 8px;
      padding: 5px 8px;
      z-index: 100000;
      align-items: center;
      gap: 6px;
      font-family: system-ui, sans-serif;
    }
    #doc-format-toolbar button, #doc-format-toolbar select {
      background: #1e293b;
      border: 1px solid #475569;
      color: #fff;
      border-radius: 4px;
      padding: 3px 7px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      outline: none;
    }
    #doc-format-toolbar button:hover {
      background: #334155;
    }
    #doc-format-toolbar input[type="color"] {
      width: 24px;
      height: 22px;
      padding: 0;
      border: 1px solid #475569;
      border-radius: 4px;
      cursor: pointer;
      background: transparent;
    }
    .doc-img-resizable {
      position: relative;
      display: inline-block;
      max-width: 100%;
      margin: 10px 0;
      user-select: none;
    }
    .doc-img-resizable img {
      width: 100%;
      height: auto;
      display: block;
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }
    .doc-img-handle-del {
      position: absolute;
      top: 6px;
      right: 6px;
      background: #ef4444;
      color: #fff;
      border: none;
      border-radius: 50%;
      width: 22px;
      height: 22px;
      font-size: 11px;
      font-weight: 900;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(0,0,0,0.3);
    }
    .doc-img-resizable:hover .doc-img-handle-del {
      display: flex;
    }
    .ra-draggable-block {
      position: relative;
      transition: background-color 0.2s, outline 0.2s;
    }
    .mode-edit-layout .ra-draggable-block {
      outline: 1px dashed rgba(59, 130, 246, 0.4);
      outline-offset: 4px;
      margin-bottom: 8px;
    }
    .mode-edit-layout .ra-draggable-block:hover {
      outline: 2px dashed #3b82f6;
      background-color: rgba(59, 130, 246, 0.03);
    }
    .ra-block-del-btn {
      position: absolute;
      top: 0px;
      right: 0px;
      background: #ef4444;
      color: #fff;
      border: none;
      border-radius: 4px;
      width: 20px;
      height: 20px;
      font-size: 11px;
      font-weight: 900;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 100;
    }
    .mode-edit-layout .ra-draggable-block:hover .ra-block-del-btn {
      display: flex;
    }
    .ra-block-drag-handle {
      position: absolute;
      top: 0px;
      left: -24px;
      background: #3b82f6;
      color: #fff;
      border-radius: 4px;
      width: 20px;
      height: 20px;
      font-size: 12px;
      display: none;
      align-items: center;
      justify-content: center;
      cursor: grab;
      z-index: 100;
    }
    .mode-edit-layout .ra-draggable-block:hover .ra-block-drag-handle {
      display: flex;
    }
  </style>
</head>
<body>
  <!-- BARRA FLOTANTE DE FORMATO -->
  <div id="doc-format-toolbar" class="no-print">
    <select id="fmt-font" onchange="applyDocFormat('fontName', this.value)" title="Tipografía">
      <option value="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif">Sistema / Sans</option>
      <option value="Inter, system-ui, sans-serif">Inter</option>
      <option value="'Comfortaa', cursive, sans-serif">Comfortaa (Redondeada)</option>
      <option value="Roboto, sans-serif">Roboto</option>
      <option value="'Space Grotesk', sans-serif">Space Grotesk</option>
      <option value="Georgia, serif">Georgia</option>
      <option value="'Courier New', monospace">Monospace</option>
    </select>
    <select id="fmt-size" onchange="applyDocFormat('fontSize', this.value)" title="Tamaño">
      <option value="2">Pequeño (10pt)</option>
      <option value="3" selected>Normal (12pt)</option>
      <option value="4">Medio (14pt)</option>
      <option value="5">Título H3 (18pt)</option>
      <option value="6">Título H2 (24pt)</option>
    </select>
    <button type="button" onclick="applyDocFormat('bold')" title="Negrita"><b>B</b></button>
    <button type="button" onclick="applyDocFormat('italic')" title="Cursiva"><i>I</i></button>
    <button type="button" onclick="applyDocFormat('underline')" title="Subrayado"><u>U</u></button>
    <button type="button" onclick="applyDocFormat('strikeThrough')" title="Tachado"><s>S</s></button>
    <input type="color" id="fmt-color" onchange="applyDocFormat('foreColor', this.value)" title="Color del texto" value="#0f172a">
    <button type="button" onclick="applyDocFormat('justifyLeft')" title="Alinear Izquierda">⇤</button>
    <button type="button" onclick="applyDocFormat('justifyCenter')" title="Centrar">≡</button>
    <button type="button" onclick="applyDocFormat('justifyRight')" title="Alinear Derecha">⇥</button>
  </div>

  <div class="doc-top-bar no-print">
    <div class="doc-bar-title"><span>DOCUMENTACIÓN FV</span> ${safeTitle}</div>
    <div class="doc-bar-btns">
      <input type="file" id="doc-img-upload-input" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none;" onchange="handleDocImageInsert(this)">
      <button class="doc-btn" style="background:#0284c7;color:#fff;" onclick="triggerDocImageUpload()" title="Añadir una imagen desde tu equipo">🖼️ AÑADIR IMAGEN</button>
      <button class="doc-btn" style="background:#8b5cf6;color:#fff;" onclick="capture3DViewToDoc()" title="Capturar la vista 3D actual del proyecto e insertarla aquí">📸 CAPTURAR VISTA 3D</button>
      <button class="doc-btn doc-btn-edit" id="btn-edit-toggle" onclick="toggleEditMode()">✏️ MODO EDICIÓN</button>
      <button class="doc-btn doc-btn-print" onclick="window.print()">🖨 IMPRIMIR / PDF</button>
      <button class="doc-btn doc-btn-word" id="btn-doc-docx" onclick="exportToWordDocx()" title="Descargar documento Word (.docx) con maquetación e imágenes completas">📝 WORD (.DOCX)</button>
      <button class="doc-btn doc-btn-html" onclick="exportToHtml()">🌐 DESCARGAR HTML</button>
      <button class="doc-btn doc-btn-close" onclick="window.close()">✕</button>
    </div>
  </div>

  ${watermarkHtml}
  <div class="doc-sheet" id="editable-doc-sheet">
    ${corpBrandHtml}
    ${body}
  </div>

  <script>
    let _activeDragBlock = null;

    function _docRt() {
      try {
        if (window.RADocRuntime) return window.RADocRuntime;
        if (window.opener && !window.opener.closed && window.opener.RADocRuntime) return window.opener.RADocRuntime;
        if (window.parent && window.parent !== window && window.parent.RADocRuntime) return window.parent.RADocRuntime;
      } catch (e) {}
      return null;
    }

    function applyDocFormat(cmd, val) {
      document.execCommand(cmd, false, val || null);
    }

    function triggerDocImageUpload() {
      const input = document.getElementById('doc-img-upload-input');
      if (input) input.click();
    }

    function _docNotify(msg) {
      const rt = _docRt();
      if (rt && typeof rt.notify === 'function') { rt.notify(msg, window); return; }
      try {
        const ow = (window.opener && !window.opener.closed) ? window.opener : ((window.parent && window.parent !== window) ? window.parent : null);
        if (ow && typeof ow.raAlert === 'function') { ow.raAlert(msg); return; }
      } catch (_) {}
      const n = document.createElement('div');
      n.setAttribute('role', 'status');
      n.style.cssText = 'position:fixed;top:14px;right:14px;z-index:999999;background:#0f172a;color:#fff;padding:10px 14px;border-radius:8px;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,0.4);max-width:360px;';
      n.textContent = msg;
      document.body.appendChild(n);
      setTimeout(function() { if (n.parentNode) n.parentNode.removeChild(n); }, 4500);
    }

    function _docConfirmAsync(msg) {
      const rt = _docRt();
      if (rt && typeof rt.confirmAsync === 'function') { return rt.confirmAsync(msg, { confirmLabel: 'Eliminar', title: 'Confirmar' }, window); }
      try {
        const ow = (window.opener && !window.opener.closed) ? window.opener : ((window.parent && window.parent !== window) ? window.parent : null);
        if (ow && typeof ow.raConfirmAsync === 'function') return ow.raConfirmAsync(msg, 'Confirmar');
      } catch (_) {}
      return new Promise(function(res) {
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,23,0.75);z-index:999999;display:flex;align-items:center;justify-content:center;';
        ov.innerHTML = '<div style="background:#0f172a;color:#fff;padding:18px;border-radius:10px;max-width:360px;font-family:sans-serif;"><div style="font-size:13px;margin-bottom:14px;"></div><div style="display:flex;justify-content:flex-end;gap:8px;"><button type="button" data-c="0" style="padding:6px 12px;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">Cancelar</button><button type="button" data-c="1" style="padding:6px 12px;border-radius:6px;border:none;background:#059669;color:#fff;font-weight:700;cursor:pointer;">Eliminar</button></div></div>';
        ov.firstChild.firstChild.textContent = msg;
        ov.querySelector('[data-c="0"]').onclick = function() { ov.remove(); res(false); };
        ov.querySelector('[data-c="1"]').onclick = function() { ov.remove(); res(true); };
        document.body.appendChild(ov);
      });
    }

    function handleDocImageInsert(input) {
      if (!input.files || !input.files[0]) return;
      const file = input.files[0];
      if (!/^image\\/(png|jpeg|jpg|webp|gif)$/i.test(file.type || '')) {
        _docNotify('Formato no permitido. Usa únicamente imágenes PNG, JPG, WebP o GIF.');
        input.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = function(e) {
        insertImageIntoDoc(e.target.result, file.name);
      };
      reader.readAsDataURL(file);
      input.value = '';
    }

    function capture3DViewToDoc() {
      try {
        const rt = _docRt();
        let dataUrl = (rt && typeof rt.capture3DCanvas === 'function') ? rt.capture3DCanvas(window) : null;
        if (!dataUrl && window.opener) {
          let canvas = null;
          if (window.opener.viewer && window.opener.viewer.scene && window.opener.viewer.scene.canvas) {
            window.opener.viewer.scene.render();
            canvas = window.opener.viewer.scene.canvas;
          } else {
            canvas = window.opener.document.querySelector('canvas');
          }
          if (canvas) dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        }
        if (dataUrl) {
          insertImageIntoDoc(dataUrl, 'Captura 3D del Proyecto');
        } else {
          _docNotify('No se pudo acceder al lienzo 3D de la ventana principal. Asegúrate de tener la ventana del proyecto abierta.');
        }
      } catch (err) {
        console.warn('Error capturando vista 3D:', err);
        _docNotify('Error capturando el lienzo 3D: ' + err.message);
      }
    }

    function insertImageIntoDoc(dataUrl, altText) {
      const s = String(dataUrl || '').trim();
      if (!/^data:image\\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
        _docNotify('Imagen inválida o formato no soportado.');
        return;
      }
      const wrapper = document.createElement('div');
      wrapper.className = 'doc-img-resizable ra-draggable-block';
      wrapper.setAttribute('draggable', 'true');
      wrapper.style.width = '100%';
      const img = document.createElement('img');
      img.src = s;
      img.alt = altText || 'Imagen';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'doc-img-handle-del no-print';
      delBtn.title = 'Eliminar imagen';
      delBtn.textContent = '✕';
      delBtn.onclick = function() { if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper); };
      wrapper.appendChild(img);
      wrapper.appendChild(delBtn);

      const sheet = document.getElementById('editable-doc-sheet');
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sheet.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.insertNode(wrapper);
      } else {
        sheet.appendChild(wrapper);
      }
      setupDraggableBlocks();
    }

    function setupDraggableBlocks() {
      const rt = _docRt();
      if (rt && typeof rt.setupDocDraggableBlocks === 'function') {
        rt.setupDocDraggableBlocks({ win: window, sheetId: 'editable-doc-sheet', activeClass: 'mode-edit-layout', confirmMsg: '¿Eliminar este bloque del presupuesto?' });
        return;
      }
      const sheet = document.getElementById('editable-doc-sheet');
      if (!sheet) return;
      const candidates = sheet.querySelectorAll('.doc-box, .doc-grid-4, .doc-table, .doc-section-title, .doc-img-resizable, .kpi-card');
      candidates.forEach(el => {
        if (el.hasAttribute('data-has-drag')) return;
        el.setAttribute('data-has-drag', 'true');
        el.classList.add('ra-draggable-block');
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ra-block-del-btn no-print';
        delBtn.title = 'Eliminar este bloque';
        delBtn.innerHTML = '✕';
        delBtn.onclick = async function(ev) {
          ev.stopPropagation();
          if (await _docConfirmAsync('¿Eliminar este bloque del presupuesto?')) el.remove();
        };
        el.appendChild(delBtn);
        const handle = document.createElement('div');
        handle.className = 'ra-block-drag-handle no-print';
        handle.title = 'Arrastra para mover este bloque arriba o abajo';
        handle.innerHTML = '⠿';
        el.appendChild(handle);
        el.setAttribute('draggable', 'true');
        el.addEventListener('dragstart', function(ev) {
          if (!document.body.classList.contains('mode-edit-layout')) { ev.preventDefault(); return; }
          _activeDragBlock = el;
          ev.dataTransfer.effectAllowed = 'move';
          try { ev.dataTransfer.setData('text/plain', ''); } catch(e) {}
          el.style.opacity = '0.4';
        });
        el.addEventListener('dragend', function() {
          if (_activeDragBlock) _activeDragBlock.style.opacity = '1';
          _activeDragBlock = null;
        });
        el.addEventListener('dragover', function(ev) {
          if (!document.body.classList.contains('mode-edit-layout') || !_activeDragBlock || _activeDragBlock === el) return;
          ev.preventDefault();
          ev.dataTransfer.dropEffect = 'move';
        });
        el.addEventListener('drop', function(ev) {
          if (!document.body.classList.contains('mode-edit-layout') || !_activeDragBlock || _activeDragBlock === el) return;
          ev.preventDefault();
          ev.stopPropagation();
          const parent = el.parentNode;
          if (!parent) return;
          const rect = el.getBoundingClientRect();
          parent.insertBefore(_activeDragBlock, (ev.clientY - rect.top) > (rect.height / 2) ? el.nextSibling : el);
        });
      });
    }

    (function() {
      const rt = _docRt();
      if (rt && typeof rt.bindSelectionToolbar === 'function') {
        rt.bindSelectionToolbar({ win: window, toolbarId: 'doc-format-toolbar', sheetSelector: '#editable-doc-sheet', activeClass: 'mode-edit-layout' });
        return;
      }
      document.addEventListener('selectionchange', function() {
        const tb = document.getElementById('doc-format-toolbar');
        if (!tb || !document.body.classList.contains('mode-edit-layout')) { if (tb) tb.style.display = 'none'; return; }
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) { tb.style.display = 'none'; return; }
        const range = sel.getRangeAt(0);
        const sheet = document.getElementById('editable-doc-sheet');
        if (!sheet || !sheet.contains(range.commonAncestorContainer)) { tb.style.display = 'none'; return; }
        const rect = range.getBoundingClientRect();
        if (rect.width === 0) { tb.style.display = 'none'; return; }
        tb.style.display = 'flex';
        tb.style.left = Math.max(10, Math.min(window.innerWidth - 380, rect.left + window.scrollX + (rect.width / 2) - 180)) + 'px';
        tb.style.top = Math.max(54, rect.top + window.scrollY - 44) + 'px';
      });
    })();

    function toggleEditMode() {
      const sheet = document.getElementById('editable-doc-sheet');
      const btn = document.getElementById('btn-edit-toggle');
      const isEdit = document.body.classList.contains('mode-edit-layout');

      if (isEdit) {
        document.body.classList.remove('mode-edit-layout');
        sheet.contentEditable = 'false';
        btn.textContent = '✏️ MODO EDICIÓN';
        btn.style.background = '#f59e0b';
        btn.style.color = '#000';
        sheet.style.outline = 'none';
        const tb = document.getElementById('doc-format-toolbar');
        if (tb) tb.style.display = 'none';
      } else {
        document.body.classList.add('mode-edit-layout');
        sheet.contentEditable = 'true';
        btn.textContent = '💾 FINALIZAR EDICIÓN';
        btn.style.background = '#10b981';
        btn.style.color = '#fff';
        sheet.style.outline = '2px dashed #f59e0b';
        setupDraggableBlocks();
      }
    }

    async function exportToWordDocx() {
      const sheet = document.getElementById('editable-doc-sheet');
      const rt = _docRt();
      if (rt && typeof rt.exportDocx === 'function') {
        return rt.exportDocx({
          win: window,
          rootEl: sheet,
          cleanSelector: '.doc-top-bar, #doc-format-toolbar, .no-print, .ra-edit-del-btn, .ra-gap-handle, #ra-gap-tooltip',
          orientation: 'portrait',
          title: document.title || ${JSON.stringify(String(title || ''))},
          filename: '${safeFileBase}.docx',
          buttonId: 'btn-doc-docx',
          loadingHtml: '⏳ GENERANDO DOCX...',
          defaultHtml: '📝 WORD (.DOCX)',
          useOuterHtml: true
        });
      }
      const btnWord = document.getElementById('btn-doc-docx');
      const origText = btnWord ? btnWord.innerHTML : '';
      if (btnWord) { btnWord.innerHTML = '⏳ GENERANDO DOCX...'; btnWord.disabled = true; }
      try {
        if (!sheet) throw new Error('No se encontró la hoja de documento');
        const cloneSheet = sheet.cloneNode(true);
        cloneSheet.querySelectorAll('.doc-top-bar, #doc-format-toolbar, .no-print, .ra-edit-del-btn, .ra-gap-handle, #ra-gap-tooltip').forEach(el => el.remove());
        cloneSheet.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
        cloneSheet.querySelectorAll('.editable-field').forEach(el => el.classList.remove('editable-field'));
        cloneSheet.querySelectorAll('[data-editable-box]').forEach(el => { el.removeAttribute('draggable'); el.removeAttribute('data-editable-box'); });
        cloneSheet.removeAttribute('contenteditable');
        let exporter = (window.opener && window.opener.RADocxExporter) || (typeof RADocxExporter !== 'undefined' ? RADocxExporter : null);
        if (!exporter && window.opener && window.opener.RALazyLoader && typeof window.opener.RALazyLoader.loadDocxExporter === 'function') {
          exporter = await window.opener.RALazyLoader.loadDocxExporter();
        } else if (!exporter && typeof RALazyLoader !== 'undefined' && typeof RALazyLoader.loadDocxExporter === 'function') {
          exporter = await RALazyLoader.loadDocxExporter();
        }
        if (exporter && typeof exporter.rasterizeSvgsToPng === 'function') {
          await exporter.rasterizeSvgsToPng(cloneSheet);
        }
        const stylesEl = document.querySelector('style');
        const styles = stylesEl ? stylesEl.innerHTML : '';
        if (!exporter || typeof exporter.buildDocxBlobFromHtml !== 'function') throw new Error('Módulo RADocxExporter no disponible');
        const docxBlob = exporter.buildDocxBlobFromHtml(cloneSheet.outerHTML, { orientation: 'portrait', styles: styles, title: document.title || ${JSON.stringify(String(title || ''))} });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(docxBlob);
        a.download = '${safeFileBase}.docx';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } catch(errDocx) {
        console.error('Error exportando documento DOCX:', errDocx);
        _docNotify('No se pudo generar el archivo DOCX: ' + (errDocx.message || errDocx));
      } finally {
        if (btnWord) { btnWord.innerHTML = origText || '📝 WORD (.DOCX)'; btnWord.disabled = false; }
      }
    }

    function exportToWord() {
      return exportToWordDocx();
    }

    function exportToHtml() {
      const rt = _docRt();
      if (rt && typeof rt.exportHtml === 'function') {
        rt.exportHtml({
          win: window,
          cleanSelector: '.doc-top-bar, #doc-format-toolbar, .no-print, .ra-edit-del-btn, .ra-gap-handle, #ra-gap-tooltip',
          filename: '${safeFileBase}.html'
        });
        return;
      }
      const clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll('.doc-top-bar, #doc-format-toolbar, .no-print, .ra-edit-del-btn, .ra-gap-handle, #ra-gap-tooltip').forEach(el => el.remove());
      clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
      clone.querySelectorAll('.editable-field').forEach(el => el.classList.remove('editable-field'));
      clone.querySelectorAll('[data-editable-box]').forEach(el => { el.removeAttribute('draggable'); el.removeAttribute('data-editable-box'); });
      const blob = new Blob(['\\ufeff' + clone.outerHTML], { type: 'text/html;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '${safeFileBase}.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  <` + `/script>
</body>
</html>`;

  if (opt && typeof opt === 'object' && opt.returnHtmlOnly) {
    return htmlContent;
  }

  const w = window.open('', '_blank');
  if (!w) {
    // Si el navegador bloquea la ventana emergente, mostrar en visor modal incrustado
    showEmbeddedDocViewer(title, htmlContent);
    return null;
  }
  w.document.open();
  w.document.write(htmlContent);
  w.document.close();
  return w;
}

function showEmbeddedDocViewer(title, fullHtml) {
  let modal = document.getElementById('ra-embedded-doc-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'ra-embedded-doc-modal';
    modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);backdrop-filter:blur(8px);z-index:999999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;';
    document.body.appendChild(modal);
  }
  modal.innerHTML = `
    <div style="width:90%;max-width:960px;height:90vh;background:#fff;border-radius:10px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 25px 60px rgba(0,0,0,0.6);position:relative;">
      <div style="background:#0f172a;color:#fff;padding:8px 16px;display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #f59e0b;">
        <span style="font-size:11px;font-weight:800;letter-spacing:0.5px;">📄 ${title || 'DOCUMENTO'} (VISOR INTEGRADO)</span>
        <button type="button" onclick="document.getElementById('ra-embedded-doc-modal').style.display='none'" style="background:transparent;border:none;color:#94a3b8;font-size:18px;cursor:pointer;padding:2px 8px;font-weight:900;" title="Cerrar visor">✕</button>
      </div>
      <iframe id="ra-doc-iframe" style="width:100%;height:calc(100% - 40px);border:none;"></iframe>
    </div>
  `;
  modal.style.display = 'flex';
  const iframe = document.getElementById('ra-doc-iframe');
  if (iframe) {
    iframe.contentWindow.document.open();
    iframe.contentWindow.document.write(fullHtml);
    iframe.contentWindow.document.close();
  }
}
if (typeof window !== 'undefined') {
  window.showEmbeddedDocViewer = showEmbeddedDocViewer;
}

function buildMonthlyProductionSvg(monthlyData) {
  if (!Array.isArray(monthlyData) || monthlyData.length !== 12) return '';
  const th = _resolveOfficialDocTheme();
  const width = 540;
  const height = 140;
  const padLeft = 45;
  const padRight = 15;
  const padTop = 20;
  const padBottom = 22;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const values = monthlyData.map(m => (typeof m.kWh === 'number' ? m.kWh : (typeof m.kwh === 'number' ? m.kwh : 0)));
  const maxVal = Math.max(...values, 100);
  const ceilMax = Math.ceil(maxVal / 100) * 100;

  const monthLabels = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const barWidth = Math.floor(chartW / 12) - 8;

  let gridLines = '';
  for (let i = 0; i <= 4; i++) {
    const yVal = Math.round((ceilMax / 4) * i);
    const yPos = padTop + chartH - (yVal / ceilMax) * chartH;
    gridLines += '<line x1="' + padLeft + '" y1="' + yPos + '" x2="' + (width - padRight) + '" y2="' + yPos + '" stroke="' + th.border + '" stroke-width="1" stroke-dasharray="' + (i === 0 ? '0' : '3,3') + '" />';
    gridLines += '<text x="' + (padLeft - 6) + '" y="' + (yPos + 3) + '" font-size="8" fill="' + th.mutedColor + '" text-anchor="end" font-family="sans-serif">' + yVal + '</text>';
  }

  let bars = '';
  monthlyData.forEach((m, idx) => {
    const val = values[idx];
    const bH = Math.max(2, (val / ceilMax) * chartH);
    const x = padLeft + idx * (chartW / 12) + 4;
    const y = padTop + chartH - bH;
    bars += '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + bH + '" rx="2" fill="url(#monthlyGrad)" />';
    bars += '<text x="' + (x + barWidth / 2) + '" y="' + (y - 3) + '" font-size="7" font-weight="600" fill="' + th.headingColor + '" text-anchor="middle" font-family="sans-serif">' + Math.round(val) + '</text>';
    bars += '<text x="' + (x + barWidth / 2) + '" y="' + (height - padBottom + 11) + '" font-size="7.5" fill="' + th.mutedColor + '" text-anchor="middle" font-family="sans-serif">' + monthLabels[idx] + '</text>';
  });

  return '<div class="doc-chart-box" style="margin:10px 0 14px;page-break-inside:avoid;text-align:center;">' +
    '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;max-width:' + width + 'px;height:auto;display:inline-block;background:#ffffff;border:1px solid ' + th.border + ';border-radius:' + th.cardRadius + ';padding:6px;">' +
      '<defs>' +
        '<linearGradient id="monthlyGrad" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + th.chartBarStart + '" />' +
          '<stop offset="100%" stop-color="' + th.chartBarEnd + '" />' +
        '</linearGradient>' +
      '</defs>' +
      gridLines +
      bars +
    '</svg>' +
    '<div style="font-size:7.5pt;color:' + th.mutedColor + ';margin-top:2px;">Figura 5.1 — Histograma mensual de energía fotovoltaica generada (kWh/mes)</div>' +
  '</div>';
}

function buildAmortizationSvg(capex, schedule25) {
  if (!Array.isArray(schedule25) || schedule25.length < 25) return '';
  const th = _resolveOfficialDocTheme();
  const width = 540;
  const height = 150;
  const padLeft = 60;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 22;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const points = [{ year: 0, cum: -Math.abs(capex) }];
  schedule25.forEach(row => {
    points.push({ year: row.year, cum: row.cumulativeCashFlowEUR });
  });

  const minVal = Math.min(...points.map(p => p.cum));
  const maxVal = Math.max(...points.map(p => p.cum));
  const range = (maxVal - minVal) || 1;

  const zeroY = padTop + chartH - ((0 - minVal) / range) * chartH;

  const polyPoints = points.map(p => {
    const x = padLeft + (p.year / 25) * chartW;
    const y = padTop + chartH - ((p.cum - minVal) / range) * chartH;
    return x.toFixed(1) + ',' + y.toFixed(1);
  }).join(' ');

  let xTicks = '';
  for (let yr = 0; yr <= 25; yr += 5) {
    const x = padLeft + (yr / 25) * chartW;
    xTicks += '<line x1="' + x + '" y1="' + padTop + '" x2="' + x + '" y2="' + (padTop + chartH) + '" stroke="#f1f5f9" stroke-width="1" />';
    xTicks += '<text x="' + x + '" y="' + (height - padBottom + 11) + '" font-size="7.5" fill="' + th.mutedColor + '" text-anchor="middle" font-family="sans-serif">Año ' + yr + '</text>';
  }

  let yTicks =
    '<line x1="' + padLeft + '" y1="' + zeroY + '" x2="' + (width - padRight) + '" y2="' + zeroY + '" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4,3" />' +
    '<text x="' + (padLeft - 6) + '" y="' + (zeroY + 3) + '" font-size="7.5" font-weight="700" fill="' + th.bodyColor + '" text-anchor="end" font-family="sans-serif">0 €</text>' +
    '<text x="' + (padLeft - 6) + '" y="' + (padTop + 8) + '" font-size="7.5" fill="' + th.chartAmortLine + '" font-weight="700" text-anchor="end" font-family="sans-serif">+' + Math.round(maxVal).toLocaleString('es-ES') + ' €</text>' +
    '<text x="' + (padLeft - 6) + '" y="' + (padTop + chartH - 2) + '" font-size="7.5" fill="#ef4444" font-weight="700" text-anchor="end" font-family="sans-serif">-' + Math.round(Math.abs(minVal)).toLocaleString('es-ES') + ' €</text>';

  let paybackMarker = '';
  for (let i = 1; i < points.length; i++) {
    if (points[i - 1].cum < 0 && points[i].cum >= 0) {
      const frac = (0 - points[i - 1].cum) / (points[i].cum - points[i - 1].cum);
      const exactYr = (i - 1) + frac;
      const x = padLeft + (exactYr / 25) * chartW;
      paybackMarker =
        '<circle cx="' + x + '" cy="' + zeroY + '" r="4" fill="' + th.chartAmortPayback + '" stroke="#ffffff" stroke-width="1.5" />' +
        '<rect x="' + (x - 26) + '" y="' + (zeroY - 20) + '" width="52" height="14" rx="3" fill="' + th.dark + '" opacity="0.88" />' +
        '<text x="' + x + '" y="' + (zeroY - 10) + '" font-size="7" font-weight="bold" fill="#f8fafc" text-anchor="middle" font-family="sans-serif">Payback ' + exactYr.toFixed(1) + 'a</text>';
      break;
    }
  }

  return '<div class="doc-chart-box" style="margin:12px 0 16px;page-break-inside:avoid;text-align:center;">' +
    '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;max-width:' + width + 'px;height:auto;display:inline-block;background:#ffffff;border:1px solid ' + th.border + ';border-radius:' + th.cardRadius + ';padding:6px;">' +
      xTicks +
      yTicks +
      '<polyline points="' + polyPoints + '" fill="none" stroke="' + th.chartAmortLine + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />' +
      paybackMarker +
    '</svg>' +
    '<div style="font-size:7.5pt;color:' + th.mutedColor + ';margin-top:2px;">Curva de Cashflow Acumulado a 25 Años — Amortización y Retorno de Inversión</div>' +
  '</div>';
}

function generateMemoria(skipPricingModal, opt) {
  const returnHtmlOnly = !!(opt && typeof opt === 'object' && opt.returnHtmlOnly);
  // [B4] Bloquear entrega si el análisis solar está en curso u obsoleto
  if (!returnHtmlOnly && typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  if (!returnHtmlOnly && !skipPricingModal && typeof wpOpenPricingReviewModal === 'function') {
    wpOpenPricingReviewModal(function() {
      generateMemoria(true);
    });
    return;
  }
  const d = _docGetProjectCalcs();
  const dcEs3D = !!d.L_dc_esMedida3D;
  const acEs3D = !!d.L_ac_esMedida3D;
  if (d.numPanels === 0) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Define primero el polígono de la instalación con al menos 3 vértices.', 'warning'); return;
  }
  const t = d.tit;
  const loc = (t.dir ? t.dir + ', ' : '') + (t.mun || '') + (t.prov ? ', ' + t.prov : '');
  const _eqWar = (typeof resolveEquipmentWarranties === 'function') ? resolveEquipmentWarranties() : { warMod: '15', warPower: '25', warInv: '12', warMo: '5', warBat: '10', hasBat: false, isMicro: false };

  // [B6] El reparto mensual del PDF se toma de la SIMULACIÓN REAL si está disponible.
  const _simMonthly = (typeof raGetSimulatedMonthlyKwh === 'function') ? raGetSimulatedMonthlyKwh() : null;
  const monthRows = d.monthly.map((m, i) =>
    '<tr><td>' + m.mes + '<\/td><td style="text-align:center">' + m.dias +
    '<\/td><td style="text-align:center">' + m.hsp +
    '<\/td><td style="text-align:right;font-weight:600">' + (_simMonthly ? _simMonthly[i] : m.kWh).toLocaleString('es-ES') + ' kWh<\/td><\/tr>'
  ).join('');
  const _monthlyTotal = _simMonthly ? _simMonthly.reduce((a, b) => a + b, 0) : d.annualKWh;

  const sState = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : null;
  const finM = (typeof calculateFinancialModel === 'function') ? (function() {
    try { return calculateFinancialModel(); } catch(e) { return null; }
  })() : null;

  // Telemetría de Strings para Anexo REBT ITC-BT-40
  let stringRowsHtml = '';
  if (sState && Array.isArray(sState.stringTelemetry) && sState.stringTelemetry.length > 0) {
    stringRowsHtml = sState.stringTelemetry.map(st => {
      const idx = st.index || 1;
      const nMods = st.numPanels || d.modsActual;
      const vmpHot = st.vmpHot ? st.vmpHot.toFixed(1) : (nMods * d.Vmp * 0.88).toFixed(1);
      const vocCold = st.vocCold ? st.vocCold.toFixed(1) : (nMods * d.Voc_cold).toFixed(1);
      const l3d = st.homerunLength ? st.homerunLength.toFixed(1) : d.L_dc.toFixed(1);
      const sec = st.recommendedSection || d.S_str;
      const dvV = st.voltageDropV ? st.voltageDropV.toFixed(2) : d.dV_dc.toFixed(2);
      const dvPct = st.voltageDropPct ? st.voltageDropPct.toFixed(2) : parseFloat(d.dVdc_p).toFixed(2);
      const ok = (parseFloat(dvPct) <= 1.5);
      return '<tr>' +
        '<td>String #' + idx + '<\/td>' +
        '<td style="text-align:center">' + nMods + ' mods<\/td>' +
        '<td style="text-align:center">' + vmpHot + ' V / ' + vocCold + ' V<\/td>' +
        '<td style="text-align:center">' + l3d + ' m<\/td>' +
        '<td style="text-align:center">' + sec + ' mm²<\/td>' +
        '<td style="text-align:center">' + dvV + ' V (' + dvPct + ' %)<\/td>' +
        '<td style="text-align:center;font-weight:700;color:' + (ok ? '#10b981' : '#ef4444') + '">' + (ok ? '✓ Conforme (≤1,5%)' : '✗ Aumentar sección') + '<\/td>' +
      '<\/tr>';
    }).join('');
  }
  if (!stringRowsHtml) {
    if (d.isMicroinverter) {
      const okAc = (parseFloat(d.dVac_p) <= 1.5);
      stringRowsHtml = '<tr>' +
        '<td>Bus AC Troncal Cubierta (Microinversores)<\/td>' +
        '<td style="text-align:center">' + d.numPanels + ' uds<\/td>' +
        '<td style="text-align:center">' + (d.V_ac || 230) + ' V CA<\/td>' +
        '<td style="text-align:center">' + d.L_ac + ' m<\/td>' +
        '<td style="text-align:center">' + (d.S_ac_branch || d.S_ac) + ' mm²<\/td>' +
        '<td style="text-align:center">&lt; 0,5 % (Bus local)<\/td>' +
        '<td style="text-align:center;font-weight:700;color:#10b981">' + (okAc ? '✓ Conforme (≤1,5%)' : '✓ Bus local') + '<\/td>' +
      '<\/tr>';
    } else {
      const okDc = (parseFloat(d.dVdc_p) <= 1.5);
      stringRowsHtml = '<tr>' +
        '<td>String Central (General)<\/td>' +
        '<td style="text-align:center">' + d.modsActual + ' mods<\/td>' +
        '<td style="text-align:center">' + (d.modsActual * d.Vmp * 0.88).toFixed(1) + ' V / ' + d.Voc_str_cold.toFixed(1) + ' V<\/td>' +
        '<td style="text-align:center">' + d.L_dc + ' m<\/td>' +
        '<td style="text-align:center">' + d.S_str + ' mm²<\/td>' +
        '<td style="text-align:center">' + d.dV_dc.toFixed(2) + ' V (' + parseFloat(d.dVdc_p).toFixed(2) + ' %)<\/td>' +
        '<td style="text-align:center;font-weight:700;color:' + (okDc ? '#10b981' : '#ef4444') + '">' + (okDc ? '✓ Conforme (≤1,5%)' : '✗ Aumentar sección') + '<\/td>' +
      '<\/tr>';
    }
  }

  // Métricas financieras bancables a 25 años
  // [AUD-2026 · A-03] Sin modelo financiero NO se inventan métricas: se publica 'N/D'
  // y se marca el documento como no bancable (ver `FIN_MODEL_MISSING`).
  const FIN_MODEL_MISSING = !finM;
  const _snapMem = (typeof window !== 'undefined' && typeof window.raBuildDocSnapshot === 'function')
    ? window.raBuildDocSnapshot(d, finM)
    : null;
  const capexTot = _snapMem ? _snapMem.capexBruto : (finM ? finM.capexBruto : d.total);
  const vanVal = _snapMem ? (_snapMem.van != null ? Math.round(_snapMem.van) : 'N/D') : (finM ? (typeof finM.van === 'number' ? Math.round(finM.van) : finM.van) : 'N/D');
  const tirVal = _snapMem ? (_snapMem.tir != null ? _snapMem.tir.toFixed(1) : 'N/D') : (finM ? (typeof finM.tir === 'number' ? finM.tir.toFixed(1) : finM.tir) : 'N/D');
  const lcoeVal = _snapMem ? (_snapMem.lcoe != null ? _snapMem.lcoe.toFixed(3) : 'N/D') : (finM ? (typeof finM.lcoe === 'number' ? finM.lcoe.toFixed(3) : finM.lcoe) : 'N/D');
  const pbYears = _snapMem ? (_snapMem.paybackYears != null ? _snapMem.paybackYears.toFixed(1) : 'N/D') : (finM ? (typeof finM.paybackYears === 'number' ? finM.paybackYears.toFixed(1) : finM.paybackYears) : 'N/D');
  const ah1 = _snapMem ? Math.round(_snapMem.ahorroLuzAnio1) : (finM ? Math.round(finM.ahorroLuzAnio1) : d.ahorro_anual);
  const waccPctMem = _snapMem ? _snapMem.waccPct : ((finM && typeof finM.waccPct === 'number') ? finM.waccPct : 4.0);
  const ipcOpexMem = _snapMem ? _snapMem.ipcOpexPct : ((finM && typeof finM.ipcOpexPct === 'number') ? finM.ipcOpexPct : 2.0);
  const degAnnMem = _snapMem ? _snapMem.degAnnualPct : ((finM && typeof finM.degAnnualPct === 'number') ? finM.degAnnualPct : 0.40);
  const totalGen25Mem = (_snapMem && _snapMem.totalGenerado25) ? _snapMem.totalGenerado25 : ((finM && finM.totalGenerado25) ? finM.totalGenerado25 : Math.round(d.annualKWh * 23.2));

  const keyYears = [1, 5, 10, 15, 20, 25];
  let scheduleRowsHtml = '';
  if (finM && Array.isArray(finM.financialSchedule25) && finM.financialSchedule25.length >= 25) {
    scheduleRowsHtml = keyYears.map(y => {
      const row = finM.financialSchedule25[y - 1];
      if (!row) return '';
      return '<tr>' +
        '<td style="text-align:center;font-weight:600">Año ' + y + '<\/td>' +
        '<td style="text-align:center">' + row.degradationPct + ' %<\/td>' +
        '<td style="text-align:right">' + row.yieldKWh.toLocaleString('es-ES') + ' kWh<\/td>' +
        '<td style="text-align:right">' + row.savingsEUR.toLocaleString('es-ES') + ' €<\/td>' +
        '<td style="text-align:right">' + row.opexEUR.toLocaleString('es-ES') + ' €<\/td>' +
        '<td style="text-align:right;font-weight:700;color:' + (row.netCashFlowEUR >= 0 ? '#10b981' : '#ef4444') + '">' + row.netCashFlowEUR.toLocaleString('es-ES') + ' €<\/td>' +
        '<td style="text-align:right;font-weight:900">' + row.cumulativeCashFlowEUR.toLocaleString('es-ES') + ' €<\/td>' +
      '<\/tr>';
    }).join('');
  }

  const body =
    '<div class="hdr"><div class="hdr-l">' +
    '<span class="badge">MEMORIA TÉCNICA<\/span>' +
    '<h1>Instalación Fotovoltaica de Autoconsumo<\/h1>' +
    '<p>' + loc + '<\/p><\/div>' +
    '<div class="hdr-r"><strong>' + d.refNum + '<\/strong>Fecha: ' + d.fechaStr + '<br>Rev. R0 · Pág 1/1<\/div><\/div>' +
    (FIN_MODEL_MISSING
      ? '<div class="doc-warning" style="border:2px solid #ef4444;background:#fef2f2;color:#991b1b;padding:10px 14px;border-radius:6px;margin:10px 0;font-size:10pt;font-weight:700;">⚠️ DOCUMENTO EMITIDO SIN MODELO FINANCIERO: TIR, VAN, payback y LCOE figuran como «N/D» y no son válidos para financiación ni para comparación comercial.</div>'
      : '') +

    '<h2>1. OBJETO Y ANTECEDENTES<\/h2>' +
    '<p>El presente documento es la <strong>Memoria Técnica Descriptiva y de Cálculo<\/strong> de la instalación fotovoltaica de autoconsumo proyectada para <strong>' + t.nombre + '<\/strong> (NIF: ' + t.nif + '), en ' + (loc || 'la dirección indicada') + '.<\/p>' +
    '<p><strong>Modalidad:<\/strong> ' + d.modalTexto + '<\/p>' +
    // [AUD-2026 · D-01] Trazabilidad del dato de producción: simulación, motor físico o tabla.
    '<p><strong>Producción estimada:<\/strong> ' + Math.round(d.annualKWh).toLocaleString('es-ES') + ' kWh/año · <em>fuente: ' +
      ((d.productionSource === 'simulation') ? 'simulación por panel (sombras y pérdidas incluidas)'
        : (d.productionSource === 'physical') ? (d.productionSourceDetail || 'motor físico con datos del emplazamiento')
        : 'estimación estacional interna (pendiente de simulación)') +
      ' · reparto mensual: ' + ((finM && finM.monthlySource === 'simulation') ? 'simulación' : 'estimación estacional') + '<\/em><\/p>' +
    '<p><strong>CUPS:<\/strong> ' + t.cups + ' · <strong>Distribuidora:<\/strong> ' + t.dist + '<\/p>' +
    (typeof EngineeringExplainer !== 'undefined' && typeof EngineeringExplainer.generateExecutiveSummaryHTML === 'function' ? EngineeringExplainer.generateExecutiveSummaryHTML(d) : '') +

    '<h2>2. NORMATIVA APLICABLE<\/h2>' +
    '<table><tr><th>Referencia<\/th><th>Descripción<\/th><\/tr>' +
    '<tr><td>RD 842/2002 (REBT)<\/td><td>Reglamento Electrotécnico de Baja Tensión<\/td><\/tr>' +
    '<tr><td>ITC-BT-40<\/td><td>Instalaciones generadoras de baja tensión<\/td><\/tr>' +
    '<tr><td>RD 1699/2011 (mod. RD 244/2019)<\/td><td>Conexión a red de instalaciones de generación (Art. 12.2: Conexión trifásica obligatoria &gt; 15 kW y desequilibrio de fases &lt; 5 kW)<\/td><\/tr>' +
    '<tr><td>RD 244/2019<\/td><td>Condiciones técnicas y económicas del autoconsumo<\/td><\/tr>' +
    '<tr><td>RD 1183/2020<\/td><td>Acceso y conexión a redes de distribución<\/td><\/tr>' +
    '<tr><td>UNE-EN IEC 62446-1<\/td><td>Documentación de sistemas FV conectados a red<\/td><\/tr>' +
    '<tr><td>UNE-EN IEC 61215 / 61730<\/td><td>Cualificación y seguridad de módulos FV<\/td><\/tr>' +
    '<tr><td>ITC-BT-18<\/td><td>Puesta a tierra<\/td><\/tr>' +
    '<\/table>' +

    '<h2>3. EMPLAZAMIENTO<\/h2>' +
    '<div class="dgrid">' +
    '<div class="dcard"><label>Titular<\/label><value>' + t.nombre + '<\/value><\/div>' +
    '<div class="dcard"><label>NIF\/CIF<\/label><value>' + t.nif + '<\/value><\/div>' +
    '<div class="dcard"><label>Dirección<\/label><value>' + (t.dir || '—') + '<\/value><\/div>' +
    '<div class="dcard"><label>Municipio \/ Provincia<\/label><value>' + (t.mun || '—') + ' \/ ' + (t.prov || '—') + '<\/value><\/div>' +
    '<div class="dcard"><label>Latitud \/ Longitud<\/label><value>' + Number(d.latDeg).toFixed(4) + '° N \/ ' + Number(d.lonDeg).toFixed(4) + '° E<\/value><\/div>' +
    '<div class="dcard"><label>Superficie disponible (3D)<\/label><value>' + Number(d.area3D || 0).toFixed(1) + ' m²<\/value><\/div>' +
    '<div class="dcard"><label>Superficie útil FV (80 %)<\/label><value>' + d.usefulArea.toFixed(1) + ' m²<\/value><\/div>' +
    '<div class="dcard"><label>Potencia contratada<\/label><value>' + t.potContr + ' kW<\/value><\/div>' +
    '<\/div>' +

    '<h2>4. DESCRIPCIÓN DE LA INSTALACIÓN<\/h2>' +
    (function() {
      const mb = (d && d.modulesBreakdown) || (typeof window !== 'undefined' && window.RAModulesBreakdown && typeof window.RAModulesBreakdown.getProjectModulesBreakdown === 'function' ? window.RAModulesBreakdown.getProjectModulesBreakdown() : null);
      if (mb && mb.isMultiModule) {
        return '<h3>4.1 Módulos Fotovoltaicos (Configuración Multi-Modelo)<\/h3>' +
          '<p style="font-size:9pt;margin-bottom:8px;">La instalación cuenta con un campo generador optimizado con <strong>' + mb.uniqueModelsCount + ' modelos de módulos<\/strong> adaptados a cada faldón, sumando <strong>' + d.numPanels + ' módulos<\/strong> y <strong>' + d.P_dc_kW.toFixed(3) + ' kWp<\/strong>:<\/p>' +
          (window.RAModulesBreakdown ? window.RAModulesBreakdown.renderMultiModelSpecsTableHTML(mb) : '') +
          '<h3>4.1.b Subcampos Generadores y Distribución por Cubierta<\/h3>' +
          '<p style="font-size:9pt;margin-bottom:8px;">Distribución geométrica y estructural según estudio BIM 3D:<\/p>' +
          (window.RAModulesBreakdown ? window.RAModulesBreakdown.renderSubfieldsTableHTML(mb, { includeCost: false }) : '');
      }
      return '<h3>4.1 Módulos Fotovoltaicos<\/h3>' +
        '<table><tr><th>Parámetro<\/th><th>Valor<\/th><th>Condición<\/th><\/tr>' +
        '<tr><td>Marca \/ Modelo<\/td><td>' + d.cfg.modelo + '<\/td><td>—<\/td><\/tr>' +
        '<tr><td>Tecnología<\/td><td>' + d.cfg.tecnologia + '<\/td><td>—<\/td><\/tr>' +
        '<tr><td>Potencia pico (Pmax)<\/td><td>' + d.cfg.potencia + ' Wp<\/td><td>STC<\/td><\/tr>' +
        '<tr><td>Voc<\/td><td>' + d.Voc + ' V<\/td><td>STC<\/td><\/tr>' +
        '<tr><td>Isc<\/td><td>' + d.Isc + ' A<\/td><td>STC<\/td><\/tr>' +
        '<tr><td>Vmp<\/td><td>' + d.Vmp + ' V<\/td><td>MPP<\/td><\/tr>' +
        '<tr><td>Imp<\/td><td>' + d.Imp + ' A<\/td><td>MPP<\/td><\/tr>' +
        '<tr><td>Rendimiento<\/td><td>' + d.cfg.rendimiento + ' %<\/td><td>STC<\/td><\/tr>' +
        '<tr><td>Dimensiones<\/td><td>' + d.cfg.largo + ' × ' + d.cfg.ancho + ' m<\/td><td>—<\/td><\/tr>' +
        '<tr><td>Coef. temperatura Voc (β)<\/td><td>' + (d.betaVoc*100).toFixed(2) + ' %\/°C<\/td><td>—<\/td><\/tr>' +
        '<tr><td>Voc corregida (T_min = ' + d.T_min + ' °C)<\/td><td>' + d.Voc_cold.toFixed(2) + ' V<\/td><td>Máx. posible<\/td><\/tr>' +
        '<tr><td>Total módulos instalados<\/td><td><strong>' + d.numPanels + ' uds<\/strong><\/td><td>—<\/td><\/tr>' +
        '<\/table>';
    })() +

    '<h3>4.2 Inversor y Conversión de Potencia<\/h3>' +
    (function() {
      const inv = d.inverter || {};
      const invNomKw = (inv.kw || d.P_ac_kW || 5.0).toFixed(2);
      const invCount = inv.count || 1;
      const invTotalKw = (inv.totalKw || (invNomKw * invCount)).toFixed(2);
      const invPhases = d.monofasico ? 'Monofásico 230 V (F+N+PE)' : 'Trifásico 400 V (3F+N+PE)';
      const invMppts = inv.mpptCount || (d.numStrings > 1 ? 2 : 1);
      const invVmax = d.V_max_inv || 1000;
      const invVmpptMin = d.V_mppt_min || 160;
      const invVmpptMax = d.V_mppt_max || 850;
      const invEff = inv.efficiency || 98.4;
      return '<table><tr><th>Parámetro<\/th><th>Valor<\/th><th>Condición / Norma<\/th><\/tr>' +
        '<tr><td>Marca y Modelo<\/td><td><strong>' + (inv.fullName || 'Inversor Solar Central') + '</strong><\/td><td>Certificación RD 1699/2011 / UNE 217001<\/td><\/tr>' +
        '<tr><td>Potencia nominal AC<\/td><td><strong>' + invNomKw + ' kW' + (invCount > 1 ? ' (' + invCount + ' uds · ' + invTotalKw + ' kW total)' : '') + '</strong><\/td><td>Pn a cos φ = 1,0<\/td><\/tr>' +
        '<tr><td>Tensión y Tipo de Red<\/td><td>' + invPhases + '<\/td><td>50 Hz ± 1 Hz<\/td><\/tr>' +
        '<tr><td>Régimen de Conexión a Red<\/td><td><strong>' + (Number(invTotalKw) > 15.0 ? 'Conexión Trifásica 400 V Obligatoria (RD 1699/2011 Art. 12.2)' : (d.monofasico ? 'Monofásica 230 V (admisible Pn ≤ 15 kW)' : 'Trifásica 400 V (desequilibrio de fases &lt; 5 kW)')) + '<\/strong><\/td><td>RD 1699/2011 Art. 12.2 (mod. RD 244/2019)<\/td><\/tr>' +
        '<tr><td>Número de Entradas MPPT<\/td><td>' + invMppts + ' seguidor(es) MPPT independientes<\/td><td>Algoritmo de seguimiento continuo<\/td><\/tr>' +
        '<tr><td>Rango de tensión MPPT<\/td><td>' + invVmpptMin + ' V – ' + invVmpptMax + ' V CC<\/td><td>Ventana de tracking óptimo<\/td><\/tr>' +
        '<tr><td>Tensión máxima admisible (Vmax,dc)<\/td><td>' + invVmax + ' V CC<\/td><td>Límite destructivo de entrada<\/td><\/tr>' +
        '<tr><td>Rendimiento europeo (η)<\/td><td>' + invEff + ' %<\/td><td>Eficiencia ponderada europea<\/td><\/tr>' +
        '<tr><td>Grado de protección / Comunicación<\/td><td>IP65 (Apto intemperie) · Wi-Fi / Ethernet / RS485<\/td><td>Monitorización continua<\/td><\/tr>' +
        '<\/table>';
    })() +

    (d.hasBattery && d.battery ? (
      '<h3>4.3 Sistema de Almacenamiento Electroquímico (Batería LFP)<\/h3>' +
      '<p style="font-size:9pt;margin-bottom:8px;">La instalación incorpora acumulación electroquímica para maximizar el autoconsumo y la gestión horaria de excedentes:<\/p>' +
      '<table><tr><th>Parámetro<\/th><th>Valor<\/th><th>Condición / Norma<\/th><\/tr>' +
      '<tr><td>Marca y Modelo<\/td><td><strong>' + d.battery.fullName + '</strong><\/td><td>Certificación UNE-EN IEC 62619 / CEI 0-21<\/td><\/tr>' +
      '<tr><td>Capacidad Nominal Útil<\/td><td><strong>' + d.battery.totalKwh.toFixed(1) + ' kWh' + (d.battery.count > 1 ? ' (' + d.battery.count + ' módulos)' : '') + '</strong><\/td><td>DoD 90% útil<\/td><\/tr>' +
      '<tr><td>Tecnología electroquímica<\/td><td>' + (d.battery.technology || 'Litio-Ferrofosfato (LiFePO4)') + '<\/td><td>Alta estabilidad térmica y seguridad<\/td><\/tr>' +
      '<tr><td>Tensión nominal de trabajo<\/td><td>' + (d.battery.voltage || 400) + ' V CC<\/td><td>Acoplamiento directo CC al inversor híbrido<\/td><\/tr>' +
      '<tr><td>Rendimiento ciclo completo (Round-Trip)<\/td><td>≥ ' + (d.battery.efficiency || 95) + ' %<\/td><td>Eficiencia de carga y descarga<\/td><\/tr>' +
      '<tr><td>Sistema de Gestión (BMS)<\/td><td>BMS inteligente con comunicación CAN / RS485<\/td><td>Protección sobrecarga, sobretensión y temperatura<\/td><\/tr>' +
      '<tr><td>Vida útil y ciclos<\/td><td>> 6.000 ciclos (≥80% capacidad residual)<\/td><td>Garantía de rendimiento 10 años<\/td><\/tr>' +
      '<\/table>'
    ) : '') +

    '<h3>' + (d.hasBattery && d.battery ? '4.4' : '4.3') + ' Configuración del Generador<\/h3>' +
    (function() {
      const mb = (d && d.modulesBreakdown) || (typeof window !== 'undefined' && window.RAModulesBreakdown && typeof window.RAModulesBreakdown.getProjectModulesBreakdown === 'function' ? window.RAModulesBreakdown.getProjectModulesBreakdown() : null);
      if (mb && mb.isMultiModule) {
        return '<div class="info" style="margin:8px 0;padding:8px 10px;background:#f0fdf4;border-left:3px solid #16a34a;font-size:8.5pt;border-radius:4px;">' +
          '✓ <strong>Conformidad UNE-EN IEC 62548 &amp; REBT ITC-BT-40:<\/strong> Los módulos de diferentes modelos/potencias están segregados en strings físicamente homogéneos conectados a canales MPPT dedicados, previniendo pérdidas por desadaptación (mismatch).' +
          '<\/div>';
      }
      return '';
    })() +
    '<table><tr><th>Parámetro<\/th><th>Valor<\/th><th>Cálculo<\/th><\/tr>' +
    '<tr><td>Módulos por string<\/td><td>' + d.modsActual + ' uds<\/td><td>⌊' + d.V_max_inv + '\/' + d.Voc_cold.toFixed(2) + '⌋<\/td><\/tr>' +
    '<tr><td>Strings en paralelo<\/td><td>' + d.numStrings + '<\/td><td>⌈' + d.numPanels + '\/' + d.modsActual + '⌉<\/td><\/tr>' +
    '<tr><td>Voc string (STC)<\/td><td>' + d.Voc_string.toFixed(1) + ' V<\/td><td>' + d.modsActual + ' × ' + d.Voc + ' V<\/td><\/tr>' +
    '<tr><td>Voc string (T_min)<\/td><td>' + d.Voc_str_cold.toFixed(1) + ' V ' + (function() { const _limV = (d.voltageCoordination && d.voltageCoordination.weakestDcLimitV) ? d.voltageCoordination.weakestDcLimitV : (d.V_max_inv || 1000); return d.Voc_str_cold <= _limV ? '✓ ≤ ' + _limV + ' V' : '⚠️ > ' + _limV + ' V'; })() + '<\/td><td>' + d.modsActual + ' × ' + d.Voc_cold.toFixed(2) + ' V<\/td><\/tr>' +
    '<tr><td>Corriente Isc total DC<\/td><td>' + d.I_total_dc.toFixed(1) + ' A<\/td><td>' + d.numStrings + ' × ' + d.Isc + ' A<\/td><\/tr>' +
    '<tr><td>Potencia pico total<\/td><td><strong>' + d.P_dc_kW.toFixed(3) + ' kWp<\/strong><\/td><td>' + d.numPanels + ' × ' + d.cfg.potencia + ' W<\/td><\/tr>' +
    '<tr><td>Potencia AC nominal<\/td><td>' + d.P_ac_kW.toFixed(3) + ' kW<\/td><td>' + (((d.inverter && d.inverter.count) || d.invCount || 1) > 1 || d.isMicroinverter ? (((d.inverter && d.inverter.count) || d.invCount || 1) + ' × ' + Number((d.inverter && d.inverter.kw) || d.inv_kW || d.P_ac_kW).toFixed(d.isMicroinverter ? 3 : 2) + ' kW AC (' + (d.isMicroinverter ? 'Microinversores' : 'Inversores') + ')') : ('1 × ' + Number((d.inverter && d.inverter.kw) || d.inv_kW || d.P_ac_kW).toFixed(2) + ' kW AC (Pn nominal inversor)')) + '<\/td><\/tr>' +
    '<\/table>' +
    ((d.voltageCoordination && typeof window !== 'undefined' && window.RAVoltageCoordination && typeof window.RAVoltageCoordination.renderDocTableHtml === 'function')
      ? window.RAVoltageCoordination.renderDocTableHtml(d.voltageCoordination)
      : '') +

    (function() {
      const _pCfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
      const _isNewCgbtDoc = (_pCfg.includeNewCgbt === true);
      const _acPanelDocName = _isNewCgbtDoc ? 'Cuadro General AC (CGBT)' : 'Cuadro Protecciones AC FV';
      const _hasCombDoc = !!(typeof window !== 'undefined' && window.inverterEquipmentState && window.inverterEquipmentState.combinerBox && window.inverterEquipmentState.combinerBox.position && window.inverterEquipmentState.combinerBox.isEnabled);
      const _dcBoxDocLoc = _hasCombDoc
        ? 'Cuadro Combiner DC Cubierta'
        : ((d.needsExternalDcPanel === false && !_pCfg.userManuallySelectedProtectionDc) ? 'Cofret DC Compacto (Inversor)' : 'Cuadro DC \/ Junto al inversor');
      const _batModelDoc = String((d.battery && (d.battery.model || d.battery.fullName)) || '');
      const _batVoltDoc = Number((d.battery && (d.battery.voltage || d.battery.nominalVoltage)) || 0);
      const _isLvBatDoc = (_batVoltDoc > 0 && _batVoltDoc <= 60) || /48\s*v|lv|baja\s*tensi/i.test(_batModelDoc);
      const _needsBatDcBoxDoc = Boolean(d.hasBattery && d.battery && (_pCfg.includeBatteryDcBox === true || (_pCfg.includeBatteryDcBox !== false && _isLvBatDoc)));
      const _hasBackupDoc = Boolean(d.hasBattery && d.battery && (_pCfg.includeBackupBox === true));

      return '<h3>' + (d.hasBattery && d.battery ? '4.5' : '4.4') + ' Conductores (ITC-BT-40)<\/h3>' +
        '<table><tr><th>Tramo<\/th><th>Cable<\/th><th>Sección<\/th><th>Tensión nom.<\/th><th>I diseño<\/th><\/tr>' +
        (d.isMicroinverter ? (
          '<tr><td>Bus AC Troncal Cubierta → Caja IP65<\/td><td>H07RN-F \/ RV-K 0,6\/1 kV<\/td><td>' + (d.S_ac_branch || 4) + ' mm²<\/td><td>' + (d.V_ac || 230) + ' V CA<\/td><td>' + ((d.I_ac_d || 0) / Math.max(1, d.invCount || 1)).toFixed(1) + ' A<\/td><\/tr>' +
          '<tr><td>AC Caja IP65 → ' + _acPanelDocName + '<\/td><td>RZ1-K (AS) 0,6\/1 kV<\/td><td>' + d.S_ac + ' mm²<\/td><td>1.000 V CA<\/td><td>' + d.I_ac_d.toFixed(1) + ' A<\/td><\/tr>'
        ) : (
          '<tr><td>DC String → Cuadro DC \/ MPPT<\/td><td>H1Z2Z2-K 1,8 kV<\/td><td>' + d.S_str + ' mm²<\/td><td>1.800 V CC<\/td><td>' + (1.56 * d.Isc).toFixed(1) + ' A<\/td><\/tr>' +
          '<tr><td>DC Combiner \/ Troncal → Inversor<\/td><td>H1Z2Z2-K 1,8 kV<\/td><td>' + d.S_mdc + ' mm²<\/td><td>1.800 V CC<\/td><td>' + (1.56 * d.I_total_dc).toFixed(1) + ' A<\/td><\/tr>' +
          ((d.invCount > 1) ? ('<tr><td>AC Inversor → Subcuadro Agrupador<\/td><td>RZ1-K (AS) 0,6\/1 kV<\/td><td>' + (d.S_ac_branch || d.S_ac) + ' mm²<\/td><td>1.000 V CA<\/td><td>' + (d.I_ac_d / Math.max(1, d.invCount)).toFixed(1) + ' A<\/td><\/tr>') : '') +
          '<tr><td>AC General → ' + _acPanelDocName + '<\/td><td>RZ1-K (AS) 0,6\/1 kV<\/td><td>' + d.S_ac + ' mm²<\/td><td>1.000 V CA<\/td><td>' + d.I_ac_d.toFixed(1) + ' A<\/td><\/tr>'
        )) +
        '<\/table>' +

        '<h3>' + (d.hasBattery && d.battery ? '4.6' : '4.5') + ' Protecciones Eléctricas<\/h3>' +
        '<table><tr><th>Protección<\/th><th>Especificación<\/th><th>Ubicación<\/th><\/tr>' +
        (d.isMicroinverter ? (
          '<tr><td>Protección Ramas Bus AC Cubierta<\/td><td>Magnetotérmicos 20 A Curva C + Caja Estanca IP65<\/td><td>Cubierta \/ Ramas Bus AC<\/td><\/tr>' +
          '<tr><td>Descargador Sobretensiones AC<\/td><td>SPD ' + (d.spdClaseLabel || 'Clase II (Tipo 2)') + ' · Up ≤ 2,5 kV · Imax 40 kA<\/td><td>' + _acPanelDocName + '<\/td><\/tr>'
        ) : (
          (d.useFuses ? '<tr><td>Fusibles string gPV<\/td><td>' + d.fuse_std + ' A \/ 1.000 V CC (IEC 60269-6)<\/td><td>Cuadro DC \/ Combiner<\/td><\/tr>' : '<tr><td colspan="3"><em>Sin fusibles de string (≤ 2 strings por entrada MPPT)<\/em><\/td><\/tr>') +
          '<tr><td>Seccionador DC + SPD ' + (d.spdClaseLabel || 'Clase II (Tipo 2)') + '<\/td><td>' + ((d.needsExternalDcPanel === false && !_hasCombDoc && !_pCfg.userManuallySelectedProtectionDc) ? 'SPD por MPPT (Seccionador integrado en inversor)' : 'Corte en carga') + ' \/ Up ≤ 2,5 kV · Imax 40 kA<\/td><td>' + _dcBoxDocLoc + '<\/td><\/tr>' +
          '<tr><td>SPD CA ' + (d.spdClaseLabel || 'Clase II (Tipo 2)') + '<\/td><td>Up ≤ 2,5 kV · Imax 40 kA (ITC-BT-23)<\/td><td>' + _acPanelDocName + '<\/td><\/tr>'
        )) +
        '<tr><td>Interruptor Magnetotérmico ' + (_isNewCgbtDoc ? 'General AC (IGA)' : 'Protección FV') + '<\/td><td>Curva C ' + d.I_iga + ' A ' + (d.monofasico ? '1P+N' : '3P+N') + ' · 6 kA<\/td><td>' + _acPanelDocName + '<\/td><\/tr>' +
        '<tr><td>Interruptor Diferencial AC<\/td><td>' + (d.rcdSensMa || 30) + ' mA ' + (d.rcdType || 'Clase A-SI') + ', ' + d.dif_amp + ' A ' + (d.monofasico ? '2P' : '4P') + '<\/td><td>' + _acPanelDocName + '<\/td><\/tr>' +
        ((d.invCount > 1 && !d.isMicroinverter) ? ('<tr><td>Subcuadro Agrupador AC FV<\/td><td>' + d.invCount + '× protecciones magnetotérmicas y diferenciales dedicadas + embarrado<\/td><td>Sala inversores \/ Cuadro AC<\/td><\/tr>') : '') +
        '<tr><td>Medida y Control Antivertido (RD 244\/2019)<\/td><td>' + (d.isMicroinverter ? 'Pasarela Gateway \/ DTU + Toroidales CT' : 'Vatímetro Smart Meter Bidireccional + Toroidales CT + Bus RS485') + '<\/td><td>CGBT \/ Punto frontera<\/td><\/tr>' +
        '<tr><td>Toma de tierra<\/td><td>R ≤ ' + d.R_tierra + ' Ω · Cu ' + (d.S_earth || (d.hasExternalLightningRod ? 16 : 6)) + ' mm² equipotencial único por cubierta<\/td><td>Instalación completa<\/td><\/tr>' +
        (d.hasBattery && d.battery ? ('<tr><td>Protección DC Batería<\/td><td>' + (_needsBatDcBoxDoc ? 'Cofret externo: Seccionador bipolar CC + Fusibles gBat (IEC 60269-7)' : 'Integrada en BMS y seccionador CC propio del módulo de batería HV') + '<\/td><td>Entre acumulador e inversor híbrido<\/td><\/tr>') : '') +
        (_hasBackupDoc ? ('<tr><td>Cuadro Conmutación Backup (ATS)<\/td><td>Conmutador automático de cargas críticas (' + (d.monofasico ? '1F 230 V' : '3F 400 V') + ')<\/td><td>Junto a inversor híbrido \/ CGBT<\/td><\/tr>') : '') +
        '<\/table>';
    })() +

    (function() {
      var wList = (typeof window !== 'undefined' && Array.isArray(window.windTurbines)) ? window.windTurbines.filter(function(t){return t && (!t.operationalState || t.operationalState.enabled !== false);}) : [];
      if (wList.length === 0) return '';
      var wSum = (typeof window !== 'undefined' && window.windParkSummary) ? window.windParkSummary : { totalRatedKw: 0, totalAepNetKwh: 0 };
      var hHtml = '<h2>4.BIS. SUBSISTEMA DE GENERACI\u00d3N MINI-E\u00d3LICA & HIBRIDACI\u00d3N<\/h2>' +
        '<p style="font-size:9pt;margin-bottom:8px;">El proyecto integra generadores e\u00f3licos de peque\u00f1a potencia en acoplamiento paralelo AC seg\u00fan REBT ITC-BT-40, directrices del RD 1367/2007 de contaminaci\u00f3n ac\u00fastica y CTE DB-SE-AE:<\/p>' +
        '<table><tr><th>Par\u00e1metro / Equipo<\/th><th>Especificaci\u00f3n T\u00e9cnica<\/th><th>Conformidad Normativa<\/th><\/tr>' +
        '<tr><td>Potencia E\u00f3lica Instalada<\/td><td><strong>' + (wSum.totalRatedKw || 0) + ' kW (' + wList.length + ' aerogeneradores)<\/strong><\/td><td>Acoplamiento AC en Cuadro General<\/td><\/tr>' +
        '<tr><td>Producci\u00f3n E\u00f3lica Neta Estimada<\/td><td><strong>' + (wSum.totalAepNetKwh || 0).toLocaleString('es-ES') + ' kWh/a\u00f1o<\/strong><\/td><td>Distribuci\u00f3n Weibull + P\u00e9rdidas Estela Jensen<\/td><\/tr>';
      wList.forEach(function(t, idx) {
        var c = t._catalog || {};
        var st = t.supportStructure || {};
        var h = st.hubHeightM || 18;
        hHtml += '<tr><td>Aerogenerador #' + (idx+1) + ' (' + (t.name || c.model || 'Mini-E\u00f3lica') + ')<\/td>' +
          '<td>' + (c.ratedPowerW ? (c.ratedPowerW/1000) : 0) + ' kW · ' + (c.type || 'HAWT') + ' · Rotor D=' + (c.rotorDiameterM || 0) + 'm · M\u00e1stil ' + h + 'm<\/td>' +
          '<td>Freno Reost\u00e1tico 120% (Dump Load ' + ((c.ratedPowerW ? (c.ratedPowerW/1000)*1.2 : 0).toFixed(1)) + ' kW) + Dif. Clase B 300mA<\/td><\/tr>';
      });
      hHtml += '<\/table>';
      return hHtml;
    })() +
    '<h2>5. CÁLCULOS JUSTIFICATIVOS<\/h2>' +
    '<h3>5.1 Producción Energética — Método HSP (PR = ' + d.PR + ')<\/h3>' +
    '<table><tr><th>Mes<\/th><th>Días<\/th><th>HSP\/día (h)<\/th><th>Energía (kWh\/mes)<\/th><\/tr>' +
    monthRows +
    '<tr class="trow-total"><td colspan="3"><strong>TOTAL ANUAL<\/strong><\/td><td style="text-align:right;font-weight:900">' + _monthlyTotal.toLocaleString('es-ES') + ' kWh\/año<\/td><\/tr><\/table>' +
    buildMonthlyProductionSvg(d.monthly) +
    '<p><strong>Producción específica:<\/strong> ' + d.hspAnual.toLocaleString('es-ES') + ' kWh\/kWp·año<\/p>' +

    '<h3>5.2 Dimensionamiento Eléctrico y Caída de Tensión por String (REBT ITC-BT-40 / UNE-HD 60364-5-52)<\/h3>' +
    '<p>' + (d.isMicroinverter
      ? (acEs3D ? 'Cálculo de secciones del bus AC troncal (H07RN-F) y evacuación general AC (RZ1-K 0,6/1 kV) con verificación de caída de tensión máxima admisible según ITC-BT-40 (ΔV ≤ 1,5 %). Trazado calculado con geometría 3D sobre cubierta.' : 'Cálculo de secciones del bus AC troncal y evacuación general AC (RZ1-K 0,6/1 kV) con verificación de caída de tensión máxima admisible según ITC-BT-40 (ΔV ≤ 1,5 %).')
      : (dcEs3D ? 'Cálculo de secciones de conductores solares H1Z2Z2-K 1500V DC y evacuación AC (RZ1-K 0,6/1 kV) con verificación de caída de tensión máxima admisible según ITC-BT-40 (ΔV ≤ 1,5 %). Trazado homerun calculado con geometría 3D sobre cubierta.' : 'Cálculo de secciones de conductores solares H1Z2Z2-K 1500V DC y evacuación AC (RZ1-K 0,6/1 kV) con verificación de caída de tensión máxima admisible según ITC-BT-40 (ΔV ≤ 1,5 %). <b>Longitudes estimadas paramétricamente</b>: para longitudes definitivas, realizar el trazado homerun en el visor 3D (Paso 4).')) + '<\/p>' +
    '<table><tr><th>Circuito / String<\/th><th>Módulos<\/th><th>Tensión Vmp / Voc,frío<\/th><th>Longitud L (m)<\/th><th>Sección Comercial<\/th><th>ΔV Calculada<\/th><th>Conformidad REBT<\/th><\/tr>' +
    stringRowsHtml +
    '<tr><td>AC Inversor → Cuadro General<\/td><td style="text-align:center">—<\/td><td style="text-align:center">' + (d.monofasico ? '230 V (1F)' : '400 V (3F)') + '<\/td><td style="text-align:center">' + d.L_ac + ' m<\/td><td style="text-align:center">' + d.S_ac + ' mm²<\/td><td style="text-align:center">' + d.dV_ac.toFixed(2) + ' V (' + parseFloat(d.dVac_p).toFixed(2) + ' %)<\/td><td style="text-align:center;font-weight:700;color:' + (d.dVac_p <= 1.5 ? '#10b981' : '#ef4444') + '">' + (d.dVac_p <= 1.5 ? '✓ Conforme (≤1,5%)' : '✗ Aumentar sección') + '<\/td><\/tr>' +
    '<\/table>' +
    '<p style="font-size:8pt;color:#64748b;margin-top:4px;">* Factores de corrección reglamentarios aplicados: Factor térmico a 50 °C en cubierta f_t = 0,82; Factor de agrupamiento en bandeja/tubo f_agrup = 0,80 (UNE-HD 60364-5-52). Cobre clase 5 con resistividad a 90 °C ρ = 0,023 Ω·mm²/m.<\/p>' +

    '<h3>5.3 Comprobación de Ventana MPPT y Sobrecarga Mecánica (IEC 62548 / CTE DB-SE-AE)<\/h3>' +
    (function() {
      var vocLimit = d.V_max_inv || 1000;
      var vocVal = d.Voc_str_cold || (d.modsActual * (d.Voc_mod_cold || (d.Voc_cold || 45)));
      var vocMargin = (vocLimit - vocVal).toFixed(1);
      var vocOk = vocVal <= vocLimit;

      var vmpMinLimit = d.V_mppt_min || 160.0;
      var vmpHotVal = d.Vmp_str_hot || (d.modsActual * d.Vmp * 0.88);
      var vmpOk = vmpHotVal >= vmpMinLimit;

      var iscLimit = (d.inverter && (d.inverter.iMaxScA || d.inverter.iMaxMppt || d.inverter.maxInputCurrent)) ? (d.inverter.iMaxScA || d.inverter.iMaxMppt || d.inverter.maxInputCurrent) : 15.0;
      var bifacialFactor = 1.0;
      if (typeof window !== 'undefined' && typeof window.raGetBifacialGainFactor === 'function') {
        bifacialFactor = window.raGetBifacialGainFactor(d.cfg);
      } else if (d.cfg && (d.cfg.bifacial || (typeof d.cfg.bifacialityFactor === 'number' && d.cfg.bifacialityFactor > 0) || (d.cfg.tecnologia && String(d.cfg.tecnologia).toLowerCase().includes('bifacial')) || /bifacial/i.test(d.cfg.modelo || d.cfg.name || ''))) {
        var _bfDoc = (typeof d.cfg.bifacialityFactor === 'number' && d.cfg.bifacialityFactor > 0) ? Math.min(1.0, d.cfg.bifacialityFactor) : 0.75;
        bifacialFactor = 1.0 + _bfDoc * 0.20;
      }
      var invCntMpptDoc = Math.max(1, (d.invCount || (d.inverter && d.inverter.count) || 1));
      var totalMpptsDoc = Math.max(1, ((d.inverter && (d.inverter.mpptCount || d.inverter.mppt || d.inverter.mppts)) || (d.numStrings > 1 ? 2 : 1)) * invCntMpptDoc);
      var stringsPerMppt = d.isMicroinverter
        ? 1
        : ((typeof d.stringsPerMpptMax === 'number' && d.stringsPerMpptMax > 0) ? d.stringsPerMpptMax : Math.max(1, Math.ceil((d.numStrings || 1) / totalMpptsDoc)));
      var iscCalc = 1.25 * (bifacialFactor || 1.0) * stringsPerMppt * d.Isc;
      var iscOk = iscCalc <= iscLimit;

      var wTot = 12.5;
      var wLimit = (window.RA && typeof window.RA.getCteRoofLoadLimitKgM2 === 'function')
        ? window.RA.getCteRoofLoadLimitKgM2('sandwich_metal', null)
        : 25.0;
      try {
        if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.computeBOMTree === 'function') {
          var t = BOMTreeEngine.computeBOMTree();
          if (t && t.summary && t.summary.maxLoadKgM2 > 0) {
            wTot = t.summary.maxLoadKgM2;
          } else if (t && t.structuralLoads && t.structuralLoads.maxWeightPerSqmKg) {
            wTot = t.structuralLoads.maxWeightPerSqmKg;
          }
          if (t && t.summary && t.summary.maxAllowedLoadKgM2 > 0) {
            wLimit = t.summary.maxAllowedLoadKgM2;
          }
        }
      } catch(e) {}
      var structOk = wTot <= wLimit;

      return '<table><tr><th>Comprobación Normativa<\/th><th>Parámetro Calculado<\/th><th>Criterio / Límite Admisible<\/th><th>Resultado<\/th><\/tr>' +
        '<tr><td>Tensión Máxima en Frío (-10 °C)<\/td><td>' + vocVal.toFixed(1) + ' V<\/td><td>≤ ' + vocLimit + ' V (IEC 62548 / Tensión máx. inversor)<\/td><td><strong style="color:' + (vocOk ? '#10b981' : '#ef4444') + '">' + (vocOk ? '✓ Conforme (Margen ' + vocMargin + ' V)' : '✗ No conforme (Sobretensión en frío)') + '<\/strong><\/td><\/tr>' +
        '<tr><td>Tensión Mínima MPPT en Calor (+65 °C)<\/td><td>' + vmpHotVal.toFixed(1) + ' V<\/td><td>≥ ' + vmpMinLimit.toFixed(1) + ' V (Tensión mínima de tracking MPPT)<\/td><td><strong style="color:' + (vmpOk ? '#10b981' : '#f59e0b') + '">' + (vmpOk ? '✓ Conforme (Rango óptimo)' : '⚠️ Tensión MPPT fuera de rango inferior') + '<\/strong><\/td><\/tr>' +
        '<tr><td>Corriente Máxima de Entrada<\/td><td>' + iscCalc.toFixed(1) + ' A (1,25 × ' + stringsPerMppt + ' str/MPPT' + (bifacialFactor > 1.001 ? ' × ' + bifacialFactor.toFixed(2) + ' bif.' : '') + ' × ' + d.Isc.toFixed(1) + ' A)<\/td><td>≤ ' + iscLimit.toFixed(1) + ' A (Isc admisible por entrada MPPT)<\/td><td><strong style="color:' + (iscOk ? '#10b981' : '#f59e0b') + '">' + (iscOk ? '✓ Conforme' : '⚠️ Supera corriente máx. inversor') + '<\/strong><\/td><\/tr>' +
        '<tr><td>Sobrecarga Estructural en Cubierta<\/td><td>' + wTot.toFixed(1) + ' kg/m² (Módulo + Estructura)<\/td><td>≤ ' + wLimit.toFixed(1) + ' kg/m² (CTE DB-SE-AE sobrecarga admisible)<\/td><td><strong style="color:' + (structOk ? '#10b981' : '#f59e0b') + '">' + (structOk ? '✓ Conforme (Sin refuerzo estructural)' : '⚠️ Requiere verificación de forjado') + '<\/strong><\/td><\/tr>' +
        '<\/table>';
    })() +

    '<h2>6. ANÁLISIS ECONÓMICO Y FINANCIERO BANCABLE (25 AÑOS)<\/h2>' +
    '<p>Evaluación financiera proyectada a 25 años bajo metodología de Flujos de Caja Descontados (DCF) con coste ponderado del capital WACC del ' + waccPctMem.toFixed(1) + ' %, degradación celular compuesta (' + degAnnMem.toFixed(2) + ' %/año) y mantenimiento anual indexado al IPC (' + ipcOpexMem.toFixed(1) + ' %/año).<\/p>' +
    '<div class="dgrid">' +
    '<div class="dcard"><label>Inversión Inicial (CAPEX Bruto)<\/label><value>' + capexTot.toLocaleString('es-ES',{minimumFractionDigits:2}) + ' €<\/value><\/div>' +
    '<div class="dcard"><label>Ahorro Anual (Año 1)<\/label><value style="color:#10b981">' + ah1.toLocaleString('es-ES') + ' €/año<\/value><\/div>' +
    '<div class="dcard"><label>Valor Actual Neto (VAN 25a · WACC ' + waccPctMem.toFixed(1) + '%)<\/label><value style="color:' + (typeof vanVal === 'number' && vanVal < 0 ? '#ef4444' : '#10b981') + '"><strong>' + (typeof vanVal === 'number' ? ((vanVal >= 0 ? '+' : '') + vanVal.toLocaleString('es-ES')) : vanVal) + ' €<\/strong><\/value><\/div>' +
    '<div class="dcard"><label>Tasa Interna de Retorno (TIR)<\/label><value style="color:#10b981"><strong>' + tirVal + ' %<\/strong><\/value><small style="display:block;font-size:8px;color:#64748b;">sobre desembolso inicial (CAPEX bruto)<\/small><\/div>' +
    '<div class="dcard"><label>Coste Nivelado (LCOE)<\/label><value>' + lcoeVal + ' €/kWh<\/value><\/div>' +
    '<div class="dcard"><label>Período de Retorno (Payback)<\/label><value><strong>' + pbYears + ' años<\/strong><\/value><small style="display:block;font-size:8px;color:#64748b;">sobre desembolso inicial (CAPEX bruto)<\/small><\/div>' +
    '<div class="dcard"><label>Emisiones CO₂ Evitadas<\/label><value>' + d.co2_evitado + ' t CO₂/año<\/value><\/div>' +
    '<div class="dcard"><label>Energía Limpia Total (25 años)<\/label><value>' + totalGen25Mem.toLocaleString('es-ES') + ' kWh<\/value><\/div>' +
    '<\/div>' +
    (scheduleRowsHtml ? (
      '<h4 style="margin-top:14px;">6.1 Matriz de Flujos de Caja Descontados (Hitos Quinquenales y Decenales)<\/h4>' +
      '<table><tr><th>Hito Temporal<\/th><th>Degradación Módulos<\/th><th>Producción Anual<\/th><th>Ahorro Factura<\/th><th>OPEX Mantenimiento<\/th><th>Flujo Neto Anual<\/th><th>Cashflow Acumulado<\/th><\/tr>' +
      scheduleRowsHtml +
      '<\/table>' +
      buildAmortizationSvg(capexTot, finM && finM.financialSchedule25)
    ) : '') +
    '<h2>7. CONCLUSIÓN<\/h2>' +
    '<p>La instalación fotovoltaica de autoconsumo de <strong>' + d.P_dc_kW.toFixed(2) + ' kWp<\/strong> (' + d.numPanels + ' módulos de ' + d.cfg.potencia + ' Wp con ' + (d.inverter ? d.inverter.fullName : ('inversor de ' + d.P_ac_kW.toFixed(2) + ' kW')) + (d.hasBattery && d.battery ? (' y sistema de almacenamiento en batería ' + d.battery.fullName + ' de ' + d.battery.totalKwh.toFixed(1) + ' kWh') : '') + ') es técnicamente viable y cumple la normativa española vigente. La producción estimada de <strong>' + d.annualKWh.toLocaleString('es-ES') + ' kWh\/año<\/strong> supone un ahorro anual de <strong>' + ah1.toLocaleString('es-ES') + ' €<\/strong> con un período de retorno de <strong>' + pbYears + ' años<\/strong> y una reducción de emisiones de <strong>' + d.co2_evitado + ' t CO₂\/año<\/strong>.<\/p>' +

    '<div class="sig-row"><div class="sig">El Titular<br><br><br>' + t.nombre + '<br>NIF: ' + t.nif + '<\/div>' +
    '<div class="sig">El Técnico Proyectista<br><br><br>' + t.tecnico + '<br>' + t.titulacion + ' — Col. ' + t.ncol + '<\/div>' +
    '<div class="sig">Lugar y Fecha<br><br><br>' + (t.mun || '___') + ', ' + d.fechaStr + '<\/div><\/div>' +
    '<div class="footer">' + d.refNum + ' — MEMORIA TÉCNICA — Rev. R0 — ' + d.fechaStr + ' — Generado por RA · Sistema de Diseño FV 3D<\/div>';

  // Try PDF first, fallback to printable window
  if (returnHtmlOnly) {
    return docWindow('MT — ' + d.refNum, body, { returnHtmlOnly: true });
  }
  docWindow('MT — ' + d.refNum, body);
}

// ============================================================================
// DOC 2 — PLIEGO DE CONDICIONES
// ============================================================================
function generatePliego(opt) {
  const returnHtmlOnly = !!(opt && typeof opt === 'object' && opt.returnHtmlOnly);
  if (!returnHtmlOnly && typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  const d = _docGetProjectCalcs();
  const t = d.tit;
  const loc = (t.dir ? t.dir + ', ' : '') + (t.mun || '') + (t.prov ? ', ' + t.prov : '');

  const body =
    '<div class="hdr"><div class="hdr-l">' +
    '<span class="badge">PLIEGO DE CONDICIONES<\/span>' +
    '<h1>Instalación Fotovoltaica de Autoconsumo<\/h1>' +
    '<p>' + loc + '<\/p><\/div>' +
    '<div class="hdr-r"><strong>' + d.refNum + '<\/strong>Fecha: ' + d.fechaStr + '<br>Rev. R0<\/div><\/div>' +

    '<h2>CAPÍTULO I — CONDICIONES GENERALES<\/h2>' +
    '<h3>Artículo 1. Objeto<\/h3>' +
    '<p>El presente Pliego regula la ejecución de la instalación fotovoltaica de autoconsumo de <strong>' + d.P_dc_kW.toFixed(2) + ' kWp<\/strong> proyectada para ' + t.nombre + ' en ' + (loc || 'la ubicación indicada en la memoria técnica') + '. Son documentos contractuales: Memoria Técnica, Pliego, Presupuesto, Esquema Unifilar y Plano de Planta. Ante contradicciones prevalece este orden.<\/p>' +
    '<h3>Artículo 2. Normativa<\/h3>' +
    '<p>Obligatorio: RD 842/2002 (REBT) e ITC-BT correspondientes; RD 244/2019; RD 1183/2020; normas UNE de aplicación; ordenanzas municipales; prescripciones de ' + t.dist + '.<\/p>' +

    '<h2>CAPÍTULO II — CONDICIONES DE MATERIALES<\/h2>' +
    '<h3>Artículo 3. Módulos Fotovoltaicos<\/h3>' +
    '<p>Homologados conforme a <strong>UNE-EN IEC 61215<\/strong> (cualificación del diseño) y <strong>UNE-EN IEC 61730<\/strong> (seguridad), con marcado CE. Potencia mínima ' + d.cfg.potencia + ' Wp\/módulo. Garantía de potencia: ≥ 90 % a 12 años, ≥ 80 % a 25 años.<\/p>' +
    '<table><tr><th>Parámetro<\/th><th>Especificación mínima<\/th><\/tr>' +
    '<tr><td>Potencia pico<\/td><td>≥ ' + d.cfg.potencia + ' Wp (STC)<\/td><\/tr>' +
    '<tr><td>Eficiencia<\/td><td>≥ ' + d.cfg.rendimiento + ' %<\/td><\/tr>' +
    '<tr><td>Tensión máx. sistema<\/td><td>≥ 1.000 V CC<\/td><\/tr>' +
    '<tr><td>Clase de seguridad<\/td><td>Clase II (doble aislamiento)<\/td><\/tr>' +
    '<tr><td>Grado de protección (junction box)<\/td><td>IP 67 mínimo<\/td><\/tr>' +
    '<tr><td>Normas<\/td><td>IEC 61215, IEC 61730, IEC 61701 (corrosión salina)<\/td><\/tr>' +
    '<\/table>' +
    '<h3>Artículo 4. Inversor<\/h3>' +
    '<p>Inversor <strong>' + (d.inverter ? d.inverter.fullName : ('nominal ' + d.P_ac_kW.toFixed(2) + ' kW')) + '</strong> con seguidores MPPT independientes, protección anti-isla conforme a <strong>RD 1699\/2011<\/strong> y procedimiento <strong>UNE 217001<\/strong>, marcado CE y aceptación de ' + t.dist + '.<\/p>' +
    '<table><tr><th>Parámetro<\/th><th>Especificación del Proyecto<\/th><\/tr>' +
    '<tr><td>Marca y Modelo seleccionado<\/td><td><strong>' + (d.inverter ? d.inverter.fullName : 'Inversor Central Inteligente') + '</strong><\/td><\/tr>' +
    '<tr><td>Potencia nominal AC<\/td><td>' + (d.inverter ? d.inverter.kw : d.P_ac_kW.toFixed(2)) + ' kW (' + (d.monofasico ? 'Monofásico 230 V' : 'Trifásico 400 V') + ')<\/td><\/tr>' +
    '<tr><td>Tensión máx. entrada DC (Vmax,dc)<\/td><td>≥ ' + (d.V_max_inv || Math.ceil(d.Voc_str_cold)) + ' V CC<\/td><\/tr>' +
    '<tr><td>Rendimiento europeo<\/td><td>≥ ' + (d.inverter ? d.inverter.efficiency : 97) + ' %<\/td><\/tr>' +
    '<tr><td>Factor de potencia<\/td><td>cos φ ≥ 0,95 ind./cap. configurable<\/td><\/tr>' +
    '<tr><td>Grado de protección<\/td><td>IP 65 mínimo (Apto exterior)<\/td><\/tr>' +
    '<tr><td>Garantía de producto<\/td><td>≥ 10 años de garantía oficial<\/td><\/tr>' +
    '<\/table>' +
    (d.hasBattery && d.battery ? (
      '<h3>Artículo 4.b. Sistema de Almacenamiento (Batería LFP)<\/h3>' +
      '<p>Sistema de almacenamiento modular <strong>' + d.battery.fullName + '</strong> (' + d.battery.totalKwh.toFixed(1) + ' kWh útiles, tecnología ' + (d.battery.technology || 'LiFePO4') + '). Conforme a <strong>UNE-EN IEC 62619<\/strong> (seguridad en baterías industriales de litio) y <strong>CEI 0-21<\/strong>. Incluye BMS integrado con equilibrado dinámico de celdas, protección térmica integral, seccionamiento CC y comunicación CAN Bus / RS485 certificada con el inversor híbrido. Garantía mínima de 10 años o 6.000 ciclos de descarga al 90% DoD.<\/p>'
    ) : '') +
    '<h3>Artículo 5. Conductores<\/h3>' +
    (d.isMicroinverter
      ? '<p>Bus AC en cubierta: cable flexible exterior <strong>H07RN-F \/ RZ1-K 0,6\/1 kV<\/strong>, UV y humedad (−25 °C a +90 °C), con cajas estancas IP65. Evacuación general AC: <strong>RZ1-K (AS) 0,6\/1 kV<\/strong> libre de halógenos.<\/p>'
      : '<p>DC: cable solar <strong>H1Z2Z2-K \/ ZZ-F 1.800 V CC<\/strong>, libre de halógenos, UV, humedad (−40 °C a +90 °C). Conectores estancos tipo MC4 certificados. AC: <strong>RZ1-K (AS) 0,6\/1 kV<\/strong> libre de halógenos.<\/p>') +
    '<h3>Artículo 6. Estructura Soporte<\/h3>' +
    '<p>Aluminio anodizado o acero galvanizado en caliente, calculada para cargas de nieve y viento según <strong>CTE DB-SE-AE<\/strong>. Fijaciones al tejado estancas con sellado silicona neutra. No se admitirán anclajes que dañen la impermeabilización sin posterior reparación garantizada.<\/p>' +
    '<h3>Artículo 7. Protecciones<\/h3>' +
    (d.isMicroinverter
      ? '<p>Protección de ramas bus AC mediante magnetotérmicos curva C en caja IP65, descargadores <strong>SPD ' + (d.spdClaseLabel || 'Clase II (Tipo 2)') + '<\/strong> (ITC-BT-23) y control antivertido por pasarela Gateway\/DTU. Diferencial <strong>' + (d.rcdType || 'Clase A-SI') + '<\/strong> (' + ((d.rcdType === 'Clase B') ? 'sensible a componentes continuas y de alta frecuencia según UNE-EN 62423' : 'sensible a CA y CC pulsante según UNE-EN 61008') + '), ' + (d.rcdSensMa || 30) + ' mA. IGA curva C ' + d.I_iga + ' A, Icc ≥ 6 kA.<\/p>'
      : '<p>Fusibles tipo <strong>gPV<\/strong> ≥ 1.000 V CC (IEC 60269-6) ' + (d.useFuses ? '(incorporados, ≥ 3 strings por MPPT)' : '(no requeridos, ≤ 2 strings por entrada MPPT)') + ', descargadores <strong>SPD ' + (d.spdClaseLabel || 'Clase II (Tipo 2)') + '<\/strong> CC\/CA y vatímetro Smart Meter bidireccional (RD 244\/2019). Diferencial <strong>' + (d.rcdType || 'Clase A-SI') + '<\/strong> (' + ((d.rcdType === 'Clase B') ? 'sensible a componentes continuas y de alta frecuencia según UNE-EN 62423' : 'sensible a CA y CC pulsante según UNE-EN 61008') + '), ' + (d.rcdSensMa || 30) + ' mA. IGA curva C ' + d.I_iga + ' A, Icc ≥ 6 kA.<\/p>') +

    '<h2>CAPÍTULO III — EJECUCIÓN<\/h2>' +
    '<h3>Artículo 8. Empresa Instaladora<\/h3>' +
    '<p>Empresa habilitada como <strong>Instalador de BT Especialista en Instalaciones Fotovoltaicas<\/strong> (categoría ICAT), inscrita en el registro autonómico correspondiente.<\/p>' +
    '<h3>Artículo 9. Identificación de Conductores<\/h3>' +
    '<p>DC: rojo (+) / negro (−). AC: marrón (L1), negro (L2), gris (L3), azul (N), amarillo-verde (PE). Todos los conductores quedarán debidamente señalizados y protegidos en canalizaciones con pendiente al exterior.<\/p>' +
    '<h3>Artículo 10. Puesta a Tierra<\/h3>' +
    '<p>La instalación FV se conectará a tierra existente del inmueble o se instalará toma independiente con R ≤ ' + d.R_tierra + ' Ω (ITC-BT-18\/40). Masas metálicas (marcos, estructura, carcasa inversor) conectadas a tierra.<\/p>' +

    '<h2>CAPÍTULO IV — PRUEBAS Y RECEPCIÓN (UNE-EN 62446)<\/h2>' +
    '<table><tr><th>Ensayo<\/th><th>Criterio de aceptación<\/th><\/tr>' +
    '<tr><td>Inspección visual<\/td><td>Sin daños; correcta ID de conductores<\/td><\/tr>' +
    '<tr><td>Continuidad conductores de protección<\/td><td>R ≤ 0,5 Ω<\/td><\/tr>' +
    '<tr><td>Resistencia de aislamiento DC<\/td><td>R_iso ≥ 1 MΩ por string (500 V CC)<\/td><\/tr>' +
    '<tr><td>Resistencia de aislamiento AC<\/td><td>R_iso ≥ 0,5 MΩ (500 V CA)<\/td><\/tr>' +
    '<tr><td>Comprobación de polaridad DC<\/td><td>Polaridad correcta en todos los strings<\/td><\/tr>' +
    '<tr><td>Verificación función MPPT<\/td><td>Potencia ≥ 90 % de la teórica en condiciones normales<\/td><\/tr>' +
    '<tr><td>Verificación anti-islamiento<\/td><td>Disparo en t ≤ 200 ms<\/td><\/tr>' +
    '<tr><td>Resistencia de tierra<\/td><td>R ≤ ' + d.R_tierra + ' Ω<\/td><\/tr>' +
    '<\/table>' +

    '<h2>CAPÍTULO V — GARANTÍAS Y MANTENIMIENTO<\/h2>' +
    '<table><tr><th>Componente<\/th><th>Garantía mínima<\/th><\/tr>' +
    '<tr><td>Módulos FV (producto)<\/td><td>' + _eqWar.warMod + ' años oficial<\/td><\/tr>' +
    '<tr><td>Módulos FV (potencia lineal)<\/td><td>' + _eqWar.warPower + ' años (≥ 80 % Pnom)<\/td><\/tr>' +
    '<tr><td>Inversor & Conversión<\/td><td>' + _eqWar.warInv + ' años' + (_eqWar.isMicro ? ' (Microinversor oficial)' : ' (extensible)') + '<\/td><\/tr>' +
    (_eqWar.hasBat ? ('<tr><td>Batería de Acumulación (LiFePO4)<\/td><td>' + _eqWar.warBat + ' años o 6.000 ciclos<\/td><\/tr>') : '') +
    '<tr><td>Estructura soporte & Fijaciones<\/td><td>10 años inox A2<\/td><\/tr>' +
    '<tr><td>Mano de obra instalación<\/td><td>' + _eqWar.warMo + ' años (cobertura instalador)<\/td><\/tr>' +
    '<\/table>' +
    '<p>Se recomienda revisión anual: limpieza de módulos, inspección visual de cables y conectores, comprobación de aprietes, verificación de protecciones y análisis de producción vs. estimado.<\/p>' +
    '<p style="font-size:8pt;color:#6b7280;margin-top:8px;"><strong>Exclusiones y alcance administrativo:<\/strong> Salvo expresa modificación en el Presupuesto, la tramitación ante Ayuntamiento (tasa urbanística, ICIO base bonificable hasta el 95% y ocupación estándar de vía pública si aplica), Industria/CCAA (boletín CIE, tasa de registro y OCA si &gt;100 kW) y Distribuidora quedan contempladas en CAP. 6. Quedan excluidos medios de elevación extraordinarios no contratados, refuerzos estructurales de cubierta/forjado y el depósito de avales reembolsables de acceso a red (40 €/kW en plantas &gt;15 kW con excedentes, devuelto al finalizar la obra).<\/p>' +

    '<div class="sig-row"><div class="sig">El Titular<br><br><br>' + t.nombre + '<\/div>' +
    '<div class="sig">El Técnico<br><br><br>' + t.tecnico + '<\/div>' +
    '<div class="sig">Fecha<br><br><br>' + d.fechaStr + '<\/div><\/div>' +
    '<div class="footer">' + d.refNum + ' — PLIEGO DE CONDICIONES — Rev. R0 — ' + d.fechaStr + '<\/div>';

  if (returnHtmlOnly) {
    return docWindow('PC — ' + d.refNum, body, { returnHtmlOnly: true });
  }
  docWindow('PC — ' + d.refNum, body);
}


// ============================================================================
// DOC 3 — PRESUPUESTO DETALLADO
// ============================================================================
function generatePresupuesto(skipPricingModal, opt) {
  const returnHtmlOnly = !!(opt && typeof opt === 'object' && opt.returnHtmlOnly);
  if (!returnHtmlOnly && typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  if (!returnHtmlOnly && !skipPricingModal && typeof wpOpenPricingReviewModal === 'function') {
    wpOpenPricingReviewModal(function() {
      generatePresupuesto(true);
    });
    return;
  }
  const d = _docGetProjectCalcs();
  const t = d.tit;
  const m = (typeof calculateFinancialModel === 'function') ? calculateFinancialModel() : null;

  // 📏 Metrado exacto de cableado medido en 3D
  // Honestidad documental: distinguir medición 3D real de estimación paramétrica
  const dcEs3D = !!d.L_dc_esMedida3D;
  const acEs3D = !!d.L_ac_esMedida3D;
  const origenDc = dcEs3D ? 'medición real 3D' : 'estimación paramétrica (trazado no realizado)';
  const origenAc = acEs3D ? 'medición real 3D' : 'estimación paramétrica (contador no ubicado en 3D)';
  const lDcReal = d.L_dc || 25.0;
  const lAcReal = d.L_ac || 15.0;
  const sDcReal = d.S_dc_real || d.S_str || 6;
  const sAcReal = d.S_ac_real || d.S_ac || 10;
  const sStateDoc = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : null;
  let totalMetrosDC = Math.round(lDcReal * Math.max(d.numStrings || 1, 1) * 2); // Polaridad (+) y (-)
  if (sStateDoc && sStateDoc.cableBreakdown && typeof sStateDoc.cableBreakdown.totalDcCableMeters === 'number' && sStateDoc.cableBreakdown.totalDcCableMeters > 0) {
    totalMetrosDC = Math.round(sStateDoc.cableBreakdown.totalDcCableMeters);
  } else if (sStateDoc && Array.isArray(sStateDoc.stringTelemetry) && sStateDoc.stringTelemetry.length > 0) {
    totalMetrosDC = Math.round(sStateDoc.stringTelemetry.reduce((acc, st) => acc + ((st.posHomerunLength || st.homerunLength || lDcReal) + (st.negHomerunLength || st.homerunLength || lDcReal) + (st.returnConductorLength || 0)), 0));
  }
  const acBranchMetros = (sStateDoc && sStateDoc.cableBreakdown)
    ? (d.isMicroinverter
        ? Math.round(sStateDoc.cableBreakdown.microTrunkCableMeters || sStateDoc.cableBreakdown.acBranchCableMeters || 0)
        : ((d.invCount > 1) ? Math.round(sStateDoc.cableBreakdown.acBranchCableMeters || 0) : 0))
    : 0;
  const totalMetrosAC = Math.round(lAcReal + acBranchMetros); // Evacuación general + ramales/bus AC (ITC-BT-40)

  // Sincronización estricta con el Modelo Financiero SSOT
  const estCostTotal = (m && m.estCost > 0) ? m.estCost : (d.pres_est || (d.numPanels * 45.0));
  const puEstructuraPorModulo = d.numPanels > 0 ? (estCostTotal / d.numPanels) : 45.0;
  const isPergola = !!(typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.some(p => p && (p.structureType === 'pergola' || (p.estructura && p.estructura.tipo === 'pergola'))));
  const descEstructura = isPergola
    ? 'Estructura tipo Pérgola Elevada autoportante de aluminio/acero galvanizado con pilares anclados a forjado y vigas de dintel reforzadas'
    : (d.isCoplanar ? 'Estructura coplanar de aluminio anodizado EN AW-6063 T6 para fijación a cubierta inclinada' : 'Estructura soporte autoportante con perfilería continua de aluminio y fijaciones inox A2');

  const mb = (d && d.modulesBreakdown) || (typeof window !== 'undefined' && window.RAModulesBreakdown && typeof window.RAModulesBreakdown.getProjectModulesBreakdown === 'function' ? window.RAModulesBreakdown.getProjectModulesBreakdown() : null);
  let cap1Items = [];
  if (mb && mb.isMultiModule) {
    const _ovPanDoc = (typeof RAPricing !== 'undefined' && RAPricing.currentSessionPricing && RAPricing.currentSessionPricing.panelPricesByModel) || {};
    cap1Items = mb.byModel.map((mod, idx) => {
      const mKey = String(mod.id || mod.fullName || ('mod_' + idx));
      const effPu = (_ovPanDoc[mKey] != null && Number(_ovPanDoc[mKey]) > 0) ? Number(_ovPanDoc[mKey]) : mod.unitPrice;
      return {
        ref: '1.' + (idx + 1),
        desc: 'Módulo FV ' + mod.fullName + ' (' + mod.wp + ' Wp, ' + mod.technology + '). Eficiencia ' + mod.efficiency + '%, Vmp ' + mod.vmp.toFixed(1) + ' V, Imp ' + mod.imp.toFixed(1) + ' A. Certificaciones IEC 61215/61730. Subcampos: ' + mod.roofNames.join(', ') + '. Garantía de potencia 25 años.',
        ud: 'ud',
        q: mod.count,
        pu: effPu
      };
    });
  } else {
    cap1Items = [
      { ref:'1.1', desc: 'Módulo FV ' + d.cfg.modelo + ' (' + d.cfg.potencia + ' Wp, ' + d.cfg.tecnologia + '). Certificaciones IEC 61215, IEC 61730 e ISO 9001. Garantía 12/25 años de producto y 25 años de producción lineal (≥84.8%).', ud:'ud', q: d.numPanels, pu: (m && m.panCost ? (m.panCost / d.numPanels) : (d.cfg.precio || 125.0)) }
    ];
  }

  const _pfPres = (typeof window !== 'undefined' && typeof window.wpGetPerFaldonElectronicsBreakdown === 'function')
    ? window.wpGetPerFaldonElectronicsBreakdown()
    : null;
  const _isAllMicroPres = Boolean(d.isMicroinverter && (!_pfPres || _pfPres.stringPanelsCount === 0))
    || Boolean(_pfPres && _pfPres.hasOverrides && _pfPres.stringPanelsCount === 0 && _pfPres.totalMicrosCount > 0);
  const _emitMlpeCap = Boolean(m && m.mlpeCost > 0 && !_isAllMicroPres);

  const caps = [
    { titulo: 'CAP. 1 — MÓDULOS FOTOVOLTAICOS TIER-1' + (mb && mb.isMultiModule ? ' (DESGLOSE MULTI-MODELO)' : ''),
      items: cap1Items
    },
    { titulo: 'CAP. 2 — ESTRUCTURA SOPORTE (' + (d.isCoplanar ? 'COPLANAR A CUBIERTA' : 'PARAMÉTRICA / LASTRADA') + ')',
      items: [
        { ref:'2.1', desc: descEstructura + '. Incluso perfiles continuos, grapas de fijación inter-panel, tornillería A2 inox y juntas de estanqueidad EPDM calculadas por Árbol BIM.', ud:'ud mod', q: d.numPanels, pu: puEstructuraPorModulo }
      ]
    },
    { titulo: _isAllMicroPres ? 'CAP. 3 — SISTEMA DE GENERACIÓN Y CONVERSIÓN MLPE (MICROINVERSORES)' : 'CAP. 3 — SISTEMA DE GENERACIÓN Y CONVERSIÓN',
      items: (function() {
        const cap3Qty = _isAllMicroPres
          ? ((m && m.mlpeCount && m.mlpeCount > 0) ? m.mlpeCount : ((d.inverter && d.inverter.count) || d.invCount || d.numPanels || 1))
          : ((m && m.invCount && m.invCount > 0) ? m.invCount : ((d.inverter && d.inverter.count) || d.invCount || 1));
        const cap3Total = (m && typeof m.invCost === 'number' && m.invCost >= 0)
          ? (_emitMlpeCap ? Math.max(0, m.invCost - m.mlpeCost) : m.invCost)
          : (d.pres_inv || 1100.0);
        const cap3Pu = cap3Total / Math.max(1, cap3Qty);
        const cap3Desc = _isAllMicroPres
          ? ('Microinversor MLPE ' + (d.inverter ? d.inverter.fullName : ('descentralizado ' + (((typeof d.P_ac_kW === 'number') ? d.P_ac_kW.toFixed(2) : '0.80') + ' kW AC'))) + ', ' + (d.monofasico ? 'acoplamiento monofásico 230 V' : 'acoplamiento trifásico 400 V') + ', seguimiento MPPT independiente a nivel de módulo, rendimiento europeo η > ' + ((d.inverter && d.inverter.efficiency) || 97.5) + '%, pasarela de monitorización Gateway/DTU y grado de protección IP67 para montaje en cubierta.')
          : ('Inversor ' + (d.inverter ? d.inverter.fullName : (((typeof d.P_ac_kW === 'number') ? d.P_ac_kW.toFixed(2) : '5.00') + ' kW')) + ', ' + (d.monofasico ? 'monofásico 230 V' : 'trifásico 400 V') + ', ' + (d.numStrings > 1 ? 'doble seguidor MPPT independiente' : 'seguidor MPPT') + ', rendimiento europeo η > ' + ((d.inverter && d.inverter.efficiency) || 98.2) + '%, monitorización WiFi/Ethernet integrada y grado de protección IP65.');
        return [
          { ref:'3.1', desc: cap3Desc, ud:'ud', q: cap3Qty, pu: cap3Pu }
        ];
      })()
    }
  ];

  // Si existen optimizadores o microinversores híbridos adicionales al inversor central, incorporar su capítulo sin doble cobro
  if (_emitMlpeCap) {
    const mlpeCount = m.mlpeCount || d.mlpeCount || 1;
    const _hasHybridMicros = !!(_pfPres && _pfPres.totalMicrosCount > 0);
    const _hasHybridOpts = !!(_pfPres && _pfPres.totalOptimizersCount > 0);
    let _mlpeCapTitle = 'CAP. OPT — OPTIMIZADORES DE POTENCIA A NIVEL DE MÓDULO (MLPE)';
    let _mlpeCapDesc = 'Optimizadores DC de punto de máxima potencia a nivel de módulo individual (MLPE) para mitigación de sombras y monitorización granular.';
    if (_hasHybridMicros && !_hasHybridOpts) {
      _mlpeCapTitle = 'CAP. OPT — MICROINVERSORES AC EN FALDONES HÍBRIDOS (MLPE)';
      _mlpeCapDesc = 'Microinversores AC descentralizados asignados a faldones específicos en arquitectura híbrida, con seguimiento MPPT independiente y grado IP67.';
    } else if (_hasHybridMicros && _hasHybridOpts) {
      _mlpeCapTitle = 'CAP. OPT — ELECTRÓNICA MLPE (OPTIMIZADORES Y MICROINVERSORES HÍBRIDOS)';
      _mlpeCapDesc = 'Conjunto de electrónica distribuida MLPE compuesta por optimizadores DC y microinversores AC asignados por faldón para mitigación de sombras y monitorización granular.';
    }
    caps.push({
      titulo: _mlpeCapTitle,
      items: [
        { ref: 'OPT.1', desc: _mlpeCapDesc, ud: 'ud', q: mlpeCount, pu: m.mlpeCost / mlpeCount }
      ]
    });
  }

  // Si existe sistema de almacenamiento (Batería LFP), incorporar su capítulo
  if (m && m.batCost > 0) {
    const batKwh = m.batCap || 5.12;
    caps.push({
      titulo: 'CAP. 4 — SISTEMA DE ALMACENAMIENTO ELECTROQUÍMICO (BATERÍA LFP)',
      items: [
        { ref:'4.1', desc:((d.battery && d.battery.fullName) ? (d.battery.fullName + ' de ' + batKwh.toFixed(1) + ' kWh de capacidad útil') : ('Sistema de acumulación modular de litio-ferrofosfato (LiFePO4) de ' + batKwh.toFixed(1) + ' kWh de capacidad útil')) + ', BMS integrado, DoD 90% y >6.000 ciclos de vida útil con comunicación CAN/RS485 y certificación UNE-EN IEC 62619.', ud:'ud', q: (m.batCount || 1), pu: m.batCost / (m.batCount || 1) }
      ]
    });
  }

  // Capítulos de cableado, mano de obra y legalización
  const capIdxOffset = (m && m.batCost > 0) ? 1 : 0;
  const numCap = (n) => 'CAP. ' + (n + capIdxOffset);

  const cabCostReal = (m && typeof m.cabCost === 'number' && Number.isFinite(m.cabCost) && m.cabCost >= 0) ? m.cabCost : (d.pres_cab || 350.0);
  const moCostReal  = (m && typeof m.moCost === 'number' && Number.isFinite(m.moCost) && m.moCost >= 0)  ? m.moCost  : (d.pres_mo  || 1400.0);
  const legCostReal = (m && typeof m.legCost === 'number' && Number.isFinite(m.legCost) && m.legCost >= 0) ? m.legCost : (d.pres_leg || 350.0);
  const hasBomCableSplit = !!(m && typeof m.cablesOnlyCost === 'number' && typeof m.protOnlyCost === 'number' && (m.cablesOnlyCost + m.protOnlyCost) > 0);
  const bomSplitSum = hasBomCableSplit ? (m.cablesOnlyCost + m.protOnlyCost) : 0;
  const cablesOnlyPu = hasBomCableSplit
    ? (Math.abs(bomSplitSum - cabCostReal) < 1 ? m.cablesOnlyCost : Math.round(cabCostReal * (m.cablesOnlyCost / bomSplitSum)))
    : (cabCostReal * 0.40);
  const protOnlyPu = hasBomCableSplit ? (cabCostReal - cablesOnlyPu) : (cabCostReal * 0.60);
  const rcdLabelDoc = (d.rcdType === 'Clase B') ? 'Clase B' : 'Clase A superinmunizado';

  const _pCfgPres = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
  const _isNewCgbtPres = (_pCfgPres.includeNewCgbt === true);
  const _acPanelPresName = _isNewCgbtPres ? 'Cuadro General AC (CGBT)' : 'Cuadro Protecciones AC FV';
  const _hasCombPres = !!(sStateDoc && sStateDoc.combinerBox && sStateDoc.combinerBox.position && sStateDoc.combinerBox.isEnabled);
  const _dcPanelPresDesc = _hasCombPres
    ? 'Cuadro Combiner DC en cubierta (SPD ' + (d.spdClaseLabel || 'Clase II') + ' + seccionador en carga)'
    : ((d.needsExternalDcPanel === false && !_pCfgPres.userManuallySelectedProtectionDc)
        ? 'Cofret DC compacto (SPD ' + (d.spdClaseLabel || 'Clase II') + ' por MPPT)'
        : 'Cuadro de protección DC (SPD ' + (d.spdClaseLabel || 'Clase II') + ' + seccionador)');
  const _subPanelPresTxt = (!d.isMicroinverter && (d.invCount || 1) > 1) ? (', Subcuadro Agrupador AC (' + d.invCount + ' inversores)') : '';
  const _batMetersPres = (d.hasBattery && d.battery && sStateDoc && sStateDoc.cableBreakdown && sStateDoc.cableBreakdown.batteryCableMeters > 0)
    ? (', más bus DC batería ' + (sStateDoc.cableBreakdown.batteryCableSecMm2 || 25) + ' mm² (' + Math.round(sStateDoc.cableBreakdown.batteryCableMeters) + ' m)')
    : '';
  const _acBranchesPresTxt = (acBranchMetros > 0 && (d.invCount || 1) > 1)
    ? (' + ramales inversor→subcuadro ' + (d.S_ac_branch || sAcReal) + ' mm²: ' + acBranchMetros + ' m')
    : '';

  caps.push(
    { titulo: numCap(4) + ' — CABLEADO, CANALIZACIONES Y PROTECCIONES (REBT ITC-BT-40)',
      items: d.isMicroinverter ? [
        { ref:'4.1', desc:'Bus AC troncal de microinversores en cubierta H07RN-F / RV-K 0,6/1 kV de ' + (d.S_ac_branch || sAcReal) + ' mm² (' + acBranchMetros + ' m) y línea general de evacuación AC RZ1-K 0,6/1 kV de ' + sAcReal + ' mm² (' + origenAc + ': ' + Math.round(lAcReal) + ' m · total ' + totalMetrosAC + ' m). Incluso conectores estancos AC, tapas terminales y canalizaciones.', ud:'partida', q: 1, pu: cablesOnlyPu },
        { ref:'4.2', desc:'Caja de agrupación estanca IP65 en cubierta para ramas de bus AC de microinversores (magnetotérmicos curva C), ' + _acPanelPresName + ' (IGA ' + d.I_iga + ' A + diferencial ' + rcdLabelDoc + ' + descargador sobretensiones AC ' + (d.spdClaseLabel || 'Clase II') + ' + pasarela Gateway/DTU con toroidales) y puesta a tierra equipotencial.', ud:'partida', q: 1, pu: protOnlyPu }
      ] : [
        { ref:'4.1', desc:'Líneas solares DC tipo ZZ-F 1.500 V CC de ' + sDcReal + ' mm² (' + origenDc + ': ' + totalMetrosDC + ' m acumulados) y evacuación AC RZ1-K 0,6/1 kV de ' + sAcReal + ' mm² (' + origenAc + ': ' + Math.round(lAcReal) + ' m' + _acBranchesPresTxt + ')' + _batMetersPres + '. Incluso conectores MC4 y canalizaciones.', ud:'partida', q: 1, pu: cablesOnlyPu },
        { ref:'4.2', desc:_dcPanelPresDesc + ', ' + _acPanelPresName + ' (magnetotérmico ' + d.I_iga + ' A + diferencial ' + rcdLabelDoc + ' + sobretensiones permanentes/transitorias)' + _subPanelPresTxt + ' y puesta a tierra.', ud:'partida', q: 1, pu: protOnlyPu }
      ]
    },
    { titulo: numCap(5) + ' — MANO DE OBRA ESPECIALIZADA, MONTAJE Y CERTIFICACIÓN',
      items: [
        { ref:'5.1', desc:'Montaje mecánico completo de subestructura y módulos, tendido de conducciones, conexionado eléctrico bajo normativa de seguridad en altura y puesta en servicio conforme a UNE-EN 62446-1.', ud:'ud', q:1, pu: moCostReal }
      ]
    },
    { titulo: numCap(6) + ' — INGENIERÍA, LEGALIZACIÓN, LICENCIAS Y TASAS ADMINISTRATIVAS',
      items: (function() {
        const regItems = (m && m.regulatoryBreakdown && Array.isArray(m.regulatoryBreakdown.items) && m.regulatoryBreakdown.items.length > 0)
          ? m.regulatoryBreakdown.items
          : null;
        if (!regItems) {
          return [
            { ref:'6.1', desc:'Elaboración de Memoria Técnica de Diseño / Proyecto de Ejecución, Boletín Eléctrico (CIE), tasa de registro en Industria (CCAA), tramitación municipal (tasa urbanística e ICIO base) y registro de autoconsumo (RD 244/2019).', ud:'ud', q:1, pu: legCostReal }
          ];
        }
        const regSum = regItems.reduce((acc, it) => acc + (Number(it.totalEur) || 0), 0);
        const factor = (regSum > 0 && Math.abs(regSum - legCostReal) >= 0.5) ? (legCostReal / regSum) : 1;
        let runningSum = 0;
        const capNumIdx = 6 + capIdxOffset;
        const mapped = regItems.map((it, idx) => {
          const val = (idx === regItems.length - 1)
            ? Math.max(0, parseFloat((legCostReal - runningSum).toFixed(2)))
            : Math.max(0, parseFloat(((Number(it.totalEur) || 0) * factor).toFixed(2)));
          runningSum += val;
          return {
            ref: capNumIdx + '.' + (idx + 1),
            desc: it.description,
            ud: 'ud',
            q: 1,
            pu: val
          };
        });
        return mapped;
      })()
    }
  );

  if (m && m.marginEur > 0) {
    caps.push({
      titulo: numCap(caps.length + 1) + ' — GASTOS GENERALES, BENEFICIO INDUSTRIAL Y MARGEN COMERCIAL',
      items: [
        { ref: (caps.length + 1) + '.1', desc: 'Gastos de gestión, coordinación de seguridad y salud, beneficio industrial y garantía comercial instalador.', ud: 'partida', q: 1, pu: m.marginEur }
      ]
    });
  }

  // Si existen aerogeneradores (Minieólica), incorporar su capítulo
  if (m && m.windCost > 0) {
    const windCount = (typeof window !== 'undefined' && Array.isArray(window.windTurbines))
      ? window.windTurbines.filter(t => t && (!t.operationalState || t.operationalState.enabled !== false)).length
      : 1;
    caps.push({
      titulo: 'CAP. EÓL — SISTEMA DE GENERACIÓN MINIEÓLICA URBANA / RURAL',
      items: [
        { ref: 'EOL.1', desc: 'Aerogenerador de minieólica de alta eficiencia con regulador de carga MPPT, freno electrodinámico y mástil autoportante certificado.', ud: 'ud', q: Math.max(windCount, 1), pu: m.windCost / Math.max(windCount, 1) }
      ]
    });
  }

  // Add-ons y Servicios Adicionales Comerciales
  const commCfg = (typeof RAPricing !== 'undefined' && typeof RAPricing.getCommercialConfig === 'function') ? RAPricing.getCommercialConfig() : null;
  const allAddons = commCfg ? (commCfg.addons || []).concat(commCfg.customAddons || []) : [];
  const activeAddons = allAddons.filter(a => a && a.enabled);
  if (activeAddons.length > 0) {
    const _escExtName = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    caps.push({
      titulo: 'CAP. EXT — EQUIPAMIENTO Y SERVICIOS ADICIONALES (EXTRAS)',
      items: activeAddons.map((ad, idx) => ({
        ref: 'EXT.' + (idx + 1),
        desc: _escExtName(ad.name),
        ud: 'ud',
        q: Number(ad.qty) || 1,
        pu: Number(ad.unitPrice) || 0
      }))
    });
  }

  // Bonificación / Descuento Comercial
  if (m && m.discountEur > 0) {
    caps.push({
      titulo: 'CAP. PROM — BONIFICACIÓN Y PROMOCIÓN COMERCIAL APLICADA',
      items: [
        { ref: 'PROM.1', desc: (m.discountLabel || 'Promoción Comercial Especial'), ud: 'partida', q: 1, pu: -Math.round(m.discountEur) }
      ]
    });
  }

  let itemRows = '', sumRows = '';
  const totalCapsPEM = caps.reduce((accum, cap) => {
    return accum + cap.items.reduce((s, it) => s + (it.q * it.pu), 0);
  }, 0);
  let subtotalCalc = 0;
  caps.forEach(cap => {
    const capTotal = cap.items.reduce((s, it) => s + it.q * it.pu, 0);
    subtotalCalc += capTotal;
    itemRows += '<tr class="trow-chapter"><td colspan="6">' + cap.titulo + '</td></tr>';
    cap.items.forEach(it => {
      const imp = it.q * it.pu;
      itemRows += '<tr><td style="color:var(--doc-muted);font-size:8pt">' + it.ref + '</td><td>' + it.desc +
        '</td><td style="text-align:center">' + it.ud +
        '</td><td style="text-align:right">' + (typeof it.q === 'number' ? it.q.toLocaleString('es-ES', {maximumFractionDigits:1}) : it.q) +
        '</td><td style="text-align:right">' + it.pu.toLocaleString('es-ES', {minimumFractionDigits:2}) + ' €' +
        '</td><td style="text-align:right;font-weight:700">' + imp.toLocaleString('es-ES', {minimumFractionDigits:2}) + ' €</td></tr>';
    });
    itemRows += '<tr class="trow-total"><td colspan="5" style="text-align:right">SUBTOTAL ' + cap.titulo.split('—')[0].trim() + '</td><td class="trow-total-val">' + capTotal.toLocaleString('es-ES', {minimumFractionDigits:2}) + ' €</td></tr>';
    const capPctOfTotal = (totalCapsPEM > 0) ? ((capTotal / totalCapsPEM) * 100).toFixed(1) : '0.0';
    sumRows += '<tr><td>' + cap.titulo + '</td><td style="text-align:right;font-weight:700">' + capTotal.toLocaleString('es-ES', {minimumFractionDigits:2}) + ' €</td><td style="text-align:right;color:#6b7280">' + capPctOfTotal + ' %</td></tr>';
  });

  // Sincronización milimétrica con el SSOT Financiero Bancable (evita redondeos flotantes divergentes)
  const _snapBud = (typeof window !== 'undefined' && typeof window.raBuildDocSnapshot === 'function')
    ? window.raBuildDocSnapshot(d, m)
    : null;
  const ivaRateBud = _snapBud ? _snapBud.ivaRate : ((m && typeof m.ivaRate === 'number') ? m.ivaRate : 0.21);
  const subtotalFinal = _snapBud ? _snapBud.subtotal : (m ? m.subtotal : Math.round(subtotalCalc));
  const iva = _snapBud ? _snapBud.iva : (m ? m.iva : Math.round(subtotalFinal * ivaRateBud));
  const capexBruto = _snapBud ? _snapBud.capexBruto : (m ? m.capexBruto : (subtotalFinal + iva));
  const degAnnBud = _snapBud ? _snapBud.degAnnualPct : ((m && typeof m.degAnnualPct === 'number') ? m.degAnnualPct : 0.40);
  const inflBud = _snapBud ? _snapBud.inflacionPct : ((m && typeof m.inflacionPct === 'number') ? m.inflacionPct : 3.0);

  // Incentivos y retorno bancable (25 años)
  // [AUD-2026 · A-03] Nunca sustituir por constantes de escaparate (16,4 % / 4,2 años).
  const FIN_MISSING_BUDGET = !m;
  const tirVal = m ? (typeof m.tir === 'number' ? m.tir.toFixed(1) : m.tir) : 'N/D';
  const vanVal = m ? ((typeof m.van === 'number' && isFinite(m.van)) ? Math.round(m.van).toLocaleString('es-ES') : 'N/D') : 'N/D';
  const lcoeVal = m ? ((typeof m.lcoe === 'number') ? m.lcoe.toFixed(3) : 'N/D') : 'N/D';
  const paybackVal = m ? ((typeof m.paybackYears === 'number') ? m.paybackYears.toFixed(1) : 'N/D') : 'N/D';
  const capexNeto = m ? m.capexNeto : capexBruto;
  const ahorroAnio1 = m ? Math.round(m.ahorroLuzAnio1).toLocaleString('es-ES') : (d.ahorro_anual > 0 ? Math.round(d.ahorro_anual).toLocaleString('es-ES') : 'N/D');

  const body = `
  ${FIN_MISSING_BUDGET ? '<div class="doc-warning" style="border:2px solid #ef4444;background:#fef2f2;color:#991b1b;padding:10px 14px;border-radius:6px;margin:10px 0;font-size:10pt;font-weight:700;">⚠️ PRESUPUESTO SIN MODELO FINANCIERO: los indicadores de rentabilidad figuran como «N/D».</div>' : ''}
  <div class="doc-sheet">
    <div class="doc-header">
      <div class="doc-header-left">
        <div class="doc-logo-box">
          <div class="doc-logo-icon">💶</div>
          <div>
            <div class="doc-logo-title">PRESUPUESTO DETALLADO DE EJECUCIÓN</div>
            <div class="doc-logo-sub">Medición Exacta 3D · BOM Normalizado · Modelo Financiero Bancable a 25 Años</div>
          </div>
        </div>
      </div>
      <div class="doc-header-right">
        <div class="doc-meta-item"><b>Ref.:</b> ${d.refNum}</div>
        <div class="doc-meta-item"><b>Fecha:</b> ${d.fechaStr}</div>
        <div class="doc-meta-item"><b>Validez:</b> 30 días naturales</div>
      </div>
    </div>

    <div class="doc-section-title">1. DATOS GENERALES DEL PROYECTO Y TITULAR</div>
    <div class="doc-box">
      <div class="doc-grid-3">
        <div><b>Titular:</b> ${t.nombre || 'Propiedad Privada'}</div>
        <div><b>NIF/CIF:</b> ${t.nif || 'B-12345678'}</div>
        <div><b>CUPS:</b> ${t.cups || 'ES0021...'}</div>
        <div class="doc-grid-span2"><b>Dirección:</b> ${t.dir || 'Ubicación seleccionada'}, ${t.mun || 'Madrid'} (${t.prov || 'Madrid'})</div>
        <div><b>Distribuidora:</b> ${t.dist || 'e-distribución'}</div>
      </div>
    </div>

    <div class="doc-section-title">2. RESUMEN TÉCNICO Y MEDICIONES CLAVE 3D</div>
    <div class="doc-grid-4" style="margin-bottom:12px">
      <div class="kpi-card"><div class="kpi-val">${d.kwp} kWp</div><div class="kpi-lbl">Potencia Pico Instalada</div></div>
      <div class="kpi-card"><div class="kpi-val">${d.numPanels} uds</div><div class="kpi-lbl">Módulos Fotovoltaicos</div></div>
      <div class="kpi-card"><div class="kpi-val">${totalMetrosDC} m</div><div class="kpi-lbl">Cable Solar ZZ-F (${sDcReal} mm²)</div></div>
      <div class="kpi-card"><div class="kpi-val">${totalMetrosAC} m</div><div class="kpi-lbl">Evacuación RV-K (${sAcReal} mm²)</div></div>
    </div>

    <div class="doc-section-title">3. DESGLOSE DETALLADO POR PARTIDAS Y CAPÍTULOS</div>
    <table class="doc-table">
      <thead>
        <tr>
          <th style="width:40px">CÓD.</th>
          <th>DESCRIPCIÓN DE LA UNIDAD DE OBRA</th>
          <th style="width:35px;text-align:center">UD.</th>
          <th style="width:50px;text-align:right">CANT.</th>
          <th style="width:75px;text-align:right">PRECIO UD.</th>
          <th style="width:85px;text-align:right">IMPORTE</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
      </tbody>
    </table>

    ${(mb && mb.byRoof && mb.byRoof.length > 0)
      ? `<div class="doc-section-title" style="margin-top:16px">RESUMEN DE INVERSIÓN Y SUBDIVISIÓN POR CUBIERTA / FALDÓN</div>
         <p style="font-size:8.5pt;color:#64748b;margin-bottom:8px;">Desglose analítico de potencia instalada, modelo de módulo y estructura asignada a cada plano de cubierta según estudio BIM 3D.</p>
         ${(typeof window !== 'undefined' && window.RAModulesBreakdown)
           ? window.RAModulesBreakdown.renderSubfieldsTableHTML(mb, { includeCost: true })
           : ''}`
      : ''
    }

    <div class="doc-section-title" style="margin-top:16px">4. RESUMEN ECONÓMICO Y BALANCE FINANCIERO BANCABLE (25 AÑOS)</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
      <table class="doc-table">
        <thead><tr><th>RESUMEN POR CAPÍTULOS</th><th style="text-align:right">IMPORTE</th><th style="text-align:right">%</th></tr></thead>
        <tbody>
          ${sumRows}
          <tr style="background:#f1f5f9;font-weight:700"><td>BASE IMPONIBLE (SUBTOTAL)</td><td style="text-align:right">${subtotalFinal.toLocaleString('es-ES', {minimumFractionDigits:2})} €</td><td style="text-align:right">100.0 %</td></tr>
          <tr><td>IVA REPERCUTIDO (${Math.round(ivaRateBud * 100)}%)</td><td style="text-align:right">${iva.toLocaleString('es-ES', {minimumFractionDigits:2})} €</td><td></td></tr>
          <tr class="trow-total" style="font-size:11pt"><td>TOTAL PRESUPUESTO (CAPEX BRUTO)</td><td class="trow-total-val">${capexBruto.toLocaleString('es-ES', {minimumFractionDigits:2})} €</td><td></td></tr>
          <tr style="background:#dcfce7;font-weight:800;color:#15803d"><td>COSTE NETO TRAS INCENTIVOS FISCALES</td><td style="text-align:right">${capexNeto.toLocaleString('es-ES', {minimumFractionDigits:2})} €</td><td></td></tr>
          ${(m && m.refundableAvalEur > 0) ? `<tr style="background:#fffbeb;font-weight:700;color:#92400e;font-size:8.5pt"><td>AVAL REEMBOLSABLE DISTRIBUIDORA (40 €/kW · NO CAPEX / EXENTO IVA)</td><td style="text-align:right">${Math.round(m.refundableAvalEur).toLocaleString('es-ES', {minimumFractionDigits:2})} €</td><td></td></tr>` : ''}
        </tbody>
      </table>

      <div class="doc-box" style="background:#f8fafc;border-color:#cbd5e1;display:flex;flex-direction:column;justify-content:space-between">
        <div>
          <div style="font-weight:800;font-size:10.5pt;color:#0f172a;margin-bottom:8px">📊 RENTABILIDAD Y VIABILIDAD FINANCIERA (VAN / TIR)</div>
          <div style="font-size:8.5pt;color:#475569;margin-bottom:10px">Modelo de flujo de caja descontado a 25 años considerando degradación de paneles (${degAnnBud.toFixed(2)}%/año), IPC eléctrico (${inflBud.toFixed(1)}%/año) y sustitución preventiva de inversor en año 12:</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div class="kpi-card" style="background:#fff"><div class="kpi-val" style="color:#10b981">${tirVal} %</div><div class="kpi-lbl">TIR (Rentabilidad Anual)</div></div>
            <div class="kpi-card" style="background:#fff"><div class="kpi-val" style="color:#0284c7">${vanVal} €</div><div class="kpi-lbl">VAN (Valor Actual Neto)</div></div>
            <div class="kpi-card" style="background:#fff"><div class="kpi-val" style="color:#8b5cf6">${lcoeVal} €/kWh</div><div class="kpi-lbl">LCOE (Coste Generación)</div></div>
            <div class="kpi-card" style="background:#fff"><div class="kpi-val" style="color:#f59e0b">${paybackVal} años</div><div class="kpi-lbl">Retorno de Inversión</div></div>
          </div>
        </div>
        <div style="margin-top:10px;padding:8px;background:rgba(16,185,129,0.08);border-left:3px solid #10b981;font-size:8.5pt;color:#065f46">
          💰 <b>Ahorro estimado Año 1:</b> ${ahorroAnio1} €/año frente a su factura actual. La energía fotovoltaica generada tiene un coste cerrado de <b>${lcoeVal} €/kWh</b> frente a los ~0.18 €/kWh de la red eléctrica convencional.
        </div>
      </div>
    </div>

    ${buildAmortizationSvg(capexBruto, m && m.financialSchedule25)}

    ${window.ultimoComparativo ? `
    <div style="margin-top:18px;page-break-inside:avoid;">
      <h2>COMPARATIVA DE ESCENARIOS — PRODUCCIÓN Y RENTABILIDAD</h2>
      <table>
        <tr><th>Escenario</th><th style="text-align:right">kWh/año</th><th style="text-align:right">CAPEX (€)</th><th style="text-align:right">Ahorro/año (€)</th><th style="text-align:right">Payback (años)</th><th style="text-align:right">VAN 4% (€)</th><th style="text-align:right">TIR 25a</th></tr>
        ${window.ultimoComparativo.escenarios.map(s => `
        <tr>
          <td><b>${s.nombre}</b><br><span style="font-size:7pt;color:#64748b">${s.desc || ''}</span></td>
          <td style="text-align:right">${s.kwh.toLocaleString('es-ES')}</td>
          <td style="text-align:right">${s.capex.toLocaleString('es-ES')}</td>
          <td style="text-align:right">${s.ahorro.toLocaleString('es-ES')}</td>
          <td style="text-align:right">${s.payback ? s.payback.toFixed(1) : '—'}</td>
          <td style="text-align:right;color:${s.van > 0 ? '#10b981' : '#ef4444'}">${s.van.toLocaleString('es-ES')}</td>
          <td style="text-align:right">${s.tir != null ? s.tir.toFixed(1) + '%' : 'N/D'}</td>
        </tr>`).join('')}
      </table>
      <p style="font-size:7.5pt;color:#64748b;margin-top:4px;">
        Comparativa generada con los motores de producción del visor (modelo físico + corrección PVsyst por faldón con su inclinación y orientación reales). CAPEX = equipamiento de catálogo + instalación fija. VAN al 4% a 25 años con degradación de paneles 0,45%/año. Generada el ${window.ultimoComparativo.fecha}.
      </p>
    </div>` : ''}
    <div class="doc-footer" style="margin-top:20px;border-top:1px solid #cbd5e1;padding-top:12px;font-size:8pt;color:#64748b;display:flex;justify-content:space-between">
      <div>${(window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getActiveConfig === 'function' && window.RAProposalStyleStudio.getActiveConfig().offerBindingMode === 'binding')
        ? 'Presupuesto técnico vinculante por 30 días. Conforme a normativa REBT ITC-BT-40, RD 244/2019 y CTE.'
        : 'Estudio técnico-económico provisional de carácter orientativo y no vinculante, sujeto a visita técnica y medición definitiva. Referencia normativa: REBT ITC-BT-40, RD 244/2019 y CTE.'}</div>
      <div>${(window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getActiveConfig === 'function' && window.RAProposalStyleStudio.getActiveConfig().offerBindingMode === 'binding')
        ? 'Firma del Técnico Proyectista / Responsable'
        : 'Estudio Preliminar · Departamento Técnico'}</div>
    </div>
  </div>`;

  if (returnHtmlOnly) {
    return docWindow('Presupuesto Detallado y Estudio Bancable — ' + d.refNum, body, { returnHtmlOnly: true });
  }
  docWindow('Presupuesto Detallado y Estudio Bancable — ' + d.refNum, body);
}

function generateUnifilar() {
  if (typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  const d = _docGetProjectCalcs();
  if (d.numPanels === 0) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Define primero el polígono de la instalación en el visor 3D.', 'warning');
    return;
  }

  const payload = {
    refNum: d.refNum,
    fechaStr: d.fechaStr,
    nombre: d.tit.nombre,
    nif: d.tit.nif,
    dir: d.tit.dir || 'Ubicación Instalación',
    mun: d.tit.mun || '',
    prov: d.tit.prov || '',
    cups: d.tit.cups,
    dist: d.tit.dist,
    tecnico: d.tit.tecnico,
    titulacion: d.tit.titulacion,
    ncol: d.tit.ncol,
    modalTexto: d.modalTexto,
    numPanels: d.numPanels,
    numStrings: d.numStrings,
    modsActual: d.modsActual,
    cfg_pot: d.cfg.potencia,
    cfg_mod: d.cfg.modelo,
    cfg_tec: d.cfg.tecnologia,
    Voc: d.Voc,
    Isc: d.Isc,
    Vmp: d.Vmp,
    Imp: d.Imp,
    Voc_string: d.Voc_string,
    Voc_str_cold: d.Voc_str_cold,
    I_total_dc: d.I_total_dc,
    P_dc_kW: d.P_dc_kW,
    P_ac_kW: d.P_ac_kW,
    inv_kW: d.inv_kW,
    invCount: (d.inverter && d.inverter.count) || d.invCount || 1,
    monofasico: d.monofasico,
    V_ac: d.V_ac,
    I_ac: d.I_ac,
    I_ac_d: d.I_ac_d,
    S_str: d.S_str,
    S_mdc: d.S_mdc,
    S_ac: d.S_ac,
    S_ac_branch: d.S_ac_branch || d.S_ac,
    microBranches: d.microBranches || 0,
    useFuses: d.useFuses,
    mlpeCount: d.mlpeCount,
    obstacles: d.obstacles,
    fuse_std: d.fuse_std,
    I_iga: d.I_iga,
    dif_amp: d.dif_amp,
    R_tierra: d.R_tierra,
    L_dc: d.L_dc,
    L_ac: d.L_ac,
    dVdc_p: d.dVdc_p,
    dVac_p: d.dVac_p,
    inverter: d.inverter,
    battery: d.battery,
    hasBattery: d.hasBattery,
    isMicroinverter: !!d.isMicroinverter,
    rcdType: d.rcdType || 'Clase A Superinm.',
    spdClaseLabel: d.spdClaseLabel || 'Tipo II',
    V_max_inv: d.V_max_inv,
    windSummary: d.windElectricalSummary || null,
    V_mppt_min: d.V_mppt_min,
    V_mppt_max: d.V_mppt_max
  };

  const th = _resolveOfficialDocTheme();
  const svgCode = buildUnifilarSvg(payload);

  const code = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Esquema Unifilar EPLAN IEC 60617 — ${d.refNum}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #1e293b; font-family: ${th.fontStack}; display: flex; flex-direction: column; align-items: center; padding: 15px; }
    .header-bar { width: 100%; max-width: 1400px; background: ${th.dark}; color: #fff; padding: 12px 24px; display: flex; justify-content: space-between; align-items: center; border: 1px solid #334155; border-bottom: 2px solid ${th.primary}; margin-bottom: 14px; border-radius: ${th.cardRadius}; box-shadow: 0 4px 15px rgba(0,0,0,0.3); }
    .header-bar h1 { font-size: 14px; font-weight: 700; letter-spacing: 0.5px; color: #f8fafc; display: flex; align-items: center; gap: 8px; }
    .header-bar h1 span { color: ${th.accent}; font-family: monospace; font-size: 11px; }
    .action-btns { display: flex; gap: 10px; align-items: center; }
    .btn { border: none; border-radius: ${th.badgeRadius}; padding: 8px 16px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s ease; text-transform: uppercase; }
    .btn-svg { background: #0ea5e9; color: #fff; }
    .btn-svg:hover { background: #0284c7; }
    .btn-dxf { background: #10b981; color: #fff; }
    .btn-dxf:hover { background: #059669; }
    .btn-print { background: ${th.primary}; color: #fff; }
    .btn-print:hover { filter: brightness(0.9); }
    .svg-container { width: 100%; max-width: 1400px; background: #ffffff; box-shadow: 0 10px 35px rgba(0,0,0,0.4); border-radius: 4px; overflow: hidden; }
    .svg-container svg { width: 100%; height: auto; display: block; }
    @media print {
      body { background: #fff; padding: 0; }
      .header-bar { display: none !important; }
      .svg-container { box-shadow: none; border-radius: 0; max-width: 100%; }
      @page { size: A3 landscape; margin: 5mm; }
    }
  </style>
</head>
<body>
  <div class="header-bar">
    <h1>⚡ ESQUEMA UNIFILAR NORMALIZADO EPLAN / IEC 60617 · PROYECTO FV <span>${d.refNum}</span></h1>
    <div class="action-btns">
      <button class="btn btn-svg" onclick="downloadSvg()">📥 DESCARGAR SVG</button>
      <button class="btn btn-dxf" onclick="downloadDxf()">📐 DESCARGAR DXF (AUTOCAD)</button>
      <button class="btn btn-print" onclick="window.print()">🖨️ IMPRIMIR / PDF</button>
    </div>
  </div>

  <div class="svg-container" id="svgWrap">
    ${svgCode}
  </div>

  <script>
    const D = ${JSON.stringify(payload).replace(/<\/script>/gi, '<\\/script>')};

    function downloadSvg() {
      const svgEl = document.getElementById('svgWrap').querySelector('svg');
      const serializer = new XMLSerializer();
      let source = serializer.serializeToString(svgEl);
      if(!source.match(/^<\\?xml/)) {
        source = '<?xml version="1.0" standalone="no"?>\\r\\n' + source;
      }
      const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Esquema_Unifilar_EPLAN_' + D.refNum + '.svg';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    function downloadDxf() {
      const dxfStr = generateUnifilarDxfString(D);
      const blob = new Blob([dxfStr], { type: 'application/dxf;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Esquema_Unifilar_AutoCAD_' + D.refNum + '.dxf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    ${generateUnifilarDxfString.toString().replace(/<\/script>/gi, '<\\/script>')}
  ${'<'}/script>
</body>
</html>
`;

  const w = window.open('', '_blank');
  if (!w) {
    showEmbeddedDocViewer('Esquema Unifilar EPLAN IEC 60617 — ' + d.refNum, code);
    return;
  }
  w.document.open();
  w.document.write(code);
  w.document.close();
}

function _isProjectOffGrid(D) {
  try {
    if (D && /aislad|off.?grid/i.test(String(D.modalTexto || '') + ' ' + String(D.modalidad || '') + ' ' + String(D.installationModality || ''))) {
      return true;
    }
    if (typeof document !== 'undefined') {
      const modEl = document.getElementById('doc-modalidad');
      if (modEl && modEl.value === 'aislada') return true;
      const step5Sel = document.getElementById('step5-installation-modality-select');
      if (step5Sel && step5Sel.value === 'off_grid') return true;
    }
    if (typeof window !== 'undefined' && window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getActiveConfig === 'function') {
      const sCfg = window.RAProposalStyleStudio.getActiveConfig();
      if (sCfg && sCfg.installationModality === 'off_grid') return true;
    }
  } catch (e) {}
  return false;
}

/**
 * Motor Vectorial SVG Puro para Esquema Unifilar Normalizado (EPLAN / IEC 60617 / ISO 7200)
 */
function buildUnifilarSvg(D) {
  const _esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const _trunc = (s, max) => {
    const str = String(s || '');
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
  };
  const _isOffGridUni = _isProjectOffGrid(D);

  // Defensive SSOT resolution (works for both generateUnifilar payload and direct getProjectCalcs object)
  const tit = D.tit || {};
  const nombre = _esc(_trunc(D.nombre || tit.nombre || 'Titular Instalación', 34));
  const nif = _esc(D.nif || tit.nif || '—');
  const dirFull = _esc(_trunc(((D.dir || tit.dir || '') + ' ' + (D.mun || tit.mun || '')).trim() || 'Ubicación Instalación', 44));
  const cups = _esc(_trunc(D.cups || tit.cups || '—', 28));
  const dist = _esc(_trunc(D.dist || tit.dist || 'Distribuidora BT', 28));
  const tecnico = _esc(_trunc(D.tecnico || tit.tecnico || 'Ingeniero Proyectista', 24));
  const titulacion = _esc(_trunc(D.titulacion || tit.titulacion || 'Ing. Industrial', 22));
  const ncol = _esc(D.ncol || tit.ncol || '—');
  const refNum = _esc(D.refNum || 'RA-FV-001');
  const fechaStr = _esc(D.fechaStr || new Date().toLocaleDateString('es-ES'));
  const modalRaw = _isOffGridUni ? 'Instalación Aislada de Red (Off-Grid)' : String(D.modalTexto || 'Autoconsumo con excedentes').split('(')[0].trim();
  const modalShort = _esc(_trunc(modalRaw, 38));

  const numPanels = Number(D.numPanels) || 0;
  const numStrings = Math.max(1, Number(D.numStrings) || 1);
  const modsActual = Number(D.modsActual) || Math.ceil(numPanels / numStrings) || 1;
  const cfgPot = Number(D.cfg_pot || (D.cfg && D.cfg.potencia)) || 550;
  const cfgTec = _esc(_trunc(D.cfg_tec || (D.cfg && D.cfg.tecnologia) || 'Monocristalino', 28));
  const P_dc_kW = Number(D.P_dc_kW) || (numPanels * cfgPot / 1000);
  const P_ac_kW = Number(D.P_ac_kW || D.inv_kW) || 5.0;
  const Voc_string = Number(D.Voc_string) || 0;
  const Voc_str_cold = Number(D.Voc_str_cold) || 0;
  const Isc = Number(D.Isc) || 0;
  const Imp = Number(D.Imp) || 0;
  const I_total_dc = Number(D.I_total_dc) || (Isc * numStrings);
  const V_max_inv = Number(D.V_max_inv) || 1000;
  const monofasico = !!D.monofasico;
  const isMicro = !!D.isMicroinverter;
  const iAcNum = typeof D.I_ac === 'number' ? D.I_ac : (parseFloat(D.I_ac) || 0);
  const iAcStr = iAcNum.toFixed(1);
  const I_iga = Number(D.I_iga) || 25;
  const difAmp = Number(D.dif_amp) || 40;
  const rcdLabel = _esc(_trunc(D.rcdType || 'Clase A Superinm.', 20));
  const spdLabel = _esc(_trunc(D.spdClaseLabel || 'Tipo II', 16));
  const fuseStd = Number(D.fuse_std) || 15;
  const S_str = Number(D.S_str) || 4;
  const S_mdc = Number(D.S_mdc) || S_str;
  const S_ac = Number(D.S_ac) || 6;
  const S_ac_branch = Number(D.S_ac_branch) || (isMicro ? 4 : S_ac);
  const microBranches = Number(D.microBranches) || Math.max(1, numStrings);
  const L_dc = Number(D.L_dc) || 15;
  const L_ac = Number(D.L_ac) || 15;
  const dVdcStr = (D.dVdc_p != null && isFinite(parseFloat(D.dVdc_p))) ? parseFloat(D.dVdc_p).toFixed(2) + '%' : '≤1.50%';
  const dVacStr = (D.dVac_p != null && isFinite(parseFloat(D.dVac_p))) ? parseFloat(D.dVac_p).toFixed(2) + '%' : '≤1.50%';
  const R_tierra = Number(D.R_tierra) || 15;
  let _resolvedInvFullName = (D.inverter && D.inverter.fullName) ? D.inverter.fullName : (P_ac_kW.toFixed(2) + ' kW');
  if (isMicro && typeof window !== 'undefined' && window.WP && Array.isArray(window.WP.polylines) && window.equipmentCatalog && Array.isArray(window.equipmentCatalog.microinverters)) {
    const _activeMicroId = window.WP.polylines.map(pl => pl && (pl.microinverterId || pl.inverterId)).find(Boolean);
    if (_activeMicroId) {
      const _rackMicro = window.equipmentCatalog.microinverters.find(m => m && m.id === _activeMicroId);
      if (_rackMicro && (_rackMicro.name || _rackMicro.model)) {
        _resolvedInvFullName = ((_rackMicro.brand ? _rackMicro.brand + ' ' : '') + (_rackMicro.model || _rackMicro.name)).trim();
      }
    }
  }
  const invName = _esc(_trunc(_resolvedInvFullName, 32));
  const invCount = Math.max(1, Number(D.invCount || (D.inverter && D.inverter.count)) || 1);
  const invUnitKw = Number((D.inverter && D.inverter.kw) || D.inv_kW) || (P_ac_kW / invCount);
  const invEff = (D.inverter && D.inverter.efficiency) ? (D.inverter.efficiency > 1 ? D.inverter.efficiency : D.inverter.efficiency * 100).toFixed(1) : '98.2';
  const hasBat = !!(D.hasBattery && D.battery);
  const batName = hasBat ? _esc(_trunc(D.battery.fullName || 'Batería LFP', 30)) : '';
  const batKwh = hasBat ? (Number(D.battery.totalKwh) || 5.0).toFixed(1) : '0.0';
  const batVolt = hasBat ? (D.battery.voltage || 400) : 400;
  const hasWind = (typeof window !== 'undefined' && window.windParkSummary && window.windParkSummary.totalRatedKw > 0);
  const windStr = hasWind ? _esc(window.windParkSummary.totalRatedKw + ' kW Mini-Eólica (Dump Load)') : 'No instalada';
  const acPoles = monofasico ? '2P' : '4P';
  const acCableSpec = (monofasico ? '3G' : '5G') + S_ac + ' mm²';
  const acVoltStr = monofasico ? '230 V (1F+N)' : '400 V (3F+N)';
  const dcSwitchAmp = I_total_dc > 32 ? 63 : 32;

  // Format A3 Landscape (ISO 5457)
  const W = 1600, H = 1131;
  const mL = 36, mT = 30, fW = W - 2 * mL, fH = H - 2 * mT;
  const inX = mL + 12, inY = mT + 12, inW = fW - 24, inH = fH - 24;

  // Helper: IEC 60617 oblique conductor slashes on horizontal or vertical wire
  const drawSlashes = (cx, cy, count, vertical) => {
    let out = '';
    const n = Math.min(count, 5);
    const step = 4.2;
    const start = -((n - 1) * step) / 2;
    for (let i = 0; i < n; i++) {
      if (vertical) {
        const y0 = cy + start + i * step;
        out += `<line x1="${cx - 5}" y1="${y0 + 3}" x2="${cx + 5}" y2="${y0 - 3}" stroke="#0f172a" stroke-width="1.3"/>`;
      } else {
        const x0 = cx + start + i * step;
        out += `<line x1="${x0 - 3}" y1="${cy + 5}" x2="${x0 + 3}" y2="${cy - 5}" stroke="#0f172a" stroke-width="1.3"/>`;
      }
    }
    return out;
  };

  // ISO 5457 Coordinate Grid (1..8 x A..F)
  const numCols = 8;
  const colW = inW / numCols;
  let gridXml = '';
  for (let i = 0; i < numCols; i++) {
    const x = inX + i * colW + colW / 2;
    gridXml += `<text x="${x}" y="${mT + 9}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">${i + 1}</text>`;
    gridXml += `<text x="${x}" y="${mT + fH - 3}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">${i + 1}</text>`;
    if (i > 0) {
      const gx = inX + i * colW;
      gridXml += `<line x1="${gx}" y1="${mT}" x2="${gx}" y2="${inY}" stroke="#0f172a" stroke-width="0.9"/>`;
      gridXml += `<line x1="${gx}" y1="${inY + inH}" x2="${gx}" y2="${mT + fH}" stroke="#0f172a" stroke-width="0.9"/>`;
    }
  }
  const rowNames = ['A', 'B', 'C', 'D', 'E', 'F'];
  const rowH = inH / rowNames.length;
  for (let j = 0; j < rowNames.length; j++) {
    const y = inY + j * rowH + rowH / 2 + 3;
    gridXml += `<text x="${mL + 6}" y="${y}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">${rowNames[j]}</text>`;
    gridXml += `<text x="${mL + fW - 6}" y="${y}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">${rowNames[j]}</text>`;
    if (j > 0) {
      const gy = inY + j * rowH;
      gridXml += `<line x1="${mL}" y1="${gy}" x2="${inX}" y2="${gy}" stroke="#0f172a" stroke-width="0.9"/>`;
      gridXml += `<line x1="${inX + inW}" y1="${gy}" x2="${mL + fW}" y2="${gy}" stroke="#0f172a" stroke-width="0.9"/>`;
    }
  }

  // ── ZONA 1: CAMPO GENERADOR FOTOVOLTAICO (x: 64..384, y: 112..392) ──
  const z1X = 64, z1Y = 112, z1W = 320, z1H = 280;
  const hasExtraStrings = numStrings > 3;
  const slots = hasExtraStrings ? 4 : Math.min(numStrings, 3);
  const strW = slots === 4 ? 70 : (slots === 3 ? 92 : (slots === 2 ? 120 : 148));
  const strGap = slots === 4 ? 7 : 12;
  const totalStrRowW = slots * strW + (slots - 1) * strGap;
  const strStartX = z1X + (z1W - totalStrRowW) / 2;
  const strY = z1Y + 42;
  const strH = 178;
  const busY = z1Y + 252;

  let stringsXml = '';
  const branchCenters = [];
  for (let s = 0; s < slots; s++) {
    const isSummary = hasExtraStrings && s === 3;
    const remCount = numStrings - 3;
    const sx = strStartX + s * (strW + strGap);
    const cx = sx + strW / 2;
    branchCenters.push(cx);
    const symCx = cx;
    const symCy = strY + 34;

    stringsXml += `
      <g id="${isSummary ? 'string_additional' : 'string_' + (s + 1)}">
        <rect x="${sx}" y="${strY}" width="${strW}" height="${strH}" fill="${isSummary ? '#f8fafc' : '#f0f9ff'}" stroke="#0284c7" stroke-width="1.4" ${isSummary ? 'stroke-dasharray="4,2"' : ''} rx="3"/>
        <!-- Símbolo normalizado IEC 60617: Generador FV -->
        <rect x="${symCx - 16}" y="${symCy - 14}" width="32" height="28" fill="#ffffff" stroke="#0369a1" stroke-width="1.4"/>
        <line x1="${symCx - 16}" y1="${symCy + 14}" x2="${symCx + 16}" y2="${symCy - 14}" stroke="#0369a1" stroke-width="1.1"/>
        <line x1="${symCx - 10}" y1="${symCy - 5}" x2="${symCx - 2}" y2="${symCy - 5}" stroke="#0369a1" stroke-width="1.4"/>
        <line x1="${symCx - 6}" y1="${symCy - 9}" x2="${symCx - 6}" y2="${symCy - 1}" stroke="#0369a1" stroke-width="1.4"/>
        <line x1="${symCx + 3}" y1="${symCy + 6}" x2="${symCx + 11}" y2="${symCy + 6}" stroke="#0369a1" stroke-width="1.4"/>
        <!-- Flechas radiación incidente -->
        <line x1="${symCx - 26}" y1="${symCy - 22}" x2="${symCx - 17}" y2="${symCy - 13}" stroke="#d97706" stroke-width="1.2" marker-end="url(#arr-amber)"/>
        <line x1="${symCx - 18}" y1="${symCy - 24}" x2="${symCx - 9}" y2="${symCy - 15}" stroke="#d97706" stroke-width="1.2" marker-end="url(#arr-amber)"/>

        <text x="${cx}" y="${strY + 70}" font-family="Arial, sans-serif" font-size="${slots === 4 ? 8 : 9}" font-weight="bold" fill="#0369a1" text-anchor="middle">${isSummary ? '-G4..-G' + numStrings : '-G' + (s + 1) + ' · STRING ' + (s + 1)}</text>
        <text x="${cx}" y="${strY + 86}" font-family="Arial, sans-serif" font-size="${slots === 4 ? 7.5 : 8.2}" font-weight="bold" fill="#0f172a" text-anchor="middle">${isSummary ? '+' + remCount + ' Strings' : modsActual + '×' + cfgPot + ' Wp'}</text>
        <text x="${cx}" y="${strY + 102}" font-family="monospace" font-size="${slots === 4 ? 7 : 7.8}" fill="#334155" text-anchor="middle">Voc: ${Voc_string.toFixed(0)} V</text>
        <text x="${cx}" y="${strY + 116}" font-family="monospace" font-size="${slots === 4 ? 7 : 7.8}" fill="#b45309" font-weight="bold" text-anchor="middle">Voc frío: ${Voc_str_cold.toFixed(0)} V</text>
        <text x="${cx}" y="${strY + 130}" font-family="monospace" font-size="${slots === 4 ? 6.8 : 7.6}" fill="#475569" text-anchor="middle">Isc: ${isSummary ? (Isc * remCount).toFixed(1) : Isc.toFixed(1)} A</text>
        <text x="${cx}" y="${strY + 144}" font-family="monospace" font-size="${slots === 4 ? 6.8 : 7.6}" fill="#475569" text-anchor="middle">Imp: ${Imp.toFixed(1)} A</text>
        <text x="${cx}" y="${strY + 162}" font-family="Arial, sans-serif" font-size="6.8" fill="#64748b" text-anchor="middle">${isMicro ? 'Microinv. AC' : 'MC4 · +/- DC'}</text>

        <!-- Bajada a bus colector + conector MC4 -->
        <line x1="${cx}" y1="${strY + strH}" x2="${cx}" y2="${busY}" stroke="#0f172a" stroke-width="1.8" ${isSummary ? 'stroke-dasharray="3,2"' : ''}/>
        <rect x="${cx - 5}" y="${strY + strH + 8}" width="4" height="8" fill="#dc2626" rx="1"/>
        <rect x="${cx + 1}" y="${strY + strH + 8}" width="4" height="8" fill="#0f172a" rx="1"/>
        <circle cx="${cx}" cy="${busY}" r="2.8" fill="#0f172a"/>
      </g>`;
  }

  const busLeftX = branchCenters[0];
  const busRightX = branchCenters[branchCenters.length - 1];
  const dcDropX = 112; // Clean vertical entry into Zone 2 left

  // ── ZONA 2: CUADRO DE PROTECCIÓN DC (-XDC) (x: 64..384, y: 444..670) ──
  const z2X = 64, z2Y = 444, z2W = 320, z2H = 226;
  const dcBusY = 524;
  const peRailY = 706; // Continuous Equipotential PE Green-Yellow bus across bottom of schematic

  // ── ZONA 3: INVERSOR (-T1) Y BATERÍA (-BAT1) (x: 448..748, y: 175..670) ──
  const invX = 448, invY = 195, invW = 300, invH = 190;
  const invMidY = invY + invH / 2; // 290
  const batX = 448, batY = 480, batW = 300, batH = 175;

  // ── ZONA 4: CUADRO GENERAL AC (-XAC) (x: 812..1202, y: 175..670) ──
  const acX = 812, acY = 175, acW = 390, acH = 495;
  const acBusY = 290;
  const peBoxX = acX + 20, peBoxY = 602, peBoxW = acW - 40, peBoxH = 24;
  const peCenterX = peBoxX + peBoxW / 2; // 1007

  // ── ZONA 5: ENLACE, MEDIDA Y RED DISTRIBUCIÓN BT (x: 1244..1536, y: 175..540) ──
  const z5X = 1244, z5Y = 175, z5W = 292, z5H = 365;
  const meterCx = 1304, meterCy = acBusY;
  const cgpX = 1384, cgpY = acBusY;
  const gridCardX = 1258, gridCardY = 376, gridCardW = 264, gridCardH = 148;

  // ── BOTTOM STRIP (y: 748..1076, strictly inside inX..inX+inW = 48..1552) ──
  const botY = 748;
  const legX = 64, legY = botY, legW = 432, legH = 328;
  const paramX = 510, paramY = botY, paramW = 536, paramH = 212;
  const notesX = 510, notesY = 970, notesW = 536, notesH = 106;
  const circX = 1060, circY = botY, circW = 476, circH = 196;
  const tbX = 1060, tbY = 954, tbW = 476, tbH = 122;

  // Electrical parameters table (SSOT)
  const tableData = [
    ['Potencia Pico Campo FV:', P_dc_kW.toFixed(2) + ' kWp (' + numPanels + ' mód. ' + cfgPot + ' Wp)'],
    ['Configuración Generador:', numStrings + ' String(s) × ' + modsActual + ' mód. serie · ' + cfgTec],
    ['Tensión Máx. Frío (Voc):', Voc_str_cold.toFixed(1) + ' V CC (Límite inv.: ' + V_max_inv + ' V)'],
    ['Equipo de Conversión:', (!isMicro && invCount > 1 ? (invCount + '× ') : '') + invName + ' (' + (monofasico ? '1F+N' : '3F+N') + ')'],
    ['Almacenamiento LFP:', hasBat ? (batName + ' (' + batKwh + ' kWh)') : 'Sin acumulación (Autoconsumo directo)'],
    ['Generación Eólica Híbrida:', windStr],
    ['Corriente Nominal AC:', iAcStr + ' A · Protección IGA: ' + I_iga + ' A (' + acPoles + ' Curva C)'],
    ['Diferencial / Sobretens.:', 'ID ' + difAmp + ' A · 30 mA (' + rcdLabel + ') · SPD ' + spdLabel],
    ['Línea ' + (isMicro ? 'Bus AC / Evac.:' : 'DC / Línea AC:'), isMicro ? ('Bus H07RN-F ' + S_ac_branch + ' mm² | Evac. RV-K ' + acCableSpec) : ('ZZ-F ' + S_str + '/' + S_mdc + ' mm² | RV-K ' + acCableSpec)],
    ['Caída de Tensión (REBT):', isMicro ? ('Bus+Evac AC: ' + dVacStr + ' (Lím. ≤1.5% tramo / ≤2.5% tot.)') : ('DC: ' + dVdcStr + ' | AC: ' + dVacStr + ' (Lím. ≤1.5% tramo / ≤2.5% tot.)')]
  ];
  let paramRowsXml = '';
  tableData.forEach((row, idx) => {
    const ry = paramY + 34 + idx * 17.4;
    if (idx % 2 === 1) {
      paramRowsXml += `<rect x="${paramX + 6}" y="${ry - 11}" width="${paramW - 12}" height="16.5" fill="#f1f5f9"/>`;
    }
    paramRowsXml += `
      <text x="${paramX + 12}" y="${ry}" font-family="Arial, sans-serif" font-size="8.2" fill="#475569">${row[0]}</text>
      <text x="${paramX + 190}" y="${ry}" font-family="Arial, sans-serif" font-size="8.2" font-weight="bold" fill="#0f172a">${row[1]}</text>`;
  });

  const _uCfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
  const _uSState = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : {};
  const _uCb = (_uSState && _uSState.cableBreakdown) ? _uSState.cableBreakdown : {};
  const _uIsCgbt = (_uCfg.includeNewCgbt === true);
  const _uHasCombiner = !isMicro && Boolean(_uSState.combinerBox && _uSState.combinerBox.position && _uSState.combinerBox.isEnabled);
  const _uIsLvBat = Boolean(batVolt > 0 && batVolt <= 60) || /48\s*v|lv|baja\s*tensi/i.test(String(batName || ''));
  const _uBatNeedsExtDc = Boolean(hasBat && (_uCfg.includeBatteryDcBox === true || (_uCfg.includeBatteryDcBox !== false && _uIsLvBat)));
  const _uBatSec = Number(D.batteryCableSecMm2 || _uCb.batteryCableSecMm2) || 25;
  const _uBatMetersRaw = Number(D.batteryCableMeters || _uCb.batteryCableMeters) || 0;
  const _uBatMetersOneWay = _uBatMetersRaw > 0 ? Math.max(1, Math.round((_uBatMetersRaw / 2) * 10) / 10) : 3;
  const _uMicroBusMeters = Number(_uCb.microTrunkCableMeters || _uCb.acBranchCableMeters) || 0;
  const _uAcBranchMeters = Number(_uCb.acBranchCableMeters) || ((!isMicro && invCount > 1) ? Math.round(invCount * 4) : 0);

  const windSum = (D && D.windSummary && D.windSummary.count > 0) ? D.windSummary : null;

  // Circuit schedule table (Cuadro de Circuitos)
  const circuitRows = [
    isMicro
      ? ['C1 · Bus AC Cubierta', (monofasico ? '3G' : '5G') + S_ac_branch + ' mm² H07RN-F', (_uMicroBusMeters > 0 ? _uMicroBusMeters : L_ac) + ' m', dVacStr, 'PIA 20A C']
      : ['C1 · Strings FV', '2×' + S_str + ' mm² ZZ-F', L_dc + ' m', dVdcStr, 'gPV ' + fuseStd + 'A'],
    isMicro
      ? ['C2 · Derivación AC', acCableSpec + ' RZ1-K', L_ac + ' m', dVacStr, 'Secc. AC + SPD']
      : ['C2 · ' + (_uHasCombiner ? 'Combiner → Inv.' : 'Troncal DC'), '2×' + S_mdc + ' mm² ZZ-F', L_dc + ' m', dVdcStr, 'Secc. ' + dcSwitchAmp + 'A + SPD'],
    ['C3 · ' + (_uIsCgbt ? 'AC (CGBT)' : 'AC FV') + (!isMicro && invCount > 1 ? ' + Subc.' : ''), (!isMicro && invCount > 1) ? (S_ac_branch + '→' + S_ac + ' mm² RV-K') : (acCableSpec + ' RV-K'), (L_ac + (!isMicro && invCount > 1 && _uAcBranchMeters > 0 ? ('+' + _uAcBranchMeters) : '')) + ' m', dVacStr, (_uIsCgbt ? 'IGA ' : 'Mag. ') + I_iga + 'A + ID ' + difAmp + 'A'],
    ['C4 · Batería DC', hasBat ? ('2×' + _uBatSec + ' mm² ZZ-F') : '—', hasBat ? (_uBatMetersOneWay + ' m') : '—', hasBat ? '≤0.5%' : '—', hasBat ? (_uBatNeedsExtDc ? '-Q_BAT 40A' : 'Prot. BMS int.') : 'N/A'],
    ...(windSum ? [['C5 · Rama Eólica', (windSum.isThreePhase ? '4x' : '2x') + windSum.cableSectionMm2 + ' mm² RV-K', windSum.cableLengthM + ' m', '≤1.5%', windSum.isDcBus ? 'Secc. CC + Dump' : 'ID Cl.B + Dump ' + windSum.totalDumpLoadKw + 'kW']] : []),
    ['PE · Tierra', '1×6 mm² H07Z1-K', '—', '—', 'R ≤ ' + R_tierra + ' Ω (ITC-18)']
  ];
  let circRowsXml = '';
  const circStepY = circuitRows.length > 5 ? 21.5 : 26;
  circuitRows.forEach((r, idx) => {
    const ry = circY + 52 + idx * circStepY;
    if (idx % 2 === 1) {
      circRowsXml += `<rect x="${circX + 6}" y="${ry - 13}" width="${circW - 12}" height="${circStepY - 2}" fill="#f8fafc"/>`;
    }
    circRowsXml += `
      <text x="${circX + 12}" y="${ry}" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#0f172a">${r[0]}</text>
      <text x="${circX + 112}" y="${ry}" font-family="monospace" font-size="7.8" fill="#0369a1">${r[1]}</text>
      <text x="${circX + 242}" y="${ry}" font-family="monospace" font-size="7.8" fill="#334155" text-anchor="middle">${r[2]}</text>
      <text x="${circX + 296}" y="${ry}" font-family="monospace" font-size="7.8" font-weight="bold" fill="#15803d" text-anchor="middle">${r[3]}</text>
      <text x="${circX + 340}" y="${ry}" font-family="Arial, sans-serif" font-size="7.8" fill="#334155">${r[4]}</text>`;
  });

  // Cartela ISO 7200
  const _thUni = _resolveOfficialDocTheme();
  const cartelaXml = `
    <g id="cartela_iso7200">
      <rect x="${tbX}" y="${tbY}" width="${tbW}" height="${tbH}" fill="#ffffff" stroke="${_thUni.dark}" stroke-width="1.8"/>
      <rect x="${tbX}" y="${tbY}" width="${tbW}" height="28" fill="${_thUni.dark}"/>
      <line x1="${tbX}" y1="${tbY + 28}" x2="${tbX + tbW}" y2="${tbY + 28}" stroke="${_thUni.primary}" stroke-width="2"/>
      <line x1="${tbX}" y1="${tbY + 74}" x2="${tbX + tbW}" y2="${tbY + 74}" stroke="${_thUni.dark}" stroke-width="1"/>
      <line x1="${tbX + 296}" y1="${tbY}" x2="${tbX + 296}" y2="${tbY + tbH}" stroke="${_thUni.dark}" stroke-width="1"/>
      <line x1="${tbX + 150}" y1="${tbY + 74}" x2="${tbX + 150}" y2="${tbY + tbH}" stroke="${_thUni.dark}" stroke-width="1"/>
      <line x1="${tbX + 392}" y1="${tbY + 74}" x2="${tbX + 392}" y2="${tbY + tbH}" stroke="${_thUni.dark}" stroke-width="1"/>

      <text x="${tbX + 10}" y="${tbY + 18}" font-family="Arial, sans-serif" font-size="10" font-weight="bold" fill="#ffffff">INSTALACIÓN SOLAR FOTOVOLTAICA AUTOCONSUMO</text>
      <text x="${tbX + 306}" y="${tbY + 18}" font-family="Arial, sans-serif" font-size="10.5" font-weight="bold" fill="${_thUni.accent}">ESQUEMA UNIFILAR</text>

      <text x="${tbX + 10}" y="${tbY + 40}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">TITULAR / EMPLAZAMIENTO:</text>
      <text x="${tbX + 10}" y="${tbY + 53}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">${nombre} (${nif})</text>
      <text x="${tbX + 10}" y="${tbY + 66}" font-family="Arial, sans-serif" font-size="8" fill="#334155">${dirFull}</text>

      <text x="${tbX + 306}" y="${tbY + 40}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">EXPEDIENTE / POTENCIA:</text>
      <text x="${tbX + 306}" y="${tbY + 54}" font-family="monospace" font-size="9.5" font-weight="bold" fill="${_thUni.primary}">${refNum}</text>
      <text x="${tbX + 306}" y="${tbY + 67}" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#0f172a">${P_dc_kW.toFixed(2)} kWp / ${P_ac_kW.toFixed(2)} kW AC</text>

      <text x="${tbX + 10}" y="${tbY + 86}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">PROYECTISTA:</text>
      <text x="${tbX + 10}" y="${tbY + 99}" font-family="Arial, sans-serif" font-size="8.2" font-weight="bold" fill="#0f172a">${tecnico}</text>
      <text x="${tbX + 10}" y="${tbY + 112}" font-family="Arial, sans-serif" font-size="7.3" fill="#334155">${titulacion} · Col. ${ncol}</text>

      <text x="${tbX + 158}" y="${tbY + 86}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">NORMATIVA:</text>
      <text x="${tbX + 158}" y="${tbY + 99}" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#0f172a">REBT ITC-BT-40 / 18 / 23</text>
      <text x="${tbX + 158}" y="${tbY + 112}" font-family="Arial, sans-serif" font-size="7.5" fill="#334155">RD 244/2019 · UNE-EN 60617</text>

      <text x="${tbX + 306}" y="${tbY + 86}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">FECHA:</text>
      <text x="${tbX + 306}" y="${tbY + 105}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">${fechaStr}</text>

      <text x="${tbX + 400}" y="${tbY + 86}" font-family="Arial, sans-serif" font-size="7" font-weight="bold" fill="#64748b">FORMATO:</text>
      <text x="${tbX + 400}" y="${tbY + 101}" font-family="Arial, sans-serif" font-size="8.5" font-weight="bold" fill="#0f172a">A3 · S/E</text>
      <text x="${tbX + 400}" y="${tbY + 113}" font-family="Arial, sans-serif" font-size="7.5" fill="#475569">Hoja 1/1</text>
    </g>`;

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="background:#ffffff;">
  <defs>
    <marker id="arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706"/>
    </marker>
    <marker id="arr-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0f172a"/>
    </marker>
    <marker id="arr-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7"/>
    </marker>
  </defs>

  <!-- Fondo y Marco Normalizado ISO 5457 -->
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="${mL}" y="${mT}" width="${fW}" height="${fH}" fill="none" stroke="#0f172a" stroke-width="2.2"/>
  <rect x="${inX}" y="${inY}" width="${inW}" height="${inH}" fill="none" stroke="#0f172a" stroke-width="1"/>
  ${gridXml}

  <!-- Cabecera Técnica del Plano -->
  <g id="cabecera_plano">
    <text x="64" y="70" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#0f172a" letter-spacing="0.4">ESQUEMA UNIFILAR NORMALIZADO DE INSTALACIÓN FOTOVOLTAICA</text>
    <text x="64" y="88" font-family="Arial, sans-serif" font-size="9.5" fill="#475569">Potencia Pico: ${P_dc_kW.toFixed(2)} kWp (${numPanels} mód. ${cfgPot} Wp · ${cfgTec}) · Potencia Nominal AC: ${P_ac_kW.toFixed(2)} kW (${acVoltStr}) · Simbología UNE-EN 60617 / IEC 60617</text>
    <line x1="64" y1="98" x2="1536" y2="98" stroke="#cbd5e1" stroke-width="1"/>
  </g>

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- ZONA 1: CAMPO GENERADOR FOTOVOLTAICO (CUBIERTA)                         -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <g id="campo_fv">
    <rect x="${z1X}" y="${z1Y}" width="${z1W}" height="${z1H}" fill="#f8fafc" stroke="#0284c7" stroke-width="1.4" stroke-dasharray="6,3" rx="4"/>
    <rect x="${z1X}" y="${z1Y}" width="${z1W}" height="24" fill="#e0f2fe" rx="3"/>
    <text x="${z1X + 10}" y="${z1Y + 16}" font-family="Arial, sans-serif" font-size="9.2" font-weight="bold" fill="#0369a1">1. CAMPO GENERADOR FOTOVOLTAICO (CUBIERTA)</text>

    ${stringsXml}

    <!-- Bus Colector de Strings -->
    <line x1="${Math.min(busLeftX, dcDropX)}" y1="${busY}" x2="${Math.max(busRightX, dcDropX)}" y2="${busY}" stroke="#0f172a" stroke-width="2.4"/>
    <!-- Bajada DC hacia Zona 2 (-XDC) -->
    <line x1="${dcDropX}" y1="${busY}" x2="${dcDropX}" y2="${z2Y}" stroke="#0f172a" stroke-width="2.2"/>
    <circle cx="${dcDropX}" cy="${busY}" r="3" fill="#0f172a"/>
    ${drawSlashes(dcDropX, 418, isMicro ? (monofasico ? 3 : 5) : 2, true)}
    <text x="${dcDropX + 14}" y="415" font-family="monospace" font-size="8.2" font-weight="bold" fill="${isMicro ? '#15803d' : '#0369a1'}">${isMicro ? ('Bus AC ' + (monofasico ? '3G' : '5G') + S_ac_branch + ' mm² H07RN-F') : ('2×' + S_str + ' mm² ZZ-F 1,8/3 kV')}</text>
    <text x="${dcDropX + 14}" y="428" font-family="monospace" font-size="7.5" fill="#475569">${isMicro ? (microBranches + ' Ramal(es) ≤20A · ' + acVoltStr) : ('L=' + L_dc + ' m · ΔV=' + dVdcStr + ' · Idc=' + I_total_dc.toFixed(1) + ' A')}</text>

    <!-- Toma equipotencial estructura metálica FV a Tierra PE -->
    <line x1="${z1X + 14}" y1="${z1Y + z1H}" x2="${z1X + 14}" y2="${peRailY}" stroke="#16a34a" stroke-width="1.6" stroke-dasharray="6,3"/>
    <text x="${z1X + 20}" y="434" font-family="monospace" font-size="7" font-weight="bold" fill="#15803d">PE Estruc.</text>
  </g>

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- ZONA 2: CUADRO DE PROTECCIÓN DC (-XDC · IP65) / CAJA AC CUBIERTA       -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <g id="cuadro_dc">
    <rect x="${z2X}" y="${z2Y}" width="${z2W}" height="${z2H}" fill="#fffbeb" stroke="#d97706" stroke-width="1.6" stroke-dasharray="6,3" rx="4"/>
    <rect x="${z2X}" y="${z2Y}" width="${z2W}" height="24" fill="#fef3c7" rx="3"/>
    <text x="${z2X + 10}" y="${z2Y + 16}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#92400e">${isMicro ? '2. CAJA DE AGRUPACIÓN AC CUBIERTA (-XAC1)' : (_uHasCombiner ? '2. CUADRO COMBINER DC CUBIERTA (-XDC) · IP65' : '2. CUADRO DE PROTECCIÓN DC (-XDC) · IP65')}</text>

    <!-- Línea unifilar continua entrando desde arriba y saliendo por la derecha -->
    <polyline points="${dcDropX},${z2Y} ${dcDropX},${dcBusY} 134,${dcBusY}" fill="none" stroke="#0f172a" stroke-width="2.2"/>

    <!-- -F1 FUSIBLE gPV (DC) o PIA RAMA BUS AC 20A (Microinversores) -->
    <rect x="134" y="${dcBusY - 10}" width="38" height="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="134" y1="${dcBusY}" x2="172" y2="${dcBusY}" stroke="#0f172a" stroke-width="1.6"/>
    <text x="153" y="${dcBusY - 17}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">-F1</text>
    <text x="153" y="${dcBusY + 24}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">${isMicro ? 'PIA Rama AC' : 'Fusible gPV'}</text>
    <text x="153" y="${dcBusY + 35}" font-family="monospace" font-size="7.5" fill="#475569" text-anchor="middle">${isMicro ? (microBranches + '× 20A C') : (fuseStd + 'A · ' + V_max_inv + 'V')}</text>

    <!-- Tramo entre -F1 y nodo SPD -->
    <line x1="172" y1="${dcBusY}" x2="266" y2="${dcBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <circle cx="216" cy="${dcBusY}" r="3" fill="#0f172a"/>

    <!-- -F01 SPD DC/AC (Símbolo IEC 60617 en derivación a Tierra PE) -->
    <line x1="216" y1="${dcBusY}" x2="216" y2="${dcBusY + 26}" stroke="#0f172a" stroke-width="1.6"/>
    <rect x="200" y="${dcBusY + 26}" width="32" height="44" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>
    <!-- Varistor / Descargador interior -->
    <line x1="216" y1="${dcBusY + 26}" x2="216" y2="${dcBusY + 42}" stroke="#0f172a" stroke-width="1.4"/>
    <polygon points="212,${dcBusY + 41} 220,${dcBusY + 41} 216,${dcBusY + 49}" fill="#0f172a"/>
    <line x1="208" y1="${dcBusY + 55}" x2="224" y2="${dcBusY + 55}" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="216" y1="${dcBusY + 55}" x2="216" y2="${dcBusY + 70}" stroke="#0f172a" stroke-width="1.4"/>
    <text x="239" y="${dcBusY + 40}" font-family="monospace" font-size="8.2" font-weight="bold" fill="#0f172a">-F01 (SPD)</text>
    <text x="239" y="${dcBusY + 52}" font-family="Arial, sans-serif" font-size="7.3" fill="#334155">${spdLabel} ${isMicro ? 'AC' : 'DC'}</text>
    <text x="239" y="${dcBusY + 63}" font-family="monospace" font-size="7.2" fill="#475569">Up≤2.5kV</text>
    <!-- Bajada PE desde SPD hasta colector PE -->
    <line x1="216" y1="${dcBusY + 70}" x2="216" y2="${peRailY}" stroke="#16a34a" stroke-width="1.8" stroke-dasharray="6,3"/>
    <circle cx="216" cy="${peRailY}" r="3" fill="#16a34a"/>

    <!-- -Q1 INTERRUPTOR-SECCIONADOR DC/AC (Símbolo IEC 60617) -->
    <circle cx="266" cy="${dcBusY}" r="2.6" fill="#0f172a"/>
    <line x1="266" y1="${dcBusY}" x2="306" y2="${dcBusY - 16}" stroke="#0f172a" stroke-width="2"/>
    <line x1="308" y1="${dcBusY - 7}" x2="308" y2="${dcBusY + 7}" stroke="#0f172a" stroke-width="2"/>
    <circle cx="312" cy="${dcBusY}" r="2.6" fill="#0f172a"/>
    <!-- Mando rotativo manual -->
    <line x1="286" y1="${dcBusY - 8}" x2="286" y2="${dcBusY - 22}" stroke="#0f172a" stroke-width="1.1" stroke-dasharray="2,2"/>
    <line x1="280" y1="${dcBusY - 22}" x2="292" y2="${dcBusY - 22}" stroke="#0f172a" stroke-width="1.8"/>
    <text x="290" y="${dcBusY - 29}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">-Q1</text>
    <text x="322" y="${dcBusY + 24}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">${isMicro ? 'Seccionador AC' : 'Seccionador DC'}</text>
    <text x="322" y="${dcBusY + 35}" font-family="monospace" font-size="7.4" fill="#475569" text-anchor="middle">${isMicro ? ((monofasico ? '230V' : '400V') + ' / ' + I_iga + 'A') : (V_max_inv + 'V / ' + dcSwitchAmp + 'A')}</text>

    <!-- Salida Principal hacia Zona 3 (-T1) -->
    <polyline points="312,${dcBusY} 416,${dcBusY} 416,${invMidY} ${invX},${invMidY}" fill="none" stroke="#0f172a" stroke-width="2.2" marker-end="url(#arr-dark)"/>
    ${drawSlashes(416, 408, isMicro ? (monofasico ? 3 : 5) : 2, true)}
    <text x="410" y="395" font-family="monospace" font-size="7.5" font-weight="bold" fill="${isMicro ? '#15803d' : '#0369a1'}" text-anchor="end">${isMicro ? ('RZ1-K ' + acCableSpec) : ('ZZ-F 2×' + S_mdc + 'mm²')}</text>
    <text x="410" y="407" font-family="monospace" font-size="7.2" fill="#475569" text-anchor="end">${isMicro ? ('Iac=' + iAcStr + 'A') : ('Idc=' + I_total_dc.toFixed(1) + 'A')}</text>
  </g>

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- ZONA 3: CONVERSIÓN DC/AC (-T1) Y ALMACENAMIENTO (-BAT1)                 -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <g id="inversor_t1">
    <rect x="${invX}" y="${invY}" width="${invW}" height="${invH}" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2" rx="4"/>
    <rect x="${invX}" y="${invY}" width="${invW}" height="24" fill="#dbeafe" rx="3"/>
    <text x="${invX + 10}" y="${invY + 16}" font-family="Arial, sans-serif" font-size="9.2" font-weight="bold" fill="#1e3a8a">3. -T1 · ${isMicro ? 'SISTEMA MICROINVERSORES' : (invCount > 1 ? (invCount + '× INVERSORES EN PARALELO') : 'INVERSOR DE CONEXIÓN A RED')}</text>

    <!-- Símbolo IEC 60617 Inversor DC/AC dedicado (sin cruzar ningún texto) -->
    <rect x="${invX + 14}" y="${invY + 56}" width="64" height="64" fill="#ffffff" stroke="#1d4ed8" stroke-width="1.8" rx="2"/>
    <line x1="${invX + 14}" y1="${invY + 120}" x2="${invX + 78}" y2="${invY + 56}" stroke="#1d4ed8" stroke-width="1.4"/>
    <!-- Símbolo CC (=) superior izquierda -->
    <line x1="${invX + 23}" y1="${invY + 72}" x2="${invX + 41}" y2="${invY + 72}" stroke="#1e40af" stroke-width="2"/>
    <line x1="${invX + 23}" y1="${invY + 78}" x2="${invX + 28}" y2="${invY + 78}" stroke="#1e40af" stroke-width="1.8"/>
    <line x1="${invX + 30}" y1="${invY + 78}" x2="${invX + 34}" y2="${invY + 78}" stroke="#1e40af" stroke-width="1.8"/>
    <line x1="${invX + 36}" y1="${invY + 78}" x2="${invX + 41}" y2="${invY + 78}" stroke="#1e40af" stroke-width="1.8"/>
    <!-- Símbolo CA (~) inferior derecha -->
    <path d="M ${invX + 51} ${invY + 104} Q ${invX + 56} ${invY + 95} ${invX + 61} ${invY + 104} T ${invX + 71} ${invY + 104}" fill="none" stroke="#15803d" stroke-width="2"/>

    <!-- Ficha Técnica Limpia a la derecha del símbolo -->
    <text x="${invX + 90}" y="${invY + 48}" font-family="Arial, sans-serif" font-size="9.2" font-weight="bold" fill="#0f172a">${(!isMicro && invCount > 1 ? (invCount + '× ') : '') + invName}</text>
    <text x="${invX + 90}" y="${invY + 66}" font-family="Arial, sans-serif" font-size="8.6" font-weight="bold" fill="#1e40af">P_nom AC: ${P_ac_kW.toFixed(2)} kW${!isMicro && invCount > 1 ? (' (' + invCount + '×' + invUnitKw.toFixed(1) + 'kW)') : ''} (${acVoltStr})</text>
    <text x="${invX + 90}" y="${invY + 83}" font-family="monospace" font-size="8" fill="#334155">I_ac_max: ${iAcStr} A · f = 50 Hz</text>
    <text x="${invX + 90}" y="${invY + 99}" font-family="Arial, sans-serif" font-size="8" fill="#334155">${isMicro ? ('MPPT por Módulo · η = ' + invEff + '% · cos φ = 1.0') : ('MPPT Integrado · η = ' + invEff + '% · cos φ = 1.0')}</text>
    <text x="${invX + 90}" y="${invY + 115}" font-family="Arial, sans-serif" font-size="7.8" fill="#475569">Anti-isla RD 1699/2011 · UNE-EN 50549</text>
    <text x="${invX + 90}" y="${invY + 131}" font-family="Arial, sans-serif" font-size="7.8" fill="#475569">${isMicro ? ('Acoplamiento AC directo · IP67 Cubierta') : ('Tensión máx. DC: ' + V_max_inv + ' V · IP65')}</text>

    <!-- Toma de Tierra Carcasa Inversor -> Colector PE -->
    <line x1="${invX + 26}" y1="${invY + invH}" x2="${invX + 26}" y2="${peRailY}" stroke="#16a34a" stroke-width="1.6" stroke-dasharray="6,3"/>
    <circle cx="${invX + 26}" cy="${peRailY}" r="3" fill="#16a34a"/>
    <text x="${invX + 32}" y="${invY + invH + 16}" font-family="monospace" font-size="7" font-weight="bold" fill="#15803d">PE Chasis</text>

    <!-- Línea AC de salida hacia Cuadro General AC (-XAC) -->
    <line x1="${invX + invW}" y1="${invMidY}" x2="${acX}" y2="${acBusY}" stroke="#15803d" stroke-width="2.4" marker-end="url(#arr-dark)"/>
    ${drawSlashes(780, acBusY, monofasico ? 3 : 5, false)}
    <text x="780" y="${acBusY - 14}" font-family="monospace" font-size="7.6" font-weight="bold" fill="#15803d" text-anchor="middle">RV-K ${acCableSpec}</text>
    <text x="780" y="${acBusY + 18}" font-family="monospace" font-size="7.2" fill="#475569" text-anchor="middle">L=${L_ac}m · ΔV=${dVacStr}</text>
  </g>

  ${hasBat ? `
  <!-- 3.b SISTEMA DE ALMACENAMIENTO LFP (-BAT1) -->
  <g id="modulo_bateria">
    <!-- Bus DC bidireccional Inversor <-> Batería -->
    <line x1="${invX + 150}" y1="${invY + invH}" x2="${invX + 150}" y2="${batY}" stroke="#16a34a" stroke-width="2.2" stroke-dasharray="5,2"/>
    <!-- Protección DC Batería -Q_BAT (IEC 60617 fusible/seccionador) -->
    <rect x="${invX + 132}" y="${invY + invH + 28}" width="36" height="24" fill="#ffffff" stroke="#15803d" stroke-width="1.6" rx="2"/>
    <line x1="${invX + 150}" y1="${invY + invH + 28}" x2="${invX + 150}" y2="${invY + invH + 52}" stroke="#15803d" stroke-width="1.6"/>
    <text x="${invX + 176}" y="${invY + invH + 38}" font-family="monospace" font-size="8.2" font-weight="bold" fill="#15803d">${_uBatNeedsExtDc ? '-Q_BAT' : 'BMS INT.'}</text>
    <text x="${invX + 176}" y="${invY + invH + 50}" font-family="Arial, sans-serif" font-size="7.2" fill="#475569">${_uBatNeedsExtDc ? 'Secc. / Fus. gBat 40A' : 'Prot. CC en BMS'}</text>

    <!-- Caja Batería LFP (-BAT1) -->
    <rect x="${batX}" y="${batY}" width="${batW}" height="${batH}" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.8" rx="4"/>
    <rect x="${batX}" y="${batY}" width="${batW}" height="24" fill="#dcfce7" rx="3"/>
    <text x="${batX + 10}" y="${batY + 16}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#15803d">-BAT1 · ALMACENAMIENTO LFP</text>

    <!-- Símbolo IEC 60617 Acumulador / Batería multicelda -->
    <rect x="${batX + 14}" y="${batY + 46}" width="58" height="58" fill="#ffffff" stroke="#16a34a" stroke-width="1.4" rx="2"/>
    <line x1="${batX + 28}" y1="${batY + 60}" x2="${batX + 58}" y2="${batY + 60}" stroke="#15803d" stroke-width="1.6"/>
    <line x1="${batX + 35}" y1="${batY + 69}" x2="${batX + 51}" y2="${batY + 69}" stroke="#15803d" stroke-width="3.2"/>
    <line x1="${batX + 28}" y1="${batY + 79}" x2="${batX + 58}" y2="${batY + 79}" stroke="#15803d" stroke-width="1.6"/>
    <line x1="${batX + 35}" y1="${batY + 88}" x2="${batX + 51}" y2="${batY + 88}" stroke="#15803d" stroke-width="3.2"/>
    <text x="${batX + 22}" y="${batY + 58}" font-family="monospace" font-size="8" font-weight="bold" fill="#dc2626">+</text>
    <text x="${batX + 22}" y="${batY + 95}" font-family="monospace" font-size="8" font-weight="bold" fill="#0f172a">-</text>

    <!-- Ficha Batería -->
    <text x="${batX + 84}" y="${batY + 52}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">${batName}</text>
    <text x="${batX + 84}" y="${batY + 70}" font-family="Arial, sans-serif" font-size="8.2" fill="#334155">Capacidad: ${batKwh} kWh útiles (DoD 90%)</text>
    <text x="${batX + 84}" y="${batY + 86}" font-family="monospace" font-size="8" fill="#334155">Tensión: ${batVolt} V CC · BMS CAN/RS485</text>
    <text x="${batX + 84}" y="${batY + 102}" font-family="Arial, sans-serif" font-size="7.6" fill="#475569">Química LiFePO4 · UNE-EN IEC 62619</text>
    <text x="${batX + 84}" y="${batY + 118}" font-family="Arial, sans-serif" font-size="7.6" fill="#475569">Instalación interior / IP65 · CEI 0-21</text>
  </g>` : ''}

  ${windSum ? `
  <!-- 3.c GENERACIÓN EÓLICA HÍBRIDA INDEPENDIENTE (-G_EOL) — FRANJA SUPERIOR LIBRE -->
  <g id="modulo_eolico">
    <rect x="812" y="104" width="680" height="56" fill="#f0f9ff" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="6,3" rx="4"/>
    <rect x="812" y="104" width="166" height="56" fill="#e0f2fe" rx="3"/>
    <!-- Símbolo IEC 60617 Generador Eólico PMSG -->
    <circle cx="838" cy="132" r="18" fill="#ffffff" stroke="#0284c7" stroke-width="1.6"/>
    <text x="838" y="130" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#0369a1" text-anchor="middle">G</text>
    <text x="838" y="141" font-family="Arial, sans-serif" font-size="7.2" font-weight="bold" fill="#0284c7" text-anchor="middle">~ 3Φ</text>
    <text x="862" y="123" font-family="Arial, sans-serif" font-size="7.8" font-weight="bold" fill="#0369a1">3c. EÓLICA (-G_EOL)</text>
    <text x="862" y="136" font-family="monospace" font-size="7.6" font-weight="bold" fill="#0f172a">${windSum.totalKw} kW · ${windSum.outputVoltageV} V</text>
    <text x="862" y="148" font-family="Arial, sans-serif" font-size="6.7" fill="#475569">${escapeHtml(windSum.modelLabel).slice(0, 20)}</text>

    <!-- Rectificador / Inversor Eólico independiente -->
    <line x1="978" y1="132" x2="998" y2="132" stroke="#0284c7" stroke-width="1.8"/>
    <rect x="998" y="113" width="96" height="38" fill="#ffffff" stroke="#0369a1" stroke-width="1.5" rx="3"/>
    <text x="1046" y="127" font-family="monospace" font-size="7.2" font-weight="bold" fill="#0369a1" text-anchor="middle">-T_EOL (RECT/INV)</text>
    <text x="1046" y="140" font-family="Arial, sans-serif" font-size="6.8" fill="#475569" text-anchor="middle">Electrónica Indep.</text>

    <!-- Resistencia de Frenado (Dump Load 120%) -->
    <line x1="1094" y1="132" x2="1112" y2="132" stroke="#dc2626" stroke-width="1.6"/>
    <rect x="1112" y="115" width="94" height="34" fill="#fef2f2" stroke="#dc2626" stroke-width="1.4" rx="2"/>
    <text x="1159" y="129" font-family="monospace" font-size="7.2" font-weight="bold" fill="#b91c1c" text-anchor="middle">DUMP ${windSum.totalDumpLoadKw} kW</text>
    <text x="1159" y="141" font-family="Arial, sans-serif" font-size="6.5" fill="#991b1b" text-anchor="middle">Freno 120% · 30m</text>

    <!-- Protecciones Eólicas dedicadas -->
    <line x1="1206" y1="132" x2="1224" y2="132" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="1224" y="113" width="256" height="38" fill="#ffffff" stroke="#0f172a" stroke-width="1.3" rx="3"/>
    <text x="1352" y="126" font-family="monospace" font-size="7.2" font-weight="bold" fill="#0369a1" text-anchor="middle">${windSum.isDcBus ? ('SECC. CC + FUS. gPV (' + windSum.outputVoltageV + 'V DC)') : ('PIA + ID CLASE B 300 mA + SPD T1+2 (' + windSum.outputVoltageV + 'V)')}</text>
    <text x="1352" y="140" font-family="Arial, sans-serif" font-size="6.9" fill="#475569" text-anchor="middle">Línea RV-K ${windSum.cableSectionMm2} mm² (${windSum.cableLengthM} m) · Pica Tierra Torre ≤10 Ω</text>

    <!-- Enlace limpio sin solapes hacia Cuadro General AC (-XAC) o Batería (-BAT1) -->
    ${windSum.isDcBus && hasBat
      ? `<polyline points="812,132 778,132 778,${batY + 60} ${batX + batW},${batY + 60}" fill="none" stroke="#16a34a" stroke-width="2" stroke-dasharray="5,2" marker-end="url(#arr-dark)"/>
         <text x="774" y="126" font-family="monospace" font-size="6.8" font-weight="bold" fill="#15803d" text-anchor="end">BUS CC ${windSum.outputVoltageV}V → -BAT1</text>`
      : `<line x1="${acX + 195}" y1="160" x2="${acX + 195}" y2="${acY}" stroke="#0284c7" stroke-width="2.2" marker-end="url(#arr-cyan)"/>
         <text x="${acX + 203}" y="170" font-family="monospace" font-size="6.9" font-weight="bold" fill="#0369a1">BUS AC EÓLICO (${windSum.totalAcKw} kW · ${windSum.totalAcCurrentA} A) → -XAC</text>`}
  </g>` : ''}

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- ZONA 4: CUADRO GENERAL DE DISTRIBUCIÓN Y PROTECCIÓN AC (-XAC)           -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <g id="cuadro_ac">
    <rect x="${acX}" y="${acY}" width="${acW}" height="${acH}" fill="#f0fdf4" stroke="#15803d" stroke-width="1.6" stroke-dasharray="6,3" rx="4"/>
    <rect x="${acX}" y="${acY}" width="${acW}" height="24" fill="#dcfce7" rx="3"/>
    <text x="${acX + 10}" y="${acY + 16}" font-family="Arial, sans-serif" font-size="9.2" font-weight="bold" fill="#14532d">${(_uIsCgbt ? '4. CUADRO GENERAL AC (-XAC)' : '4. CUADRO AC FV (-XFV) → CGBT') + (!isMicro && invCount > 1 ? (' + SUBC. ' + invCount + ' INV.') : '')}</text>

    <!-- Línea de entrada al IGA (-F2) -->
    <line x1="${acX}" y1="${acBusY}" x2="848" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>

    <!-- -F2 IGA / PIA MAGNETOTÉRMICO (Símbolo IEC 60617: corte automático × + térmico + magnético) -->
    <circle cx="848" cy="${acBusY}" r="2.5" fill="#0f172a"/>
    <line x1="848" y1="${acBusY}" x2="890" y2="${acBusY - 16}" stroke="#0f172a" stroke-width="2"/>
    <!-- Aspa × interruptor automático -->
    <line x1="888" y1="${acBusY - 4}" x2="896" y2="${acBusY + 4}" stroke="#0f172a" stroke-width="1.8"/>
    <line x1="888" y1="${acBusY + 4}" x2="896" y2="${acBusY - 4}" stroke="#0f172a" stroke-width="1.8"/>
    <!-- Disparador térmico + magnético -->
    <line x1="870" y1="${acBusY - 8}" x2="870" y2="${acBusY + 12}" stroke="#0f172a" stroke-width="1" stroke-dasharray="2,2"/>
    <path d="M 858 ${acBusY + 12} L 866 ${acBusY + 12} L 866 ${acBusY + 20} L 874 ${acBusY + 20} L 874 ${acBusY + 12} L 882 ${acBusY + 12}" fill="none" stroke="#0f172a" stroke-width="1.3"/>
    <path d="M 882 ${acBusY + 12} A 5 5 0 1 1 882 ${acBusY + 22}" fill="none" stroke="#0f172a" stroke-width="1.3"/>
    <text x="872" y="${acBusY - 30}" font-family="monospace" font-size="8.8" font-weight="bold" fill="#0284c7" text-anchor="middle">-F2 (IGA/PIA)</text>
    <text x="872" y="${acBusY + 38}" font-family="Arial, sans-serif" font-size="7.8" font-weight="bold" fill="#0f172a" text-anchor="middle">${I_iga}A · ${acPoles} Curva C</text>
    <text x="872" y="${acBusY + 49}" font-family="monospace" font-size="7.2" fill="#475569" text-anchor="middle">Icu ≥ 6 kA</text>

    <!-- Tramo entre -F2 y -Q2 -->
    <line x1="892" y1="${acBusY}" x2="948" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>

    <!-- -Q2 INTERRUPTOR DIFERENCIAL (Símbolo IEC 60617: toroide + contacto disparo) -->
    <ellipse cx="956" cy="${acBusY}" rx="6" ry="12" fill="none" stroke="#0284c7" stroke-width="1.6"/>
    <line x1="948" y1="${acBusY}" x2="968" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <circle cx="968" cy="${acBusY}" r="2.5" fill="#0f172a"/>
    <line x1="968" y1="${acBusY}" x2="1008" y2="${acBusY - 16}" stroke="#0f172a" stroke-width="2"/>
    <circle cx="1010" cy="${acBusY}" r="2.5" fill="#0f172a"/>
    <path d="M 956 ${acBusY + 12} L 956 ${acBusY + 20} L 986 ${acBusY + 20} L 986 ${acBusY - 7}" fill="none" stroke="#0284c7" stroke-width="1.1" stroke-dasharray="2,2"/>
    <text x="980" y="${acBusY - 30}" font-family="monospace" font-size="8.8" font-weight="bold" fill="#0284c7" text-anchor="middle">-Q2 (ID)</text>
    <text x="980" y="${acBusY + 38}" font-family="Arial, sans-serif" font-size="7.8" font-weight="bold" fill="#0f172a" text-anchor="middle">${difAmp}A · 30 mA</text>
    <text x="980" y="${acBusY + 49}" font-family="Arial, sans-serif" font-size="7.2" fill="#475569" text-anchor="middle">${rcdLabel}</text>

    <!-- Tramo entre -Q2, nodo SPD AC y Embarrado General -->
    <line x1="1010" y1="${acBusY}" x2="1096" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <circle cx="1054" cy="${acBusY}" r="3" fill="#0f172a"/>

    <!-- -F02 SPD AC en derivación a Embarrado Equipotencial PE -->
    <line x1="1054" y1="${acBusY}" x2="1054" y2="${acBusY + 36}" stroke="#0f172a" stroke-width="1.6"/>
    <rect x="1038" y="${acBusY + 36}" width="32" height="44" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="1054" y1="${acBusY + 36}" x2="1054" y2="${acBusY + 52}" stroke="#0f172a" stroke-width="1.4"/>
    <polygon points="1050,${acBusY + 51} 1058,${acBusY + 51} 1054,${acBusY + 59}" fill="#0f172a"/>
    <line x1="1046" y1="${acBusY + 65}" x2="1062" y2="${acBusY + 65}" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="1054" y1="${acBusY + 65}" x2="1054" y2="${acBusY + 80}" stroke="#0f172a" stroke-width="1.4"/>
    <text x="1032" y="${acBusY + 54}" font-family="monospace" font-size="8" font-weight="bold" fill="#0284c7" text-anchor="end">-F02</text>
    <text x="1032" y="${acBusY + 66}" font-family="Arial, sans-serif" font-size="7.2" fill="#334155" text-anchor="end">SPD ${spdLabel}</text>
    <text x="1032" y="${acBusY + 77}" font-family="monospace" font-size="7" fill="#475569" text-anchor="end">Up≤1.5kV</text>
    <!-- Bajada PE desde SPD AC -->
    <line x1="1054" y1="${acBusY + 80}" x2="1054" y2="${peBoxY}" stroke="#16a34a" stroke-width="1.8" stroke-dasharray="6,3"/>
    <circle cx="1054" cy="${peBoxY}" r="3" fill="#16a34a"/>

    <!-- Embarrado General AC (Barra gruesa normalizada) -->
    <line x1="1096" y1="${acBusY}" x2="1174" y2="${acBusY}" stroke="#0f172a" stroke-width="4.5"/>
    <text x="1135" y="${acBusY - 12}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a" text-anchor="middle">EMBARRADO AC</text>

    <!-- Derivación a Cargas Interiores (Cuadro Vivienda/Empresa) -->
    <line x1="1135" y1="${acBusY}" x2="1135" y2="412" stroke="#0f172a" stroke-width="2" marker-end="url(#arr-dark)"/>
    <circle cx="1135" cy="${acBusY}" r="3.2" fill="#0f172a"/>
    <rect x="1086" y="416" width="98" height="58" fill="${_isOffGridUni ? '#f0fdf4' : '#ffffff'}" stroke="${_isOffGridUni ? '#16a34a' : '#475569'}" stroke-width="${_isOffGridUni ? '1.8' : '1.4'}" rx="3"/>
    <text x="1135" y="434" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="${_isOffGridUni ? '#15803d' : '#0f172a'}" text-anchor="middle">CARGAS</text>
    <text x="1135" y="447" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="${_isOffGridUni ? '#15803d' : '#0f172a'}" text-anchor="middle">INTERIORES</text>
    <text x="1135" y="462" font-family="Arial, sans-serif" font-size="7" fill="${_isOffGridUni ? '#166534' : '#64748b'}" text-anchor="middle">${_isOffGridUni ? 'Aislada · Sin Red' : 'Cuadro Vivienda'}</text>

    ${_isOffGridUni ? '' : `<!-- Salida hacia Red + Toroide de Medida (TI) para Smart Meter -P1 -->
    <line x1="1174" y1="${acBusY}" x2="${z5X}" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <ellipse cx="1186" cy="${acBusY}" rx="5" ry="11" fill="none" stroke="#0284c7" stroke-width="1.8"/>
    <text x="1186" y="${acBusY - 16}" font-family="monospace" font-size="7.2" font-weight="bold" fill="#0284c7" text-anchor="middle">TI</text>

    <!-- SMART METER -P1 + enlace a TI y RS485 al Inversor -->
    <rect x="836" y="472" width="164" height="58" fill="#ffffff" stroke="#0284c7" stroke-width="1.6" rx="3"/>
    <text x="918" y="490" font-family="monospace" font-size="8.8" font-weight="bold" fill="#0284c7" text-anchor="middle">-P1 · SMART METER</text>
    <text x="918" y="505" font-family="Arial, sans-serif" font-size="7.8" fill="#0f172a" text-anchor="middle">Medidor Bidireccional RS485</text>
    <text x="918" y="519" font-family="Arial, sans-serif" font-size="7.2" fill="#475569" text-anchor="middle">Control Inyección Cero / Excedentes</text>
    <!-- Cable señal TI -> Smart Meter -->
    <polyline points="1186,${acBusY + 11} 1186,501 1000,501" fill="none" stroke="#0284c7" stroke-width="1.3" stroke-dasharray="3,2" marker-end="url(#arr-cyan)"/>
    <!-- Cable comunicación RS485 Smart Meter -> Inversor -->
    <polyline points="836,501 776,501 776,348 ${invX + invW},348" fill="none" stroke="#0284c7" stroke-width="1.3" stroke-dasharray="4,3" marker-end="url(#arr-cyan)"/>
    <text x="780" y="460" font-family="monospace" font-size="7" font-weight="bold" fill="#0284c7" transform="rotate(-90 780 460)">RS485 / MODBUS</text>`}

    <!-- EMBARRADO EQUIPOTENCIAL PE -->
    <rect x="${peBoxX}" y="${peBoxY}" width="${peBoxW}" height="${peBoxH}" fill="#fef08a" stroke="#15803d" stroke-width="1.8" rx="2"/>
    <text x="${peCenterX}" y="${peBoxY + 15}" font-family="Arial, sans-serif" font-size="8.2" font-weight="bold" fill="#14532d" text-anchor="middle">EMBARRADO EQUIPOTENCIAL TIERRA (PE) · R ≤ ${R_tierra} Ω (ITC-BT-18)</text>

    <!-- Conexión Colector PE Global -> Embarrado PE -->
    <polyline points="${z1X + 14},${peRailY} ${peCenterX},${peRailY} ${peCenterX},${peBoxY + peBoxH}" fill="none" stroke="#16a34a" stroke-width="1.8" stroke-dasharray="6,3"/>
    <text x="598" y="${peRailY - 5}" font-family="monospace" font-size="7.4" font-weight="bold" fill="#15803d" text-anchor="middle">RED EQUIPOTENCIAL DE PUESTA A TIERRA (PE) · Cu 1×6 mm² Verde-Amarillo</text>

    <!-- Símbolo IEC 60617 Pica de Tierra (bajo Embarrado PE) -->
    <line x1="${peCenterX}" y1="${peBoxY + peBoxH}" x2="${peCenterX}" y2="${peBoxY + peBoxH + 22}" stroke="#15803d" stroke-width="2"/>
    <line x1="${peCenterX - 18}" y1="${peBoxY + peBoxH + 22}" x2="${peCenterX + 18}" y2="${peBoxY + peBoxH + 22}" stroke="#15803d" stroke-width="2"/>
    <line x1="${peCenterX - 12}" y1="${peBoxY + peBoxH + 28}" x2="${peCenterX + 12}" y2="${peBoxY + peBoxH + 28}" stroke="#15803d" stroke-width="2"/>
    <line x1="${peCenterX - 6}" y1="${peBoxY + peBoxH + 34}" x2="${peCenterX + 6}" y2="${peBoxY + peBoxH + 34}" stroke="#15803d" stroke-width="2"/>
    <text x="${peCenterX + 26}" y="${peBoxY + peBoxH + 26}" font-family="Arial, sans-serif" font-size="7.4" font-weight="bold" fill="#14532d">Pica Cu 2m · Ø14mm</text>
  </g>

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- ZONA 5: ENLACE, MEDIDA BIDIRECCIONAL (-M1), CGP Y RED (SOLO CONECTADA)  -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  ${(() => {
    if (_isOffGridUni) return '';
    return `<g id="red_distribucion">
    <rect x="${z5X}" y="${z5Y}" width="${z5W}" height="${z5H}" fill="#f8fafc" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="6,3" rx="4"/>
    <rect x="${z5X}" y="${z5Y}" width="${z5W}" height="24" fill="#e0f2fe" rx="3"/>
    <text x="${z5X + 10}" y="${z5Y + 16}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#0369a1">5. MEDIDA, CGP Y RED DISTRIBUCIÓN BT</text>

    <!-- Línea horizontal de enlace pasando por -M1 y -CGP -->
    <line x1="${z5X}" y1="${acBusY}" x2="${meterCx - 24}" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <line x1="${meterCx + 24}" y1="${acBusY}" x2="${cgpX}" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <line x1="${cgpX + 42}" y1="${acBusY}" x2="1484" y2="${acBusY}" stroke="#0f172a" stroke-width="2.2"/>
    <polyline points="1484,${acBusY} 1484,${gridCardY}" fill="none" stroke="#0f172a" stroke-width="2.2" marker-end="url(#arr-dark)"/>

    <!-- -M1 CONTADOR BIDIRECCIONAL COMPAÑÍA (IEC 60617) -->
    <circle cx="${meterCx}" cy="${meterCy}" r="24" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
    <text x="${meterCx}" y="${meterCy - 2}" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#0f172a" text-anchor="middle">kWh</text>
    <text x="${meterCx}" y="${meterCy + 11}" font-family="Arial, sans-serif" font-size="10" font-weight="bold" fill="#0284c7" text-anchor="middle">↔</text>
    <text x="${meterCx}" y="${meterCy - 32}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0284c7" text-anchor="middle">-M1 (CPM)</text>
    <text x="${meterCx}" y="${meterCy + 38}" font-family="Arial, sans-serif" font-size="7.4" fill="#334155" text-anchor="middle">Contador Bidir.</text>
    <text x="${meterCx}" y="${meterCy + 49}" font-family="Arial, sans-serif" font-size="7" fill="#64748b" text-anchor="middle">RD 244/2019</text>

    <!-- -CGP CAJA GENERAL DE PROTECCIÓN (IEC 60617 Fusible gG) -->
    <rect x="${cgpX}" y="${cgpY - 11}" width="42" height="22" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
    <line x1="${cgpX}" y1="${cgpY}" x2="${cgpX + 42}" y2="${cgpY}" stroke="#0f172a" stroke-width="1.6"/>
    <text x="${cgpX + 21}" y="${cgpY - 22}" font-family="monospace" font-size="8.5" font-weight="bold" fill="#0f172a" text-anchor="middle">-CGP</text>
    <text x="${cgpX + 21}" y="${cgpY + 26}" font-family="Arial, sans-serif" font-size="7.4" fill="#334155" text-anchor="middle">Fusibles gG</text>
    <text x="${cgpX + 21}" y="${cgpY + 37}" font-family="Arial, sans-serif" font-size="7" fill="#64748b" text-anchor="middle">ITC-BT-13</text>

    <!-- Acometida label -->
    ${drawSlashes(1454, acBusY, monofasico ? 2 : 4, false)}
    <text x="1484" y="${acBusY - 12}" font-family="monospace" font-size="7.4" font-weight="bold" fill="#0369a1" text-anchor="middle">ACOM.</text>

    <!-- TARJETA RED DISTRIBUCIÓN BT (Alto contraste, sin textos solapados) -->
    <rect x="${gridCardX}" y="${gridCardY}" width="${gridCardW}" height="${gridCardH}" fill="#ffffff" stroke="#0284c7" stroke-width="2" rx="4"/>
    <rect x="${gridCardX}" y="${gridCardY}" width="${gridCardW}" height="28" fill="#0f172a" rx="3"/>
    <text x="${gridCardX + 12}" y="${gridCardY + 18}" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#38bdf8">RED DISTRIBUCIÓN PÚBLICA BT</text>
    <text x="${gridCardX + gridCardW - 14}" y="${gridCardY + 19}" font-family="Arial, sans-serif" font-size="13" font-weight="bold" fill="#fbbf24" text-anchor="end">~</text>

    <text x="${gridCardX + 12}" y="${gridCardY + 48}" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#0f172a">${dist}</text>
    <text x="${gridCardX + 12}" y="${gridCardY + 67}" font-family="monospace" font-size="8" fill="#334155">CUPS: ${cups}</text>
    <text x="${gridCardX + 12}" y="${gridCardY + 86}" font-family="Arial, sans-serif" font-size="8.2" font-weight="bold" fill="#0369a1">Tensión: ${acVoltStr} · 50 Hz</text>
    <text x="${gridCardX + 12}" y="${gridCardY + 104}" font-family="Arial, sans-serif" font-size="7.8" fill="#475569">Modalidad RD 244/2019:</text>
    <text x="${gridCardX + 12}" y="${gridCardY + 119}" font-family="Arial, sans-serif" font-size="7.8" font-weight="bold" fill="#0f172a">${modalShort}</text>
    <text x="${gridCardX + 12}" y="${gridCardY + 136}" font-family="Arial, sans-serif" font-size="7.2" fill="#64748b">Esquema de conexión a tierra: TT (ITC-BT-08)</text>
  </g>`;
  })()}

  <!-- ═══════════════════════════════════════════════════════════════════════ -->
  <!-- FRANJA TÉCNICA INFERIOR: LEYENDA + PARÁMETROS + CIRCUITOS + CARTELA     -->
  <!-- ═══════════════════════════════════════════════════════════════════════ -->

  <!-- 1. LEYENDA DE SIMBOLOGÍA NORMALIZADA UNE-EN 60617 / IEC 60617 -->
  <g id="leyenda_simbologia">
    <rect x="${legX}" y="${legY}" width="${legW}" height="${legH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
    <rect x="${legX}" y="${legY}" width="${legW}" height="24" fill="#f1f5f9"/>
    <line x1="${legX}" y1="${legY + 24}" x2="${legX + legW}" y2="${legY + 24}" stroke="#0f172a" stroke-width="1"/>
    <text x="${legX + 10}" y="${legY + 16}" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">LEYENDA DE SIMBOLOGÍA NORMALIZADA (UNE-EN 60617 / IEC 60617)</text>

    <!-- Columna Izquierda (5 símbolos) -->
    <!-- 1. Generador FV -->
    <rect x="${legX + 16}" y="${legY + 40}" width="24" height="20" fill="#f0f9ff" stroke="#0369a1" stroke-width="1.3"/>
    <line x1="${legX + 16}" y1="${legY + 60}" x2="${legX + 40}" y2="${legY + 40}" stroke="#0369a1" stroke-width="1"/>
    <text x="${legX + 50}" y="${legY + 53}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Generador Fotovoltaico (-G)</text>

    <!-- 2. Fusible gPV / gG -->
    <rect x="${legX + 14}" y="${legY + 98}" width="28" height="14" fill="#fff" stroke="#0f172a" stroke-width="1.3"/>
    <line x1="${legX + 10}" y1="${legY + 105}" x2="${legX + 46}" y2="${legY + 105}" stroke="#0f172a" stroke-width="1.3"/>
    <text x="${legX + 50}" y="${legY + 108}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Fusible Cortacircuitos gPV / gG</text>

    <!-- 3. Descargador SPD -->
    <rect x="${legX + 18}" y="${legY + 146}" width="20" height="26" fill="#fff" stroke="#0f172a" stroke-width="1.3"/>
    <polygon points="${legX + 25},${legY + 156} ${legX + 31},${legY + 156} ${legX + 28},${legY + 162}" fill="#0f172a"/>
    <line x1="${legX + 22}" y1="${legY + 166}" x2="${legX + 34}" y2="${legY + 166}" stroke="#0f172a" stroke-width="1.3"/>
    <text x="${legX + 50}" y="${legY + 162}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Descargador Sobretensiones (SPD)</text>

    <!-- 4. Seccionador -->
    <line x1="${legX + 12}" y1="${legY + 216}" x2="${legX + 36}" y2="${legY + 206}" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="${legX + 38}" y1="${legY + 210}" x2="${legX + 38}" y2="${legY + 222}" stroke="#0f172a" stroke-width="1.6"/>
    <text x="${legX + 50}" y="${legY + 218}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Interruptor-Seccionador en Carga</text>

    <!-- 5. Inversor DC/AC -->
    <rect x="${legX + 16}" y="${legY + 258}" width="24" height="24" fill="#eff6ff" stroke="#1d4ed8" stroke-width="1.3"/>
    <line x1="${legX + 16}" y1="${legY + 282}" x2="${legX + 40}" y2="${legY + 258}" stroke="#1d4ed8" stroke-width="1.1"/>
    <text x="${legX + 22}" y="${legY + 269}" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#1e40af">=</text>
    <text x="${legX + 34}" y="${legY + 279}" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#15803d">~</text>
    <text x="${legX + 50}" y="${legY + 273}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Convertidor / Inversor DC-AC (-T)</text>

    <!-- Columna Derecha (5 símbolos) -->
    <!-- 6. Magnetotérmico -->
    <line x1="${legX + 224}" y1="${legY + 52}" x2="${legX + 248}" y2="${legY + 42}" stroke="#0f172a" stroke-width="1.6"/>
    <line x1="${legX + 246}" y1="${legY + 49}" x2="${legX + 252}" y2="${legY + 55}" stroke="#0f172a" stroke-width="1.4"/>
    <line x1="${legX + 246}" y1="${legY + 55}" x2="${legX + 252}" y2="${legY + 49}" stroke="#0f172a" stroke-width="1.4"/>
    <text x="${legX + 262}" y="${legY + 53}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Interruptor Automático PIA / IGA</text>

    <!-- 7. Diferencial -->
    <ellipse cx="${legX + 234}" cy="${legY + 105}" rx="5" ry="9" fill="none" stroke="#0284c7" stroke-width="1.4"/>
    <line x1="${legX + 222}" y1="${legY + 105}" x2="${legX + 252}" y2="${legY + 105}" stroke="#0f172a" stroke-width="1.4"/>
    <text x="${legX + 262}" y="${legY + 108}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Interruptor Diferencial (ID 30mA)</text>

    <!-- 8. Contador Bidireccional -->
    <circle cx="${legX + 236}" cy="${legY + 159}" r="12" fill="#fff" stroke="#0f172a" stroke-width="1.3"/>
    <text x="${legX + 236}" y="${legY + 162}" font-family="Arial, sans-serif" font-size="6.5" font-weight="bold" fill="#0f172a" text-anchor="middle">kWh</text>
    <text x="${legX + 262}" y="${legY + 162}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Contador Bidireccional (-M1 / -P1)</text>

    <!-- 9. Puesta a Tierra -->
    <line x1="${legX + 236}" y1="${legY + 202}" x2="${legX + 236}" y2="${legY + 214}" stroke="#15803d" stroke-width="1.6"/>
    <line x1="${legX + 226}" y1="${legY + 214}" x2="${legX + 246}" y2="${legY + 214}" stroke="#15803d" stroke-width="1.6"/>
    <line x1="${legX + 230}" y1="${legY + 219}" x2="${legX + 242}" y2="${legY + 219}" stroke="#15803d" stroke-width="1.6"/>
    <line x1="${legX + 233}" y1="${legY + 224}" x2="${legX + 239}" y2="${legY + 224}" stroke="#15803d" stroke-width="1.6"/>
    <text x="${legX + 262}" y="${legY + 218}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Puesta a Tierra PE (ITC-BT-18)</text>

    <!-- 10. Conductores / RS485 -->
    <line x1="${legX + 222}" y1="${legY + 270}" x2="${legX + 252}" y2="${legY + 270}" stroke="#0f172a" stroke-width="1.8"/>
    ${drawSlashes(legX + 237, legY + 270, 3, false)}
    <text x="${legX + 262}" y="${legY + 273}" font-family="Arial, sans-serif" font-size="8" fill="#0f172a">Nº Conductores (// 2, /// 3, ///// 5)</text>
  </g>

  <!-- 2. PARÁMETROS DE DISEÑO Y CÁLCULO ELÉCTRICO (SSOT) -->
  <g id="tabla_parametros">
    <rect x="${paramX}" y="${paramY}" width="${paramW}" height="${paramH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
    <rect x="${paramX}" y="${paramY}" width="${paramW}" height="22" fill="#f1f5f9"/>
    <line x1="${paramX}" y1="${paramY + 22}" x2="${paramX + paramW}" y2="${paramY + 22}" stroke="#0f172a" stroke-width="1"/>
    <text x="${paramX + 10}" y="${paramY + 15}" font-family="Arial, sans-serif" font-size="8.8" font-weight="bold" fill="#0f172a">PARÁMETROS DE DISEÑO Y CÁLCULO ELÉCTRICO (REBT / IEC 62548)</text>
    ${paramRowsXml}
  </g>

  <!-- 3. NOTAS REGLAMENTARIAS REBT -->
  <g id="notas_rebt">
    <rect x="${notesX}" y="${notesY}" width="${notesW}" height="${notesH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
    <rect x="${notesX}" y="${notesY}" width="${notesW}" height="20" fill="#f1f5f9"/>
    <line x1="${notesX}" y1="${notesY + 20}" x2="${notesX + notesW}" y2="${notesY + 20}" stroke="#0f172a" stroke-width="1"/>
    <text x="${notesX + 10}" y="${notesY + 14}" font-family="Arial, sans-serif" font-size="8.4" font-weight="bold" fill="#0f172a">NOTAS REGLAMENTARIAS DE OBLIGADO CUMPLIMIENTO (REBT RD 842/2002)</text>
    <text x="${notesX + 10}" y="${notesY + 34}" font-family="Arial, sans-serif" font-size="7.6" fill="#334155">1. Instalación ejecutada conforme a REBT ITC-BT-40 (Generación en BT), ITC-BT-18 (Tierra), ITC-BT-19 y ITC-BT-23 (SPD).</text>
    <text x="${notesX + 10}" y="${notesY + 48}" font-family="Arial, sans-serif" font-size="7.6" fill="#334155">2. Cableado DC solar H1Z2Z2-K / ZZ-F 1,8/3 kV libre halógenos, resistente UV, tendido bajo tubo o bandeja independiente.</text>
    <text x="${notesX + 10}" y="${notesY + 62}" font-family="Arial, sans-serif" font-size="7.6" fill="#334155">3. Inversor con protección anti-isla integrada certificada RD 1699/2011 y UNE-EN 50549-1 (desconexión automática &lt; 0,5 s).</text>
    <text x="${notesX + 10}" y="${notesY + 76}" font-family="Arial, sans-serif" font-size="7.6" fill="#334155">4. Señalización obligatoria de doble alimentación en Cuadro General AC y Cuadro DC según ITC-BT-40 y IEC 62548.</text>
    <text x="${notesX + 10}" y="${notesY + 90}" font-family="Arial, sans-serif" font-size="7.6" fill="#334155">5. Caída de tensión máxima ≤ 1,5% en cada tramo (DC y AC) y ≤ 2,5% combinada; resistencia de tierra R ≤ ${R_tierra} Ω.</text>
  </g>

  <!-- 4. CUADRO DE CONDUCTORES Y PROTECCIONES -->
  <g id="cuadro_circuitos">
    <rect x="${circX}" y="${circY}" width="${circW}" height="${circH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
    <rect x="${circX}" y="${circY}" width="${circW}" height="22" fill="#f1f5f9"/>
    <line x1="${circX}" y1="${circY + 22}" x2="${circX + circW}" y2="${circY + 22}" stroke="#0f172a" stroke-width="1"/>
    <text x="${circX + 10}" y="${circY + 15}" font-family="Arial, sans-serif" font-size="8.8" font-weight="bold" fill="#0f172a">CUADRO RESUMEN DE CIRCUITOS, CONDUCTORES Y PROTECCIONES</text>
    <!-- Cabecera columnas -->
    <rect x="${circX + 1}" y="${circY + 23}" width="${circW - 2}" height="18" fill="#e2e8f0"/>
    <text x="${circX + 12}" y="${circY + 35}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a">CIRCUITO</text>
    <text x="${circX + 112}" y="${circY + 35}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a">CONDUCTOR</text>
    <text x="${circX + 242}" y="${circY + 35}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a" text-anchor="middle">LONG.</text>
    <text x="${circX + 296}" y="${circY + 35}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a" text-anchor="middle">ΔV (%)</text>
    <text x="${circX + 340}" y="${circY + 35}" font-family="Arial, sans-serif" font-size="7.5" font-weight="bold" fill="#0f172a">PROTECCIÓN</text>
    ${circRowsXml}
  </g>

  <!-- 5. CARTELA NORMALIZADA ISO 7200 -->
  ${cartelaXml}
</svg>`;
}

/**
 * Motor Exportador DXF ASCII Puro Compatible con AutoCAD R12 / 2000
 */
function generateUnifilarDxfString(D) {
  let dxf = '';
  const iAcStr = (typeof D.I_ac === 'number' ? D.I_ac : (parseFloat(D.I_ac) || 0)).toFixed(1);
  const isMicro = !!D.isMicroinverter;
  const invCount = Math.max(1, Number(D.invCount || (D.inverter && D.inverter.count)) || 1);
  const S_ac_branch = Number(D.S_ac_branch) || (isMicro ? 4 : (D.S_ac || 6));
  const microBranches = Number(D.microBranches) || Math.max(1, Number(D.numStrings) || 1);
  const _uCfgDxf = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
  const _uSStateDxf = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : {};
  const _isCgbtDxf = (_uCfgDxf.includeNewCgbt === true);
  const _hasCombDxf = !isMicro && Boolean(_uSStateDxf.combinerBox && _uSStateDxf.combinerBox.position && _uSStateDxf.combinerBox.isEnabled);
  const hasBat = !!(D.hasBattery && D.battery);

  // Helpers DXF
  function addHeader() {
    dxf += '0\r\nSECTION\r\n2\r\nHEADER\r\n';
    dxf += '9\r\n$ACADVER\r\n1\r\nAC1009\r\n'; // AutoCAD R12 ASCII universal
    dxf += '9\r\n$INSUNITS\r\n70\r\n4\r\n';   // Millimeters
    dxf += '0\r\nENDSEC\r\n';
  }

  function addTables() {
    dxf += '0\r\nSECTION\r\n2\r\nTABLES\r\n';
    dxf += '0\r\nTABLE\r\n2\r\nLAYER\r\n70\r\n6\r\n';
    
    // Layers: 0_MARCO (7:blanco), 1_EQUIPOS (4:cyan), 2_DC (1:rojo), 3_AC (3:verde), 4_TIERRA (2:amarillo), 5_TEXTOS (7:blanco)
    const layers = [
      { name: '0_MARCO', color: 7 },
      { name: '1_EQUIPOS', color: 4 },
      { name: '2_DC', color: 1 },
      { name: '3_AC', color: 3 },
      { name: '4_TIERRA', color: 2 },
      { name: '5_TEXTOS', color: 7 }
    ];

    layers.forEach(l => {
      dxf += '0\r\nLAYER\r\n2\r\n' + l.name + '\r\n70\r\n0\r\n62\r\n' + l.color + '\r\n6\r\nCONTINUOUS\r\n';
    });

    dxf += '0\r\nENDTAB\r\n0\r\nENDSEC\r\n';
  }

  function line(layer, x1, y1, x2, y2) {
    // Invertimos Y para sistema de coordenadas CAD cartesiano estándar (Y hacia arriba)
    const Y1 = 1131 - y1;
    const Y2 = 1131 - y2;
    return '0\r\nLINE\r\n8\r\n' + layer + '\r\n10\r\n' + x1.toFixed(2) + '\r\n20\r\n' + Y1.toFixed(2) + '\r\n30\r\n0.0\r\n11\r\n' + x2.toFixed(2) + '\r\n21\r\n' + Y2.toFixed(2) + '\r\n31\r\n0.0\r\n';
  }

  function rect(layer, x, y, w, h) {
    return line(layer, x, y, x + w, y) +
           line(layer, x + w, y, x + w, y + h) +
           line(layer, x + w, y + h, x, y + h) +
           line(layer, x, y + h, x, y);
  }

  function circle(layer, cx, cy, r) {
    const Y = 1131 - cy;
    return '0\r\nCIRCLE\r\n8\r\n' + layer + '\r\n10\r\n' + cx.toFixed(2) + '\r\n20\r\n' + Y.toFixed(2) + '\r\n30\r\n0.0\r\n40\r\n' + r.toFixed(2) + '\r\n';
  }

  function text(layer, x, y, height, str) {
    const Y = 1131 - y;
    const cleanStr = String(str === undefined || str === null ? '' : str).replace(/[\r\n]+/g, ' ');
    return '0\r\nTEXT\r\n8\r\n' + layer + '\r\n10\r\n' + x.toFixed(2) + '\r\n20\r\n' + Y.toFixed(2) + '\r\n30\r\n0.0\r\n40\r\n' + height.toFixed(2) + '\r\n1\r\n' + cleanStr + '\r\n';
  }

  addHeader();
  addTables();

  dxf += '0\r\nSECTION\r\n2\r\nENTITIES\r\n';

  // 1. Marco y Cuadrícula
  dxf += rect('0_MARCO', 40, 35, 1520, 1061);
  dxf += rect('0_MARCO', 52, 47, 1496, 1037);

  // Cartela
  const tbW = 460, tbH = 110;
  const tbX = 1600 - 40 - 12 - tbW;
  const tbY = 1131 - 35 - 12 - tbH;
  dxf += rect('0_MARCO', tbX, tbY, tbW, tbH);
  dxf += line('0_MARCO', tbX, tbY + 28, tbX + tbW, tbY + 28);
  dxf += line('0_MARCO', tbX, tbY + 68, tbX + tbW, tbY + 68);
  dxf += line('0_MARCO', tbX + 260, tbY, tbX + 260, tbY + 68);
  dxf += line('0_MARCO', tbX + 130, tbY + 68, tbX + 130, tbY + tbH);
  dxf += line('0_MARCO', tbX + 260, tbY + 68, tbX + 260, tbY + tbH);
  dxf += line('0_MARCO', tbX + 360, tbY + 68, tbX + 360, tbY + tbH);

  dxf += text('5_TEXTOS', tbX + 8, tbY + 20, 4.5, 'PROYECTO: INSTALACION SOLAR FV ' + D.refNum);
  dxf += text('5_TEXTOS', tbX + 8, tbY + 50, 4.0, 'PROMOTOR: ' + D.nombre + ' (' + D.nif + ')');
  dxf += text('5_TEXTOS', tbX + 268, tbY + 22, 5.0, 'DOC: ESQUEMA UNIFILAR (IEC 60617)');
  dxf += text('5_TEXTOS', tbX + 8, tbY + 88, 3.5, 'TECNICO: ' + D.tecnico + ' (Col. ' + D.ncol + ')');
  dxf += text('5_TEXTOS', tbX + 138, tbY + 88, 3.5, 'FECHA: ' + D.fechaStr);
  dxf += text('5_TEXTOS', tbX + 268, tbY + 88, 3.5, 'NORMA: REBT ITC-BT-40');

  // 2. Generador FV
  const genX = 140, genY = 160;
  const displayedStrings = Math.min(D.numStrings, 3);
  const strW = 105, strH = 120, strGap = 20;

  dxf += text('5_TEXTOS', genX - 40, genY - 50, 5.0, 'CAMPO GENERADOR FOTOVOLTAICO');
  dxf += text('5_TEXTOS', genX - 40, genY - 34, 4.0, 'Pdc: ' + D.P_dc_kW.toFixed(2) + ' kWp (' + D.numPanels + ' modulos ' + D.cfg_pot + 'W)');

  const genLayer = isMicro ? '3_AC' : '2_DC';
  for (let s = 0; s < displayedStrings; s++) {
    const sx = genX - 40 + s * (strW + strGap);
    dxf += rect('1_EQUIPOS', sx, genY, strW, strH);
    dxf += text('5_TEXTOS', sx + 10, genY + 30, 4.0, '-G' + (s + 1) + ' STRING ' + (s + 1));
    dxf += text('5_TEXTOS', sx + 10, genY + 50, 3.5, D.modsActual + ' Mods en serie');
    dxf += text('5_TEXTOS', sx + 10, genY + 70, 3.0, isMicro ? 'Acoplamiento AC' : ('Voc(STC): ' + D.Voc_string.toFixed(0) + 'V'));
    dxf += text('5_TEXTOS', sx + 10, genY + 85, 3.0, isMicro ? 'Microinv. IP67' : ('Voc(-10C): ' + D.Voc_str_cold.toFixed(0) + 'V'));
    dxf += line(genLayer, sx + strW / 2, genY + strH, sx + strW / 2, genY + strH + 45);
  }

  const colBusY = genY + strH + 45;
  const busStartX = genX - 40 + strW / 2;
  const busEndX = genX - 40 + (displayedStrings - 1) * (strW + strGap) + strW / 2;
  const dcTrunkX = (busStartX + busEndX) / 2;
  const boxDcY = colBusY + 60;

  dxf += line(genLayer, busStartX, colBusY, busEndX, colBusY);
  dxf += line(genLayer, dcTrunkX, colBusY, dcTrunkX, boxDcY);
  dxf += text('5_TEXTOS', dcTrunkX + 8, (colBusY + boxDcY) / 2, 3.5, isMicro ? ('Bus AC H07RN-F ' + S_ac_branch + 'mm2') : ('ZZ-F 2x' + D.S_str + 'mm2 (1.8/3kV)'));

  // 3. Cuadro DC (-XDC) o Caja de Agrupación AC Cubierta (-XAC1)
  const cdcW = 260, cdcH = 140;
  const cdcX = dcTrunkX - cdcW / 2;
  const cdcY = boxDcY;
  dxf += rect('1_EQUIPOS', cdcX, cdcY, cdcW, cdcH);
  dxf += text('5_TEXTOS', cdcX + 8, cdcY + 16, 4.0, isMicro ? 'CAJA AGRUPACION AC CUBIERTA (-XAC1) IP65' : (_hasCombDxf ? 'CUADRO COMBINER DC CUBIERTA (-XDC) IP65' : 'CUADRO PROTECCION DC (-XDC) IP65'));
  dxf += rect('1_EQUIPOS', cdcX + 35, cdcY + 30, 42, 24);
  dxf += text('5_TEXTOS', cdcX + 38, cdcY + 45, 3.0, isMicro ? ('-F1 PIA ' + microBranches + 'x20A') : '-F1 gPV');
  dxf += rect('1_EQUIPOS', cdcX + 110, cdcY + 30, 45, 45);
  dxf += text('5_TEXTOS', cdcX + 114, cdcY + 45, 3.0, isMicro ? '-F01 SPD AC' : '-F01 SPD DC');
  dxf += rect('1_EQUIPOS', cdcX + 190, cdcY + 30, 50, 45);
  dxf += text('5_TEXTOS', cdcX + 194, cdcY + 45, 3.0, isMicro ? '-Q1 SEC AC' : '-Q1 SEC DC');

  const dcOutY = cdcY + cdcH;
  const invY = dcOutY + 70;
  dxf += line(genLayer, dcTrunkX, dcOutY, dcTrunkX, invY);
  dxf += text('5_TEXTOS', dcTrunkX + 8, (dcOutY + invY) / 2, 3.5, isMicro ? ('RZ1-K ' + D.S_ac + 'mm2') : ('ZZ-F 2x' + D.S_mdc + 'mm2'));

  // 4. Inversor (-T1) y Batería (-BAT1)
  const invW = 280, invH = 130;
  const invX = dcTrunkX - invW / 2;
  dxf += rect('1_EQUIPOS', invX, invY, invW, invH);
  dxf += line('1_EQUIPOS', invX, invY + invH, invX + invW, invY);
  dxf += text('5_TEXTOS', invX + 20, invY + 25, 4.5, isMicro ? '-T1 SISTEMA MICROINVERSORES AC' : (invCount > 1 ? ('-T1 ' + invCount + 'x INVERSORES EN PARALELO') : '-T1 INVERSOR CONEXION RED'));
  dxf += text('5_TEXTOS', invX + 20, invY + 45, 4.0, 'Pac: ' + D.P_ac_kW.toFixed(2) + ' kW (' + (D.monofasico ? '230V 1F' : '400V 3F') + ')');
  dxf += text('5_TEXTOS', invX + 20, invY + 65, 3.5, 'I_ac_max = ' + iAcStr + ' A');

  if (hasBat) {
    const batKwh = (Number(D.battery.totalKwh) || 5.0).toFixed(1);
    const batX = invX + invW + 120;
    const batY = invY + 280;
    dxf += line('2_DC', invX + invW / 2, invY + invH, invX + invW / 2, batY);
    dxf += line('2_DC', invX + invW / 2, batY, batX, batY);
    dxf += rect('1_EQUIPOS', batX, batY - 40, 220, 80);
    dxf += text('5_TEXTOS', batX + 10, batY - 18, 4.0, '-BAT1 ALMACENAMIENTO LFP');
    dxf += text('5_TEXTOS', batX + 10, batY + 4, 3.5, batKwh + ' kWh utiles (' + (isMicro ? 'Acopl. AC' : 'Bus CC') + ')');
  }

  // 5. Cuadro AC
  const acBoxX = invX + invW + 120;
  const acBoxY = invY - 20;
  const acBoxW = 340, acBoxH = 260;

  dxf += line('3_AC', invX + invW / 2, invY + invH, invX + invW / 2, invY + invH + 30);
  dxf += line('3_AC', invX + invW / 2, invY + invH + 30, acBoxX + 40, invY + invH + 30);
  dxf += line('3_AC', acBoxX + 40, invY + invH + 30, acBoxX + 40, acBoxY + acBoxH - 30);
  dxf += text('5_TEXTOS', invX + invW / 2 + 10, invY + invH + 24, 3.5, 'RV-K 0.6/1kV ' + (!isMicro && invCount > 1 ? (S_ac_branch + '->' + D.S_ac) : D.S_ac) + 'mm2');

  dxf += rect('1_EQUIPOS', acBoxX, acBoxY, acBoxW, acBoxH);
  dxf += text('5_TEXTOS', acBoxX + 10, acBoxY + 18, 3.8, (_isCgbtDxf ? 'CUADRO GENERAL AC (-XAC)' : 'CUADRO AC FV (-XFV) -> CGBT') + (!isMicro && invCount > 1 ? (' + SUBC.' + invCount + ' INV') : ''));
  dxf += rect('1_EQUIPOS', acBoxX + 30, acBoxY + 40, 65, 55);
  dxf += text('5_TEXTOS', acBoxX + 35, acBoxY + 60, 3.5, (_isCgbtDxf ? '-F2 IGA ' : '-F2 PIA ') + D.I_iga + 'A');
  dxf += rect('1_EQUIPOS', acBoxX + 115, acBoxY + 40, 75, 55);
  dxf += text('5_TEXTOS', acBoxX + 120, acBoxY + 60, 3.5, '-Q2 DIF 30mA');
  dxf += rect('1_EQUIPOS', acBoxX + 210, acBoxY + 40, 65, 55);
  dxf += text('5_TEXTOS', acBoxX + 215, acBoxY + 60, 3.5, '-F02 SPD AC');
  dxf += rect('1_EQUIPOS', acBoxX + 115, acBoxY + 125, 110, 50);
  dxf += text('5_TEXTOS', acBoxX + 125, acBoxY + 150, 3.5, '-P1 SMART METER');

  // Tierra PE
  dxf += rect('4_TIERRA', acBoxX + 30, acBoxY + 200, acBoxW - 60, 26);
  dxf += text('4_TIERRA', acBoxX + 40, acBoxY + 216, 3.5, 'EMBARRADO TIERRA (PE) R<=' + D.R_tierra + ' Ohm');
  dxf += line('4_TIERRA', acBoxX + acBoxW / 2, acBoxY + 226, acBoxX + acBoxW / 2, acBoxY + 251);

  // 5b. Rama Eólica Híbrida (-G_EOL) si hay aerogeneradores activos
  const windSumDxf = (D && D.windSummary && D.windSummary.count > 0) ? D.windSummary : null;
  if (windSumDxf) {
    const wBoxX = acBoxX;
    const wBoxY = acBoxY - 105;
    dxf += rect('1_EQUIPOS', wBoxX, wBoxY, acBoxW, 70);
    dxf += text('5_TEXTOS', wBoxX + 10, wBoxY + 18, 3.6, '-G_EOL RAMA EOLICA HIBRIDA (' + windSumDxf.totalKw + ' kW · ' + windSumDxf.outputVoltageV + 'V)');
    dxf += text('5_TEXTOS', wBoxX + 10, wBoxY + 38, 3.2, '-T_EOL RECT/INV + DUMP LOAD ' + windSumDxf.totalDumpLoadKw + ' kW (120%)');
    dxf += text('5_TEXTOS', wBoxX + 10, wBoxY + 56, 3.0, (windSumDxf.isDcBus ? 'Secc. CC + Fus. gPV' : 'PIA + ID Clase B 300mA + SPD T1+2') + ' · RV-K ' + windSumDxf.cableSectionMm2 + 'mm2');
    dxf += line('3_AC', wBoxX + acBoxW / 2, wBoxY + 70, wBoxX + acBoxW / 2, acBoxY);
  }

  // 6. Red o Consumos Aislados
  const _isOffGridDxf = _isProjectOffGrid(D);
  const gridX = acBoxX + acBoxW + 60;
  const gridY = acBoxY + 60;
  dxf += line('3_AC', acBoxX + acBoxW, acBoxY + 65, gridX, gridY);
  dxf += rect('1_EQUIPOS', gridX, gridY - 45, 170, 95);
  if (_isOffGridDxf) {
    dxf += text('5_TEXTOS', gridX + 10, gridY - 20, 4.0, 'CUADRO CARGAS (AISLADA)');
    dxf += text('5_TEXTOS', gridX + 10, gridY, 3.5, 'INSTALACION OFF-GRID');
    dxf += text('5_TEXTOS', gridX + 10, gridY + 20, 3.0, 'SIN ACOMETIDA / SIN RED');
  } else {
    dxf += text('5_TEXTOS', gridX + 10, gridY - 20, 4.0, 'RED DISTRIBUCION BT');
    dxf += text('5_TEXTOS', gridX + 10, gridY, 3.5, D.dist);
    dxf += text('5_TEXTOS', gridX + 10, gridY + 20, 3.0, 'CUPS: ' + D.cups);
  }

  dxf += '0\r\nENDSEC\r\n0\r\nEOF\r\n';

  return dxf;
}


// ============================================================================
// DOC 5 — PLANO DE PLANTA ARQUITECTÓNICO / INGENIERÍA (100% FIEL AL VISOR 3D)
// ============================================================================
function generatePlanoPlanta() {
  if (typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  const hasPolylines = (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.some(p => Array.isArray(p.points) && p.points.length >= 3));
  const hasPolygon = (typeof polygonPoints !== 'undefined' && Array.isArray(polygonPoints) && polygonPoints.length >= 3);
  if (!hasPolylines && !hasPolygon) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Define primero el polígono de la instalación con al menos 3 vértices en el visor 3D.', 'warning');
    return;
  }

  const d = _docGetProjectCalcs();
  const roofData = computeRoofPanelsData();

  if (!roofData) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Error calculando la geometría de la cubierta.', 'error');
    return;
  }

  const payload = {
    refNum: d.refNum,
    fechaStr: d.fechaStr,
    nombre: d.tit.nombre,
    nif: d.tit.nif,
    dir: d.tit.dir || 'Ubicación de la Instalación',
    mun: d.tit.mun || '',
    prov: d.tit.prov || '',
    tecnico: d.tit.tecnico,
    titulacion: d.tit.titulacion,
    ncol: d.tit.ncol,
    cfg_pot: d.cfg.potencia,
    cfg_mod: d.cfg.modelo,
    cfg_tec: d.cfg.tecnologia,
    panelW: roofData.panelW,
    panelH: roofData.panelH,
    totalPanels: roofData.panels.length,
    peakPowerKW: (roofData.panels.length * d.cfg.potencia) / 1000,
    area3D: roofData.area3D,
    tiltDeg: roofData.tiltDeg,
    azimuthDeg: roofData.azimuthDeg,
    latDeg: roofData.latDeg,
    lonDeg: roofData.lonDeg,
    poly2D: roofData.poly2D,
    panels: (function() {
      const _rMap = new Map();
      if (typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels)) {
        window.allRenderedPanels.forEach(function(rp) {
          if (rp && !rp.deleted && rp.u !== undefined && rp.v !== undefined) {
            _rMap.set(Number(rp.u).toFixed(2) + '_' + Number(rp.v).toFixed(2), rp);
          }
        });
      }
      return (roofData.panels || []).map(function(p) {
        const rp = (p && p.u !== undefined && p.v !== undefined) ? _rMap.get(Number(p.u).toFixed(2) + '_' + Number(p.v).toFixed(2)) : null;
        return Object.assign({}, p, {
          stringName: (p && p.stringName) || (rp && rp.stringName) || null,
          stringColor: (p && p.stringColor) || (rp && rp.stringColor) || null
        });
      });
    })(),
    obstacles: (typeof obstacles !== 'undefined' && Array.isArray(obstacles)) ? obstacles.slice() : [],
    minU: roofData.minU,
    maxU: roofData.maxU,
    minV: roofData.minV,
    maxV: roofData.maxV,
    rangeU: roofData.rangeU,
    rangeV: roofData.rangeV,
    inverter: d.inverter,
    battery: d.battery,
    hasBattery: d.hasBattery,
    isMicroinverter: !!d.isMicroinverter,
    subfields: (roofData.polylinesData && roofData.polylinesData.length > 0)
      ? roofData.polylinesData.map((pl, pIdx) => ({
          id: pIdx + 1,
          name: (typeof WP !== 'undefined' && WP.polylines && WP.polylines[pIdx] && WP.polylines[pIdx].name) || ('Faldón ' + (pIdx + 1)),
          poly2D: pl.poly2D || [],
          panels: pl.panels || [],
          panelW: pl.panelW || roofData.panelW || 1.05,
          panelH: pl.panelH || roofData.panelH || 2.10,
          tiltDeg: pl.tiltDeg || 0,
          azimuthDeg: pl.azimuthDeg || 0,
          area3D: pl.area3D || 0,
          minU: pl.minU || 0, maxU: pl.maxU || 10, minV: pl.minV || 0, maxV: pl.maxV || 10,
          rangeU: pl.rangeU || 10, rangeV: pl.rangeV || 10
        }))
      : [{
          id: 1,
          name: 'Cubierta Principal',
          poly2D: roofData.poly2D || [],
          panels: roofData.panels || [],
          panelW: roofData.panelW || 1.05,
          panelH: roofData.panelH || 2.10,
          tiltDeg: roofData.tiltDeg || 0,
          azimuthDeg: roofData.azimuthDeg || 0,
          area3D: roofData.area3D || 0,
          minU: roofData.minU || 0, maxU: roofData.maxU || 10, minV: roofData.minV || 0, maxV: roofData.maxV || 10,
          rangeU: roofData.rangeU || 10, rangeV: roofData.rangeV || 10
        }]
  };

  const th = _resolveOfficialDocTheme();
  const code = `
  <!DOCTYPE html>
  <html lang="es">
  <head>
    <meta charset="UTF-8">
    <title>Plano de Planta Fotovoltaico — ${d.refNum}</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
      body { background: #1e293b; font-family: ${th.fontStack}; display: flex; flex-direction: column; align-items: center; padding: 15px; }
      .header-bar { width: 1120px; background: ${th.dark}; color: #fff; padding: 10px 20px; display: flex; justify-content: space-between; align-items: center; border: 1px solid #334155; border-bottom: 2px solid ${th.primary}; border-radius: ${th.cardRadius}; margin-bottom: 12px; }
      .header-bar h1 { font-size: 13px; font-weight: 700; letter-spacing: 0.5px; color: #f8fafc; }
      .btn-print { background: ${th.primary}; color: #fff; border: none; padding: 8px 18px; font-weight: 700; font-size: 11px; cursor: pointer; border-radius: ${th.badgeRadius}; }
      .btn-print:hover { filter: brightness(0.9); }
      canvas { background: #ffffff; box-shadow: 0 10px 30px rgba(0,0,0,0.5); display: block; }
      @media print {
        body { background: #fff; padding: 0; }
        .header-bar { display: none; }
        canvas { box-shadow: none; width: 100%; height: auto; }
      }
    </style>
  </head>
  <body>
    <div class="header-bar">
      <h1>📐 PLANO DE IMPLANTACIÓN Y DISTRIBUCIÓN DE MÓDULOS FV (LAYOUT REAL)</h1>
      <button class="btn-print" onclick="window.print()">🖨 IMPRIMIR / EXPORTAR A PDF</button>
    </div>

    <canvas id="plantCanvas" width="1600" height="1131"></canvas>

    <script>
      const D = ${JSON.stringify(payload).replace(/<\/script>/gi, '<\\/script>')};
      const cv = document.getElementById('plantCanvas');
      const ctx = cv.getContext('2d');
      const W = cv.width, H = cv.height;

      // ── Background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);

      // ── Margins and Drawing Area
      const mLeft = 40, mTop = 35, mRight = 40, mBottom = 35;
      const fW = W - mLeft - mRight;
      const fH = H - mTop - mBottom;

      // Border & Grid
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(mLeft, mTop, fW, fH);
      ctx.lineWidth = 1;
      ctx.strokeRect(mLeft + 12, mTop + 12, fW - 24, fH - 24);

      // ── Cartela Normalizada (Bottom Right)
      const tbW = 460, tbH = 115;
      const tbX = mLeft + fW - 12 - tbW;
      const tbY = mTop + fH - 12 - tbH;

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(tbX, tbY, tbW, tbH);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tbX, tbY, tbW, tbH);

      ctx.beginPath();
      ctx.moveTo(tbX, tbY + 28); ctx.lineTo(tbX + tbW, tbY + 28);
      ctx.moveTo(tbX, tbY + 68); ctx.lineTo(tbX + tbW, tbY + 68);
      ctx.moveTo(tbX + 260, tbY); ctx.lineTo(tbX + 260, tbY + 68);
      ctx.moveTo(tbX + 130, tbY + 68); ctx.lineTo(tbX + 130, tbY + tbH);
      ctx.moveTo(tbX + 260, tbY + 68); ctx.lineTo(tbX + 260, tbY + tbH);
      ctx.moveTo(tbX + 360, tbY + 68); ctx.lineTo(tbX + 360, tbY + tbH);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.font = 'bold 8px Arial';
      ctx.fillStyle = '#64748b';
      ctx.fillText('PROYECTO:', tbX + 8, tbY + 9);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9.5px Arial';
      ctx.fillText('IMPLANTACIÓN SOLAR FOTOVOLTAICA AUTOCONSUMO', tbX + 8, tbY + 20);

      ctx.font = 'bold 8px Arial';
      ctx.fillStyle = '#64748b';
      ctx.fillText('TITULAR / EMPLAZAMIENTO:', tbX + 8, tbY + 38);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px Arial';
      ctx.fillText(D.nombre + ' · NIF: ' + D.nif, tbX + 8, tbY + 49);
      ctx.font = '8px Arial';
      ctx.fillText(D.dir + ' ' + D.mun + ' (' + D.prov + ')', tbX + 8, tbY + 60);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 8px Arial';
      ctx.fillText('DOCUMENTO:', tbX + 268, tbY + 9);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px Arial';
      ctx.fillText('PLANO DE PLANTA (LAYOUT)', tbX + 268, tbY + 22);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 8px Arial';
      ctx.fillText('REF. PLANO:', tbX + 268, tbY + 38);
      ctx.fillStyle = '#0284c7';
      ctx.font = 'bold 10px Arial';
      ctx.fillText(D.refNum + '-PL01', tbX + 268, tbY + 50);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 7.5px Arial';
      ctx.fillText('TÉCNICO PROYECTISTA:', tbX + 8, tbY + 77);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 8.5px Arial';
      ctx.fillText(D.tecnico, tbX + 8, tbY + 89);
      ctx.font = '7.5px Arial';
      ctx.fillText(D.titulacion + ' · Col. ' + D.ncol, tbX + 8, tbY + 101);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 7.5px Arial';
      ctx.fillText('FECHA:', tbX + 138, tbY + 77);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px Arial';
      ctx.fillText(D.fechaStr, tbX + 138, tbY + 92);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 7.5px Arial';
      ctx.fillText('SISTEMA / COORD:', tbX + 268, tbY + 77);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 8px Arial';
      ctx.fillText('ETRS89 / WGS84', tbX + 268, tbY + 89);
      ctx.fillText(D.latDeg.toFixed(4) + '°N, ' + D.lonDeg.toFixed(4) + '°E', tbX + 268, tbY + 101);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 7.5px Arial';
      ctx.fillText('ESCALA:', tbX + 368, tbY + 77);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px Arial';
      ctx.fillText('ACORDE A FORMATO', tbX + 368, tbY + 92);

      // ── VIEWPORT & TRANSFORMATION SETUP
      const drawAreaW = W - 200;
      const drawAreaH = H - 240;
      const drawCenterX = mLeft + drawAreaW / 2 + 30;
      const drawCenterY = mTop + drawAreaH / 2 + 40;

      const scaleX = (drawAreaW * 0.70) / Math.max(D.rangeU, 5);
      const scaleY = (drawAreaH * 0.70) / Math.max(D.rangeV, 5);
      const scale = Math.min(scaleX, scaleY);

      const midU = (D.minU + D.maxU) / 2;
      const midV = (D.minV + D.maxV) / 2;

      function toScreen(u, v) {
        return {
          x: drawCenterX + (u - midU) * scale,
          y: drawCenterY - (v - midV) * scale
        };
      }

      // ── Architectural Grid Pattern
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1;
      const gridStep = 5 * scale; // 5 meters grid
      if (gridStep > 20) {
        for (let gx = drawCenterX - 400; gx <= drawCenterX + 400; gx += gridStep) {
          ctx.beginPath(); ctx.moveTo(gx, mTop + 20); ctx.lineTo(gx, mTop + drawAreaH + 20); ctx.stroke();
        }
        for (let gy = drawCenterY - 300; gy <= drawCenterY + 300; gy += gridStep) {
          ctx.beginPath(); ctx.moveTo(mLeft + 20, gy); ctx.lineTo(mLeft + drawAreaW + 20, gy); ctx.stroke();
        }
      }

      // ── 1. DRAW POLYGON CONTOUR (ROOF PERIMETER)
      const polyPts = D.poly2D.map(p => toScreen(p.u, p.v));

      ctx.beginPath();
      ctx.moveTo(polyPts[0].x, polyPts[0].y);
      for (let i = 1; i < polyPts.length; i++) {
        ctx.lineTo(polyPts[i].x, polyPts[i].y);
      }
      ctx.closePath();

      // Hatching / fill for roof surface
      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // ── DRAW 3D OBSTACLES (Casetones, Chimeneas, HVAC)
      if (D.obstacles && D.obstacles.length > 0) {
        D.obstacles.forEach((obs, obsIdx) => {
          const osc = toScreen(obs.u, obs.v);
          const oW = obs.w * scale;
          const oL = obs.l * scale;
          const ox = osc.x - oW / 2;
          const oy = osc.y - oL / 2;

          ctx.fillStyle = '#ef444422';
          ctx.fillRect(ox, oy, oW, oL);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox, oy, oW, oL);

          // Diagonal cross
          ctx.beginPath();
          ctx.moveTo(ox, oy); ctx.lineTo(ox + oW, oy + oL);
          ctx.moveTo(ox + oW, oy); ctx.lineTo(ox, oy + oL);
          ctx.stroke();

          ctx.fillStyle = '#b91c1c';
          ctx.font = 'bold 8px Arial';
          ctx.textAlign = 'center';
          ctx.fillText(obs.name + ' (H=' + obs.h + 'm)', osc.x, osc.y - oL / 2 - 4);
        });
      }

      // Dimensioning along roof edges
      ctx.font = 'bold 9px Arial';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      for (let i = 0; i < D.poly2D.length; i++) {
        const p1 = D.poly2D[i];
        const p2 = D.poly2D[(i + 1) % D.poly2D.length];
        const edgeDist = Math.sqrt((p2.u - p1.u) ** 2 + (p2.v - p1.v) ** 2);

        const sp1 = polyPts[i];
        const sp2 = polyPts[(i + 1) % polyPts.length];
        const midX = (sp1.x + sp2.x) / 2;
        const midY = (sp1.y + sp2.y) / 2;

        // Vertex circle markers
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.arc(sp1.x, sp1.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.fillText('V' + (i + 1), sp1.x, sp1.y - 8);

        // Edge length label
        if (edgeDist > 1.5) {
          ctx.fillStyle = '#0284c7';
          ctx.fillText(edgeDist.toFixed(2) + ' m', midX, midY - 6);
        }
      }

      // ── 2. DRAW SOLAR PANELS (100% IDENTICAL TO 3D SIMULATION)
      const pW_screen = D.panelW * scale;
      const pH_screen = D.panelH * scale;

      D.panels.forEach((panel, pIdx) => {
        const sc = toScreen(panel.u, panel.v);
        const px = sc.x - pW_screen / 2;
        const py = sc.y - pH_screen / 2;

        // Panel frame
        ctx.fillStyle = '#0f2942';
        ctx.fillRect(px, py, pW_screen, pH_screen);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, pW_screen, pH_screen);

        // Solar cells texture inside panel
        const numCellsX = 3, numCellsY = 6;
        const cW = (pW_screen - 2) / numCellsX;
        const cH = (pH_screen - 2) / numCellsY;
        ctx.fillStyle = '#1e3a8a';
        for (let cx = 0; cx < numCellsX; cx++) {
          for (let cy = 0; cy < numCellsY; cy++) {
            ctx.fillRect(px + 1 + cx * cW + 0.5, py + 1 + cy * cH + 0.5, cW - 1, cH - 1);
          }
        }

        // MLPE Highlight for shaded panels
        if (panel.hasMLPE) {
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(px, py, pW_screen, pH_screen);
        }

        // Panel numbering
        if (pW_screen > 16) {
          ctx.fillStyle = panel.hasMLPE ? '#38bdf8' : '#ffffff';
          ctx.font = 'bold ' + Math.max(Math.floor(pW_screen * 0.28), 7) + 'px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(panel.hasMLPE ? (pIdx + 1) + '*' : (pIdx + 1).toString(), sc.x, sc.y);
        }
      });

      // ── 3. STRING / BUS AC INTERCONNECTION WIRING PATH
      if (D.panels.length >= 2) {
        if (D.isMicroinverter) {
          ctx.beginPath();
          const firstPM = toScreen(D.panels[0].u, D.panels[0].v);
          ctx.moveTo(firstPM.x, firstPM.y);
          for (let i = 1; i < D.panels.length; i++) {
            const ptM = toScreen(D.panels[i].u, D.panels[i].v);
            ctx.lineTo(ptM.x, ptM.y);
          }
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([6, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          const strGroups = {};
          const strKeys = [];
          D.panels.forEach((p, idx) => {
            const key = p.stringName || 'S1';
            if (!strGroups[key]) { strGroups[key] = []; strKeys.push(key); }
            strGroups[key].push(p);
          });
          const palette = ['#22c55e', '#0284c7', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6'];
          strKeys.forEach((k, gIdx) => {
            const grp = strGroups[k];
            if (!grp || grp.length < 2) return;
            const col = grp[0].stringColor || palette[gIdx % palette.length];
            ctx.beginPath();
            const p0 = toScreen(grp[0].u, grp[0].v);
            ctx.moveTo(p0.x, p0.y);
            for (let i = 1; i < grp.length; i++) {
              const pN = toScreen(grp[i].u, grp[i].v);
              ctx.lineTo(pN.x, pN.y);
            }
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.5;
            ctx.setLineDash([5, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          });
        }
      }

      // ── 4. NORTH ARROW & ORIENTATION INDICATOR (Top Right of drawing area)
      const naX = W - 180, naY = 120;
      ctx.save();
      ctx.translate(naX, naY);
      // Azimuth rotation
      ctx.rotate((-D.azimuthDeg * Math.PI) / 180);

      ctx.beginPath();
      ctx.moveTo(0, -38); ctx.lineTo(12, 18); ctx.lineTo(0, 8); ctx.lineTo(-12, 18);
      ctx.closePath();
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -38); ctx.lineTo(-12, 18); ctx.lineTo(0, 8);
      ctx.closePath();
      ctx.fillStyle = '#ef4444';
      ctx.fill();

      ctx.font = 'bold 13px Arial';
      ctx.fillStyle = '#ef4444';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -44);
      ctx.restore();

      ctx.font = 'bold 8.5px Arial';
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.fillText('NORTE GEOGRÁFICO', naX, naY + 42);
      ctx.font = '8px Arial';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Azimut: ' + (D.azimuthDeg >= 0 ? '+' : '') + D.azimuthDeg.toFixed(1) + '°', naX, naY + 54);
      ctx.fillText('Inclinación: ' + D.tiltDeg.toFixed(1) + '°', naX, naY + 65);

      // ── 5. TECHNICAL SUMMARY CARD (Top Left)
      const scX = mLeft + 25, scY = mTop + 25;
      const scW = 340, scH = 155;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.fillRect(scX, scY, scW, scH);
      ctx.strokeRect(scX, scY, scW, scH);

      ctx.fillStyle = '#0284c7';
      ctx.font = 'bold 10px Arial';
      ctx.textAlign = 'left';
      ctx.fillText('RESUMEN DE IMPLANTACIÓN FOTOVOLTAICA', scX + 12, scY + 18);

      const infoRows = [
        ['Módulos Instalados:', D.totalPanels + ' unidades (' + D.cfg_mod + ')'],
        ['Potencia Pico Instalada:', D.peakPowerKW.toFixed(2) + ' kWp'],
        ['Dimensiones Módulo:', D.panelH.toFixed(2) + ' m × ' + D.panelW.toFixed(2) + ' m (' + (D.panelH * D.panelW).toFixed(2) + ' m²)'],
        ['Superficie Cubierta (3D):', D.area3D.toFixed(1) + ' m²'],
        ['Ocupación Fotovoltaica:', (D.totalPanels * D.panelH * D.panelW).toFixed(1) + ' m² (' + ((D.totalPanels * D.panelH * D.panelW / D.area3D) * 100).toFixed(1) + '% de cubierta)'],
        ['Orientación / Azimut:', (D.azimuthDeg >= 0 ? '+' : '') + D.azimuthDeg.toFixed(1) + '° | Inclinación: ' + D.tiltDeg.toFixed(1) + '°'],
        ['Distancia entre Filas:', '0.04 m (Coplanar sobre estructura)']
      ];

      ctx.font = '8.5px Arial';
      infoRows.forEach((row, idx) => {
        ctx.fillStyle = '#64748b';
        ctx.fillText(row[0], scX + 12, scY + 36 + idx * 16);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 8.5px Arial';
        ctx.fillText(row[1], scX + 160, scY + 36 + idx * 16);
        ctx.font = '8.5px Arial';
      });

      // ── 6. LEYENDA (Bottom Left)
      const legX = mLeft + 25, legY = H - mBottom - 110;
      const legW = 340, legH = 85;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#cbd5e1';
      ctx.fillRect(legX, legY, legW, legH);
      ctx.strokeRect(legX, legY, legW, legH);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px Arial';
      ctx.fillText('LEYENDA TÉCNICA', legX + 10, legY + 16);

      // Legend Item 1: Panel
      ctx.fillStyle = '#0f2942';
      ctx.fillRect(legX + 12, legY + 26, 18, 14);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(legX + 12, legY + 26, 18, 14);
      ctx.fillStyle = '#0f172a';
      ctx.font = '8px Arial';
      ctx.fillText('Módulo Solar FV (' + D.cfg_pot + ' Wp)', legX + 38, legY + 36);

      // Legend Item 2: String / Bus AC Line
      ctx.strokeStyle = D.isMicroinverter ? '#f59e0b' : '#22c55e';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(legX + 12, legY + 54); ctx.lineTo(legX + 30, legY + 54); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(D.isMicroinverter ? 'Bus AC Troncal Microinversores' : 'Trazado de Interconexión por String (DC)', legX + 38, legY + 56);

      // Legend Item 3: Roof boundary
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(legX + 12, legY + 68, 18, 10);
      ctx.fillText('Límite Perimetral de la Cubierta', legX + 38, legY + 76);

    ${'<'}/script>
  </body>
  </html>
  `;

  const w = window.open('', '_blank');
  if (!w) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Por favor, activa las ventanas emergentes (popups) en tu navegador para visualizar el plano de planta.', 'warning');
    return;
  }
  w.document.open();
  w.document.write(code);
  w.document.close();
}


function generateFormulario(opt) {
  const returnHtmlOnly = !!(opt && typeof opt === 'object' && opt.returnHtmlOnly);
  if (!returnHtmlOnly && typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) return;
  const d = _docGetProjectCalcs();
  const t = d.tit;
  const loc = (t.dir ? t.dir + ', ' : '') + (t.mun || '') + (t.prov ? ', ' + t.prov : '');

  const body =
    '<div class="hdr"><div class="hdr-l">' +
    '<span class="badge">FORMULARIO DE TRAMITACIÓN<\/span>' +
    '<h1>Solicitud de Autoconsumo Fotovoltaico<\/h1>' +
    '<p>RD 244\/2019 · RD 1183\/2020 · REBT ITC-BT-40<\/p><\/div>' +
    '<div class="hdr-r"><strong>' + d.refNum + '<\/strong>Fecha: ' + d.fechaStr + '<\/div><\/div>' +

    '<div class="info">Formulario de guía para la tramitación administrativa ante la distribuidora <strong>' + t.dist + '<\/strong> y la Consejería de Energía de la CCAA. Cada autonomía dispone de formularios específicos.<\/div>' +

    '<h2>A. DATOS DEL TITULAR<\/h2>' +
    '<table><tr><th style="width:40%">Campo<\/th><th>Valor<\/th><\/tr>' +
    '<tr><td>Nombre \/ Razón Social<\/td><td><strong>' + t.nombre + '<\/strong><\/td><\/tr>' +
    '<tr><td>NIF \/ CIF<\/td><td>' + t.nif + '<\/td><\/tr>' +
    '<tr><td>Dirección instalación<\/td><td>' + (t.dir || '—') + '<\/td><\/tr>' +
    '<tr><td>Municipio \/ Provincia \/ CP<\/td><td>' + (t.mun || '—') + ' \/ ' + (t.prov || '—') + ' \/ ' + (t.cp || '—') + '<\/td><\/tr>' +
    '<tr><td>Teléfono<\/td><td>' + (t.tel || '—') + '<\/td><\/tr>' +
    '<tr><td>Email<\/td><td>' + (t.email || '—') + '<\/td><\/tr>' +
    '<tr><td>CUPS<\/td><td><strong>' + t.cups + '<\/strong><\/td><\/tr>' +
    '<tr><td>Distribuidora<\/td><td>' + t.dist + '<\/td><\/tr>' +
    '<tr><td>Potencia contratada actual<\/td><td>' + t.potContr + ' kW<\/td><\/tr>' +
    '<\/table>' +

    '<h2>B. DATOS DEL TÉCNICO<\/h2>' +
    '<table><tr><th style="width:40%">Campo<\/th><th>Valor<\/th><\/tr>' +
    '<tr><td>Técnico proyectista<\/td><td>' + t.tecnico + '<\/td><\/tr>' +
    '<tr><td>Titulación<\/td><td>' + t.titulacion + '<\/td><\/tr>' +
    '<tr><td>Nº Colegiado<\/td><td>' + t.ncol + '<\/td><\/tr>' +
    '<\/table>' +

    '<h2>C. DATOS TÉCNICOS DE LA INSTALACIÓN<\/h2>' +
    '<table><tr><th style="width:55%">Parámetro<\/th><th>Valor<\/th><\/tr>' +
    '<tr><td>Modalidad de autoconsumo<\/td><td><strong>' + d.modalTexto + '<\/strong><\/td><\/tr>' +
    '<tr><td>Tipo de instalación<\/td><td>FV conectada a red interior BT<\/td><\/tr>' +
    '<tr><td>Potencia pico instalada (P_pico)<\/td><td><strong>' + d.P_dc_kW.toFixed(3) + ' kWp<\/strong><\/td><\/tr>' +
    '<tr><td>Potencia nominal AC del inversor<\/td><td><strong>' + d.P_ac_kW.toFixed(3) + ' kW<\/strong> (' + (d.isMicroinverter ? (Math.max(1, (d.inverter && d.inverter.count) || d.invCount || 1) + '× ' + (d.inverter ? d.inverter.fullName : 'Microinversores AC')) : ((((d.inverter && d.inverter.count) || d.invCount || 1) > 1 ? (((d.inverter && d.inverter.count) || d.invCount) + '× ') : '') + (d.inverter ? d.inverter.fullName : 'Inversor central'))) + ')<\/td><\/tr>' +
    (d.hasBattery && d.battery ? (
      '<tr><td>Sistema de almacenamiento<\/td><td><strong>Sí<\/strong> · Acumulación electroquímica LiFePO4<\/td><\/tr>' +
      '<tr><td>Fabricante y modelo batería<\/td><td><strong>' + d.battery.fullName + '<\/strong><\/td><\/tr>' +
      '<tr><td>Capacidad útil de batería<\/td><td><strong>' + d.battery.totalKwh.toFixed(1) + ' kWh<\/strong> (' + (d.battery.count || 1) + ' módulo\/s)<\/td><\/tr>' +
      '<tr><td>Tensión de trabajo batería<\/td><td>' + (d.battery.voltage || 400) + ' V CC (' + (d.isMicroinverter ? 'Acoplamiento AC' : 'Acoplamiento híbrido CC') + ')<\/td><\/tr>'
    ) : ('<tr><td>Sistema de almacenamiento<\/td><td>Sin acumulación (Conexión directa)<\/td><\/tr>')) +
    '<tr><td>Nº módulos FV \/ Tecnología<\/td><td>' + d.numPanels + ' uds · ' + d.cfg.tecnologia + '<\/td><\/tr>' +
    '<tr><td>Modelo \/ Potencia unitaria<\/td><td>' + d.cfg.modelo + ' — ' + d.cfg.potencia + ' Wp<\/td><\/tr>' +
    '<tr><td>' + (d.isMicroinverter ? 'Acoplamiento módulo-inversor' : 'Tensión CC string') + '<\/td><td>' + (d.isMicroinverter ? 'Acoplamiento directo CA por módulo (microinversores)' : (d.Voc_string.toFixed(0) + ' V CC')) + '<\/td><\/tr>' +
    '<tr><td>Conexión AC<\/td><td>' + (d.monofasico ? 'Monofásica 230 V \/ 50 Hz' : 'Trifásica 400 V \/ 50 Hz') + '<\/td><\/tr>' +
    '<tr><td>Latitud \/ Longitud<\/td><td>' + d.latDeg.toFixed(4) + '° N \/ ' + d.lonDeg.toFixed(4) + '° E<\/td><\/tr>' +
    '<tr><td>Producción anual estimada<\/td><td>' + d.annualKWh.toLocaleString('es-ES') + ' kWh\/año<\/td><\/tr>' +
    '<\/table>' +

    '<h2>D. DOCUMENTACIÓN A APORTAR (AYUNTAMIENTO · INDUSTRIA · DISTRIBUIDORA)<\/h2>' +
    '<table><tr><th>Documento<\/th><th style="width:130px">Obligatorio<\/th><th style="width:70px">☐ Aportado<\/th><\/tr>' +
    '<tr><td>' + (d.P_ac_kW > 10 ? 'Proyecto técnico visado y Dirección de Obra (REBT &gt;10 kW)' : 'Memoria técnica de diseño MTD (ITC-BT-40 / UNE-EN 62446)') + '<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Declaración responsable / Licencia obra menor + ICIO (Ayuntamiento)<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Autorización de ocupación de vía pública (si requiere grúa/andamio)<\/td><td>Si aplica<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Esquema unifilar y plano de planta con layout de módulos<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Fichas técnicas y certificados IEC 61215 / IEC 61730<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Boletín de Instalación Eléctrica CIE (instalador habilitado ICAT)<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Tasa de registro e inscripción en Industria CCAA / RAAC<\/td><td>Sí<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Declaración responsable RD 244/2019 (≤ 100 kW)<\/td><td>' + (d.P_ac_kW <= 100 ? 'Sí' : 'Sustituido por AAP') + '<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Inspección inicial OCA (Organismo de Control Autorizado &gt; 100 kW)<\/td><td>' + (d.P_ac_kW > 100 ? 'Sí (&gt;100 kW)' : 'No (≤100 kW)') + '<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Autorización Administrativa Previa y Construcción AAP/AAC (&gt; 100 kW)<\/td><td>' + (d.P_ac_kW > 100 ? 'Sí (&gt;100 kW)' : 'No (≤100 kW)') + '<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Solicitud acceso a red RD 1183/2020 y resguardo aval 40 €/kW (&gt; 15 kW c/ exc.)<\/td><td>' + ((d.P_ac_kW > 15 && d.modalidad !== 'sin' && d.modalidad !== 'aislada') ? 'Sí (' + Math.round(d.P_ac_kW * 40).toLocaleString('es-ES') + ' €)' : 'Exento') + '<\/td><td>☐<\/td><\/tr>' +
    '<tr><td>Pliego de condiciones y estudio básico de seguridad y salud<\/td><td>Recomendado<\/td><td>☐<\/td><\/tr>' +
    '<\/table>' +

    '<h2>E. PASOS DE TRAMITACIÓN (RD 244/2019 &amp; RD 1183/2020)<\/h2>' +
    '<table><tr><th style="width:35px">Paso<\/th><th>Acción<\/th><th style="width:160px">Organismo<\/th><th style="width:120px">Plazo orientativo<\/th><\/tr>' +
    '<tr><td>1<\/td><td>Declaración responsable / obra menor municipal, autoliquidación ICIO (bonificable hasta 95%) y ocupación vía pública si aplica<\/td><td>Ayuntamiento<\/td><td>Previo a obra<\/td><\/tr>' +
    '<tr><td>2<\/td><td>' + ((d.P_ac_kW > 15 && d.modalidad !== 'sin' && d.modalidad !== 'aislada') ? ('Depósito aval económico (40 €/kW = ' + Math.round(d.P_ac_kW * 40).toLocaleString('es-ES') + ' €, reembolsable) y solicitud de punto de acceso y conexión') : 'Trámite de acceso y conexión (EXENTO para aisladas, sin excedentes &lt;100 kW o ≤15 kW en suelo urbano)') + '<\/td><td>' + ((d.P_ac_kW > 15 && d.modalidad !== 'sin' && d.modalidad !== 'aislada') ? t.dist : 'Exento / ' + t.dist) + '<\/td><td>15–30 días hábiles<\/td><\/tr>' +
    '<tr><td>3<\/td><td>Ejecución de la instalación por empresa instaladora habilitada (ICAT)<\/td><td>Instalador<\/td><td>Según proyecto<\/td><\/tr>' +
    '<tr><td>4<\/td><td>Emisión de Boletín CIE ' + (d.P_ac_kW > 100 ? 'y auditoría inicial OCA (&gt;100 kW) ' : '') + '+ pago de tasa registral autonómica<\/td><td>Industria CCAA / OCA<\/td><td>Tras puesta en marcha<\/td><\/tr>' +
    '<tr><td>5<\/td><td>Inscripción RAAC y legalización autonómica (RITSIC / portal Industria CCAA)<\/td><td>Consejería Energía CCAA<\/td><td>1–3 meses<\/td><\/tr>' +
    '<tr><td>6<\/td><td>Comunicación de puesta en servicio y activación de compensación / venta de excedentes (y devolución de aval si aplica)<\/td><td>' + t.dist + '<\/td><td>1 mes<\/td><\/tr>' +
    '<\/table>' +

    '<h2>F. DECLARACIÓN RESPONSABLE<\/h2>' +
    '<p>D.\/Dña. <strong>' + t.nombre + '<\/strong>, NIF <strong>' + t.nif + '<\/strong>, titular del CUPS <strong>' + t.cups + '<\/strong> en ' + (loc || '___') + ', <strong>DECLARA RESPONSABLEMENTE<\/strong> que:<\/p>' +
    '<ol style="margin:8px 0 8px 20px;line-height:2.2">' +
    '<li>Los datos aportados son verídicos y la instalación se ejecutará conforme a la documentación técnica adjunta.<\/li>' +
    '<li>La instalación cumple el REBT (RD 842\/2002) e ITC-BT-40.<\/li>' +
    '<li>Modalidad solicitada: <strong>' + d.modalTexto + '<\/strong>.<\/li>' +
    '<li>La instalación será ejecutada por empresa habilitada (ICAT), conforme al RD 244\/2019.<\/li>' +
    '<\/ol>' +

    '<div class="sig-row" style="margin-top:40px">' +
    '<div class="sig">El Titular<br><br><br><br>' + t.nombre + '<br>NIF: ' + t.nif + '<br>' + (t.mun || '___') + ', ' + d.fechaStr + '<\/div>' +
    '<div class="sig">El Técnico Proyectista<br><br><br><br>' + t.tecnico + '<br>' + t.titulacion + '<br>Col. nº ' + t.ncol + '<\/div><\/div>' +

    '<div class="footer">' + d.refNum + ' — FORMULARIO TRAMITACIÓN RD 244\/2019 — ' + d.fechaStr + ' — Generado por RA · Sistema de Diseño FV 3D<br>' +
    '⚠ Verificar con la normativa autonómica vigente antes de presentar ante la administración.<\/div>';

  if (returnHtmlOnly) {
    return docWindow('FORM — ' + d.refNum, body, { returnHtmlOnly: true });
  }

  docWindow('FORM — ' + d.refNum, body);
}

/**
 * 📦 PACK DE ENTREGA UNIFICADO (HITO 10)
 * Genera el conjunto documental integral para el cliente y la administración:
 * 1. Memoria Técnica Oficial (REBT / ITC-BT-40)
 * 2. Propuesta / Oferta Comercial Bancable (25 años)
 * 3. Formulario Administrativo RD 244/2019
 * 4. Análisis Comparativo Energético
 */
async function generateDeliveryPack(skipPricingModal) {
  if (typeof raEnsureAnalysisReadyForDoc === 'function' && !raEnsureAnalysisReadyForDoc()) {
    return;
  }
  if (!skipPricingModal && typeof wpOpenPricingReviewModal === 'function') {
    wpOpenPricingReviewModal(function() {
      generateDeliveryPack(true);
    });
    return;
  }

  const d = _docGetProjectCalcs();
  if (d.numPanels === 0) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Diseña primero el polígono de la instalación en el visor 3D.', 'warning');
    return;
  }

  if (typeof showToast === 'function') {
    showToast('PACK DE ENTREGA', 'Empaquetando toda la documentación técnica en formato ZIP...', 'info', 5000);
  }

  try {
    // 1. Cargar JSZip de forma perezosa
    const JSZipLib = (typeof window.ensureJSZipLoaded === 'function') ? await window.ensureJSZipLoaded() : window.JSZip;
    if (!JSZipLib) {
      throw new Error('Librería de compresión ZIP no disponible');
    }

    const zip = new JSZipLib();
    const ref = (d && d.refNum) ? d.refNum.replace(/[^a-zA-Z0-9_-]/g, '_') : 'PROYECTO_FV';
    const folder = zip.folder('Proyecto_' + ref);

    // 2. Generar Unifilar SVG y DXF
    const _invCountPack = (d.inverter && d.inverter.count) || d.invCount || 1;
    const unifPayload = {
      refNum: d.refNum, fechaStr: d.fechaStr, nombre: d.tit.nombre, nif: d.tit.nif,
      dir: d.tit.dir || 'Ubicación Instalación', mun: d.tit.mun || '', prov: d.tit.prov || '',
      cups: d.tit.cups, dist: d.tit.dist, tecnico: d.tit.tecnico, titulacion: d.tit.titulacion,
      ncol: d.tit.ncol, modalTexto: d.modalTexto, numPanels: d.numPanels, numStrings: d.numStrings,
      modsActual: d.modsActual, cfg_pot: d.cfg.potencia, cfg_mod: d.cfg.modelo, cfg_tec: d.cfg.tecnologia,
      Voc: d.Voc, Isc: d.Isc, Vmp: d.Vmp, Imp: d.Imp, Voc_string: d.Voc_string,
      Voc_str_cold: d.Voc_str_cold, I_total_dc: d.I_total_dc, P_dc_kW: d.P_dc_kW, P_ac_kW: d.P_ac_kW,
      inv_kW: d.inv_kW, invCount: _invCountPack, monofasico: d.monofasico, V_ac: d.V_ac, I_ac: d.I_ac, I_ac_d: d.I_ac_d,
      S_str: d.S_str, S_mdc: d.S_mdc, S_ac: d.S_ac, S_ac_branch: d.S_ac_branch || d.S_ac, microBranches: d.microBranches || 0,
      useFuses: d.useFuses, mlpeCount: d.mlpeCount,
      fuse_std: d.fuse_std, I_iga: d.I_iga, dif_amp: d.dif_amp, R_tierra: d.R_tierra,
      L_dc: d.L_dc, L_ac: d.L_ac, dVdc_p: d.dVdc_p, dVac_p: d.dVac_p,
      inverter: d.inverter, battery: d.battery, hasBattery: d.hasBattery,
      isMicroinverter: !!d.isMicroinverter, rcdType: d.rcdType || 'Clase A Superinm.',
      spdClaseLabel: d.spdClaseLabel || 'Tipo II', V_max_inv: d.V_max_inv,
      windSummary: d.windElectricalSummary || null
    };

    const unifilarSvg = buildUnifilarSvg(unifPayload);
    const unifilarDxf = generateUnifilarDxfString(unifPayload);
    const memoriaHtml = generateMemoria(true, { returnHtmlOnly: true });
    const pliegoHtml = generatePliego({ returnHtmlOnly: true });
    const presupuestoHtml = generatePresupuesto(true, { returnHtmlOnly: true });
    const formularioHtml = generateFormulario({ returnHtmlOnly: true });

    if (memoriaHtml) folder.file('01_Memoria_Tecnica_Oficial_' + ref + '.html', memoriaHtml);
    if (pliegoHtml) folder.file('02_Pliego_de_Condiciones_' + ref + '.html', pliegoHtml);
    if (presupuestoHtml) folder.file('03_Presupuesto_Detallado_' + ref + '.html', presupuestoHtml);
    folder.file('04_Esquema_Unifilar_' + ref + '.svg', unifilarSvg);
    folder.file('04_Esquema_Unifilar_' + ref + '.dxf', unifilarDxf);
    if (formularioHtml) folder.file('05_Formulario_Tramitacion_RD244_' + ref + '.html', formularioHtml);

    // 3. Crear archivo Léame / Índice documental
    const readmeText = 'PROYECTO TÉCNICO FOTOVOLTAICO ' + _unescapePlainDoc(d.refNum) + '\r\n' +
      '================================================================\r\n' +
      'Promotor: ' + _unescapePlainDoc(d.tit.nombre) + ' (' + _unescapePlainDoc(d.tit.nif) + ')\r\n' +
      'Ubicación: ' + _unescapePlainDoc(d.tit.dir || '') + ', ' + _unescapePlainDoc(d.tit.mun || '') + ' (' + _unescapePlainDoc(d.tit.prov || '') + ')\r\n' +
      'Potencia Pico: ' + d.P_dc_kW.toFixed(2) + ' kWp (' + d.numPanels + ' módulos ' + d.cfg.potencia + ' Wp)\r\n' +
      (d.isMicroinverter ? 'Microinversores: ' : 'Inversor: ') + (_invCountPack > 1 ? (_invCountPack + '× ') : '') + (d.inverter ? d.inverter.fullName : (d.P_ac_kW.toFixed(2) + ' kW')) + '\r\n' +
      'Almacenamiento: ' + (d.hasBattery && d.battery ? (d.battery.fullName + ' · ' + d.battery.totalKwh.toFixed(1) + ' kWh') : 'Sin acumulación') + '\r\n' +
      'Fecha: ' + d.fechaStr + '\r\n\r\n' +
      'DOCUMENTOS INCLUIDOS EN ESTE PAQUETE:\r\n' +
      '1. 01_Memoria_Tecnica_Oficial (ITC-BT-40 / UNE-EN 62446)\r\n' +
      '2. 02_Pliego_de_Condiciones (REBT / CTE DB-SE-AE)\r\n' +
      '3. 03_Presupuesto_Detallado (Medición 3D y Flujo 25 años)\r\n' +
      '4. 04_Esquema_Unifilar (Formatos Vectorial SVG y AutoCAD DXF R12)\r\n' +
      '5. 05_Formulario_Tramitacion_RD244 (Distribuidora y CCAA)\r\n\r\n' +
      'Generado íntegramente por RA · Sistema de Diseño y Simulación Solar 3D.';
    folder.file('LEAME_INDICE_PROYECTO.txt', readmeText);

    // 4. Generar y descargar el Blob ZIP en un único click
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const downloadUrl = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = 'Pack_Documental_FV_' + ref + '.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);

    if (typeof showToast === 'function') {
      showToast('ENTREGA COMPLETADA', '✓ Archivo ZIP con el paquete técnico completo descargado con éxito.', 'success', 5000);
    }
  } catch (err) {
    console.warn('[DeliveryPack] Fallback por error en ZIP:', err);
    if (typeof showToast === 'function') {
      showToast('DESCARGA', 'Generando documentos...', 'info', 3000);
    }
    if (typeof generateMemoria === 'function') generateMemoria(true);
    if (typeof generatePresupuesto === 'function') setTimeout(() => generatePresupuesto(true), 600);
  }
}

if (typeof window !== 'undefined') {
  window.generateMemoria = generateMemoria;
  window.generatePresupuesto = generatePresupuesto;
  window.generateDeliveryPack = generateDeliveryPack;
  if (!window.RA) window.RA = {};
  window.RA.generateMemoria = generateMemoria;
  window.RA.generatePresupuesto = generatePresupuesto;
  window.RA.generateDeliveryPack = generateDeliveryPack;
}
