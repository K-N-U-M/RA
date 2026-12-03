/**
 * tests/test-spanish-permits.js
 * Verifica la alineación normativa española de licencias, certificados, tasas y avales (Opción 2 Llave en Mano):
 *  1. Vivienda estándar (≤10 kW, con excedentes): MTD, CIE, Industria CCAA, Tasa urbanística, ICIO incluido, exento distribuidora/aval. Total permisos+certs ~150-500 €.
 *  2. Nave mediana (15–100 kW con excedentes): Proyecto Visado + DO, CIE, Industria, Tasa urb + ICIO + Vía Pública, Estudio acceso (100-300 €), Aval 40 €/kW fuera de CAPEX.
 *  3. Sin excedentes / Aislada (<100 kW): Exento estudio acceso distribuidora y aval 40 €/kW.
 *  4. Gran planta (>100 kW): Activa OCA (400-900 €) y Autorización Administrativa Previa/Construcción (1.500-4.000 €) + aval 40 €/kW fuera de CAPEX/PEC.
 *  5. BOMTreeEngine integra costes llave en mano sin sumar el aval al PEC ni duplicar tasas.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const rootDir = path.resolve(__dirname, '..');

function createSandbox() {
  const storage = {};
  const sandbox = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    parseFloat,
    parseInt,
    isNaN,
    isFinite,
    Date,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); }
    },
    window: null
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
}

function loadScript(sandbox, relPath) {
  const fullPath = path.join(rootDir, relPath);
  const code = fs.readFileSync(fullPath, 'utf8');
  vm.runInNewContext(code, sandbox, { filename: relPath });
}

const sb = createSandbox();
loadScript(sb, 'js/structure-catalog.js');
loadScript(sb, 'js/bom-tree.js');

const Cat = sb.RAStructureCatalog;
assert(Cat && typeof Cat.computeRegulatoryPermitsBreakdown === 'function', 'computeRegulatoryPermitsBreakdown must exist');

// ── CASO 1: Vivienda estándar ≤10 kW (5 kWp / 5 kW AC, 12 paneles, PEM 4.500 €) ──
const resRes = Cat.computeRegulatoryPermitsBreakdown({
  totalKwp: 5.0,
  totalAcKw: 5.0,
  totalPanels: 12,
  pemBaseEur: 4500,
  gridSurplusMode: true,
  isOffGrid: false
});
assert.strictEqual(resRes.costSup, 0, 'Vivienda ≤10 kW no requiere Dirección Facultativa de ingeniero');
assert.strictEqual(resRes.costOca, 0, 'Vivienda ≤10 kW no requiere OCA');
assert.strictEqual(resRes.costAdminAuth, 0, 'Vivienda ≤10 kW no requiere AAP/AAC');
assert.strictEqual(resRes.costAccessStudy, 0, 'Vivienda ≤15 kW exenta de estudio acceso');
assert.strictEqual(resRes.refundableAvalEur, 0, 'Vivienda ≤15 kW exenta de aval 40 €/kW');
assert(resRes.costCie >= 50 && resRes.costCie <= 250, 'CIE debe estar entre 50 y 250 €');
assert(resRes.costIndustria >= 15 && resRes.costIndustria <= 160, 'Tasa Industria debe estar entre 15 y 160 €');
assert(resRes.costUrban >= 30 && resRes.costUrban <= 150, 'Tasa urbanística debe estar entre 30 y 150 €');
assert(resRes.adminFeesAndCertsEur >= 150 && resRes.adminFeesAndCertsEur <= 500,
  `Permisos+certs vivienda deben oscilar 150-500 € (actual: ${resRes.adminFeesAndCertsEur})`);

// ── CASO 2: Nave industrial mediana 30 kWp / 25 kW AC con excedentes (60 paneles, PEM 22.000 €) ──
const resMed = Cat.computeRegulatoryPermitsBreakdown({
  totalKwp: 30.0,
  totalAcKw: 25.0,
  totalPanels: 60,
  pemBaseEur: 22000,
  gridSurplusMode: true,
  isOffGrid: false
});
assert(resMed.costProj >= 950, 'Nave >10 kW requiere Proyecto Técnico Visado ≥950 €');
assert(resMed.costSup >= 250, 'Nave >10 kW requiere Dirección Facultativa ≥250 €');
assert(resMed.costPublicWay >= 50 && resMed.costPublicWay <= 200, 'Vía pública debe estar en 50-200 €');
assert(resMed.costAccessStudy >= 100 && resMed.costAccessStudy <= 300, 'Estudio acceso >15 kW debe estar en 100-300 €');
assert.strictEqual(resMed.refundableAvalEur, 25 * 40, 'Aval >15 kW con excedentes debe ser exactamente 40 €/kW = 1.000 €');
assert.strictEqual(resMed.costOca, 0, 'Nave ≤100 kW no requiere OCA');
assert.strictEqual(resMed.costAdminAuth, 0, 'Nave ≤100 kW no requiere AAP/AAC');
assert(resMed.adminFeesAndCertsEur >= 1000 && resMed.adminFeesAndCertsEur <= 3500,
  `Permisos+certs nave 10-100 kW deben oscilar 1.000-3.000+ € (actual: ${resMed.adminFeesAndCertsEur})`);

// Verificar que turnkeyTotalEur NO incluye el aval reembolsable
const sumItemsMed = resMed.items.reduce((a, b) => a + b.totalEur, 0);
assert(Math.abs(sumItemsMed - resMed.turnkeyTotalEur) < 0.05, 'turnkeyTotalEur debe igualar suma de partidas');
assert(resMed.items.every(it => !String(it.description).includes('Aval')), 'El aval NO debe entrar como partida de gasto CAPEX');

// ── CASO 3: Nave 25 kW AC Aislada o Sin Excedentes (<100 kW) ──
const resOff = Cat.computeRegulatoryPermitsBreakdown({
  totalKwp: 30.0,
  totalAcKw: 25.0,
  totalPanels: 60,
  pemBaseEur: 22000,
  isOffGrid: true
});
assert.strictEqual(resOff.costAccessStudy, 0, 'Instalación aislada exenta de estudio de acceso');
assert.strictEqual(resOff.refundableAvalEur, 0, 'Instalación aislada exenta de aval 40 €/kW');

const resZero = Cat.computeRegulatoryPermitsBreakdown({
  totalKwp: 30.0,
  totalAcKw: 25.0,
  totalPanels: 60,
  pemBaseEur: 22000,
  gridSurplusMode: false,
  isOffGrid: false
});
assert.strictEqual(resZero.costAccessStudy, 0, 'Sin excedentes <100 kW exenta de estudio de acceso');
assert.strictEqual(resZero.refundableAvalEur, 0, 'Sin excedentes <100 kW exenta de aval 40 €/kW');

// ── CASO 4: Gran instalación >100 kW (120 kW AC / 130 kWp, PEM 95.000 €) ──
const resBig = Cat.computeRegulatoryPermitsBreakdown({
  totalKwp: 130.0,
  totalAcKw: 120.0,
  totalPanels: 240,
  pemBaseEur: 95000,
  gridSurplusMode: true,
  isOffGrid: false
});
assert(resBig.costOca >= 400 && resBig.costOca <= 900, 'OCA >100 kW debe estar entre 400 y 900 €');
assert(resBig.costAdminAuth >= 1500 && resBig.costAdminAuth <= 4000, 'AAP/AAC >100 kW debe estar entre 1.500 y 4.000 €');
assert.strictEqual(resBig.refundableAvalEur, 120 * 40, 'Aval >100 kW debe ser 4.800 €');

// ── CASO 5: Integración end-to-end con BOMTreeEngine (Opción 2 PEC + Aval aparte) ──
sb.equipmentCatalog = {
  modules: [{ id: 'm1', brand: 'JA Solar', model: '550W', wp: 550, price: 110, width: 1.13, height: 2.27, efficiency: 21.5 }],
  inverters: [{ id: 'i1', brand: 'Huawei', model: 'SUN2000-25KTL', kw: 25, price: 2100, mppt: 4, phases: 3, maxIscPerMppt: 30 }],
  batteries: [],
  microinverters: []
};
sb.solarProjectConfig = {
  selectedModuleId: 'm1',
  selectedInverterId: 'i1',
  selectedTopology: 'inverter',
  autoSizing: { inverters: { count: 1 } }
};
const panels55 = Array.from({ length: 55 }, (_, i) => ({ id: i + 1, polyIdx: 0, moduleId: 'm1', tilt: 15, azimuth: 180 }));
sb.allRenderedPanels = panels55;
const bomTree = sb.BOMTreeEngine.computeBOMTree({
  WP: { polylines: [{ areaM2: 200, structureType: 'coplanar_chapa', tiltDeg: 15, points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }] }] }
});

assert.strictEqual(bomTree.summary.totalPanels, 55, 'BOM debe contar 55 paneles');
assert(bomTree.summary.municipalTaxesEur > 0, 'BOM debe exponer ICIO estimado en municipalTaxesEur');
assert.strictEqual(bomTree.summary.refundableAvalEur, 25 * 40, 'BOM debe calcular aval 40 €/kW = 1.000 € sobre 25 kW AC');
const hasIcioInSoft = bomTree.laborAndSoftCosts.some(x => String(x.description).includes('ICIO') && x.totalEur === bomTree.summary.municipalTaxesEur);
assert(hasIcioInSoft, 'Opción 2: ICIO debe estar incluido en laborAndSoftCosts y sumado al PEC');
const hasAvalInSoft = bomTree.laborAndSoftCosts.some(x => String(x.description).toLowerCase().includes('aval'));
assert(!hasAvalInSoft, 'Opción 2: Aval NO debe sumarse dentro de laborAndSoftCosts ni al PEC');

console.log('✅ test-spanish-permits.js PASSED (4 regímenes regulatorios + BOM Opción 2 verificados)');
