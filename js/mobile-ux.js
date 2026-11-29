/**
 * js/mobile-ux.js
 * Experiencia móvil ejecutiva (Bottom Sheet deslizable, cabecera compacta,
 * menú de acciones agrupado y lenguaje táctil).
 * ESTRICTAMENTE INACTIVO EN PC / ESCRITORIO (>768px landscape o puntero fino).
 */
(function (global) {
  'use strict';

  var STEP_NAMES = {
    1: 'Emplazamiento',
    2: 'Campo Solar',
    3: 'Análisis',
    4: 'Ingeniería',
    5: 'Entrega'
  };

  var STEP_FULL_LABELS = {
    'wp-step-1-btn': 'Emplazamiento',
    'wp-step-2-btn': 'Campo Solar',
    'wp-step-3-btn': 'Análisis',
    'wp-step-4-btn': 'Ingeniería',
    'wp-step-5-btn': 'Entrega'
  };

  var _origStepTitles = {};
  var _origWorkplaneText = null;
  var _mobileModeActive = false;
  var _initialized = false;

  function isMobileViewport() {
    if (typeof window === 'undefined') return false;
    var w = window.innerWidth;
    var h = window.innerHeight;
    if (w <= 768) return true;
    // Detecta smartphones en vertical incluso si Chrome fuerza "Sitio para ordenadores" (~980px)
    var isPortrait = h > w;
    var hasTouch = (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    return (w <= 1024 && isPortrait && hasTouch);
  }

  function getActiveStepNumber() {
    var active = document.querySelector('.wp-step-btn.active');
    if (active && active.id) {
      var m = active.id.match(/wp-step-(\d)-btn/);
      if (m) return parseInt(m[1], 10);
    }
    return 1;
  }

  function updateMobileStepPill() {
    var pill = document.getElementById('ra-mobile-sheet-trigger');
    if (!pill) return;
    var stepNum = getActiveStepNumber();
    var lbl = pill.querySelector('.ra-mob-step-label');
    if (lbl) {
      lbl.textContent = 'Paso ' + stepNum + '/5';
    }
    // Auto-centrar el paso activo en la tira horizontal del stepper
    if (_mobileModeActive) {
      var activeBtn = document.querySelector('.wp-step-btn.active');
      if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
        try {
          activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch (e) {}
      }
    }
  }

  function ensureMobileChrome() {
    if (!document.body) return;

    // 1. Barra superior flotante limpia: Logo + Buscador directo + Menú ☰
    if (!document.getElementById('ra-mobile-topbar')) {
      var topbar = document.createElement('div');
      topbar.id = 'ra-mobile-topbar';
      topbar.innerHTML =
        '<img src="assets/ra-logo.png?v=20261105b" alt="RA" class="ra-mob-top-logo">' +
        '<button type="button" id="ra-mob-top-search-btn" class="ra-mob-top-search" aria-label="Buscar dirección">' +
          '<span>🔍</span><span>Buscar dirección o catastro…</span>' +
        '</button>' +
        '<button type="button" id="ra-mob-top-menu-btn" class="ra-mob-top-menu" aria-label="Menú de proyecto">' +
          '☰' +
        '</button>';
      document.body.appendChild(topbar);

      // Menú desplegable compacto (agrupa Guardar, Nube, Abrir, Catálogo y Atajos)
      var drawer = document.createElement('div');
      drawer.id = 'ra-mobile-actions-popover';
      drawer.innerHTML =
        '<button type="button" data-mob-act="save">💾 Guardar proyecto</button>' +
        '<button type="button" data-mob-act="cloud">☁️ Nube Firebase</button>' +
        '<button type="button" data-mob-act="open">📂 Abrir proyecto</button>' +
        '<button type="button" data-mob-act="catalog">⚙️ Catálogo de equipos</button>' +
        '<button type="button" data-mob-act="help">⌨️ Ayuda y atajos</button>';
      document.body.appendChild(drawer);

      var searchBtn = document.getElementById('ra-mob-top-search-btn');
      if (searchBtn) {
        searchBtn.addEventListener('click', function () {
          closeMobileActionsMenu();
          openMobileSheet(true);
          setTimeout(function () {
            var inp = document.getElementById('ra-search-input');
            if (inp) { inp.focus(); }
          }, 260);
        });
      }

      var menuBtn = document.getElementById('ra-mob-top-menu-btn');
      if (menuBtn) {
        menuBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          drawer.classList.toggle('open');
        });
      }

      drawer.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('button[data-mob-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-mob-act');
        closeMobileActionsMenu();
        if (act === 'save' && typeof global.raSaveProjectToFile === 'function') global.raSaveProjectToFile(false);
        else if (act === 'cloud' && global.RAFirebaseService) global.RAFirebaseService.openConfigModal();
        else if (act === 'open' && typeof global.raShowProjectsModal === 'function') global.raShowProjectsModal();
        else if (act === 'catalog' && typeof global.openEquipmentCatalogModal === 'function') global.openEquipmentCatalogModal();
        else if (act === 'help' && typeof global.openShortcutsHelpModal === 'function') global.openShortcutsHelpModal();
      });

      document.addEventListener('click', function (e) {
        if (!drawer.classList.contains('open')) return;
        if (!drawer.contains(e.target) && e.target.id !== 'ra-mob-top-menu-btn') {
          closeMobileActionsMenu();
        }
      });
    }

    // 2. Pastilla inferior en zona del pulgar para abrir el cajón de diseño
    if (!document.getElementById('ra-mobile-sheet-trigger')) {
      var trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.id = 'ra-mobile-sheet-trigger';
      trigger.setAttribute('aria-label', 'Abrir panel de diseño');
      trigger.innerHTML =
        '<span class="ra-mob-step-dot"></span>' +
        '<span class="ra-mob-step-label">Paso 1/5</span>' +
        '<span class="ra-mob-step-chev">▲</span>';
      document.body.appendChild(trigger);

      trigger.addEventListener('click', function () {
        closeMobileActionsMenu();
        openMobileSheet(false);
      });
    }

    // 3. Asa táctil deslizable + botón cerrar en la parte superior del Bottom Sheet (#ra-sidebar)
    var sb = document.getElementById('ra-sidebar');
    if (sb && !document.getElementById('ra-mobile-sheet-handle')) {
      var handle = document.createElement('div');
      handle.id = 'ra-mobile-sheet-handle';
      handle.setAttribute('role', 'button');
      handle.setAttribute('tabindex', '0');
      handle.setAttribute('aria-label', 'Expandir o contraer panel');
      handle.innerHTML = '<span class="ra-sheet-pill"></span>';
      sb.insertBefore(handle, sb.firstChild);

      // Tap en el asa alterna mitad (62dvh) ↔ completo (88dvh)
      handle.addEventListener('click', function () {
        if (!_mobileModeActive) return;
        sb.classList.toggle('sheet-full');
      });

      // Gesto deslizar verticalmente (swipe up = full, swipe down = half o cerrar)
      var startY = 0;
      handle.addEventListener('touchstart', function (e) {
        if (!_mobileModeActive || !e.touches || !e.touches[0]) return;
        startY = e.touches[0].clientY;
      }, { passive: true });

      handle.addEventListener('touchend', function (e) {
        if (!_mobileModeActive || !e.changedTouches || !e.changedTouches[0]) return;
        var dy = e.changedTouches[0].clientY - startY;
        if (dy < -45) {
          sb.classList.add('sheet-full');
        } else if (dy > 55) {
          if (sb.classList.contains('sheet-full')) {
            sb.classList.remove('sheet-full');
          } else {
            closeMobileSheet();
          }
        }
      }, { passive: true });
    }

    // Botón cerrar (✕) visible dentro de la cabecera del sheet en móvil
    var sbActions = document.querySelector('#ra-sidebar .sb-header-actions');
    if (sbActions && !document.getElementById('ra-mobile-sheet-close')) {
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'ra-mobile-sheet-close';
      closeBtn.className = 'ra-mob-sheet-close-btn';
      closeBtn.setAttribute('aria-label', 'Minimizar panel al mapa 3D');
      closeBtn.textContent = '✕';
      closeBtn.addEventListener('click', closeMobileSheet);
      sbActions.appendChild(closeBtn);
    }
  }

  function closeMobileActionsMenu() {
    var drawer = document.getElementById('ra-mobile-actions-popover');
    if (drawer) drawer.classList.remove('open');
  }

  function openMobileSheet(full) {
    var sb = document.getElementById('ra-sidebar');
    if (!sb) return;
    if (sb.classList.contains('collapsed')) {
      if (typeof global.toggleSidebarCollapse === 'function') {
        global.toggleSidebarCollapse();
      } else {
        sb.classList.remove('collapsed');
        document.body.classList.add('sb-open');
      }
    }
    if (full) sb.classList.add('sheet-full');
    else sb.classList.remove('sheet-full');
    updateMobileStepPill();
  }

  function closeMobileSheet() {
    var sb = document.getElementById('ra-sidebar');
    if (!sb) return;
    sb.classList.remove('sheet-full');
    if (!sb.classList.contains('collapsed')) {
      if (typeof global.toggleSidebarCollapse === 'function') {
        global.toggleSidebarCollapse();
      } else {
        sb.classList.add('collapsed');
        document.body.classList.remove('sb-open');
      }
    }
  }

  function applyTouchCopy(isMobile) {
    // 1. Cambiar "CLIC EN 3 PUNTOS" -> "TOCA 3 PUNTOS" solo en móvil
    var wpBtn = document.getElementById('btn-create-workplane');
    if (wpBtn) {
      var span = wpBtn.querySelector('span');
      if (span) {
        if (_origWorkplaneText === null) _origWorkplaneText = span.innerHTML;
        if (isMobile) {
          span.innerHTML = _origWorkplaneText.replace(/CLIC EN 3 PUNTOS/i, 'TOCA 3 PUNTOS');
        } else {
          span.innerHTML = _origWorkplaneText;
        }
      }
    }

    // 2. Nombres completos legibles en el stepper horizontal solo en móvil
    Object.keys(STEP_FULL_LABELS).forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      var titleEl = btn.querySelector('.wp-step-title');
      if (!titleEl) return;
      if (!_origStepTitles[id]) _origStepTitles[id] = titleEl.innerHTML;
      if (isMobile) {
        var icon = titleEl.querySelector('svg, i');
        var iconHtml = icon ? icon.outerHTML + ' ' : '';
        titleEl.innerHTML = iconHtml + STEP_FULL_LABELS[id];
      } else {
        titleEl.innerHTML = _origStepTitles[id];
      }
    });
  }

  function syncMode() {
    var nowMobile = isMobileViewport();
    if (nowMobile === _mobileModeActive && _initialized) {
      if (nowMobile) updateMobileStepPill();
      return;
    }
    _mobileModeActive = nowMobile;
    _initialized = true;

    if (nowMobile) {
      document.body.classList.add('ra-mobile-mode');
      ensureMobileChrome();
      applyTouchCopy(true);
      // En móvil arrancamos mostrando la cubierta 3D al 100% (cajón plegado)
      var sb = document.getElementById('ra-sidebar');
      if (sb && !sb.classList.contains('collapsed')) {
        sb.classList.add('collapsed');
        document.body.classList.remove('sb-open');
      }
      var backdrop = document.getElementById('ra-mobile-sidebar-backdrop');
      if (backdrop) backdrop.classList.remove('active');
      updateMobileStepPill();
    } else {
      document.body.classList.remove('ra-mobile-mode');
      closeMobileActionsMenu();
      var sbDesk = document.getElementById('ra-sidebar');
      if (sbDesk) sbDesk.classList.remove('sheet-full');
      applyTouchCopy(false);
    }
  }

  function bindStepObserver() {
    var stepper = document.getElementById('wp-stepper-fixed-container');
    if (stepper) {
      stepper.addEventListener('click', function () {
        setTimeout(updateMobileStepPill, 60);
      }, { passive: true });
    }
    // Replegar cajón o simulador solar al tocar el mapa 3D cuando está abierto en móvil
    var cesiumCont = document.getElementById('cesiumContainer');
    if (cesiumCont) {
      cesiumCont.addEventListener('pointerdown', function () {
        if (_mobileModeActive) {
          closeMobileActionsMenu();
          closeMobileSheet();
          var solarHud = document.getElementById('ra-solar-time-hud');
          if (solarHud && !solarHud.classList.contains('solar-hud-minimized')) {
            if (typeof global.toggleSolarHUD === 'function') global.toggleSolarHUD(false);
            else solarHud.classList.add('solar-hud-minimized');
          }
        }
      }, { passive: true });
    }

    // Deslizar hacia abajo en la cabecera del Simulador Solar para cerrarlo en móvil
    var solarHudEl = document.getElementById('ra-solar-time-hud');
    if (solarHudEl) {
      var sStartY = 0;
      solarHudEl.addEventListener('touchstart', function (e) {
        if (!_mobileModeActive || !e.touches || !e.touches[0]) return;
        sStartY = e.touches[0].clientY;
      }, { passive: true });
      solarHudEl.addEventListener('touchend', function (e) {
        if (!_mobileModeActive || !e.changedTouches || !e.changedTouches[0]) return;
        if (e.changedTouches[0].clientY - sStartY > 70 && solarHudEl.scrollTop <= 2) {
          if (typeof global.toggleSolarHUD === 'function') global.toggleSolarHUD(false);
          else solarHudEl.classList.add('solar-hud-minimized');
        }
      }, { passive: true });

      var minBtn = solarHudEl.querySelector('.solar-hud-min-btn');
      if (minBtn && !minBtn.dataset.origHtml) {
        minBtn.dataset.origHtml = minBtn.innerHTML;
      }
      if (minBtn && _mobileModeActive) {
        minBtn.textContent = '✕';
      }
    }
  }

  function init() {
    syncMode();
    bindStepObserver();
    var timer = null;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(syncMode, 150);
    }, { passive: true });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  global.RAMobileUX = {
    isMobile: isMobileViewport,
    openSheet: openMobileSheet,
    closeSheet: closeMobileSheet,
    sync: syncMode
  };
})(typeof window !== 'undefined' ? window : globalThis);
