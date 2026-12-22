/**
 * ============================================================================
 * CATÁLOGO TÉCNICO Y DESPIECE OFICIAL: SUNFER 38V (Terreno · Hormigón · 20°)
 * Fuente: Manual AMK-38V-Ground-Concrete_ES.pdf (R3-01/25 · 04/2024)
 * Exporta: window.RASunfer38V
 * ============================================================================
 */
(function (global) {
  'use strict';

  const SPECS = {
    id: 'sunfer_38v',
    brand: 'Sunfer Estructuras',
    model: '38V (Terreno · Hormigón)',
    revision: 'R3-01/25 (04/2024)',
    tiltDeg: 20,
    layout: '2V (2 filas en vertical)',
    frontPillarHeightM: 3.00,
    rearPillarHeightM: 3.76,
    beamLengthM: 3.60,
    pillarAxisDistanceM: 2.086,
    basePlateM: 0.25,
    boltsPerPlate: 8,
    maxModuleLengthM: 2.279,
    maxModuleWidthM: 1.150,
    moduleThicknessMinMm: 28,
    moduleThicknessMaxMm: 40,
    interModuleGapM: 0.02,
    materialAlloy: 'Aluminio EN AW 6005A T6',
    fastenersAlloy: 'Acero Inox A2-70',
    concreteGrade: 'HA-25 (armadura B400S Ø12 / 280 mm)',
    groundBearingPressureKgCm2: 3.0,
    footingFrontM: { l: 1.45, w: 1.45, h: 0.35 },
    footingRearM: { l: 1.65, w: 1.65, h: 0.40 },
    footingFrontVolM3: Number((1.45 * 1.45 * 0.35).toFixed(4)),
    footingRearVolM3: Number((1.65 * 1.65 * 0.40).toFixed(4)),
    certifications: ['ISO 9001', 'ISO 14001', 'UNE-EN 1090', 'CE']
  };

  // Despiece unitario exacto por kit (Página 4 del manual oficial)
  const KITS = {
    BASE: { panels: 8,  TR38V: 2, S10: 8, S11: 12, UG7: 0, G7_1200: 0, G7_2400: 0, G7_3600: 0, G7_4800: 4, S13: 20 },
    A1:   { panels: 2,  TR38V: 0, S10: 0, S11: 4,  UG7: 4, G7_1200: 4, G7_2400: 0, G7_3600: 0, G7_4800: 0, S13: 4  },
    A2:   { panels: 4,  TR38V: 1, S10: 0, S11: 8,  UG7: 4, G7_1200: 0, G7_2400: 4, G7_3600: 0, G7_4800: 0, S13: 8  },
    A3:   { panels: 6,  TR38V: 1, S10: 0, S11: 12, UG7: 4, G7_1200: 0, G7_2400: 0, G7_3600: 4, G7_4800: 0, S13: 12 },
    A4:   { panels: 8,  TR38V: 1, S10: 0, S11: 16, UG7: 4, G7_1200: 0, G7_2400: 0, G7_3600: 0, G7_4800: 8, S13: 16 }
  };

  // Tabla 1 - Cargas máximas admisibles (km/h viento → kg/m² nieve) (Página 10)
  const LOAD_TABLE = {
    8:  { wind110: 115, wind130: 99,  wind150: 57  },
    10: { wind110: 21,  wind130: 21,  wind150: 21  },
    12: { wind110: 142, wind130: 130, wind150: 110 },
    14: { wind110: 78,  wind130: 49,  wind150: null },
    16: { wind110: 21,  wind130: 21,  wind150: 21  },
    18: { wind110: 86,  wind130: 62,  wind150: 21  },
    20: { wind110: 53,  wind130: 21,  wind150: null }
  };

  // Precios de referencia editables (el PDF oficial no incluye tarifas)
  const DEFAULT_PRICING = {
    TR38V: 295.0,
    S10: 4.5,
    S11: 4.8,
    UG7: 11.5,
    G7_1200: 19.0,
    G7_2400: 36.0,
    G7_3600: 52.0,
    G7_4800: 68.0,
    S13: 1.8,
    concretePerM3: 135.0
  };

  /**
   * Descompone una mesa 2V de N módulos en la combinación oficial de kits BASE + A1..A4.
   */
  function _solveSingleTable(nMods) {
    const out = { BASE: 0, A1: 0, A2: 0, A3: 0, A4: 0 };
    if (nMods <= 0) return out;
    out.BASE = 1;
    let rem = Math.max(0, nMods - 8);
    if (rem === 0) return out;
    if (rem === 2) { out.A1 = 1; return out; }
    if (rem === 4) { out.A2 = 1; return out; }
    if (rem === 6) { out.A3 = 1; return out; }
    if (rem === 8) { out.A4 = 1; return out; }
    if (rem === 10) { out.A3 = 1; out.A2 = 1; return out; }
    if (rem === 12) { out.A4 = 1; out.A2 = 1; return out; }
    while (rem >= 8) { out.A4++; rem -= 8; }
    if (rem >= 6) { out.A3++; rem -= 6; }
    else if (rem >= 4) { out.A2++; rem -= 4; }
    else if (rem > 0) { out.A1++; }
    return out;
  }

  function computeKitBOM(panelCount, pricingOverrides) {
    const n = Math.max(0, Math.round(Number(panelCount) || 0));
    if (n === 0) {
      return {
        panelCount: 0,
        tables: 0,
        kits: { BASE: 0, A1: 0, A2: 0, A3: 0, A4: 0 },
        parts: { TR38V: 0, S10: 0, S11: 0, UG7: 0, G7_1200: 0, G7_2400: 0, G7_3600: 0, G7_4800: 0, S13: 0 },
        portals: 0,
        anchorBolts: 0,
        concreteFrontM3: 0,
        concreteRearM3: 0,
        concreteTotalM3: 0,
        structureCostEur: 0,
        concreteCostEur: 0,
        totalCostEur: 0,
        summaryLabel: 'Sunfer 38V (0 módulos)'
      };
    }

    const pricing = Object.assign({}, DEFAULT_PRICING, pricingOverrides || {});
    const totalKits = { BASE: 0, A1: 0, A2: 0, A3: 0, A4: 0 };

    // Dividir en mesas de hasta 20 módulos (límite de tabla oficial Sunfer 38V)
    const tableSizes = [];
    let left = n;
    while (left > 20) {
      tableSizes.push(20);
      left -= 20;
    }
    tableSizes.push(left);

    tableSizes.forEach(sz => {
      const k = _solveSingleTable(sz);
      Object.keys(totalKits).forEach(key => { totalKits[key] += k[key]; });
    });

    const parts = { TR38V: 0, S10: 0, S11: 0, UG7: 0, G7_1200: 0, G7_2400: 0, G7_3600: 0, G7_4800: 0, S13: 0 };
    Object.keys(totalKits).forEach(kitKey => {
      const qty = totalKits[kitKey];
      if (!qty) return;
      const def = KITS[kitKey];
      Object.keys(parts).forEach(pKey => {
        parts[pKey] += (def[pKey] || 0) * qty;
      });
    });

    const portals = parts.TR38V;
    const anchorBolts = portals * 2 * SPECS.boltsPerPlate;
    const concreteFrontM3 = Number((portals * SPECS.footingFrontVolM3).toFixed(2));
    const concreteRearM3 = Number((portals * SPECS.footingRearVolM3).toFixed(2));
    const concreteTotalM3 = Number((concreteFrontM3 + concreteRearM3).toFixed(2));

    const structureCostEur = Math.round(
      parts.TR38V * pricing.TR38V +
      parts.S10 * pricing.S10 +
      parts.S11 * pricing.S11 +
      parts.UG7 * pricing.UG7 +
      parts.G7_1200 * pricing.G7_1200 +
      parts.G7_2400 * pricing.G7_2400 +
      parts.G7_3600 * pricing.G7_3600 +
      parts.G7_4800 * pricing.G7_4800 +
      parts.S13 * pricing.S13
    );
    const concreteCostEur = Math.round(concreteTotalM3 * pricing.concretePerM3);

    const kitPartsTxt = Object.keys(totalKits)
      .filter(k => totalKits[k] > 0)
      .map(k => `${totalKits[k]}× ${k}`)
      .join(' + ');

    return {
      panelCount: n,
      tables: tableSizes.length,
      tableSizes: tableSizes,
      kits: totalKits,
      parts: parts,
      portals: portals,
      anchorBolts: anchorBolts,
      concreteFrontM3: concreteFrontM3,
      concreteRearM3: concreteRearM3,
      concreteTotalM3: concreteTotalM3,
      structureCostEur: structureCostEur,
      concreteCostEur: concreteCostEur,
      totalCostEur: structureCostEur + concreteCostEur,
      summaryLabel: `Sunfer 38V · ${kitPartsTxt} (${portals} pórticos · ${concreteTotalM3} m³ HA-25)`
    };
  }

  function getLoadLimits(tableSize) {
    const sz = Math.round(Number(tableSize) || 8);
    return LOAD_TABLE[sz] || null;
  }

  function checkModuleCompatibility(mod) {
    if (!mod) return { compatible: true, warnings: [] };
    const l = Number(mod.l || mod.largo || mod.lengthM) || 0;
    const w = Number(mod.w || mod.ancho || mod.widthM) || 0;
    const warnings = [];
    if (l > SPECS.maxModuleLengthM) {
      warnings.push(`Largo ${l.toFixed(3)} m supera el máx. Sunfer 38V (${SPECS.maxModuleLengthM} m).`);
    }
    if (w > SPECS.maxModuleWidthM) {
      warnings.push(`Ancho ${w.toFixed(3)} m supera el máx. Sunfer 38V (${SPECS.maxModuleWidthM} m).`);
    }
    return { compatible: warnings.length === 0, warnings };
  }

  global.RASunfer38V = {
    SPECS,
    KITS,
    LOAD_TABLE,
    DEFAULT_PRICING,
    computeKitBOM,
    getLoadLimits,
    checkModuleCompatibility
  };
})(typeof window !== 'undefined' ? window : globalThis);
