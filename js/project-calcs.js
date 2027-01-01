// ============================================================================
// js/project-calcs.js - Single Source of Truth (SSOT) para Cálculos del Proyecto
// Arquitectura AAA v3.0 - Extraído de index.html
// ============================================================================

(function(root) {
  'use strict';

function getProjectCalcs() {
  const tit = (typeof readTitular === 'function') ? readTitular() : {};

  const pa = (typeof polygonAnalysis === 'function') ? polygonAnalysis() : null;
  let area3D = 0;
  if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
    WP.polylines.forEach(poly => {
      const pInf = poly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(poly.points, poly) : null);
      if (pInf && typeof pInf.area3D === 'number' && pInf.area3D > 0) {
        area3D += pInf.area3D;
      } else if (typeof polygonAnalysis === 'function' && Array.isArray(poly.points) && poly.points.length >= 3) {
        const polyAnalysis = polygonAnalysis(poly.points);
        if (polyAnalysis && polyAnalysis.area3D) area3D += polyAnalysis.area3D;
      }
    });
  }
  if (area3D <= 0) {
    area3D = pa ? pa.area3D : 0;
  }
  const _scProj = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : null;
  const _invEq = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : null;
  const _lastRI = (typeof window !== 'undefined' && window.lastRoofInfo) ? window.lastRoofInfo : null;
  let latDeg = (pa && typeof pa.latDeg === 'number') ? pa.latDeg : null;
  let lonDeg = (pa && typeof pa.lonDeg === 'number') ? pa.lonDeg : null;
  if (latDeg === null && _lastRI && typeof _lastRI.latDeg === 'number') latDeg = _lastRI.latDeg;
  if (lonDeg === null && _lastRI && typeof _lastRI.lonDeg === 'number') lonDeg = _lastRI.lonDeg;
  if (latDeg === null && _scProj && typeof (_scProj.latitude ?? _scProj.lat) === 'number') latDeg = _scProj.latitude ?? _scProj.lat;
  if (lonDeg === null && _scProj && typeof (_scProj.longitude ?? _scProj.lon ?? _scProj.lng) === 'number') lonDeg = _scProj.longitude ?? _scProj.lon ?? _scProj.lng;
  if (latDeg === null && _invEq && _invEq.carto && typeof _invEq.carto.latitude === 'number') latDeg = _invEq.carto.latitude;
  if (lonDeg === null && _invEq && _invEq.carto && typeof _invEq.carto.longitude === 'number') lonDeg = _invEq.carto.longitude;
  if (latDeg === null) latDeg = 40.4;
  if (lonDeg === null) lonDeg = -3.7;
  const usefulArea = area3D * 0.80;

  const cfg = Object.assign({}, typeof panelConfig !== 'undefined' ? panelConfig : { potencia: 450, largo: 2.10, ancho: 1.05, voc: 41.5, vmp: 34.5, isc: 13.8, imp: 13.05 });
  const moduleArea = cfg.largo * cfg.ancho;

  // ✨ SSOT: window.allRenderedPanels ✨
  let numPanels = 0;
  let mlpeCount = 0;
  if (typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
    const activePanels = window.allRenderedPanels.filter(p => p && !p.isGhost && !p.deleted && !p.disabled);
    numPanels = activePanels.length;
    mlpeCount = activePanels.filter(p => p.hasMLPE).length;
  } else if (typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines.length > 0) {
    WP.polylines.forEach(poly => {
      if (poly.panelsDisabled === true) return;
      const pInf = poly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(poly.points, poly) : null);
      if (pInf && pInf.panels) {
        const activeP = pInf.panels.filter(p => p && !p.isGhost && !p.deleted && !p.disabled);
        numPanels += activeP.length;
        mlpeCount += activeP.filter(p => p.hasMLPE).length;
      }
    });
  } else {
    const roofInfo = (typeof computeRoofPanelsData === 'function') ? computeRoofPanelsData() : null;
    const activeRPanels = (roofInfo && roofInfo.panels) ? roofInfo.panels.filter(p => p && !p.isGhost && !p.deleted && !p.disabled) : [];
    numPanels = (activeRPanels.length > 0)
      ? activeRPanels.length
      : ((typeof simulatedPanelEntities !== 'undefined' && simulatedPanelEntities.length) || 0);
    mlpeCount = activeRPanels.filter(p => p.hasMLPE).length;
  }

  let faldonTilt = (pa && typeof pa.tiltDeg === 'number') ? pa.tiltDeg : null;
  let tiltDeg = (pa && typeof pa.tiltDeg === 'number') ? pa.tiltDeg : null;
  let azimutDeg = (pa && typeof pa.azimuthDeg === 'number') ? pa.azimuthDeg : null;
  let _selPolyRef = null;
  let _selPolyInfo = null;
  let _firstPanelRef = null;
  if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
    const selIdx = (WP.selectedPolyIdx >= 0 && WP.selectedPolyIdx < WP.polylines.length) ? WP.selectedPolyIdx : 0;
    const selPoly = WP.polylines[selIdx];
    _selPolyRef = selPoly;
    const pInf = selPoly && (selPoly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(selPoly.points, selPoly) : null));
    _selPolyInfo = pInf;
    if (pInf) {
      if (typeof pInf.tiltDeg === 'number') faldonTilt = pInf.tiltDeg;
      if (typeof pInf.moduleTiltDeg === 'number') tiltDeg = pInf.moduleTiltDeg;
      else if (tiltDeg === null && typeof pInf.tiltDeg === 'number') tiltDeg = pInf.tiltDeg;
      if (typeof pInf.moduleAzimuthDeg === 'number') azimutDeg = pInf.moduleAzimuthDeg;
      else if (azimutDeg === null && typeof pInf.azimuthN === 'number') azimutDeg = pInf.azimuthN - 180;
      else if (azimutDeg === null && typeof pInf.azimuthDeg === 'number') azimutDeg = pInf.azimuthDeg;
      if (typeof pInf.latDeg === 'number') latDeg = pInf.latDeg;
      if (typeof pInf.lonDeg === 'number') lonDeg = pInf.lonDeg;
    }
  }
  if (faldonTilt === null && _lastRI && typeof _lastRI.tiltDeg === 'number') {
    faldonTilt = _lastRI.tiltDeg;
  }
  if (tiltDeg === null && _lastRI) {
    if (typeof _lastRI.moduleTiltDeg === 'number') tiltDeg = _lastRI.moduleTiltDeg;
    else if (typeof _lastRI.tiltDeg === 'number') tiltDeg = _lastRI.tiltDeg;
  }
  if (azimutDeg === null && _lastRI) {
    if (typeof _lastRI.moduleAzimuthDeg === 'number') azimutDeg = _lastRI.moduleAzimuthDeg;
    else if (typeof _lastRI.azimuthDeg === 'number') azimutDeg = _lastRI.azimuthDeg;
  }
  if (typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
    _firstPanelRef = window.allRenderedPanels.find(p => p && !p.isGhost && !p.deleted && !p.disabled) || null;
    if (_firstPanelRef && (tiltDeg === null || azimutDeg === null)) {
      if (tiltDeg === null && typeof _firstPanelRef.tiltDeg === 'number') tiltDeg = _firstPanelRef.tiltDeg;
      if (azimutDeg === null && typeof _firstPanelRef.azimuthDeg === 'number') azimutDeg = _firstPanelRef.azimuthDeg;
    }
  }
  if (tiltDeg === null) tiltDeg = 30;
  if (azimutDeg === null) azimutDeg = 0;

  const _mb = (typeof window !== 'undefined' && window.RAModulesBreakdown && typeof window.RAModulesBreakdown.getProjectModulesBreakdown === 'function')
    ? window.RAModulesBreakdown.getProjectModulesBreakdown()
    : null;
  if (_mb && _mb.totalPanels > 0) {
    numPanels = _mb.totalPanels;
  }

  function _computeElecSizing(gen) {
    if (typeof computeElectricalSizingEngineering === 'function') return computeElectricalSizingEngineering(gen);
    if (typeof window !== 'undefined' && window.RA && window.RA.Electrical && typeof window.RA.Electrical.computeSizingEngineering === 'function') return window.RA.Electrical.computeSizingEngineering(gen);
    if (typeof root !== 'undefined' && root.RA && root.RA.Electrical && typeof root.RA.Electrical.computeSizingEngineering === 'function') return root.RA.Electrical.computeSizingEngineering(gen);
    return { P_dc_kW: (gen.numPanels * (gen.cfg.potencia || 450)) / 1000, inv_kW: 5.0, monofasico: true, V_ac: 230, I_ac: 21.7, I_ac_design: 27.2, numStrings: 1, modsPerString: gen.numPanels, minModsPerString: 6, maxModsPerString: 20, Voc_str_stc: 41.5 * gen.numPanels, Voc_str_max: 46.0 * gen.numPanels, Vmp_str_hot: 32.0 * gen.numPanels, I_total_dc: 13.8, S_str: 6, S_ac: 10, dVdc_pct: 1.2, dVac_pct: 0.9, dV_dc: 4.5, dV_ac: 2.1, I_iga: 32, dif_amp: 40, spdType: 'Tipo II', PR: 0.82, lossTree: {} };
  }

  const eng = _computeElecSizing({
    numPanels,
    cfg,
    tiltDeg,
    azimutDeg,
    latDeg
  });
  if (_mb && _mb.totalKwp > 0) {
    eng.P_dc_kW = _mb.totalKwp;
  }

  const SOLAR_RAD  = [2.8, 3.5, 4.8, 5.8, 6.5, 7.2, 7.5, 6.8, 5.4, 3.9, 2.9, 2.5];
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const REP_DOYS   = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
  const MES_ES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                  'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const latFact = 1.0 + (38.0 - latDeg) * 0.015;
  const latRadMonthly = latDeg * Math.PI / 180;
  let annualKWh = 0;

  const monthly = SOLAR_RAD.map((rad, m) => {
    let poaFactor = rad;
    if (typeof computePOAIrradiance === 'function') {
      const doy = REP_DOYS[m];
      const declDeg = (typeof solarDeclination === 'function')
        ? solarDeclination(doy)
        : (23.45 * Math.sin(2 * Math.PI * (284 + doy) / 365));
      const declRad = declDeg * Math.PI / 180;
      const samples = [];
      let sumSin = 0;
      for (let h = 5; h <= 19; h++) {
        const haDeg = 15 * (h - 12);
        const haRad = haDeg * Math.PI / 180;
        const elevDeg = (typeof solarAltitude === 'function')
          ? solarAltitude(latDeg, declDeg, haDeg)
          : (Math.asin(Math.max(-1, Math.min(1, Math.sin(latRadMonthly) * Math.sin(declRad) + Math.cos(latRadMonthly) * Math.cos(declRad) * Math.cos(haRad)))) * 180 / Math.PI);
        if (elevDeg > 2) {
          const sinElev = Math.sin(elevDeg * Math.PI / 180);
          const azNorth = (typeof solarAzimuthAtan2 === 'function')
            ? solarAzimuthAtan2(latDeg, declDeg, haDeg)
            : ((((Math.atan2(-Math.sin(haRad) * Math.cos(declRad), Math.sin(declRad) * Math.cos(latRadMonthly) - Math.cos(declRad) * Math.sin(latRadMonthly) * Math.cos(haRad)) * 180 / Math.PI) % 360) + 360) % 360);
          const sunAzSur = (((azNorth - 180) % 360) + 540) % 360 - 180;
          samples.push({ elevDeg, sunAzSur, sinElev });
          sumSin += sinElev;
        }
      }
      if (samples.length > 0 && sumSin > 0) {
        let poaDailyKwh = 0;
        const dailyGhiWh = rad * 1000;
        for (let s = 0; s < samples.length; s++) {
          const sp = samples[s];
          const gGhiH = dailyGhiWh * (sp.sinElev / sumSin);
          const poaH = computePOAIrradiance(gGhiH, latDeg, tiltDeg, azimutDeg, sp.elevDeg, sp.sunAzSur, 0.20, doy);
          if (poaH && poaH.G_poa > 0) poaDailyKwh += (poaH.G_poa / 1000);
        }
        if (poaDailyKwh > 0) poaFactor = poaDailyKwh;
      }
    }
    const hspMonth = poaFactor * latFact;
    const kWh = eng.P_dc_kW * hspMonth * MONTH_DAYS[m] * eng.PR;
    annualKWh += kWh;
    return {
      mes: MES_ES[m],
      dias: MONTH_DAYS[m],
      hsp: hspMonth.toFixed(2),
      kWh: Math.round(kWh)
    };
  });
  annualKWh = Math.round(annualKWh);

  // [AUD-2026 · D-01] Producción canónica con fuente DECLARADA y prioridad real:
  //   1) simulación por panel (sombras + pérdidas)   → 'simulation'
  //   2) motor físico con GHI del emplazamiento      → 'physical'
  //   3) tabla estacional interna (último recurso)   → 'fallback-seasonal'
  let productionSource = 'fallback-seasonal';
  let productionSourceDetail = 'Tabla estacional interna de España (sin datos del emplazamiento)';

  // [SSOT] Producción de ingeniería: recalculateSolarYield integra pérdidas de sistema,
  // sombras (raycast por panel) y la suma real p.annualKwh del heatmap.
  // [AUD-2026 · D-01/F-01] La prioridad (simulación → motor físico → tabla) y su
  // memoización viven en js/production-source.js; aquí solo se aplica el resultado.
  if (!(cfg.pAcNominalW > 0) && eng && (eng.total_P_ac_kW > 0 || eng.P_ac_kW > 0)) {
    cfg.pAcNominalW = (eng.total_P_ac_kW > 0 ? eng.total_P_ac_kW : eng.P_ac_kW) * 1000;
  }
  const _engStats = (typeof window !== 'undefined' && window.RA && window.RA.solarStats) ? window.RA.solarStats : null;
  let _prodResolved = (typeof window !== 'undefined' && window.RAProduction && typeof window.RAProduction.resolve === 'function')
    ? window.RAProduction.resolve({
        stats: _engStats,
        kwp: eng.P_dc_kW, lat: latDeg, lon: lonDeg,
        tilt: tiltDeg, azimuth: azimutDeg, cfg: cfg
      })
    : null;
  // Respaldo si el módulo no está cargado: la simulación sigue siendo la fuente prioritaria.
  if (!_prodResolved && _engStats && Number.isFinite(_engStats.annualYieldKWh) && _engStats.annualYieldKWh > 0) {
    _prodResolved = {
      annualKWh: _engStats.annualYieldKWh,
      monthlyKWh: Array.isArray(_engStats.monthlyYields) ? _engStats.monthlyYields : null,
      source: 'simulation',
      detail: 'Simulación por panel (sombras + pérdidas)'
    };
  }
  if (_prodResolved && _prodResolved.annualKWh > 0) {
    annualKWh = Math.round(_prodResolved.annualKWh);
    if (Array.isArray(_prodResolved.monthlyKWh) && _prodResolved.monthlyKWh.length === 12) {
      monthly.forEach((row, m) => {
        const kwh = Number(_prodResolved.monthlyKWh[m]) || 0;
        row.kWh = Math.round(kwh);
        row.hsp = (eng.P_dc_kW > 0 ? (kwh / (eng.P_dc_kW * MONTH_DAYS[m])) : 0).toFixed(2);
      });
    }
    productionSource = _prodResolved.source;
    productionSourceDetail = _prodResolved.detail;
  }
  const hspAnual = eng.P_dc_kW > 0 ? Math.round(annualKWh / eng.P_dc_kW) : 0;

  const co2Factor = (typeof SOLAR_ENGINE_CONSTANTS !== 'undefined' && SOLAR_ENGINE_CONSTANTS.CO2_FACTOR_SPAIN) ? SOLAR_ENGINE_CONSTANTS.CO2_FACTOR_SPAIN : 0.259;
  const co2Ton = (annualKWh * co2Factor) / 1000;
  const treesEquiv = Math.round(co2Ton * 45);

  const _inputVal = (id, def) => {
    const el = document.getElementById('modal-' + id) || document.getElementById(id);
    return el ? (parseFloat(el.value) || def) : def;
  };

  const _scCat = window.equipmentCatalog;
  const _scCfg = window.solarProjectConfig;
  let _batItem = null;
  if (_scCat && _scCfg && _scCfg.selectedBatteryId && _scCfg.selectedBatteryId !== 'bat_none') {
    _batItem = (_scCat.batteries || []).find(b => b.id === _scCfg.selectedBatteryId);
  }

  const _designCosts = (typeof window !== 'undefined' && window.RAPricing && typeof window.RAPricing.computeDesignCosts === 'function')
    ? window.RAPricing.computeDesignCosts(numPanels)
    : null;
  const _effPricing = (typeof window !== 'undefined' && window.RAPricing && typeof window.RAPricing.getEffectivePricing === 'function')
    ? window.RAPricing.getEffectivePricing()
    : null;
  const _hasOverride = !!(_effPricing && _effPricing.projectFingerprint);

  let pres_pan = _designCosts ? _designCosts.panelTotalCost : ((_mb && _mb.totalPanelsCost > 0) ? _mb.totalPanelsCost : (numPanels * (cfg.precio || 125)));
  let pres_est = _designCosts ? _designCosts.estPrice : _inputVal('cfg-pres-est', 450);
  let pres_inv = _designCosts ? _designCosts.invPrice : _inputVal('cfg-pres-inv', 1100);
  let pres_bat = _designCosts ? _designCosts.batPrice : _inputVal('cfg-pres-bat', 0);
  let pres_cab = _designCosts ? _designCosts.cabPrice : _inputVal('cfg-pres-cab', 350);
  let pres_mo  = _designCosts ? _designCosts.moPrice : _inputVal('cfg-pres-mo', 1400);
  let pres_mon = 0; // Integrado en el inversor / sistema de conversión (sin partida fantasma)
  let pres_leg = _designCosts ? _designCosts.legPrice : _inputVal('cfg-pres-leg', 350);

  let pres_wind = (_designCosts && typeof _designCosts.windPrice === 'number') ? _designCosts.windPrice : _inputVal('cfg-pres-wind', 0);

  if (_hasOverride) {
    if (typeof _effPricing.panelPrice === 'number' && _effPricing.panelPrice > 0) {
      if (!(_mb && _mb.isMultiModule && _designCosts && Math.abs(_effPricing.panelPrice - _designCosts.panelPrice) < 0.05)) {
        pres_pan = Math.round(numPanels * _effPricing.panelPrice);
      }
    }
    if (typeof _effPricing.estPrice === 'number' && _effPricing.estPrice >= 0) pres_est = _effPricing.estPrice;
    if (typeof _effPricing.invPrice === 'number' && _effPricing.invPrice >= 0) pres_inv = _effPricing.invPrice;
    if (typeof _effPricing.batPrice === 'number' && _effPricing.batPrice > 0) {
      pres_bat = _effPricing.batPrice;
    } else if (_effPricing.batPrice === 0 && (!_batItem || _batItem.id === 'bat_none')) {
      pres_bat = 0;
    }
    if (typeof _effPricing.cabPrice === 'number' && _effPricing.cabPrice >= 0) pres_cab = _effPricing.cabPrice;
    if (typeof _effPricing.moPrice === 'number' && _effPricing.moPrice >= 0) pres_mo = _effPricing.moPrice;
    if (typeof _effPricing.legPrice === 'number' && _effPricing.legPrice >= 0) pres_leg = _effPricing.legPrice;
    if (typeof _effPricing.windPrice === 'number' && _effPricing.windPrice >= 0) pres_wind = _effPricing.windPrice;
  }

  const _commCfg = (typeof window !== 'undefined' && window.RAPricing && typeof window.RAPricing.getCommercialConfig === 'function')
    ? window.RAPricing.getCommercialConfig()
    : ((typeof window !== 'undefined' && window.commercialConfig) ? window.commercialConfig : {});
  const _allAddons = (Array.isArray(_commCfg.addons) ? _commCfg.addons : []).concat(
    Array.isArray(_commCfg.customAddons) ? _commCfg.customAddons : []
  );
  const _addonsTotal = _allAddons.reduce((acc, a) => {
    if (!a || a.enabled === false) return acc;
    const _unitP = Number(a.unitPrice ?? a.price ?? 0) || 0;
    const _qty = Number(a.qty) || 1;
    return acc + (_unitP * _qty);
  }, 0);
  const _directCost = Math.round(pres_pan + pres_est + pres_inv + pres_bat + pres_cab + pres_mo + pres_leg + pres_wind);
  const _marginPct = (_effPricing && typeof _effPricing.marginPct === 'number') ? _effPricing.marginPct : 20;
  const _subtotalPreDiscount = (_directCost * (1 + (_marginPct / 100.0))) + _addonsTotal;
  let _discountEur = 0;
  if (_commCfg && _commCfg.discountEnabled === true && _commCfg.discountValue) {
    _discountEur = (_commCfg.discountType === 'percent')
      ? _subtotalPreDiscount * (Math.max(0, Number(_commCfg.discountValue) || 0) / 100.0)
      : Math.max(0, Number(_commCfg.discountValue) || 0);
  }
  const subtotal = Math.max(0, Math.round(_subtotalPreDiscount - _discountEur));
  const _ivaFromCfg = (_commCfg && _commCfg.taxShield && typeof _commCfg.taxShield.ivaRate === 'number')
    ? _commCfg.taxShield.ivaRate
    : ((_commCfg && typeof _commCfg.ivaRate === 'number') ? _commCfg.ivaRate : undefined);
  let _ivaFromDom;
  if (_ivaFromCfg === undefined && typeof document !== 'undefined') {
    const _ivaEl = document.getElementById('tax-iva-opt') || document.getElementById('modal-tax-iva-opt');
    if (_ivaEl && _ivaEl.value !== undefined && _ivaEl.value !== '') {
      const _parsedIva = parseFloat(_ivaEl.value);
      if (Number.isFinite(_parsedIva)) _ivaFromDom = _parsedIva;
    }
  }
  const _ivaRate = (_ivaFromCfg !== undefined)
    ? _ivaFromCfg
    : ((_ivaFromDom !== undefined)
      ? _ivaFromDom
      : ((_effPricing && typeof _effPricing.ivaRate === 'number') ? _effPricing.ivaRate : 0.21));
  const iva = Math.round(subtotal * _ivaRate);
  const total_pres = subtotal + iva;
  let _cachedFin = (typeof window !== 'undefined' && window._lastFinModel && window._lastFinModel.numPanels === numPanels) ? window._lastFinModel : null;
  if (!_cachedFin && typeof window !== 'undefined' && typeof window.calculateFinancialModel === 'function' && !window._isComputingFinModel) {
    try {
      _cachedFin = window.calculateFinancialModel();
    } catch(eFin) {
      console.warn('[project-calcs] Error calculando modelo financiero:', eFin);
    }
  }
  const precio_kwh = 0.18; // precio de referencia para etiquetas (no para calcular ahorro)
  const ahorro_anual = (_cachedFin && _cachedFin.ahorroLuzAnio1 > 0) ? Math.round(_cachedFin.ahorroLuzAnio1) : 0;
  const payback = (_cachedFin && typeof _cachedFin.paybackYears === 'number' && isFinite(_cachedFin.paybackYears))
    ? _cachedFin.paybackYears.toFixed(1)
    : (ahorro_anual > 0 ? (total_pres / ahorro_anual).toFixed(1) : '—');

  const _isMicroTopo = !!(_scCfg && _scCfg.selectedTopology === 'microinverter');
  const _microList = (_scCat && Array.isArray(_scCat.microinverters)) ? _scCat.microinverters : [];
  const _microObjItem = _isMicroTopo
    ? ((_scCfg && _scCfg.selectedMicroinverterId ? _microList.find(m => m && m.id === _scCfg.selectedMicroinverterId) : null)
      || _microList.find(m => m && !(m.type && m.type.includes('Optimizador')))
      || _microList[0]
      || null)
    : null;
  const _invObjItem = (!_isMicroTopo && _scCat && _scCfg && _scCfg.selectedInverterId)
    ? ((_scCat.inverters || []).find(i => i.id === _scCfg.selectedInverterId) || ((_scCfg.lastVirtualInverter && _scCfg.lastVirtualInverter.id === _scCfg.selectedInverterId) ? _scCfg.lastVirtualInverter : null))
    : null;

  const _miRatioFallback = (_microObjItem && typeof window !== 'undefined' && typeof window.raGetMicroinverterRatio === 'function')
    ? Math.max(1, window.raGetMicroinverterRatio(_microObjItem))
    : 2;
  let _invObjCount = _isMicroTopo
    ? ((_scCfg && _scCfg.autoSizing && _scCfg.autoSizing.microinverters && _scCfg.autoSizing.microinverters.count > 0)
        ? _scCfg.autoSizing.microinverters.count
        : Math.max(1, Math.ceil((numPanels || 1) / _miRatioFallback)))
    : ((_scCfg && _scCfg.autoSizing && _scCfg.autoSizing.inverters && _scCfg.autoSizing.inverters.count) || 1);

  const _activeEquipItem = _isMicroTopo ? _microObjItem : _invObjItem;
  const _activeEquipKw = _activeEquipItem
    ? (_activeEquipItem.kw || _activeEquipItem.kw_nominal || (_activeEquipItem.va ? _activeEquipItem.va / 1000 : 0) || (_isMicroTopo ? 0.8 : eng.inv_kW))
    : eng.inv_kW;

  // Potencia AC nominal total del inversor o microinversores seleccionados (para clipping en los motores de energía)
  let pAcNominalW = 0;
  try {
    if (_activeEquipItem && _activeEquipKw > 0) {
      pAcNominalW = _activeEquipKw * _invObjCount * 1000;
    }
  } catch (e) { /* catálogo no disponible */ }
  cfg.pAcNominalW = pAcNominalW;

  const inverterObj = _activeEquipItem ? {
    id: _activeEquipItem.id,
    brand: _activeEquipItem.brand || '',
    model: _activeEquipItem.model || '',
    fullName: (_activeEquipItem.brand ? (_activeEquipItem.brand + ' ') : '') + (_activeEquipItem.model || (_isMicroTopo ? 'Microinversor MLPE' : ('Inversor ' + eng.inv_kW + ' kW'))),
    kw: _activeEquipKw,
    totalKw: Number((_activeEquipKw * _invObjCount).toFixed(3)),
    count: _invObjCount,
    mpptCount: _activeEquipItem.mppt || _activeEquipItem.mpptCount || _activeEquipItem.mppts || (_isMicroTopo ? (_activeEquipItem.inputs || _miRatioFallback || 1) : (eng.numStrings > 1 ? 2 : 1)),
    vDcMax: _activeEquipItem.vDcMax || _activeEquipItem.vMax || _activeEquipItem.vMaxDc || (_isMicroTopo ? 60 : (eng.V_max_inv || 1000)),
    vMpptMin: _activeEquipItem.vMpptMin || (_isMicroTopo ? 16 : (eng.V_mppt_min || 160)),
    vMpptMax: _activeEquipItem.vMpptMax || (_isMicroTopo ? 60 : (eng.V_mppt_max || 850)),
    iMaxScA: _activeEquipItem.iMaxScA ?? _activeEquipItem.maxShortCircuitCurrent ?? undefined,
    iMaxOperA: _activeEquipItem.iMaxOperA ?? _activeEquipItem.maxCurrentPerMppt ?? undefined,
    efficiency: _activeEquipItem.efficiency || _activeEquipItem.eff || (_isMicroTopo ? 97.5 : 98.4),
    phases: (typeof _activeEquipItem.phases === 'number') ? _activeEquipItem.phases : (eng.monofasico ? 1 : 3),
    topology: _scCfg ? (_scCfg.selectedTopology || 'inverter') : 'inverter',
    isMicroinverter: _isMicroTopo
  } : {
    id: _isMicroTopo ? 'micro_default' : 'inv_default',
    fullName: _isMicroTopo ? 'Sistema Microinversores MLPE' : ('Inversor Solar Multi-MPPT ' + eng.inv_kW + ' kW'),
    brand: 'Genérico Certificado',
    model: _isMicroTopo ? 'Microinversor MLPE' : ('Multi-MPPT ' + eng.inv_kW + ' kW'),
    kw: _isMicroTopo ? 0.8 : eng.inv_kW,
    totalKw: _isMicroTopo ? Number((0.8 * _invObjCount).toFixed(3)) : eng.inv_kW,
    count: _isMicroTopo ? _invObjCount : 1,
    mpptCount: _isMicroTopo ? 1 : (eng.numStrings > 1 ? 2 : 1),
    vDcMax: _isMicroTopo ? 60 : (eng.V_max_inv || 1000),
    vMpptMin: _isMicroTopo ? 16 : (eng.V_mppt_min || 160),
    vMpptMax: _isMicroTopo ? 60 : (eng.V_mppt_max || 850),
    efficiency: _isMicroTopo ? 97.5 : 98.2,
    phases: eng.monofasico ? 1 : 3,
    topology: _isMicroTopo ? 'microinverter' : (_scCfg ? (_scCfg.selectedTopology || 'inverter') : 'inverter'),
    isMicroinverter: _isMicroTopo
  };

  const _batObjCount = Math.max(1, (_scCfg && _scCfg.autoSizing && _scCfg.autoSizing.batteries && _scCfg.autoSizing.batteries.count) || 1);
  const hasBat = !!(_batItem && _batItem.id !== 'bat_none' && ((_batItem.kwh || _batItem.capacity || 0) > 0));
  const batteryObj = hasBat ? {
    id: _batItem.id,
    brand: _batItem.brand || '',
    model: _batItem.model || '',
    fullName: (_batItem.brand ? (_batItem.brand + ' ') : '') + (_batItem.model || 'Batería Solar'),
    kwh: _batItem.kwh || _batItem.capacity || 5.0,
    totalKwh: (_batItem.kwh || _batItem.capacity || 5.0) * _batObjCount,
    count: _batObjCount,
    voltage: _batItem.voltage || 400,
    technology: _batItem.technology || 'LiFePO4 (LFP)',
    efficiency: _batItem.efficiency || 95,
    dod: _batItem.dod || 90,
    costEur: pres_bat
  } : null;

  const _resolvedIsMicro = Boolean(eng.isMicroinverter || _isMicroTopo);
  const _resolvedInvKw = (_resolvedIsMicro && _microObjItem) ? inverterObj.kw : eng.inv_kW;
  const _resolvedInvCount = (_resolvedIsMicro && _microObjItem) ? inverterObj.count : (eng.invCount || 1);
  const _resolvedTotalPacKw = (_resolvedIsMicro && _microObjItem) ? inverterObj.totalKw : (eng.total_P_ac_kW || (eng.inv_kW * (eng.invCount || 1)));
  const _resolvedPacKw = (_resolvedIsMicro && _microObjItem) ? inverterObj.totalKw : (eng.P_ac_kW || eng.inv_kW);

  const _structTypeStr = String(
    (_selPolyRef && (_selPolyRef.structureType || (_selPolyRef.estructura && _selPolyRef.estructura.tipo)))
    || (_selPolyInfo && (_selPolyInfo.structureType || (_selPolyInfo.estructura && _selPolyInfo.estructura.tipo)))
    || (_lastRI && (_lastRI.structureType || (_lastRI.estructura && _lastRI.estructura.tipo)))
    || (_firstPanelRef && _firstPanelRef.structureType)
    || ''
  ).toLowerCase();
  const _isNonCoplanarStruct = _structTypeStr.includes('triangle')
    || _structTypeStr.includes('balast')
    || _structTypeStr.includes('ballast')
    || _structTypeStr.includes('pergola')
    || _structTypeStr.includes('east_west');
  const _isExplicitCoplanarStruct = _structTypeStr.includes('coplanar');
  const _polyArrangement = _selPolyRef ? String(_selPolyRef.arrangementMode || '').toLowerCase() : '';
  const _explicitCoplanarBool = (_selPolyInfo && typeof _selPolyInfo.coplanar === 'boolean')
    ? _selPolyInfo.coplanar
    : ((_lastRI && typeof _lastRI.coplanar === 'boolean')
        ? _lastRI.coplanar
        : ((_firstPanelRef && typeof _firstPanelRef.coplanar === 'boolean') ? _firstPanelRef.coplanar : null));

  let _isCoplanarResolved;
  if (_isNonCoplanarStruct) {
    _isCoplanarResolved = false;
  } else if (faldonTilt !== null) {
    const _tiltDiff = Math.abs(tiltDeg - faldonTilt);
    if (_tiltDiff > 5) {
      _isCoplanarResolved = false;
    } else if (_explicitCoplanarBool !== null) {
      _isCoplanarResolved = _explicitCoplanarBool;
    } else {
      _isCoplanarResolved = _isExplicitCoplanarStruct || _polyArrangement === 'coplanar' || (faldonTilt > 5);
    }
  } else if (_explicitCoplanarBool !== null) {
    _isCoplanarResolved = _explicitCoplanarBool;
  } else if (_isExplicitCoplanarStruct || _polyArrangement === 'coplanar') {
    _isCoplanarResolved = true;
  } else {
    _isCoplanarResolved = (tiltDeg > 5);
  }

  return {
    inverter: inverterObj,
    battery: batteryObj,
    hasBattery: hasBat,
    V_max_inv: inverterObj.vDcMax,
    V_mppt_min: inverterObj.vMpptMin,
    V_mppt_max: inverterObj.vMpptMax,
    refNum: (typeof generateRefNum === 'function') ? generateRefNum() : 'RA-PROY-2026',
    cfg: cfg,
    fechaStr: (typeof formatDateSpanish === 'function') ? formatDateSpanish(new Date()) : new Date().toLocaleDateString('es-ES'),
    titular: tit,
    tit: tit,
    latDeg: Number(latDeg.toFixed(4)), // numérico para consumidores
    lonDeg: Number(lonDeg.toFixed(4)),
    latNum: latDeg,
    lonNum: lonDeg,
    tiltDeg: Math.round(tiltDeg),
    azimutDeg: Math.round(azimutDeg),
    area3D: Number(area3D.toFixed(1)),
    usefulArea: Number(usefulArea.toFixed(1)),
    kwp: eng.P_dc_kW.toFixed(2),
    P_dc_kW: eng.P_dc_kW,
    numPanels,
    mlpeCount,
    potMod: cfg.potencia,
    tipoMod: (typeof panelConfig !== 'undefined' && panelConfig.name) ? panelConfig.name : 'Monocristalino Tier-1 TOPCon / PERC',
    dimMod: cfg.largo + ' x ' + cfg.ancho + ' m',
    inv_kW: _resolvedInvKw,
    tipoInv: (eng.monofasico ? 'Monofásico 230 V' : 'Trifásico 400 V') + (_resolvedIsMicro ? ' · Microinversores MLPE' : ' · Multi-MPPT Inteligente'),
    monofasico: eng.monofasico,
    V_ac: eng.V_ac,
    I_ac: eng.I_ac,
    I_ac_d: eng.I_ac_design,
    numStrings: eng.numStrings,
    stringsPerMpptMax: eng.stringsPerMpptMax || 1,
    modsPerStr: eng.modsPerString,
    minModsPerStr: eng.minModsPerString,
    maxModsPerStr: eng.maxModsPerString,
    modsActual: eng.modsPerString,
    Voc_string: eng.Voc_str_stc,
    Voc_str_cold: eng.Voc_str_max,
    Vmp_str_hot: eng.Vmp_str_hot,
    I_total_dc: eng.I_total_dc,
    Voc: cfg.voc || 41.5,
    Isc: cfg.isc || 13.8,
    Vmp: cfg.vmp || 34.5,
    Imp: cfg.imp || 13.05,
    S_str: eng.S_str,
    S_mdc: eng.S_mdc || (eng.S_str >= 10 ? eng.S_str : 10),
    S_ac: eng.S_ac,
    S_ac_branch: eng.S_ac_branch || eng.S_ac,
    S_earth: eng.S_earth || (eng.hasExternalLightningRod ? 16 : 6),
    isMicroinverter: _resolvedIsMicro,
    hasExternalLightningRod: !!eng.hasExternalLightningRod,
    includeBackupBox: !!(hasBat && _scCfg && _scCfg.includeBackupBox === true),
    needsExternalDcPanel: eng.needsExternalDcPanel !== false,
    microBranches: eng.microBranches || 0,
    fuseExceedsModRating: !!eng.fuseExceedsModRating,
    spdClaseLabel: eng.spdClaseLabel || 'Clase II (Tipo 2)',
    dV_dc: eng.dV_dc,
    dV_ac: eng.dV_ac,
    betaVoc: (cfg.gammaVoc || -0.0028),
    Voc_mod_cold: eng.Voc_mod_cold || ((eng.Voc_str_max && eng.modsPerString) ? Number((eng.Voc_str_max / eng.modsPerString).toFixed(2)) : Number(((cfg.voc || 41.5) * (1 + (cfg.gammaVoc || cfg.betaVoc || -0.0028) * (-10 - 25))).toFixed(2))),
    Voc_cold: eng.Voc_mod_cold || ((eng.Voc_str_max && eng.modsPerString) ? Number((eng.Voc_str_max / eng.modsPerString).toFixed(2)) : Number(((cfg.voc || 41.5) * (1 + (cfg.gammaVoc || cfg.betaVoc || -0.0028) * (-10 - 25))).toFixed(2))),
    T_min: -10,
    Voc_string: eng.Voc_str_stc,
    P_dc_kW: eng.P_dc_kW,
    P_ac_kW: _resolvedPacKw,
    invCount: _resolvedInvCount,
    total_P_ac_kW: _resolvedTotalPacKw,
    I_ac_d: eng.I_ac_design,
    monofasico: eng.monofasico,
    numStrings: eng.numStrings,
    modsPerStr: eng.modsPerString,
    dVdc_p: eng.dVdc_pct.toFixed(2),
    dVac_p: eng.dVac_pct.toFixed(2),
    useFuses: eng.useFuses !== undefined ? Boolean(eng.useFuses) : Boolean((eng.stringsPerMpptMax || eng.numStrings) > 2),
    fuse_std: eng.fuse_std !== undefined ? eng.fuse_std : ((eng.stringsPerMpptMax || eng.numStrings) > 2 ? 20 : null),
    rcdType: eng.rcdType || ((!eng.monofasico || (eng.P_ac_kW || eng.inv_kW) > 10.0) ? 'Clase B' : 'Clase A-SI'),
    rcdSensMa: eng.rcdSensMa || ((!eng.monofasico && (eng.P_ac_kW || eng.inv_kW) > 15.0) ? 300 : 30),
    I_iga: eng.I_iga,
    dif_amp: Math.max(eng.dif_amp || eng.I_iga || 25, 25),
    spdType: eng.spdType,
    R_tierra: 15,
    PR: eng.PR,
    lossTree: eng.lossTree,
    annualKWh,
    productionSource,
    productionSourceDetail,
    theoreticalAnnualKWh: (_engStats && _engStats.theoreticalAnnualKWh) ? _engStats.theoreticalAnnualKWh : annualKWh,
    hasSimulation: _engStats ? !!_engStats.hasSimulation : false,
    shadowLossPct: (_engStats && typeof _engStats.avgShadowLossPct === 'number') ? _engStats.avgShadowLossPct : 0,
    hspAnual,
    monthly,
    modulesBreakdown: _mb,
    isMultiModule: !!(_mb && _mb.isMultiModule),
    mlpeBreakdown: (typeof window !== 'undefined' && typeof window.wpGetPerFaldonElectronicsBreakdown === 'function')
      ? window.wpGetPerFaldonElectronicsBreakdown()
      : null,
    co2Ton: co2Ton.toFixed(2),
    co2_evitado: co2Ton.toFixed(2),
    treesEquiv,
    precio_kwh,
    ahorro_anual,
    pres_pan,
    pres_est,
    pres_inv,
    pres_bat,
    pres_cab,
    pres_mo,
    pres_mon,
    pres_leg,
    directCost: _directCost,
    marginPct: _marginPct,
    subtotal,
    iva,
    total_pres,
    total: total_pres,
    payback,
    roi: payback,
    modalTexto: (typeof getSelectedModalidadText === 'function') ? getSelectedModalidadText() : 'Autoconsumo individual con excedentes acogido a compensación simplificada (RD 244/2019)',
      // 📏 Mediciones milimétricas reales obtenidas directamente de Cesium 3D
    L_dc: (window.inverterEquipmentState && window.inverterEquipmentState.L_dc_measured) ? window.inverterEquipmentState.L_dc_measured : (eng.L_dc || 25.0),
    L_ac: (window.inverterEquipmentState && window.inverterEquipmentState.L_ac_measured) ? window.inverterEquipmentState.L_ac_measured : (eng.L_ac || 15.0),
    L_dc_esMedida3D: !!(window.inverterEquipmentState && window.inverterEquipmentState.position && window.inverterEquipmentState.L_dc_measured > 0),
    L_ac_esMedida3D: !!(window.inverterEquipmentState && window.inverterEquipmentState.gridMeter && window.inverterEquipmentState.gridMeter.position && window.inverterEquipmentState.L_ac_measured > 0),
    S_dc_real: (window.inverterEquipmentState && window.inverterEquipmentState.S_dc_recommended) ? window.inverterEquipmentState.S_dc_recommended : eng.S_str,
    S_ac_real: (window.inverterEquipmentState && window.inverterEquipmentState.S_ac_recommended) ? window.inverterEquipmentState.S_ac_recommended : eng.S_ac,
    isCoplanar: _isCoplanarResolved,
    isVoltageCompliant: eng.isVoltageCompliant !== undefined ? Boolean(eng.isVoltageCompliant) : true,
    voltageCoordination: eng.voltageCoordination || null,
    P_wind_ac_kW: eng.P_wind_ac_kW || 0,
    I_wind_ac: eng.I_wind_ac || 0,
    windElectricalSummary: eng.windElectricalSummary || null
};
}

  function getSelectedModalidadText() {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('doc-modalidad');
      if (el) {
        const val = el.value;
        if (val === 'sin') return 'Autoconsumo individual sin excedentes (RD 244/2019 art. 9.1.a)';
        if (val === 'con-acogido') return 'Autoconsumo individual con excedentes acogido a compensación simplificada (RD 244/2019)';
        if (val === 'con-noacogido') return 'Autoconsumo individual con excedentes sin compensación (RD 244/2019)';
        if (val === 'colectivo-cel') return 'Autoconsumo colectivo / Comunidad Energética Local (CEL — RDL 7/2026 radio 5 km)';
        if (el.selectedOptions && el.selectedOptions[0] && el.selectedOptions[0].textContent) {
          return el.selectedOptions[0].textContent;
        }
      }
    }
    return 'Autoconsumo individual con excedentes acogido a compensación simplificada (RD 244/2019)';
  }
  root.getSelectedModalidadText = getSelectedModalidadText;

  // Registro bajo el namespace canónico RA y alias globales de compatibilidad
  root.RA = root.RA || {};
  root.RA.ProjectCalcs = {
    getProjectCalcs: getProjectCalcs
  };

  root.getProjectCalcs = getProjectCalcs;
  root._canonicalGetProjectCalcs = getProjectCalcs;

})(typeof window !== 'undefined' ? window : global);
