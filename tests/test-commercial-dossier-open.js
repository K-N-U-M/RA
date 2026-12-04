/**
 * Test de regresión: Apertura síncrona y sin errores del Dossier Comercial Landscape
 * (incluyendo flujo tras carga perezosa sin bloqueo de popups y sin ReferenceError).
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const dossierCode = fs.readFileSync(path.join(ROOT, 'js/commercial-proposal-dossier.js'), 'utf8');
const lazyCode = fs.readFileSync(path.join(ROOT, 'js/lazy-loader.js'), 'utf8');

console.log('═════════════════════════════════════════════════════════════════════');
console.log('📄 TEST SUITE: APERTURA DEL DOSSIER COMERCIAL LANDSCAPE');
console.log('═════════════════════════════════════════════════════════════════════');

// 1. Verificar que buildAndOpenDossierWindow() genera HTML completo sin lanzar ReferenceError
{
  let writtenHtml = '';
  const ctx = {
    console, Math, Number, String, Array, Object, Date, JSON, RegExp, encodeURIComponent, decodeURIComponent,
    isFinite, isNaN, parseFloat, parseInt,
    setTimeout: () => 1, clearTimeout: () => {},
    window: null,
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    navigator: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    raEnsureAnalysisReadyForDoc: () => true,
    calculateFinancialModel: () => ({ kwp: 5.4, kwNom: 5, numPanels: 12, totalCost: 6500, annualYieldKWh: 8200, payback: 5.2, ahorroAnual: 1400, tir: 18.5, van: 12000, ahorro25: 35000, selfConsumptionPct: 68, autarkyPct: 45 }),
    getProjectCalcs: () => ({ numPanels: 12, P_dc_kW: 5.4, P_ac_kW: 5, annualKWh: 8200 }),
    open: () => ({ closed: false, document: { open: () => {}, write: (s) => { writtenHtml = s; }, close: () => {} } })
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(dossierCode, ctx);

  ctx.CommercialProposalDossier.generate();
  assert(writtenHtml.length > 5000, `El dossier HTML generado es demasiado corto (${writtenHtml.length})`);
  assert(dossierCode.includes('Charts.amortization25(pal, payback, totalCost, ahorroAnual, raw && raw.m)'), 'amortization25 debe recibir raw && raw.m');
  console.log(`✔ TEST 1 PASADO: Dossier Landscape genera ${writtenHtml.length} caracteres sin errores.`);
}

// 2. Verificar que el proxy lazy-loader abre la ventana ANTES del await y reutiliza esa ventana
{
  const events = [];
  const fakeWin = {
    closed: false,
    document: {
      open: () => events.push('doc.open'),
      write: (s) => events.push(s.includes('Generando Dossier') ? 'placeholder' : 'final:' + s.length),
      close: () => events.push('doc.close')
    }
  };
  const ctx = {
    console, Math, Number, String, Array, Object, Date, JSON, RegExp, encodeURIComponent, decodeURIComponent,
    isFinite, isNaN, parseFloat, parseInt, Promise,
    setTimeout: (fn) => { fn(); return 1; }, clearTimeout: () => {},
    window: null,
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ set src(v) { vm.runInContext(dossierCode, ctx); if (this.onload) this.onload(); }, set async(v) {} }),
      head: { appendChild: () => {} }
    },
    navigator: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    raEnsureAnalysisReadyForDoc: () => true,
    calculateFinancialModel: () => ({ kwp: 5.4, kwNom: 5, numPanels: 12, totalCost: 6500, annualYieldKWh: 8200, payback: 5.2, ahorroAnual: 1400, tir: 18.5, van: 12000, ahorro25: 35000, selfConsumptionPct: 68, autarkyPct: 45 }),
    getProjectCalcs: () => ({ numPanels: 12, P_dc_kW: 5.4, P_ac_kW: 5, annualKWh: 8200 }),
    open: () => { events.push('window.open'); return fakeWin; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(lazyCode, ctx);

  ctx.CommercialProposalDossier.generate().then(() => {
    assert.strictEqual(events[0], 'window.open', 'Debe abrir la ventana síncronamente antes del await para evitar bloqueo de popups');
    assert(events.some(e => e.startsWith('final:')), 'Debe volcar el HTML definitivo en la ventana pre-abierta');
    console.log('✔ TEST 2 PASADO: Proxy perezoso abre la ventana en el clic síncrono y escribe el dossier sin bloqueo de popups.');
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
