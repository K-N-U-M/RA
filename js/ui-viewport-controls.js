/**
 * ============================================================================
 * 🖥️ RA · UI VIEWPORT CONTROLS & NOTIFICATIONS SYSTEM (Fase 2, Bloque 2.3)
 * ============================================================================
 * Módulo autónomo para:
 *   - Sistema interactivo de notificaciones tipo Toast (éxito, aviso, error, info)
 *   - Indicadores de carga y progreso de geometría / 3D Tiles de fotogrametría
 *   - Banners de estado superior (HUD de notificaciones persistentes)
 *   - Conmutación de texturas de paneles (Modo PBR fotorrealista vs analítico)
 *   - Conmutación de visibilidad de etiquetas 3D / 2D del visor
 *   - Control interactivo del popover flotante de ajustes y motores 3D
 * ============================================================================
 */
(function(global) {
  'use strict';

  // ── ESTADO Y VARIABLES DE MÓDULO ───────────────────────────────────────────
  let loadingHidden = false;
  let hideRequested = false;
  let tilesLoadHideTimer = null;
  let tilesLoadIsError = false;
  let statusTimer = null;
  const MIN_SPLASH_MS = 4600;
  const splashStartAt = Date.now();
  let visualPct = 12;
  let targetPct = 28;
  let latestMsg = 'Iniciando visor 3D...';
  let progressRaf = null;
  let hideDelayTimer = null;

  if (typeof global.isPhotorealisticTextureMode === 'undefined') {
    global.isPhotorealisticTextureMode = true;
  }
  if (typeof global.areLabelsVisible === 'undefined') {
    global.areLabelsVisible = true;
  }

  // ── 1. SISTEMA DE TOASTS INTERACTIVOS ──────────────────────────────────────
  function showToast(title, message, type = 'info', duration = 3800) {
    if (typeof window !== 'undefined' && window._raToastEnabled === false) return;
    if (typeof window !== 'undefined' && typeof window._raToastDurationMs === 'number' && window._raToastDurationMs > 0) {
      duration = window._raToastDurationMs;
    }
    if (typeof message === 'undefined') {
      message = title;
      title = 'NOTIFICACIÓN';
    }
    const container = document.getElementById('ra-toast-container');
    if (!container) {
      if (typeof showStatus === 'function') showStatus(message, duration);
      return;
    }

    const toast = document.createElement('div');
    toast.className = 'ra-toast-card';
    toast.style.pointerEvents = 'auto';
    toast.style.display = 'flex';
    toast.style.alignItems = 'flex-start';
    toast.style.gap = '10px';
    toast.style.width = 'min(92vw, 400px)';
    toast.style.padding = '10px 14px';
    toast.style.borderRadius = '10px';
    toast.style.backdropFilter = 'blur(12px)';
    toast.style.webkitBackdropFilter = 'blur(12px)';
    toast.style.boxShadow = '6px 6px 14px rgba(163, 173, 188, 0.45), -6px -6px 14px rgba(255, 255, 255, 0.85)';
    toast.style.border = '1px solid rgba(255, 255, 255, 0.7)';
    toast.style.fontFamily = 'Inter, -apple-system, sans-serif';
    toast.style.color = '#382a21';
    toast.style.transform = 'translateY(-14px)';
    toast.style.opacity = '0';
    toast.style.transition = 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
    toast.style.cursor = 'pointer';

    let icon = '<i data-lucide="info" class="icon-sm"></i>';
    let borderCol = '#e8a204';
    let bgGradient = 'linear-gradient(135deg, #f3f5f8, #ebedf0)';

    if (type === 'success') {
      icon = '<i data-lucide="check-circle" class="icon-sm"></i>';
      borderCol = '#059669';
    } else if (type === 'warning') {
      icon = '<i data-lucide="alert-triangle" class="icon-sm"></i>';
      borderCol = '#d97706';
    } else if (type === 'error') {
      icon = '<i data-lucide="x-circle" class="icon-sm"></i>';
      borderCol = '#dc2626';
    }

    toast.style.background = bgGradient;
    toast.style.borderLeft = '4px solid ' + borderCol;

    // [AUD-2026 · B-08] `title`/`message` pueden venir de datos del proyecto (nombre importado,
    // respuesta de IA). Se escapan antes de interpolar: antes `innerHTML` ejecutaba XSS
    // almacenado al guardar en nube un proyecto con `<img onerror>` en el nombre.
    const _toastEsc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    const titleCol = type === 'warning' ? '#b45309' : (type === 'success' ? '#059669' : (type === 'error' ? '#dc2626' : '#e8a204'));
    toast.innerHTML = `
      <span style="font-size:16px;line-height:1.2;margin-top:2px;color:${titleCol};">${icon}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${titleCol};margin-bottom:2px;">${_toastEsc(title)}</div>
        <div style="font-size:11px;color:#57606a;line-height:1.35;word-break:break-word;">${_toastEsc(message)}</div>
      </div>
    `;

    toast.onclick = () => {
      toast.style.transform = 'translateY(-14px)';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 260);
    };

    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons({ root: toast });
      } catch (e) {
        window.lucide.createIcons();
      }
    }

    // Limitar pila a máximo 4 tarjetas de toast simultáneas
    const existingCards = container.querySelectorAll('.ra-toast-card');
    if (existingCards.length >= 4) {
      existingCards[0].remove();
    }
    container.appendChild(toast);

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        toast.style.transform = 'translateY(0)';
        toast.style.opacity = '1';
      });
    } else {
      setTimeout(() => {
        toast.style.transform = 'translateY(0)';
        toast.style.opacity = '1';
      }, 16);
    }

    setTimeout(() => {
      if (toast.parentElement) {
        toast.style.transform = 'translateY(-14px)';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 260);
      }
    }, duration);
  }

  // ── 2. PANTALLA DE CARGA E INDICADORES DE GEOMETRÍA 3D ──────────────────────
  function applyVisualLoad(pct, msg) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const ldScreen = document.getElementById('ra-loading');
    const ldBar = document.getElementById('ld-bar');
    const ldMsg = document.getElementById('ld-msg');
    const ldPct = document.getElementById('ld-pct');
    if (ldBar) ldBar.style.width = clamped.toFixed(1) + '%';
    if (ldPct) ldPct.textContent = Math.round(clamped) + '%';
    if (ldMsg && msg) ldMsg.textContent = msg;
    if (ldScreen) {
      ldScreen.style.setProperty('--ld-progress', String((clamped / 100).toFixed(3)));
      if (clamped >= 99.5) ldScreen.classList.add('is-complete');
    }
  }

  function startProgressTicker() {
    if (progressRaf !== null) return;
    const ldScreen = document.getElementById('ra-loading');
    if (ldScreen && !ldScreen._raSkipBound) {
      ldScreen._raSkipBound = true;
      ldScreen.addEventListener('click', () => {
        if (hideRequested && !loadingHidden) {
          executeIrisReveal();
        }
      });
    }
    let lastTs = 0;
    const tick = (ts) => {
      if (loadingHidden) {
        progressRaf = null;
        return;
      }
      const dt = lastTs ? Math.min(48, ts - lastTs) : 16;
      lastTs = ts;
      if (visualPct < targetPct) {
        const alpha = 1 - Math.pow(0.955, dt / 16.67);
        const step = Math.max(0.32 * (dt / 16.67), (targetPct - visualPct) * alpha);
        visualPct = Math.min(targetPct, visualPct + step);
        applyVisualLoad(visualPct, latestMsg);
      }
      progressRaf = requestAnimationFrame(tick);
    };
    progressRaf = requestAnimationFrame(tick);
  }

  function executeIrisReveal() {
    if (loadingHidden) return;
    loadingHidden = true;
    if (hideDelayTimer) {
      clearTimeout(hideDelayTimer);
      hideDelayTimer = null;
    }
    if (progressRaf !== null) {
      cancelAnimationFrame(progressRaf);
      progressRaf = null;
    }
    visualPct = 100;
    targetPct = 100;
    applyVisualLoad(100, latestMsg);
    const ldScreen = document.getElementById('ra-loading');
    try {
      if (typeof global.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        global.dispatchEvent(new CustomEvent('ra:app-reveal'));
      }
    } catch (_) {}
    if (ldScreen) {
      ldScreen.classList.add('fade-out');
      setTimeout(() => {
        if (ldScreen.parentNode) ldScreen.remove();
      }, 1350);
    }
  }

  function setLoad(pct, msg) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    targetPct = Math.max(targetPct, clamped);
    if (msg) latestMsg = msg;
    startProgressTicker();
    applyVisualLoad(visualPct, latestMsg);
  }

  function hideLoading() {
    if (loadingHidden || hideRequested) return;
    hideRequested = true;
    targetPct = 100;
    startProgressTicker();
    const elapsed = Date.now() - splashStartAt;
    const holdBeforeIris = Math.max(260, MIN_SPLASH_MS - elapsed);
    const ldScreen = document.getElementById('ra-loading');
    if (ldScreen) {
      ldScreen.classList.add('can-skip');
    }
    hideDelayTimer = setTimeout(() => {
      visualPct = 100;
      applyVisualLoad(100, latestMsg);
      setTimeout(executeIrisReveal, 260);
    }, holdBeforeIris);
  }

  startProgressTicker();

  function show3DTilesLoading(msg, pendingCount, opt) {
    const forceClearError = !!(opt && opt.forceClearError);
    if (tilesLoadIsError && !forceClearError) return;
    const tilesLoadingEl = document.getElementById('ra-3d-tiles-loading');
    const tilesMsgEl = document.getElementById('ra-3d-tiles-msg');
    const tilesCountEl = document.getElementById('ra-3d-tiles-count');
    const spinnerEl = document.getElementById('ra-3d-tiles-spinner') || (tilesLoadingEl ? tilesLoadingEl.querySelector('.tiles-spinner') : null);
    const errIconEl = document.getElementById('ra-3d-tiles-err-icon');
    const actionsEl = document.getElementById('ra-3d-tiles-actions');
    if (!tilesLoadingEl) return;

    tilesLoadIsError = false;
    tilesLoadingEl.classList.remove('is-error', 'has-actions');
    if (spinnerEl) spinnerEl.style.display = 'block';
    if (errIconEl) errIconEl.style.display = 'none';
    if (actionsEl) actionsEl.style.display = 'none';

    if (tilesMsgEl && msg) tilesMsgEl.textContent = msg;
    if (tilesCountEl) {
      tilesCountEl.textContent = (typeof pendingCount === 'number' && pendingCount > 0) ? (pendingCount + ' teselas') : 'Conectando 3D';
    }
    clearTimeout(tilesLoadHideTimer);
    tilesLoadingEl.classList.add('visible');
  }

  function show3DTilesError(msg, opt) {
    const o = opt || {};
    const tilesLoadingEl = document.getElementById('ra-3d-tiles-loading');
    const tilesMsgEl = document.getElementById('ra-3d-tiles-msg');
    const tilesCountEl = document.getElementById('ra-3d-tiles-count');
    const spinnerEl = document.getElementById('ra-3d-tiles-spinner') || (tilesLoadingEl ? tilesLoadingEl.querySelector('.tiles-spinner') : null);
    const errIconEl = document.getElementById('ra-3d-tiles-err-icon');
    const actionsEl = document.getElementById('ra-3d-tiles-actions');
    const fallbackBtn = document.getElementById('btn-fallback-cesium-3d');
    if (!tilesLoadingEl) return;

    tilesLoadIsError = true;
    clearTimeout(tilesLoadHideTimer);
    tilesLoadingEl.classList.add('visible', 'is-error');

    const showActions = (o.showActions !== false);
    if (actionsEl) actionsEl.style.display = showActions ? 'flex' : 'none';
    if (showActions) tilesLoadingEl.classList.add('has-actions');
    else tilesLoadingEl.classList.remove('has-actions');

    if (fallbackBtn) {
      fallbackBtn.style.display = (o.canSwitchCesium === false) ? 'none' : 'inline-flex';
    }
    if (spinnerEl) spinnerEl.style.display = o.isRetrying ? 'block' : 'none';
    if (errIconEl) errIconEl.style.display = o.isRetrying ? 'none' : 'inline';

    if (tilesMsgEl && msg) tilesMsgEl.textContent = msg;
    if (tilesCountEl) {
      if (o.badgeText) {
        tilesCountEl.textContent = o.badgeText;
      } else if (typeof o.failCount === 'number' && o.failCount > 0) {
        tilesCountEl.textContent = o.failCount + (o.failCount === 1 ? ' fallo' : ' fallos');
      } else {
        tilesCountEl.textContent = 'Error red';
      }
    }
  }

  function dismiss3DTilesLoading() {
    global.__raTilesDismissed = true;
    tilesLoadIsError = false;
    clearTimeout(tilesLoadHideTimer);
    const el = document.getElementById('ra-3d-tiles-loading');
    if (el) {
      el.classList.remove('visible', 'is-error', 'has-actions');
    }
  }

  function hide3DTilesLoading(delayMs, forceClear) {
    if (tilesLoadIsError && !forceClear) return;
    const tilesLoadingEl = document.getElementById('ra-3d-tiles-loading');
    if (!tilesLoadingEl) return;
    clearTimeout(tilesLoadHideTimer);
    tilesLoadHideTimer = setTimeout(() => {
      if (tilesLoadIsError && !forceClear) return;
      tilesLoadIsError = false;
      const el = document.getElementById('ra-3d-tiles-loading');
      if (el) el.classList.remove('visible', 'is-error', 'has-actions');
    }, delayMs || 600);
  }

  // ── 3. ESTADO Y NOTIFICACIONES UNIFICADAS EN CARRIL SUPERIOR CENTRAL ──────────
  function showStatus(msg, ms) {
    if (typeof window !== 'undefined' && window._raToastEnabled === false) return;
    const userMs = (typeof window !== 'undefined' && typeof window._raToastDurationMs === 'number' && window._raToastDurationMs > 0) ? window._raToastDurationMs : null;
    const duration = userMs !== null ? userMs : ((typeof ms === 'number' && ms > 0) ? ms : 4500);
    const raw = String(msg == null ? '' : msg);
    const safeMsg = raw
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/&lt;i\s+data-lucide=&quot;([a-z0-9-]+)&quot;(?:\s+class=&quot;([a-z0-9-\s]+)&quot;)?\s*&gt;&lt;\/i&gt;/gi, '<i data-lucide="$1" class="$2"></i>');

    const container = document.getElementById('ra-toast-container');
    if (container) {
      let pill = document.getElementById('ra-unified-status-pill');
      if (!pill) {
        pill = document.createElement('div');
        pill.id = 'ra-unified-status-pill';
        pill.className = 'ra-status-pill';
        pill.style.pointerEvents = 'auto';
        pill.style.display = 'flex';
        pill.style.alignItems = 'center';
        pill.style.gap = '8px';
        pill.style.padding = '8px 14px';
        pill.style.borderRadius = '999px';
        pill.style.background = 'linear-gradient(135deg, rgba(243,245,248,0.96), rgba(235,237,240,0.96))';
        pill.style.backdropFilter = 'blur(14px)';
        pill.style.webkitBackdropFilter = 'blur(14px)';
        pill.style.border = '1px solid rgba(255, 255, 255, 0.85)';
        pill.style.boxShadow = '6px 6px 14px rgba(163, 173, 188, 0.42), -6px -6px 14px rgba(255, 255, 255, 0.85)';
        pill.style.fontFamily = 'Inter, -apple-system, sans-serif';
        pill.style.fontSize = '11.5px';
        pill.style.fontWeight = '700';
        pill.style.color = '#382a21';
        pill.style.maxWidth = 'min(92vw, 440px)';
        pill.style.transition = 'all 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
        pill.style.opacity = '0';
        pill.style.transform = 'translateY(-10px)';
        container.prepend(pill);
      }

      pill.innerHTML =
        '<span style="display:flex;align-items:center;gap:6px;line-height:1.3;">' + safeMsg + '</span>' +
        '<span onclick="hideStatus()" style="cursor:pointer;margin-left:6px;padding-left:8px;border-left:1px solid #cbd4e0;font-size:15px;line-height:1;color:#57606a;display:flex;align-items:center;" title="Cerrar">&times;</span>';

      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try {
          window.lucide.createIcons({ root: pill });
        } catch (e) {
          window.lucide.createIcons();
        }
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          pill.style.opacity = '1';
          pill.style.transform = 'translateY(0)';
        });
      } else {
        pill.style.opacity = '1';
        pill.style.transform = 'translateY(0)';
      }

      const legacyStatusEl = document.getElementById('ra-status');
      if (legacyStatusEl) legacyStatusEl.classList.remove('visible');

      clearTimeout(statusTimer);
      statusTimer = setTimeout(hideStatus, duration);
      return;
    }

    // Fallback si no existe #ra-toast-container
    const statusEl = document.getElementById('ra-status');
    if (!statusEl) return;
    const closeBtn = '<span onclick="hideStatus()" style="cursor:pointer; margin-left: 10px; padding-left: 10px; border-left: 1px solid #dfe3e8; font-size: 16px; line-height: 1; color: #57606a; display: flex; align-items: center;" title="Cerrar">&times;</span>';
    statusEl.innerHTML = '<div style="display:flex; align-items:center; gap:6px;">' + safeMsg + closeBtn + '</div>';
    statusEl.classList.add('visible');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(hideStatus, duration);
  }

  function hideStatus() {
    clearTimeout(statusTimer);
    const pill = document.getElementById('ra-unified-status-pill');
    if (pill) {
      pill.style.opacity = '0';
      pill.style.transform = 'translateY(-10px)';
      setTimeout(() => {
        if (pill.parentElement && pill.style.opacity === '0') pill.remove();
      }, 220);
    }
    const statusEl = document.getElementById('ra-status');
    if (statusEl) statusEl.classList.remove('visible');
  }

  // ── 4. CONMUTACIÓN DE TEXTURA PBR FOTORREALISTA / ANALÍTICA ────────────────
  function togglePhotorealisticPanelsTexture() {
    global.isPhotorealisticTextureMode = !global.isPhotorealisticTextureMode;
    const isPbr = global.isPhotorealisticTextureMode;
    const btnTag = document.getElementById('tag-pbr-texture-status');
    const btnEl = document.getElementById('btn-toggle-pbr-texture');
    if (btnTag) {
      btnTag.textContent = isPbr ? '[T] ON' : '[T] OFF';
      btnTag.style.background = isPbr ? '#059669' : '#dfe3e8';
      btnTag.style.color = isPbr ? '#ffffff' : '#57606a';
      btnTag.style.fontWeight = isPbr ? '900' : 'normal';
    }
    if (btnEl) {
      btnEl.style.borderColor = isPbr ? '#059669' : 'rgba(232, 162, 4,0.45)';
      btnEl.style.background = isPbr ? 'rgba(5,150,105,0.14)' : '#ebedf0';
    }
    if (typeof global.wpFastRenderSimulatedPanels === 'function') {
      global.wpFastRenderSimulatedPanels();
    }
    if (typeof showStatus === 'function') {
      showStatus(isPbr ? '<i data-lucide="camera" class="icon-sm"></i> TEXTURA FOTORREALISTA PBR ACTIVADA [T] — Renderizado comercial' : '<i data-lucide="palette" class="icon-sm"></i> MODO ANALÍTICO ACTIVADO [T] — Tinte por Strings / Sombras', 2200);
    }
  }

  // ── 5. CONMUTACIÓN DE VISIBILIDAD DE ETIQUETAS 3D Y 2D ──────────────────────
  function toggleLabelsVisibility() {
    global.areLabelsVisible = !global.areLabelsVisible;
    const isVis = global.areLabelsVisible;

    // 1. Conmutar registro de etiquetas 2D (labels2DRegistry)
    if (typeof global.labels2DRegistry !== 'undefined' && Array.isArray(global.labels2DRegistry)) {
      global.labels2DRegistry.forEach(item => { if (item) item.show = isVis; });
    }

    // 2. Conmutar colección de números de paneles 3D y etiquetas de heatmap solar
    if (global._panelNumberLabelCollection && typeof global._panelNumberLabelCollection.show !== 'undefined') {
      global._panelNumberLabelCollection.show = isVis;
    }
    const vScene = (typeof global.viewer !== 'undefined' && global.viewer) ? global.viewer.scene : ((typeof viewer !== 'undefined' && viewer) ? viewer.scene : null);
    if (vScene && vScene.primitives) {
      try {
        for (let i = 0; i < vScene.primitives.length; i++) {
          const p = vScene.primitives.get(i);
          if (p && p._isPanelNumberCollection) {
            p.show = isVis;
          }
        }
      } catch(_) {}
    }
    if (global._solarHeatmapLabelCollection && typeof global._solarHeatmapLabelCollection.show !== 'undefined') {
      global._solarHeatmapLabelCollection.show = isVis;
    }

    // 3. Forzar repintado del canvas de badges y tríada (Triad2D)
    if (typeof global.renderTriad2D === 'function') {
      global.renderTriad2D();
    }

    // 4. Actualizar estado del botón en el panel de control
    const btnTag = document.getElementById('tag-labels-status');
    const btnEl = document.getElementById('btn-toggle-labels-visibility');
    if (btnTag) {
      btnTag.textContent = isVis ? '[L] ON' : '[L] OFF';
      btnTag.style.background = isVis ? 'rgba(5,150,105,0.14)' : 'rgba(232, 162, 4,0.14)';
      btnTag.style.color = isVis ? '#059669' : '#e8a204';
    }
    if (btnEl) {
      btnEl.style.borderColor = isVis ? 'rgba(5,150,105,0.4)' : 'rgba(232, 162, 4,0.45)';
      btnEl.style.background = isVis ? '#ebedf0' : 'rgba(232, 162, 4,0.08)';
    }

    // 5. Notificación al usuario
    if (typeof showStatus === 'function') {
      showStatus(isVis ? '<i data-lucide="tag" class="icon-sm"></i> ETIQUETAS 3D ACTIVADAS [L]' : '<i data-lucide="eye" class="icon-sm"></i>️ VISTA LIMPIA: ETIQUETAS 3D OCULTAS [L]', 2000);
    }

    const v = typeof global.viewer !== 'undefined' && global.viewer ? global.viewer : (typeof viewer !== 'undefined' ? viewer : null);
    if (v && v.scene && typeof v.scene.requestRender === 'function') {
      v.scene.requestRender();
    }
  }

  // ── 6. POPOVER DE AJUSTES Y MOTORES 3D ─────────────────────────────────────
  function toggleSettingsPopover(force) {
    const p = document.getElementById('ra-floating-settings-popover');
    const btn = document.getElementById('ra-floating-settings-btn');
    if (!p) return;
    const isOpen = p.classList.contains('open');
    const willOpen = (typeof force === 'boolean') ? force : !isOpen;
    if (willOpen) {
      p.classList.add('open');
      if (btn) btn.style.transform = 'rotate(45deg) scale(1.08)';
      if (window.RAShadowSettings && typeof window.RAShadowSettings.injectUI === 'function') {
        try { window.RAShadowSettings.injectUI(); } catch (e) {}
      }
      if (typeof window.raSyncShadowUI === 'function') {
        try { window.raSyncShadowUI(); } catch (e) {}
      }
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try {
          window.lucide.createIcons({ root: p });
        } catch (e) {
          window.lucide.createIcons();
        }
      }
    } else {
      p.classList.remove('open');
      if (btn) btn.style.transform = 'rotate(0deg) scale(1)';
    }
  }

  // ── 7. GESTIÓN UNIVERSAL DE MODALES (ESCAPE & CLIC EXTERIOR) ───────────────
  function closeAnyActiveModal() {
    if (typeof document === 'undefined') return false;

    const modalDefinitions = [
      { id: 'ra-equipment-catalog-modal', close: function() { if (typeof global.closeEquipmentCatalogModal === 'function') global.closeEquipmentCatalogModal(); } },
      { id: 'ra-cost-breakdown-modal', close: function() { if (typeof global.closeCostBreakdownModal === 'function') global.closeCostBreakdownModal(); } },
      { id: 'ra-company-branding-modal', close: function() { if (typeof global.closeCompanyBrandingModal === 'function') global.closeCompanyBrandingModal(); } },
      { id: 'ra-projects-modal', close: function() { if (typeof global.raCloseProjectsModal === 'function') global.raCloseProjectsModal(); } },
      { id: 'ra-doc-modal', close: function() { if (typeof global.closeDocModal === 'function') global.closeDocModal(); } },
      { id: 'ra-pricing-review-modal', close: function() { var btn = document.getElementById('btn-close-pricing-review') || document.getElementById('btn-cancel-pricing-review'); if (btn) btn.click(); } },
      { id: 'ra-bill-auditor-modal', close: function() { var btn = document.getElementById('btn-close-bill-modal') || document.getElementById('btn-cancel-bill-modal'); if (btn) btn.click(); } },
      { id: 'ra-scenario-comparator-modal', close: function() { if (typeof global.closeScenarioComparatorModal === 'function') global.closeScenarioComparatorModal(); } },
      { id: 'ra-embedded-doc-modal', close: function() { if (typeof global.closeEmbeddedDocModal === 'function') global.closeEmbeddedDocModal(); } }
    ];

    for (var i = 0; i < modalDefinitions.length; i++) {
      var def = modalDefinitions[i];
      var el = document.getElementById(def.id);
      if (el && (el.classList.contains('open') || (el.style.display && el.style.display !== 'none'))) {
        try { def.close(); } catch(e) {}
        el.style.display = 'none';
        el.classList.remove('open');
        return true;
      }
    }
    return false;
  }

  
  // ── SISTEMA UNIVERSAL DE VENTANAS FLOTANTES DESPLAZABLES (DRAGGABLE) ───────
  let _topWindowZIndex = 9600;

  function bringToFront(el) {
    if (!el) return;
    _topWindowZIndex = Math.max(_topWindowZIndex + 1, 9600);
    el.style.zIndex = _topWindowZIndex;
  }

  function makeElementDraggable(panelEl, handleEl, storageKey) {
    if (!panelEl || !handleEl) return;
    if (panelEl._hasDraggableInitialized) return;
    panelEl._hasDraggableInitialized = true;

    // Restaurar posición guardada si existe y es válida
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const pos = JSON.parse(raw);
          if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
            const panelW = panelEl.offsetWidth || 300;
            const maxL = Math.max(10, window.innerWidth - panelW - 10);
            const maxT = Math.max(10, window.innerHeight - 60);
            const clampL = Math.max(10, Math.min(maxL, pos.left));
            const clampT = Math.max(10, Math.min(maxT, pos.top));
            panelEl.style.position = 'fixed';
            panelEl.style.transform = 'none';
            panelEl.style.left = clampL + 'px';
            panelEl.style.top = clampT + 'px';
            panelEl.style.right = 'auto';
            panelEl.style.bottom = 'auto';
          }
        }
      } catch (e) {}
    }

    panelEl.addEventListener('pointerdown', function() {
      bringToFront(panelEl);
    }, { passive: true });

    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let elemStartX = 0;
    let elemStartY = 0;
    let hasMovedSignificantly = false;

    handleEl.style.cursor = 'grab';
    handleEl.style.userSelect = 'none';

    handleEl.addEventListener('pointerdown', function(e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // Si el clic proviene de botones interactivos dentro de la cabecera, no iniciar drag
      if (e.target && (e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('a'))) {
        return;
      }
      isDragging = true;
      hasMovedSignificantly = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;

      const rect = panelEl.getBoundingClientRect();
      elemStartX = rect.left;
      elemStartY = rect.top;

      bringToFront(panelEl);
      handleEl.style.cursor = 'grabbing';
      if (typeof handleEl.setPointerCapture === 'function') {
        try { handleEl.setPointerCapture(e.pointerId); } catch(err) {}
      }
      e.stopPropagation();
    });

    window.addEventListener('pointermove', function(e) {
      if (!isDragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;

      if (!hasMovedSignificantly && Math.hypot(dx, dy) > 4) {
        hasMovedSignificantly = true;
        // Congelar ancho explícito antes de desacoplar del centrado automático
        const currentWidth = panelEl.offsetWidth;
        if (currentWidth > 0 && !panelEl.style.width) {
          panelEl.style.width = currentWidth + 'px';
        }
        panelEl.style.position = 'fixed';
        panelEl.style.transform = 'none';
      }

      if (hasMovedSignificantly) {
        const panelWidth = panelEl.offsetWidth || 300;
        const panelHeight = panelEl.offsetHeight || 200;
        const maxLeft = Math.max(8, window.innerWidth - panelWidth - 8);
        const maxTop = Math.max(8, window.innerHeight - panelHeight - 8);

        const newLeft = Math.max(8, Math.min(maxLeft, elemStartX + dx));
        const newTop = Math.max(8, Math.min(maxTop, elemStartY + dy));

        panelEl.style.right = 'auto';
        panelEl.style.bottom = 'auto';
        panelEl.style.left = newLeft + 'px';
        panelEl.style.top = newTop + 'px';
      }
    }, { passive: false });

    function endDrag(e) {
      if (!isDragging) return;
      isDragging = false;
      handleEl.style.cursor = 'grab';
      if (typeof handleEl.releasePointerCapture === 'function' && e && e.pointerId != null) {
        try { handleEl.releasePointerCapture(e.pointerId); } catch(err) {}
      }
      if (hasMovedSignificantly) {
        const rect = panelEl.getBoundingClientRect();
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) }));
          } catch(err) {}
        }
      }
    }

    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  function initUniversalFloatingDraggables() {
    // 1. Árbol de Proyecto (CAD Outliner)
    const outlinerPanel = document.getElementById('ra-cad-outliner-panel');
    if (outlinerPanel) {
      const outlinerHeader = outlinerPanel.querySelector('.outliner-header');
      if (outlinerHeader) {
        makeElementDraggable(outlinerPanel, outlinerHeader, 'ra_outliner_pos');
      }
    }

    // 2. Árbol BIM y Mediciones (BOM)
    const bomPanel = document.getElementById('ra-bom-tree-hud');
    if (bomPanel) {
      const bomHeader = bomPanel.querySelector('.bom-hud-header');
      if (bomHeader) {
        makeElementDraggable(bomPanel, bomHeader, 'ra_bom_pos');
      }
    }

    // 3. Panel Solar & Sombras
    const solarHud = document.getElementById('ra-solar-time-hud');
    if (solarHud) {
      const solarHeader = solarHud.querySelector('.solar-hud-header');
      if (solarHeader) {
        makeElementDraggable(solarHud, solarHeader, 'ra_solar_hud_pos');
      }
    }

    // 4. Popover de Ajustes de Renderizado
    const settingsPopover = document.getElementById('ra-floating-settings-popover');
    if (settingsPopover) {
      const settingsHeader = settingsPopover.firstElementChild;
      if (settingsHeader) {
        makeElementDraggable(settingsPopover, settingsHeader, 'ra_settings_popover_pos');
      }
    }
  }

  function initUniversalModalHandlers() {
    if (typeof document === 'undefined') return;

    // 1. Cierre con tecla Escape en fase de captura (para priorizar sobre herramientas de dibujo 3D)
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape' || e.keyCode === 27) {
        if (closeAnyActiveModal()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }, true);

    // 2. Cierre al hacer clic en el backdrop exterior del diálogo
    document.addEventListener('click', function(e) {
      var backdropIds = [
        'ra-equipment-catalog-modal',
        'ra-cost-breakdown-modal',
        'ra-company-branding-modal',
        'ra-projects-modal',
        'ra-doc-modal',
        'ra-pricing-review-modal',
        'ra-bill-auditor-modal'
      ];
      if (e.target && backdropIds.indexOf(e.target.id) !== -1) {
        closeAnyActiveModal();
      }
    });
  }

  // ── INICIALIZACIÓN RESPONSIVE PARA DISPOSITIVOS MÓVILES / TÁCTILES ───────────
  function initMobileResponsiveBehavior() {
    if (typeof window === 'undefined') return;
    let wasMobile = window.innerWidth <= 768;

    const sb = document.getElementById('ra-sidebar');
    const btn = document.getElementById('btn-sidebar-toggle');
    const toggleIcon = document.getElementById('sidebar-toggle-icon');
    const mobBtn = document.getElementById('ra-mobile-menu-btn');
    const backdrop = document.getElementById('ra-mobile-sidebar-backdrop');

    function syncResponsiveState(isMobile) {
      if (isMobile) {
        if (sb) {
          sb.classList.add('collapsed');
          document.body.classList.remove('sb-open');
          if (btn) btn.textContent = '✕';
          if (toggleIcon) toggleIcon.textContent = '▶';
        }
        if (mobBtn) mobBtn.style.display = 'flex';
        if (backdrop) backdrop.classList.remove('active');

        if (typeof global.toggleSolarHUD === 'function') {
          global.toggleSolarHUD(false);
        } else {
          const solarHud = document.getElementById('ra-solar-time-hud');
          if (solarHud) solarHud.classList.add('solar-hud-minimized');
        }
      } else {
        if (sb) {
          sb.classList.remove('collapsed');
          document.body.classList.remove('sb-open');
          if (btn) btn.textContent = '◀';
          if (toggleIcon) toggleIcon.textContent = '◀';
        }
        if (mobBtn) mobBtn.style.display = 'none';
        if (backdrop) backdrop.classList.remove('active');
      }
      if (global.UIOutliner && typeof global.UIOutliner.close === 'function') {
        global.UIOutliner.close();
      }
      if (typeof global.BOMTreeEngine !== 'undefined' && typeof global.BOMTreeEngine.close === 'function') {
        global.BOMTreeEngine.close();
      }
    }

    syncResponsiveState(wasMobile);

    // 1. Cerrar cajón al tocar el backdrop semitransparente
    if (backdrop) {
      backdrop.addEventListener('click', function() {
        if (sb && !sb.classList.contains('collapsed') && typeof global.toggleSidebarCollapse === 'function') {
          global.toggleSidebarCollapse();
        }
      });
    }

    // 2. Gesto táctil swipe-izquierda para cerrar el sidebar en móvil
    if (sb) {
      let touchStartX = 0;
      let touchStartY = 0;
      sb.addEventListener('touchstart', function(e) {
        if (window.innerWidth > 768 || !e.touches || !e.touches[0]) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });
      sb.addEventListener('touchend', function(e) {
        if (window.innerWidth > 768 || sb.classList.contains('collapsed') || !e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);
        if (dx < -70 && Math.abs(dx) > dy * 1.6 && typeof global.toggleSidebarCollapse === 'function') {
          global.toggleSidebarCollapse();
        }
      }, { passive: true });
    }

    // 3. Auto-cerrar sidebar en móvil al lanzar herramientas interactivas sobre el mapa 3D
    const tabContent = document.querySelector('.sb-tab-content');
    if (tabContent) {
      tabContent.addEventListener('click', function(e) {
        if (window.innerWidth > 768) return;
        const target = e.target.closest('button, .wp-step-btn');
        if (!target || target.classList.contains('sb-collapse-btn') || target.classList.contains('wp-step-btn')) return;
        const tid = target.id || '';
        const isCanvasToolBtn =
          target.classList.contains('btn-action-primary') ||
          target.classList.contains('btn-action-blue') ||
          target.classList.contains('btn-action-emerald') ||
          tid.indexOf('btn-draw-') !== -1 ||
          tid.indexOf('btn-define-plane') !== -1 ||
          tid.indexOf('btn-place-') !== -1 ||
          tid.indexOf('create') !== -1 ||
          tid.indexOf('btn-p1-define') !== -1 ||
          tid.indexOf('btn-p1-draw') !== -1;
        if (isCanvasToolBtn && sb && !sb.classList.contains('collapsed') && typeof global.toggleSidebarCollapse === 'function') {
          global.toggleSidebarCollapse();
        }
      }, { passive: true });
    }

    // 4. Vincular botón flotante del Árbol de Proyecto (UIOutliner)
    const outlinerFab = document.getElementById('ra-outliner-fab-btn');
    if (outlinerFab) {
      outlinerFab.onclick = function(e) {
        if (e) e.stopPropagation();
        if (global.UIOutliner && typeof global.UIOutliner.toggle === 'function') {
          global.UIOutliner.toggle();
        }
      };
    }

    // 5. Vincular botón flotante del Árbol de Mediciones (BOMTreeEngine)
    const bomFab = document.getElementById('ra-bom-fab-btn');
    if (bomFab) {
      bomFab.onclick = function(e) {
        if (e) e.stopPropagation();
        if (typeof global.BOMTreeEngine !== 'undefined' && typeof global.BOMTreeEngine.toggleVisibility === 'function') {
          global.BOMTreeEngine.toggleVisibility();
        }
      };
    }

    // 6. Al tocar el visor 3D en móvil, replegar paneles abiertos para dejar la vista limpia
    const cesiumCont = document.getElementById('cesiumContainer');
    if (cesiumCont) {
      cesiumCont.addEventListener('pointerdown', function() {
        if (window.innerWidth <= 768) {
          if (sb && !sb.classList.contains('collapsed') && typeof global.toggleSidebarCollapse === 'function') {
            global.toggleSidebarCollapse();
          }
          if (global.UIOutliner && typeof global.UIOutliner.close === 'function') {
            global.UIOutliner.close();
          }
          if (typeof global.BOMTreeEngine !== 'undefined' && typeof global.BOMTreeEngine.close === 'function') {
            global.BOMTreeEngine.close();
          }
        }
      }, { passive: true });
    }

    // 7. Listener reactivo para orientación y cruce de breakpoint
    let resizeTimer = null;
    window.addEventListener('resize', function() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function() {
        const currentlyMobile = window.innerWidth <= 768;
        if (currentlyMobile !== wasMobile) {
          wasMobile = currentlyMobile;
          syncResponsiveState(currentlyMobile);
        } else if (!currentlyMobile && backdrop) {
          backdrop.classList.remove('active');
        }
      }, 140);
    }, { passive: true });
  }

  function initSidebarAndA11yHandlers() {
    const sidebar = document.getElementById('ra-sidebar');
    if (sidebar && window.innerWidth > 1024) {
      sidebar.classList.remove('collapsed');
    }

    document.addEventListener('keydown', function(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = e.target && e.target.closest ? e.target.closest('[role="button"]') : null;
      if (!target || target.tagName === 'BUTTON') return;
      if (e.key === ' ') e.preventDefault();
      target.click();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() {
        initUniversalModalHandlers();
        initMobileResponsiveBehavior();
        initUniversalFloatingDraggables();
        initSidebarAndA11yHandlers();
      });
    } else {
      initUniversalModalHandlers();
      initMobileResponsiveBehavior();
      initUniversalFloatingDraggables();
      initSidebarAndA11yHandlers();
    }
  }

  // Fallback de seguridad para ocultar pantalla de bienvenida
  if (typeof global.setTimeout === 'function') {
    global.setTimeout(hideLoading, 8000);
  }

  // ── EXPORTACIÓN DE MÓDULO Y HOOKS GLOBALES ──────────────────────────────────
  const UIViewportControls = {
    showToast,
    setLoad,
    hideLoading,
    show3DTilesLoading,
    show3DTilesError,
    dismiss3DTilesLoading,
    hide3DTilesLoading,
    showStatus,
    hideStatus,
    togglePhotorealisticPanelsTexture,
    toggleLabelsVisibility,
    toggleSettingsPopover,
    makeElementDraggable,
    bringToFront,
    initUniversalFloatingDraggables
  };

  global.UIViewportControls = UIViewportControls;
  if (!global.RA) global.RA = {};
  if (!global.RA.UI) global.RA.UI = {};
  Object.assign(global.RA.UI, UIViewportControls);

  // Hooks globales en window requeridos para eventos HTML y módulos existentes
  global.showToast = showToast;
  global.setLoad = setLoad;
  global.hideLoading = hideLoading;
  global.show3DTilesLoading = show3DTilesLoading;
  global.show3DTilesError = show3DTilesError;
  global.dismiss3DTilesLoading = dismiss3DTilesLoading;
  global.hide3DTilesLoading = hide3DTilesLoading;
  global.showStatus = showStatus;
  global.hideStatus = hideStatus;
  global.togglePhotorealisticPanelsTexture = togglePhotorealisticPanelsTexture;
  global.toggleLabelsVisibility = toggleLabelsVisibility;
  global.toggleSettingsPopover = toggleSettingsPopover;
  global.makeElementDraggable = makeElementDraggable;
  global.bringToFront = bringToFront;
  global.initUniversalFloatingDraggables = initUniversalFloatingDraggables;

})(typeof window !== 'undefined' ? window : this);
