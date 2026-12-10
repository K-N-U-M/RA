/**
 * js/structure-catalog.js — Catálogo Comercial de Estructuras y Costes de Instalación (BOM)
 * =========================================================================================
 * Arquitectura Modular Fotovoltaica AAA (Proyecto RA)
 * - Presets de fabricantes comerciales reales (Sunfer Energy, K2 Systems, Fischer Solar, Personalizado).
 * - Desglose paramétrico de componentes: perfiles, barras 3.15m, empalmes, salvatejas, tornillería EPDM, lastres, clamps.
 * - Desglose de mano de obra (mecánica, eléctrica, puesta en marcha), ingeniería, permisos, medios auxiliares y pequeño material.
 * - Persistencia en localStorage ('ra_structure_catalog' y 'ra_installation_costs').
 * - Integración reactiva con el modal de catálogo (#ra-equipment-catalog-modal) y el Árbol BOM (#bom-tree).
 * =========================================================================================
 */

(function(root) {
  'use strict';

  // ── 1. PRESETS CANÓNICOS DE FABRICANTES DE ESTRUCTURAS ──────────────────────
  const DEFAULT_STRUCTURES = {
    sunfer: {
      id: 'sunfer',
      brand: 'Sunfer Energy',
      country: 'España',
      description: 'Estructuras de aluminio EN AW-6063 T6 y fijaciones Inox A2 para teja, chapa y plana.',
      railPricePerMeter: 9.80,         // €/m lineal
      barLengthM: 3.15,                // m longitud estándar de barra
      splicePrice: 3.20,               // €/ud empalme de carril corredero
      tileHookPrice: 7.50,             // €/ud salvatejas Inox A2 regulable con tornillos
      sheetScrewPrice: 1.80,           // €/ud tornillo autorroscante bimetálico EPDM
      trianglePrice: 24.50,            // €/ud escuadra A-frame premontada
      ballastBlockPrice: 9.50,         // €/ud bloque de hormigón 45kg
      ballastBlockWeightKg: 45.0,      // kg masa unitaria de bloque de hormigón
      endClampPrice: 1.65,             // €/ud grapa final con tornillo Inox
      midClampPrice: 1.45,             // €/ud grapa intermedia con pin de tierra
      tieBarPrice: 8.00                // €/ud viga riostra horizontal de arriostramiento
    },
    k2: {
      id: 'k2',
      brand: 'K2 Systems',
      country: 'Alemania',
      description: 'Sistemas SingleRail 36/50, CrossHook y SpeedRail con certificación estática Eurocódigo.',
      railPricePerMeter: 11.20,
      barLengthM: 3.30,
      splicePrice: 3.80,
      tileHookPrice: 8.40,
      sheetScrewPrice: 2.10,
      trianglePrice: 27.50,
      ballastBlockPrice: 10.50,
      ballastBlockWeightKg: 45.0,
      endClampPrice: 1.85,
      midClampPrice: 1.60,
      tieBarPrice: 9.50
    },
    fischer: {
      id: 'fischer',
      brand: 'Fischer Solar-Fix',
      country: 'Alemania',
      description: 'Gama profesional de fijación forjado/teja y perfilería ligera de aluminio.',
      railPricePerMeter: 9.20,
      barLengthM: 3.15,
      splicePrice: 2.95,
      tileHookPrice: 6.90,
      sheetScrewPrice: 1.65,
      trianglePrice: 22.80,
      ballastBlockPrice: 8.90,
      ballastBlockWeightKg: 45.0,
      endClampPrice: 1.55,
      midClampPrice: 1.35,
      tieBarPrice: 7.80
    },
    custom: {
      id: 'custom',
      brand: 'Personalizado / Taller',
      country: 'Local',
      description: 'Tarifas configurables por el instalador para proveedores locales o marcas propias.',
      railPricePerMeter: 8.50,
      barLengthM: 3.15,
      splicePrice: 3.00,
      tileHookPrice: 7.00,
      sheetScrewPrice: 1.70,
      trianglePrice: 23.00,
      ballastBlockPrice: 9.00,
      ballastBlockWeightKg: 45.0,
      endClampPrice: 1.50,
      midClampPrice: 1.30,
      tieBarPrice: 7.50
    }
  };

  // ── 2. PRESETS CANÓNICOS DE COSTES DE INSTALACIÓN E INGENIERÍA ──────────────
  const DEFAULT_INSTALLATION_COSTS = {
    labor: {
      mechanicalHoursPerPanel: 0.85,    // Horas oficial montaje mecánico de perfilería y paneles
      electricalHoursPerPanel: 0.55,    // Horas oficial conexionado strings DC, protecciones y AC
      commissioningHoursFixed: 4.0,     // Horas fijas de puesta en marcha, test de aislamiento y REBT
      hourlyRate: 32.00                 // Tarifa oficial de 1ª especialista solar (€/h)
    },
    engineering: {
      technicalProject: 450.00,         // Memoria Técnica de Diseño MTD (≤10 kW) / base Proyecto Visado (>10 kW)
      siteSupervision: 250.00,          // Dirección facultativa de obra y CSS (>10 kW)
      cieResidential: 120.00,           // Certificado de Instalación Eléctrica CIE ≤10 kW (rango 50–250 €)
      cieMedium: 220.00,                // Certificado de Instalación Eléctrica CIE >10 kW (rango 50–250 €)
      industriaRateBase: 35.00,         // Tasa de registro Industria CCAA base MTD (rango 15–160 €)
      ocaInspection100: 650.00,         // Inspección inicial OCA obligatoria >100 kW (rango 400–900 €)
      adminAuth100: 2400.00,            // Autorización Administrativa Previa y de Construcción >100 kW (1.500–4.000 €)
      adminCIE: 180.00                  // Fallback legacy si algún módulo consulta el campo clásico
    },
    permits: {
      urbanPermitRatePct: 3.5,          // % ICIO municipal sobre el PEM (2%–4%, bonificable hasta 95%)
      urbanPermitFixed: 85.00,          // Tasa urbanística / comunicación previa Ayuntamiento (30–150 €)
      publicWayFee: 95.00,              // Ocupación de vía pública (50–200 € si requiere andamio/grúa o >10 kW)
      wasteDeposit: 120.00,             // Fianza de gestión de residuos RCD
      accessStudyFee15to100: 180.00,    // Tasa estudio acceso y conexión distribuidora >15 kW c/ excedentes (100–300 €)
      accessAvalPerKw: 40.00            // Aval económico reembolsable ante la Administración (>15 kW c/ excedentes, 40 €/kW)
    },
    auxiliary: {
      lifelineSafety: 280.00,           // Línea de vida provisional, anclajes y EPIs contra caídas
      scaffoldingLift: 350.00           // Medios auxiliares (andamio homologado o plataforma elevadora)
    },
    smallMaterials: {
      perPanelSmallMaterials: 6.50      // Conectores MC4 Stäubli, tubo corrugado UV, bridas y puesta a tierra (€/panel)
    }
  };

  // ── 3. ESTADO EN MEMORIA Y PERSISTENCIA ─────────────────────────────────────
  let structuresState = loadStructuresState();
  let installationCostsState = loadInstallationCostsState();
  let activeGlobalManufacturer = 'sunfer';

  function loadStructuresState() {
    try {
      const raw = localStorage.getItem('ra_structure_catalog');
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged = Object.assign({}, DEFAULT_STRUCTURES);
        Object.keys(DEFAULT_STRUCTURES).forEach(k => {
          merged[k] = Object.assign({}, DEFAULT_STRUCTURES[k], parsed[k] || {});
          if (!merged[k].ballastBlockWeightKg || typeof merged[k].ballastBlockWeightKg !== 'number') {
            merged[k].ballastBlockWeightKg = DEFAULT_STRUCTURES[k].ballastBlockWeightKg || 45.0;
          }
        });
        return merged;
      }
    } catch (e) {
      console.warn('[RA-STRUCTURE-CATALOG] Error al cargar localStorage:', e);
    }
    return JSON.parse(JSON.stringify(DEFAULT_STRUCTURES));
  }

  function loadInstallationCostsState() {
    try {
      const raw = localStorage.getItem('ra_installation_costs');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          labor: Object.assign({}, DEFAULT_INSTALLATION_COSTS.labor, parsed.labor || {}),
          engineering: Object.assign({}, DEFAULT_INSTALLATION_COSTS.engineering, parsed.engineering || {}),
          permits: Object.assign({}, DEFAULT_INSTALLATION_COSTS.permits, parsed.permits || {}),
          auxiliary: Object.assign({}, DEFAULT_INSTALLATION_COSTS.auxiliary, parsed.auxiliary || {}),
          smallMaterials: Object.assign({}, DEFAULT_INSTALLATION_COSTS.smallMaterials, parsed.smallMaterials || {})
        };
      }
    } catch (e) {
      console.warn('[RA-INSTALLATION-COSTS] Error al cargar localStorage:', e);
    }
    return JSON.parse(JSON.stringify(DEFAULT_INSTALLATION_COSTS));
  }

  function saveStructuresState() {
    try {
      localStorage.setItem('ra_structure_catalog', JSON.stringify(structuresState));
    } catch (e) {}
    if (root.BOMTreeEngine && typeof root.BOMTreeEngine.refresh === 'function') {
      root.BOMTreeEngine.refresh();
    }
  }

  function saveInstallationCostsState() {
    try {
      localStorage.setItem('ra_installation_costs', JSON.stringify(installationCostsState));
    } catch (e) {}
    if (root.BOMTreeEngine && typeof root.BOMTreeEngine.refresh === 'function') {
      root.BOMTreeEngine.refresh();
    }
  }

  // ── 4. API PÚBLICA ──────────────────────────────────────────────────────────
  const RAStructureCatalog = {
    getStructures: function() {
      return structuresState;
    },

    getStructure: function(id) {
      return structuresState[id] || structuresState[activeGlobalManufacturer] || structuresState.sunfer;
    },

    getInstallationCosts: function() {
      return installationCostsState;
    },

    /**
     * Detecta modalidad de conexión a red y vertido de excedentes (SSOT para tramitación y aval 40 €/kW).
     */
    detectGridModality: function(opts = {}) {
      let isOffGrid = (opts && typeof opts.isOffGrid === 'boolean') ? opts.isOffGrid : false;
      let isZeroSurplus = (opts && typeof opts.isZeroSurplus === 'boolean') ? opts.isZeroSurplus : false;

      if (opts && opts.gridSurplusMode === false && !isOffGrid) {
        isZeroSurplus = true;
      }

      if (opts.isOffGrid === undefined || (opts.gridSurplusMode === undefined && opts.isZeroSurplus === undefined)) {
        let studioModality = '';
        try {
          if (root.RAProposalStyleStudio && typeof root.RAProposalStyleStudio.getActiveConfig === 'function') {
            studioModality = root.RAProposalStyleStudio.getActiveConfig().installationModality || '';
          } else if (typeof localStorage !== 'undefined') {
            const rawSt = localStorage.getItem('ra_proposal_style_studio');
            if (rawSt) studioModality = (JSON.parse(rawSt) || {}).installationModality || '';
          }
        } catch (e) {}

        if (studioModality === 'off_grid') {
          if (opts.isOffGrid === undefined) isOffGrid = true;
          isZeroSurplus = true;
        } else if (studioModality === 'grid_zero') {
          if (opts.isZeroSurplus === undefined && opts.gridSurplusMode === undefined) isZeroSurplus = true;
        }

        if (typeof document !== 'undefined') {
          const modEl = document.getElementById('doc-modalidad');
          const modVal = modEl ? String(modEl.value || '').toLowerCase() : '';
          if (modVal === 'aislada' || modVal === 'off_grid') {
            if (opts.isOffGrid === undefined) isOffGrid = true;
            isZeroSurplus = true;
          } else if (modVal === 'sin' || modVal === 'grid_zero') {
            if (opts.isZeroSurplus === undefined && opts.gridSurplusMode === undefined && !studioModality) {
              isZeroSurplus = true;
            }
          }
        }
      }

      const hasSurplus = !isOffGrid && !isZeroSurplus;
      return {
        isOffGrid: isOffGrid,
        isZeroSurplus: isZeroSurplus,
        hasSurplus: hasSurplus
      };
    },

    /**
     * Calcula el desglose canónico español (Ayuntamiento + Industria/CCAA + Distribuidora) bajo Opción 2 (llave en mano).
     * El aval económico (40 €/kW si >15 kW con excedentes) se devuelve aparte como fianza reembolsable fuera de CAPEX e IVA.
     */
    computeRegulatoryPermitsBreakdown: function(params = {}) {
      const inst = params.instCosts || installationCostsState || DEFAULT_INSTALLATION_COSTS;
      const eng = Object.assign({}, DEFAULT_INSTALLATION_COSTS.engineering, inst.engineering || {});
      const perm = Object.assign({}, DEFAULT_INSTALLATION_COSTS.permits, inst.permits || {});

      const totalKwp = Math.max(0, Number(params.totalKwp) || 0);
      const totalAcKw = Math.max(0, Number(params.totalAcKw) || 0);
      const powerKw = totalAcKw > 0 ? totalAcKw : totalKwp;
      const totalPanels = Math.max(0, Number(params.totalPanels) || 0);
      const pemBaseEur = Math.max(0, Number(params.pemBaseEur) || 0);

      const mod = this.detectGridModality(params);
      const isOffGrid = mod.isOffGrid;
      const isZeroSurplus = mod.isZeroSurplus;
      const hasSurplus = mod.hasSurplus;

      // Detectar si hay grúa o andamiaje pesado contratado como extra comercial
      let hasCraneAddon = Boolean(params.hasCraneAddon);
      if (!hasCraneAddon && typeof root !== 'undefined' && root.RAPricing && typeof root.RAPricing.getCommercialConfig === 'function') {
        try {
          const cCfg = root.RAPricing.getCommercialConfig();
          const allAdd = (cCfg && Array.isArray(cCfg.addons)) ? cCfg.addons : [];
          hasCraneAddon = allAdd.some(a => a && a.id === 'crane_lift' && a.enabled);
        } catch (e) {}
      }

      // 1. Ingeniería Técnica (ITC-BT-04: ≤10 kW MTD; >10 kW Proyecto Visado + Dirección Facultativa)
      let costProj = 0;
      let costSup = 0;
      if (powerKw <= 10) {
        costProj = Math.round((eng.technicalProject || 450) * 100) / 100;
        costSup = 0;
      } else if (powerKw <= 100) {
        costProj = Math.max(eng.technicalProject || 450, Math.round(950 + (powerKw - 10) * 12));
        costSup = Math.max(eng.siteSupervision || 250, Math.round(250 + (powerKw - 10) * 6));
      } else {
        costProj = Math.max(eng.technicalProject || 450, Math.round(1800 + (powerKw - 100) * 10));
        costSup = Math.max(eng.siteSupervision || 250, Math.round(750 + (powerKw - 100) * 4));
      }

      // 2. Certificados e Inscripciones (Industria / CCAA)
      const cieRes = Math.min(250, Math.max(50, Number(eng.cieResidential != null ? eng.cieResidential : 120)));
      const cieMed = Math.min(250, Math.max(50, Number(eng.cieMedium != null ? eng.cieMedium : 220)));
      let costCie = cieRes;
      if (powerKw > 10 && powerKw <= 100) {
        costCie = Math.min(250, Math.max(cieMed, Math.round(160 + (powerKw - 10) * 1.0)));
      } else if (powerKw > 100) {
        costCie = Math.max(cieMed, 250);
      }

      const indBase = Math.min(160, Math.max(15, Number(eng.industriaRateBase != null ? eng.industriaRateBase : 35)));
      let costIndustria = indBase;
      if (powerKw > 10 && powerKw <= 100) {
        costIndustria = Math.min(160, Math.round(Math.max(indBase, 75) + (powerKw - 10) * 0.72));
      } else if (powerKw > 100) {
        costIndustria = 160;
      }

      // Inspección inicial OCA obligatoria >100 kW (400–900 €)
      const costOca = (powerKw > 100)
        ? Math.min(900, Math.max(400, Math.round((eng.ocaInspection100 || 650) + Math.min(250, (powerKw - 100) * 1.5))))
        : 0;

      // Autorización Administrativa Previa y de Construcción (>100 kW, 1.500–4.000 €)
      const costAdminAuth = (powerKw > 100)
        ? Math.min(4000, Math.max(1500, Math.round((eng.adminAuth100 || 2400) + (powerKw - 100) * 8)))
        : 0;

      // 3. Ayuntamiento (Municipal — Opción 2 Llave en Mano)
      const baseUrban = Math.min(150, Math.max(30, Number(perm.urbanPermitFixed != null ? perm.urbanPermitFixed : 85)));
      const costUrban = (powerKw <= 10)
        ? baseUrban
        : Math.min(150, Math.round(baseUrban + (powerKw - 10) * 0.65));

      const icioRatePct = Math.max(0, Number(perm.urbanPermitRatePct != null ? perm.urbanPermitRatePct : 3.5));
      const costIcio = parseFloat((pemBaseEur * (icioRatePct / 100)).toFixed(2));

      // Ocupación de vía pública (50–200 € si aplica grúa/andamio en calle o >10 kW)
      const appliesPublicWay = (params.includePublicWay === true) || (params.includePublicWay !== false && (powerKw > 10 || totalPanels >= 16 || hasCraneAddon));
      const basePublicWay = Math.min(200, Math.max(0, Number(perm.publicWayFee != null ? perm.publicWayFee : 95)));
      const costPublicWay = appliesPublicWay
        ? (powerKw <= 10 ? basePublicWay : Math.min(200, Math.round(Math.max(50, basePublicWay) + (powerKw - 10) * 1.1)))
        : 0;

      const costWaste = Math.max(0, Number(perm.wasteDeposit != null ? perm.wasteDeposit : 120));

      // 4. Distribuidora Eléctrica (RD 244/2019 & RD 1183/2020)
      // Exentos de acceso/conexión y aval: aisladas, sin excedentes ≤100 kW, y ≤15 kW en suelo urbano
      const isDistribuidoraExempt = isOffGrid || (isZeroSurplus && powerKw <= 100) || (powerKw <= 15);
      const baseStudy = Math.min(300, Math.max(100, Number(perm.accessStudyFee15to100 != null ? perm.accessStudyFee15to100 : 180)));
      const costAccessStudy = isDistribuidoraExempt
        ? 0
        : Math.min(300, Math.max(100, Math.round(baseStudy + Math.max(0, powerKw - 15) * 1.2)));

      // Aval económico 40 €/kW ante la Administración (>15 kW con excedentes; devuelto al finalizar obra; fuera CAPEX/IVA)
      const avalRate = Math.max(0, Number(perm.accessAvalPerKw != null ? perm.accessAvalPerKw : 40));
      const refundableAvalEur = (hasSurplus && powerKw > 15)
        ? Math.round(powerKw * avalRate)
        : 0;

      const engineeringTotalEur = parseFloat((costProj + costSup + costOca + costAdminAuth).toFixed(2));
      const permitsTotalEur = parseFloat((costCie + costIndustria + costUrban + costIcio + costPublicWay + costWaste + costAccessStudy).toFixed(2));
      const turnkeyTotalEur = parseFloat((engineeringTotalEur + permitsTotalEur).toFixed(2));
      // Licencias + permisos + certificados estrictos (sin honorarios de proyecto/DO ni fianza RCD)
      const adminFeesAndCertsEur = parseFloat((costUrban + costIcio + costPublicWay + costCie + costIndustria + costAccessStudy + costOca + costAdminAuth).toFixed(2));

      const items = [
        {
          category: 'engineering',
          group: 'ingenieria',
          description: powerKw > 10
            ? 'Proyecto Técnico de Ejecución Visado (REBT >10 kW)'
            : 'Memoria Técnica de Diseño (MTD · REBT ≤10 kW)',
          totalEur: costProj
        }
      ];
      if (costSup > 0) {
        items.push({
          category: 'engineering',
          group: 'ingenieria',
          description: 'Dirección facultativa de obra y coordinación de seguridad',
          totalEur: costSup
        });
      }
      if (costAdminAuth > 0) {
        items.push({
          category: 'engineering',
          group: 'distribuidora',
          description: 'Autorización Administrativa Previa y de Construcción (>100 kW)',
          totalEur: costAdminAuth
        });
      }
      if (costOca > 0) {
        items.push({
          category: 'engineering',
          group: 'industria',
          description: 'Inspección Inicial por Organismo de Control Autorizado (OCA >100 kW)',
          totalEur: costOca
        });
      }

      items.push(
        {
          category: 'permits',
          group: 'industria',
          description: 'Certificado de Instalación Eléctrica (CIE / Boletín oficial)',
          totalEur: costCie
        },
        {
          category: 'permits',
          group: 'industria',
          description: 'Tasa de registro y legalización en Industria (CCAA)',
          totalEur: costIndustria
        },
        {
          category: 'permits',
          group: 'ayuntamiento',
          description: 'Tasa urbanística municipal / Declaración responsable (Ayuntamiento)',
          totalEur: costUrban
        },
        {
          category: 'permits',
          group: 'ayuntamiento',
          description: `Impuesto ICIO (${icioRatePct}% s/ PEM · bonificable hasta 95%)`,
          totalEur: costIcio
        }
      );

      if (costPublicWay > 0) {
        items.push({
          category: 'permits',
          group: 'ayuntamiento',
          description: 'Tasa de ocupación de vía pública (andamio/grúa en calle)',
          totalEur: costPublicWay
        });
      }
      if (costWaste > 0) {
        items.push({
          category: 'permits',
          group: 'ayuntamiento',
          description: 'Fianza / Gestión de residuos RCD',
          totalEur: costWaste
        });
      }

      items.push({
        category: 'permits',
        group: 'distribuidora',
        description: isDistribuidoraExempt
          ? (isOffGrid
              ? 'Acceso y conexión Distribuidora (Exento: instalación aislada)'
              : (isZeroSurplus
                  ? 'Acceso y conexión Distribuidora (Exento: sin excedentes <100 kW)'
                  : 'Acceso y conexión Distribuidora (Exento: ≤15 kW suelo urbano)'))
          : 'Tasa estudio técnico de acceso y conexión (Distribuidora >15 kW)',
        totalEur: costAccessStudy
      });

      return {
        powerKw: powerKw,
        totalKwp: totalKwp,
        totalAcKw: totalAcKw,
        isOffGrid: isOffGrid,
        isZeroSurplus: isZeroSurplus,
        hasSurplus: hasSurplus,
        isDistribuidoraExempt: isDistribuidoraExempt,
        costProj: costProj,
        costSup: costSup,
        costCie: costCie,
        costIndustria: costIndustria,
        costOca: costOca,
        costAdminAuth: costAdminAuth,
        costUrban: costUrban,
        costIcio: costIcio,
        icioRatePct: icioRatePct,
        costPublicWay: costPublicWay,
        costWaste: costWaste,
        costAccessStudy: costAccessStudy,
        avalRatePerKw: avalRate,
        refundableAvalEur: refundableAvalEur,
        engineeringTotalEur: engineeringTotalEur,
        permitsTotalEur: permitsTotalEur,
        turnkeyTotalEur: turnkeyTotalEur,
        adminFeesAndCertsEur: adminFeesAndCertsEur,
        items: items
      };
    },

    getActiveManufacturer: function(polyIdx) {
      if (typeof polyIdx === 'number' && root.WP && root.WP.polylines && root.WP.polylines[polyIdx]) {
        return root.WP.polylines[polyIdx].structureManufacturer || activeGlobalManufacturer;
      }
      return activeGlobalManufacturer;
    },

    setActiveManufacturer: function(mfgId, polyIdx) {
      if (!structuresState[mfgId]) return;
      if (typeof polyIdx === 'number' && root.WP && root.WP.polylines && root.WP.polylines[polyIdx]) {
        root.WP.polylines[polyIdx].structureManufacturer = mfgId;
      } else {
        activeGlobalManufacturer = mfgId;
      }
      if (root.BOMTreeEngine && typeof root.BOMTreeEngine.refresh === 'function') {
        root.BOMTreeEngine.refresh();
      }
    },

    setPolyManufacturer: function(polyIdx, mfgId) {
      if (!structuresState[mfgId]) return;
      if (typeof polyIdx === 'number' && root.WP && root.WP.polylines && root.WP.polylines[polyIdx]) {
        root.WP.polylines[polyIdx].structureManufacturer = mfgId;
      }
      if (root.BOMTreeEngine && typeof root.BOMTreeEngine.refresh === 'function') {
        root.BOMTreeEngine.refresh();
      }
      if (root.showStatus) {
        root.showStatus('FABRICANTE DE ESTRUCTURA (FALDÓN #' + ((polyIdx || 0) + 1) + '): ' + (structuresState[mfgId] ? structuresState[mfgId].brand.toUpperCase() : mfgId), 2000);
      }
    },

    updatePrice: function(mfgId, field, value) {
      if (!structuresState[mfgId]) return;
      const num = parseFloat(value);
      if (!isNaN(num) && num >= 0) {
        structuresState[mfgId][field] = num;
        saveStructuresState();
      }
    },

    updateInstallationCost: function(category, field, value) {
      if (!installationCostsState[category]) return;
      const num = parseFloat(value);
      if (!isNaN(num) && num >= 0) {
        installationCostsState[category][field] = num;
        saveInstallationCostsState();
      }
    },

    resetStructures: function() {
      structuresState = JSON.parse(JSON.stringify(DEFAULT_STRUCTURES));
      saveStructuresState();
      this.renderStructuresCatalogUI();
      if (root.showStatus) root.showStatus('CATÁLOGO DE ESTRUCTURAS RESTAURADO', 2000);
    },

    resetInstallationCosts: function() {
      installationCostsState = JSON.parse(JSON.stringify(DEFAULT_INSTALLATION_COSTS));
      saveInstallationCostsState();
      this.renderInstallationCostsUI();
      if (root.showStatus) root.showStatus('COSTES DE INSTALACIÓN RESTAURADOS', 2000);
    },

    // ── 5. RENDERIZADO DE INTERFAZ EN EL MODAL DE EQUIPOS ─────────────────────
    
    getStructurePartItem: function(partKey) {
      const currentMfg = activeGlobalManufacturer || 'sunfer';
      const mfg = structuresState[currentMfg] || structuresState.sunfer;
      const partNames = {
        railPricePerMeter: 'Perfil carril guía de aluminio 40x40 EN AW-6063 T6 (m lineal)',
        splicePrice: 'Pieza corredera de empalme de carril con tornillos Inox A2',
        tileHookPrice: 'Salvatejas regulable Inox A2 (cubierta teja)',
        sheetScrewPrice: 'Tornillo autorroscante bimetálico EPDM (cubierta chapa)',
        trianglePrice: 'Escuadra A-Frame de aluminio premontada (plana/suelo)',
        ballastBlockPrice: 'Bloque prefabricado de hormigón para lastre',
        endClampPrice: 'Grapa final de aluminio anodizado (End Clamp)',
        midClampPrice: 'Grapa intermedia con puesta a tierra (Mid Clamp)',
        tieBarPrice: 'Viga riostra horizontal de arriostramiento'
      };
      if (mfg && mfg[partKey] !== undefined) {
        return {
          id: partKey,
          brand: mfg.brand,
          model: partNames[partKey] || partKey,
          price: mfg[partKey],
          partKey: partKey,
          mfgId: currentMfg
        };
      }
      return null;
    },

    saveStructurePartItem: function(partKey, price) {
      const currentMfg = activeGlobalManufacturer || 'sunfer';
      if (structuresState[currentMfg] && structuresState[currentMfg][partKey] !== undefined) {
        const num = parseFloat(price);
        if (!isNaN(num) && num >= 0) {
          structuresState[currentMfg][partKey] = num;
          saveStructuresState();
          this.renderStructuresCatalogUI();
          return true;
        }
      }
      return false;
    },

    getInstallationCostItem: function(itemKey) {
      const parts = itemKey.split('.');
      if (parts.length === 2) {
        const cat = parts[0];
        const field = parts[1];
        if (installationCostsState[cat] && installationCostsState[cat][field] !== undefined) {
          const names = {
            'labor.mechanicalHoursPerPanel': 'Mano de Obra: Montaje mecánico (h/mód)',
            'labor.electricalHoursPerPanel': 'Mano de Obra: Conexionado eléctrico DC/AC (h/mód)',
            'labor.commissioningHoursFixed': 'Mano de Obra: Puesta en marcha fija (h)',
            'labor.hourlyRate': 'Mano de Obra: Tarifa horaria oficial (€/h)',
            'engineering.technicalProject': 'Ingeniería: MTD (≤10 kW) / Proyecto Visado (>10 kW) (€)',
            'engineering.siteSupervision': 'Ingeniería: Dirección facultativa de obra >10 kW (€)',
            'engineering.cieResidential': 'Industria: Boletín eléctrico CIE ≤10 kW (€ · 50–250 €)',
            'engineering.cieMedium': 'Industria: Boletín eléctrico CIE >10 kW (€ · 50–250 €)',
            'engineering.industriaRateBase': 'Industria CCAA: Tasa registro base MTD (€ · 15–160 €)',
            'engineering.ocaInspection100': 'Industria: Inspección inicial OCA >100 kW (€ · 400–900 €)',
            'engineering.adminAuth100': 'Administración: Autorización AAP/AAC >100 kW (€ · 1.500–4.000 €)',
            'engineering.adminCIE': 'Ingeniería: Tramitación legal / CIE legacy (€)',
            'permits.urbanPermitFixed': 'Ayuntamiento: Tasa urbanística fija (€ · 30–150 €)',
            'permits.publicWayFee': 'Ayuntamiento: Ocupación vía pública (€ · 50–200 €)',
            'permits.wasteDeposit': 'Ayuntamiento: Fianza de gestión de residuos RCD (€)',
            'permits.urbanPermitRatePct': 'Ayuntamiento: Impuesto ICIO (% sobre PEM · 2–4%)',
            'permits.accessStudyFee15to100': 'Distribuidora: Estudio acceso y conexión >15 kW (€ · 100–300 €)',
            'permits.accessAvalPerKw': 'Distribuidora: Aval económico reembolsable (>15 kW c/ exc. €/kW)',
            'auxiliary.lifelineSafety': 'Seguridad: Línea de vida provisional y EPIs (€)',
            'auxiliary.scaffoldingLift': 'Seguridad: Medios auxiliares (andamio/elevador) (€)',
            'smallMaterials.perPanelSmallMaterials': 'Material: Pequeño material eléctrico (€/mód)'
          };
          return {
            id: itemKey,
            brand: 'Instalación & Soft Costs',
            model: names[itemKey] || itemKey,
            price: installationCostsState[cat][field],
            category: cat,
            field: field
          };
        }
      }
      return null;
    },

    saveInstallationCostItem: function(itemKey, value) {
      const parts = itemKey.split('.');
      if (parts.length === 2) {
        const cat = parts[0];
        const field = parts[1];
        if (installationCostsState[cat] && installationCostsState[cat][field] !== undefined) {
          const num = parseFloat(value);
          if (!isNaN(num) && num >= 0) {
            installationCostsState[cat][field] = num;
            saveInstallationCostsState();
            this.renderInstallationCostsUI();
            return true;
          }
        }
      }
      return false;
    },

    renderStructuresCatalogUI: function(container) {
      const pane = container || document.getElementById('cat-pane-structures');
      if (!pane) return;

      const currentMfg = activeGlobalManufacturer || 'sunfer';
      const mfg = structuresState[currentMfg] || structuresState.sunfer;

      let html = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:11px;font-weight:700;color:var(--text-slate-300);">FABRICANTE ACTIVO:</span>
            <div style="display:flex;gap:4px;">
              ${Object.keys(structuresState).map(k => {
                const s = structuresState[k];
                const isActive = (k === currentMfg);
                return `
                  <button type="button" class="cat-btn ${isActive ? 'cat-btn-edit' : ''}" style="padding:4px 10px;font-size:10px;${isActive ? 'background:rgba(56,189,248,0.2);color:#38BDF8;' : 'color:#94A3B8;'}" onclick="RAStructureCatalog.setActiveManufacturer('${k}'); RAStructureCatalog.renderStructuresCatalogUI();">
                    ${s.brand}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
          <button type="button" class="cat-btn" style="color:var(--text-slate-400);font-size:10px;" onclick="RAStructureCatalog.resetStructures()">
            ↩ Restaurar Precios Fábrica
          </button>
        </div>

        <div style="background:rgba(30,41,59,0.3);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:12px;margin-bottom:14px;">
          <div style="font-weight:800;font-size:12px;color:#fff;margin-bottom:2px;">${mfg.brand} (${mfg.country})</div>
          <div style="font-size:10px;color:var(--text-slate-400);">${mfg.description}</div>
        </div>

        <div class="cat-table-wrap">
          <table class="cat-table">
            <thead>
              <tr>
                <th style="width:40%;">Componente / Partida Técnica</th>
                <th style="text-align:center;width:10%;">Unidad</th>
                <th style="text-align:center;width:25%;">Formato Comercial</th>
                <th style="text-align:center;width:12%;">Precio (€)</th>
                <th style="text-align:right;width:13%;">Acciones</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><b>Perfil carril guía de aluminio 40x40 EN AW-6063 T6</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">m lineal</span></td>
                <td style="text-align:center;color:#38BDF8;">Barras de ${mfg.barLengthM.toFixed(2)} m (${(mfg.railPricePerMeter * mfg.barLengthM).toFixed(2)} €/barra)</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.railPricePerMeter.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Pieza corredera de empalme de carril con tornillos Inox A2</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Kit unión con prisioneros</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.splicePrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Salvatejas regulable Inox A2 (cubierta teja)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Regulable con tirafondos forjado</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.tileHookPrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Tornillo autorroscante bimetálico EPDM (cubierta chapa)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Fijación greca cubierta chapa</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.sheetScrewPrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Escuadra A-Frame de aluminio premontada (plana/suelo)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Triángulo 15º / 30º con tornillería</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.trianglePrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Bloque prefabricado de hormigón para lastre (cubierta plana)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:#38BDF8;">Masa: ${(mfg.ballastBlockWeightKg || 45).toFixed(0)} kg</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.ballastBlockPrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Grapa final de aluminio anodizado (End Clamp)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Extremos de fila de módulos</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.endClampPrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
              <tr>
                <td><b>Grapa intermedia con puesta a tierra (Mid Clamp)</b></td>
                <td style="text-align:center;"><span class="cat-badge cat-badge-blue">ud</span></td>
                <td style="text-align:center;color:var(--text-slate-400);">Unión entre paneles contiguos</td>
                <td style="text-align:center;font-weight:bold;color:#FBBF24;">${mfg.midClampPrice.toFixed(2)} €</td>
                <td style="text-align:right;">
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      `;

      pane.innerHTML = html;
      if (typeof lucide !== 'undefined' && lucide.createIcons) {
        try { lucide.createIcons(); } catch(e){}
      }
    },

    renderInstallationCostsUI: function(container) {
      const pane = container || document.getElementById('cat-pane-installation_costs');
      if (!pane) return;

      const costs = installationCostsState;
      const totalPanels = (root.allRenderedPanels && root.allRenderedPanels.length > 0) ? root.allRenderedPanels.length : 12;

      const mechH = parseFloat((totalPanels * costs.labor.mechanicalHoursPerPanel).toFixed(1));
      const elecH = parseFloat((totalPanels * costs.labor.electricalHoursPerPanel).toFixed(1));
      const commH = costs.labor.commissioningHoursFixed;
      const totalH = parseFloat((mechH + elecH + commH).toFixed(1));
      const laborTotal = parseFloat((totalH * costs.labor.hourlyRate).toFixed(2));

      const regPreview = this.computeRegulatoryPermitsBreakdown({
        totalPanels: totalPanels,
        totalKwp: totalPanels * 0.45,
        totalAcKw: totalPanels * 0.45,
        pemBaseEur: totalPanels * 400,
        instCosts: costs
      });
      const engTotal = regPreview.engineeringTotalEur;
      const permitsTotal = regPreview.permitsTotalEur;
      const auxTotal = costs.auxiliary.lifelineSafety + costs.auxiliary.scaffoldingLift;
      const smallMatTotal = parseFloat((totalPanels * costs.smallMaterials.perPanelSmallMaterials).toFixed(2));

      let html = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="font-size:11px;font-weight:700;color:var(--text-slate-300);">
            DESGLOSE ECONÓMICO DE MANO DE OBRA, INGENIERÍA Y TRAMITACIÓN LEGAL (ESPAÑA)
          </div>
          <button type="button" class="cat-btn" style="color:var(--text-slate-400);font-size:10px;" onclick="RAStructureCatalog.resetInstallationCosts()">
            ↩ Restaurar Valores Fábrica
          </button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;">
          
          <!-- Bloque 1: Mano de Obra -->
          <div style="background:rgba(30,41,59,0.3);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-weight:800;font-size:11.5px;color:#38BDF8;">👷 Mano de Obra Especialista</span>
              <span class="cat-badge cat-badge-cyan">${laborTotal.toFixed(2)} €</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Montaje mecánico estructura:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.labor.mechanicalHoursPerPanel} h/mód</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Conexionado eléctrico DC/AC:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.labor.electricalHoursPerPanel} h/mód</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Puesta en marcha y verificación:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.labor.commissioningHoursFixed} h fijas</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px dashed rgba(255,255,255,0.1);padding-top:6px;">
                <span style="color:#F59E0B;font-weight:700;">Tarifa horaria oficial:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:11px;color:#F59E0B;font-weight:bold;">${costs.labor.hourlyRate.toFixed(2)} €/h</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
            </div>
          </div>

          <!-- Bloque 2: Ingeniería, Industria / CCAA y Autorizaciones -->
          <div style="background:rgba(30,41,59,0.3);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-weight:800;font-size:11.5px;color:#A78BFA;">📐 Ingeniería, CIE &amp; Industria</span>
              <span class="cat-badge cat-badge-purple">${engTotal.toFixed(2)} €</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">MTD (≤10 kW) / Base Proyecto:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.technicalProject.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Dirección facultativa (&gt;10 kW):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.siteSupervision.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Boletín CIE (≤10 kW / &gt;10 kW):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.cieResidential.toFixed(0)} / ${costs.engineering.cieMedium.toFixed(0)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Tasa registro Industria CCAA:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.industriaRateBase.toFixed(2)} € (15–160€)</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Inspección OCA (&gt;100 kW):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.ocaInspection100.toFixed(0)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Autorización AAP/AAC (&gt;100 kW):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.engineering.adminAuth100.toFixed(0)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
            </div>
          </div>

          <!-- Bloque 3: Ayuntamiento y Distribuidora (Opción 2 Llave en Mano) -->
          <div style="background:rgba(30,41,59,0.3);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-weight:800;font-size:11.5px;color:#F59E0B;">🏛️ Ayuntamiento &amp; Distribuidora</span>
              <span class="cat-badge cat-badge-amber">${permitsTotal.toFixed(2)} €</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Tasa urbanística (30–150 €):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.permits.urbanPermitFixed.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Impuesto ICIO (% s/ PEM · bonif. 95%):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.permits.urbanPermitRatePct.toFixed(2)} %</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Ocupación vía pública (50–200 €):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.permits.publicWayFee.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Fianza residuos RCD:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.permits.wasteDeposit.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Estudio acceso (&gt;15 kW c/ exc.):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.permits.accessStudyFee15to100.toFixed(0)} € (100–300€)</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Aval reembolsable (&gt;15 kW c/ exc.):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#FBBF24;font-weight:600;">${costs.permits.accessAvalPerKw.toFixed(0)} €/kW (fuera CAPEX)</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
            </div>
          </div>

          <!-- Bloque 4: Medios Auxiliares y Seguridad -->
          <div style="background:rgba(30,41,59,0.3);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-weight:800;font-size:11.5px;color:#10B981;">🦺 Seguridad y Pequeño Material</span>
              <span class="cat-badge cat-badge-emerald">${(auxTotal + smallMatTotal).toFixed(2)} €</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Línea de vida provisional y EPIs:</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.auxiliary.lifelineSafety.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="color:var(--text-slate-300);">Medios auxiliares (andamio / elevador):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.auxiliary.scaffoldingLift.toFixed(2)} €</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px dashed rgba(255,255,255,0.1);padding-top:6px;">
                <span style="color:var(--text-slate-300);">Pequeño material eléctrico (${totalPanels} mód.):</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:10.5px;color:#fff;font-weight:600;">${costs.smallMaterials.perPanelSmallMaterials.toFixed(2)} €/mód</span>
                  <button class="cat-btn cat-btn-edit cat-btn-icon" title="Editar precio"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                </div>
              </div>
            </div>
          </div>

        </div>
      `;

      pane.innerHTML = html;
      if (typeof lucide !== 'undefined' && lucide.createIcons) {
        try { lucide.createIcons(); } catch(e){}
      }
    }
  };

  root.RAStructureCatalog = RAStructureCatalog;

})(typeof window !== 'undefined' ? window : this);
