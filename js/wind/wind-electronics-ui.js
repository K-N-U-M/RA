/**
 * ============================================================================
 * 💨 WIND ELECTRONICS & HYBRID INTEGRATION UI (SSOT) — PROYECTO RA
 * ============================================================================
 * Permite seleccionar en el Paso 4 (Ingeniería) el modo de integración híbrida
 * (AC 230 V, AC 400 V o DC 48 V bus batería) y el kit de electrónica eólica
 * (inversor/regulador + rectificador + freno reostático Dump Load), manteniendo
 * sincronizados el motor eléctrico, el semáforo de tensiones, el unifilar y el
 * presupuesto/BOM.
 * ============================================================================
 */
(function(global) {
  'use strict';

  var WIND_ELECTRONICS_KITS = [
    {
      id: 'wind_inv_ac_230_6k',
      name: 'Inversor Eólico Red 1F (230 V · ≤6 kW + Rect. + Dump)',
      coupling: 'ac_230',
      outputVoltageV: 230,
      maxKw: 6.0,
      priceEur: 1850
    },
    {
      id: 'wind_inv_ac_400_15k',
      name: 'Inversor Eólico Red 3F (400 V · ≤15 kW + Rect. + Dump)',
      coupling: 'ac_400',
      outputVoltageV: 400,
      maxKw: 15.0,
      priceEur: 2650
    },
    {
      id: 'wind_inv_ac_400_35k',
      name: 'Inversor Eólico Industrial 3F (400 V · ≤35 kW + Dump)',
      coupling: 'ac_400',
      outputVoltageV: 400,
      maxKw: 35.0,
      priceEur: 3600
    },
    {
      id: 'wind_ctrl_dc_48_6k',
      name: 'Regulador MPPT Eólico 48 V DC (Bus Batería + Dump 120%)',
      coupling: 'dc_48',
      outputVoltageV: 48,
      maxKw: 6.0,
      priceEur: 1350
    }
  ];

  function _getConfig() {
    global.solarProjectConfig = global.solarProjectConfig || {};
    if (!global.solarProjectConfig.windElectronics || typeof global.solarProjectConfig.windElectronics !== 'object') {
      global.solarProjectConfig.windElectronics = { coupling: 'auto', kitId: 'auto' };
    }
    return global.solarProjectConfig.windElectronics;
  }

  function _getActiveTurbines() {
    if (!Array.isArray(global.windTurbines)) return [];
    return global.windTurbines.filter(function(t) {
      return t && (!t.operationalState || t.operationalState.enabled !== false);
    });
  }

  function getKitById(kitId) {
    if (!kitId || kitId === 'auto') return null;
    for (var i = 0; i < WIND_ELECTRONICS_KITS.length; i++) {
      if (WIND_ELECTRONICS_KITS[i].id === kitId) return WIND_ELECTRONICS_KITS[i];
    }
    return null;
  }

  /**
   * Resuelve la tensión de salida efectiva (48 / 230 / 400 V) de una turbina
   * respetando la elección del usuario en Paso 4 (si coupling !== 'auto').
   */
  function resolveEffectiveWindVoltage(turbineInstance, catalogItem) {
    var cfg = _getConfig();
    var kit = getKitById(cfg.kitId);
    if (cfg.coupling === 'ac_230') return 230;
    if (cfg.coupling === 'ac_400') return 400;
    if (cfg.coupling === 'dc_48') return 48;
    if (kit && kit.outputVoltageV) return kit.outputVoltageV;

    var cat = catalogItem || (turbineInstance && turbineInstance._catalog) || {};
    var elec = cat.electrical || {};
    if (Number(elec.outputVoltageV) > 0) return Number(elec.outputVoltageV);
    var ratedW = Number(cat.ratedPowerW) || (turbineInstance && turbineInstance.ratedPowerKw ? turbineInstance.ratedPowerKw * 1000 : 10000);
    return ratedW >= 8000 ? 400 : 230;
  }

  /**
   * Resuelve el coste unitario de la electrónica eólica (inversor/regulador + dump load)
   * si el usuario eligió un kit específico; si está en 'auto' devuelve null para usar el paramétrico.
   */
  function resolveSelectedKitPriceEur() {
    var cfg = _getConfig();
    var kit = getKitById(cfg.kitId);
    return kit ? kit.priceEur : null;
  }

  function _notifyHybridRecalc() {
    var didRender = false;
    try {
      if (global.RAWind && global.RAWind.Entity && typeof global.RAWind.Entity.recalculateAllEngineering === 'function') {
        global.RAWind.Entity.recalculateAllEngineering();
      }
    } catch (_) {}
    try {
      if (typeof global.step3UpdateHardwareSelection === 'function') {
        global.step3UpdateHardwareSelection();
        didRender = true;
      } else if (typeof global.wpUpdateInverterSmartAssistantUI === 'function') {
        global.wpUpdateInverterSmartAssistantUI();
        didRender = true;
      }
    } catch (_) {}
    try {
      if (typeof global.raUpdateEnergyHUD === 'function') global.raUpdateEnergyHUD();
      if (global.RAProjectStatusHUD && typeof global.RAProjectStatusHUD.update === 'function') global.RAProjectStatusHUD.update();
    } catch (_) {}
    if (!didRender) renderStep4Card();
  }

  function onCouplingChange(val) {
    var cfg = _getConfig();
    cfg.coupling = val || 'auto';
    // Si vuelve a Automático o el kit elegido es incompatible con el nuevo acoplamiento, liberar kit a auto
    var kit = getKitById(cfg.kitId);
    if (cfg.coupling === 'auto' || (kit && kit.coupling !== cfg.coupling)) {
      cfg.kitId = 'auto';
    }
    _notifyHybridRecalc();
  }

  function onKitChange(val) {
    var cfg = _getConfig();
    cfg.kitId = val || 'auto';
    var kit = getKitById(cfg.kitId);
    if (kit) {
      cfg.coupling = kit.coupling;
    }
    _notifyHybridRecalc();
  }

  function _ensureCardContainer() {
    var existing = document.getElementById('step4-wind-electronics-card');
    if (existing) return existing;
    var windPanel = document.getElementById('wp-step4-wind-panel');
    if (windPanel && windPanel.parentNode) {
      var divW = document.createElement('div');
      divW.id = 'step4-wind-electronics-card';
      divW.style.cssText = 'margin-bottom:8px;display:none;';
      windPanel.parentNode.insertBefore(divW, windPanel);
      return divW;
    }
    var anchor = document.getElementById('step3-inverter-smart-assistant');
    if (!anchor || !anchor.parentNode) return null;
    var div = document.createElement('div');
    div.id = 'step4-wind-electronics-card';
    div.style.cssText = 'margin-top:8px;display:none;';
    anchor.parentNode.insertBefore(div, anchor.nextSibling);
    return div;
  }

  function renderStep4Card() {
    var box = _ensureCardContainer();
    if (!box) return;
    var active = _getActiveTurbines();
    if (active.length === 0) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }

    var cfg = _getConfig();
    var totalKw = 0;
    var maxUnitKw = 0;
    var totalDumpKw = 0;
    var maxSecMm2 = 6;
    var maxLenM = 0;
    var effV = 400;

    var elecApi = (global.RAWind && global.RAWind.Electrical && typeof global.RAWind.Electrical.evaluateTurbineElectrical === 'function')
      ? global.RAWind.Electrical
      : null;

    active.forEach(function(wt, idx) {
      var rep = elecApi ? elecApi.evaluateTurbineElectrical(wt) : (wt._electricalReport || null);
      var cat = wt._catalog || {};
      var pKw = cat.ratedPowerW ? (cat.ratedPowerW / 1000) : (wt.ratedPowerKw || 3.0);
      totalKw += pKw;
      if (pKw > maxUnitKw) maxUnitKw = pKw;
      if (idx === 0) effV = rep ? rep.outputVoltageV : resolveEffectiveWindVoltage(wt, cat);
      totalDumpKw += (rep && rep.dumpLoad) ? Number(rep.dumpLoad.requiredPowerKw) : (pKw * 1.2);
      if (rep && rep.cable) {
        if (rep.cable.sectionMm2 > maxSecMm2) maxSecMm2 = rep.cable.sectionMm2;
        if (rep.cable.lengthM > maxLenM) maxLenM = rep.cable.lengthM;
      }
    });

    var selKit = getKitById(cfg.kitId);
    var kitUndersized = Boolean(selKit && maxUnitKw > selKit.maxKw);
    var isDc = effV <= 120;
    var kitOptions = '<option value="auto"' + (cfg.kitId === 'auto' ? ' selected' : '') + '>Automático según turbina (paramétrico)</option>';
    WIND_ELECTRONICS_KITS.forEach(function(k) {
      var sel = (cfg.kitId === k.id) ? ' selected' : '';
      kitOptions += '<option value="' + k.id + '"' + sel + '>' + k.name + ' · ' + k.priceEur.toLocaleString('es-ES') + ' €</option>';
    });

    var couplingBadge = isDc
      ? 'BUS CC ' + effV + ' V → BATERÍA'
      : ('BUS AC ' + effV + ' V (' + (effV >= 380 ? '3F+N' : '1F+N') + ') → CUADRO COMÚN');

    var undersizedBanner = kitUndersized
      ? '<div style="font-size:9.5px;line-height:1.3;color:#FECACA;font-weight:700;padding:4px 7px;border-radius:4px;background:rgba(239,68,68,0.18);border:1px solid #EF4444;">⛔ Kit infradimensionado: turbina de ' + maxUnitKw.toFixed(1) + ' kW supera el límite del kit (' + selKit.maxKw.toFixed(1) + ' kW). Selecciona un kit de mayor potencia o modo Automático.</div>'
      : '';

    box.style.display = 'block';
    box.innerHTML =
      '<div style="background:rgba(14,165,233,0.09);border:1px solid ' + (kitUndersized ? '#EF4444' : 'rgba(56,189,248,0.4)') + ';border-radius:7px;padding:8px 9px;display:flex;flex-direction:column;gap:6px;">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
          '<span style="font-size:10px;font-weight:900;color:#38BDF8;letter-spacing:0.2px;">💨 ELECTRÓNICA EÓLICA E INTEGRACIÓN HÍBRIDA (' + active.length + ' ud · ' + totalKw.toFixed(1) + ' kW)</span>' +
          '<span style="background:rgba(14,165,233,0.22);color:#BAE6FD;font-size:8.5px;font-weight:800;padding:1px 6px;border-radius:4px;white-space:nowrap;">' + couplingBadge + '</span>' +
        '</div>' +
        undersizedBanner +
        '<div style="display:grid;grid-template-columns:1fr;gap:5px;">' +
          '<label style="font-size:9px;color:#CBD5E1;font-weight:700;display:flex;flex-direction:column;gap:2px;">' +
            'Modo de integración eléctrica (independiente del inversor solar):' +
            '<select id="step4-wind-coupling-sel" onchange="window.RAWindElectronicsUI && window.RAWindElectronicsUI.onCouplingChange(this.value)" style="width:100%;padding:4px 6px;font-size:10px;border-radius:5px;border:1px solid rgba(56,189,248,0.35);background:#0F172A;color:#F8FAFC;">' +
              '<option value="auto"' + (cfg.coupling === 'auto' ? ' selected' : '') + '>Automático (según ficha de cada turbina)</option>' +
              '<option value="ac_230"' + (cfg.coupling === 'ac_230' ? ' selected' : '') + '>Acoplamiento en Alterna 230 V (1F · Bus AC Común)</option>' +
              '<option value="ac_400"' + (cfg.coupling === 'ac_400' ? ' selected' : '') + '>Acoplamiento en Alterna 400 V (3F · Bus AC Común)</option>' +
              '<option value="dc_48"' + (cfg.coupling === 'dc_48' ? ' selected' : '') + '>Acoplamiento en Continua 48 V DC (Bus Batería LV)</option>' +
            '</select>' +
          '</label>' +
          '<label style="font-size:9px;color:#CBD5E1;font-weight:700;display:flex;flex-direction:column;gap:2px;">' +
            'Kit de electrónica eólica (inversor / regulador + rectificador + Dump Load):' +
            '<select id="step4-wind-kit-sel" onchange="window.RAWindElectronicsUI && window.RAWindElectronicsUI.onKitChange(this.value)" style="width:100%;padding:4px 6px;font-size:10px;border-radius:5px;border:1px solid rgba(56,189,248,0.35);background:#0F172A;color:#F8FAFC;">' +
              kitOptions +
            '</select>' +
          '</label>' +
        '</div>' +
        '<div style="font-size:9px;color:#CBD5E1;line-height:1.35;background:rgba(15,23,42,0.45);border-radius:5px;padding:5px 7px;display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;">' +
          '<span>🛑 Freno Dump Load: <b style="color:#FCA5A5;">' + totalDumpKw.toFixed(1) + ' kW</b></span>' +
          '<span>🔌 Cable torre: <b style="color:#7DD3FC;">' + maxSecMm2 + ' mm²</b>' + (maxLenM > 0 ? (' (' + maxLenM + ' m)') : '') + '</span>' +
          '<span>🛡️ Prot.: <b style="color:#6EE7B7;">' + (isDc ? 'Secc. CC + gPV' : 'PIA + ID Cl.B + SPD T1+2') + '</b></span>' +
        '</div>' +
      '</div>';
  }

  var api = {
    WIND_ELECTRONICS_KITS: WIND_ELECTRONICS_KITS,
    getKitById: getKitById,
    resolveEffectiveWindVoltage: resolveEffectiveWindVoltage,
    resolveSelectedKitPriceEur: resolveSelectedKitPriceEur,
    onCouplingChange: onCouplingChange,
    onKitChange: onKitChange,
    renderStep4Card: renderStep4Card
  };

  global.RAWindElectronicsUI = api;
  global.RAWind = global.RAWind || {};
  global.RAWind.ElectronicsUI = api;
})(typeof window !== 'undefined' ? window : globalThis);
