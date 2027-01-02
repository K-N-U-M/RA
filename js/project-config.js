window.solarProjectConfig = {
  selectedModuleId: 'ja_550',
  selectedInverterId: 'inv_huawei_5k',
  selectedMicroinverterId: 'mlpe_hoymiles_800',
  selectedBatteryId: 'bat_huawei_5k',
  selectedProtectionDcId: 'panel_dc_2mppt',
  selectedProtectionAcId: 'panel_ac_tri_25a',
  selectedCableDcId: 'cable_dc_zzf_6',
  selectedCableAcId: 'cable_ac_rvk_5g10',
  gridSupply: 'three_phase', // 'single_phase' (Monofásica 230V) | 'three_phase' (Trifásica 400V)
  selectedTopology: 'inverter', // 'inverter' | 'microinverter' | 'optimizer'
  selectedObjective: 'optimal_inv',
  targetKwp: 5.0,
  lastEstimatedPanels: 10,
  autoSizing: {
    inverters: { count: 2, autoCount: 2, isManual: false },
    microinverters: { count: 0, autoCount: 0, isManual: false },
    batteries: { count: 1, autoCount: 1, isManual: false }
  },
  stringWiringTopology: 'leapfrog', // 'leapfrog' (Salto de rana anti-bucle UNE-EN 62305) | 'daisy_chain' (Guirnalda continua + retorno compensado)
  hasExternalLightningRod: false,
  includeBackupBox: false,
  includeBatteryDcBox: false,
  includeNewCgbt: false,
  calculatedLimits: { nMinString: 5, nMaxString: 13, nMaxTotalModules: 22 }
};
// ── window.RA alias (Arquitectura v2) ────────────────────────────────────
window.RA.projectConfig = window.solarProjectConfig;

function populateStep3EquipmentSelectors() {
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog) return;

  const cfg = window.solarProjectConfig || {};

  // 1. Módulos FV (Sincronizado entre Paso 2 Campo Solar y Paso 4 Equipos)
  const curModVal = cfg.selectedModuleId || (catalog.modules && catalog.modules[0] ? catalog.modules[0].id : '');
  const modOptionsHtml = (catalog.modules || []).map(m => {
    const isSel = (m.id === curModVal);
    return '<option value="' + m.id + '"' + (isSel ? ' selected' : '') + '>' +
      m.brand + ' · ' + m.model + ' (' + m.wp + ' Wp · ' + m.l.toFixed(2) + '×' + m.w.toFixed(2) + 'm · ' + m.price + ' €)' +
    '</option>';
  }).join('');

  const faldonModSel = document.getElementById('faldon-module-select');
  if (faldonModSel) faldonModSel.innerHTML = modOptionsHtml;

  // 2. Inversores (agrupados según compatibilidad de fases con la acometida activa)
  const invSel = document.getElementById('step3-sel-inverter');
  if (invSel && Array.isArray(catalog.inverters)) {
    const activeGrid = cfg.gridSupply || 'three_phase';
    const resolvePhases = (inv) => (typeof window.raInverterPhases === 'function')
      ? window.raInverterPhases(inv)
      : ((inv && inv.phases === 1) ? 1 : 3);

    const compatibleInvs = [];
    const incompatibleInvs = [];
    catalog.inverters.forEach(i => {
      const ph = resolvePhases(i);
      if (activeGrid === 'single_phase' && ph === 3) {
        incompatibleInvs.push(i);
      } else {
        compatibleInvs.push(i);
      }
    });

    // Ordenar para que los de fase coincidente con la acometida aparezcan primero
    compatibleInvs.sort((a, b) => {
      const targetPh = activeGrid === 'single_phase' ? 1 : 3;
      const aMatch = resolvePhases(a) === targetPh ? 0 : 1;
      const bMatch = resolvePhases(b) === targetPh ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (a.kw || 0) - (b.kw || 0);
    });

    const fallbackInv = compatibleInvs[0] || catalog.inverters[0];
    const curVal = cfg.selectedInverterId || (fallbackInv ? fallbackInv.id : '');
    const formatInvOption = (i, disabled = false) => {
      const ph = resolvePhases(i);
      const phTag = ph === 1 ? '1F' : '3F';
      const isSel = (i.id === curVal);
      return '<option value="' + i.id + '"' + (isSel ? ' selected' : '') + (disabled ? ' disabled' : '') + '>' +
        '[' + phTag + '] ' + i.brand + ' · ' + i.model + ' (' + i.kw + ' kW · ' + i.mppt + ' MPPT · ' + (i.maxOverload ? Math.round(i.maxOverload * 100) : 130) + '% DC · ' + i.price + ' €)' +
      '</option>';
    };

    let invOptionsHtml = '';
    if (incompatibleInvs.length > 0) {
      invOptionsHtml += '<optgroup label="Compatibles con acometida Monofásica (230 V)">' +
        compatibleInvs.map(i => formatInvOption(i, false)).join('') +
      '</optgroup>';
      invOptionsHtml += '<optgroup label="Incompatibles (Trifásicos 400 V — cambiar acometida)">' +
        incompatibleInvs.map(i => formatInvOption(i, true)).join('') +
      '</optgroup>';
    } else {
      invOptionsHtml = compatibleInvs.map(i => formatInvOption(i, false)).join('');
    }

    invSel.innerHTML = invOptionsHtml;
    if (curVal) invSel.value = curVal;
  }

  // 3. Optimizadores DC/DC (MLPE) con validación de compatibilidad por hoja de características
  const optSel = document.getElementById('step3-sel-optimizer');
  if (optSel && Array.isArray(catalog.microinverters)) {
    const optimizersList = catalog.microinverters.filter(m =>
      m && ((m.type && m.type.toLowerCase().includes('optimizador')) || (m.model && m.model.toLowerCase().includes('optimi')))
    );
    const sourceList = optimizersList.length > 0 ? optimizersList : catalog.microinverters;
    const curInvObj = (Array.isArray(catalog.inverters) && cfg.selectedInverterId)
      ? catalog.inverters.find(i => i.id === cfg.selectedInverterId)
      : (Array.isArray(catalog.inverters) ? catalog.inverters[0] : null);
    const curModObj = (Array.isArray(catalog.modules) && cfg.selectedModuleId)
      ? catalog.modules.find(m => m.id === cfg.selectedModuleId)
      : (Array.isArray(catalog.modules) ? catalog.modules[0] : null);

    const evaluatedOpts = sourceList.map(opt => ({
      opt,
      evalRes: typeof wpEvaluateOptimizerCompatibility === 'function'
        ? wpEvaluateOptimizerCompatibility(curInvObj, opt, curModObj)
        : { compatible: true, status: 'ok', errors: [], missingFields: [] }
    }));
    const rankOrder = { ok: 0, incomplete_datasheet: 1, incompatible: 2, missing_hardware: 3 };
    evaluatedOpts.sort((a, b) => (rankOrder[a.evalRes.status] ?? 9) - (rankOrder[b.evalRes.status] ?? 9));

    let curOptVal = cfg.selectedOptimizerId;
    if (!curOptVal || !sourceList.some(o => o.id === curOptVal)) {
      const firstCompat = evaluatedOpts.find(x => x.evalRes.status === 'ok') || evaluatedOpts[0];
      curOptVal = firstCompat ? firstCompat.opt.id : '';
      if (curOptVal) cfg.selectedOptimizerId = curOptVal;
    }

    optSel.innerHTML = evaluatedOpts.map(({ opt, evalRes }) => {
      const isSel = (opt.id === curOptVal);
      const badge = evalRes.status === 'ok'
        ? '✓ '
        : (evalRes.status === 'incomplete_datasheet' ? '⚠ [Faltan datos] ' : '✗ [Incompatible] ');
      const maxW = opt.kw ? Math.round(opt.kw * 1000) + 'W' : '?W';
      const compatTag = opt.compatibilityMode === 'universal'
        ? 'Universal'
        : (opt.compatibilityMode === 'proprietary'
          ? ('Solo ' + (Array.isArray(opt.compatibleBrands) && opt.compatibleBrands.length ? opt.compatibleBrands.join('/') : (opt.brand || 'Propietario')))
          : 'Compat. sin definir');
      return '<option value="' + opt.id + '"' + (isSel ? ' selected' : '') + '>' +
        badge + opt.brand + ' · ' + opt.model + ' (' + maxW + ' · ' + compatTag + ' · ' + (opt.price || 65) + ' €)' +
      '</option>';
    }).join('');
    if (curOptVal) optSel.value = curOptVal;
  }

  // 3.1 Microinversores (excluyendo optimizadores DC/DC)
  const miSel = document.getElementById('step3-sel-microinverter');
  if (miSel && Array.isArray(catalog.microinverters)) {
    const pureMicros = catalog.microinverters.filter(m =>
      m && !(m.type && m.type.toLowerCase().includes('optimizador')) && !(m.model && m.model.toLowerCase().includes('optimi'))
    );
    const miSource = pureMicros.length > 0 ? pureMicros : catalog.microinverters;
    const curVal = (cfg.selectedMicroinverterId && miSource.some(m => m.id === cfg.selectedMicroinverterId))
      ? cfg.selectedMicroinverterId
      : (miSource[0] ? miSource[0].id : '');
    miSel.innerHTML = miSource.map(mi => {
      const isSel = (mi.id === curVal);
      return '<option value="' + mi.id + '"' + (isSel ? ' selected' : '') + '>' +
        mi.brand + ' · ' + mi.model + ' (' + Math.round(mi.kw * 1000) + ' W · ' + (mi.type || 'MLPE') + ' · ' + mi.price + ' €)' +
      '</option>';
    }).join('');
    if (curVal) miSel.value = curVal;
  }

  // 4. Baterías (agrupadas dinámicamente según compatibilidad LV / HV / AC con el inversor o microinversor activo)
  const batSel = document.getElementById('step3-sel-battery');
  if (batSel && Array.isArray(catalog.batteries)) {
    const curVal = cfg.selectedBatteryId || (catalog.batteries[0] ? catalog.batteries[0].id : '');
    const activeTopo = cfg.selectedTopology || 'inverter';
    const activeInv = (Array.isArray(catalog.inverters) && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || (catalog.inverters && catalog.inverters[0]) || null;
    const compatBats = [];
    const incompatBats = [];
    catalog.batteries.forEach(b => {
      if (!b) return;
      const res = wpResolveBatteryCompat(b, activeInv, activeTopo);
      if (res.compatible) compatBats.push({ b, cls: res.batClass });
      else incompatBats.push({ b, cls: res.batClass, reason: res.reason });
    });
    const fmtBatOpt = (entry, isIncompat) => {
      const b = entry.b;
      const isSel = (b.id === curVal);
      const clsTag = (entry.cls && entry.cls !== 'NONE') ? ('[' + entry.cls + '] ') : '';
      const capTxt = b.kwh > 0 ? (b.kwh + ' kWh · ' + b.price + ' €') : 'Sin almacenamiento adicional';
      const warnTag = isIncompat ? ' ⚠️' : '';
      return '<option value="' + b.id + '"' + (isSel ? ' selected' : '') + '>' +
        clsTag + b.brand + ' · ' + b.model + ' (' + capTxt + ')' + warnTag +
      '</option>';
    };
    const reqLabel = wpGetRequiredBatteryLabel(activeInv, activeTopo);
    if (incompatBats.length > 0) {
      batSel.innerHTML =
        '<optgroup label="✓ Compatibles (' + reqLabel + ')">' +
          compatBats.map(e => fmtBatOpt(e, false)).join('') +
        '</optgroup>' +
        '<optgroup label="⚠️ Incompatibles (tensión / acoplamiento distinto)">' +
          incompatBats.map(e => fmtBatOpt(e, true)).join('') +
        '</optgroup>';
    } else {
      batSel.innerHTML = compatBats.map(e => fmtBatOpt(e, false)).join('');
    }
    if (curVal) batSel.value = curVal;
  }

  if (typeof wpUpdateCableRoutesUI === 'function') {
    wpUpdateCableRoutesUI();
  }
}
window.populateStep3EquipmentSelectors = populateStep3EquipmentSelectors;

function _step4InferInvMeta(inv) {
  if (typeof window !== 'undefined' && typeof window._inferInvPhasesAndHybrid === 'function') {
    return window._inferInvPhasesAndHybrid(inv);
  }
  if (!inv) return { phases: 1, isHybrid: false, batClass: 'NONE' };
  const txt = ((inv.type || '') + ' ' + (inv.model || '') + ' ' + (inv.brand || '')).toLowerCase();
  const phases = (Number(inv.phases) === 3 || /trif[aá]sic|3f|400\s*v/.test(txt)) ? 3 : 1;
  const isHybrid = inv.batterySupported === true || (inv.batterySupported !== false && ((Number(inv.vBatMax) > 0) || /h[ií]brid|hybrid|gen24|plenticore|-l1\b|-m1\b|deye|victron/.test(txt)));
  let batClass = 'NONE';
  if (isHybrid) {
    const vMaxB = Number(inv.vBatMax) || 0;
    const vNomB = Number(inv.vBatNom) || 0;
    batClass = ((vMaxB > 0 && vMaxB <= 80) || (vNomB > 0 && vNomB <= 80) || /48\s*v|baja\s*tensi[oó]n|bajo\s*voltaje|low\s*voltage|(?<![a-z])lv(?![a-z])|deye|victron/.test(txt)) ? 'LV' : 'HV';
  }
  return { phases, isHybrid, batClass };
}

function _step4InferBatClass(bat) {
  if (typeof window !== 'undefined' && typeof window._inferBatteryClassForCatalog === 'function') {
    return window._inferBatteryClassForCatalog(bat);
  }
  if (!bat || bat.id === 'bat_none' || Number(bat.kwh) <= 0) return 'NONE';
  const txt = ((bat.brand || '') + ' ' + (bat.type || '') + ' ' + (bat.model || '')).toLowerCase();
  if (String(bat.coupling || '').toLowerCase() === 'ac' || bat.vBatClass === 'AC' || /\bac\b|enphase|iq battery/.test(txt)) return 'AC';
  const vMaxB = Number(bat.vBatMax) || 0;
  const vNomB = Number(bat.vBatNom || bat.voltage) || 0;
  if (bat.vBatClass === 'LV' || (vMaxB > 0 && vMaxB <= 80) || (vNomB > 0 && vNomB <= 80) || /48\s*v|51[.,]?2\s*v|baja\s*tensi[oó]n|bajo\s*voltaje|low\s*voltage|(?<![a-z])lv(?![a-z])|us2000|us3000|us5000|pylontech|pytes|se-g5|rw-m/.test(txt)) return 'LV';
  return 'HV';
}

function wpGetRequiredBatteryLabel(inv, topology) {
  if (topology === 'microinverter') return 'AC Coupling';
  const invMeta = _step4InferInvMeta(inv);
  if (!invMeta.isHybrid || invMeta.batClass === 'NONE') return 'Solo AC (inversor sin puerto DC)';
  return invMeta.batClass + ' o AC';
}

function wpResolveBatteryCompat(bat, inv, topology) {
  const batClass = _step4InferBatClass(bat);
  if (batClass === 'NONE' || (bat && bat.id === 'bat_none')) {
    return { compatible: true, batClass: 'NONE', reason: '' };
  }
  if (batClass === 'AC') {
    return { compatible: true, batClass: 'AC', reason: '' };
  }
  if (topology === 'microinverter') {
    return { compatible: false, batClass, reason: 'Microinversores requieren batería AC' };
  }
  const invMeta = _step4InferInvMeta(inv);
  if (!invMeta.isHybrid || invMeta.batClass === 'NONE') {
    return { compatible: false, batClass, reason: 'Inversor sin puerto DC de batería' };
  }
  if (invMeta.batClass !== batClass) {
    return { compatible: false, batClass, reason: 'Inversor ' + invMeta.batClass + ' incompatible con batería ' + batClass };
  }
  return { compatible: true, batClass, reason: '' };
}
window.wpResolveBatteryCompat = wpResolveBatteryCompat;

function wpAutoMatchCompatibleBattery(reasonLabel, silent) {
  const cfg = window.solarProjectConfig;
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
  if (!cfg || !catalog || !Array.isArray(catalog.batteries) || catalog.batteries.length === 0) return false;
  if (!cfg.selectedBatteryId || cfg.selectedBatteryId === 'bat_none') return false;

  const activeTopo = cfg.selectedTopology || 'inverter';
  const activeInv = (Array.isArray(catalog.inverters) && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || (catalog.inverters && catalog.inverters[0]) || null;
  const curBat = catalog.batteries.find(b => b.id === cfg.selectedBatteryId);
  if (!curBat) return false;

  const curRes = wpResolveBatteryCompat(curBat, activeInv, activeTopo);
  if (curRes.compatible) return false;

  const targetKwh = Number(curBat.kwh) || 5.0;
  const candidates = catalog.batteries
    .filter(b => b && b.id !== 'bat_none' && Number(b.kwh) > 0 && wpResolveBatteryCompat(b, activeInv, activeTopo).compatible)
    .sort((a, b) => Math.abs((Number(a.kwh) || 0) - targetKwh) - Math.abs((Number(b.kwh) || 0) - targetKwh));

  let nextBat = candidates[0] || catalog.batteries.find(b => b && b.id === 'bat_none') || catalog.batteries[0];
  if (!nextBat || nextBat.id === cfg.selectedBatteryId) return false;

  cfg.selectedBatteryId = nextBat.id;
  if (cfg.autoSizing && cfg.autoSizing.batteries) {
    cfg.autoSizing.batteries.count = (nextBat.id === 'bat_none' || Number(nextBat.kwh) <= 0) ? 0 : Math.max(1, cfg.autoSizing.batteries.count || 1);
  }
  const batSel = document.getElementById('step3-sel-battery');
  if (batSel) batSel.value = nextBat.id;

  if (!silent && typeof showToast === 'function') {
    const reqLbl = wpGetRequiredBatteryLabel(activeInv, activeTopo);
    if (nextBat.id === 'bat_none' || Number(nextBat.kwh) <= 0) {
      showToast('EMPAREJAMIENTO ELÉCTRICO', 'Sin batería compatible (' + reqLbl + ') en catálogo: cambiado a Sin Almacenamiento para evitar bloqueo.', 'warning', 4500);
    } else {
      showToast('EMPAREJAMIENTO AUTOMÁTICO', 'Batería ajustada a ' + nextBat.brand + ' ' + nextBat.model + ' para casar con ' + reqLbl + '.', 'info', 4000);
    }
  }
  return true;
}
window.wpAutoMatchCompatibleBattery = wpAutoMatchCompatibleBattery;

function step3SetTopology(topo) {
  if (!window.solarProjectConfig) window.solarProjectConfig = {};
  window.solarProjectConfig.selectedTopology = topo;

  ['inverter', 'micro', 'optim'].forEach(k => {
    const btn = document.getElementById('step3-topo-' + k);
    if (btn) {
      const isAct = (k === 'inverter' && topo === 'inverter') || (k === 'micro' && topo === 'microinverter') || (k === 'optim' && topo === 'optimizer');
      btn.classList.toggle('active', isAct);
      if (isAct) {
        btn.style.background = (topo === 'microinverter') ? 'rgba(16,185,129,0.3)' : (topo === 'optimizer' ? 'rgba(245,158,11,0.3)' : 'rgba(14,165,233,0.3)');
        btn.style.borderColor = (topo === 'microinverter') ? '#10B981' : (topo === 'optimizer' ? '#F59E0B' : '#38BDF8');
        btn.style.color = (topo === 'microinverter') ? '#34D399' : (topo === 'optimizer' ? '#FBBF24' : '#38BDF8');
      } else {
        btn.style.background = 'rgba(14, 165, 233, 0.08)';
        btn.style.borderColor = 'rgba(14, 165, 233, 0.25)';
        btn.style.color = '#fff';
      }
    }
  });

  const rowInv = document.getElementById('step3-row-inverter');
  const rowMi = document.getElementById('step3-row-microinverter');
  const rowOpt = document.getElementById('step3-row-optimizer');
  const ctrlInv = document.getElementById('step3-ctrl-inverters');
  const ctrlMi = document.getElementById('step3-ctrl-microinverters');

  const archTag = document.getElementById('step3-topo-arch-tag');
  const explainerText = document.getElementById('step3-topo-explainer-text');
  const explainerBanner = document.getElementById('step3-topo-explainer-banner');

  if (topo === 'microinverter') {
    if (rowInv) rowInv.style.display = 'none';
    if (rowOpt) rowOpt.style.display = 'none';
    if (rowMi) rowMi.style.display = 'block';
    if (ctrlInv) ctrlInv.style.display = 'none';
    if (ctrlMi) ctrlMi.style.display = 'block';
    if (archTag) {
      archTag.textContent = 'MICROINVERSORES AC (SIN CENTRAL)';
      archTag.style.background = 'rgba(16,185,129,0.15)';
      archTag.style.color = '#34D399';
    }
    if (explainerText) {
      explainerText.innerHTML = '<strong style="color:#34D399;">Arquitectura Microinversores (AC):</strong> No requiere inversor central. Cada microinversor se monta en tejado y convierte DC a AC a 230V directamente.';
    }
    if (explainerBanner) {
      explainerBanner.style.borderColor = 'rgba(16,185,129,0.3)';
    }
  } else if (topo === 'optimizer') {
    if (rowInv) rowInv.style.display = 'block';
    if (rowOpt) rowOpt.style.display = 'block';
    if (rowMi) rowMi.style.display = 'none';
    if (ctrlInv) ctrlInv.style.display = 'block';
    if (ctrlMi) ctrlMi.style.display = 'none';
    if (archTag) {
      archTag.textContent = 'INVERSOR CENTRAL + OPTIMIZADORES';
      archTag.style.background = 'rgba(245,158,11,0.15)';
      archTag.style.color = '#FBBF24';
    }
    if (explainerText) {
      explainerText.innerHTML = '<strong style="color:#FBBF24;">Arquitectura Híbrida (Inversor + MLPE):</strong> Conexión en serie de paneles con Optimizadores DC/DC adosados, conectados al Inversor de Red principal.';
    }
    if (explainerBanner) {
      explainerBanner.style.borderColor = 'rgba(245,158,11,0.3)';
    }
  } else {
    if (rowInv) rowInv.style.display = 'block';
    if (rowOpt) rowOpt.style.display = 'none';
    if (rowMi) rowMi.style.display = 'none';
    if (ctrlInv) ctrlInv.style.display = 'block';
    if (ctrlMi) ctrlMi.style.display = 'none';
    if (archTag) {
      archTag.textContent = 'INVERSOR STRING CENTRAL';
      archTag.style.background = 'rgba(56,189,248,0.15)';
      archTag.style.color = '#38BDF8';
    }
    if (explainerText) {
      explainerText.innerHTML = '<strong style="color:#38BDF8;">Inversor String Central:</strong> Los paneles se conectan en serie (DC) directamente a las entradas MPPT del inversor central.';
    }
    if (explainerBanner) {
      explainerBanner.style.borderColor = 'rgba(56,189,248,0.3)';
    }
  }

  wpAutoMatchCompatibleBattery('topología ' + topo);
  if (typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
  step3UpdateHardwareSelection();
  if (typeof wpUpdateStep4Checklist === 'function') wpUpdateStep4Checklist();
  if (typeof wpComputeAutoSizing === 'function') wpComputeAutoSizing();
  if (typeof wpRefreshAutoEngineeringBanner === 'function') wpRefreshAutoEngineeringBanner(topo);
  if (typeof setElectricalEquipmentVisibility === 'function') {
    const _curSt = (typeof wpCurrentStep !== 'undefined') ? wpCurrentStep : ((typeof window !== 'undefined' && window.wpCurrentStep) || 1);
    setElectricalEquipmentVisibility(_curSt >= 4);
  }
  if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();
}

function wpSyncGridSupplyUI(totalKwp) {
  const cfg = window.solarProjectConfig || {};
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : {};
  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfg.selectedModuleId)) || (catalog.modules && catalog.modules[0]) || { wp: 450 };

  let kwp = (typeof totalKwp === 'number' && isFinite(totalKwp) && totalKwp >= 0) ? totalKwp : null;
  if (kwp === null) {
    const totals = _resolveProjectFieldTotals(catalog, mod, cfg, null, cfg.lastEstimatedPanels || (cfg.totalPanels || 0));
    kwp = totals.totalKwp || 0;
  }

  // Calcular potencia nominal AC actual (inversores string o microinversores)
  const topo = cfg.selectedTopology || 'inverter';
  let currentAcKw = 0;
  if (topo === 'microinverter') {
    const curMi = (catalog.microinverters && catalog.microinverters.find(m => m.id === cfg.selectedMicroinverterId)) || (catalog.microinverters && catalog.microinverters[0]);
    const miCount = (cfg.autoSizing && cfg.autoSizing.microinverters && cfg.autoSizing.microinverters.count > 0)
      ? cfg.autoSizing.microinverters.count
      : 0;
    currentAcKw = curMi ? ((curMi.kw || 0.8) * miCount) : 0;
  } else {
    const curInv = (catalog.inverters && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || cfg.lastVirtualInverter;
    const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count > 0)
      ? cfg.autoSizing.inverters.count
      : 1;
    currentAcKw = curInv ? ((curInv.kw || 5.0) * invCount) : 0;
  }

  // [RD 1699/2011 Art. 12.2]: Límite legal 15 kW nominales AC.
  // Con sobredimensionamiento máximo 1.50x DC/AC admite hasta 22.5 kWp DC sobre inversor de 15 kW AC.
  // Si el usuario tiene un campo superior, NO bloqueamos el clic con disabled=true (evita clic mudo sin Toast).
  const isOver15kW = (kwp > 22.5) || (topo === 'microinverter' && currentAcKw > 15.0);
  if (isOver15kW && cfg.gridSupply !== 'three_phase') {
    cfg.gridSupply = 'three_phase';
  }
  const isTri = (cfg.gridSupply === 'three_phase' || isOver15kW);

  const btnMono = document.getElementById('step3-grid-single-phase');
  const btnTri = document.getElementById('step3-grid-three-phase');
  const noticeEl = document.getElementById('step3-grid-supply-notice');

  if (btnMono && btnTri) {
    if (isOver15kW) {
      btnMono.disabled = false;
      btnMono.setAttribute('aria-disabled', 'true');
      btnMono.style.opacity = '0.5';
      btnMono.style.cursor = 'not-allowed';
      btnMono.title = 'Restringido por RD 1699/2011 Art. 12.2: Para Pn > 15 kW AC (> 22.5 kWp DC máx) la conexión debe ser trifásica. Haz clic para ver detalle.';
      btnMono.classList.remove('active');
      btnMono.style.background = 'rgba(0,0,0,0.25)';
      btnMono.style.borderColor = 'rgba(245,158,11,0.35)';
      btnMono.style.color = '#94a3b8';

      btnTri.disabled = false;
      btnTri.removeAttribute('aria-disabled');
      btnTri.style.opacity = '1.0';
      btnTri.style.cursor = 'pointer';
      btnTri.title = 'Conexión Trifásica reglamentaria (RD 1699/2011 Art. 12.2)';
      btnTri.classList.add('active');
      btnTri.style.background = 'rgba(16,185,129,0.3)';
      btnTri.style.borderColor = '#10B981';
      btnTri.style.color = '#34D399';
    } else {
      btnMono.disabled = false;
      btnMono.removeAttribute('aria-disabled');
      btnMono.style.opacity = '1.0';
      btnMono.style.cursor = 'pointer';
      btnMono.title = 'Conexión Monofásica 230 V (admisible hasta 15 kW AC nominales según RD 1699/2011)';
      btnMono.classList.toggle('active', !isTri);
      btnMono.style.background = !isTri ? 'rgba(14,165,233,0.3)' : 'rgba(14,165,233,0.06)';
      btnMono.style.borderColor = !isTri ? '#38BDF8' : 'rgba(14,165,233,0.25)';
      btnMono.style.color = !isTri ? '#38BDF8' : '#cbd5e1';

      btnTri.disabled = false;
      btnTri.removeAttribute('aria-disabled');
      btnTri.style.opacity = '1.0';
      btnTri.style.cursor = 'pointer';
      btnTri.title = 'Conexión Trifásica 400 V (desequilibrio entre fases ≤ 5 kW)';
      btnTri.classList.toggle('active', isTri);
      btnTri.style.background = isTri ? 'rgba(16,185,129,0.3)' : 'rgba(14,165,233,0.06)';
      btnTri.style.borderColor = isTri ? '#10B981' : 'rgba(14,165,233,0.25)';
      btnTri.style.color = isTri ? '#34D399' : '#cbd5e1';
    }
  }

  if (noticeEl) {
    if (isOver15kW) {
      noticeEl.style.display = 'flex';
      noticeEl.style.alignItems = 'center';
      noticeEl.style.gap = '6px';
      noticeEl.style.background = 'rgba(245, 158, 11, 0.12)';
      noticeEl.style.border = '1px solid rgba(245, 158, 11, 0.35)';
      noticeEl.style.color = '#FBBF24';
      noticeEl.innerHTML = '<span style="font-size:12px;">⚖️</span> <span><strong>RD 1699/2011 (Art. 12.2):</strong> Campo de ' + kwp.toFixed(1) + ' kWp (' + currentAcKw.toFixed(1) + ' kW AC) supera el límite monofásico de 15 kW AC (hasta 22.5 kWp DC). Conexión trifásica obligatoria (desequilibrio ≤ 5 kW).</span>';
    } else if (!isTri) {
      const highMonoNote = (currentAcKw > 10.0)
        ? ' <em>(Aviso: algunas distribuidoras limitan acometidas 1F a 10–14,49 kW).</em>'
        : '';
      noticeEl.style.display = 'flex';
      noticeEl.style.alignItems = 'center';
      noticeEl.style.gap = '6px';
      noticeEl.style.background = 'rgba(14, 165, 233, 0.12)';
      noticeEl.style.border = '1px solid rgba(14, 165, 233, 0.35)';
      noticeEl.style.color = '#38BDF8';
      noticeEl.innerHTML = '<span style="font-size:12px;">⚡</span> <span><strong>Monofásica (230 V):</strong> Activa para ' + kwp.toFixed(1) + ' kWp / ' + currentAcKw.toFixed(1) + ' kW AC (límite legal ≤ 15 kW AC).' + highMonoNote + '</span>';
    } else {
      noticeEl.style.display = 'flex';
      noticeEl.style.alignItems = 'center';
      noticeEl.style.gap = '6px';
      noticeEl.style.background = 'rgba(16, 185, 129, 0.10)';
      noticeEl.style.border = '1px solid rgba(16, 185, 129, 0.30)';
      noticeEl.style.color = '#34D399';
      noticeEl.innerHTML = '<span style="font-size:12px;">⚡</span> <span><strong>Trifásica (400 V):</strong> Activa para ' + kwp.toFixed(1) + ' kWp / ' + currentAcKw.toFixed(1) + ' kW AC (desequilibrio entre fases ≤ 5 kW).</span>';
    }

    // Cruce con factura auditada: avisar si la factura es monofásica (2.0TD) y el diseño es trifásico (400 V)
    const upg = (typeof window.wpDetectSingleToThreePhaseUpgrade === 'function') ? window.wpDetectSingleToThreePhaseUpgrade() : null;
    if (upg && upg.needed) {
      const topRowHtml = '<div style="display:flex;align-items:center;gap:6px;">' + noticeEl.innerHTML + '</div>';
      noticeEl.style.display = 'flex';
      noticeEl.style.flexDirection = 'column';
      noticeEl.style.alignItems = 'stretch';
      noticeEl.style.gap = '5px';
      noticeEl.style.background = 'rgba(245, 158, 11, 0.14)';
      noticeEl.style.border = '1px solid rgba(245, 158, 11, 0.45)';
      noticeEl.style.color = '#FCD34D';
      noticeEl.innerHTML = topRowHtml +
        '<div style="margin-top:2px;padding-top:5px;border-top:1px dashed rgba(245,158,11,0.35);font-size:9.5px;color:#FDE68A;line-height:1.35;">' +
          '<strong>⚠️ Posible cambio a trifásica requerido:</strong> La factura auditada es <b>' + upg.billTariff + '</b> (' + upg.potP1 + ' kW), pero esta instalación funciona en <b>trifásica (400 V)</b>. Si el suministro actual es monofásico, conlleva adecuación de derivación/CGMP, nuevo CIE y trámite con distribuidora.' +
          '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px;">' +
            '<button type="button" onclick="if(typeof wpOpenPricingReviewModal===\'function\') wpOpenPricingReviewModal();" style="font-size:9px;font-weight:600;padding:2px 7px;border-radius:4px;cursor:pointer;border:1px solid rgba(245,158,11,0.55);background:rgba(15,23,42,0.65);color:#FBBF24;">⚡ Incluir partida en presupuesto</button>' +
            '<button type="button" onclick="if(window.solarProjectConfig){window.solarProjectConfig.billAlreadyThreePhase=true;} if(typeof wpSyncGridSupplyUI===\'function\') wpSyncGridSupplyUI();" style="font-size:9px;font-weight:600;padding:2px 7px;border-radius:4px;cursor:pointer;border:1px solid rgba(148,163,184,0.4);background:rgba(15,23,42,0.45);color:#CBD5E1;">✓ Ya es trifásica</button>' +
          '</div>' +
        '</div>';
    } else {
      noticeEl.style.flexDirection = 'row';
    }
  }
}

function wpDetectSingleToThreePhaseUpgrade() {
  const cfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : null;
  const ba = (typeof window !== 'undefined' && window.RA && window.RA.billAuditor) ? window.RA.billAuditor : null;
  const bill = ba && ba.currentBill ? ba.currentBill : null;
  const comp = ba && ba.comparison ? ba.comparison : null;
  if (!cfg || !bill) return { needed: false };
  if (cfg.noBillMode || cfg.billAlreadyThreePhase) return { needed: false };

  const modVal = (typeof document !== 'undefined' && document.getElementById('doc-modalidad'))
    ? document.getElementById('doc-modalidad').value
    : (cfg.installationModality || '');
  if (modVal === 'aislada' || modVal === 'off_grid') return { needed: false };

  const isDesignThreePhase = (cfg.gridSupply === 'three_phase');
  if (!isDesignThreePhase) return { needed: false };

  const tariff = String(bill.tarifaAcceso || '2.0TD').trim().toUpperCase();
  const potP1 = Number(bill.potenciaP1 || (comp && comp.potenciaContratadaP1) || 4.6) || 4.6;
  const isBillSinglePhase = tariff.startsWith('2.0') && potP1 <= 15;
  if (!isBillSinglePhase) return { needed: false };

  return {
    needed: true,
    billTariff: tariff,
    potP1: Number(potP1.toFixed(2))
  };
}
window.wpDetectSingleToThreePhaseUpgrade = wpDetectSingleToThreePhaseUpgrade;
window.wpSyncGridSupplyUI = wpSyncGridSupplyUI;

function wpSetGridSupply(supply, manual = true) {
  if (!window.solarProjectConfig) window.solarProjectConfig = {};
  const cfg = window.solarProjectConfig;

  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : {};
  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfg.selectedModuleId)) || (catalog.modules && catalog.modules[0]) || { wp: 450 };
  const totals = _resolveProjectFieldTotals(catalog, mod, cfg, null, cfg.lastEstimatedPanels || (cfg.totalPanels || 0));
  const currentKwp = totals.totalKwp || 0;
  const topo = cfg.selectedTopology || 'inverter';

  // Evaluar potencia AC actual en microinversores para bloqueo RD 1699 Art. 12.2
  let microAcKw = 0;
  if (topo === 'microinverter') {
    const curMi = (catalog.microinverters && catalog.microinverters.find(m => m.id === cfg.selectedMicroinverterId)) || (catalog.microinverters && catalog.microinverters[0]);
    const miCount = (cfg.autoSizing && cfg.autoSizing.microinverters && cfg.autoSizing.microinverters.count > 0)
      ? cfg.autoSizing.microinverters.count : 0;
    microAcKw = curMi ? ((curMi.kw || 0.8) * miCount) : 0;
  }

  // [RD 1699/2011 Art. 12.2]: Límite legal 15 kW nominales AC (hasta 22.5 kWp DC a 1.50x)
  if (supply === 'single_phase' && (currentKwp > 22.5 || (topo === 'microinverter' && microAcKw > 15.0))) {
    cfg.gridSupply = 'three_phase';
    if (manual) cfg.userManuallySelectedGridSupply = true;
    wpSyncGridSupplyUI(currentKwp);
    if (typeof showToast === 'function') {
      showToast(
        '⚠️ BLOQUEO RD 1699/2011',
        'Potencia de ' + currentKwp.toFixed(1) + ' kWp supera los 15 kW AC nominales admisibles en monofásica (máx. ~22.5 kWp DC). Reduce placas o mantén trifásica.',
        'warning',
        5000
      );
    }
    return;
  }

  // Detectar si el inversor actual es incompatible con el cambio de tipo de red
  const curInv = (catalog.inverters && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || cfg.lastVirtualInverter;
  const invPhases = curInv
    ? (typeof window.raInverterPhases === 'function' ? window.raInverterPhases(curInv) : (curInv.phases === 1 ? 1 : 3))
    : 3;
  const isInvThreePhase = (invPhases === 3);
  const isInvSinglePhase = (invPhases === 1);
  const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count > 0)
    ? cfg.autoSizing.inverters.count : 1;
  const currentAcKw = curInv ? ((curInv.kw || 5.0) * invCount) : 0;
  const maxPhaseDeltaKw = curInv ? ((Math.ceil(invCount / 3) - Math.floor(invCount / 3)) * (curInv.kw || 0)) : 0;

  let needsInverterReset = false;
  if (topo !== 'microinverter') {
    if (supply === 'single_phase' && (isInvThreePhase || currentAcKw > 15.0)) {
      needsInverterReset = true;
    } else if (supply === 'three_phase' && isInvSinglePhase && (maxPhaseDeltaKw > 5.0 || currentKwp > 5.0)) {
      needsInverterReset = true;
    }
  }

  cfg.gridSupply = supply;
  if (manual) cfg.userManuallySelectedGridSupply = true;

  // Si el usuario vuelve a monofásica, desactivar automáticamente la partida de cambio a trifásica si estaba marcada
  if (supply === 'single_phase' && typeof window.RAPricing !== 'undefined' && typeof window.RAPricing.getCommercialConfig === 'function') {
    const _comm = window.RAPricing.getCommercialConfig();
    if (_comm && Array.isArray(_comm.addons)) {
      const _pAddon = _comm.addons.find(a => a && a.id === 'phase_upgrade_3f' && a.enabled);
      if (_pAddon) {
        _pAddon.enabled = false;
        window.RAPricing._sessionCommercialConfig = _comm;
        if (typeof window.RAPricing.saveCommercialConfig === 'function') {
          window.RAPricing.saveCommercialConfig(_comm);
        }
      }
    }
  }

  if (needsInverterReset) {
    cfg.userManuallySelectedInverter = false;
    delete cfg.selectedInverterId;
  }

  // Auto-reajustar el inversor óptimo adaptado a la nueva red (forzando si había incompatibilidad de fases)
  if (typeof wpAutoSelectOptimalEngineering === 'function') {
    wpAutoSelectOptimalEngineering(needsInverterReset);
  } else if (typeof wpComputeAutoSizing === 'function') {
    wpComputeAutoSizing();
  }

  if (typeof populateStep3EquipmentSelectors === 'function') {
    populateStep3EquipmentSelectors();
  }
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
  wpSyncGridSupplyUI(currentKwp);
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }

  if (typeof showToast === 'function') {
    if (supply === 'single_phase') {
      showToast('⚡ RED MONOFÁSICA ACTIVADA (230 V)', 'Acometida configurada en monofásica (límite ≤ 15 kW AC según RD 1699/2011). Equipos y cálculo AC adaptados.', 'info', 3500);
    } else {
      showToast('⚡⚡⚡ RED TRIFÁSICA ACTIVADA (400 V)', 'Acometida configurada en trifásica equilibrada (desequilibrio ≤ 5 kW). Equipos y cálculo AC adaptados.', 'info', 3500);
    }
  }
}
window.wpSetGridSupply = wpSetGridSupply;

function wpSyncProtectionOptionsUI() {
  const cfg = window.solarProjectConfig || {};
  const rodEl = document.getElementById('step4-chk-lightning-rod');
  const bkpEl = document.getElementById('step4-chk-backup-box');
  const batDcEl = document.getElementById('step4-chk-bat-dc-box');
  const cgbtEl = document.getElementById('step4-chk-new-cgbt');
  if (rodEl) rodEl.checked = !!cfg.hasExternalLightningRod;
  if (bkpEl) bkpEl.checked = (cfg.includeBackupBox === true);
  if (batDcEl) batDcEl.checked = (cfg.includeBatteryDcBox === true);
  if (cgbtEl) cgbtEl.checked = (cfg.includeNewCgbt === true);
}
window.wpSyncProtectionOptionsUI = wpSyncProtectionOptionsUI;

function wpSetProtectionOption(key, checked) {
  if (!window.solarProjectConfig) window.solarProjectConfig = {};
  window.solarProjectConfig[key] = !!checked;
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
  if (typeof ProjectHierarchy !== 'undefined' && typeof ProjectHierarchy.notify === 'function') {
    ProjectHierarchy.notify('electrical_updated');
  }
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
}
window.wpSetProtectionOption = wpSetProtectionOption;

function step3EditCurrentEquipment(category) {
  const cfg = window.solarProjectConfig || {};
  let currentId = '';
  let modalCategory = category;
  if (category === 'modules') currentId = cfg.selectedModuleId;
  else if (category === 'inverters') currentId = cfg.selectedInverterId;
  else if (category === 'microinverters') currentId = cfg.selectedMicroinverterId;
  else if (category === 'optimizers') {
    const optSel = document.getElementById('step3-sel-optimizer');
    currentId = cfg.selectedOptimizerId || (optSel ? optSel.value : '');
    modalCategory = 'microinverters';
  }
  else if (category === 'batteries') currentId = cfg.selectedBatteryId;

  openEquipmentCatalogModal(modalCategory);
  if (currentId) {
    openEditEquipmentModal(modalCategory, currentId);
  }
}

function step2SelectModule(id) {
  if (!id) return;
  if (window.solarProjectConfig) {
    window.solarProjectConfig.selectedModuleId = id;
  }
  // [SINCRONIZACION] Aplicar el modulo elegido a todos los faldones existentes (Fuente de Verdad)
  if (typeof WP !== 'undefined' && WP && WP.polylines) {
    WP.polylines.forEach(poly => {
      poly.moduleId = id;
      poly._orientCompCache = null;
    });
  }

  const selFaldon = document.getElementById('faldon-module-select');
  if (selFaldon) selFaldon.value = id;

  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (catalog && Array.isArray(catalog.modules)) {
    const m = catalog.modules.find(x => x.id === id);
    if (m && typeof panelConfig !== 'undefined') {
      panelConfig.potencia = m.wp || 450;
      panelConfig.largo = m.l || 2.10;
      panelConfig.ancho = m.w || 1.05;
      panelConfig.precio = m.price || 115;
      panelConfig.modelo = (m.brand || '') + ' ' + (m.model || '');
      panelConfig.rendimiento = m.eff || 21.5;
      panelConfig.tecnologia = m.tec || panelConfig.tecnologia || 'Monocristalino';
      panelConfig.voc = m.voc || panelConfig.voc || 41.5;
      panelConfig.isc = m.isc || panelConfig.isc || 13.8;
      panelConfig.vmp = m.vmp || panelConfig.vmp || 34.5;
      panelConfig.imp = m.imp || panelConfig.imp || 13.05;
      panelConfig.gammaVoc = m.tempCoeffVoc || m.gammaVoc || m.betaVoc || -0.0028;
      panelConfig.tempCoeffVoc = m.tempCoeffVoc || m.gammaVoc || m.betaVoc || -0.0028;
      panelConfig.tempCoeffPmax = m.tempCoeffPmax || m.gammaPmp || -0.0035;
      panelConfig.gammaPmp = panelConfig.tempCoeffPmax;
      panelConfig.bifacial = !!(m.bifacial || m.isBifacial || (m.bifacialityFactor && m.bifacialityFactor > 0) || (m.tec && String(m.tec).toLowerCase().includes('bifacial')));
      panelConfig.bifacialityFactor = typeof m.bifacialityFactor === 'number' ? m.bifacialityFactor : (panelConfig.bifacial ? 0.75 : 0);
    }
  }

  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Módulo FV global modificado');
  }
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
  wpUpdateStep2ModuleBadge();
  if (typeof wpPopulateFaldonCard === 'function') {
    wpPopulateFaldonCard();
  }
  if (typeof step5RegenerateLayout === 'function') {
    step5RegenerateLayout();
  }
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
}
window.step2SelectModule = step2SelectModule;

function wpUpdateStep2ModuleBadge() {
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  const cfg = window.solarProjectConfig || {};
  const badge = document.getElementById('step2-module-spec-badge');
  if (!catalog || !badge) return;
  const mod = catalog.modules.find(m => m.id === cfg.selectedModuleId) || catalog.modules[0];
  if (mod) {
    badge.innerHTML = '<span><i data-lucide="ruler" class="icon-sm"></i> ' + (mod.l || 2.1).toFixed(2) + '×' + (mod.w || 1.05).toFixed(2) + 'm · ' + (mod.wp || 450) + ' Wp</span><span style="color:#38BDF8;font-weight:600;">' + (mod.eff ? (mod.eff + '%') : '') + ' · ' + (mod.price || 115) + ' €</span>';
  }
}
window.wpUpdateStep2ModuleBadge = wpUpdateStep2ModuleBadge;

function step3UpdateHardwareSelection() {
  const invSel = document.getElementById('step3-sel-inverter');
  const faldonModSel = document.getElementById('faldon-module-select');
  const miSel  = document.getElementById('step3-sel-microinverter');
  const batSel = document.getElementById('step3-sel-battery');

  const prevModuleId = (window.solarProjectConfig && window.solarProjectConfig.selectedModuleId) ? window.solarProjectConfig.selectedModuleId : null;
  let moduleActuallyChanged = false;

  const prevInverterId = (window.solarProjectConfig && window.solarProjectConfig.selectedInverterId) ? window.solarProjectConfig.selectedInverterId : null;
  if (invSel && invSel.value) {
    const invChanged = !!(prevInverterId && prevInverterId !== invSel.value);
    if (invChanged) {
      if (window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.inverters) {
        window.solarProjectConfig.autoSizing.inverters.isManual = false;
      }
      window.solarProjectConfig.userManuallySelectedInverter = true;
      delete window.solarProjectConfig.missingCatalogInverterSpec;
    }
    window.solarProjectConfig.selectedInverterId = invSel.value;
    // Sincronizar acometida si el inversor elegido es trifásico y la red seguía en monofásica
    if (invChanged && window.solarProjectConfig.gridSupply === 'single_phase') {
      const catRef = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
      const pickedInv = catRef && Array.isArray(catRef.inverters) ? catRef.inverters.find(i => i.id === invSel.value) : null;
      const pickedPh = (pickedInv && typeof window.raInverterPhases === 'function')
        ? window.raInverterPhases(pickedInv)
        : ((pickedInv && pickedInv.phases === 3) ? 3 : 1);
      if (pickedPh === 3) {
        window.solarProjectConfig.gridSupply = 'three_phase';
        if (typeof wpSyncGridSupplyUI === 'function') wpSyncGridSupplyUI();
      }
    }
    if (invChanged) {
      wpAutoMatchCompatibleBattery('cambio de inversor');
      if (typeof wpAutoMatchCompatibleOptimizer === 'function') wpAutoMatchCompatibleOptimizer('cambio de inversor');
      if (typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
    }
  }
  let newModValue = null;
  if (typeof document !== 'undefined' && document.activeElement === faldonModSel && faldonModSel && faldonModSel.value) {
    newModValue = faldonModSel.value;
    if (typeof WP !== 'undefined' && WP && WP.polylines && WP.selectedPolyIdx >= 0 && WP.polylines[WP.selectedPolyIdx]) {
      WP.polylines[WP.selectedPolyIdx].moduleId = newModValue;
    }
  } else {
    newModValue = faldonModSel && faldonModSel.value;
  }

  if (newModValue) {
    if (prevModuleId && prevModuleId !== newModValue) {
      moduleActuallyChanged = true;
    }
    window.solarProjectConfig.selectedModuleId = newModValue;

    // Respetar módulo específico del faldón activo en faldonModSel
    const activePoly = (typeof WP !== 'undefined' && WP && WP.polylines && WP.selectedPolyIdx >= 0 && WP.polylines[WP.selectedPolyIdx]) ? WP.polylines[WP.selectedPolyIdx] : null;
    if (faldonModSel) {
      if (activePoly && activePoly.moduleId) {
        if (faldonModSel.value !== activePoly.moduleId) faldonModSel.value = activePoly.moduleId;
      } else if (faldonModSel.value !== newModValue) {
        faldonModSel.value = newModValue;
      }
    }
    if (typeof wpUpdateStep2ModuleBadge === 'function') wpUpdateStep2ModuleBadge();
    
    // SSOT Sync: Actualizar panelConfig global automáticamente
    const catalogMod = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
    if (catalogMod && Array.isArray(catalogMod.modules)) {
      const m = catalogMod.modules.find(x => x.id === newModValue);
      if (m && typeof panelConfig !== 'undefined') {
        panelConfig.potencia = m.wp || 450;
        panelConfig.largo = m.l || 2.10;
        panelConfig.ancho = m.w || 1.05;
        panelConfig.precio = m.price || 115;
        panelConfig.modelo = (m.brand || '') + ' ' + (m.model || '');
        panelConfig.rendimiento = m.eff || 21.5;
        panelConfig.voc = m.voc || 41.5;
        panelConfig.isc = m.isc || 13.8;
        panelConfig.vmp = m.vmp || 34.5;
        panelConfig.imp = m.imp || 13.05;
      }
      if (moduleActuallyChanged && typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
    }
  }

  const optSel = document.getElementById('step3-sel-optimizer');
  if (optSel && optSel.value) {
    window.solarProjectConfig.selectedOptimizerId = optSel.value;
  }

  const prevMicroId = (window.solarProjectConfig && window.solarProjectConfig.selectedMicroinverterId) ? window.solarProjectConfig.selectedMicroinverterId : null;
  if (miSel && miSel.value && miSel.value !== '__mixed__') {
    const activeScope = (typeof window !== 'undefined' && window.step4RoofScopeState) ? window.step4RoofScopeState.activeScope : 'all';
    const activePoly = (typeof activeScope === 'number' && typeof WP !== 'undefined' && Array.isArray(WP.polylines)) ? WP.polylines[activeScope] : null;
    let microSelectionChanged = false;
    if (activePoly && document.activeElement === miSel) {
      const roofTopo = activePoly.assignedTopology || window.solarProjectConfig.selectedTopology || 'inverter';
      if (roofTopo === 'microinverter') {
        microSelectionChanged = activePoly.microinverterId !== miSel.value;
        activePoly.microinverterId = miSel.value;
      } else if (roofTopo === 'optimizer') {
        microSelectionChanged = activePoly.optimizerId !== miSel.value;
        activePoly.optimizerId = miSel.value;
      } else {
        microSelectionChanged = prevMicroId !== miSel.value;
        window.solarProjectConfig.selectedMicroinverterId = miSel.value;
      }
      if (typeof wpRenderStep4RoofScopeUI === 'function') wpRenderStep4RoofScopeUI();
    } else {
      if (prevMicroId && prevMicroId !== miSel.value) {
        microSelectionChanged = true;
        if (window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.microinverters) {
          window.solarProjectConfig.autoSizing.microinverters.isManual = false;
        }
        // Al cambiar el microinversor global (ámbito 'all'), limpiar overrides obsoletos por faldón para alinear Rack y Tarjeta 4.2
        if (typeof WP !== 'undefined' && Array.isArray(WP.polylines)) {
          WP.polylines.forEach(p => {
            if (p && p.microinverterId) p.microinverterId = null;
          });
        }
      }
      window.solarProjectConfig.selectedMicroinverterId = miSel.value;
      if (typeof wpRenderStep4RoofScopeUI === 'function') wpRenderStep4RoofScopeUI();
    }
    if (microSelectionChanged) {
      window.solarProjectConfig.userManuallySelectedInverter = true;
    }
  }

  const prevBatId = (window.solarProjectConfig && window.solarProjectConfig.selectedBatteryId) ? window.solarProjectConfig.selectedBatteryId : null;
  if (batSel && batSel.value) {
    if (prevBatId && prevBatId !== batSel.value) {
      if (window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.batteries) {
        window.solarProjectConfig.autoSizing.batteries.isManual = false;
        if (batSel.value !== 'bat_none' && (!window.solarProjectConfig.autoSizing.batteries.count || window.solarProjectConfig.autoSizing.batteries.count === 0)) {
          window.solarProjectConfig.autoSizing.batteries.count = 1;
        }
      }
      if (window.RAPricing && window.RAPricing.currentSessionPricing) {
        window.RAPricing.currentSessionPricing.batPrice = null;
      }
      try {
        const _saved = localStorage.getItem('ra_pricing_defaults');
        if (_saved) {
          const _p = JSON.parse(_saved);
          if (_p && typeof _p === 'object') {
            delete _p.batPrice;
            localStorage.setItem('ra_pricing_defaults', JSON.stringify(_p));
          }
        }
      } catch(e) {}
      window.solarProjectConfig.userManuallySelectedBattery = true;
    }
    window.solarProjectConfig.selectedBatteryId = batSel.value;
  }

  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog) return;

  const cfgRef = window.solarProjectConfig || {};
  const inv = (catalog.inverters && catalog.inverters.find(i => i.id === cfgRef.selectedInverterId)) ||
              (cfgRef.lastVirtualInverter && cfgRef.lastVirtualInverter.id === cfgRef.selectedInverterId ? cfgRef.lastVirtualInverter : null) ||
              (catalog.inverters && catalog.inverters[0]);
  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfgRef.selectedModuleId)) || (catalog.modules && catalog.modules[0]);
  const mi  = (catalog.microinverters && catalog.microinverters.find(m => m.id === cfgRef.selectedMicroinverterId)) || (catalog.microinverters && catalog.microinverters[0]);
  const bat = (catalog.batteries && catalog.batteries.find(b => b.id === cfgRef.selectedBatteryId)) || (catalog.batteries && catalog.batteries[0]);

  // Coeficientes térmicos bajo CTE / IEC 62548 unificados con RA.Electrical.calculateDynamicMPPTStringLimits
  let nMaxCold = 18;
  let nMinMppt = 5;
  if (typeof calculateDynamicMPPTStringLimits === 'function') {
    const dynLim = calculateDynamicMPPTStringLimits(mod, inv);
    nMaxCold = dynLim.Ns_max;
    nMinMppt = dynLim.Ns_min;
  } else {
    const tMin = -10;
    const tMaxCell = 70;
    const gammaVoc = -Math.abs(mod.gammaVoc || mod.betaVoc || -0.0028);
    const vOcCold = (mod.voc || 41.5) * (1 + gammaVoc * (tMin - 25));
    const vMpHot = (mod.vmp || 34.5) * (1 + gammaVoc * 1.05 * (tMaxCell - 25));
    nMaxCold = Math.floor((inv.vDcMax || 1000) / vOcCold);
    nMinMppt = Math.ceil((inv.vMpptMin || inv.vMpptNomMin || 180) / vMpHot);
  }
  const nMaxInvPower = Math.floor(((inv.kw || 5.0) * 1000 * (inv.maxOverload || 1.35)) / (mod.wp || 450));

  window.solarProjectConfig.calculatedLimits = {
    nMinString: Math.max(nMinMppt, 3),
    nMaxString: Math.min(nMaxCold, 24),
    nMaxTotalModules: nMaxInvPower,
    inverter: inv,
    module: mod,
    microinverter: mi,
    battery: bat
  };

  // Ejecutar inmediatamente motor de dimensionamiento automático multi-equipo (SSOT heterogéneo)
  wpComputeAutoSizing();

  // Actualizar PanelConfig global para generación 3D (preservando coeficientes térmicos y bifacialidad completos)
  if (typeof panelConfig !== 'undefined') {
    panelConfig.potencia = mod.wp || 450;
    panelConfig.largo = mod.l || 2.10;
    panelConfig.ancho = mod.w || 1.05;
    panelConfig.precio = mod.price || 115;
    panelConfig.modelo = mod.brand + ' ' + mod.model;
    panelConfig.rendimiento = mod.eff || 21.5;
    panelConfig.tecnologia = mod.tec || panelConfig.tecnologia || 'Monocristalino';
    panelConfig.voc = mod.voc || panelConfig.voc || 41.5;
    panelConfig.isc = mod.isc || panelConfig.isc || 13.8;
    panelConfig.vmp = mod.vmp || panelConfig.vmp || 34.5;
    panelConfig.imp = mod.imp || panelConfig.imp || 13.05;
    panelConfig.gammaVoc = mod.tempCoeffVoc || mod.gammaVoc || mod.betaVoc || -0.0028;
    panelConfig.tempCoeffVoc = panelConfig.gammaVoc;
    panelConfig.tempCoeffPmax = mod.tempCoeffPmax || mod.gammaPmp || -0.0035;
    panelConfig.gammaPmp = panelConfig.tempCoeffPmax;
    panelConfig.bifacial = !!(mod.bifacial || mod.isBifacial || (mod.bifacialityFactor && mod.bifacialityFactor > 0) || (mod.tec && String(mod.tec).toLowerCase().includes('bifacial')));
    panelConfig.bifacialityFactor = typeof mod.bifacialityFactor === 'number' ? mod.bifacialityFactor : (panelConfig.bifacial ? 0.75 : 0);
  }

  const elNmax = document.getElementById('step3-spec-nmax');
  const elNmin = document.getElementById('step3-spec-nmin');
  const elTot  = document.getElementById('step3-spec-totmax');

  // Si hay un faldón activo en step4RoofScopeState, contextualizar el semáforo al faldón seleccionado
  const activeRoofIdx = (typeof window.step4RoofScopeState !== 'undefined') ? window.step4RoofScopeState.activeScope : 'all';
  let effMod = mod;
  let effInv = inv;
  let effPanelCount = null;

  if (typeof activeRoofIdx === 'number' && typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines[activeRoofIdx]) {
    const poly = WP.polylines[activeRoofIdx];
    if (poly.moduleId) {
      const spec = catalog.modules && catalog.modules.find(m => m.id === poly.moduleId);
      if (spec) effMod = spec;
    }
    if (poly.roofInfo && Array.isArray(poly.roofInfo.panels)) {
      effPanelCount = poly.roofInfo.panels.filter(x => !x.deleted).length;
    }
  }

  // Recalcular límites térmicos bajo el módulo efectivo
  let effNmax = window.solarProjectConfig.calculatedLimits.nMaxString;
  let effNmin = window.solarProjectConfig.calculatedLimits.nMinString;
  if (typeof calculateDynamicMPPTStringLimits === 'function' && effMod !== mod) {
    const dLim = calculateDynamicMPPTStringLimits(effMod, effInv);
    effNmax = dLim.Ns_max;
    effNmin = dLim.Ns_min;
  }

  if (elNmax) elNmax.textContent = 'Máx. ' + effNmax + ' placas' + (typeof activeRoofIdx === 'number' ? ` (F${activeRoofIdx + 1})` : '');
  if (elNmin) elNmin.textContent = 'Mín. ' + effNmin + ' placas' + (typeof activeRoofIdx === 'number' ? ` (F${activeRoofIdx + 1})` : '');
  if (elTot) {
    if (typeof activeRoofIdx === 'number' && effPanelCount !== null) {
      const fKwp = ((effPanelCount * (effMod.wp || 450)) / 1000).toFixed(1);
      elTot.textContent = `${effPanelCount} placas instaladas (${fKwp} kWp en F${activeRoofIdx + 1})`;
    } else {
      elTot.textContent = window.solarProjectConfig.calculatedLimits.nMaxTotalModules + ' placas (' + ((window.solarProjectConfig.calculatedLimits.nMaxTotalModules * (effMod.wp || 450)) / 1000).toFixed(1) + ' kWp)';
    }
  }

  // Verificación de Corriente Operativa Máxima Imp vs MPPT (Prevención de Clipping)
  // Se evalúa la corriente real que ingresa al canal MPPT más cargado (reparto entre MPPTs e inversores)
  const _modPanels = (typeof simulatedPanelEntities !== 'undefined' && Array.isArray(simulatedPanelEntities)) ? simulatedPanelEntities.length : 0;
  const _maxModsPerStr = (window.solarProjectConfig.calculatedLimits && window.solarProjectConfig.calculatedLimits.nMaxString) || 18;
  const _minModsPerStr = (window.solarProjectConfig.calculatedLimits && window.solarProjectConfig.calculatedLimits.nMinString) || 5;

  const _invCount = (window.solarProjectConfig && window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.inverters && window.solarProjectConfig.autoSizing.inverters.count)
    ? Math.max(1, window.solarProjectConfig.autoSizing.inverters.count)
    : 1;
  const _mpptChannelsPerInv = Math.max(1, inv.mppt || 2);
  const _totalMpptChannels = _invCount * _mpptChannelsPerInv;

  let _realStrings;
  if (typeof electricalStrings !== 'undefined' && Array.isArray(electricalStrings) && electricalStrings.length > 0) {
    _realStrings = electricalStrings.length;
  } else if (typeof window.electricalStrings !== 'undefined' && Array.isArray(window.electricalStrings) && window.electricalStrings.length > 0) {
    _realStrings = window.electricalStrings.length;
  } else if (_modPanels > 0) {
    _realStrings = Math.max(1, Math.ceil(_modPanels / _maxModsPerStr));
    if (_realStrings < _totalMpptChannels && Math.floor(_modPanels / _totalMpptChannels) >= _minModsPerStr) {
      _realStrings = _totalMpptChannels;
    }
  } else {
    _realStrings = 1;
  }

  const _stringsPerMppt = Math.max(1, Math.ceil(_realStrings / _totalMpptChannels));

  let _hasImpClipping = false;
  let _hasIscDanger = false;
  let _isOverCTE = false;
  let _kgPerM2 = 0;

  const elImp = document.getElementById('step3-spec-imp-check');
  if (elImp) {
    const modImp = mod.imp || 13.0;
    const totalImp = modImp * _stringsPerMppt;
    // [AUD-2026 · H4] Sin corriente máxima en el datasheet no se inventa un valor.
    const invImaxOper = inv.iMaxOperA || (inv.iMaxScA ? Math.round(inv.iMaxScA * 0.75 * 10) / 10 : null);
    if (invImaxOper == null) {
      elImp.textContent = 'sin dato (falta iMaxOperA en el catálogo)';
      elImp.style.cssText = 'color:#CBD5E1;';
    } else {
      const hasClipping = totalImp > invImaxOper;
      _hasImpClipping = hasClipping;
      const strLabel = _stringsPerMppt === 1 ? '1 string/MPPT' : (_stringsPerMppt + ' strings/MPPT');
      elImp.innerHTML = totalImp.toFixed(1) + ' A (' + strLabel + ') ≤ ' + invImaxOper.toFixed(1) + ' A (' + (hasClipping ? '⚠️ CLIPPING' : 'Óptimo') + ')';
      elImp.style.cssText = hasClipping
        ? 'color:#FEF3C7;background:rgba(180,83,9,0.35);border:1px solid #F59E0B;padding:1px 5px;border-radius:4px;'
        : 'color:#6EE7B7;';
    }
  }

  // Verificación de Seguridad de Intensidad de Cortocircuito (Isc vs Imax_inversor)
  const elIsc = document.getElementById('step3-spec-isc-check');
  if (elIsc) {
    const modIsc = mod.isc || 14.0;
    const totalIsc = modIsc * _stringsPerMppt;
    const invImaxSc = inv.iMaxScA || null;
    if (invImaxSc == null) {
      elIsc.textContent = 'sin dato (falta iMaxScA en el catálogo)';
      elIsc.style.cssText = 'color:#CBD5E1;';
    } else {
      const isSafe = totalIsc <= invImaxSc;
      _hasIscDanger = !isSafe;
      const strLabel = _stringsPerMppt === 1 ? '1 string/MPPT' : (_stringsPerMppt + ' strings/MPPT');
      elIsc.innerHTML = totalIsc.toFixed(1) + ' A (' + strLabel + ') ≤ ' + invImaxSc.toFixed(1) + ' A (' + (isSafe ? 'OK' : '⛔ EXCEDE Isc') + ')';
      elIsc.style.cssText = isSafe
        ? 'color:#6EE7B7;'
        : 'color:#FEE2E2;background:rgba(185,28,28,0.42);border:1px solid #F87171;padding:1px 5px;border-radius:4px;';
    }
  }

  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    try { window.lucide.createIcons(); } catch (e) {}
  }

    // Estimación de Sobrecarga Estructural en Cubierta (Normativa CTE DB-SE-AE)
  const elLoad = document.getElementById('step3-spec-roof-load');
  if (elLoad) {
    const modArea = Math.max((mod.l || 2.10) * (mod.w || 1.05), 1.0);
    const modWeightKg = (typeof mod.weightKg === 'number' && mod.weightKg > 0) ? mod.weightKg : 24.5;
    let hasBallastBlocks = false;
    let hasTriangles = false;
    let blocksCountPerPanel = 2;
    if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines)) {
      hasBallastBlocks = WP.polylines.some(pl => pl && (pl.structureType === 'ballast_blocks' || (pl.estructura && pl.estructura.tipo === 'balasto_bloques')));
      hasTriangles = WP.polylines.some(pl => pl && pl.structureType && pl.structureType.indexOf('triangle') !== -1);
      const bPl = WP.polylines.find(pl => pl && pl.blocksPerPanel);
      if (bPl) blocksCountPerPanel = bPl.blocksPerPanel;
    }
    let blockWeight = 45.0;
    if (window.RAStructureCatalog && typeof window.RAStructureCatalog.getStructure === 'function') {
      const activeMfg = window.RAStructureCatalog.getActiveManufacturer ? window.RAStructureCatalog.getActiveManufacturer() : 'sunfer';
      const mfg = window.RAStructureCatalog.getStructure(activeMfg);
      if (mfg && typeof mfg.ballastBlockWeightKg === 'number') blockWeight = mfg.ballastBlockWeightKg;
    }
    const structWeightPerMod = hasBallastBlocks
      ? (blocksCountPerPanel * blockWeight + 1.0)
      : (hasTriangles ? (2 * blockWeight + 6.5) : 3.5);
    const kgPerM2 = (modWeightKg + structWeightPerMod) / modArea;
    _kgPerM2 = kgPerM2;
    const isOverCTE = kgPerM2 > 100.0;
    _isOverCTE = isOverCTE;
    const isWarningCTE = kgPerM2 > 50.0;
    const statusText = isOverCTE ? 'Excede CTE (>100 kg/m²)' : (isWarningCTE ? 'Requiere Verificación CTE' : 'Admisible CTE');
    elLoad.textContent = '~' + kgPerM2.toFixed(1) + ' kg/m² (' + statusText + ')';
    elLoad.style.cssText = isOverCTE
      ? 'color:#FEE2E2;background:rgba(185,28,28,0.42);border:1px solid #F87171;padding:1px 5px;border-radius:4px;'
      : (isWarningCTE
        ? 'color:#FEF3C7;background:rgba(180,83,9,0.32);border:1px solid #F59E0B;padding:1px 5px;border-radius:4px;'
        : 'color:#7DD3FC;');
  }

  const elRemedies = document.getElementById('step3-hardware-remedies');
  if (elRemedies) {
    const remedyBoxes = [];
    if (_hasIscDanger || _hasImpClipping) {
      const reqIsc = (mod.isc || 14.0) * _stringsPerMppt;
      const reqImp = (mod.imp || 13.0) * _stringsPerMppt;
      const totalKwpEst = (_modPanels * (mod.wp || 450)) / 1000;
      const altInvs = (catalog && Array.isArray(catalog.inverters))
        ? catalog.inverters.filter(c => c && c.id !== inv.id && ((c.iMaxScA || 0) >= reqIsc || (c.mppt || 1) > (inv.mppt || 1)) && ((c.kw || 0) * (c.maxOverload || 1.35)) >= Math.max(1, totalKwpEst))
        : [];
      altInvs.sort((a, b) => Math.abs((totalKwpEst / Math.max(1, a.kw)) - 1.15) - Math.abs((totalKwpEst / Math.max(1, b.kw)) - 1.15));
      const bestAlt = altInvs[0] || null;
      const isDanger = _hasIscDanger;
      const bg = isDanger ? 'rgba(185,28,28,0.30)' : 'rgba(180,83,9,0.26)';
      const border = isDanger ? '#F87171' : '#F59E0B';
      const titleCol = isDanger ? '#FEE2E2' : '#FEF3C7';
      const titleTxt = isDanger
        ? `⛔ Corriente Isc (${reqIsc.toFixed(1)} A) supera el límite del inversor (${inv.iMaxScA} A)`
        : `⚠️ Corriente Imp (${reqImp.toFixed(1)} A) produce recorte (clipping) en MPPT`;
      remedyBoxes.push(
        `<div style="background:${bg};border:1px solid ${border};border-radius:5px;padding:6px 7px;display:flex;flex-direction:column;gap:4px;">` +
          `<div style="font-size:9.5px;font-weight:600;color:${titleCol};line-height:1.3;">${titleTxt}</div>` +
          `<div style="font-size:9px;color:#E2E8F0;line-height:1.3;">Solución: reparte en más canales MPPT (${_invCount + 1} inversores), cambia a un equipo con mayor corriente admisible o pasa a microinversores.</div>` +
          `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:1px;">` +
            (bestAlt ? `<button type="button" onclick="wpApplyRecommendedInverter('${bestAlt.id}')" style="background:#38BDF8;color:#0F172A;border:none;border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">Cambiar a ${bestAlt.brand} ${bestAlt.kw} kW</button>` : '') +
            `<button type="button" onclick="wpStepQuantity('inverters', 1)" style="background:rgba(255,255,255,0.14);color:#F8FAFC;border:1px solid rgba(255,255,255,0.3);border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">+1 Inversor</button>` +
            `<button type="button" onclick="if(typeof wpApplyTopologyFixFromChecklist==='function') wpApplyTopologyFixFromChecklist('microinverter')" style="background:#10B981;color:#052E16;border:none;border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">Usar Microinversores</button>` +
          `</div>` +
        `</div>`
      );
    }
    if (_isOverCTE) {
      remedyBoxes.push(
        `<div style="background:rgba(185,28,28,0.30);border:1px solid #F87171;border-radius:5px;padding:6px 7px;display:flex;flex-direction:column;gap:4px;">` +
          `<div style="font-size:9.5px;font-weight:600;color:#FEE2E2;line-height:1.3;">⛔ Sobrecarga por lastre (~${_kgPerM2.toFixed(1)} kg/m²) supera el límite orientativo de 100 kg/m²</div>` +
          `<div style="font-size:9px;color:#E2E8F0;line-height:1.3;">Solución: reduce bloques de hormigón en Paso 1/2 o cambia a estructura coplanar anclada sin lastre (~15 kg/m²).</div>` +
          `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:1px;">` +
            `<button type="button" onclick="if(typeof wpApplyLightweightCoplanarFix==='function') wpApplyLightweightCoplanarFix()" style="background:#FBBF24;color:#0F172A;border:none;border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">Pasar a Coplanar Ligera</button>` +
          `</div>` +
        `</div>`
      );
    }
    if (remedyBoxes.length > 0) {
      elRemedies.style.display = 'flex';
      elRemedies.style.flexDirection = 'column';
      elRemedies.style.gap = '5px';
      elRemedies.innerHTML = remedyBoxes.join('');
    } else {
      elRemedies.style.display = 'none';
      elRemedies.innerHTML = '';
    }
  }

  // <i data-lucide="rocket" class="icon-sm"></i> Reactividad 3D: Sólo regenerar layout y faldones si el módulo fotovoltaico ha cambiado realmente
  const hasPolys = typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines.some(pl => pl && pl.points && pl.points.length >= 3);
  const hasPolyPoints = typeof polygonPoints !== 'undefined' && polygonPoints && polygonPoints.length >= 3;
  if (moduleActuallyChanged && (hasPolys || hasPolyPoints)) {
    if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = "";
    if (hasPolys && typeof computeSinglePolylineRoofInfo === 'function') {
      WP.polylines.forEach(poly => {
        if (poly && poly.points && poly.points.length >= 3) {
          poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
        }
      });
    }
    if (typeof window.wpInvalidateHeatmap === 'function') {
      window.wpInvalidateHeatmap('Módulo FV modificado');
    }
    const prevConfirmed = (typeof isPolygonDesignConfirmed !== 'undefined') ? isPolygonDesignConfirmed : false;
    isPolygonDesignConfirmed = true; // Habilita temporalmente el paso de renderizado
    if (typeof wpFastRenderSimulatedPanels === 'function') {
      wpFastRenderSimulatedPanels();
    }
    if (typeof wpCalculateAndRenderInverterCables === 'function') {
      wpCalculateAndRenderInverterCables();
    }
    isPolygonDesignConfirmed = prevConfirmed;
    if (typeof wpUpdateStep3UI === 'function') {
      wpUpdateStep3UI();
    }
  } else {
    // Si no cambió el módulo (ej. cambio de inversor/batería o navegación a Paso 4),
    // preservamos íntegramente poly.roofInfo y la caché del mapa de calor anual,
    // pero actualizamos los strings asignados y latiguillos inter-módulo
    if (typeof rebalanceMPPTAssignment === 'function') {
      rebalanceMPPTAssignment();
    }
    if (typeof renderSimulatedPanels === 'function' && typeof simulatedPanelEntities !== 'undefined' && simulatedPanelEntities.length > 0) {
      renderSimulatedPanels();
    }
    if (typeof wpCalculateAndRenderInverterCables === 'function') {
      wpCalculateAndRenderInverterCables();
    } else if (window.RACableEngine && typeof window.RACableEngine.redrawAll === 'function') {
      window.RACableEngine.redrawAll();
    }
    if (typeof wpUpdateStep3UI === 'function') {
      wpUpdateStep3UI();
    }
  }

  // Actualizar batería 3D si el inversor ya está colocado en la escena
  if (typeof window.wpRenderBattery3D === 'function') {
    window.wpRenderBattery3D();
  }

  // <i data-lucide=\"lightbulb\" class=\"icon-sm\"></i> Actualizar tarjeta de razonamiento de equipos para cliente/ingeniero
  if (typeof EngineeringExplainer !== 'undefined' && typeof EngineeringExplainer.renderEquipmentJustificationUI === 'function') {
    EngineeringExplainer.renderEquipmentJustificationUI('step3-engineering-explainer-container');
  }
  if (typeof wpUpdateInverterSmartAssistantUI === 'function') {
    wpUpdateInverterSmartAssistantUI();
  }
  if (typeof wpRefreshAutoEngineeringBanner === 'function') {
    wpRefreshAutoEngineeringBanner();
  }
  if (typeof wpUpdateStep4Checklist === 'function') {
    wpUpdateStep4Checklist();
  }
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
  if (typeof ProjectHierarchy !== 'undefined' && typeof ProjectHierarchy.notify === 'function') {
    ProjectHierarchy.notify('electrical_updated');
  }
  if (typeof WorkflowOrchestrator !== 'undefined' && typeof WorkflowOrchestrator.refreshGating === 'function') {
    WorkflowOrchestrator.refreshGating();
  }
}
window.step3UpdateHardwareSelection = step3UpdateHardwareSelection;

function wpUpdateStep4Checklist() {
  const chkInv = document.getElementById('step4-chk-inverter');
  const chkStr = document.getElementById('step4-chk-strings');
  const chkRebt = document.getElementById('step4-chk-rebt');
  const solBar = document.getElementById('step4-checklist-solutions-bar');
  if (!chkInv && !chkStr && !chkRebt && !solBar) return;

  const cfg = window.solarProjectConfig || {};
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  const solItems = [];

  if (chkInv) {
    if (cfg.selectedTopology === 'microinverter') {
      const mi = catalog && catalog.microinverters && catalog.microinverters.find(i => i.id === cfg.selectedMicroinverterId);
      const miCount = (cfg.autoSizing && cfg.autoSizing.microinverters && cfg.autoSizing.microinverters.count) || 1;
      const totalKw = (mi ? mi.kw : 0.8) * miCount;
      chkInv.textContent = '✓ MLPE: ' + miCount + ' uds (' + totalKw.toFixed(1) + ' kW)';
      chkInv.style.color = '#10B981';
      chkInv.style.background = 'rgba(16,185,129,0.15)';
      chkInv.style.borderColor = 'rgba(16,185,129,0.3)';
      chkInv.title = 'Clic para ir al bloque de microinversores';
    } else {
      const inv = (catalog && catalog.inverters && catalog.inverters.find(i => i.id === cfg.selectedInverterId))
        || (cfg.lastVirtualInverter && cfg.lastVirtualInverter.id === cfg.selectedInverterId ? cfg.lastVirtualInverter : null);
      const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count) || 1;
      if (inv) {
        const isVirt = Boolean(inv.isVirtual);
        chkInv.textContent = (isVirt ? 'Inversor (Ideal): ' : '✓ Inversor: ') + (invCount > 1 ? invCount + 'x ' : '') + (inv.kw || 5.0) + ' kW';
        chkInv.style.color = isVirt ? '#F59E0B' : '#10B981';
        chkInv.style.background = isVirt ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.15)';
        chkInv.style.borderColor = isVirt ? 'rgba(245,158,11,0.35)' : 'rgba(16,185,129,0.3)';
        chkInv.title = isVirt ? 'Equipo auto-generado fuera de catálogo. Clic para añadirlo o elegir alternativa.' : 'Clic para revisar el inversor seleccionado';
      } else {
        chkInv.textContent = 'Inversor Pendiente';
        chkInv.style.color = '#F59E0B';
        chkInv.style.background = 'rgba(245,158,11,0.15)';
        chkInv.style.borderColor = 'rgba(245,158,11,0.3)';
        chkInv.title = 'Clic para seleccionar inversor';
      }
    }
  }

  let mpptConflicts = 0;
  if (chkStr) {
    if (cfg.selectedTopology === 'microinverter') {
      chkStr.textContent = '✓ MLPE (Sin Strings DC)';
      chkStr.style.color = '#10B981';
      chkStr.style.background = 'rgba(16,185,129,0.15)';
      chkStr.style.borderColor = 'rgba(16,185,129,0.3)';
      chkStr.title = 'Microinversores independientes por módulo';
    } else if (cfg.selectedTopology === 'optimizer') {
      chkStr.textContent = '✓ Optimizadores MLPE';
      chkStr.style.color = '#10B981';
      chkStr.style.background = 'rgba(16,185,129,0.15)';
      chkStr.style.borderColor = 'rgba(16,185,129,0.3)';
      chkStr.title = 'Optimizadores DC activos: permiten combinar orientaciones y longitudes distintas';
    } else if (cfg.mpptHomogeneity && !cfg.mpptHomogeneity.valid && cfg.mpptHomogeneity.violations && cfg.mpptHomogeneity.violations.length > 0) {
      mpptConflicts = cfg.mpptHomogeneity.violations.length;
      chkStr.textContent = 'Incompatibilidad MPPT (' + mpptConflicts + ')';
      chkStr.style.color = '#FEE2E2';
      chkStr.style.background = 'rgba(185,28,28,0.42)';
      chkStr.style.borderColor = '#F87171';
      chkStr.title = cfg.mpptHomogeneity.violations.slice(0, 5).map(v => v.msg).join('\n') + '\n(Clic para ver soluciones)';
      solItems.push(
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(185,28,28,0.28);border:1px solid #F87171;border-radius:6px;padding:5px 7px;">' +
          '<span style="color:#FEE2E2;font-weight:600;font-size:9.5px;flex:1;min-width:160px;"><b>' + mpptConflicts + ' choques MPPT:</b> Faldones distintos comparten canal.</span>' +
          '<div style="display:flex;gap:4px;flex-wrap:wrap;">' +
            '<button type="button" onclick="wpApplyTopologyFixFromChecklist(\'optimizer\')" style="background:#F59E0B;color:#0F172A;border:none;border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">+ Optimizadores DC</button>' +
            '<button type="button" onclick="wpApplyTopologyFixFromChecklist(\'microinverter\')" style="background:#10B981;color:#fff;border:none;border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">Usar Microinversores</button>' +
            '<button type="button" onclick="wpStepQuantity(\'inverters\', 1)" style="background:rgba(255,255,255,0.14);color:#F8FAFC;border:1px solid rgba(255,255,255,0.3);border-radius:4px;padding:3px 7px;font-size:9px;font-weight:600;cursor:pointer;">+1 Inversor</button>' +
          '</div>' +
        '</div>'
      );
    } else {
      const limits = cfg.calculatedLimits;
      if (limits && limits.nMaxString >= (limits.nMinString || 5)) {
        chkStr.textContent = '✓ Strings: ' + limits.nMinString + '-' + limits.nMaxString + ' mods';
        chkStr.style.color = '#10B981';
        chkStr.style.background = 'rgba(16,185,129,0.15)';
        chkStr.style.borderColor = 'rgba(16,185,129,0.3)';
        chkStr.title = 'Ventana MPPT conforme';
      } else {
        chkStr.textContent = 'Strings MPPT';
        chkStr.style.color = '#38BDF8';
        chkStr.style.background = 'rgba(56,189,248,0.15)';
        chkStr.style.borderColor = 'rgba(56,189,248,0.3)';
        chkStr.title = 'Clic para inspeccionar strings';
      }
    }
  }

  if (chkRebt) {
    const sState = (typeof window !== 'undefined' && window.inverterEquipmentState) ? window.inverterEquipmentState : null;
    const dVdc = (sState && Number.isFinite(sState.dV_dc_pct)) ? sState.dV_dc_pct : 0.8;
    const dVac = (sState && Number.isFinite(sState.dV_ac_pct)) ? sState.dV_ac_pct : 0.6;
    const globalCheck = (typeof calculateGlobalVoltageDrop === 'function')
      ? calculateGlobalVoltageDrop(dVdc, dVac)
      : { totalPct: Math.round((dVdc + dVac) * 100) / 100, valid: (dVdc + dVac) <= 2.5 };
    const totalDropPct = Number.isFinite(globalCheck.totalPct) ? globalCheck.totalPct : (dVdc + dVac);
    const dcVFail = Boolean((sState && sState.dcVoltageFail) || (dVdc > 1.5));
    const acVFail = Boolean((sState && sState.acVoltageFail) || (dVac > 1.5));
    const dcAmpFail = Boolean(sState && sState.dcAmpacityFail);
    const acAmpFail = Boolean(sState && sState.acAmpacityFail);
    const anyLegacyFail = Boolean(sState && (sState.dcNonCompliantWarning || sState.acNonCompliantWarning));
    const voltageFail = dcVFail || acVFail;
    const ampacityFail = !voltageFail && (dcAmpFail || acAmpFail || anyLegacyFail);
    const globalFail = Boolean((sState && sState.globalNonCompliantWarning) || !globalCheck.valid || (totalDropPct > 2.5));

    if (voltageFail) {
      chkRebt.textContent = 'ΔV tramo > 1.5% (DC ' + dVdc.toFixed(1) + '% / AC ' + dVac.toFixed(1) + '%)';
      chkRebt.style.color = '#FEE2E2';
      chkRebt.style.background = 'rgba(185,28,28,0.42)';
      chkRebt.style.borderColor = '#F87171';
      chkRebt.title = 'Caída de tensión en tramo supera el 1.5 % (criterio de proyecto). Clic para recalcular secciones.';
      solItems.push(
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(245,158,11,0.14);border:1px solid rgba(217,119,6,0.45);border-radius:6px;padding:5px 7px;">' +
          '<span style="color:#92400E;font-weight:600;font-size:9.5px;flex:1;min-width:160px;"><b>Caída de tensión alta:</b> Acerca cuadro/inversor o amplía sección de cable.</span>' +
          '<button type="button" onclick="wpFixRebtSectionFromChecklist()" style="background:#38BDF8;color:#0F172A;border:none;border-radius:4px;padding:3px 8px;font-size:9px;font-weight:600;cursor:pointer;">Recalcular Secciones REBT</button>' +
        '</div>'
      );
    } else if (ampacityFail) {
      const curAcMm2 = (sState && sState.S_ac_recommended) ? sState.S_ac_recommended : 240;
      chkRebt.textContent = 'Intensidad > Iz (' + curAcMm2 + ' mm² · ΔV OK)';
      chkRebt.style.color = '#F59E0B';
      chkRebt.style.background = 'rgba(245,158,11,0.15)';
      chkRebt.style.borderColor = 'rgba(245,158,11,0.35)';
      chkRebt.title = 'La caída de tensión cumple (' + dVdc.toFixed(1) + '% / ' + dVac.toFixed(1) + '%), pero la corriente supera un único cable. Clic para recalcular.';
      solItems.push(
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(245,158,11,0.14);border:1px solid rgba(217,119,6,0.45);border-radius:6px;padding:5px 7px;">' +
          '<span style="color:#92400E;font-weight:600;font-size:9.5px;flex:1;min-width:160px;"><b>Corriente elevada:</b> ΔV cumple, pero requiere doble terna o líneas paralelas por inversor.</span>' +
          '<button type="button" onclick="wpFixRebtSectionFromChecklist()" style="background:#38BDF8;color:#0F172A;border:none;border-radius:4px;padding:3px 8px;font-size:9px;font-weight:600;cursor:pointer;">Recalcular Cableado</button>' +
        '</div>'
      );
    } else if (globalFail) {
      chkRebt.textContent = 'ΔV Total ' + totalDropPct.toFixed(1) + '% > 2.5%';
      chkRebt.style.color = '#F59E0B';
      chkRebt.style.background = 'rgba(245,158,11,0.15)';
      chkRebt.style.borderColor = 'rgba(245,158,11,0.35)';
      chkRebt.title = 'La caída de tensión acumulada DC + AC (' + totalDropPct.toFixed(2) + '%) supera el 2.5 %. Clic para recalcular.';
      solItems.push(
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;background:rgba(245,158,11,0.14);border:1px solid rgba(217,119,6,0.45);border-radius:6px;padding:5px 7px;">' +
          '<span style="color:#92400E;font-weight:600;font-size:9.5px;flex:1;min-width:160px;"><b>ΔV acumulada > 2.5%:</b> Recalcula secciones o reduce longitud de tirada.</span>' +
          '<button type="button" onclick="wpFixRebtSectionFromChecklist()" style="background:#38BDF8;color:#0F172A;border:none;border-radius:4px;padding:3px 8px;font-size:9px;font-weight:600;cursor:pointer;">Recalcular Secciones</button>' +
        '</div>'
      );
    } else {
      chkRebt.textContent = '✓ ΔV ≤ 1.5% (Total ' + totalDropPct.toFixed(1) + '%)';
      chkRebt.style.color = '#10B981';
      chkRebt.style.background = 'rgba(16,185,129,0.15)';
      chkRebt.style.borderColor = 'rgba(16,185,129,0.3)';
      chkRebt.title = 'Cumple REBT (DC ' + dVdc.toFixed(1) + '% + AC ' + dVac.toFixed(1) + '%)';
    }
  }

  if (solBar) {
    if (solItems.length > 0) {
      solBar.style.display = 'flex';
      solBar.innerHTML = solItems.join('');
    } else {
      solBar.style.display = 'none';
      solBar.innerHTML = '';
    }
  }
}
window.wpUpdateStep4Checklist = wpUpdateStep4Checklist;

function wpApplyTopologyFixFromChecklist(topo) {
  if (typeof step3SetTopology === 'function') {
    step3SetTopology(topo);
  }
  if (typeof window.wpReassignStringsBalanced === 'function' && window.allRenderedPanels) {
    try { window.wpReassignStringsBalanced(window.allRenderedPanels); } catch (_) {}
  }
  if (typeof window.wpCalculateAndRenderInverterCables === 'function') {
    try { window.wpCalculateAndRenderInverterCables(); } catch (_) {}
  }
  wpUpdateStep4Checklist();
  if (typeof window.showToast === 'function') {
    const label = topo === 'microinverter' ? 'Microinversores MLPE' : 'Optimizadores DC';
    window.showToast('SOLUCIÓN APLICADA', 'Topología cambiada a ' + label + '. Desbloqueados los conflictos MPPT.', 'success', 3200);
  }
}
window.wpApplyTopologyFixFromChecklist = wpApplyTopologyFixFromChecklist;

function wpApplyLightweightCoplanarFix() {
  if (typeof WP === 'undefined' || !Array.isArray(WP.polylines) || WP.polylines.length === 0) return;
  let changed = 0;
  WP.polylines.forEach((poly, idx) => {
    if (!poly) return;
    const isBallast = (poly.structureType === 'ballast_blocks' || (poly.estructura && poly.estructura.tipo === 'balasto_bloques') || (poly.structureType && poly.structureType.indexOf('triangle') !== -1));
    if (isBallast) {
      if (typeof window.wpSetPolyStructure === 'function') {
        window.wpSetPolyStructure(idx, 'coplanar_teja');
      } else {
        poly.structureType = 'coplanar_teja';
        poly.estructura = { tipo: 'coplanar', clearance: 0.05 };
        poly.arrangementMode = 'coplanar';
        poly.modTilt = 'auto';
        poly.modAzimuth = 'auto';
      }
      changed++;
    }
  });
  if (changed > 0) {
    if (typeof wpUpdateStep3EquipmentSummary === 'function') wpUpdateStep3EquipmentSummary();
    if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
    if (typeof showToast === 'function') {
      showToast('ESTRUCTURA ALIGERADA', 'Cubierta ajustada a estructura coplanar ligera (~15 kg/m²).', 'success', 3000);
    }
  }
}
if (typeof window !== 'undefined') window.wpApplyLightweightCoplanarFix = wpApplyLightweightCoplanarFix;

function wpFixRebtSectionFromChecklist() {
  if (typeof window.wpCalculateAndRenderInverterCables === 'function') {
    try { window.wpCalculateAndRenderInverterCables(); } catch (_) {}
  }
  wpUpdateStep4Checklist();
  const rebtEl = document.getElementById('inverter-stat-rebt-badge') || document.getElementById('step4-sec-cableado');
  if (rebtEl && typeof rebtEl.scrollIntoView === 'function') {
    rebtEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
window.wpFixRebtSectionFromChecklist = wpFixRebtSectionFromChecklist;

function wpHandleChecklistBadgeClick(kind) {
  if (kind === 'inverter') {
    const el = document.getElementById('step4-virtual-inverter-banner') || document.getElementById('step4-inverter-smart-assistant') || document.getElementById('step3-sel-inverter');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (kind === 'strings') {
    const solBar = document.getElementById('step4-checklist-solutions-bar');
    const astEl = document.getElementById('step4-inverter-smart-assistant');
    const target = (astEl && astEl.style.display !== 'none') ? astEl : (solBar || document.getElementById('step4-mppt-matrix-card'));
    if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (kind === 'rebt') {
    wpFixRebtSectionFromChecklist();
  }
}
window.wpHandleChecklistBadgeClick = wpHandleChecklistBadgeClick;

function _resolveProjectFieldTotals(catalog, mod, cfg, forcedCount, fallbackEst) {
  if (typeof window !== 'undefined' && window.RAModulesBreakdown && typeof window.RAModulesBreakdown.getEffectiveFieldTotals === 'function') {
    return window.RAModulesBreakdown.getEffectiveFieldTotals({
      forcedCount: forcedCount,
      fallbackEstimated: fallbackEst,
      moduleId: cfg ? cfg.selectedModuleId : null,
      catalog: catalog
    });
  }
  let count = (typeof forcedCount === 'number' && forcedCount > 0) ? forcedCount : 0;
  if (count === 0 && typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
    count = window.allRenderedPanels.filter(p => p && !p.deleted && !p.disabled).length;
  }
  if (count === 0 && typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines.length > 0) {
    WP.polylines.forEach(p => {
      if (p && p.panelsDisabled === true) return;
      const pInfo = p.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(p.points, p) : null);
      if (pInfo && pInfo.panels) count += pInfo.panels.filter(x => x && !x.deleted && !x.disabled).length;
    });
  }
  if (count === 0 && typeof lastRoofInfo !== 'undefined' && lastRoofInfo && lastRoofInfo.panels) {
    count = lastRoofInfo.panels.filter(x => x && !x.deleted && !x.disabled).length;
  }
  if (count === 0 && typeof simulatedPanelEntities !== 'undefined' && simulatedPanelEntities.length > 0) {
    count = simulatedPanelEntities.length;
  }
  if (count === 0) count = fallbackEst;
  const modWp = (mod && (mod.wp || mod.potencia)) || 450;
  return {
    totalPanels: count,
    totalKwp: parseFloat(((count * modWp) / 1000.0).toFixed(3)),
    primaryModel: mod
  };
}

function wpComputeAutoSizing(forcedCount) {
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog) return;

  const cfg = window.solarProjectConfig;
  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfg.selectedModuleId)) || (catalog.modules && catalog.modules[0]) || { wp: 450, brand: 'Tier-1', model: 'Mono' };
  const inv = (catalog.inverters && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) ||
              (cfg.lastVirtualInverter && cfg.lastVirtualInverter.id === cfg.selectedInverterId ? cfg.lastVirtualInverter : null) ||
              (catalog.inverters && catalog.inverters[0]) || { kw: 5.0, maxOverload: 1.35 };
  const mi  = (catalog.microinverters && catalog.microinverters.find(m => m.id === cfg.selectedMicroinverterId)) || (catalog.microinverters && catalog.microinverters[0]) || { model: '', type: '' };
  const bat = (catalog.batteries && catalog.batteries.find(b => b.id === cfg.selectedBatteryId)) || (catalog.batteries && catalog.batteries[0]) || { kwh: 0 };

  const fieldTotals = _resolveProjectFieldTotals(catalog, mod, cfg, forcedCount, cfg.lastEstimatedPanels || 1);
  const count = fieldTotals.totalPanels;
  const totalKwp = fieldTotals.totalKwp;
  if (count > 0) cfg.lastEstimatedPanels = count;

  // 1. Inversores String Requeridos (unificado con matchInvertersFromCatalog: maxOverload || 1.35):
  const _pfAutoBreak = (typeof window.wpGetPerFaldonElectronicsBreakdown === 'function')
    ? window.wpGetPerFaldonElectronicsBreakdown()
    : null;
  const effectiveStringKwp = (_pfAutoBreak && _pfAutoBreak.isHybridMixed && _pfAutoBreak.stringKwp > 0)
    ? _pfAutoBreak.stringKwp
    : totalKwp;
  const invNomKw = inv.kw || 5.0;
  const maxOverloadRatio = inv.maxOverload || 1.35;
  const maxKwInput = invNomKw * maxOverloadRatio;
  const autoInvertersByPower = Math.max(1, Math.ceil(effectiveStringKwp / maxKwInput));

  // 1b. Verificación de Canales MPPT Físicos, Simetría de Longitud (ΔN = 0) e Incompatibilidad de Orientación (IEC 62548 / REBT)
  let autoInvertersByMppt = 1;
  try {
    const invMppt = (inv && Number.isFinite(inv.mppt) && inv.mppt > 0) ? inv.mppt : 2;
    const rawInputs = (inv && Number.isFinite(inv.inputsPerMppt) && inv.inputsPerMppt > 0) ? inv.inputsPerMppt : 1;
    const iscLimitInputs = (inv && inv.iMaxScA) ? Math.max(1, Math.floor(inv.iMaxScA / ((mod.isc || 14.0) * 1.25))) : rawInputs;
    const invInputs = Math.max(1, Math.min(rawInputs, iscLimitInputs));

    let targetPanels = null;
    if (typeof window !== 'undefined') {
      if (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
        targetPanels = window.allRenderedPanels.filter(p => p && !p.deleted);
      } else if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines)) {
        const collected = [];
        WP.polylines.forEach(pl => {
          const arr = (pl && pl.roofInfo && Array.isArray(pl.roofInfo.panels)) ? pl.roofInfo.panels : (pl && Array.isArray(pl.panels) ? pl.panels : null);
          if (arr) arr.forEach(p => collected.push(p));
        });
        if (collected.length > 0) targetPanels = collected;
      }
    }

    if (Array.isArray(targetPanels) && targetPanels.length > 0 && _pfAutoBreak && _pfAutoBreak.isHybridMixed) {
      const microRoofSet = new Set(_pfAutoBreak.byRoof.filter(r => r.effectiveTopo === 'microinverter').map(r => r.roofIndex));
      targetPanels = targetPanels.filter(p => {
        const pIdx = (typeof p.polyIdx === 'number') ? p.polyIdx : p.roofIndex;
        return !microRoofSet.has(pIdx);
      });
    }

    if (Array.isArray(targetPanels) && targetPanels.length > 0) {
      const stringsMap = new Map();
      targetPanels.forEach(p => {
        if (!p) return;
        const sName = p.stringName || ('faldon_' + (p.polyIdx != null ? p.polyIdx : 0));
        if (!stringsMap.has(sName)) {
          let tilt = typeof p.tiltDeg === 'number' ? p.tiltDeg : null;
          let az = typeof p.azimuthDeg === 'number' ? p.azimuthDeg : null;
          if ((tilt == null || az == null) && typeof window !== 'undefined' && window.WP && Array.isArray(window.WP.polylines)) {
            const poly = window.WP.polylines[p.polyIdx];
            if (poly) {
              if (tilt == null) tilt = (poly.roofInfo && typeof poly.roofInfo.tiltDeg === 'number') ? poly.roofInfo.tiltDeg : (poly.tiltDeg || 0);
              if (az == null) az = (poly.roofInfo && typeof poly.roofInfo.azimuthDeg === 'number') ? poly.roofInfo.azimuthDeg : (poly.azimuthDeg || 0);
            }
          }
          stringsMap.set(sName, {
            tilt: typeof tilt === 'number' && !isNaN(tilt) ? tilt : 0,
            az: typeof az === 'number' && !isNaN(az) ? az : 0,
            count: 0
          });
        }
        stringsMap.get(sName).count++;
      });

      // Agrupar strings por orientación homogénea (Δβ <= 5°, Δγ <= 10°) Y longitud idéntica (ΔN = 0, IEC 62548)
      const orientationGroups = [];
      stringsMap.forEach(str => {
        let matched = null;
        for (const grp of orientationGroups) {
          const dTilt = Math.abs(grp.tilt - str.tilt);
          let dAz = Math.abs(grp.az - str.az);
          if (dAz > 180) dAz = 360 - dAz;
          if (dTilt <= 5.0 && dAz <= 10.0 && grp.panelCount === str.count) {
            matched = grp;
            break;
          }
        }
        if (matched) {
          matched.stringsCount++;
        } else {
          orientationGroups.push({
            tilt: str.tilt,
            az: str.az,
            panelCount: str.count,
            stringsCount: 1
          });
        }
      });

      const isMLPE = Boolean(
        cfg.selectedTopology === 'optimizer' ||
        cfg.selectedTopology === 'microinverter' ||
        (cfg.selectedOptimizerId && cfg.selectedOptimizerId !== 'opt_none')
      );

      let totalMpptsNeeded = 0;
      let totalStringsCount = 0;
      orientationGroups.forEach(grp => {
        totalStringsCount += grp.stringsCount;
        if (!isMLPE) {
          totalMpptsNeeded += Math.max(1, Math.ceil(grp.stringsCount / invInputs));
        }
      });

      if (isMLPE) {
        // En topología con Optimizadores DC (MLPE), los optimizadores desacoplan faldones y orientaciones físicas.
        // No es reglamentario ni eficiente forzar un canal MPPT por cada faldón orientado.
        // Se dimensionan canales únicamente para albergar los strings eléctricos reales.
        totalMpptsNeeded = Math.max(1, Math.ceil(totalStringsCount / invInputs));
      }

      if (totalMpptsNeeded > 0) {
        autoInvertersByMppt = Math.max(1, Math.ceil(totalMpptsNeeded / invMppt));
      }
      const maxStringsPerInv = invMppt * invInputs;
      const autoInvertersByInputs = (maxStringsPerInv > 0) ? Math.max(1, Math.ceil(totalStringsCount / maxStringsPerInv)) : 1;

      autoInvertersByMppt = Math.max(autoInvertersByMppt, autoInvertersByInputs);

      // Salvaguarda Anti-Sobredimensionamiento Absurdo:
      // Si multiplicar el inversor por canales MPPT provocaría un ratio DC/AC inferior al 75%
      // (inversor sobredimensionado y campo solar desaprovechado, ej. 3x 12 kW para 15 kWp):
      const ratioAtMpptUnits = totalKwp / (autoInvertersByMppt * invNomKw);
      if (ratioAtMpptUnits < 0.75 && autoInvertersByMppt > autoInvertersByPower) {
        // No triplicar un inversor de gran potencia para ganar entradas si destruye la eficiencia económica.
        // Se preserva la potencia nominal adecuada y se evita sobredimensionar la alterna.
        autoInvertersByMppt = autoInvertersByPower;
      }
    }
  } catch (errMppt) {
    console.warn('[RA-AutoSizing] Error al evaluar canales MPPT:', errMppt);
  }

  const autoInverters = Math.max(autoInvertersByPower, autoInvertersByMppt);

  // 2. Microinversores MLPE (conteo unificado 1/2/4-en-1):
  let ratio = 1;
  if (typeof window !== 'undefined' && typeof window.raGetMicroinverterRatio === 'function') {
    ratio = window.raGetMicroinverterRatio(mi);
  } else {
    const miTxt = ((mi && mi.model ? mi.model : '') + ' ' + (mi && mi.type ? mi.type : '')).toLowerCase();
    if (miTxt.includes('4-en-1') || miTxt.includes('4 módulos') || miTxt.includes('1600') || miTxt.includes('2000')) ratio = 4;
    else if (miTxt.includes('2-en-1') || miTxt.includes('2 módulos') || miTxt.includes('dual') || miTxt.includes('800')) ratio = 2;
  }
  const autoMicros = Math.max(1, Math.ceil(count / ratio));

  // 3. Baterías LFP:
  let autoBats = 0;
  if (bat && bat.kwh && bat.kwh > 0 && bat.id !== 'bat_none') {
    autoBats = Math.max(1, Math.ceil(totalKwp / bat.kwh));
  }

  // Actualizar estado en autoSizing
  if (!cfg.autoSizing) cfg.autoSizing = {};
  if (!cfg.autoSizing.inverters) cfg.autoSizing.inverters = { count: 1, autoCount: 1, isManual: false };
  if (!cfg.autoSizing.microinverters) cfg.autoSizing.microinverters = { count: 0, autoCount: 0, isManual: false };
  if (!cfg.autoSizing.batteries) cfg.autoSizing.batteries = { count: autoBats, autoCount: autoBats, isManual: false };

  const prevInvCount = cfg.autoSizing.inverters.count;
  cfg.autoSizing.inverters.autoCount = autoInverters;
  if (!cfg.autoSizing.inverters.isManual) {
    cfg.autoSizing.inverters.count = autoInverters;
  }
  if (prevInvCount !== cfg.autoSizing.inverters.count) {
    const rebFn = (typeof rebalanceMPPTAssignment === 'function')
      ? rebalanceMPPTAssignment
      : (typeof window !== 'undefined' && window.RA && window.RA.Electrical && typeof window.RA.Electrical.rebalanceMPPTAssignment === 'function' ? window.RA.Electrical.rebalanceMPPTAssignment : null);
    if (rebFn) rebFn();
  }

  cfg.autoSizing.microinverters.autoCount = autoMicros;
  if (!cfg.autoSizing.microinverters.isManual) {
    cfg.autoSizing.microinverters.count = autoMicros;
  }

  cfg.autoSizing.batteries.autoCount = autoBats;
  if (!cfg.autoSizing.batteries.isManual) {
    cfg.autoSizing.batteries.count = autoBats;
  }

  // Renderizar feedback visual en Step 3
  step3RenderAutoSizingUI(count, totalKwp, mod, inv, mi, bat, maxKwInput, ratio);

  // Sincronizar coste con el presupuesto financiero
  step3SyncBudgetHardwareCosts(inv, mi, bat);
}
window.wpComputeAutoSizing = wpComputeAutoSizing;

function step3RenderAutoSizingUI(count, totalKwp, mod, inv, mi, bat, maxKwInput, ratio) {
  const cfg = window.solarProjectConfig;
  const topo = cfg.selectedTopology || 'inverter';

  const badgePanels = document.getElementById('step3-autosize-panels-badge');
  if (badgePanels) badgePanels.textContent = count + ' Placas · ' + totalKwp.toFixed(2) + ' kWp';

  // 1. Inversores
  const inputInv = document.getElementById('step3-qty-inverters');
  const explainInv = document.getElementById('step3-explain-inverters');
  const btnAutoInv = document.getElementById('step3-auto-btn-inverters');

  const invCount = cfg.autoSizing.inverters.count;
  const invAuto = cfg.autoSizing.inverters.autoCount;
  const invIsMan = cfg.autoSizing.inverters.isManual;

  if (inputInv) inputInv.value = invCount;
  if (btnAutoInv) { btnAutoInv.style.display = 'inline-block'; btnAutoInv.style.opacity = invIsMan ? '1' : '0.4'; btnAutoInv.title = invIsMan ? 'Restaurar cálculo automático' : 'El cálculo ya es automático'; }
  if (explainInv) {
    const panelsPerInv = Math.ceil(count / Math.max(1, invCount));
    const totalMppts = (inv.mppt || 2) * invCount;
    let warningHtml = '';
    const softMaxTotalInput = (maxKwInput || 6.5) * invCount;
    const unitHardMaxKw = Number(inv.maxDcKw || inv.pDcMaxKw || inv.maxPvKw || ((inv.kw || 5.0) * 1.50));
    const hardMaxTotalInput = Math.max(softMaxTotalInput, unitHardMaxKw * invCount);
    const currentRatioPct = (totalKwp / (invCount * (inv.kw || 5.0))) * 100;
    if (totalKwp > hardMaxTotalInput) {
      warningHtml = '<br><span style="color:var(--rose-400);font-size: 10px;font-weight:600;margin-top:2px;display:inline-block;"><i data-lucide="alert-triangle" class="icon-sm"></i> PELIGRO REBT/IEC: Sobrecarga DC/AC (' + totalKwp.toFixed(2) + ' kWp &gt; ' + hardMaxTotalInput.toFixed(2) + ' kW máx). ¡Añada inversores!</span>';
      if (inputInv) { inputInv.style.borderColor = 'var(--rose-500)'; inputInv.style.color = 'var(--rose-400)'; }
    } else if (totalKwp > softMaxTotalInput) {
      warningHtml = '<br><span style="color:#F59E0B;font-size: 10px;font-weight:600;margin-top:2px;display:inline-block;"><i data-lucide="info" class="icon-sm"></i> Ratio DC/AC al ' + currentRatioPct.toFixed(0) + '%: posible recorte puntual en pico, sin riesgo (límite ficha: ' + hardMaxTotalInput.toFixed(1) + ' kWp).</span>';
      if (inputInv) { inputInv.style.borderColor = '#F59E0B'; inputInv.style.color = '#FBBF24'; }
    } else if (currentRatioPct < 75.0 && invCount > 1) {
      warningHtml = '<br><span style="color:#F59E0B;font-size: 10px;font-weight:600;margin-top:2px;display:inline-block;"><i data-lucide="alert-triangle" class="icon-sm"></i> INVERSOR SOBREDIMENSIONADO: Ratio DC/AC (' + currentRatioPct.toFixed(1) + '% &lt; 75%). Reduzca unidades o elija inversores de menor potencia unitaria (ej. 5 kW).</span>';
      if (inputInv) { inputInv.style.borderColor = '#F59E0B'; inputInv.style.color = '#FBBF24'; }
    } else {
      if (inputInv) { inputInv.style.borderColor = ''; inputInv.style.color = '#fff'; }
    }
    if (invIsMan) {
      explainInv.innerHTML = '<span style="color:var(--sky-400);font-weight:600;"><i data-lucide=\"edit-2\" class=\"icon-sm\"></i> MANUAL: ' + invCount + ' uds</span> (Auto calculó ' + invAuto + ' uds · ' + panelsPerInv + ' placas/inv en ' + totalMppts + ' MPPTs)' + warningHtml;
    } else {
      explainInv.innerHTML = '<span style="color:var(--emerald-400);font-weight:600;"><i data-lucide=\"zap\" class=\"icon-sm\"></i> AUTO: ' + invCount + ' ' + (invCount === 1 ? 'inversor' : 'inversores') + '</span> (' + totalKwp.toFixed(2) + ' kWp / ' + (maxKwInput || 6.5).toFixed(2) + ' kWp máx · ' + panelsPerInv + ' placas/inv en ' + totalMppts + ' MPPTs)' + warningHtml;
    }
  }

  // 2. Microinversores
  const inputMi = document.getElementById('step3-qty-microinverters');
  const explainMi = document.getElementById('step3-explain-microinverters');
  const btnAutoMi = document.getElementById('step3-auto-btn-microinverters');

  const miCount = cfg.autoSizing.microinverters.count;
  const miAuto = cfg.autoSizing.microinverters.autoCount;
  const miIsMan = cfg.autoSizing.microinverters.isManual;

  if (inputMi) inputMi.value = miCount;
  if (btnAutoMi) { btnAutoMi.style.display = 'inline-block'; btnAutoMi.style.opacity = miIsMan ? '1' : '0.4'; btnAutoMi.title = miIsMan ? 'Restaurar cálculo automático' : 'El cálculo ya es automático'; }
  if (explainMi) {
    let miWarningHtml = '';
    const maxPanels = miCount * ratio;
    if (count > maxPanels) {
      miWarningHtml = '<br><span style="color:var(--rose-400);font-size: 10px;font-weight:600;margin-top:2px;display:inline-block;"><i data-lucide="alert-triangle" class="icon-sm"></i> PELIGRO IEC: Faltan entradas (' + count + ' placas &gt; ' + maxPanels + ' permitidas). ¡Añada equipos!</span>';
      if (inputMi) { inputMi.style.borderColor = 'var(--rose-500)'; inputMi.style.color = 'var(--rose-400)'; }
    } else {
      if (inputMi) { inputMi.style.borderColor = ''; inputMi.style.color = '#fff'; }
    }
    if (miIsMan) {
      explainMi.innerHTML = '<span style="color:var(--sky-400);font-weight:600;"><i data-lucide=\"edit-2\" class=\"icon-sm\"></i> MANUAL: ' + miCount + ' uds</span> (Auto calculó ' + miAuto + ' uds)' + miWarningHtml;
    } else {
      explainMi.innerHTML = '<span style="color:var(--emerald-400);font-weight:600;"><i data-lucide=\"zap\" class=\"icon-sm\"></i> AUTO: ' + miCount + ' uds</span> (' + ratio + ' placas por microinversor)' + miWarningHtml;
    }
  }

  // 3. Baterías
  const inputBat = document.getElementById('step3-qty-batteries');
  const explainBat = document.getElementById('step3-explain-batteries');
  const btnAutoBat = document.getElementById('step3-auto-btn-batteries');

  const batCount = cfg.autoSizing.batteries.count;
  const batAuto = cfg.autoSizing.batteries.autoCount;
  const batIsMan = cfg.autoSizing.batteries.isManual;

  if (inputBat) inputBat.value = batCount;
  if (btnAutoBat) { btnAutoBat.style.display = 'inline-block'; btnAutoBat.style.opacity = batIsMan ? '1' : '0.4'; btnAutoBat.title = batIsMan ? 'Restaurar cálculo automático' : 'El cálculo ya es automático'; }
  if (explainBat) {
    if (!bat || bat.kwh === 0) {
      explainBat.innerHTML = '<span style="color:var(--text-slate-400);">Sin acumulación electroquímica seleccionada (0 kWh).</span>';
    } else {
      const totStorage = (batCount * bat.kwh).toFixed(1);
      if (batIsMan) {
        explainBat.innerHTML = '<span style="color:var(--sky-400);font-weight:600;"><i data-lucide=\"edit-2\" class=\"icon-sm\"></i> MANUAL: ' + batCount + ' ' + (batCount === 1 ? 'módulo' : 'módulos') + '</span> (' + totStorage + ' kWh · Auto calculó ' + batAuto + ' uds)';
      } else {
        explainBat.innerHTML = '<span style="color:var(--emerald-400);font-weight:600;"><i data-lucide=\"zap\" class=\"icon-sm\"></i> AUTO: ' + batCount + ' ' + (batCount === 1 ? 'módulo' : 'módulos') + '</span> (' + totStorage + ' kWh recomendados · ~1 kWh/kWp)';
      }
    }
  }

  // Actualizar resúmenes vivos de inversor y batería en selectores
  const invSummaryEl = document.getElementById('step3-inverter-live-summary');
  if (invSummaryEl && inv) {
    const totAcKw = (invCount * (inv.kw || 10.0)).toFixed(1);
    const totMppts = (inv.mppt || 2) * invCount;
    invSummaryEl.innerHTML = '<span style="color:#38BDF8;font-weight:600;">' + invCount + 'x ' + (invCount > 1 ? 'Inversores' : 'Inversor') + '</span><span style="color:#94a3b8;">' + totAcKw + ' kW AC total · ' + totMppts + ' MPPTs</span>';
  }

  const batSummaryEl = document.getElementById('step3-battery-live-summary');
  if (batSummaryEl) {
    if (bat && bat.kwh > 0 && batCount > 0) {
      const totKwh = (batCount * bat.kwh).toFixed(1);
      batSummaryEl.innerHTML = '<span style="color:#34D399;font-weight:600;">' + batCount + 'x ' + (batCount > 1 ? 'Módulos' : 'Módulo') + '</span><span style="color:#94a3b8;">' + totKwh + ' kWh total LFP</span>';
    } else {
      batSummaryEl.innerHTML = '<span style="color:#94a3b8;">Conexión directa (Sin batería)</span>';
    }
  }

  // 4. Coste total equipos y cálculo de optimizadores selectivos
  let activeOptimizersCount = 0;
  if (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
    window.allRenderedPanels.forEach(p => {
      if (!p || p.deleted) return;
      if (p.hasMLPE || p.hasOptimizer || (typeof p.annualLossPct === 'number' && p.annualLossPct >= 8.0)) {
        activeOptimizersCount++;
      }
    });
  } else if (typeof WP !== 'undefined' && Array.isArray(WP.polylines)) {
    WP.polylines.forEach(poly => {
      const pList = Array.isArray(poly.panels) ? poly.panels : (poly.roofInfo && Array.isArray(poly.roofInfo.panels) ? poly.roofInfo.panels : []);
      pList.forEach(p => {
        if (p.hasMLPE || p.hasOptimizer || (typeof p.annualLossPct === 'number' && p.annualLossPct >= 8.0)) {
          activeOptimizersCount++;
        }
      });
    });
  }
  const isFullMLPE = (cfg && cfg.optimizerCoverage === 'full');
  const finalOptimizersCount = (topo === 'optimizer') ? (isFullMLPE ? count : activeOptimizersCount) : 0;
  const _optCat = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
  const optSpec = (_optCat && Array.isArray(_optCat.microinverters) && cfg && cfg.selectedOptimizerId)
    ? _optCat.microinverters.find(m => m && m.id === cfg.selectedOptimizerId)
    : null;
  const optUnitPrice = (optSpec && optSpec.price > 0) ? optSpec.price : 65;

  const costEl = document.getElementById('step3-total-hardware-cost');
  if (costEl) {
    const _pfBreak = (typeof window.wpGetPerFaldonElectronicsBreakdown === 'function')
      ? window.wpGetPerFaldonElectronicsBreakdown()
      : null;
    let totCost = 0;
    if (_pfBreak && (_pfBreak.hasOverrides || _pfBreak.isHybridMixed)) {
      if (_pfBreak.stringPanelsCount > 0) {
        totCost += invCount * (inv.price || 1200);
      }
      totCost += (_pfBreak.totalOptimizersCost || 0) + (_pfBreak.totalMicrosCost || 0);
    } else if (topo === 'microinverter') {
      totCost += miCount * (mi.price || 125);
    } else {
      totCost += invCount * (inv.price || 1200);
      if (topo === 'optimizer') {
        totCost += finalOptimizersCount * optUnitPrice; // Optimizadores DC reales
      }
    }
    if (bat && bat.kwh > 0) {
      totCost += batCount * (bat.price || 2400);
    }
    costEl.textContent = Math.round(totCost).toLocaleString('es-ES') + ' €';
  }

  // Actualizar resumen en vivo de Optimizadores
  const optSummaryEl = document.getElementById('step3-optimizer-live-summary');
  if (optSummaryEl) {
    if (topo === 'optimizer') {
      const optCostTot = finalOptimizersCount * optUnitPrice;
      if (finalOptimizersCount === 0) {
        optSummaryEl.innerHTML = '<span style="color:#10B981;font-weight:600;"><i data-lucide="check" class="icon-sm"></i> 0 Optimizadores necesarios (0 sombras)</span><span style="color:#94a3b8;">0 € · Strings directos de máxima eficiencia</span>';
      } else if (finalOptimizersCount < count) {
        optSummaryEl.innerHTML = '<span style="color:#FBBF24;font-weight:600;">' + finalOptimizersCount + 'x Optimizadores selectivos (' + Math.round((finalOptimizersCount / count) * 100) + '% del campo)</span><span style="color:#94a3b8;">' + optCostTot.toLocaleString('es-ES') + ' € · Mitigación focalizada</span>';
      } else {
        optSummaryEl.innerHTML = '<span style="color:#FBBF24;font-weight:600;">' + finalOptimizersCount + 'x Optimizadores (1 por panel)</span><span style="color:#94a3b8;">' + optCostTot.toLocaleString('es-ES') + ' € · Cobertura 100%</span>';
      }
    } else {
      optSummaryEl.innerHTML = '';
    }
  }

  // Validar compatibilidad técnica Inversor <-> Optimizador <-> Módulo (hoja de características)
  if (typeof wpRenderOptimizerCompatibilityAlert === 'function') {
    wpRenderOptimizerCompatibilityAlert(inv, optSpec, mod, topo);
  }

  // Renderizar Rack de Electrónica & MLPE Activo
  if (typeof wpRenderElectronicsRackUI === 'function') {
    wpRenderElectronicsRackUI();
  }

  if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

/**
 * Evalúa compatibilidad eléctrica y de ecosistema entre Inversor, Optimizador DC y Módulo FV
 * en base a sus hojas de características (IEC 62548 + protocolos propietarios/universales).
 */
function wpEvaluateOptimizerCompatibility(inv, opt, mod) {
  const errors = [];
  const warnings = [];
  const missingFields = [];

  if (!opt) {
    return {
      compatible: false,
      status: 'missing_hardware',
      errors: ['No hay ningún optimizador seleccionado o disponible en el catálogo.'],
      warnings: [],
      missingFields: []
    };
  }

  const norm = (s) => String(s || '').trim().toLowerCase();
  const invBrand = (inv && inv.brand) ? String(inv.brand).trim() : '';
  const invBrandNorm = norm(invBrand);
  const optBrand = (opt.brand) ? String(opt.brand).trim() : '';
  const compatMode = norm(opt.compatibilityMode);
  const compatBrandsList = Array.isArray(opt.compatibleBrands)
    ? opt.compatibleBrands.map(b => String(b || '').trim()).filter(Boolean)
    : (typeof opt.compatibleBrands === 'string' && opt.compatibleBrands.trim()
      ? opt.compatibleBrands.split(/[,;]+/).map(b => b.trim()).filter(Boolean)
      : []);

  // 1. Comprobación de campos obligatorios en hoja de características
  if (!compatMode) {
    missingFields.push('Modo de compatibilidad del optimizador (Universal / Propietario)');
  } else if (compatMode === 'proprietary' && compatBrandsList.length === 0 && !optBrand) {
    missingFields.push('Marcas de inversor compatibles en el optimizador');
  }
  if (!opt.kw || opt.kw <= 0) {
    missingFields.push('Potencia máxima de entrada del optimizador (kW)');
  }
  if (!opt.vDcMax || opt.vDcMax <= 0) {
    missingFields.push('Tensión máxima de entrada DC del optimizador (V)');
  }
  if (!opt.iDcMax || opt.iDcMax <= 0) {
    missingFields.push('Corriente máxima de entrada DC del optimizador (A)');
  }
  if (inv && !invBrand) {
    missingFields.push('Marca del inversor en su ficha técnica');
  }
  if (mod) {
    if (!mod.wp || mod.wp <= 0) missingFields.push('Potencia pico del módulo (Wp)');
    if (!mod.voc || mod.voc <= 0) missingFields.push('Tensión en circuito abierto Voc del módulo (V)');
  }

  // 2. Comprobación de protocolo/ecosistema Inversor <-> Optimizador
  if (inv && invBrandNorm) {
    const isSolarEdgeInv = invBrandNorm.includes('solaredge');
    if (isSolarEdgeInv) {
      const supportsSolarEdge = compatBrandsList.some(b => norm(b).includes('solaredge')) || norm(optBrand).includes('solaredge');
      if (compatMode !== 'proprietary' || !supportsSolarEdge) {
        errors.push('El inversor SolarEdge exige optimizadores propietarios SolarEdge (bus DC de tensión fija); este optimizador no es compatible.');
      }
    } else if (compatMode === 'proprietary') {
      const allowedBrands = compatBrandsList.length > 0 ? compatBrandsList : (optBrand ? [optBrand] : []);
      const brandMatches = allowedBrands.some(b => {
        const bn = norm(b);
        return bn && (invBrandNorm.includes(bn) || bn.includes(invBrandNorm));
      });
      if (!brandMatches) {
        errors.push('Optimizador propietario (' + (allowedBrands.join(', ') || optBrand) + '): incompatible con el inversor ' + invBrand + ' ' + (inv.model || '') + '.');
      }
    }
  }

  // 3. Comprobación eléctrica Módulo <-> Optimizador (hoja de características)
  if (mod) {
    const modWp = Number(mod.wp) || 0;
    const optMaxW = (Number(opt.kw) || 0) * 1000;
    if (modWp > 0 && optMaxW > 0 && modWp > optMaxW) {
      errors.push('Potencia excedida: el módulo (' + modWp + ' Wp) supera el máximo del optimizador (' + Math.round(optMaxW) + ' W).');
    }
    const modVoc = Number(mod.voc) || 0;
    const rawCoeff = (mod.tempCoeffVoc !== undefined && mod.tempCoeffVoc !== null && !isNaN(Number(mod.tempCoeffVoc)))
      ? Math.abs(Number(mod.tempCoeffVoc))
      : 0.0028;
    // Catálogo guarda -0.275 (%/°C) o -0.00275 (fracción/°C): normalizar a fracción
    const tempCoeff = rawCoeff > 0.02 ? (rawCoeff / 100) : rawCoeff;
    const vocCold = modVoc > 0 ? modVoc * (1 + tempCoeff * 35) : 0; // -10 °C respecto a STC (25 °C)
    if (vocCold > 0 && opt.vDcMax > 0 && vocCold > opt.vDcMax) {
      errors.push('Tensión excedida en frío (-10 °C): Voc del módulo (' + vocCold.toFixed(1) + ' V) supera el límite del optimizador (' + opt.vDcMax + ' V).');
    }
    const modVmp = Number(mod.vmp) || 0;
    if (modVmp > 0 && opt.vMpptMin > 0 && opt.vMpptMax > 0 && (modVmp < opt.vMpptMin || modVmp > opt.vMpptMax)) {
      warnings.push('Vmp del módulo (' + modVmp.toFixed(1) + ' V) fuera de la ventana MPPT del optimizador (' + opt.vMpptMin + '–' + opt.vMpptMax + ' V).');
    }
    const modIsc = Number(mod.isc) || 0;
    if (modIsc > 0 && opt.iDcMax > 0 && modIsc > opt.iDcMax) {
      errors.push('Corriente excedida: Isc del módulo (' + modIsc.toFixed(1) + ' A) supera el máximo del optimizador (' + Number(opt.iDcMax).toFixed(1) + ' A).');
    }
  }

  // 4. Cobertura selectiva vs. integral (SolarEdge exige 100%; Huawei recomienda integral en strings mixtos)
  const coverage = (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.optimizerCoverage) || 'selective';
  if (coverage === 'selective' && compatMode === 'proprietary') {
    const isSE = norm(optBrand).includes('solaredge') || compatBrandsList.some(b => norm(b).includes('solaredge'));
    const isHuawei = norm(optBrand).includes('huawei') || compatBrandsList.some(b => norm(b).includes('huawei'));
    if (isSE) {
      errors.push('SolarEdge exige cobertura Integral (100% de módulos con optimizador) para formar el bus DC de tensión fija.');
    } else if (isHuawei) {
      warnings.push('Huawei admite despliegue parcial, pero verifica el mínimo de optimizadores por string o cambia a cobertura Integral (100%).');
    }
  }

  let status = 'ok';
  if (errors.length > 0) status = 'incompatible';
  else if (missingFields.length > 0 || warnings.length > 0) status = 'incomplete_datasheet';

  return {
    compatible: errors.length === 0,
    status,
    errors,
    warnings,
    missingFields
  };
}
window.wpEvaluateOptimizerCompatibility = wpEvaluateOptimizerCompatibility;

function wpAutoMatchCompatibleOptimizer(reason) {
  const cfg = window.solarProjectConfig;
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
  if (!cfg || !catalog || !Array.isArray(catalog.microinverters)) return false;

  const optimizersList = catalog.microinverters.filter(m =>
    m && ((m.type && m.type.toLowerCase().includes('optimizador')) || (m.model && m.model.toLowerCase().includes('optimi')))
  );
  if (optimizersList.length === 0) return false;

  const inv = (Array.isArray(catalog.inverters) && cfg.selectedInverterId)
    ? catalog.inverters.find(i => i.id === cfg.selectedInverterId)
    : (Array.isArray(catalog.inverters) ? catalog.inverters[0] : null);
  const mod = (Array.isArray(catalog.modules) && cfg.selectedModuleId)
    ? catalog.modules.find(m => m.id === cfg.selectedModuleId)
    : (Array.isArray(catalog.modules) ? catalog.modules[0] : null);

  const curOpt = optimizersList.find(o => o.id === cfg.selectedOptimizerId);
  if (curOpt && wpEvaluateOptimizerCompatibility(inv, curOpt, mod).status === 'ok') {
    return false;
  }

  // Preferir optimizador propietario de la misma marca si existe y es válido; si no, universal compatible
  const validOpts = optimizersList.filter(o => wpEvaluateOptimizerCompatibility(inv, o, mod).status === 'ok');
  if (validOpts.length === 0) return false;

  const invBrandNorm = inv && inv.brand ? String(inv.brand).trim().toLowerCase() : '';
  const bestOpt = validOpts.find(o => o.compatibilityMode === 'proprietary' && invBrandNorm && String(o.brand || '').toLowerCase().includes(invBrandNorm))
    || validOpts[0];

  if (bestOpt && bestOpt.id !== cfg.selectedOptimizerId) {
    cfg.selectedOptimizerId = bestOpt.id;
    const optSel = document.getElementById('step3-sel-optimizer');
    if (optSel) optSel.value = bestOpt.id;
    if (cfg.selectedTopology === 'optimizer' && typeof showStatus === 'function') {
      showStatus('Optimizador ajustado automáticamente a ' + bestOpt.brand + ' ' + bestOpt.model + (reason ? ' (' + reason + ')' : ''), 2800);
    }
    return true;
  }
  return false;
}
window.wpAutoMatchCompatibleOptimizer = wpAutoMatchCompatibleOptimizer;

function wpOpenAddOptimizerModal(suggestedBrand) {
  if (typeof openEquipmentCatalogModal !== 'function') return;
  openEquipmentCatalogModal('add_new');
  const eqType = document.getElementById('new-eq-type');
  if (eqType) {
    eqType.value = 'microinverter';
    eqType.dispatchEvent(new Event('change'));
  }
  const miType = document.getElementById('new-mi-type');
  if (miType) miType.value = 'Optimizador DC';
  const miKw = document.getElementById('new-mi-kw');
  if (miKw) miKw.value = '0.60';
  const miVdc = document.getElementById('new-mi-vdcmax');
  if (miVdc) miVdc.value = '80';
  const miIdc = document.getElementById('new-mi-idcmax');
  if (miIdc) miIdc.value = '15';

  const brandClean = String(suggestedBrand || '').trim();
  const isPropBrand = /huawei|solaredge/i.test(brandClean);
  const compatMode = document.getElementById('new-mi-compat-mode');
  const compatBrands = document.getElementById('new-mi-compat-brands');
  if (compatMode) compatMode.value = isPropBrand ? 'proprietary' : 'universal';
  if (compatBrands) compatBrands.value = isPropBrand ? brandClean : '';
}
window.wpOpenAddOptimizerModal = wpOpenAddOptimizerModal;

function wpRenderOptimizerCompatibilityAlert(inv, opt, mod, topo) {
  const alertEl = document.getElementById('step3-optimizer-compat-alert');
  if (!alertEl) return;
  if (topo !== 'optimizer') {
    alertEl.style.display = 'none';
    alertEl.innerHTML = '';
    return;
  }

  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
  const optimizersList = (catalog && Array.isArray(catalog.microinverters))
    ? catalog.microinverters.filter(m => m && ((m.type && m.type.toLowerCase().includes('optimizador')) || (m.model && m.model.toLowerCase().includes('optimi'))))
    : [];
  const hasAnyCompatible = optimizersList.some(o => wpEvaluateOptimizerCompatibility(inv, o, mod).status === 'ok');
  const res = wpEvaluateOptimizerCompatibility(inv, opt, mod);

  if (res.status === 'ok') {
    alertEl.style.display = 'none';
    alertEl.innerHTML = '';
    return;
  }

  const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const isError = res.status === 'incompatible' || res.status === 'missing_hardware';
  const borderCol = isError ? 'rgba(239,68,68,0.55)' : 'rgba(245,158,11,0.55)';
  const bgCol = isError ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)';
  const titleCol = isError ? '#FCA5A5' : '#FCD34D';
  const invBrandEsc = (inv && inv.brand ? String(inv.brand) : '').replace(/'/g, "\\'");

  let title = isError
    ? '⚠ Incompatibilidad detectada en ficha técnica'
    : (res.missingFields.length > 0 ? '⚠ Faltan parámetros en la hoja de características' : '⚠ Aviso técnico de compatibilidad');

  let itemsHtml = '';
  if (res.errors.length > 0) {
    itemsHtml += '<ul style="margin:4px 0 4px 14px;padding:0;color:#FECACA;font-size:9.5px;line-height:1.35;">' +
      res.errors.map(e => '<li>' + escHtml(e) + '</li>').join('') + '</ul>';
  }
  if (res.warnings && res.warnings.length > 0) {
    itemsHtml += '<ul style="margin:4px 0 4px 14px;padding:0;color:#FDE68A;font-size:9.5px;line-height:1.35;">' +
      res.warnings.map(w => '<li>' + escHtml(w) + '</li>').join('') + '</ul>';
  }
  if (res.missingFields.length > 0) {
    itemsHtml += '<div style="font-size:9.5px;color:#FDE68A;margin-top:3px;"><strong>Datos faltantes para validar:</strong> ' +
      res.missingFields.map(escHtml).join(' · ') + '</div>';
  }
  if (!hasAnyCompatible) {
    itemsHtml += '<div style="font-size:9.5px;color:#FCA5A5;margin-top:4px;font-weight:600;">' +
      'No existe ningún optimizador compatible en tu catálogo para esta combinación de inversor y módulo. Añádelo al catálogo o importa su ficha PDF.</div>';
  }

  const needsFullCoverageBtn = (window.solarProjectConfig && window.solarProjectConfig.optimizerCoverage !== 'full') &&
    [...res.errors, ...(res.warnings || [])].some(msg => msg.toLowerCase().includes('integral'));

  const btnStyle = 'font-size:9px;font-weight:600;padding:3px 7px;border-radius:4px;cursor:pointer;border:1px solid rgba(255,255,255,0.2);background:rgba(15,23,42,0.65);color:#F8FAFC;';
  const actionsHtml = '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">' +
    (needsFullCoverageBtn ? '<button type="button" onclick="var s=document.getElementById(\'step3-sel-optimizer-coverage\');if(s){s.value=\'full\';s.dispatchEvent(new Event(\'change\'));}" style="' + btnStyle + 'color:#FBBF24;border-color:rgba(245,158,11,0.55);">🌐 Cambiar a Integral (100%)</button>' : '') +
    (opt ? '<button type="button" onclick="step3EditCurrentEquipment(\'optimizers\')" style="' + btnStyle + 'color:#FCD34D;border-color:rgba(245,158,11,0.45);">✏️ Completar / Editar ficha</button>' : '') +
    '<button type="button" onclick="wpOpenAddOptimizerModal(\'' + invBrandEsc + '\')" style="' + btnStyle + 'color:#38BDF8;border-color:rgba(56,189,248,0.45);">+ Añadir optimizador al catálogo</button>' +
    '<button type="button" onclick="openEquipmentCatalogModal(\'ai_import\')" style="' + btnStyle + 'color:#A7F3D0;border-color:rgba(16,185,129,0.45);">✨ Importar PDF IA</button>' +
    '</div>';

  alertEl.style.display = 'block';
  alertEl.innerHTML = '<div style="background:' + bgCol + ';border:1px solid ' + borderCol + ';border-radius:6px;padding:7px 8px;">' +
    '<div style="font-size:10px;font-weight:600;color:' + titleCol + ';">' + title + '</div>' +
    itemsHtml +
    actionsHtml +
    '</div>';
}
window.wpRenderOptimizerCompatibilityAlert = wpRenderOptimizerCompatibilityAlert;

function wpStepQuantity(type, delta) {
  const cfg = window.solarProjectConfig;
  if (!cfg.autoSizing || !cfg.autoSizing[type]) return;

  const current = cfg.autoSizing[type].count;
  const minVal = (type === 'batteries' || type === 'microinverters') ? 0 : 1;
  const nextVal = Math.max(minVal, current + delta);

  cfg.autoSizing[type].count = nextVal;
  cfg.autoSizing[type].isManual = true;

  wpComputeAutoSizing();
  showStatus('CANTIDAD DE ' + type.toUpperCase() + ' AJUSTADA: ' + nextVal + ' UDS', 2000);
}

function wpSetManualQuantity(type, val) {
  const cfg = window.solarProjectConfig;
  if (!cfg.autoSizing || !cfg.autoSizing[type]) return;

  const minVal = (type === 'batteries' || type === 'microinverters') ? 0 : 1;
  const parsed = parseInt(val, 10);
  const nextVal = Math.max(minVal, isNaN(parsed) ? minVal : parsed);

  cfg.autoSizing[type].count = nextVal;
  cfg.autoSizing[type].isManual = true;

  wpComputeAutoSizing();
}

function wpResetAutoSizing(type) {
  const cfg = window.solarProjectConfig;
  if (!cfg.autoSizing || !cfg.autoSizing[type]) return;

  cfg.autoSizing[type].isManual = false;
  cfg.autoSizing[type].count = cfg.autoSizing[type].autoCount;

  wpComputeAutoSizing();
  showStatus('DIMENSIONAMIENTO AUTOMÁTICO RESTAURADO PARA ' + type.toUpperCase(), 2000);
}

function step3SyncBudgetHardwareCosts(inv, mi, bat) {
  const cfg = window.solarProjectConfig;
  const topo = cfg.selectedTopology || 'inverter';

  const invCostEl = document.getElementById('modal-cfg-pres-inv');
  const batCostEl = document.getElementById('modal-cfg-pres-bat');
  const rowBat = document.getElementById('modal-row-bat-cost');

  let totalInvCost = 0;
  if (topo === 'microinverter') {
    const miCount = (cfg.autoSizing && cfg.autoSizing.microinverters) ? cfg.autoSizing.microinverters.count : 0;
    totalInvCost = miCount * (mi.price || 125);
  } else {
    const invCount = (cfg.autoSizing && cfg.autoSizing.inverters) ? cfg.autoSizing.inverters.count : 1;
    totalInvCost = invCount * (inv.price || 1200);
  }

  const batCount = (cfg.autoSizing && cfg.autoSizing.batteries) ? Math.max(0, cfg.autoSizing.batteries.count) : 0;
  const hasValidBat = (bat && bat.id !== 'bat_none' && (bat.kwh > 0 || bat.price > 0));
  const totalBatCost = (hasValidBat && batCount > 0) ? (batCount * (bat.price || 0)) : 0;

  if (invCostEl) invCostEl.value = Math.round(totalInvCost);
  if (batCostEl) batCostEl.value = Math.round(totalBatCost);
  const modalBatOpt = document.getElementById('modal-cfg-pres-bat-opt');
  if (modalBatOpt && bat) {
    if (bat.id === 'bat_none' || !bat.kwh) modalBatOpt.value = '0';
    else if (bat.kwh <= 6) modalBatOpt.value = '5';
    else if (bat.kwh <= 12) modalBatOpt.value = '10';
    else modalBatOpt.value = '15';
  }
  if (rowBat) rowBat.style.display = totalBatCost > 0 ? 'flex' : 'none';
}

// <i data-lucide=\"rocket\" class=\"icon-sm\"></i> PREVISUALIZACIÓN RÁPIDA 3D DESDE EL PASO 3 Y 4
function wpQuickPreview3DFromStep3() {
  const hasPolys = typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines.length > 0;
  if (!hasPolys && (!polygonPoints || polygonPoints.length < 3)) {
    showStatus('<i data-lucide=\"alert-triangle\" class=\"icon-sm\"></i> TRAZA PRIMERO UN FALDÓN EN EL PASO 1 (EMPLAZAMIENTO)', 3000);
    if (typeof showToast === 'function') showToast('SIN CONTORNO', 'Dibuja al menos un faldón en el Paso 1 (Emplazamiento) para previsualizar en 3D.', 'warning', 3000);
    return;
  }

  // Forzar regeneración del layout fotovoltaico temporal con confirmación
  const prevConfirmed = (typeof isPolygonDesignConfirmed !== 'undefined') ? isPolygonDesignConfirmed : false;
  isPolygonDesignConfirmed = true;

  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles();
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();

  isPolygonDesignConfirmed = prevConfirmed; // Mantener estado de confirmación

  const count = (typeof lastRoofInfo !== 'undefined' && lastRoofInfo && lastRoofInfo.panels) ? lastRoofInfo.panels.length : 0;
  const modWp = (panelConfig && panelConfig.potencia) ? panelConfig.potencia : 450;
  const totalKwp = ((count * modWp) / 1000).toFixed(2);

  // Sincronizar dimensionamiento con la cantidad real de paneles que caben
  wpComputeAutoSizing(count);

  showStatus('<i data-lucide=\"eye\" class=\"icon-sm\"></i>️ DISPOSICIÓN 3D PREVISUALIZADA: ' + count + ' MÓDULOS (' + totalKwp + ' kWp)', 3000);
  if (typeof showToast === 'function') {
    showToast('VISTA PREVIA 3D', count + ' módulos caben exactamente en cubierta (' + totalKwp + ' kWp).', 'success', 3500);
  }
}
window.wpQuickPreview3DFromStep3 = wpQuickPreview3DFromStep3;
window.wpQuickPreview3DFromStep4 = wpQuickPreview3DFromStep3;

function step4UpdateObjective() {
  const prevObj = window.solarProjectConfig ? window.solarProjectConfig.selectedObjective : null;
  const radios = document.getElementsByName('project_objective');
  let newObj = 'optimal_inv';
  for (let r of radios) {
    if (r.checked) {
      newObj = r.value;
      break;
    }
  }
  if (!window.solarProjectConfig) window.solarProjectConfig = {};
  if (prevObj === newObj) return; // Si no ha cambiado, no invalidar ni recalcular
  window.solarProjectConfig.selectedObjective = newObj;
  if (newObj === 'target_kwh' && (!window.solarProjectConfig.targetKwp || window.solarProjectConfig.targetKwp <= 0)) {
    const ba = (typeof window.RABillAuditor !== 'undefined' && typeof window.RABillAuditor.getState === 'function') ? window.RABillAuditor.getState() : null;
    const annualCons = (ba && ba.currentBill && ba.currentBill.annualConsumptionKwh > 0)
      ? ba.currentBill.annualConsumptionKwh
      : ((ba && ba.currentBill && ba.currentBill.monthlyConsumptionKwh > 0) ? ba.currentBill.monthlyConsumptionKwh * 12 : 0);
    if (annualCons > 0) {
      window.solarProjectConfig.targetKwp = Math.max(0.5, Number((annualCons / 1450).toFixed(2)));
    }
  }
  showStatus('CRITERIO TÉCNICO FV ACTUALIZADO: ' + newObj.toUpperCase(), 2000);
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Criterio técnico FV modificado (' + newObj + ')');
  }
  // Auto-refresh: regenerar distribución de paneles al cambiar criterio
  if (typeof isPolygonDesignConfirmed !== 'undefined') isPolygonDesignConfirmed = true;
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
    roofPanelsCache.data = null;
  }
  window._raGlobalObjectiveSelectedIds = null;
  if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines)) {
    WP.polylines.forEach(pl => {
      if (pl) {
        pl._calcSig = null;
        pl._geometryDirty = true;
        if (newObj === 'max_roof' && pl.roofInfo && Array.isArray(pl.roofInfo.panels)) {
          pl.roofInfo.panels.forEach(p => { if (p) delete p.isGhost; });
        }
      }
    });
  }
  const _afterPanelRebuild = () => {
    if (typeof recalculateSolarYield === 'function') recalculateSolarYield();
    if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
    if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
    if (typeof wpUpdateCommercialPathsUI === 'function') wpUpdateCommercialPathsUI();
  };
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    Promise.resolve(wpFastRenderSimulatedPanels(true)).then(_afterPanelRebuild).catch(_afterPanelRebuild);
  } else {
    if (typeof step5RegenerateLayout === 'function') step5RegenerateLayout();
    _afterPanelRebuild();
  }
}
window.step4UpdateObjective = step4UpdateObjective;

function step4ApplyFinancialProfile(profileKey) {
  window.solarProjectConfig.financialProfile = profileKey;
  
  const cfgMod = document.getElementById('cfg-modelo');
  const cfgPot = document.getElementById('cfg-pot');
  const cfgRend = document.getElementById('cfg-rend');
  const cfgPrecio = document.getElementById('cfg-precio');
  const selBat = document.getElementById('cfg-pres-bat-opt');
  const selShade = document.getElementById('cfg-shading-strategy');
  const selTipoEst = document.getElementById('cfg-tipo-est');

  const applyShade = (mode) => {
    shadingStrategy = mode;
    window.shadingStrategy = mode;
    if (window.solarProjectConfig) window.solarProjectConfig.shadingStrategy = mode;
    if (selShade) selShade.value = mode;
    if (typeof window.setShadingStrategy === 'function') window.setShadingStrategy(mode);
  };

  if (profileKey === 'max_prod') {
    if (cfgMod) cfgMod.value = 'Tier 1 Ultra N-Type 550W';
    if (cfgPot) cfgPot.value = 550;
    if (cfgRend) cfgRend.value = 22.8;
    if (cfgPrecio) cfgPrecio.value = 160;
    applyShade('mlpe');
    if (selBat) { selBat.value = '10'; if (typeof updateBatteryCost === 'function') updateBatteryCost(); }
    showStatus('PERFIL: MÁXIMA PRODUCCIÓN & AUTARQUÍA APLICADO', 2500);
  } else if (profileKey === 'min_payback') {
    if (cfgMod) cfgMod.value = 'Tier 1 Mono PERC 450W';
    if (cfgPot) cfgPot.value = 450;
    if (cfgRend) cfgRend.value = 21.5;
    if (cfgPrecio) cfgPrecio.value = 125;
    applyShade('exclude');
    if (selBat) { selBat.value = '0'; if (typeof updateBatteryCost === 'function') updateBatteryCost(); }
    if (selTipoEst) { selTipoEst.value = 'coplanar_teja'; if (typeof updateStructureCost === 'function') updateStructureCost(); }
    showStatus('PERFIL: MÍNIMO TIEMPO DE AMORTIZACIÓN (<4.5 AÑOS) APLICADO', 2500);
  } else if (profileKey === 'min_capex') {
    if (cfgMod) cfgMod.value = 'Tier 1 Standard 410W';
    if (cfgPot) cfgPot.value = 410;
    if (cfgRend) cfgRend.value = 20.8;
    if (cfgPrecio) cfgPrecio.value = 110;
    applyShade('exclude');
    if (selBat) { selBat.value = '0'; if (typeof updateBatteryCost === 'function') updateBatteryCost(); }
    showStatus('PERFIL: MÍNIMA INVERSIÓN INICIAL (LOW CAPEX) APLICADO', 2500);
  } else if (profileKey === 'max_tir') {
    if (cfgMod) cfgMod.value = 'Tier 1 Mono PERC 450W';
    if (cfgPot) cfgPot.value = 450;
    if (cfgRend) cfgRend.value = 21.5;
    if (cfgPrecio) cfgPrecio.value = 130;
    applyShade('mlpe');
    if (selBat) { selBat.value = '5'; if (typeof updateBatteryCost === 'function') updateBatteryCost(); }
    showStatus('PERFIL: MÁXIMA RENTABILIDAD FINANCIERA (TIR MÁX) APLICADO', 2500);
  }

  if (typeof updateConfigAndSimulate === 'function') updateConfigAndSimulate();
}
window.step4ApplyFinancialProfile = step4ApplyFinancialProfile;

/**
 * 🤖 MOTOR DE AUTO-INGENIERÍA ZERO-CLICK
 * Evalúa en tiempo real: número de módulos, kWp, sombras 3D (Heatmap) y orientaciones
 * para seleccionar de forma proactiva la topología, inversor y acumulación óptimos.
 */
function wpAutoSelectOptimalEngineering(force = false) {
  const cfg = window.solarProjectConfig;
  if (!cfg) return null;

  // Si el usuario ya seleccionó manualmente un equipo y no está forzando re-optimización, respetar su decisión
  if (!force && (cfg.userManuallySelectedInverter || (cfg.selectedInverterId && cfg.selectedInverterId !== 'inv_huawei_5k' && cfg.selectedInverterId !== 'inv_huawei_5ktl_l1')) ) {
    cfg.userManuallySelectedInverter = true;
    wpRenderAutoEngineeringBanner(null, true);
    return null;
  }

  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog || !Array.isArray(catalog.inverters) || catalog.inverters.length === 0) return null;

  // 1. Obtener conteo real de módulos y potencia desde SSOT heterogéneo
  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfg.selectedModuleId)) || (catalog.modules && catalog.modules[0]) || { wp: 450, isc: 13.8, voc: 41.5 };
  const fieldTotals = _resolveProjectFieldTotals(catalog, mod, cfg, null, cfg.lastEstimatedPanels || 24);
  const totalPanels = fieldTotals.totalPanels;
  const totalKwp = fieldTotals.totalKwp;

  // 2. Analizar orientaciones distintas de faldones
  let distinctOrientations = 1;
  const orientations = [];
  if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
    WP.polylines.forEach(poly => {
      if (poly && poly.points && poly.points.length >= 3) {
        const pInfo = poly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(poly.points, poly) : null);
        const az = pInfo ? (pInfo.moduleAzimuthDeg ?? pInfo.azimuthDeg ?? 0) : 0;
        const tilt = pInfo ? (pInfo.moduleTiltDeg ?? pInfo.tiltDeg ?? 30) : 30;
        const isDupe = orientations.some(o => Math.abs(o.az - az) < 10 && Math.abs(o.tilt - tilt) < 5);
        if (!isDupe) orientations.push({ az, tilt });
      }
    });
    distinctOrientations = Math.max(1, orientations.length);
  }

  // 3. Obtener diagnóstico de sombras 3D (Paso 3)
  const shading = (typeof wpEvaluateMLPENecessity === 'function') ? wpEvaluateMLPENecessity() : null;

  // 4. Tipo de red (suministro) respetando elección de usuario salvo exigencia legal RD 1699/2011 Art. 12.2 (>15 kW)
  let gridSupply = cfg.gridSupply;
  if (totalKwp > 22.5) {
    gridSupply = 'three_phase';
    cfg.gridSupply = 'three_phase';
  } else if (!gridSupply || !cfg.userManuallySelectedGridSupply) {
    gridSupply = (totalKwp > 6.0) ? 'three_phase' : 'single_phase';
    cfg.gridSupply = gridSupply;
  }
  if (typeof wpSyncGridSupplyUI === 'function') wpSyncGridSupplyUI(totalKwp);

  // 5. Casación de inversor desde el motor electrotécnico
  if (typeof matchInvertersFromCatalog !== 'function') return null;

  const match = matchInvertersFromCatalog({
    invertersCatalog: catalog.inverters,
    module: mod,
    totalPanels: totalPanels,
    totalKwp: totalKwp,
    gridSupply: gridSupply,
    distinctOrientations: distinctOrientations,
    shadingDiagnostics: shading,
    selectedObjective: cfg.selectedObjective, tempMinC: cfg.tempMinC, tempMaxCellC: cfg.tempMaxCellC ?? 70
  });

  const bestTopology = match.recommendedTopology || 'inverter';
  let bestScenario = null;

  if (bestTopology === 'microinverter') {
    const catalogMicros = (Array.isArray(catalog.microinverters) && catalog.microinverters.length > 0)
      ? catalog.microinverters
      : [{ id: 'micro_hoymiles_800', brand: 'Hoymiles', model: 'HMS-800-2T (2-en-1)', kw: 0.8, price: 175 }];
    const chosenMicro = (cfg.selectedMicroinverterId && catalogMicros.find(m => m.id === cfg.selectedMicroinverterId)) || catalogMicros[0];
    const microUnits = Math.ceil(totalPanels / 2);
    bestScenario = {
      inverter: chosenMicro,
      count: microUnits,
      totalAcKw: Math.round(microUnits * (chosenMicro.kw || 0.8) * 10) / 10,
      mpptCount: microUnits * 2,
      overloadPct: parseFloat((totalKwp / (microUnits * (chosenMicro.kw || 0.8)) * 100).toFixed(1)),
      totalCostEur: microUnits * (chosenMicro.price || 175),
      isMicro: true
    };
    cfg.selectedTopology = 'microinverter';
    cfg.selectedMicroinverterId = chosenMicro.id;
    if (!cfg.autoSizing) cfg.autoSizing = {};
    if (!cfg.autoSizing.microinverters) cfg.autoSizing.microinverters = {};
    cfg.autoSizing.microinverters.count = microUnits;
    cfg.autoSizing.microinverters.isManual = false;
  } else {
    // Política estricta: solo equipos reales del catálogo (jamás crear ni inyectar inversores virtuales)
    const realScenario =
      (match.bestCatalogMatch && !match.bestCatalogMatch.isVirtual && !(match.bestCatalogMatch.inverter && match.bestCatalogMatch.inverter.isVirtual) ? match.bestCatalogMatch : null) ||
      (match.recommendedScenarioA && !match.recommendedScenarioA.isVirtual && !(match.recommendedScenarioA.inverter && match.recommendedScenarioA.inverter.isVirtual) ? match.recommendedScenarioA : null) ||
      (match.recommendedScenarioB && !match.recommendedScenarioB.isVirtual && !(match.recommendedScenarioB.inverter && match.recommendedScenarioB.inverter.isVirtual) ? match.recommendedScenarioB : null);

    cfg.selectedTopology = bestTopology;
    delete cfg.lastVirtualInverter;

    if (realScenario && realScenario.inverter) {
      bestScenario = realScenario;
      delete cfg.missingCatalogInverterSpec;
      cfg.selectedInverterId = realScenario.inverter.id;
      if (!cfg.autoSizing) cfg.autoSizing = {};
      if (!cfg.autoSizing.inverters) cfg.autoSizing.inverters = {};
      cfg.autoSizing.inverters.count = realScenario.count;
      cfg.autoSizing.inverters.isManual = false;
    } else {
      // Sin candidato compatible en catálogo: conservar equipo real más cercano y generar ficha de búsqueda requerida
      const idealRef = (match.virtualInverterMatch && match.virtualInverterMatch.inverter) ||
        (match.recommendedScenarioA && match.recommendedScenarioA.inverter) || null;
      const reqKw = idealRef && idealRef.kw ? idealRef.kw : Math.max(1.0, Math.round((totalKwp / 1.15) * 10) / 10);
      const reqPh = (gridSupply === 'three_phase' || (idealRef && idealRef.phases === 3) || totalKwp > 15.0) ? 3 : 1;
      const reqMppt = Math.max(2, distinctOrientations || (idealRef && idealRef.mppt) || 2);
      const reqVdc = reqPh === 3 ? 1000 : 600;
      const reqQuery = 'inversor ' + (reqPh === 3 ? 'trifasico 400V ' : 'monofasico 230V ') + reqKw + 'kW ' + reqMppt + ' MPPT';
      cfg.missingCatalogInverterSpec = {
        requiredKw: reqKw,
        phases: reqPh,
        mpptReq: reqMppt,
        vDcMaxReq: reqVdc,
        bottleneckReason: match.bottleneckReason || 'Ningún inversor real del catálogo cubre la potencia, fases o MPPT de este proyecto.',
        searchQuery: reqQuery
      };
      // Mantener el equipo real más aproximado del catálogo priorizando mismas fases sin inventar uno virtual
      const realInvs = Array.isArray(catalog.inverters) ? catalog.inverters.filter(i => i && !i.isVirtual) : [];
      const _invPh = (inv) => (typeof window.raInverterPhases === 'function')
        ? window.raInverterPhases(inv)
        : ((inv && (inv.phases === 3 || /trif|3f/i.test(String(inv.type || '')))) ? 3 : 1);
      const samePhaseInvs = realInvs.filter(i => _invPh(i) === reqPh);
      const fallbackPool = samePhaseInvs.length > 0 ? samePhaseInvs : realInvs;
      const closestReal = fallbackPool.slice().sort((a, b) => Math.abs((Number(a.kw) || 0) - reqKw) - Math.abs((Number(b.kw) || 0) - reqKw))[0] || null;
      if (closestReal) {
        const fallbackCount = Math.max(1, Math.ceil(totalKwp / Math.max(1, (Number(closestReal.kw) || 5) * 1.25)));
        cfg.selectedInverterId = closestReal.id;
        if (!cfg.autoSizing.inverters) cfg.autoSizing.inverters = {};
        cfg.autoSizing.inverters.count = fallbackCount;
        cfg.autoSizing.inverters.isManual = false;
        bestScenario = {
          inverter: closestReal,
          count: fallbackCount,
          totalAcKw: parseFloat(((Number(closestReal.kw) || 5) * fallbackCount).toFixed(2)),
          mpptCount: (closestReal.mppt || 2) * fallbackCount,
          overloadPct: parseFloat(((totalKwp / Math.max(0.5, (Number(closestReal.kw) || 5) * fallbackCount)) * 100).toFixed(1)),
          noCatalogMatch: true
        };
      }
      if (typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
    }
  }

  // Auto-dimensionar batería LFP solo si el usuario no tiene una batería fijada manualmente (filtrada por compatibilidad LV/HV/AC)
  if (!cfg.userManuallySelectedBattery && (!cfg.selectedBatteryId || cfg.selectedBatteryId === 'bat_none' || force)) {
    if (totalKwp <= 15.0 && Array.isArray(catalog.batteries) && catalog.batteries.length > 0) {
      const targetKwh = Math.max(5.0, totalKwp * 1.0);
      const chosenInvAuto = (Array.isArray(catalog.inverters) && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || (catalog.inverters && catalog.inverters[0]) || null;
      const sortedBats = [...catalog.batteries]
        .filter(b => b && b.kwh > 0 && wpResolveBatteryCompat(b, chosenInvAuto, bestTopology).compatible)
        .sort((a, b) => Math.abs(a.kwh - targetKwh) - Math.abs(b.kwh - targetKwh));
      if (sortedBats.length > 0) {
        cfg.selectedBatteryId = sortedBats[0].id;
        if (!cfg.autoSizing.batteries) cfg.autoSizing.batteries = {};
        cfg.autoSizing.batteries.count = 1;
        cfg.autoSizing.batteries.isManual = false;
      } else {
        cfg.selectedBatteryId = 'bat_none';
        if (!cfg.autoSizing.batteries) cfg.autoSizing.batteries = {};
        cfg.autoSizing.batteries.count = 0;
      }
    }
  }

  // Sincronizar selectores del DOM
  const invSel = document.getElementById('step3-sel-inverter');
  if (invSel && cfg.selectedInverterId) invSel.value = cfg.selectedInverterId;
  const miSel = document.getElementById('step3-sel-microinverter');
  if (miSel && cfg.selectedMicroinverterId) miSel.value = cfg.selectedMicroinverterId;
  const batSel = document.getElementById('step3-sel-battery');
  if (batSel && cfg.selectedBatteryId) batSel.value = cfg.selectedBatteryId;

  // Actualizar topología activa conmutando visibilidad de campos y botones
  step3SetTopology(bestTopology);

  // Si se recomiendan optimizadores selectivos, aplicarlos a los paneles afectados
  if (bestTopology === 'optimizer' && shading && typeof shading.applySelectiveOptimizers === 'function') {
    try { shading.applySelectiveOptimizers(); } catch (e) {}
  }

  // Actualizar recálculo de ingeniería y límites
  if (typeof step3UpdateHardwareSelection === 'function') step3UpdateHardwareSelection();
  if (typeof wpComputeAutoSizing === 'function') wpComputeAutoSizing(totalPanels);

  // 8. Renderizar Banner informativo
  wpRenderAutoEngineeringBanner({
    topology: bestTopology,
    scenario: bestScenario,
    totalKwp: totalKwp,
    totalPanels: totalPanels,
    distinctOrientations: distinctOrientations,
    rationale: match.topologyRationale,
    shading: shading,
    isVirtual: false,
    noCatalogMatch: !!(bestScenario && bestScenario.noCatalogMatch),
    missingSpec: cfg.missingCatalogInverterSpec || null,
    bottleneckReason: match.bottleneckReason,
    suggestedCommercialModels: match.suggestedCommercialModels
  }, false);

  return match;
}

function wpOpenAiSearchWithSpec(queryText, category) {
  if (typeof openEquipmentCatalogModal === 'function') {
    openEquipmentCatalogModal('ai_search');
  }
  setTimeout(() => {
    const inp = document.getElementById('ai-web-search-input');
    if (inp && queryText) {
      inp.value = queryText;
      inp.focus();
    }
    if (category) {
      const optBtn = document.querySelector(`#ai-web-search-cat-menu .ai-cat-opt[data-value="${category}"]`);
      if (optBtn) {
        optBtn.click();
      } else {
        const catSel = document.getElementById('ai-web-search-cat') || document.getElementById('ai-web-search-category');
        if (catSel) catSel.value = category;
      }
    }
  }, 120);
}
window.wpOpenAiSearchWithSpec = wpOpenAiSearchWithSpec;

function wpRenderAutoEngineeringBanner(info, isManualOverride = false) {
  const banner = document.getElementById('step4-auto-engineering-banner');
  if (!banner) return;

  if (isManualOverride) {
    banner.innerHTML = `
      <div style="background:#f3f5f8;border:1px solid rgba(217,119,6,0.45);border-radius:8px;padding:8px 10px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 4px 12px rgba(30,36,43,0.08);margin-bottom:6px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(217,119,6,0.12);color:#b45309;border:1px solid rgba(217,119,6,0.3);padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:600;">
            🛠️ MODO MANUAL
          </span>
          <span style="font-size:10px;color:#57606a;">
            Ajustes personalizados por el proyectista.
          </span>
        </div>
        <div style="display:flex;gap:4px;align-items:center;">
          <button type="button" class="doc-mini-btn" onclick="wpOpenSmartInverterMatchingModal()" style="background:rgba(232, 162, 4,0.10);border:1px solid #e8a204;color:#e8a204;font-size:9.5px;font-weight:600;padding:3px 7px;cursor:pointer;" title="Comparar alternativas técnicas 1x Central vs Nx Modulares vs MLPE">
            <i data-lucide="sparkles" class="icon-sm"></i> ALTERNATIVAS
          </button>
          <button type="button" class="doc-mini-btn" onclick="if(window.solarProjectConfig) window.solarProjectConfig.userManuallySelectedInverter=false; window.solarProjectConfig.userManuallySelectedBattery=false; wpAutoSelectOptimalEngineering(true);" style="background:linear-gradient(135deg,#059669,#10B981);border:none;color:#fff;font-size:9.5px;font-weight:600;padding:3px 8px;border-radius:4px;cursor:pointer;" title="Volver a calcular la topología e inversor óptimo por IA">
            <i data-lucide="rotate-ccw" class="icon-sm"></i> RESTAURAR AUTO
          </button>
        </div>
      </div>
    `;
    banner.style.display = 'block';
    if (window.lucide && typeof window.lucide.createIcons === 'function') try { window.lucide.createIcons(); } catch(e) {}
    return;
  }

  if (!info || !info.scenario) {
    banner.style.display = 'none';
    return;
  }

  const sc = info.scenario;
  const noMatch = Boolean(info.noCatalogMatch || info.isVirtual || (sc.inverter && sc.inverter.isVirtual));

  if (noMatch) {
    const spec = info.missingSpec || (window.solarProjectConfig && window.solarProjectConfig.missingCatalogInverterSpec) || {};
    const reqKw = spec.requiredKw || (sc.totalAcKw || 5);
    const reqPhTxt = (spec.phases === 3) ? 'Trifásico 400 V (3F+N)' : 'Monofásico 230 V (1F+N)';
    const reqMppt = spec.mpptReq || sc.mpptCount || 2;
    const reqVdc = spec.vDcMaxReq || (spec.phases === 3 ? 1000 : 600);
    const searchQ = (spec.searchQuery || ('inversor ' + (spec.phases === 3 ? 'trifasico 400V ' : 'monofasico 230V ') + reqKw + 'kW ' + reqMppt + ' MPPT')).replace(/'/g, "\\'");

    banner.innerHTML = `
      <div style="background:#f8fafc;border:2px solid #d97706;border-radius:8px;padding:8px;box-shadow:0 4px 14px rgba(217,119,6,0.14);margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;border-bottom:1px solid #dfe3e8;padding-bottom:3px;">
          <span style="font-size:10px;font-weight:600;color:#b45309;">
            ⚠️ NINGÚN INVERSOR COMPATIBLE EN TU CATÁLOGO
          </span>
          <span class="card-tag" style="background:rgba(220,38,38,0.12);border:1px solid #dc2626;color:#dc2626;font-size:9px;font-weight:600;">
            BUSCAR EQUIPO REAL
          </span>
        </div>
        <div style="font-size:10px;color:#92400e;background:rgba(217,119,6,0.12);padding:4px 6px;border-radius:4px;margin-bottom:5px;border-left:3px solid #d97706;line-height:1.3;">
          <b>Motivo:</b> ${info.bottleneckReason || spec.bottleneckReason || 'Ningún equipo registrado en tu catálogo cubre las condiciones eléctricas de este proyecto.'}
        </div>
        <div style="font-size:10px;color:#1e293b;line-height:1.4;margin-bottom:5px;">
          <b>Características necesarias para buscar:</b><br>
          • Potencia AC nominal: <b>~${reqKw} kW</b> · Red: <b>${reqPhTxt}</b><br>
          • Entradas: <b>≥ ${reqMppt} MPPT</b> · Tensión DC máx.: <b>≥ ${reqVdc} V</b>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:6px;border-top:1px solid #dfe3e8;padding-top:5px;">
          <button type="button" class="doc-mini-btn" onclick="wpOpenAiSearchWithSpec('${searchQ}', 'inverters')" style="background:#0284c7;border:none;color:#ffffff;font-size:10px;font-weight:600;padding:4px 9px;border-radius:5px;cursor:pointer;" title="Abrir el Buscador Web IA pre-rellenado con estas características">
            🔍 BUSCAR EQUIPO COMPATIBLE CON IA
          </button>
          <button type="button" class="doc-mini-btn" onclick="openEquipmentCatalogModal('ai_import')" style="background:rgba(232,162,4,0.12);border:1px solid #d97706;color:#92400e;font-size:9.5px;font-weight:600;padding:3px 7px;border-radius:5px;cursor:pointer;" title="Importar ficha PDF de un inversor real">
            📄 SUBIR PDF
          </button>
          <button type="button" class="doc-mini-btn" onclick="openEquipmentCatalogModal('inverters')" style="background:#ebedf0;border:1px solid #cbd5e1;color:#334155;font-size:9.5px;font-weight:600;padding:3px 7px;border-radius:5px;cursor:pointer;" title="Abrir catálogo de inversores">
            CATÁLOGO
          </button>
        </div>
      </div>
    `;
    banner.style.display = 'block';
    if (window.lucide && typeof window.lucide.createIcons === 'function') try { window.lucide.createIcons(); } catch(e) {}
    return;
  }

  const topoLabels = {
    inverter: 'Inversor String Multi-MPPT',
    optimizer: 'Inversor String + Optimizadores DC Selectivos',
    microinverter: 'Microinversores MLPE Descentralizados'
  };

  const topoColors = {
    inverter: '#e8a204',
    optimizer: '#d97706',
    microinverter: '#059669'
  };

  banner.innerHTML = `
    <div style="background:#f3f5f8;border:1.5px solid ${topoColors[info.topology] || '#e8a204'};border-radius:8px;padding:9px 10px;box-shadow:0 4px 14px rgba(30,36,43,0.08);margin-bottom:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;border-bottom:1px solid #dfe3e8;padding-bottom:5px;">
        <span style="font-size:10.5px;font-weight:600;color:${topoColors[info.topology] || '#e8a204'};display:flex;align-items:center;gap:5px;">
          <i data-lucide="cpu" class="icon-sm"></i> PILOTO AUTOMÁTICO ACTIVO: ${topoLabels[info.topology] || info.topology}
        </span>
        <div style="display:flex;gap:4px;align-items:center;">
          <span class="card-tag" style="background:rgba(5,150,105,0.12);color:#059669;font-size:9.5px;font-weight:600;border:1px solid rgba(5,150,105,0.3);">
            ✓ AUTO-INGENIERÍA OK
          </span>
          <button type="button" class="doc-mini-btn" onclick="wpOpenSmartInverterMatchingModal()" style="background:rgba(232, 162, 4,0.10);border:1px solid #e8a204;color:#e8a204;font-size:9.5px;font-weight:600;padding:2px 6px;cursor:pointer;" title="Comparar alternativas técnicas: 1x Central vs Nx Modulares vs MLPE">
            <i data-lucide="sparkles" class="icon-sm"></i> ALTERNATIVAS
          </button>
        </div>
      </div>
      <div style="font-size:10px;color:#382a21;line-height:1.4;margin-bottom:4px;">
        ${(info.topology === 'microinverter' || (sc && sc.isMicro))
          ? `<b>Arquitectura Seleccionada:</b> ${sc.count}× Microinversores ${sc.inverter.brand} ${sc.inverter.model} (${sc.totalAcKw} kW AC · Seguimiento granular por módulo · Inmune a sombras)`
          : `<b>Arquitectura Seleccionada:</b> ${sc.count}× ${sc.inverter.brand} ${sc.inverter.model} (${sc.totalAcKw} kW AC · ${sc.mpptCount} MPPTs · Sobrecarga DC/AC: <b>${sc.overloadPct}%</b>)`}
      </div>
      <div style="font-size:9.5px;color:#57606a;line-height:1.35;background:#ebedf0;padding:4px 6px;border-radius:4px;border:1px solid #dfe3e8;">
        <b>Criterio Técnico del Algoritmo:</b> ${info.rationale} (${info.distinctOrientations} ${info.distinctOrientations === 1 ? 'orientación de cubierta' : 'orientaciones distintas'}, ${info.totalPanels} placas · ${info.totalKwp.toFixed(1)} kWp).
      </div>
    </div>
  `;
  banner.style.display = 'block';
  if (window.lucide && typeof window.lucide.createIcons === 'function') try { window.lucide.createIcons(); } catch(e) {}
}

function wpRefreshAutoEngineeringBanner(preferredTopology) {
  const banner = document.getElementById('step4-auto-engineering-banner');
  if (!banner) return;

  const cfg = window.solarProjectConfig || {};
  const topo = preferredTopology || cfg.selectedTopology || 'inverter';
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog) return;

  const mod = (catalog.modules && catalog.modules.find(m => m.id === cfg.selectedModuleId)) || (catalog.modules && catalog.modules[0]) || { wp: 450, isc: 13.8, voc: 41.5 };
  const fieldTotals = _resolveProjectFieldTotals(catalog, mod, cfg, null, cfg.lastEstimatedPanels || 24);
  const totalPanels = fieldTotals.totalPanels;
  const totalKwp = fieldTotals.totalKwp;

  let distinctOrientations = 1;
  const orientations = [];
  if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
    WP.polylines.forEach(poly => {
      if (poly && poly.points && poly.points.length >= 3) {
        const pInfo = poly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(poly.points, poly) : null);
        const az = pInfo ? (pInfo.moduleAzimuthDeg ?? pInfo.azimuthDeg ?? 0) : 0;
        const tilt = pInfo ? (pInfo.moduleTiltDeg ?? pInfo.tiltDeg ?? 30) : 30;
        const isDupe = orientations.some(o => Math.abs(o.az - az) < 10 && Math.abs(o.tilt - tilt) < 5);
        if (!isDupe) orientations.push({ az, tilt });
      }
    });
    distinctOrientations = Math.max(1, orientations.length);
  }

  const shading = (typeof wpEvaluateMLPENecessity === 'function') ? wpEvaluateMLPENecessity() : null;
  let gridSupply = cfg.gridSupply;
  if (totalKwp > 22.5) {
    gridSupply = 'three_phase';
    cfg.gridSupply = 'three_phase';
  } else if (!gridSupply || !cfg.userManuallySelectedGridSupply) {
    gridSupply = (totalKwp > 6.0) ? 'three_phase' : 'single_phase';
    cfg.gridSupply = gridSupply;
  }
  if (typeof wpSyncGridSupplyUI === 'function') wpSyncGridSupplyUI(totalKwp);

  let match = null;
  if (typeof matchInvertersFromCatalog === 'function') {
    match = matchInvertersFromCatalog({
      invertersCatalog: catalog.inverters,
      module: mod,
      totalPanels: totalPanels,
      totalKwp: totalKwp,
      gridSupply: gridSupply,
      distinctOrientations: distinctOrientations,
      shadingDiagnostics: shading,
      selectedObjective: cfg.selectedObjective, tempMinC: cfg.tempMinC, tempMaxCellC: cfg.tempMaxCellC ?? 70,
      selectedTopology: topo
    });
  }

  let scenario = null;
  let isVirtual = false;

  if (topo === 'microinverter') {
    const catalogMicros = (Array.isArray(catalog.microinverters) && catalog.microinverters.length > 0)
      ? catalog.microinverters
      : [{ id: 'micro_hoymiles_800', brand: 'Hoymiles', model: 'HMS-800-2T (2-en-1)', kw: 0.8, price: 175 }];
    const chosenMicro = (cfg.selectedMicroinverterId && catalogMicros.find(m => m.id === cfg.selectedMicroinverterId)) || catalogMicros[0];
    const microUnits = (cfg.autoSizing && cfg.autoSizing.microinverters && cfg.autoSizing.microinverters.count > 0)
      ? cfg.autoSizing.microinverters.count
      : Math.ceil(totalPanels / 2);
    scenario = {
      inverter: chosenMicro,
      count: microUnits,
      totalAcKw: Math.round(microUnits * (chosenMicro.kw || 0.8) * 10) / 10,
      mpptCount: microUnits * 2,
      overloadPct: parseFloat((totalKwp / (microUnits * (chosenMicro.kw || 0.8)) * 100).toFixed(1)),
      totalCostEur: microUnits * (chosenMicro.price || 175),
      isMicro: true
    };
  } else {
    if (cfg.selectedInverterId && Array.isArray(catalog.inverters)) {
      const activeInv = catalog.inverters.find(i => i && !i.isVirtual && i.id === cfg.selectedInverterId) || null;
      if (activeInv) {
        const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count > 0)
          ? cfg.autoSizing.inverters.count
          : Math.max(1, Math.round(totalKwp / ((activeInv.kw || 10) * 1.18)));
        const unitKw = activeInv.kw || 10;
        const totalAcKw = Math.round(unitKw * invCount * 10) / 10;
        const overloadPct = parseFloat((totalKwp / totalAcKw * 100).toFixed(1));
        const mpptCount = (activeInv.mppt || activeInv.mpptCount || 2) * invCount;
        scenario = {
          inverter: activeInv,
          count: invCount,
          totalAcKw: totalAcKw,
          mpptCount: mpptCount,
          overloadPct: overloadPct,
          totalCostEur: invCount * (activeInv.price || 1200),
          isVirtual: false
        };
      }
    }
    if (!scenario && match) {
      const _isReal = (s) => !!(s && !s.isVirtual && s.inverter && !s.inverter.isVirtual);
      scenario = (_isReal(match.recommendedScenarioB) ? match.recommendedScenarioB : null) ||
        (_isReal(match.recommendedScenarioA) ? match.recommendedScenarioA : null);
    }
  }

  const hasMissingSpec = Boolean(topo !== 'microinverter' && cfg.missingCatalogInverterSpec);
  if (!scenario && !hasMissingSpec) return;

  const rationale = (match && match.topologyRationale)
    ? match.topologyRationale
    : (topo === 'microinverter'
        ? 'Topología MLPE Descentralizada activa con seguimiento independiente por módulo.'
        : (scenario && scenario.inverter
            ? `Topología String Central activa con ${scenario.count}× ${scenario.inverter.brand} ${scenario.inverter.model}.`
            : 'Sin inversor compatible en el catálogo actual.'));

  wpRenderAutoEngineeringBanner({
    topology: topo,
    scenario: scenario || { count: 1, totalAcKw: (cfg.missingCatalogInverterSpec && cfg.missingCatalogInverterSpec.requiredKw) || 5, mpptCount: (cfg.missingCatalogInverterSpec && cfg.missingCatalogInverterSpec.mpptReq) || 2, noCatalogMatch: true },
    totalKwp: totalKwp,
    totalPanels: totalPanels,
    distinctOrientations: distinctOrientations,
    rationale: rationale,
    shading: shading,
    isVirtual: false,
    noCatalogMatch: hasMissingSpec,
    missingSpec: hasMissingSpec ? cfg.missingCatalogInverterSpec : null,
    bottleneckReason: (hasMissingSpec && cfg.missingCatalogInverterSpec.bottleneckReason) || (match && match.bottleneckReason),
    suggestedCommercialModels: (match && match.suggestedCommercialModels)
  }, false);
}

window.wpAutoSelectOptimalEngineering = wpAutoSelectOptimalEngineering;
window.wpRenderAutoEngineeringBanner = wpRenderAutoEngineeringBanner;
window.wpRefreshAutoEngineeringBanner = wpRefreshAutoEngineeringBanner;


/**
 * Fuente Única de Verdad (SSOT) para electrónica heterogénea por faldón (Arquitectura Híbrida Total):
 * Resuelve por cada faldón su módulo, topología efectiva (string / optimizer / microinverter),
 * modelo de optimizador o microinversor, cantidades, potencia AC, costes y compatibilidad técnica.
 */
function wpGetPerFaldonElectronicsBreakdown() {
  const cfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  const globalTopo = cfg.selectedTopology || 'inverter';
  const globalOptId = cfg.selectedOptimizerId || 'mlpe_tigo_ts4';
  const globalOptCov = cfg.optimizerCoverage || 'selective';
  const mlpeList = (catalog && Array.isArray(catalog.microinverters)) ? catalog.microinverters : [];
  const pureMicros = mlpeList.filter(m => m && !(m.type && m.type.toLowerCase().includes('optimizador')) && !(m.model && m.model.toLowerCase().includes('optimi')));
  const globalMicroId = cfg.selectedMicroinverterId || (pureMicros[0] ? pureMicros[0].id : (mlpeList[0] ? mlpeList[0].id : null));
  const invList = (catalog && Array.isArray(catalog.inverters)) ? catalog.inverters : [];
  const invSpec = invList.find(i => i.id === cfg.selectedInverterId)
    || (cfg.lastVirtualInverter && cfg.lastVirtualInverter.id === cfg.selectedInverterId ? cfg.lastVirtualInverter : null)
    || invList[0] || null;
  const modList = (catalog && Array.isArray(catalog.modules)) ? catalog.modules : [];
  const globalModSpec = modList.find(m => m.id === cfg.selectedModuleId) || modList[0] || { wp: 450, voc: 41.5, isc: 13.8 };

  const rawPolylines = (typeof WP !== 'undefined' && Array.isArray(WP.polylines)) ? WP.polylines : [];

  const byRoof = [];
  const optMap = new Map();
  const microMap = new Map();
  let hasOverrides = false;
  let stringPanelsCount = 0;
  let stringKwp = 0;
  const stringRoofLabels = [];
  let microPanelsCount = 0;
  let totalOptimizersCount = 0;
  let totalOptimizersCost = 0;
  let totalMicrosCount = 0;
  let totalMicrosCost = 0;
  let totalMicroAcKw = 0;

  let displayNum = 0;
  rawPolylines.forEach((poly, idx) => {
    if (!poly || !poly.points || poly.points.length < 3) return;
    displayNum++;
    if (poly.assignedTopology || poly.optimizerId || poly.microinverterId || poly.optimizerCoverage) {
      hasOverrides = true;
    }
    const roofLabel = 'F' + displayNum;
    const roofName = poly.name || ('Faldón ' + displayNum);
    const effPolyModId = poly.moduleId || poly.assignedModuleId || cfg.selectedModuleId;
    const modSpec = (effPolyModId && modList.find(m => m.id === effPolyModId)) || globalModSpec;
    const modWp = Number(modSpec && modSpec.wp) || 450;

    // Contar paneles activos y sombreados de este faldón
    let pList = [];
    if (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
      pList = window.allRenderedPanels.filter(p => p && !p.deleted && ((typeof p.polyIdx === 'number' ? p.polyIdx : p.roofIndex) === idx));
    } else {
      const rawP = Array.isArray(poly.panels) ? poly.panels : (poly.roofInfo && Array.isArray(poly.roofInfo.panels) ? poly.roofInfo.panels : []);
      pList = rawP.filter(p => p && !p.deleted);
    }
    const panelCount = pList.length;
    const shadedCount = pList.filter(p => p.hasMLPE || p.hasOptimizer || p.isShaded || (typeof p.annualLossPct === 'number' && p.annualLossPct >= 8.0)).length;
    const kwp = (panelCount * modWp) / 1000;

    const effTopo = poly.assignedTopology || globalTopo;
    let optSpec = null, optCount = 0, optCost = 0, optCov = null;
    let microSpec = null, microCount = 0, microCost = 0, microAcKw = 0;
    let compatRes = { compatible: true, status: 'ok', errors: [], warnings: [], missingFields: [] };

    if (effTopo === 'microinverter') {
      microPanelsCount += panelCount;
      const effMicroId = poly.microinverterId || globalMicroId;
      microSpec = mlpeList.find(m => m && m.id === effMicroId) || pureMicros[0] || { id: 'micro_std', brand: 'Enphase / Hoymiles', model: 'Microinversor', kw: 0.8, type: 'Microinversor 2-en-1', price: 175, vDcMax: 65, iDcMax: 14 };
      const ratio = (typeof window.raGetMicroinverterRatio === 'function')
        ? Math.max(1, window.raGetMicroinverterRatio(microSpec))
        : ((microSpec.type && microSpec.type.includes('4-en-1')) ? 4 : ((microSpec.type && microSpec.type.includes('2-en-1')) ? 2 : 1));
      microCount = panelCount > 0 ? Math.max(1, Math.ceil(panelCount / ratio)) : 0;
      microAcKw = microCount * (Number(microSpec.kw) || 0.8);
      const unitP = Number(microSpec.price) || 175;
      microCost = microCount * unitP;

      // Comprobación eléctrica básica módulo <-> microinversor (Voc en frío -10°C e Isc)
      const errs = [];
      const modVoc = Number(modSpec && modSpec.voc) || 0;
      const rawCoeff = (modSpec && modSpec.tempCoeffVoc != null && !isNaN(Number(modSpec.tempCoeffVoc))) ? Math.abs(Number(modSpec.tempCoeffVoc)) : 0.0028;
      const coeff = rawCoeff > 0.02 ? (rawCoeff / 100) : rawCoeff;
      const vocCold = modVoc > 0 ? modVoc * (1 + coeff * 35) : 0;
      if (vocCold > 0 && microSpec.vDcMax > 0 && vocCold > microSpec.vDcMax) {
        errs.push('Voc en frío del módulo (' + vocCold.toFixed(1) + ' V) supera el límite DC del microinversor (' + microSpec.vDcMax + ' V).');
      }
      if (modSpec && modSpec.isc > 0 && microSpec.iDcMax > 0 && modSpec.isc > microSpec.iDcMax) {
        errs.push('Isc del módulo (' + Number(modSpec.isc).toFixed(1) + ' A) supera el máximo del microinversor (' + Number(microSpec.iDcMax).toFixed(1) + ' A).');
      }
      if (errs.length > 0) compatRes = { compatible: false, status: 'incompatible', errors: errs, warnings: [], missingFields: [] };

      totalMicrosCount += microCount;
      totalMicrosCost += microCost;
      totalMicroAcKw += microAcKw;
      if (microCount > 0) {
        const key = microSpec.id || (microSpec.brand + '_' + microSpec.model);
        if (!microMap.has(key)) {
          microMap.set(key, {
            id: microSpec.id,
            brand: microSpec.brand || 'MLPE',
            model: microSpec.model || 'Microinversor',
            fullName: ((microSpec.brand || '') + ' ' + (microSpec.model || '')).trim(),
            count: 0,
            unitPrice: unitP,
            totalCost: 0,
            acKw: 0,
            roofs: []
          });
        }
        const agg = microMap.get(key);
        agg.count += microCount;
        agg.totalCost += microCost;
        agg.acKw += microAcKw;
        agg.roofs.push(roofLabel);
      }
    } else {
      stringPanelsCount += panelCount;
      stringKwp += kwp;
      if (panelCount > 0) stringRoofLabels.push(roofLabel);

      if (effTopo === 'optimizer') {
        const effOptId = poly.optimizerId || globalOptId;
        optCov = poly.optimizerCoverage || globalOptCov;
        optSpec = mlpeList.find(m => m && m.id === effOptId) || { id: 'mlpe_tigo_ts4', brand: 'Tigo Energy', model: 'Optimizador DC TS4-A-O (700W)', kw: 0.7, vDcMax: 80, iDcMax: 15, compatibilityMode: 'universal', price: 55 };
        optCount = (optCov === 'full') ? panelCount : shadedCount;
        const unitP = Number(optSpec.price) || 65;
        optCost = optCount * unitP;

        if (typeof window.wpEvaluateOptimizerCompatibility === 'function') {
          const prevCov = cfg.optimizerCoverage;
          cfg.optimizerCoverage = optCov;
          compatRes = window.wpEvaluateOptimizerCompatibility(invSpec, optSpec, modSpec);
          cfg.optimizerCoverage = prevCov;
        }

        totalOptimizersCount += optCount;
        totalOptimizersCost += optCost;
        if (optCount > 0) {
          const key = optSpec.id || (optSpec.brand + '_' + optSpec.model);
          if (!optMap.has(key)) {
            optMap.set(key, {
              id: optSpec.id,
              brand: optSpec.brand || 'MLPE',
              model: optSpec.model || 'Optimizador DC',
              fullName: ((optSpec.brand || '') + ' ' + (optSpec.model || '')).trim(),
              count: 0,
              unitPrice: unitP,
              totalCost: 0,
              roofs: []
            });
          }
          const agg = optMap.get(key);
          agg.count += optCount;
          agg.totalCost += optCost;
          agg.roofs.push(roofLabel);
        }
      }
    }

    byRoof.push({
      roofIndex: idx,
      roofLabel,
      roofName,
      panelCount,
      shadedCount,
      kwp,
      moduleSpec: modSpec,
      effectiveTopo: effTopo,
      optimizerSpec: optSpec,
      optimizerCoverage: optCov,
      optimizerCount: optCount,
      optimizerCost: optCost,
      microSpec,
      microCount,
      microAcKw,
      microCost,
      compatRes
    });
  });

  const optimizersByModel = Array.from(optMap.values());
  const microsByModel = Array.from(microMap.values());
  const isHybridMixed = (stringPanelsCount > 0 && microPanelsCount > 0);
  if (optimizersByModel.length > 1 || microsByModel.length > 1 || isHybridMixed) {
    hasOverrides = true;
  }

  return {
    hasOverrides,
    isHybridMixed,
    stringPanelsCount,
    stringKwp,
    stringRoofLabels,
    microPanelsCount,
    totalOptimizersCount,
    totalOptimizersCost,
    optimizersByModel,
    totalMicrosCount,
    totalMicrosCost,
    totalMicroAcKw,
    microsByModel,
    totalMlpeCost: totalOptimizersCost + totalMicrosCost,
    byRoof
  };
}
window.wpGetPerFaldonElectronicsBreakdown = wpGetPerFaldonElectronicsBreakdown;

/**
 * Renderiza en la sidebar izquierda la lista/rack de todos los equipos de electrónica activos,
 * detallando modelos, cantidades, potencia AC, faldones asignados y estado de operación.
 */
function wpRenderElectronicsRackUI() {
  const rackContainer = document.getElementById('step3-electronics-rack-list');
  const countBadge = document.getElementById('step3-rack-count-badge');
  if (!rackContainer) return;

  const cfg = window.solarProjectConfig || {};
  const topo = cfg.selectedTopology || 'inverter';
  const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : ((typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : null);
  if (!catalog) return;

  const pfBreak = wpGetPerFaldonElectronicsBreakdown();
  const usePerFaldon = !!(pfBreak && (pfBreak.hasOverrides || pfBreak.isHybridMixed) && pfBreak.byRoof.length > 0);

  // Sincronizar selector superior de microinversor con el Rack de Electrónica real
  const miSelSync = (typeof document !== 'undefined') ? document.getElementById('step3-sel-microinverter') : null;
  if (miSelSync && typeof miSelSync.querySelector === 'function' && pfBreak && Array.isArray(pfBreak.microsByModel)) {
    const existingMixedOpt = miSelSync.querySelector('option[value="__mixed__"]');
    if (pfBreak.microsByModel.length > 1) {
      if (!existingMixedOpt) {
        const mixOpt = document.createElement('option');
        mixOpt.value = '__mixed__';
        mixOpt.disabled = true;
        mixOpt.textContent = '⚠️ Varios modelos por faldón (' + pfBreak.microsByModel.length + ' · ver Rack)';
        miSelSync.insertBefore(mixOpt, miSelSync.firstChild);
      } else {
        existingMixedOpt.textContent = '⚠️ Varios modelos por faldón (' + pfBreak.microsByModel.length + ' · ver Rack)';
      }
      miSelSync.value = '__mixed__';
    } else {
      if (existingMixedOpt) existingMixedOpt.remove();
      if (pfBreak.microsByModel.length === 1 && pfBreak.microsByModel[0].id) {
        const singleId = pfBreak.microsByModel[0].id;
        if (cfg.selectedMicroinverterId !== singleId) {
          cfg.selectedMicroinverterId = singleId;
        }
        if (miSelSync.querySelector('option[value="' + singleId + '"]')) {
          miSelSync.value = singleId;
        }
      }
    }
  }

  const items = [];

  // Inversores de Red
  const needsStringInverter = usePerFaldon ? (pfBreak.stringPanelsCount > 0) : (topo !== 'microinverter');
  if (needsStringInverter) {
    const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count) || 1;
    const invId = cfg.selectedInverterId || (catalog.inverters && catalog.inverters[0] ? catalog.inverters[0].id : null);
    const invSpec = (catalog.inverters && catalog.inverters.find(i => i.id === invId))
      || (cfg.lastVirtualInverter && cfg.lastVirtualInverter.id === invId ? cfg.lastVirtualInverter : null)
      || (catalog.inverters ? catalog.inverters[0] : { brand: 'Inversor', model: 'String', kw: 10 });

    let roofDesc = 'Todos los faldones';
    if (usePerFaldon && pfBreak.stringRoofLabels.length > 0) {
      roofDesc = 'Faldones String (' + pfBreak.stringRoofLabels.join(', ') + ') · ' + pfBreak.stringKwp.toFixed(1) + ' kWp';
    } else if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
      const validRoofs = WP.polylines.filter(p => p && p.points && p.points.length >= 3);
      if (validRoofs.length > 1) {
        roofDesc = validRoofs.length + ' Faldones (' + (validRoofs.map((r, i) => 'F' + (i + 1)).join(', ')) + ')';
      } else if (validRoofs.length === 1) {
        roofDesc = 'Faldón 1 (' + (validRoofs[0].name || 'Cubierta') + ')';
      }
    }

    items.push({
      type: 'inverter',
      icon: 'zap',
      badge: (invCount > 1 ? invCount + 'x INVERSORES' : '1x INVERSOR STRING') + (pfBreak.isHybridMixed ? ' · HÍBRIDO' : ''),
      title: (invSpec.brand || 'Tier-1') + ' ' + (invSpec.model || 'Inversor'),
      specs: (invCount * (invSpec.kw || 10.0)).toFixed(1) + ' kW AC total · ' + ((invSpec.mppt || 2) * invCount) + ' MPPTs · ' + (invSpec.type || 'Trifásico/Monofásico'),
      tag: roofDesc,
      tagColor: '#38BDF8',
      price: invCount * (invSpec.price || 1200)
    });
  }

  // Optimizadores DC/DC (agrupados por modelo si hay configuración multi-faldón)
  if (usePerFaldon) {
    pfBreak.optimizersByModel.forEach(optAgg => {
      items.push({
        type: 'optimizer',
        icon: 'settings',
        badge: optAgg.count + 'x OPTIMIZADORES',
        title: optAgg.fullName,
        specs: 'Electrónica DC/DC asignada a ' + optAgg.roofs.join(', ') + ' (' + optAgg.unitPrice + ' €/ud)',
        tag: 'Faldones ' + optAgg.roofs.join(', '),
        tagColor: '#F59E0B',
        price: optAgg.totalCost
      });
    });
    pfBreak.microsByModel.forEach(miAgg => {
      items.push({
        type: 'microinverter',
        icon: 'cpu',
        badge: miAgg.count + 'x MICROINVERSORES AC',
        title: miAgg.fullName,
        specs: miAgg.acKw.toFixed(2) + ' kW AC · Conversión directa en tejado (' + miAgg.unitPrice + ' €/ud)',
        tag: 'Faldones ' + miAgg.roofs.join(', ') + ' (Acoplamiento AC)',
        tagColor: '#10B981',
        price: miAgg.totalCost
      });
    });
  } else {
    if (topo === 'optimizer') {
      const panelsTotal = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.panelsTotal)
        || (Array.isArray(window.allRenderedPanels) ? window.allRenderedPanels.filter(p => p && !p.deleted).length : 18);
      let realOptCount = 0;
      if (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) {
        window.allRenderedPanels.forEach(p => {
          if (!p || p.deleted) return;
          if (p.hasMLPE || p.hasOptimizer || (typeof p.annualLossPct === 'number' && p.annualLossPct >= 8.0)) realOptCount++;
        });
      }
      const isFullMLPE = (cfg && cfg.optimizerCoverage === 'full');
      const finalCount = isFullMLPE ? panelsTotal : realOptCount;
      const optId = cfg.selectedOptimizerId || 'mlpe_tigo_ts4';
      const optSpec = (catalog.microinverters && catalog.microinverters.find(m => m.id === optId))
        || { brand: 'Tigo Energy', model: 'Optimizador TS4-A-O', price: 65 };
      if (finalCount > 0) {
        const isSelective = finalCount < panelsTotal;
        items.push({
          type: 'optimizer',
          icon: 'settings',
          badge: finalCount + 'x OPTIMIZADORES',
          title: (optSpec.brand || 'MLPE') + ' ' + (optSpec.model || 'Optimizador DC'),
          specs: isSelective ? 'Electrónica DC/DC selectiva en paneles con sombra >8%' : 'Electrónica DC/DC en cada módulo solar (Cobertura 100%)',
          tag: isSelective ? `${finalCount}/${panelsTotal} paneles (${Math.round((finalCount / panelsTotal) * 100)}% selectivo)` : '1 por módulo solar (' + panelsTotal + ' uds)',
          tagColor: '#F59E0B',
          price: finalCount * (optSpec.price || 65)
        });
      }
    }
    if (topo === 'microinverter') {
      const miCount = (cfg.autoSizing && cfg.autoSizing.microinverters && cfg.autoSizing.microinverters.count) || 1;
      const miId = cfg.selectedMicroinverterId || (catalog.microinverters && catalog.microinverters[0] ? catalog.microinverters[0].id : null);
      const miSpec = (catalog.microinverters && catalog.microinverters.find(m => m.id === miId))
        || (catalog.microinverters ? catalog.microinverters[0] : { brand: 'Enphase / Hoymiles', model: 'Microinversor', kw: 0.8 });
      items.push({
        type: 'microinverter',
        icon: 'cpu',
        badge: miCount + 'x MICROINVERSORES',
        title: (miSpec.brand || 'MLPE') + ' ' + (miSpec.model || 'Microinversor'),
        specs: (miCount * (miSpec.kw || 0.8)).toFixed(1) + ' kW AC total · Conversión directa en tejado',
        tag: 'Seguimiento MPPT distribuido',
        tagColor: '#10B981',
        price: miCount * (miSpec.price || 175)
      });
    }
  }

  // Baterías / Acumulación
  const batCount = (cfg.autoSizing && cfg.autoSizing.batteries && cfg.autoSizing.batteries.count) || 0;
  const batId = cfg.selectedBatteryId;
  if (batId && batId !== 'bat_none' && batCount > 0) {
    const batSpec = catalog.batteries && catalog.batteries.find(b => b.id === batId);
    if (batSpec && batSpec.kwh > 0) {
      items.push({
        type: 'battery',
        icon: 'battery-charging',
        badge: batCount + 'x MÓDULOS BATERÍA',
        title: (batSpec.brand || 'Batería') + ' ' + (batSpec.model || 'LFP'),
        specs: (batCount * batSpec.kwh).toFixed(1) + ' kWh acumulación útil · ' + (batSpec.type || 'LFP'),
        tag: 'Acoplada en DC / Bus Híbrido',
        tagColor: '#34D399',
        price: batCount * (batSpec.price || 2400)
      });
    }
  }

  // Cuadros de Protección AC y DC (REBT ITC-BT-40)
  items.push({
    type: 'protection',
    icon: 'shield',
    badge: 'CUADRO PROTECCIÓN AC/DC',
    title: 'Sobretensiones Transitorias & Permanentes',
    specs: 'IGA + Diferencial Clase A Inmunizado + Descargador Tipo II (REBT ITC-BT-40/23)',
    tag: 'Protección general de evacuación',
    tagColor: '#E2E8F0',
    price: 380
  });

  if (countBadge) {
    countBadge.textContent = items.length + ' ' + (items.length === 1 ? 'Dispositivo' : 'Dispositivos');
  }

  rackContainer.innerHTML = items.map(item => `
    <div style="background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.08);border-left:3px solid ${item.tagColor};border-radius:4px;padding:6px 8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">
        <span style="font-size:9px;font-weight:600;color:${item.tagColor};letter-spacing:0.4px;">
          ${item.badge}
        </span>
        <span style="font-size:9.5px;font-weight:600;color:#F8FAFC;">
          ${item.price.toLocaleString('es-ES')} €
        </span>
      </div>
      <div style="font-size:10.5px;font-weight:600;color:#F1F5F9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${item.title}
      </div>
      <div style="font-size:9.5px;color:#94A3B8;margin-top:2px;line-height:1.25;">
        ${item.specs}
      </div>
      <div style="margin-top:3px;display:flex;justify-content:space-between;align-items:center;font-size:9px;">
        <span style="color:#CBD5E1;background:rgba(255,255,255,0.06);padding:1px 4px;border-radius:3px;">
          📍 ${item.tag}
        </span>
        <span style="color:#10B981;font-weight:600;">
          ✓ En servicio
        </span>
      </div>
    </div>
  `).join('');

  if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }

  // Sincronizar el componente multi-faldón contextual (Fase 1 y Fase 4)
  if (typeof wpRenderStep4RoofScopeUI === 'function') {
    wpRenderStep4RoofScopeUI();
  }
  if (typeof wpRenderStep4SingleLineDiagramUI === 'function') {
    wpRenderStep4SingleLineDiagramUI();
  }
}
window.wpRenderElectronicsRackUI = wpRenderElectronicsRackUI;

// ══════════════════════════════════════════════════════════════════════════
// ARQUITECTURA MULTI-FALDÓN EN FASE 4: SCOPE BAR & MAPEO HETEROGÉNEO
// ══════════════════════════════════════════════════════════════════════════

/**
 * Estado interno del visor de faldón en Paso 4
 * activeScope: 'all' | 0 | 1 | 2 ... (índice del faldón)
 */
window.step4RoofScopeState = {
  activeScope: 'all'
};

/**
 * Renderiza la barra de ámbitos contextual (Scope Bar) y la matriz de mapeo por faldón.
 */
function wpRenderStep4RoofScopeUI() {
  const container = document.getElementById('step4-roof-scope-bar');
  const pillsContainer = document.getElementById('step4-roof-scope-pills');
  const countBadge = document.getElementById('step4-roof-scope-count');
  const mappingCard = document.getElementById('step4-roof-mapping-card');
  const mappingTable = document.getElementById('step4-roof-mapping-table');
  const mappingSummaryTag = document.getElementById('step4-mapping-summary-tag');

  if (!container || !pillsContainer) return;

  const polylines = (typeof WP !== 'undefined' && Array.isArray(WP.polylines))
    ? WP.polylines.filter(p => p && p.points && p.points.length >= 3)
    : [];

  // Si solo hay 0 o 1 faldón, la vista estándar global es suficiente
  if (polylines.length <= 1) {
    container.style.display = 'none';
    if (mappingCard) mappingCard.style.display = 'none';
    return;
  }

  container.style.display = 'flex';
  if (countBadge) countBadge.textContent = polylines.length + ' Faldones';
  if (mappingCard) mappingCard.style.display = 'block';
  if (mappingSummaryTag) mappingSummaryTag.textContent = polylines.length + ' Faldones Activos';

  const currentScope = window.step4RoofScopeState.activeScope;

  // Obtener datos SSOT del desglose de módulos
  const mb = (typeof window.RAModulesBreakdown !== 'undefined' && typeof window.RAModulesBreakdown.getProjectModulesBreakdown === 'function')
    ? window.RAModulesBreakdown.getProjectModulesBreakdown()
    : null;

  const roofsData = (mb && Array.isArray(mb.byRoof)) ? mb.byRoof : polylines.map((p, idx) => ({
    roofIndex: idx,
    name: p.name || ('Faldón ' + (idx + 1)),
    panelCount: (p.roofInfo && Array.isArray(p.roofInfo.panels)) ? p.roofInfo.panels.filter(x => !x.deleted).length : 0,
    moduleFullName: 'Módulo Estándar',
    wp: 450,
    kwp: 0,
    tiltDeg: p.tiltDeg || 30,
    azimuthDeg: p.azimuthDeg || 0
  }));

  // Renderizar píldoras del Scope Bar
  const isAllActive = currentScope === 'all';
  let pillsHtml = `
    <button type="button" onclick="wpSetStep4RoofScope('all')" style="flex-shrink:0;padding:4px 8px;border-radius:5px;font-size:9.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:4px;transition:all 0.15s;${isAllActive ? 'background:#38BDF8;color:#0F172A;border:1px solid #38BDF8;' : 'background:rgba(0,0,0,0.4);color:#94A3B8;border:1px solid rgba(255,255,255,0.1);'}">
      <i data-lucide="globe" class="icon-sm"></i> TODA LA INSTALACIÓN
    </button>
  `;

  roofsData.forEach((r, idx) => {
    const isAct = currentScope === idx;
    const nPanels = r.panelCount || 0;
    const kwp = r.kwp ? r.kwp.toFixed(1) : ((nPanels * (r.wp || 450)) / 1000).toFixed(1);
    const label = `F${idx + 1}`;

    pillsHtml += `
      <button type="button" onclick="wpSetStep4RoofScope(${idx})" style="flex-shrink:0;padding:4px 8px;border-radius:5px;font-size:9.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:4px;transition:all 0.15s;${isAct ? 'background:#F59E0B;color:#0F172A;border:1px solid #F59E0B;' : 'background:rgba(0,0,0,0.4);color:#CBD5E1;border:1px solid rgba(255,255,255,0.1);'}">
        <span>🏠 ${label}:</span>
        <span style="font-weight:600;opacity:0.9;">${nPanels} mod (${kwp} kWp)</span>
      </button>
    `;
  });

  pillsContainer.innerHTML = pillsHtml;

  // Renderizar Matriz de Mapeo por Faldón
  if (mappingTable) {
    const cfg = window.solarProjectConfig || {};
    const globalTopo = cfg.selectedTopology || 'inverter';
    const _pfAll = (typeof window.wpGetPerFaldonElectronicsBreakdown === 'function') ? window.wpGetPerFaldonElectronicsBreakdown() : null;

    mappingTable.innerHTML = roofsData.map((r, idx) => {
      const isHighlighted = (currentScope === 'all' || currentScope === idx);
      const borderClr = isHighlighted ? (currentScope === idx ? '#F59E0B' : 'rgba(255,255,255,0.12)') : 'rgba(255,255,255,0.04)';
      const opacity = isHighlighted ? '1' : '0.45';
      const poly = polylines[idx];

      // Determinar electrónica asignada al faldón
      const topo = (poly && poly.assignedTopology) ? poly.assignedTopology : globalTopo;
      let topoBadge = '⚡ Inversor String';
      let topoColor = '#38BDF8';
      let mpptDesc = `MPPT ${idx + 1} (String independiente)`;

      const nPanels = r.panelCount || 0;

      // Calcular paneles específicos de este faldón con optimizador / MLPE
      let faldonOptCount = 0;
      let shadedPanelsInRoof = 0;
      if (Array.isArray(window.allRenderedPanels)) {
        window.allRenderedPanels.forEach(p => {
          if (!p || p.deleted) return;
          const pPoly = (typeof p.polyIdx === 'number') ? p.polyIdx : ((typeof p.roofIndex === 'number') ? p.roofIndex : -1);
          if (pPoly === idx) {
            const isShaded = p.isShaded || (typeof p.annualLossPct === 'number' && p.annualLossPct >= 8.0);
            if (isShaded) shadedPanelsInRoof++;
            // En topología optimizador: selectivo por defecto (solo si requiere MLPE o tiene sombra > 8%)
            if (p.hasMLPE || p.hasOptimizer || (p.annualLossPct >= 8.0)) {
              faldonOptCount++;
            }
          }
        });
      }

      // Respetar prioridad de cobertura del faldón sobre la global (Selectivo en faldón prevalece sobre 100% global)
      const effRoofCov = (poly && poly.optimizerCoverage) ? poly.optimizerCoverage : ((window.solarProjectConfig && window.solarProjectConfig.optimizerCoverage) || 'selective');
      const isFullRoofMLPE = (effRoofCov === 'full');
      if (topo === 'optimizer' && isFullRoofMLPE && nPanels > 0) {
        faldonOptCount = nPanels;
      }

      const _pfRoof = (_pfAll && Array.isArray(_pfAll.byRoof)) ? _pfAll.byRoof.find(x => x.roofIndex === idx) : null;
      const _optModelLabel = (_pfRoof && _pfRoof.optimizerSpec)
        ? (((_pfRoof.optimizerSpec.brand || '') + ' ' + (_pfRoof.optimizerSpec.model || '')).trim())
        : 'Optimizadores DC';

      let optimizerDetailBadge = '';
      if (topo === 'optimizer') {
        if (faldonOptCount > 0) {
          topoBadge = '⚙️ ' + _optModelLabel;
          topoColor = '#F59E0B';
          const isSelective = faldonOptCount < nPanels;
          const optPercent = nPanels > 0 ? Math.round((faldonOptCount / nPanels) * 100) : 0;
          mpptDesc = isSelective
            ? `MPPT ${idx + 1} · MLPE Selectivo (${faldonOptCount}/${nPanels} mods · ${optPercent}%)`
            : `MPPT ${idx + 1} · Cobertura Total MLPE (${faldonOptCount} optimizadores)`;
          
          optimizerDetailBadge = `
            <div style="margin-top:4px;padding:3px 6px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:4px;display:flex;align-items:center;justify-content:space-between;font-size:8.5px;gap:6px;">
              <span style="color:#FBBF24;font-weight:600;display:flex;align-items:center;gap:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <i data-lucide="settings" class="icon-sm"></i> ${faldonOptCount}× ${_optModelLabel}
              </span>
              <span style="color:#CBD5E1;background:rgba(0,0,0,0.4);padding:1px 4px;border-radius:3px;flex-shrink:0;">
                ${isSelective ? `${faldonOptCount} en sombra · ${nPanels - faldonOptCount} string limpio` : '100% faldón protegido'}
              </span>
            </div>
          `;
        } else {
          // Faldón sin sombras en proyecto con topología optimizadores: va a String Directo sin encarecer
          topoBadge = '⚡ Inversor String (Limpio)';
          topoColor = '#38BDF8';
          mpptDesc = `MPPT ${idx + 1} (Directo sin MLPE · 0 sombras)`;
          optimizerDetailBadge = `
            <div style="margin-top:4px;padding:3px 6px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);border-radius:4px;display:flex;align-items:center;justify-content:space-between;font-size:8.5px;">
              <span style="color:#34D399;font-weight:600;display:flex;align-items:center;gap:3px;">
                <i data-lucide="check" class="icon-sm"></i> 0 Optimizadores (Faldón sin sombras)
              </span>
              <span style="color:#94A3B8;">
                ${nPanels} módulos a string directo
              </span>
            </div>
          `;
        }
      } else if (topo === 'microinverter') {
        const _miLabel = (_pfRoof && _pfRoof.microSpec)
          ? (((_pfRoof.microSpec.brand || '') + ' ' + (_pfRoof.microSpec.model || '')).trim())
          : 'Microinversores AC';
        const _miCnt = (_pfRoof && _pfRoof.microCount > 0) ? _pfRoof.microCount : Math.ceil(nPanels / 2);
        topoBadge = '🖲️ ' + _miLabel;
        topoColor = '#10B981';
        mpptDesc = 'MPPT distribuido por panel (conversión AC)';
        optimizerDetailBadge = `
          <div style="margin-top:4px;padding:3px 6px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);border-radius:4px;display:flex;align-items:center;justify-content:space-between;font-size:8.5px;gap:6px;">
            <span style="color:#34D399;font-weight:600;display:flex;align-items:center;gap:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              <i data-lucide="cpu" class="icon-sm"></i> ${_miCnt}× ${_miLabel}
            </span>
            <span style="color:#CBD5E1;background:rgba(0,0,0,0.4);padding:1px 4px;border-radius:3px;flex-shrink:0;">
              100% faldón desacoplado
            </span>
          </div>
        `;
      } else {
        // Inversor String puro
        optimizerDetailBadge = `
          <div style="margin-top:4px;padding:3px 6px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.2);border-radius:4px;display:flex;align-items:center;justify-content:space-between;font-size:8.5px;">
            <span style="color:#38BDF8;font-weight:600;display:flex;align-items:center;gap:3px;">
              <i data-lucide="zap" class="icon-sm"></i> Sin MLPE en faldón
            </span>
            <span style="color:#94A3B8;">
              ${shadedPanelsInRoof > 0 ? `⚠️ ${shadedPanelsInRoof} con sombra` : '✓ Libre de sombras'}
            </span>
          </div>
        `;
      }

      const modName = r.moduleFullName || (r.moduleBrand ? `${r.moduleBrand} ${r.moduleModel}` : 'Módulo Solar');
      const kwp = r.kwp ? r.kwp.toFixed(2) : (((r.panelCount || 0) * (r.wp || 450)) / 1000).toFixed(2);

      // Telemetría de cableado por faldón estimada
      const estDcL = Math.round(10 + (idx * 3.5)); // Longitud estimada homerun al faldón
      const estJumpers = Math.max(0, nPanels - 1);

      return `
        <div style="background:rgba(0,0,0,0.3);border:1px solid ${borderClr};border-left:3px solid ${topoColor};border-radius:5px;padding:6px 8px;opacity:${opacity};transition:all 0.2s;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
            <div style="display:flex;align-items:center;gap:5px;">
              <span style="font-size:10px;font-weight:600;color:#F8FAFC;">
                🏠 F${idx + 1}: ${r.name || ('Faldón ' + (idx + 1))}
              </span>
              <span style="font-size:8.5px;color:#94A3B8;background:rgba(255,255,255,0.06);padding:1px 4px;border-radius:3px;">
                ${r.tiltDeg || 30}° / az ${r.azimuthDeg || 0}°
              </span>
            </div>
            <div style="display:flex;gap:3px;align-items:center;">
              <button type="button" onclick="wpOpenRoofOverrideModal(${idx})" class="doc-mini-btn" style="padding:1px 5px;font-size:9px;color:#FBBF24;border-color:rgba(245,158,11,0.3);background:rgba(245,158,11,0.1);" title="Ajustar módulo y electrónica de este faldón">
                <i data-lucide="sliders" class="icon-sm"></i> Ajustar
              </button>
              <button type="button" onclick="wpFocusRoofIn3D(${idx})" class="doc-mini-btn" style="padding:1px 5px;font-size:9px;color:#38BDF8;border-color:rgba(56,189,248,0.3);background:rgba(56,189,248,0.1);" title="Centrar cámara 3D en este faldón">
                <i data-lucide="crosshair" class="icon-sm"></i> Ver 3D
              </button>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9.5px;margin-top:4px;line-height:1.25;">
            <div style="background:rgba(255,255,255,0.03);padding:4px 6px;border-radius:4px;">
              <span style="color:#94A3B8;display:block;font-size:8.5px;text-transform:uppercase;">Placa Fotovoltaica:</span>
              <b style="color:#E2E8F0;">${modName}</b>
              <div style="color:#FBBF24;font-size:9px;font-weight:600;margin-top:1px;">
                ${nPanels} uds · ${kwp} kWp (${r.wp || 450} Wp/ud)
              </div>
            </div>

            <div style="background:rgba(255,255,255,0.03);padding:4px 6px;border-radius:4px;">
              <span style="color:#94A3B8;display:block;font-size:8.5px;text-transform:uppercase;">Electrónica & MPPT:</span>
              <b style="color:${topoColor};">${topoBadge}</b>
              <div style="color:#CBD5E1;font-size:9px;margin-top:1px;">
                ${mpptDesc}
              </div>
            </div>
          </div>

          <!-- DETALLE ESPECÍFICO DE UBICACIÓN Y CONTEO DE OPTIMIZADORES -->
          ${optimizerDetailBadge}

          <!-- FILA ENRIQUECIDA FASE 2: CONEXIONADO ELÉCTRICO, CABLES & CONECTORES DEL FALDÓN -->
          <div style="margin-top:5px;padding-top:4px;border-top:1px dashed rgba(255,255,255,0.07);display:flex;justify-content:space-between;align-items:center;font-size:8.5px;color:#94A3B8;">
            <span style="display:flex;align-items:center;gap:3px;">
              <i data-lucide="git-commit" class="icon-sm" style="color:#38BDF8;"></i> Tirada Homerun DC: <b style="color:#E2E8F0;">~${estDcL} m (ZZ-F 6mm²)</b>
            </span>
            <span style="display:flex;align-items:center;gap:3px;">
              <i data-lucide="link" class="icon-sm" style="color:#F59E0B;"></i> Puentes: <b style="color:#E2E8F0;">${estJumpers} uds</b>
            </span>
            <span style="display:flex;align-items:center;gap:3px;color:#10B981;font-weight:600;">
              <i data-lucide="check" class="icon-sm"></i> Sin sombras cruzadas
            </span>
          </div>
        </div>
      `;
    }).join('');
  }

  if (typeof window.lucide !== 'undefined' && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
  if (typeof wpSyncStep4ContextualMlpeBox === 'function') {
    wpSyncStep4ContextualMlpeBox();
  }
}
window.wpRenderStep4RoofScopeUI = wpRenderStep4RoofScopeUI;

/**
 * Sincroniza la caja de Microinversor / Optimizador de Fase 4 con el ámbito activo:
 * - 'all' con electrónicas heterogéneas: muestra resumen consolidado sin contador único ambiguo.
 * - Faldón concreto (0, 1...): enfoca el selector en la electrónica de ese faldón.
 */
function wpSyncStep4ContextualMlpeBox() {
  const row = document.getElementById('step3-row-microinverter');
  const lbl = document.getElementById('step3-label-microinverter');
  const ctrlWrap = document.getElementById('step3-microinverter-controls-wrap');
  const ctrlQty = document.getElementById('step3-ctrl-microinverters');
  const sel = document.getElementById('step3-sel-microinverter');
  const explain = document.getElementById('step3-explain-microinverters');
  const mixedBox = document.getElementById('step3-microinverter-mixed-summary');
  if (!row || !ctrlWrap || !mixedBox) return;

  const activeScope = (window.step4RoofScopeState && window.step4RoofScopeState.activeScope !== undefined)
    ? window.step4RoofScopeState.activeScope
    : 'all';
  const pfBreak = (typeof wpGetPerFaldonElectronicsBreakdown === 'function')
    ? wpGetPerFaldonElectronicsBreakdown()
    : null;

  const fichaBtn = row.querySelector('button[onclick*="step3EditCurrentEquipment"]');
  const _escMlpe = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  if (!pfBreak || !Array.isArray(pfBreak.byRoof) || pfBreak.byRoof.length <= 1) {
    if (lbl) lbl.innerHTML = '<i data-lucide="cpu" class="icon-sm"></i> Microinversor / Optimizador:';
    ctrlWrap.style.display = 'flex';
    if (fichaBtn) fichaBtn.style.display = '';
    mixedBox.style.display = 'none';
    if (explain) explain.style.display = 'block';
    return;
  }

  const isMixed = Boolean(
    pfBreak.isHybridMixed ||
    (pfBreak.microsByModel && pfBreak.microsByModel.length > 1) ||
    (pfBreak.optimizersByModel && pfBreak.optimizersByModel.length > 1)
  );

  if (activeScope === 'all') {
    if (isMixed) {
      row.style.display = 'block';
      if (lbl) lbl.innerHTML = '<i data-lucide="cpu" class="icon-sm"></i> Electrónica MLPE (Resumen Mixto):';
      ctrlWrap.style.display = 'none';
      if (fichaBtn) fichaBtn.style.display = 'none';
      if (explain) explain.style.display = 'none';
      const parts = [];
      (pfBreak.microsByModel || []).forEach(m => {
        parts.push('<b style="color:#10b981;">' + m.count + '×</b> ' + _escMlpe((m.brand ? m.brand + ' ' : '') + (m.model || 'Microinversor')));
      });
      (pfBreak.optimizersByModel || []).forEach(o => {
        parts.push('<b style="color:#F59E0B;">' + o.count + '×</b> ' + _escMlpe((o.brand ? o.brand + ' ' : '') + (o.model || 'Optimizador')));
      });
      if (pfBreak.stringPanelsCount > 0 && (!pfBreak.optimizersByModel || pfBreak.optimizersByModel.length === 0)) {
        parts.push('<b style="color:#38BDF8;">' + pfBreak.stringPanelsCount + ' placas</b> en String puro');
      }
      mixedBox.innerHTML =
        '<div>' + (parts.length ? parts.join(' &nbsp;+&nbsp; ') : 'Configuración mixta por faldón') + '</div>' +
        '<div style="font-size:9px;color:#94A3B8;margin-top:3px;">Selecciona <b>F1, F2…</b> arriba para editar un faldón concreto.</div>';
      mixedBox.style.display = 'block';
    } else {
      if (lbl) lbl.innerHTML = '<i data-lucide="cpu" class="icon-sm"></i> Microinversor / Optimizador:';
      ctrlWrap.style.display = 'flex';
      if (fichaBtn) fichaBtn.style.display = '';
      mixedBox.style.display = 'none';
      if (explain) explain.style.display = 'block';
    }
    return;
  }

  // Ámbito de faldón concreto (0, 1, ...)
  const roofItem = pfBreak.byRoof.find(r => r.roofIndex === activeScope);
  if (!roofItem) return;

  if (roofItem.effectiveTopo === 'inverter') {
    row.style.display = 'block';
    if (lbl) lbl.innerHTML = '<i data-lucide="cpu" class="icon-sm"></i> F' + (activeScope + 1) + ' · Electrónica:';
    ctrlWrap.style.display = 'none';
    if (fichaBtn) fichaBtn.style.display = 'none';
    if (explain) explain.style.display = 'none';
    mixedBox.innerHTML =
      '<span style="color:#38BDF8;font-weight:600;">Inversor String puro</span> (' + roofItem.panelCount + ' placas sin MLPE). ' +
      '<button type="button" onclick="wpOpenRoofOverrideModal(' + activeScope + ')" class="doc-mini-btn" style="margin-left:6px;padding:1px 6px;font-size:9px;">Cambiar</button>';
    mixedBox.style.display = 'block';
    return;
  }

  row.style.display = 'block';
  const isMicro = (roofItem.effectiveTopo === 'microinverter');
  if (lbl) lbl.innerHTML = '<i data-lucide="cpu" class="icon-sm"></i> F' + (activeScope + 1) + ' · ' + (isMicro ? 'Microinversor:' : 'Optimizador:');
  ctrlWrap.style.display = 'flex';
  if (fichaBtn) fichaBtn.style.display = '';
  if (ctrlQty) ctrlQty.style.display = 'none';
  mixedBox.style.display = 'none';
  const targetSpec = isMicro ? roofItem.microSpec : roofItem.optimizerSpec;
  if (sel && targetSpec && targetSpec.id) {
    let hasOpt = Array.from(sel.options).some(o => o.value === targetSpec.id);
    if (!hasOpt && typeof window.equipmentCatalog !== 'undefined' && Array.isArray(window.equipmentCatalog.microinverters)) {
      const pool = window.equipmentCatalog.microinverters.filter(m => {
        if (!m) return false;
        const isOpt = (m.type && m.type.toLowerCase().includes('optimizador')) || (m.model && m.model.toLowerCase().includes('optimi'));
        return isMicro ? !isOpt : isOpt;
      });
      if (pool.length > 0) {
        sel.innerHTML = pool.map(m => '<option value="' + _escMlpe(m.id) + '">' + _escMlpe((m.brand ? m.brand + ' · ' : '') + (m.model || m.id)) + '</option>').join('');
        hasOpt = Array.from(sel.options).some(o => o.value === targetSpec.id);
      }
    }
    if (hasOpt) sel.value = targetSpec.id;
  }
  if (explain) {
    explain.style.display = 'block';
    const qty = isMicro ? roofItem.microCount : roofItem.optimizerCount;
    explain.innerHTML = '<i data-lucide="zap" class="icon-sm"></i> <b>F' + (activeScope + 1) + ':</b> ' + qty + ' uds para ' + roofItem.panelCount + ' placas.';
  }
}
window.wpSyncStep4ContextualMlpeBox = wpSyncStep4ContextualMlpeBox;

/**
 * Cambia el ámbito activo de visualización en Paso 4
 * @param {'all' | number} scope 
 */
function wpSetStep4RoofScope(scope) {
  window.step4RoofScopeState.activeScope = scope;
  wpRenderStep4RoofScopeUI();
  wpRenderStep4SingleLineDiagramUI();

  // Actualizar semáforo paramétrico para el faldón o global
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }

  // Si se selecciona un faldón concreto, sincronizar cámara y selección 3D
  if (typeof scope === 'number') {
    wpFocusRoofIn3D(scope);
  }
}
window.wpSetStep4RoofScope = wpSetStep4RoofScope;

/**
 * Centra la cámara del visor 3D y resalta el faldón seleccionado
 * @param {number} polyIdx 
 */
function wpFocusRoofIn3D(polyIdx) {
  if (typeof window.ProjectHierarchy !== 'undefined' && typeof window.ProjectHierarchy.selectPolyline === 'function') {
    window.ProjectHierarchy.selectPolyline(polyIdx, true);
  } else if (typeof window.wpSelectPolyline === 'function') {
    window.wpSelectPolyline(polyIdx);
  }

  // Resaltado visual en el visor 3D para módulos con MLPE / optimizador en este faldón
  try {
    if (Array.isArray(window.allRenderedPanels) && typeof window.cesiumViewer !== 'undefined' && window.cesiumViewer) {
      window.allRenderedPanels.forEach(p => {
        if (!p || p.deleted) return;
        const pPoly = (typeof p.polyIdx === 'number') ? p.polyIdx : ((typeof p.roofIndex === 'number') ? p.roofIndex : -1);
        if (pPoly === polyIdx && (p.hasMLPE || p.hasOptimizer || p.isShaded)) {
          if (p.entity && p.entity.polygon && p.entity.polygon.material) {
            const originalMat = p.entity.polygon.material;
            p.entity.polygon.material = Cesium.Color.fromCssColorString('#F59E0B').withAlpha(0.9);
            setTimeout(() => {
              try { if (p.entity && p.entity.polygon) p.entity.polygon.material = originalMat; } catch(e) {}
            }, 1800);
          }
        }
      });
    }
  } catch (err) {}
}
window.wpFocusRoofIn3D = wpFocusRoofIn3D;

// ══════════════════════════════════════════════════════════════════════════
// FASE 4: ESQUEMA UNIFILAR INTERACTIVO EN MINIATURA (SINGLE LINE FLOW SVG)
// ══════════════════════════════════════════════════════════════════════════

/**
 * Renderiza el esquema unifilar SVG dinámico en la Fase 4
 */
function wpRenderStep4SingleLineDiagramUI() {
  const container = document.getElementById('step4-single-line-diagram-card');
  const svgWrapper = document.getElementById('step4-single-line-diagram-svg');
  if (!container || !svgWrapper) return;

  const polylines = (typeof WP !== 'undefined' && Array.isArray(WP.polylines))
    ? WP.polylines.filter(p => p && p.points && p.points.length >= 3)
    : [];

  if (polylines.length === 0) {
    container.style.display = 'none';
    if (typeof window !== 'undefined' && window.RAMPPTMatrix && typeof window.RAMPPTMatrix.scheduleRender === 'function') {
      window.RAMPPTMatrix.scheduleRender();
    }
    return;
  }

  container.style.display = 'block';

  const cfg = window.solarProjectConfig || {};
  const topo = cfg.selectedTopology || 'inverter';
  const catalog = (typeof window.equipmentCatalog !== 'undefined') ? window.equipmentCatalog : null;
  const invSpec = (catalog && catalog.inverters && catalog.inverters.find(i => i.id === cfg.selectedInverterId)) || { kw: 5, brand: 'Inversor' };

  // Cantidad real de inversores dimensionados o seleccionados
  const invCount = Math.max(1, (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count) || cfg.inverterCount || 1);

  const activeWinds = (typeof window !== 'undefined' && Array.isArray(window.windTurbines))
    ? window.windTurbines.filter(t => t && (!t.operationalState || t.operationalState.enabled !== false))
    : [];
  const windExtraH = activeWinds.length > 0 ? 42 : 0;

  const numRoofs = polylines.length;
  // Calculamos altura dinámica en base al elemento que requiera más espacio vertical
  const svgHeight = Math.max(140, Math.max(numRoofs, invCount) * 36 + 25) + windExtraH;
  const svgWidth = 340;

  // Calculamos posiciones de los inversores
  const invWidth = 60;
  const invHeight = 28;
  const invX = 165;
  const invSpacing = Math.min(42, (svgHeight - 30) / Math.max(1, invCount));
  const invStartY = (svgHeight - ((invCount - 1) * invSpacing + invHeight)) / 2;

  const inverters = [];
  for (let i = 0; i < invCount; i++) {
    const iy = invStartY + (i * invSpacing);
    inverters.push({
      idx: i,
      x: invX,
      y: iy,
      midY: iy + (invHeight / 2),
      kw: invSpec.kw || 5,
      brand: invSpec.brand || 'INV'
    });
  }

  // Identificamos faldones activos y los distribuimos balanceadamente entre inversores
  const activeRoofs = [];
  polylines.forEach((p, idx) => {
    const nP = (p.roofInfo && Array.isArray(p.roofInfo.panels)) ? p.roofInfo.panels.filter(x => !x.deleted).length : 0;
    if (nP > 0) activeRoofs.push(idx);
  });

  let faldonNodes = '';
  let linePaths = '';

  const isManualMppt = !!(cfg.mpptManualConfig && cfg.mpptManualConfig.locked && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0);
  const mpptPerInv = Math.max(1, (invSpec && invSpec.mppt) || (cfg.calculatedLimits && cfg.calculatedLimits.inverter && cfg.calculatedLimits.inverter.mppt) || 2);
  const roofToInvs = new Map();
  const invStats = inverters.map(() => ({ mods: 0, strings: new Set() }));

  if (isManualMppt) {
    window.allRenderedPanels.forEach(pan => {
      if (!pan || pan.isGhost || pan.deleted || pan.disabled) return;
      const mId = Math.max(1, Number(pan.mpptId) || 1);
      const invIdx = Math.min(invCount - 1, Math.floor((mId - 1) / mpptPerInv));
      const pIdx = (pan.polyIdx != null) ? pan.polyIdx : 0;
      if (!roofToInvs.has(pIdx)) roofToInvs.set(pIdx, new Set());
      roofToInvs.get(pIdx).add(invIdx);
      invStats[invIdx].mods++;
      if (pan.stringName) invStats[invIdx].strings.add(pan.stringName);
    });
  }

  const roofSpacing = (svgHeight - 20) / Math.max(1, numRoofs);
  const roofStartY = 16;

  polylines.forEach((p, idx) => {
    const y = roofStartY + (idx * roofSpacing);
    const nP = (p.roofInfo && Array.isArray(p.roofInfo.panels)) ? p.roofInfo.panels.filter(x => !x.deleted).length : 0;
    const isSel = (window.step4RoofScopeState && window.step4RoofScopeState.activeScope === idx);
    const hasPanels = nP > 0;

    const fillRect = isSel ? '#F59E0B' : (hasPanels ? '#1E293B' : '#0F172A');
    const strokeRect = isSel ? '#FBBF24' : (hasPanels ? '#475569' : '#334155');
    const textColor = isSel ? '#0F172A' : (hasPanels ? '#F1F5F9' : '#64748B');
    const opacity = hasPanels ? '1' : '0.45';

    faldonNodes += `
      <g style="cursor:pointer;opacity:${opacity};" onclick="wpSetStep4RoofScope(${idx})">
        <rect x="10" y="${y - 10}" width="75" height="20" rx="4" fill="${fillRect}" stroke="${strokeRect}" stroke-width="1.2"/>
        <text x="47" y="${y + 3}" fill="${textColor}" font-size="8.5" font-weight="900" text-anchor="middle">F${idx + 1} (${nP}p)</text>
      </g>
    `;

    // Conexión DC del faldón: usar mapa manual real si el diseñador fijó MPPTs, o distribución automática
    if (hasPanels) {
      const manualInvSet = isManualMppt ? roofToInvs.get(idx) : null;
      if (manualInvSet && manualInvSet.size > 0) {
        manualInvSet.forEach(invIdx => {
          const targetInv = inverters[invIdx] || inverters[0];
          const targetY = targetInv.midY;
          linePaths += `
            <path d="M 85 ${y} C 120 ${y}, 130 ${targetY}, ${invX} ${targetY}" fill="none" stroke="${isSel ? '#F59E0B' : '#38BDF8'}" stroke-width="1.5" stroke-dasharray="${isSel ? 'none' : '3,2'}"/>
          `;
        });
      } else {
        const activeIdx = activeRoofs.indexOf(idx);
        // Si la instalación tiene más inversores que faldones activos (ej. 1 faldón grande y 2+ inversores),
        // repartir las conexiones y cadenas proporcionalmente entre todos los inversores.
        if (activeRoofs.length < invCount) {
          inverters.forEach((invObj) => {
            const targetY = invObj.midY;
            linePaths += `
              <path d="M 85 ${y} C 120 ${y}, 130 ${targetY}, ${invX} ${targetY}" fill="none" stroke="${isSel ? '#F59E0B' : '#38BDF8'}" stroke-width="1.5" stroke-dasharray="${isSel ? 'none' : '3,2'}"/>
            `;
          });
        } else {
          const targetInv = inverters[activeIdx % invCount] || inverters[0];
          const targetY = targetInv.midY;
          linePaths += `
            <path d="M 85 ${y} C 120 ${y}, 130 ${targetY}, ${invX} ${targetY}" fill="none" stroke="${isSel ? '#F59E0B' : '#38BDF8'}" stroke-width="1.5" stroke-dasharray="${isSel ? 'none' : '3,2'}"/>
          `;
        }
      }
    }
  });

  // Renderizar N inversores
  let inverterNodes = '';
  let acLinePaths = '';

  // Cuadro de Protección AC / Embarrado General
  const busX = 245;
  const busY = (svgHeight / 2) - 16;
  const gridX = 290;
  const gridY = (svgHeight / 2) - 12;

  inverters.forEach((inv, i) => {
    const invLabel = invCount > 1 ? `INV ${i + 1} (${inv.kw}k)` : `INV ${inv.kw} kW`;
    let subText = 'MPPT AUTO';
    if (isManualMppt && invStats[i]) {
      subText = `${invStats[i].mods}m · ${invStats[i].strings.size}S MAN`;
    } else if (activeRoofs.length === 1 && invCount > 1) {
      const fIdx = activeRoofs[0];
      const polyTotalP = (polylines[fIdx] && polylines[fIdx].roofInfo && Array.isArray(polylines[fIdx].roofInfo.panels))
        ? polylines[fIdx].roofInfo.panels.filter(x => !x.deleted).length
        : 0;
      if (polyTotalP > 0) {
        const baseShare = Math.floor(polyTotalP / invCount);
        const rem = polyTotalP % invCount;
        const assignedP = baseShare + (i < rem ? 1 : 0);
        subText = `${assignedP} MOD / AUTO`;
      }
    }
    inverterNodes += `
      <g>
        <rect x="${inv.x}" y="${inv.y}" width="${invWidth}" height="${invHeight}" rx="4" fill="#0F172A" stroke="#10B981" stroke-width="1.5"/>
        <text x="${inv.x + (invWidth / 2)}" y="${inv.y + 12}" fill="#34D399" font-size="7.5" font-weight="900" text-anchor="middle">${invLabel}</text>
        <text x="${inv.x + (invWidth / 2)}" y="${inv.y + 22}" fill="#94A3B8" font-size="6" font-weight="700" text-anchor="middle">${subText}</text>
      </g>
    `;

    // Líneas AC desde cada inversor hacia el Cuadro/Bus General AC
    acLinePaths += `
      <path d="M ${inv.x + invWidth} ${inv.midY} C ${inv.x + invWidth + 12} ${inv.midY}, ${busX - 8} ${busY + 16}, ${busX} ${busY + 16}" fill="none" stroke="#10B981" stroke-width="1.5"/>
    `;
  });

  // Cuadro AC / Embarrado
  const busNode = invCount > 1 ? `
    <!-- Cuadro de Protección AC / Embarrado -->
    <g>
      <rect x="${busX}" y="${busY}" width="22" height="32" rx="3" fill="#0F172A" stroke="#10B981" stroke-dasharray="2,1" stroke-width="1.2"/>
      <text x="${busX + 11}" y="${busY + 14}" fill="#34D399" font-size="6.5" font-weight="900" text-anchor="middle">CUADRO</text>
      <text x="${busX + 11}" y="${busY + 23}" fill="#94A3B8" font-size="5.5" font-weight="700" text-anchor="middle">AC GEN</text>
    </g>
    <!-- Línea del Cuadro AC a la Red -->
    <path d="M ${busX + 22} ${busY + 16} L ${gridX} ${gridY + 12}" fill="none" stroke="#10B981" stroke-width="2"/>
  ` : `
    <!-- Línea directa Inversor a Red -->
    <path d="M ${invX + invWidth} ${inverters[0].midY} L ${gridX} ${gridY + 12}" fill="none" stroke="#10B981" stroke-width="2"/>
  `;

  let windNodes = '';
  let windPaths = '';
  if (activeWinds.length > 0) {
    let wTotalKw = 0;
    let wEffV = 400;
    activeWinds.forEach((wt, idx) => {
      const cat = wt._catalog || {};
      const pKw = cat.ratedPowerW ? (cat.ratedPowerW / 1000) : (wt.ratedPowerKw || 3.0);
      wTotalKw += pKw;
      if (idx === 0) {
        wEffV = (typeof window !== 'undefined' && window.RAWindElectronicsUI && typeof window.RAWindElectronicsUI.resolveEffectiveWindVoltage === 'function')
          ? window.RAWindElectronicsUI.resolveEffectiveWindVoltage(wt, cat)
          : Number((cat.electrical && cat.electrical.outputVoltageV) || (pKw >= 8 ? 400 : 230));
      }
    });
    const wIsDc = wEffV <= 120;
    const wy = svgHeight - 20;
    const wInvY = wy - 12;
    const wKwLabel = wTotalKw >= 10 ? wTotalKw.toFixed(0) : wTotalKw.toFixed(1);

    windNodes = `
      <g>
        <rect x="10" y="${wy - 10}" width="75" height="20" rx="4" fill="#0F172A" stroke="#38BDF8" stroke-width="1.2"/>
        <text x="47" y="${wy + 3}" fill="#7DD3FC" font-size="8" font-weight="900" text-anchor="middle">💨 EOL (${wKwLabel}kW)</text>
      </g>
      <g>
        <rect x="${invX}" y="${wInvY}" width="${invWidth}" height="24" rx="4" fill="#0F172A" stroke="#38BDF8" stroke-width="1.4"/>
        <text x="${invX + (invWidth / 2)}" y="${wInvY + 10}" fill="#38BDF8" font-size="7" font-weight="900" text-anchor="middle">${wIsDc ? 'MPPT EOL' : 'INV EOL'}</text>
        <text x="${invX + (invWidth / 2)}" y="${wInvY + 19}" fill="#94A3B8" font-size="5.8" font-weight="700" text-anchor="middle">${wEffV}V · DUMP</text>
      </g>
    `;
    windPaths = `
      <path d="M 85 ${wy} L ${invX} ${wy}" fill="none" stroke="#38BDF8" stroke-width="1.4" stroke-dasharray="3,2"/>
      ${wIsDc
        ? `<path d="M ${invX + invWidth} ${wy} C ${invX + invWidth + 14} ${wy}, ${invX + invWidth + 14} ${inverters[0].midY}, ${invX + invWidth} ${inverters[0].midY}" fill="none" stroke="#10B981" stroke-width="1.5" stroke-dasharray="3,2"/>`
        : `<path d="M ${invX + invWidth} ${wy} C ${invX + invWidth + 24} ${wy}, ${gridX - 18} ${gridY + 16}, ${gridX} ${gridY + 16}" fill="none" stroke="#38BDF8" stroke-width="1.8"/>`}
    `;
  }

  const svgContent = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" style="width:100%;height:auto;display:block;">
      <!-- Líneas de interconexión DC -->
      ${linePaths}
      ${windPaths}

      <!-- Nodos de Faldones -->
      ${faldonNodes}
      ${windNodes}

      <!-- Inversores -->
      ${inverterNodes}

      <!-- Líneas AC y Cuadro General -->
      ${acLinePaths}
      ${busNode}

      ${(() => {
        const isOffGrid = (document.getElementById('doc-modalidad')?.value === 'aislada') ||
          (document.getElementById('step5-installation-modality-select')?.value === 'off_grid') ||
          (typeof window !== 'undefined' && window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getActiveConfig === 'function' && window.RAProposalStyleStudio.getActiveConfig()?.installationModality === 'off_grid');
        return `<!-- Cuadro AC & ${isOffGrid ? 'Consumos Aislados' : 'Red General'} -->
      <g>
        <rect x="${gridX}" y="${gridY}" width="42" height="24" rx="4" fill="#0F172A" stroke="${isOffGrid ? '#10B981' : '#38BDF8'}" stroke-width="1.5"/>
        <text x="${gridX + 21}" y="${gridY + 11}" fill="${isOffGrid ? '#34D399' : '#38BDF8'}" font-size="${isOffGrid ? '6.8' : '7.5'}" font-weight="900" text-anchor="middle">${isOffGrid ? 'CARGAS' : 'RED'}</text>
        <text x="${gridX + 21}" y="${gridY + 20}" fill="#94A3B8" font-size="6.5" text-anchor="middle">${isOffGrid ? 'AISLADA' : '230/400V'}</text>
      </g>`;
      })()}
    </svg>
  `;

  svgWrapper.innerHTML = svgContent;
  if (typeof window !== 'undefined' && window.RAMPPTMatrix && typeof window.RAMPPTMatrix.scheduleRender === 'function') {
    window.RAMPPTMatrix.scheduleRender();
  }
}

window.wpRenderStep4SingleLineDiagramUI = wpRenderStep4SingleLineDiagramUI;

// ══════════════════════════════════════════════════════════════════════════
// FASE 5: MODAL DE AJUSTE QUIRÚRGICO POR FALDÓN (MANUAL OVERRIDE)
// ══════════════════════════════════════════════════════════════════════════

/**
 * Abre el modal quirúrgico para personalizar el faldón seleccionado
 * @param {number} polyIdx 
 */
function wpOpenRoofOverrideModal(polyIdx) {
  if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const catalog = (typeof window.equipmentCatalog !== 'undefined') ? window.equipmentCatalog : null;
  if (!catalog) return;

  const cfg = window.solarProjectConfig || {};
  const globalTopo = cfg.selectedTopology || 'inverter';
  const currentModId = poly.moduleId || cfg.selectedModuleId || (catalog.modules[0] ? catalog.modules[0].id : '');
  const currentTopo = poly.assignedTopology || 'inherit';
  const currentCoverage = poly.optimizerCoverage || 'inherit';
  const currentOptId = poly.optimizerId || 'inherit';
  const currentMicroId = poly.microinverterId || 'inherit';

  const mlpeAll = Array.isArray(catalog.microinverters) ? catalog.microinverters : [];
  const optimizersList = mlpeAll.filter(m => m && ((m.type && m.type.toLowerCase().includes('optimizador')) || (m.model && m.model.toLowerCase().includes('optimi'))));
  const pureMicrosList = mlpeAll.filter(m => m && !(m.type && m.type.toLowerCase().includes('optimizador')) && !(m.model && m.model.toLowerCase().includes('optimi')));

  let modalEl = document.getElementById('step4-roof-override-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'step4-roof-override-modal';
    modalEl.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(231,234,238,0.82);z-index:150000;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(8px);';
    document.body.appendChild(modalEl);
  }

  const moduleOptions = (catalog.modules || []).map(m => `
    <option value="${m.id}" ${m.id === currentModId ? 'selected' : ''}>
      ${m.brand} ${m.model} (${m.wp || 450} Wp · ${m.eff || 21.5}%)
    </option>
  `).join('');

  const optOptions = '<option value="inherit"' + (currentOptId === 'inherit' ? ' selected' : '') + '>— Heredar Optimizador Global —</option>' +
    optimizersList.map(o => `<option value="${o.id}" ${o.id === currentOptId ? 'selected' : ''}>${o.brand} ${o.model} (${o.kw ? Math.round(o.kw * 1000) + 'W' : '?W'} · ${o.price || 65} €)</option>`).join('');

  const microOptions = '<option value="inherit"' + (currentMicroId === 'inherit' ? ' selected' : '') + '>— Heredar Microinversor Global —</option>' +
    pureMicrosList.map(m => `<option value="${m.id}" ${m.id === currentMicroId ? 'selected' : ''}>${m.brand} ${m.model} (${Math.round((m.kw || 0.8) * 1000)}W · ${m.type || 'MLPE'} · ${m.price || 125} €)</option>`).join('');

  modalEl.innerHTML = `
    <div style="background:#f3f5f8;border:1px solid rgba(255,255,255,0.88);border-radius:18px;padding:18px;max-width:460px;width:92%;box-shadow:12px 12px 28px rgba(163,177,198,0.5),-10px -10px 24px rgba(255,255,255,0.94);font-family:Inter,system-ui,sans-serif;color:#382a21;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid #dfe3e8;padding-bottom:8px;">
        <span style="font-size:12.5px;font-weight:600;color:#c27d03;display:flex;align-items:center;gap:6px;">
          <i data-lucide="sliders" class="icon-sm"></i> AJUSTE QUIRÚRGICO: FALDÓN ${polyIdx + 1}
        </span>
        <button type="button" onclick="document.getElementById('step4-roof-override-modal').style.display='none'" style="background:#ebedf0;border:1px solid rgba(255,255,255,0.8);border-radius:8px;width:28px;height:28px;color:#57606a;cursor:pointer;font-size:14px;font-weight:600;">✕</button>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;font-size:11.5px;">
        <div>
          <label style="color:#57606a;display:block;margin-bottom:4px;font-weight:600;">Módulo Fotovoltaico Asignado:</label>
          <select id="modal-roof-override-module" onchange="wpUpdateRoofOverridePreview()" style="width:100%;padding:7px;background:#ffffff;color:#382a21;border:1px solid #cbd5e1;border-radius:8px;font-size:11px;">
            ${moduleOptions}
          </select>
        </div>

        <div>
          <label style="color:#57606a;display:block;margin-bottom:4px;font-weight:600;">Electrónica y Topología de este Faldón:</label>
          <select id="modal-roof-override-topo" onchange="wpUpdateRoofOverridePreview()" style="width:100%;padding:7px;background:#ffffff;color:#382a21;border:1px solid #cbd5e1;border-radius:8px;font-size:11px;">
            <option value="inherit" ${currentTopo === 'inherit' ? 'selected' : ''}>— Heredar Configuración Global (${globalTopo === 'microinverter' ? 'Microinversores' : (globalTopo === 'optimizer' ? 'Optimizadores' : 'String')}) —</option>
            <option value="inverter" ${currentTopo === 'inverter' ? 'selected' : ''}>⚡ Inversor Central (String puro a MPPT dedicado)</option>
            <option value="optimizer" ${currentTopo === 'optimizer' ? 'selected' : ''}>⚙️ Inversor + Optimizadores DC/DC (MLPE)</option>
            <option value="microinverter" ${currentTopo === 'microinverter' ? 'selected' : ''}>🖲️ Microinversores AC (Conversión directa en tejado)</option>
          </select>
        </div>

        <div id="modal-roof-override-opt-wrap" style="display:none;flex-direction:column;gap:8px;padding:8px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);border-radius:8px;">
          <div>
            <label style="color:#92400e;display:block;margin-bottom:4px;font-weight:600;">Modelo de Optimizador DC:</label>
            <select id="modal-roof-override-optimizer" onchange="wpUpdateRoofOverridePreview()" style="width:100%;padding:6px;background:#ffffff;color:#382a21;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;">
              ${optOptions}
            </select>
          </div>
          <div>
            <label style="color:#92400e;display:block;margin-bottom:4px;font-weight:600;">Cobertura de Optimizadores:</label>
            <select id="modal-roof-override-coverage" onchange="wpUpdateRoofOverridePreview()" style="width:100%;padding:6px;background:#ffffff;color:#382a21;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;">
              <option value="inherit" ${currentCoverage === 'inherit' ? 'selected' : ''}>— Heredar Configuración Global —</option>
              <option value="selective" ${currentCoverage === 'selective' ? 'selected' : ''}>🎯 Solo placas con sombra (&gt;8%)</option>
              <option value="full" ${currentCoverage === 'full' ? 'selected' : ''}>🌐 100% de los módulos de este faldón</option>
            </select>
          </div>
        </div>

        <div id="modal-roof-override-micro-wrap" style="display:none;flex-direction:column;gap:6px;padding:8px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);border-radius:8px;">
          <label style="color:#065f46;display:block;margin-bottom:2px;font-weight:600;">Modelo de Microinversor AC para este Faldón:</label>
          <select id="modal-roof-override-micro" onchange="wpUpdateRoofOverridePreview()" style="width:100%;padding:6px;background:#ffffff;color:#382a21;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;">
            ${microOptions}
          </select>
          <div style="font-size:9.5px;color:#047857;">Este faldón evacuará en AC independiente sin consumir entradas MPPT del inversor principal.</div>
        </div>

        <div id="modal-roof-override-compat" style="display:none;border-radius:8px;padding:8px;font-size:10px;line-height:1.35;"></div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;border-top:1px solid #dfe3e8;padding-top:12px;">
        <button type="button" onclick="document.getElementById('step4-roof-override-modal').style.display='none'" class="doc-mini-btn" style="padding:7px 14px;font-size:11px;background:#ebedf0;color:#382a21;">Cancelar</button>
        <button type="button" class="primary" onclick="wpSaveRoofOverride(${polyIdx})" style="background:linear-gradient(135deg,#e8a204,#d63d1b);border:none;color:#ffffff;font-weight:600;padding:7px 16px;border-radius:8px;cursor:pointer;font-size:11px;">Guardar Faldón</button>
      </div>
    </div>
  `;

  modalEl.style.display = 'flex';
  wpUpdateRoofOverridePreview();
  if (typeof window.lucide !== 'undefined' && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}
window.wpOpenRoofOverrideModal = wpOpenRoofOverrideModal;

function wpUpdateRoofOverridePreview() {
  const cfg = window.solarProjectConfig || {};
  const catalog = (typeof window.equipmentCatalog !== 'undefined') ? window.equipmentCatalog : null;
  if (!catalog) return;
  const selMod = document.getElementById('modal-roof-override-module');
  const selTopo = document.getElementById('modal-roof-override-topo');
  const selOpt = document.getElementById('modal-roof-override-optimizer');
  const selCov = document.getElementById('modal-roof-override-coverage');
  const selMicro = document.getElementById('modal-roof-override-micro');
  const optWrap = document.getElementById('modal-roof-override-opt-wrap');
  const microWrap = document.getElementById('modal-roof-override-micro-wrap');
  const compatBox = document.getElementById('modal-roof-override-compat');
  if (!selTopo) return;

  const effTopo = (selTopo.value === 'inherit') ? (cfg.selectedTopology || 'inverter') : selTopo.value;
  if (optWrap) optWrap.style.display = (effTopo === 'optimizer') ? 'flex' : 'none';
  if (microWrap) microWrap.style.display = (effTopo === 'microinverter') ? 'flex' : 'none';

  if (!compatBox) return;
  const modSpec = (catalog.modules || []).find(m => m.id === (selMod ? selMod.value : cfg.selectedModuleId));
  const invSpec = (catalog.inverters || []).find(i => i.id === cfg.selectedInverterId) || (catalog.inverters || [])[0];
  const mlpeAll = catalog.microinverters || [];

  if (effTopo === 'optimizer' && typeof window.wpEvaluateOptimizerCompatibility === 'function') {
    const optId = (selOpt && selOpt.value !== 'inherit') ? selOpt.value : (cfg.selectedOptimizerId || 'mlpe_tigo_ts4');
    const optSpec = mlpeAll.find(m => m.id === optId);
    const prevCov = cfg.optimizerCoverage;
    if (selCov && selCov.value !== 'inherit') cfg.optimizerCoverage = selCov.value;
    const res = window.wpEvaluateOptimizerCompatibility(invSpec, optSpec, modSpec);
    cfg.optimizerCoverage = prevCov;

    if (res.status === 'ok') {
      compatBox.style.display = 'block';
      compatBox.style.background = 'rgba(16,185,129,0.12)';
      compatBox.style.border = '1px solid rgba(5,150,105,0.4)';
      compatBox.style.color = '#065f46';
      compatBox.innerHTML = '✅ <b>Compatibilidad verificada:</b> módulo, optimizador e inversor cumplen hoja técnica.';
    } else {
      const isErr = res.status === 'incompatible';
      compatBox.style.display = 'block';
      compatBox.style.background = isErr ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.14)';
      compatBox.style.border = isErr ? '1px solid rgba(220,38,38,0.45)' : '1px solid rgba(217,119,6,0.45)';
      compatBox.style.color = isErr ? '#991b1b' : '#92400e';
      const msgs = [...(res.errors || []), ...(res.warnings || []), ...(res.missingFields || []).map(f => 'Falta: ' + f)];
      compatBox.innerHTML = '<b>' + (isErr ? '⚠ Incompatibilidad:' : '⚠ Revisar ficha:') + '</b> ' + msgs.join(' · ');
    }
  } else if (effTopo === 'microinverter') {
    const miId = (selMicro && selMicro.value !== 'inherit') ? selMicro.value : cfg.selectedMicroinverterId;
    const miSpec = mlpeAll.find(m => m.id === miId);
    const errs = [];
    if (modSpec && miSpec) {
      const rawCoeff = (modSpec.tempCoeffVoc != null && !isNaN(Number(modSpec.tempCoeffVoc))) ? Math.abs(Number(modSpec.tempCoeffVoc)) : 0.0028;
      const coeff = rawCoeff > 0.02 ? (rawCoeff / 100) : rawCoeff;
      const vocCold = (Number(modSpec.voc) || 0) * (1 + coeff * 35);
      if (vocCold > 0 && miSpec.vDcMax > 0 && vocCold > miSpec.vDcMax) {
        errs.push('Voc frío (' + vocCold.toFixed(1) + ' V) > ' + miSpec.vDcMax + ' V máx.');
      }
      if (modSpec.isc > 0 && miSpec.iDcMax > 0 && modSpec.isc > miSpec.iDcMax) {
        errs.push('Isc (' + Number(modSpec.isc).toFixed(1) + ' A) > ' + Number(miSpec.iDcMax).toFixed(1) + ' A máx.');
      }
    }
    compatBox.style.display = 'block';
    if (errs.length === 0) {
      compatBox.style.background = 'rgba(16,185,129,0.12)';
      compatBox.style.border = '1px solid rgba(5,150,105,0.4)';
      compatBox.style.color = '#065f46';
      compatBox.innerHTML = '✅ <b>Microinversor compatible</b> con la tensión e intensidad del módulo elegido.';
    } else {
      compatBox.style.background = 'rgba(239,68,68,0.12)';
      compatBox.style.border = '1px solid rgba(220,38,38,0.45)';
      compatBox.style.color = '#991b1b';
      compatBox.innerHTML = '<b>⚠ Incompatibilidad eléctrica:</b> ' + errs.join(' · ');
    }
  } else {
    compatBox.style.display = 'none';
  }
}
window.wpUpdateRoofOverridePreview = wpUpdateRoofOverridePreview;

/**
 * Guarda los cambios personalizados para un faldón concreto y refresca la UI
 * @param {number} polyIdx 
 */
function wpSaveRoofOverride(polyIdx) {
  if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];

  const selMod = document.getElementById('modal-roof-override-module');
  const selTopo = document.getElementById('modal-roof-override-topo');
  const selOpt = document.getElementById('modal-roof-override-optimizer');
  const selCov = document.getElementById('modal-roof-override-coverage');
  const selMicro = document.getElementById('modal-roof-override-micro');

  const prevModId = poly.moduleId;
  if (selMod) poly.moduleId = selMod.value;
  if (selTopo) poly.assignedTopology = (selTopo.value === 'inherit') ? null : selTopo.value;
  if (selOpt) poly.optimizerId = (selOpt.value === 'inherit') ? null : selOpt.value;
  if (selCov) poly.optimizerCoverage = (selCov.value === 'inherit') ? null : selCov.value;
  if (selMicro) poly.microinverterId = (selMicro.value === 'inherit') ? null : selMicro.value;

  const modalEl = document.getElementById('step4-roof-override-modal');
  if (modalEl) modalEl.style.display = 'none';

  const refreshAll = () => {
    if (typeof wpRenderStep4RoofScopeUI === 'function') wpRenderStep4RoofScopeUI();
    if (typeof wpRenderStep4SingleLineDiagramUI === 'function') wpRenderStep4SingleLineDiagramUI();
    if (typeof step3UpdateHardwareSelection === 'function') step3UpdateHardwareSelection();
    if (typeof wpComputeAutoSizing === 'function') wpComputeAutoSizing();
    if (typeof recalculateSolarYield === 'function') recalculateSolarYield();
    if (typeof calculateFinancialModel === 'function') calculateFinancialModel();
    if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
    if (typeof window.ProjectStatusHUD !== 'undefined' && typeof window.ProjectStatusHUD.update === 'function') window.ProjectStatusHUD.update();
  };

  if (selMod && prevModId !== poly.moduleId) {
    poly._calcSig = null;
    poly._geometryDirty = true;
    poly._orientCompCache = null;
    if (typeof wpFastRenderSimulatedPanels === 'function') {
      Promise.resolve(wpFastRenderSimulatedPanels(true, polyIdx)).then(refreshAll).catch(refreshAll);
    } else {
      refreshAll();
    }
  } else {
    refreshAll();
  }

  if (typeof window.showToast === 'function') {
    window.showToast('FALDÓN ACTUALIZADO', `Configuración híbrida guardada para Faldón ${polyIdx + 1}.`, 'success', 3000);
  }
}
window.wpSaveRoofOverride = wpSaveRoofOverride;
