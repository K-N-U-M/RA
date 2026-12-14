/**
 * test-installation-planner.js — Pruebas del Motor de Plazos y Cuadrillas de Obra FV
 */
const assert = require('assert');
const planner = require('../js/installation-planner.js');

console.log('⏱️  TEST SUITE: PLANIFICADOR DE OBRA Y CUADRILLAS');

// 1. Caso de referencia: 354 placas coplanares chapa a 10° y 10 m de altura
const industrial = planner.estimate({
  panelCount: 354,
  structureType: 'coplanar_chapa',
  tiltDeg: 10,
  roofHeightM: 10,
  inverterCount: 2,
  batteryCount: 0,
  cableMeters: 500
});
assert.strictEqual(industrial.recommendedCrew, 5, '354 paneles debe recomendar 5 operarios');
assert.strictEqual(industrial.crew, 5);
assert.ok(industrial.workingDays >= 6 && industrial.workingDays <= 8, 'Plazo 354 placas @10m debe estar entre 6 y 8 días (actual: ' + industrial.workingDays + ')');
assert.strictEqual(industrial.phases.length, 4, 'Debe desglosar 4 fases de obra');
assert.ok(industrial.logistics.some((l) => /Grúa/i.test(l)), 'Altura >=8m debe recomendar grúa de izado');
console.log(`✅ Test 1 OK (354 uds @ 10m, 10°): ${industrial.crew} op · ${industrial.daysRange} · ${industrial.totalManHours} h-h`);

// 2. Caso residencial pequeño: 10 placas en teja a 4 m
const residential = planner.estimate({
  panelCount: 10,
  structureType: 'coplanar_teja',
  tiltDeg: 20,
  roofHeightM: 4,
  inverterCount: 1,
  batteryCount: 1,
  cableMeters: 35
});
assert.strictEqual(residential.recommendedCrew, 2, '10 paneles debe recomendar 2 operarios');
assert.ok(residential.workingDays >= 1 && residential.workingDays <= 2.5, 'Residencial 10 placas debe ser ~1-2.5 días (actual: ' + residential.workingDays + ')');
console.log(`✅ Test 2 OK (10 uds teja @ 4m, 20°): ${residential.crew} op · ${residential.daysRange} · ${residential.totalManHours} h-h`);

// 3. Caso vacío: 0 placas
const empty = planner.estimate({ panelCount: 0 });
assert.strictEqual(empty.workingDays, 0);
assert.strictEqual(empty.totalManHours, 0);
console.log('✅ Test 3 OK (0 uds): devuelve 0 días y 0 h-h');

console.log('🎉 TODAS LAS PRUEBAS DEL PLANIFICADOR SUPERADAS (3/3)');
