/**
 * test-wind-moderate-regime.js — Pruebas del recomendador de viento moderado (≤ 5,5 m/s)
 */
const assert = require('assert');

global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {} };

require('../js/wind/wind-catalog.js');

console.log('💨 TEST SUITE: RECOMENDADOR DE VIENTO MODERADO (CATÁLOGO EÓLICO)');

const catalog = global.RAWindCatalog;
const all = catalog.getAll();
assert.ok(all.length >= 4, 'El catálogo debe contener turbinas por defecto');

// 1. En viento moderado (4.2 m/s), turbinas con cut-in <= 2.5 y >= 3.2 m2/kW deben marcarse recomendadas
const enair10 = catalog.getById('enair-10l');
const fitEnair10 = catalog.evaluateModerateWindFit(enair10, 4.2);
assert.strictEqual(fitEnair10.isModerateRegime, true);
assert.strictEqual(fitEnair10.isRecommended, true, 'Enair 10L (cut-in 2.0, 3.63 m2/kW) debe recomendarse en viento moderado');

const kliux100 = catalog.getById('kliux-winds-100');
const fitKliux100 = catalog.evaluateModerateWindFit(kliux100, 4.2);
assert.strictEqual(fitKliux100.isRecommended, false, 'Turbina con cut-in 3.0 m/s NO debe marcarse como óptima de viento moderado');

// 2. En viento fuerte (7.5 m/s), no debe activarse el régimen moderado
const fitStrong = catalog.evaluateModerateWindFit(enair10, 7.5);
assert.strictEqual(fitStrong.isModerateRegime, false);
assert.strictEqual(fitStrong.isRecommended, false);

// 3. renderTable incluye banner y badge en viento moderado y los oculta en viento fuerte
global.RAWind = { Resource: { getConfig: () => ({ vMeanRefMs: 4.2 }) } };
const htmlMod = catalog.renderTable();
assert.ok(htmlMod.includes('Régimen de viento moderado'), 'Debe mostrar banner de viento moderado');
assert.ok(htmlMod.includes('★ Viento moderado'), 'Debe mostrar badge en turbinas recomendadas');

global.RAWind = { Resource: { getConfig: () => ({ vMeanRefMs: 7.8 }) } };
const htmlStrong = catalog.renderTable();
assert.ok(!htmlStrong.includes('Régimen de viento moderado'), 'NO debe mostrar banner en viento fuerte');

console.log('✅ Todas las pruebas de selección inteligente en viento moderado superadas (3/3)');
