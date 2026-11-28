/**
 * tests/test-engineering-benchmark.js
 * Benchmark de ingeniería fotovoltaica:
 * 1. Validación PVGIS Madrid (yield específico y PR).
 * 2. Sensibilidad física al albedo (teja 0.20 vs membrana TPO blanca 0.65).
 * 3. Detección de ficha de módulo incompleta y SSOT en electrical-engine.js.
 * 4. Ejecución completa de solar-worker.js (sweep-and-prune + bitmask + bifacial).
 * 5. Modelo físico de ciclos de batería en Paquete 3 de financials.js.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.document = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} })
};
global.SOLAR_ENGINE_CONSTANTS = { T_MIN_SPAIN: -10, T_AMB_MAX_SPAIN: 40, RHO_CU_90: 0.023 };

vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/radiation-engine.js'), 'utf8'), { filename: 'radiation-engine.js' });
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/solar-engine.js'), 'utf8'), { filename: 'solar-engine.js' });
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/electrical-engine.js'), 'utf8'), { filename: 'electrical-engine.js' });

console.log('═════════════════════════════════════════════════════════════════════');
console.log('☀️ TEST SUITE: BENCHMARK DE INGENIERÍA FOTOVOLTAICA (PVGIS / IEC / FIN)');
console.log('═════════════════════════════════════════════════════════════════════');

// 1. Benchmark PVGIS Madrid (40.42°N, -3.70°W, 30° Sur, 10 kWp)
const madridBase = runPhysicalModel(10.0, 40.42, -3.70, 30, 180, { potencia: 500, tecnologia: 'N-Type TOPCon', albedo: 0.20 });
const specificYield = madridBase.annualKWh / 10.0;
assert.ok(specificYield >= 1500 && specificYield <= 1700, `Madrid 30°S específico fuera de rango PVGIS ajustado (1500-1700): ${specificYield} kWh/kWp`);
assert.ok(madridBase.PR >= 0.78 && madridBase.PR <= 0.87, `Madrid PR fuera de rango: ${madridBase.PR}`);
console.log(`  ✓ PASS [1/5]: Madrid 30°S = ${specificYield.toFixed(0)} kWh/kWp/año · PR = ${(madridBase.PR * 100).toFixed(1)}%`);

// 2. Sensibilidad al Albedo (0.20 teja vs 0.65 membrana blanca TPO)
const madridWhiteRoof = runPhysicalModel(10.0, 40.42, -3.70, 30, 180, { potencia: 500, tecnologia: 'N-Type TOPCon', albedo: 0.65 });
assert.ok(madridWhiteRoof.annualKWh > madridBase.annualKWh, `Albedo 0.65 (${madridWhiteRoof.annualKWh}) debe producir más que 0.20 (${madridBase.annualKWh})`);
const albedoGainPct = ((madridWhiteRoof.annualKWh - madridBase.annualKWh) / madridBase.annualKWh) * 100;
assert.ok(albedoGainPct >= 1.5 && albedoGainPct <= 6.0, `Ganancia por albedo 0.65 en 30° debe ser realista (1.5-6%): ${albedoGainPct.toFixed(2)}%`);
console.log(`  ✓ PASS [2/5]: Albedo 0.20 -> 0.65 incrementa producción en +${albedoGainPct.toFixed(2)}%`);

// 3. Validación de ficha incompleta + SSOT en electrical-engine.js (solo tensiones en límites MPPT)
const incompleteLimits = global.RA.Electrical.calculateDynamicMPPTStringLimits({ potencia: 550 }, { Vmax: 1000, VmpptMin: 200, VmpptMax: 850 });
assert.strictEqual(incompleteLimits.usedFallbackModuleSpecs, true, 'Debe detectar ficha incompleta cuando falta Voc/Vmp');
assert.ok(incompleteLimits.missingModuleFields.includes('Voc') && incompleteLimits.missingModuleFields.includes('Vmp'));

const voltageOnlyMod = { potencia: 550, voc: 49.8, vmp: 41.6 };
const voltageOnlyLimits = global.RA.Electrical.calculateDynamicMPPTStringLimits(voltageOnlyMod, { Vmax: 1000, VmpptMin: 200, VmpptMax: 850 });
assert.strictEqual(voltageOnlyLimits.usedFallbackModuleSpecs, false, 'Límites MPPT solo necesitan Voc/Vmp; no deben alertar por falta de Isc/Imp');

const completeMod = { potencia: 550, voc: 49.8, vmp: 41.6, isc: 13.98, imp: 13.22, betaVoc: -0.0026, gammaPmp: -0.0030 };
const completeLimits = global.RA.Electrical.calculateDynamicMPPTStringLimits(completeMod, { Vmax: 1000, VmpptMin: 200, VmpptMax: 850 }, { Tmin: -10, TmaxCell: 65 });
assert.strictEqual(completeLimits.usedFallbackModuleSpecs, false, 'Con ficha completa no debe marcar fallback');

global.solarProjectConfig = { selectedInverterId: 'inv-test-10', autoSizing: { inverters: { count: 1 } } };
global.equipmentCatalog = {
  inverters: [{ id: 'inv-test-10', kw: 10, vDcMax: 1000, vMpptMin: 200, vMpptMax: 850, mppt: 2, inputsPerMppt: 2, maxIscPerMppt: 40 }],
  batteries: [{ id: 'bat-10', kwh: 10.2, price: 4200, cycles: 6000 }, { id: 'bat-5', kwh: 5.1, price: 2400, cycles: 6000 }]
};
const elecDesign = global.RA.Electrical.computeSizingEngineering({
  numPanels: 20,
  cfg: completeMod,
  tiltDeg: 30,
  azimutDeg: 180,
  latDeg: 40.42
});
assert.strictEqual(elecDesign.usedFallbackModuleSpecs, false);
assert.strictEqual(elecDesign.minModsPerString, completeLimits.Ns_min);
assert.strictEqual(elecDesign.maxModsPerString, completeLimits.Ns_max);
console.log(`  ✓ PASS [3/5]: Validación de ficha y SSOT de límites MPPT [${elecDesign.minModsPerString}, ${elecDesign.maxModsPerString}]`);

// 4. Ejecución aislada de solar-worker.js (sweep-and-prune + bitmask + bifacial albedo)
const workerCtx = {
  self: null,
  importScripts: (relPath) => {
    const clean = relPath.split('?')[0].replace(/^\.\.\//, '');
    const resolved = clean.startsWith('js/') ? clean : path.join('js', clean);
    vm.runInContext(fs.readFileSync(path.join(ROOT, resolved), 'utf8'), workerCtx, { filename: resolved });
  },
  Math, Date, Map, Set, Array, Object, Number, String, Boolean, JSON, Float32Array, Uint8Array, isFinite, isNaN, console
};
workerCtx.self = workerCtx;
vm.createContext(workerCtx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/solar-worker.js'), 'utf8'), workerCtx, { filename: 'solar-worker.js' });

let workerOutput = null;
workerCtx.postMessage = (msg) => {
  if (msg && msg.type === 'DONE') workerOutput = msg;
};

const testPanels = [];
for (let r = 0; r < 2; r++) {
  for (let c = 0; c < 6; c++) {
    testPanels.push({
      id: `p_${r}_${c}`,
      polyIdx: 0,
      layoutIndex: r * 6 + c,
      u: c * 1.2,
      v: r * 2.5,
      w: 1.13,
      h: 2.27,
      wp: 550,
      tiltDeg: 30,
      azDeg: 180,
      coplanar: false,
      clearance: 0.40,
      albedo: 0.55,
      normalENU: { x: 0, y: -Math.sin(30 * Math.PI / 180), z: Math.cos(30 * Math.PI / 180) }
    });
  }
}

const t0 = Date.now();
workerCtx.onmessage({
  data: {
    type: 'START_HEATMAP',
    simGenerationId: 1,
    lat: 40.42,
    lng: -3.70,
    albedo: 0.55,
    resolution: 'high',
    detailedBypass: true,
    panels: testPanels,
    faldones: [{
      polyIdx: 0,
      obstacles2D: [{
        points2D: [{ u: 2.0, v: -1.5 }, { u: 3.0, v: -1.5 }, { u: 3.0, v: -0.8 }, { u: 2.0, v: -0.8 }],
        height: 2.5,
        isBuilding: false
      }],
      interRowEdges: []
    }],
    climaticZone: 'C',
    moduleProps: { wp: 550, noct: 45, gammaCoeff: -0.0030, isBifacial: true, bifacialityFactor: 0.75 }
  }
});
const elapsedMs = Date.now() - t0;

assert.ok(workerOutput && Array.isArray(workerOutput.results) && workerOutput.results.length === 12, 'Worker debe devolver 12 resultados');
const shadedPanel = workerOutput.results.find(r => r.id === 'p_0_2');
const clearPanel = workerOutput.results.find(r => r.id === 'p_1_5');
assert.ok(shadedPanel.annualLossPct > clearPanel.annualLossPct, `Panel junto a obstáculo (${shadedPanel.annualLossPct}%) debe tener más pérdida que panel libre (${clearPanel.annualLossPct}%)`);
assert.ok(elapsedMs < 1500, `Simulación worker demasiado lenta: ${elapsedMs}ms`);
console.log(`  ✓ PASS [4/5]: Worker 192h × 12 paneles en ${elapsedMs}ms (sombreado ${shadedPanel.annualLossPct}% vs libre ${clearPanel.annualLossPct}%)`);

// 5. Paquete 3 financiero basado en catálogo, ciclos reales y techo de consumo nocturno
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/financials.js'), 'utf8'), { filename: 'financials.js' });
assert.ok(typeof RAPricing !== 'undefined' && typeof RAPricing.computeThreePackages === 'function');
const pkgsNoBat = RAPricing.computeThreePackages({
  directCost: 8000,
  marginPct: 20,
  ivaRate: 0.21,
  batCost: 0,
  kwp: 6.0,
  capexBruto: 11616,
  ahorroLuzAnio1: 1400,
  annualYieldKWh: 9600,
  consumoAnual: 5200,
  redKWhAnual: 880,
  autarquiaPct: 45,
  precioRedEUR: 0.20,
  precioCompensacionEUR: 0.05,
  paybackYears: 5.5
});
assert.strictEqual(pkgsNoBat.premium.batPriceEstimated, false);
// Techo nocturno: solo quedan 880 kWh/año sin cubrir -> ahorro extra máximo = 880 * (0.20 - 0.05) = 132 €
assert.strictEqual(pkgsNoBat.premium.ahorroAnual, 1400 + Math.round(880 * 0.15), 'Paquete 3 debe respetar el techo de demanda nocturna no cubierta');
console.log(`  ✓ PASS [5/5]: Paquete 3 (${pkgsNoBat.premium.batKwh} kWh LFP) ahorro=${pkgsNoBat.premium.ahorroAnual}€/año (limitado por demanda nocturna), autarquía=${pkgsNoBat.premium.autarquia}%`);
