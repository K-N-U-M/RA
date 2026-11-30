// js/ra-credentials-prompt.js — Gestión local de credenciales (Cesium Ion + Google Maps 3D + Gemini AI)
(function (global) {
  'use strict';

  var LS_CESIUM = 'ra_env_cesium_token';
  var LS_GOOGLE = 'ra_env_google_maps_key';
  var LS_GEMINI = 'ra_gemini_api_key';
  var _dismissed = false;

  function _decodeGemini(raw) {
    if (!raw || typeof raw !== 'string') return '';
    if (raw.indexOf('enc:') === 0) {
      try { return decodeURIComponent(escape(global.atob(raw.slice(4)))).trim(); }
      catch (e) { return raw.slice(4).trim(); }
    }
    return raw.trim();
  }

  function _encodeGemini(k) {
    try { return 'enc:' + global.btoa(unescape(encodeURIComponent(k))); }
    catch (e) { return k; }
  }

  function _readGeminiFromStorage() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(LS_GEMINI) : '';
      return _decodeGemini(raw);
    } catch (e) { return ''; }
  }

  function hydrateFromStorage() {
    global.RA_ENV = global.RA_ENV || {};
    try {
      var savedCesium = global.localStorage ? global.localStorage.getItem(LS_CESIUM) : '';
      var savedGoogle = global.localStorage ? global.localStorage.getItem(LS_GOOGLE) : '';
      var savedGemini = _readGeminiFromStorage();
      if (!global.RA_ENV.cesiumIon && !global.RA_ENV.CESIUM_ION_TOKEN && savedCesium) {
        global.RA_ENV.cesiumIon = savedCesium.trim();
        global.RA_ENV.CESIUM_ION_TOKEN = savedCesium.trim();
      }
      if (!global.RA_ENV.googleMaps && !global.RA_ENV.GOOGLE_MAPS_API_KEY && savedGoogle) {
        global.RA_ENV.googleMaps = savedGoogle.trim();
        global.RA_ENV.GOOGLE_MAPS_API_KEY = savedGoogle.trim();
      }
      if (!global.RA_ENV.geminiApiKey && !global.RA_ENV.gemini && savedGemini) {
        global.RA_ENV.geminiApiKey = savedGemini;
      }
      var resolvedGemini = (global.RA_ENV.geminiApiKey || global.RA_ENV.gemini || savedGemini || '').trim();
      if (resolvedGemini) {
        global.RA = global.RA || {};
        if (!global.RA.geminiApiKey) global.RA.geminiApiKey = resolvedGemini;
      }
    } catch (e) {
      if (global.console && global.console.debug) global.console.debug('[RA Credentials] localStorage no disponible:', e);
    }
  }

  function hasMapCredentials() {
    var env = global.RA_ENV || {};
    return Boolean(
      ((env.cesiumIon || env.CESIUM_ION_TOKEN) && String(env.cesiumIon || env.CESIUM_ION_TOKEN).trim().length > 5) ||
      ((env.googleMaps || env.GOOGLE_MAPS_API_KEY) && String(env.googleMaps || env.GOOGLE_MAPS_API_KEY).trim().length > 5)
    );
  }

  function hasGeminiCredentials() {
    var env = global.RA_ENV || {};
    var k = env.geminiApiKey || env.gemini || (global.RA && global.RA.geminiApiKey) || _readGeminiFromStorage() || '';
    return String(k).trim().length > 5;
  }

  function hasRequiredCredentials() {
    return hasMapCredentials() && hasGeminiCredentials();
  }

  function saveCredentials(cesiumToken, googleKey, geminiKey) {
    global.RA_ENV = global.RA_ENV || {};
    var c = String(cesiumToken || '').trim();
    var g = String(googleKey || '').trim();
    var a = String(geminiKey || '').trim();
    if (c) {
      global.RA_ENV.cesiumIon = c;
      global.RA_ENV.CESIUM_ION_TOKEN = c;
    }
    if (g) {
      global.RA_ENV.googleMaps = g;
      global.RA_ENV.GOOGLE_MAPS_API_KEY = g;
    }
    if (a) {
      global.RA_ENV.geminiApiKey = a;
      global.RA = global.RA || {};
      global.RA.geminiApiKey = a;
    }
    try {
      if (global.localStorage) {
        if (c) global.localStorage.setItem(LS_CESIUM, c);
        if (g) global.localStorage.setItem(LS_GOOGLE, g);
        if (a) {
          if (global.RA && typeof global.RA.setGeminiApiKey === 'function') {
            global.RA.setGeminiApiKey(a);
          } else {
            global.localStorage.setItem(LS_GEMINI, _encodeGemini(a));
          }
        }
      }
    } catch (e) {
      if (global.showToast) global.showToast('No se pudieron guardar las credenciales en localStorage.', 'warning');
    }
  }

  function openModal() {
    if (typeof document === 'undefined' || !document.body) return;
    var existing = document.getElementById('ra-credentials-gate');
    if (existing) {
      existing.style.display = 'flex';
      return;
    }

    var env = global.RA_ENV || {};
    var overlay = document.createElement('div');
    overlay.id = 'ra-credentials-gate';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Configurar credenciales de la aplicación');
    overlay.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483647 !important',
      'background:rgba(231,234,238,0.8)', 'backdrop-filter:blur(8px)',
      'display:flex', 'align-items:center', 'justify-content:center', 'padding:16px',
      'font-family:var(--font-sans, Inter, system-ui, sans-serif)'
    ].join(';');

    var card = document.createElement('div');
    card.style.cssText = [
      'width:100%', 'max-width:460px', 'background:#f3f5f8', 'color:#382a21',
      'border:1px solid rgba(255,255,255,0.75)', 'border-radius:16px',
      'padding:22px', 'box-shadow:10px 10px 24px rgba(163,173,188,0.48),-10px -10px 24px rgba(255,255,255,0.9)'
    ].join(';');

    card.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">' +
        '<h3 style="margin:0;font-size:16px;font-weight:700;color:#e8a204;">Credenciales de Acceso</h3>' +
        '<button type="button" id="ra-cred-close" aria-label="Cerrar" style="background:transparent;border:none;color:#57606a;font-size:20px;cursor:pointer;line-height:1;">&times;</button>' +
      '</div>' +
      '<p style="margin:0 0 14px;font-size:12.5px;line-height:1.5;color:#57606a;">' +
        'Introduce las claves que falten para el mapa 3D y las funciones de IA (buscador y facturas). Se guardarán únicamente en tu navegador (<strong style="color:#382a21;">localStorage</strong>) y nunca se subirán al repositorio.' +
      '</p>' +
      '<label style="display:block;font-size:12px;font-weight:600;color:#382a21;margin-bottom:4px;">Cesium Ion Token</label>' +
      '<input id="ra-cred-cesium" type="password" autocomplete="off" placeholder="eyJhbGciOi..." style="width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:12px;border-radius:8px;border:1px solid rgba(255,255,255,0.6);background:#dfe3e8;color:#382a21;box-shadow:inset 2px 2px 5px rgba(163,173,188,0.45),inset -2px -2px 5px rgba(255,255,255,0.8);font-size:12.5px;">' +
      '<label style="display:block;font-size:12px;font-weight:600;color:#382a21;margin-bottom:4px;">Google Maps 3D API Key</label>' +
      '<input id="ra-cred-google" type="password" autocomplete="off" placeholder="AIzaSy..." style="width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:12px;border-radius:8px;border:1px solid rgba(255,255,255,0.6);background:#dfe3e8;color:#382a21;box-shadow:inset 2px 2px 5px rgba(163,173,188,0.45),inset -2px -2px 5px rgba(255,255,255,0.8);font-size:12.5px;">' +
      '<label style="display:block;font-size:12px;font-weight:600;color:#382a21;margin-bottom:4px;">Gemini AI API Key (Buscador IA y Facturas)</label>' +
      '<input id="ra-cred-gemini" type="password" autocomplete="off" placeholder="AIzaSy..." style="width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:16px;border-radius:8px;border:1px solid rgba(255,255,255,0.6);background:#dfe3e8;color:#382a21;box-shadow:inset 2px 2px 5px rgba(163,173,188,0.45),inset -2px -2px 5px rgba(255,255,255,0.8);font-size:12.5px;">' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
        '<button type="button" id="ra-cred-skip" style="padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.7);background:#ebedf0;color:#57606a;box-shadow:3px 3px 6px rgba(163,173,188,0.35),-3px -3px 6px rgba(255,255,255,0.8);font-size:12px;cursor:pointer;">Continuar sin configurar</button>' +
        '<button type="button" id="ra-cred-save" style="padding:8px 14px;border-radius:8px;border:none;background:#e8a204;color:#fff;box-shadow:3px 3px 8px rgba(232, 162, 4,0.3);font-weight:600;font-size:12.5px;cursor:pointer;">Guardar y continuar</button>' +
      '</div>';

    overlay.appendChild(card);
    document.body.appendChild(overlay);

    var inpC = document.getElementById('ra-cred-cesium');
    var inpG = document.getElementById('ra-cred-google');
    var inpA = document.getElementById('ra-cred-gemini');
    if (inpC && (env.cesiumIon || env.CESIUM_ION_TOKEN)) inpC.value = env.cesiumIon || env.CESIUM_ION_TOKEN;
    if (inpG && (env.googleMaps || env.GOOGLE_MAPS_API_KEY)) inpG.value = env.googleMaps || env.GOOGLE_MAPS_API_KEY;
    var existingGemini = env.geminiApiKey || env.gemini || (global.RA && global.RA.geminiApiKey) || _readGeminiFromStorage();
    if (inpA && existingGemini) inpA.value = existingGemini;

    document.getElementById('ra-cred-close').onclick = function () { _dismissed = true; overlay.style.display = 'none'; };
    document.getElementById('ra-cred-skip').onclick = function () { _dismissed = true; overlay.style.display = 'none'; };
    document.getElementById('ra-cred-save').onclick = function () {
      var cVal = inpC ? inpC.value.trim() : '';
      var gVal = inpG ? inpG.value.trim() : '';
      var aVal = inpA ? inpA.value.trim() : '';
      if (!cVal && !gVal && !aVal) {
        if (global.showToast) global.showToast('Introduce al menos una clave de acceso.', 'warning');
        return;
      }
      saveCredentials(cVal, gVal, aVal);
      overlay.style.display = 'none';
      if (global.location && typeof global.location.reload === 'function') {
        global.location.reload();
      }
    };
  }

  // Hidratar síncronamente antes de que viewer.js y company-branding.js lean window.RA_ENV
  hydrateFromStorage();

  if (typeof document !== 'undefined') {
    var checkAndPrompt = function () {
      if (_dismissed) return;
      if (!hasRequiredCredentials()) {
        openModal();
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', checkAndPrompt);
    } else {
      checkAndPrompt();
    }
    global.addEventListener('load', checkAndPrompt);
  }

  global.RACredentials = {
    hydrateFromStorage: hydrateFromStorage,
    hasRequiredCredentials: hasRequiredCredentials,
    saveCredentials: saveCredentials,
    openModal: openModal
  };
})(typeof window !== 'undefined' ? window : globalThis);
