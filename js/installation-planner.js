/**
 * js/installation-planner.js
 * Motor de Estimación de Plazos, Cuadrillas y Recursos de Obra FV
 * Calcula horas-hombre, días laborables por fase y cuadrilla óptima
 * a partir de la geometría 3D y configuración eléctrica del proyecto.
 */
(function (global) {
  'use strict';

  const STRUCTURE_RATES = {
    coplanar_chapa: { label: 'Coplanar Chapa / Sándwich', mhPerPanel: 0.24 },
    coplanar_teja: { label: 'Coplanar Teja', mhPerPanel: 0.38 },
    triangles_30: { label: 'Triángulos 30° Sur', mhPerPanel: 0.42 },
    triangles_15_ew: { label: 'Triángulos 15° Este-Oeste', mhPerPanel: 0.42 },
    pergola_ew: { label: 'Pérgola + Este-Oeste', mhPerPanel: 0.65 },
    triangles_custom: { label: 'Triángulos Inclinación Custom', mhPerPanel: 0.44 },
    pergola: { label: 'Pérgola / Pórtico Elevado', mhPerPanel: 0.65 },
    sunfer_38v: { label: 'Sunfer 38V · Terreno Hormigón (20°)', mhPerPanel: 0.75 }
  };

  let _userOverrides = {
    crew: null,           // null = auto-recomendada
    roofHeightM: null,    // null = auto-detectada
    hourlyRateEur: null,  // null = tarifa del catálogo (por defecto 32 €/h-h)
    phaseHours: {},       // { safety, structure, modules, electrical } -> number
    phaseCosts: {},       // { safety, structure, modules, electrical } -> number (€)
    auxSafetyEur: null    // null = auto según altura
  };
  let _isSyncingBudget = false;

  function getRecommendedCrew(panelCount) {
    const n = Math.max(0, Number(panelCount) || 0);
    if (n <= 16) return 2;
    if (n <= 40) return 3;
    if (n <= 150) return 4;
    if (n <= 400) return 5;
    if (n <= 800) return 6;
    return 8;
  }

  function getHeightFactor(heightM) {
    const h = Math.max(0, Number(heightM) || 0);
    if (h <= 5) return 1.00;
    if (h <= 9) return 1.10;
    if (h <= 15) return 1.20;
    return 1.35;
  }

  function getTiltFactor(tiltDeg) {
    const t = Math.max(0, Number(tiltDeg) || 0);
    if (t <= 15) return 1.00;
    if (t <= 25) return 1.12;
    if (t <= 35) return 1.25;
    return 1.40;
  }

  /**
   * Extrae automáticamente los parámetros de obra de la escena 3D activa.
   */
  function collectSceneInputs() {
    let panelCount = 0;
    const _isActivePanel = (p) => p && !p.isGhost && !p.deleted && !p.disabled;
    if (Array.isArray(global.allRenderedPanels) && global.allRenderedPanels.length > 0) {
      panelCount = global.allRenderedPanels.filter(_isActivePanel).length;
    } else if (Array.isArray(global.simulatedPanelEntities) && global.simulatedPanelEntities.length > 0) {
      panelCount = global.simulatedPanelEntities.filter(e => e && (!e.pData || _isActivePanel(e.pData))).length;
    } else if (global.WP && Array.isArray(global.WP.polylines) && global.WP.polylines.length > 0) {
      for (let i = 0; i < global.WP.polylines.length; i++) {
        const pl = global.WP.polylines[i];
        if (!pl || pl.panelsDisabled === true || pl.panelsVisible === false) continue;
        if (Array.isArray(pl.panels) && pl.panels.length > 0) panelCount += pl.panels.filter(_isActivePanel).length;
        else if (pl.roofInfo && Array.isArray(pl.roofInfo.panels) && pl.roofInfo.panels.length > 0) panelCount += pl.roofInfo.panels.filter(_isActivePanel).length;
        else if (pl.roofInfo && Number(pl.roofInfo.totalPanels) > 0) panelCount += Number(pl.roofInfo.totalPanels);
      }
    }
    if (panelCount === 0 && global.solarSimState && Number(global.solarSimState.totalPanels) > 0) {
      panelCount = Number(global.solarSimState.totalPanels);
    }

    let structureType = 'coplanar_chapa';
    const structSel = (typeof document !== 'undefined') ? document.getElementById('faldon-structure-select') : null;
    if (structSel && structSel.value && STRUCTURE_RATES[structSel.value]) {
      structureType = structSel.value;
    } else if (global.WP && Array.isArray(global.WP.polylines) && global.WP.polylines[0] && STRUCTURE_RATES[global.WP.polylines[0].structureType]) {
      structureType = global.WP.polylines[0].structureType;
    }

    let tiltDeg = 15;
    const tiltSlider = (typeof document !== 'undefined')
      ? (document.getElementById('faldon-tilt-slider') || document.getElementById('cfg-p2-tilt-slider'))
      : null;
    const firstPoly = (global.WP && Array.isArray(global.WP.polylines) && global.WP.polylines[0]) ? global.WP.polylines[0] : null;
    const polyTilt = firstPoly
      ? (firstPoly.roofInfo && isFinite(Number(firstPoly.roofInfo.tiltDeg)) ? Number(firstPoly.roofInfo.tiltDeg)
        : (firstPoly.structureConfig && isFinite(Number(firstPoly.structureConfig.tiltDeg)) ? Number(firstPoly.structureConfig.tiltDeg)
        : (isFinite(Number(firstPoly.modTilt)) ? Number(firstPoly.modTilt)
        : (isFinite(Number(firstPoly.tiltDeg)) ? Number(firstPoly.tiltDeg)
        : (global.WP && Array.isArray(global.WP.planes) && typeof firstPoly.planeIdx === 'number' && global.WP.planes[firstPoly.planeIdx] && isFinite(Number(global.WP.planes[firstPoly.planeIdx].tiltDeg)) ? Number(global.WP.planes[firstPoly.planeIdx].tiltDeg) : NaN)))))
      : NaN;
    if (tiltSlider && isFinite(Number(tiltSlider.value)) && Number(tiltSlider.value) >= 0) {
      tiltDeg = Number(tiltSlider.value);
    } else if (isFinite(polyTilt)) {
      tiltDeg = polyTilt;
    }

    // Estimación de altura de cubierta desde edificios 3D o fallback razonable (6 m)
    let roofHeightM = 6;
    if (Array.isArray(global.buildings) && global.buildings.length > 0) {
      let maxH = 0;
      for (let i = 0; i < global.buildings.length; i++) {
        const b = global.buildings[i];
        const h = Number((b && (b.height || b.extrudedHeight)) || 0);
        if (h > maxH) maxH = h;
      }
      if (maxH >= 2 && maxH <= 80) roofHeightM = Math.round(maxH * 10) / 10;
    }

    const cfg = global.solarProjectConfig || {};
    const autoSizing = cfg.autoSizing || {};
    const inverterCount = Math.max(1, Number((autoSizing.inverters && autoSizing.inverters.count) || 1));
    const batteryCount = Math.max(0, Number((autoSizing.batteries && autoSizing.batteries.count) || 0));

    let cableMeters = Math.max(25, Math.round(panelCount * 1.4));
    if (global.RACableEngine && typeof global.RACableEngine.getTotalLengthMeters === 'function') {
      const m = Number(global.RACableEngine.getTotalLengthMeters());
      if (isFinite(m) && m > 0) cableMeters = Math.round(m);
    }

    return {
      panelCount,
      structureType,
      tiltDeg,
      roofHeightM: _userOverrides.roofHeightM !== null ? _userOverrides.roofHeightM : roofHeightM,
      inverterCount,
      batteryCount,
      cableMeters
    };
  }

  /**
   * Calcula la estimación completa de tiempos, fases, cuadrilla y logística.
   */
  function estimate(customInputs) {
    const inp = Object.assign(collectSceneInputs(), customInputs || {});
    const panelCount = Math.max(0, Number(inp.panelCount) || 0);
    const roofHeightM = Math.max(0, Number(inp.roofHeightM) || 0);
    const tiltDeg = Math.max(0, Number(inp.tiltDeg) || 0);
    const structInfo = STRUCTURE_RATES[inp.structureType] || STRUCTURE_RATES.coplanar_chapa;
    const inverterCount = Math.max(1, Number(inp.inverterCount) || 1);
    const batteryCount = Math.max(0, Number(inp.batteryCount) || 0);
    const cableMeters = Math.max(0, Number(inp.cableMeters) || 0);

    const recommendedCrew = getRecommendedCrew(panelCount);
    const crew = Math.max(1, Math.min(16, Number(inp.crew || _userOverrides.crew || recommendedCrew)));

    if (panelCount === 0) {
      return {
        panelCount: 0,
        crew,
        recommendedCrew,
        roofHeightM,
        tiltDeg,
        structureLabel: structInfo.label,
        totalManHours: 0,
        workingDays: 0,
        daysRange: '0 días',
        estimatedLaborEur: 0,
        phases: [],
        logistics: []
      };
    }

    const kH = getHeightFactor(roofHeightM);
    const kT = getTiltFactor(tiltDeg);

    // 4 Fases en horas-hombre (con soporte de edición manual por fase)
    const ovH = _userOverrides.phaseHours || {};
    const autoSafetyMh = Math.round((roofHeightM >= 8 ? 16 : 8) + panelCount * 0.08 * kH);
    const autoStructureMh = Math.round(panelCount * structInfo.mhPerPanel * kH * kT);
    const autoModulesMh = Math.round(panelCount * 0.22 * kH * kT);
    const autoElectricalMh = Math.round(8 + inverterCount * 6 + batteryCount * 4 + cableMeters * 0.06);

    const safetyMh = (typeof ovH.safety === 'number' && isFinite(ovH.safety) && ovH.safety >= 0) ? ovH.safety : autoSafetyMh;
    const structureMh = (typeof ovH.structure === 'number' && isFinite(ovH.structure) && ovH.structure >= 0) ? ovH.structure : autoStructureMh;
    const modulesMh = (typeof ovH.modules === 'number' && isFinite(ovH.modules) && ovH.modules >= 0) ? ovH.modules : autoModulesMh;
    const electricalMh = (typeof ovH.electrical === 'number' && isFinite(ovH.electrical) && ovH.electrical >= 0) ? ovH.electrical : autoElectricalMh;

    const totalManHours = Math.max(1, Math.round(safetyMh + structureMh + modulesMh + electricalMh));
    const hoursPerDay = crew * 8;
    const overlapFactor = crew >= 4 ? 0.92 : 1.0;

    const rawDays = (totalManHours / hoursPerDay) * overlapFactor;
    const workingDays = Math.max(0.5, Math.round(rawDays * 2) / 2); // pasos de 0.5 días
    const minDays = Math.max(0.5, Math.floor(workingDays * 0.9 * 2) / 2);
    const maxDays = Math.ceil(workingDays * 1.15 * 2) / 2;
    const daysRange = (minDays === maxDays)
      ? (workingDays + ' días')
      : (minDays + ' – ' + maxDays + ' días');

    let catalogHourlyRate = 32;
    let lifelineBase = 280;
    let scaffoldBase = 350;
    if (typeof global !== 'undefined' && global.RAStructureCatalog && typeof global.RAStructureCatalog.getInstallationCosts === 'function') {
      try {
        const ic = global.RAStructureCatalog.getInstallationCosts();
        if (ic && ic.labor && ic.labor.hourlyRate > 0) catalogHourlyRate = Number(ic.labor.hourlyRate);
        if (ic && ic.auxiliary) {
          if (ic.auxiliary.lifelineSafety >= 0) lifelineBase = Number(ic.auxiliary.lifelineSafety);
          if (ic.auxiliary.scaffoldingLift >= 0) scaffoldBase = Number(ic.auxiliary.scaffoldingLift);
        }
      } catch (_) {}
    }

    const hourlyRateEur = (_userOverrides.hourlyRateEur !== null && _userOverrides.hourlyRateEur > 0)
      ? _userOverrides.hourlyRateEur
      : catalogHourlyRate;
    const billedManHours = Math.max(4, Math.round(workingDays * crew * 8));
    const baseLaborPoolEur = Math.round(billedManHours * hourlyRateEur);

    const ovC = _userOverrides.phaseCosts || {};
    const roundPhaseDays = (mh) => Math.max(0, Math.round((mh / hoursPerDay) * 4) / 4);
    const rawPhases = [
      { id: 'safety', name: 'Seguridad, izado y replanteo', manHours: safetyMh, days: roundPhaseDays(safetyMh) },
      { id: 'structure', name: 'Montaje de estructura', manHours: structureMh, days: roundPhaseDays(structureMh) },
      { id: 'modules', name: 'Colocación y cosido FV', manHours: modulesMh, days: roundPhaseDays(modulesMh) },
      { id: 'electrical', name: 'Cableado, inversores y puesta en marcha', manHours: electricalMh, days: roundPhaseDays(electricalMh) }
    ];

    let laborOnlyEur = 0;
    const phases = rawPhases.map(function (p) {
      const hasManualCost = (typeof ovC[p.id] === 'number' && isFinite(ovC[p.id]) && ovC[p.id] >= 0);
      const costEur = hasManualCost
        ? Math.round(ovC[p.id])
        : Math.round((p.manHours / totalManHours) * baseLaborPoolEur);
      laborOnlyEur += costEur;
      return Object.assign({}, p, { costEur: costEur });
    });

    const autoAuxEur = (roofHeightM >= 8)
      ? Math.round(lifelineBase + scaffoldBase)
      : ((roofHeightM >= 3) ? Math.round(lifelineBase) : 0);
    const auxSafetyEur = (_userOverrides.auxSafetyEur !== null && _userOverrides.auxSafetyEur >= 0)
      ? Math.round(_userOverrides.auxSafetyEur)
      : autoAuxEur;
    const totalLaborEur = laborOnlyEur + auxSafetyEur;

    const logistics = [];
    if (roofHeightM >= 8) {
      logistics.push('Grúa / elevador de izado recomendado (' + roofHeightM + ' m)');
      logistics.push('Línea de vida / barandilla perimetral + recurso preventivo');
    } else if (roofHeightM >= 3) {
      logistics.push('Protección colectiva o línea de vida temporal');
    }
    if (tiltDeg > 25) {
      logistics.push('Pendiente elevada (' + Math.round(tiltDeg) + '°): arnés permanente');
    }
    if (crew >= 4) {
      logistics.push('Composición sugerida: 1 jefe de equipo + ' + Math.max(1, crew - 2) + ' montadores + 1 electricista');
    } else {
      logistics.push('Composición sugerida: ' + Math.max(1, crew - 1) + ' montador(es) + 1 electricista');
    }

    return {
      panelCount,
      crew,
      recommendedCrew,
      roofHeightM,
      tiltDeg: Math.round(tiltDeg),
      structureLabel: structInfo.label,
      totalManHours,
      billedManHours,
      workingDays,
      daysRange,
      hasOverlap: crew >= 4,
      hourlyRateEur,
      laborOnlyEur,
      auxSafetyEur,
      totalLaborEur,
      estimatedLaborEur: totalLaborEur,
      phases,
      logistics
    };
  }

  function renderPanel() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('step5-installation-planner-body');
    if (!container) return;

    const est = estimate();
    if (est.panelCount === 0) {
      container.innerHTML = '<div style="font-size:10px;color:#94a3b8;text-align:center;padding:8px 0;">Genera paneles en el Paso 2 para calcular automáticamente los plazos y la cuadrilla de obra.</div>';
      return;
    }

    const phasesHtml = est.phases.map(function (p) {
      const pct = est.totalManHours > 0 ? Math.max(6, Math.round((p.manHours / est.totalManHours) * 100)) : 25;
      return (
        '<div style="display:flex;flex-direction:column;gap:2px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:9.5px;color:#334155;">' +
            '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + p.name + '</span>' +
            '<span style="display:inline-flex;align-items:center;gap:3px;flex-shrink:0;font-weight:600;color:#0f172a;">' +
              '<span>' + p.days + ' d</span>' +
              '<span style="color:#64748b;font-weight:600;">(</span>' +
              '<input type="number" min="0" max="999" step="1" value="' + p.manHours + '" onchange="window.RAInstallationPlanner.setPhaseHours(\'' + p.id + '\', this.value)" title="Editar horas-hombre de esta fase" style="width:36px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:0px 3px;font-size:9px;font-weight:600;text-align:right;">' +
              '<span style="color:#64748b;font-weight:600;">h-h)</span>' +
            '</span>' +
          '</div>' +
          '<div style="height:4px;background:rgba(15,23,42,0.10);border-radius:99px;overflow:hidden;">' +
            '<div style="width:' + pct + '%;height:100%;background:linear-gradient(90deg,#f59e0b,#10b981);border-radius:99px;"></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    const logisticsHtml = est.logistics.map(function (item) {
      return '<div style="font-size:9px;color:#475569;">• ' + item + '</div>';
    }).join('');

    const hasManualOverride = (
      _userOverrides.crew !== null ||
      _userOverrides.roofHeightM !== null ||
      _userOverrides.hourlyRateEur !== null ||
      _userOverrides.auxSafetyEur !== null ||
      Object.keys(_userOverrides.phaseHours || {}).length > 0 ||
      Object.keys(_userOverrides.phaseCosts || {}).length > 0
    );
    const autoBtnHtml = hasManualOverride
      ? '<button type="button" onclick="window.RAInstallationPlanner.resetOverrides()" title="Volver a valores automáticos" style="background:rgba(2,132,199,0.12);border:1px solid rgba(2,132,199,0.40);color:#0369a1;border-radius:4px;padding:1px 5px;font-size:8.5px;font-weight:600;cursor:pointer;">Auto</button>'
      : '';

    const fmtEur = function (v) {
      return Math.round(Number(v) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' €';
    };
    const phaseCostsHtml = est.phases.map(function (p) {
      return (
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:9px;color:#334155;">' +
          '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + p.name + ' <span style="color:#64748b;">(' + p.manHours + ' h-h)</span></span>' +
          '<span style="display:inline-flex;align-items:center;gap:2px;flex-shrink:0;font-weight:600;color:#0f172a;">' +
            '<input type="number" min="0" max="99999" step="10" value="' + p.costEur + '" onchange="window.RAInstallationPlanner.setPhaseCost(\'' + p.id + '\', this.value)" title="Editar importe de esta partida" style="width:52px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:1px 4px;font-size:9px;font-weight:600;text-align:right;">' +
            '<span>€</span>' +
          '</span>' +
        '</div>'
      );
    }).join('');

    const auxRowHtml =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:9px;color:#334155;">' +
        '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Medios auxiliares y seguridad (' + est.roofHeightM + ' m)</span>' +
        '<span style="display:inline-flex;align-items:center;gap:2px;flex-shrink:0;font-weight:600;color:#0f172a;">' +
          '<input type="number" min="0" max="99999" step="10" value="' + est.auxSafetyEur + '" onchange="window.RAInstallationPlanner.setAuxCost(this.value)" title="Editar importe de medios auxiliares" style="width:52px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:1px 4px;font-size:9px;font-weight:600;text-align:right;">' +
          '<span>€</span>' +
        '</span>' +
      '</div>';

    const laborCostBlockHtml =
      '<div style="margin-top:8px;padding:7px 8px;background:rgba(2,132,199,0.08);border:1px solid rgba(2,132,199,0.28);border-radius:6px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">' +
          '<span style="font-size:8.5px;color:#0369a1;text-transform:uppercase;font-weight:600;">Partida Mano de Obra (SSOT)</span>' +
          '<span style="font-size:11px;font-weight:600;color:#0f172a;">' + fmtEur(est.totalLaborEur) + '</span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:2px;">' + phaseCostsHtml + auxRowHtml + '</div>' +
        '<div style="margin-top:5px;padding-top:5px;border-top:1px solid rgba(15,23,42,0.10);display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:8.5px;color:#475569;">' +
          '<span>' + est.workingDays + ' d × ' + est.crew + ' op. (' + est.billedManHours + ' h-h)</span>' +
          '<label style="display:inline-flex;align-items:center;gap:3px;white-space:nowrap;">' +
            '<span>Tarifa:</span>' +
            '<input type="number" min="15" max="150" step="1" value="' + est.hourlyRateEur + '" onchange="window.RAInstallationPlanner.setHourlyRate(this.value)" style="width:42px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:1px 4px;font-size:8.5px;font-weight:600;text-align:right;"> €/h' +
          '</label>' +
        '</div>' +
      '</div>';

    container.innerHTML =
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">' +
        '<div style="background:rgba(16,185,129,0.12);border:1px solid rgba(5,150,105,0.35);border-radius:6px;padding:6px 8px;">' +
          '<div style="font-size:8.5px;color:#047857;text-transform:uppercase;font-weight:600;">Plazo Estimado</div>' +
          '<div style="font-size:13px;font-weight:600;color:#064e3b;">' + est.daysRange + '</div>' +
          '<div style="font-size:8.5px;color:#475569;">' + est.totalManHours + ' h-h' + (est.hasOverlap ? ' · con solape' : '') + '</div>' +
        '</div>' +
        '<div style="background:rgba(245,158,11,0.12);border:1px solid rgba(217,119,6,0.35);border-radius:6px;padding:6px 8px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:8.5px;color:#b45309;text-transform:uppercase;font-weight:600;">' +
            '<span>Cuadrilla (Rec: ' + est.recommendedCrew + ')</span>' + autoBtnHtml +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;margin-top:2px;">' +
            '<button type="button" onclick="window.RAInstallationPlanner.adjustCrew(-1)" style="width:20px;height:20px;border-radius:4px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font-weight:600;cursor:pointer;">−</button>' +
            '<span style="font-size:12px;font-weight:600;color:#0f172a;min-width:46px;text-align:center;">' + est.crew + ' op.</span>' +
            '<button type="button" onclick="window.RAInstallationPlanner.adjustCrew(1)" style="width:20px;height:20px;border-radius:4px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font-weight:600;cursor:pointer;">+</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9.5px;color:#334155;background:rgba(15,23,42,0.04);padding:5px 8px;border-radius:5px;margin-bottom:8px;">' +
        '<span>' + est.panelCount + ' uds · ' + est.structureLabel + ' · ' + est.tiltDeg + '°</span>' +
        '<label style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">' +
          '<span>Altura:</span>' +
          '<input type="number" min="2" max="60" step="1" value="' + est.roofHeightM + '" onchange="window.RAInstallationPlanner.setRoofHeight(this.value)" style="width:42px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:1px 4px;font-size:9.5px;font-weight:600;text-align:right;"> m' +
        '</label>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px;">' + phasesHtml + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:2px;padding-top:6px;border-top:1px solid rgba(15,23,42,0.10);">' + logisticsHtml + '</div>' +
      laborCostBlockHtml;
  }

  function _syncBudgetSSOT(est) {
    if (_isSyncingBudget || !est || est.panelCount <= 0) return;
    _isSyncingBudget = true;
    try {
      const moEur = Math.round(est.totalLaborEur || 0);
      if (typeof document !== 'undefined') {
        const moModalEl = document.getElementById('modal-cfg-pres-mo');
        if (moModalEl) moModalEl.value = String(moEur);
        const moEl = document.getElementById('cfg-pres-mo');
        if (moEl) moEl.value = String(moEur);
      }
      if (typeof global !== 'undefined' && global.RAPricing) {
        if (global.RAPricing.currentSessionPricing && typeof global.RAPricing.currentSessionPricing === 'object') {
          global.RAPricing.currentSessionPricing.moPrice = moEur;
        }
        if (typeof global.RAPricing.computeDesignCostsFromTree === 'function') {
          global.RAPricing.computeDesignCostsFromTree();
        }
      }
      if (typeof global !== 'undefined' && global.BOMTreeEngine && typeof global.BOMTreeEngine.refresh === 'function') {
        global.BOMTreeEngine.refresh();
      }
      if (typeof global !== 'undefined' && typeof global.recalculateFinancials === 'function') {
        global.recalculateFinancials();
      } else if (typeof global !== 'undefined' && typeof global.wpUpdateStep5UI === 'function') {
        global.wpUpdateStep5UI();
      }
    } catch (_) {}
    _isSyncingBudget = false;
  }

  function recalculateAndSync() {
    const est = estimate();
    renderPanel();
    _syncBudgetSSOT(est);
  }

  function adjustCrew(delta) {
    const cur = estimate().crew;
    _userOverrides.crew = Math.max(1, Math.min(16, cur + Number(delta || 0)));
    recalculateAndSync();
  }

  function setRoofHeight(val) {
    const h = Number(val);
    _userOverrides.roofHeightM = (isFinite(h) && h >= 1 && h <= 80) ? h : null;
    recalculateAndSync();
  }

  function setHourlyRate(val) {
    const r = Number(val);
    _userOverrides.hourlyRateEur = (isFinite(r) && r >= 15 && r <= 150) ? r : null;
    recalculateAndSync();
  }

  function setPhaseHours(phaseId, val) {
    const h = Number(val);
    if (!phaseId) return;
    if (!_userOverrides.phaseHours) _userOverrides.phaseHours = {};
    if (isFinite(h) && h >= 0 && h <= 9999) {
      _userOverrides.phaseHours[phaseId] = Math.round(h);
    } else {
      delete _userOverrides.phaseHours[phaseId];
    }
    recalculateAndSync();
  }

  function setPhaseCost(phaseId, val) {
    const c = Number(val);
    if (!phaseId) return;
    if (!_userOverrides.phaseCosts) _userOverrides.phaseCosts = {};
    if (isFinite(c) && c >= 0 && c <= 999999) {
      _userOverrides.phaseCosts[phaseId] = Math.round(c);
    } else {
      delete _userOverrides.phaseCosts[phaseId];
    }
    recalculateAndSync();
  }

  function setAuxCost(val) {
    const c = Number(val);
    _userOverrides.auxSafetyEur = (isFinite(c) && c >= 0 && c <= 999999) ? Math.round(c) : null;
    recalculateAndSync();
  }

  function resetOverrides(silent) {
    _userOverrides.crew = null;
    _userOverrides.roofHeightM = null;
    _userOverrides.hourlyRateEur = null;
    _userOverrides.phaseHours = {};
    _userOverrides.phaseCosts = {};
    _userOverrides.auxSafetyEur = null;
    if (!silent) {
      recalculateAndSync();
    }
  }

  function serializeOverrides() {
    return {
      crew: _userOverrides.crew,
      roofHeightM: _userOverrides.roofHeightM,
      hourlyRateEur: _userOverrides.hourlyRateEur,
      phaseHours: _userOverrides.phaseHours ? JSON.parse(JSON.stringify(_userOverrides.phaseHours)) : {},
      phaseCosts: _userOverrides.phaseCosts ? JSON.parse(JSON.stringify(_userOverrides.phaseCosts)) : {},
      auxSafetyEur: _userOverrides.auxSafetyEur
    };
  }

  function deserializeOverrides(data) {
    if (!data || typeof data !== 'object') return;
    try {
      const crewVal = Number(data.crew);
      _userOverrides.crew = (data.crew !== null && data.crew !== undefined && isFinite(crewVal) && crewVal >= 1 && crewVal <= 16)
        ? Math.round(crewVal)
        : null;
      const hVal = Number(data.roofHeightM);
      _userOverrides.roofHeightM = (data.roofHeightM !== null && data.roofHeightM !== undefined && isFinite(hVal) && hVal >= 1 && hVal <= 80)
        ? hVal
        : null;
      const rVal = Number(data.hourlyRateEur);
      _userOverrides.hourlyRateEur = (data.hourlyRateEur !== null && data.hourlyRateEur !== undefined && isFinite(rVal) && rVal >= 15 && rVal <= 150)
        ? rVal
        : null;
      _userOverrides.phaseHours = {};
      if (data.phaseHours && typeof data.phaseHours === 'object') {
        Object.keys(data.phaseHours).forEach(function (k) {
          const v = Number(data.phaseHours[k]);
          if (isFinite(v) && v >= 0 && v <= 9999) _userOverrides.phaseHours[k] = Math.round(v);
        });
      }
      _userOverrides.phaseCosts = {};
      if (data.phaseCosts && typeof data.phaseCosts === 'object') {
        Object.keys(data.phaseCosts).forEach(function (k) {
          const v = Number(data.phaseCosts[k]);
          if (isFinite(v) && v >= 0 && v <= 999999) _userOverrides.phaseCosts[k] = Math.round(v);
        });
      }
      const auxVal = Number(data.auxSafetyEur);
      _userOverrides.auxSafetyEur = (data.auxSafetyEur !== null && data.auxSafetyEur !== undefined && isFinite(auxVal) && auxVal >= 0 && auxVal <= 999999)
        ? Math.round(auxVal)
        : null;
    } catch (_) {}
  }

  function _attachStep5Observer() {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const step5El = document.getElementById('wp-step-5-content');
    if (!step5El) return;
    const obs = new MutationObserver(function () {
      if (step5El.style && step5El.style.display !== 'none') {
        renderPanel();
      }
    });
    obs.observe(step5El, { attributes: true, attributeFilter: ['style'] });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _attachStep5Observer);
    } else {
      _attachStep5Observer();
    }
  }

  const api = {
    estimate: estimate,
    collectSceneInputs: collectSceneInputs,
    renderPanel: renderPanel,
    recalculateAndSync: recalculateAndSync,
    adjustCrew: adjustCrew,
    setRoofHeight: setRoofHeight,
    setHourlyRate: setHourlyRate,
    setPhaseHours: setPhaseHours,
    setPhaseCost: setPhaseCost,
    setAuxCost: setAuxCost,
    resetOverrides: resetOverrides,
    serializeOverrides: serializeOverrides,
    deserializeOverrides: deserializeOverrides
  };

  if (typeof global !== 'undefined') {
    global.RAInstallationPlanner = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
