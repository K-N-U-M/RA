/**
 * Test de regresión quirúrgico: Separación entre filas (SSOT CTE, Horizontal/Landscape,
 * Este-Oeste V-Dome, conservación de pasillo libre, throttling RAF, RAundo y recálculo).
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.join(__dirname, '..');
const appMainCode = fs.readFileSync(path.join(rootDir, 'js/app-main.js'), 'utf8');
const wpCode = fs.readFileSync(path.join(rootDir, 'js/working-plane.js'), 'utf8');
const storageCode = fs.readFileSync(path.join(rootDir, 'js/project-storage.js'), 'utf8');

function extractBlock(source, signature, nextSignature) {
  const start = source.indexOf(signature);
  assert(start >= 0, `No se encontró ${signature}`);
  const end = nextSignature ? source.indexOf(nextSignature, start + signature.length) : source.length;
  assert(end > start, `No se encontró límite ${nextSignature} tras ${signature}`);
  return source.slice(start, end);
}

// Extraer calculatePVsystRowPitch real desde app-main.js
const calcFnCode = extractBlock(appMainCode, 'function calculatePVsystRowPitch(', '\n// [DEDUP] rowSpacing');

// Extraer bloque de control de paso entre filas real desde working-plane.js
const wpRowPitchBlock = wpCode.slice(wpCode.indexOf('const _WP_PITCH_ICONS = {'));
const wpToggleBlock = extractBlock(wpCode, 'function wpTogglePolyLockRowPitch(', 'function wpTogglePolyIgnoreTilesShadows(');

// Mock DOM reactivo por ID
function createMockEl(id) {
  return {
    id,
    value: '',
    max: '6.00',
    checked: false,
    textContent: '',
    innerHTML: '',
    style: { display: '' }
  };
}

const domIds = [
  'faldon-row-pitch-box',
  'faldon-pitch-status-badge',
  'faldon-clear-spacing-val',
  'faldon-total-pitch-val',
  'faldon-pitch-note',
  'faldon-row-pitch-slider-container',
  'faldon-row-pitch-reset-btn',
  'faldon-lock-row-pitch-chk',
  'faldon-row-pitch-slider',
  'faldon-row-pitch-slider-val',
  'faldon-row-pitch-auto-marker'
];

function createTestSandbox() {
  const elements = {};
  domIds.forEach(id => { elements[id] = createMockEl(id); });

  const calls = {
    lucideCount: 0,
    computeCount: 0,
    renderCount: 0,
    yieldCount: 0,
    cablesCount: 0,
    bomCount: 0,
    invalidateReasons: [],
    undoBegins: 0,
    undoCommits: [],
    undoSnaps: [],
    undoCancels: 0,
    rafCallbacks: []
  };

  const sandbox = {
    console,
    Math,
    Number,
    parseFloat,
    isNaN,
    setTimeout: () => 1,
    clearTimeout: () => {},
    degToRad: (d) => d * Math.PI / 180,
    radToDeg: (r) => r * 180 / Math.PI,
    latitude: 40.4168,
    roofPanelsCache: { sig: 'x' },
    lucide: {
      createIcons: () => { calls.lucideCount++; }
    },
    document: {
      getElementById: (id) => elements[id] || null
    },
    WP: {
      selectedPolyIdx: 0,
      polylines: []
    },
    RAundo: {
      beginDrag: () => { calls.undoBegins++; },
      commitDrag: (lbl) => { calls.undoCommits.push(lbl); },
      cancelDrag: () => { calls.undoCancels++; },
      snapPolylines: (lbl) => { calls.undoSnaps.push(lbl); }
    },
    BOMTreeEngine: {
      refresh: () => { calls.bomCount++; }
    },
    wpInvalidateHeatmap: (r) => { calls.invalidateReasons.push(r); },
    recalculateSolarYield: () => { calls.yieldCount++; },
    wpCalculateAndRenderInverterCables: () => { calls.cablesCount++; },
    wpFastRenderSimulatedPanels: () => { calls.renderCount++; },
    wpUpdateLayoutFastMetrics: () => {},
    showToast: () => {},
    computeSinglePolylineRoofInfo: (pts, poly) => {
      calls.computeCount++;
      const modLen = poly._mockModLen || 2.20;
      const deltaTilt = (typeof poly._mockDeltaTilt === 'number') ? poly._mockDeltaTilt : 30;
      const footprintA = modLen * Math.cos(deltaTilt * Math.PI / 180);
      const isEastWest = poly.structureType === 'triangles_15_ew';
      const winH = poly.rowPitchDesignWindowH || 2.0;
      const slopeDeg = poly._mockSlopeDeg || 0;
      const azSur = poly._mockAzSur || 0;

      const autoPitch = isEastWest
        ? (2 * footprintA + 0.52)
        : sandbox.calculatePVsystRowPitch(modLen, deltaTilt, slopeDeg, azSur, 40.4168, 0, winH);

      let rowPitch = autoPitch;
      if (poly.lockRowPitch && !isEastWest) {
        if (typeof poly.manualClearSpacingM === 'number' && poly.manualClearSpacingM > 0) {
          rowPitch = Math.max(footprintA + 0.02, footprintA + poly.manualClearSpacingM);
        } else if (typeof poly.lockedRowPitchM === 'number' && poly.lockedRowPitchM > 0) {
          rowPitch = Math.max(footprintA + 0.02, poly.lockedRowPitchM);
        }
      }

      return {
        tiltDeg: slopeDeg,
        moduleTiltDeg: deltaTilt + slopeDeg,
        moduleAzimuthDeg: azSur,
        latDeg: 40.4168,
        panelW: 1.13,
        panelH: 2.20,
        orientation: poly._mockResolvedOrient || (poly.orientationPref === 'landscape' ? 'landscape' : 'portrait'),
        coplanar: false,
        isEastWest,
        footprintA,
        rowPitch,
        autoRowPitch: autoPitch,
        autoClearSpacingM: isEastWest ? (autoPitch - 2 * footprintA) : (autoPitch - footprintA),
        gapBetweenRowsM: isEastWest ? (rowPitch - 2 * footprintA) : (rowPitch - footprintA),
        layouts: [{ orientation: poly._mockResolvedOrient || 'portrait', coplanar: false }],
        panels: [{ w: modLen === 1.13 ? 2.20 : 1.13, h: modLen }]
      };
    }
  };
  sandbox.window = sandbox;
  sandbox.requestAnimationFrame = (cb) => {
    calls.rafCallbacks.push(cb);
    return calls.rafCallbacks.length;
  };
  sandbox.cancelAnimationFrame = (id) => {
    if (calls.rafCallbacks[id - 1]) calls.rafCallbacks[id - 1] = null;
  };

  vm.createContext(sandbox);
  vm.runInContext(calcFnCode + '\n' + wpRowPitchBlock + '\n' + wpToggleBlock, sandbox);

  return { sandbox, elements, calls };
}

console.log('═════════════════════════════════════════════════════════════════════');
console.log('🧪 TEST SUITE: SEPARACIÓN ENTRE FILAS SSOT & RENDIMIENTO');
console.log('═════════════════════════════════════════════════════════════════════');

// TEST 1: Horizontal (landscape) usa el lado corto (1.13m), NO el ancho largo (2.20m)
{
  const { sandbox, elements, calls } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'triangles_30',
    modTilt: 30,
    orientationPref: 'auto', // Incluso en AUTO si resuelve a landscape
    rowPitchDesignWindowH: 2.0,
    _mockResolvedOrient: 'landscape',
    _mockModLen: 1.13,
    _mockDeltaTilt: 30
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  sandbox.wpUpdateFaldonRowPitchUI(0);

  const expectedAutoPitch = sandbox.calculatePVsystRowPitch(1.13, 30, 0, 0, 40.4168, 0, 2.0);
  const expectedFootprint = 1.13 * Math.cos(30 * Math.PI / 180);
  const expectedClear = expectedAutoPitch - expectedFootprint;

  assert.strictEqual(elements['faldon-row-pitch-auto-marker'].textContent, `CTE: ${expectedClear.toFixed(2)} m`);
  assert.strictEqual(elements['faldon-clear-spacing-val'].textContent, `${expectedClear.toFixed(2)} m`);
  assert(expectedClear < 1.90, `En horizontal (cuerda 1.13m @ 30°) el pasillo CTE debe ser < 1.90m (obtenido ${expectedClear.toFixed(2)}m)`);
  assert.strictEqual(calls.lucideCount, 0, 'No debe re-escanear lucide.createIcons() en todo el DOM');
  console.log('✔ TEST 1 PASADO: Horizontal (incluso con pref=auto) usa cuerda corta 1.13m y cero lucide global.');
}

// TEST 2: Ventana horaria CTE (9-15h = 3.0h) coincide en UI y texto
{
  const { sandbox, elements } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'triangles_custom',
    modTilt: 25,
    orientationPref: 'portrait',
    rowPitchDesignWindowH: 3.0,
    _mockResolvedOrient: 'portrait',
    _mockModLen: 2.20,
    _mockDeltaTilt: 25
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  sandbox.wpUpdateFaldonRowPitchUI(0);
  assert(elements['faldon-pitch-note'].innerHTML.includes('6h sol libre'), 'Debe reflejar las 6h de ventana elegida');
  console.log('✔ TEST 2 PASADO: Ventana horaria CTE reflejada en cálculo y leyenda.');
}

// TEST 3: Conservar pasillo libre manual al cambiar inclinación (manualClearSpacingM)
{
  const { sandbox, elements, calls } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'triangles_custom',
    modTilt: 30,
    orientationPref: 'portrait',
    rowPitchDesignWindowH: 2.0,
    _mockResolvedOrient: 'portrait',
    _mockModLen: 2.20,
    _mockDeltaTilt: 30
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  // Simular arrastre rápido de 10 pasos en slider -> debe hacer throttle por RAF (solo 1 cómputo al flushear)
  const beforeComputes = calls.computeCount;
  for (let i = 1; i <= 10; i++) {
    sandbox.wpSetPolyManualRowPitchRealtime(0, (1.50 + i * 0.04).toFixed(2));
  }
  assert.strictEqual(calls.computeCount, beforeComputes, 'Arrastre antes del RAF no debe lanzar cómputos síncronos');
  // Flush último RAF pendiente
  const pendingRafs = calls.rafCallbacks.filter(Boolean);
  assert.strictEqual(pendingRafs.length, 1, 'Solo debe quedar 1 callback RAF activo');
  pendingRafs[0]();
  assert.strictEqual(calls.computeCount, beforeComputes + 1, 'El flush RAF ejecuta exactamente 1 recálculo');
  assert.strictEqual(poly.manualClearSpacingM, 1.90);

  // Commit en onchange
  sandbox.wpSetPolyManualRowPitchCommit(0, '1.90');
  assert.strictEqual(calls.undoBegins, 1);
  assert.strictEqual(calls.undoCommits.length, 1);
  assert.strictEqual(calls.yieldCount, 1);
  assert.strictEqual(calls.cablesCount, 1);
  assert.strictEqual(calls.bomCount, 1);

  // Ahora simulamos bajar la inclinación de 30° a 10° manteniendo el pasillo libre en 1.90 m
  poly.modTilt = 10;
  poly._mockDeltaTilt = 10;
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  poly.lockedRowPitchM = poly.roofInfo.rowPitch;
  sandbox.wpUpdateFaldonRowPitchUI(0);

  const expectedFootprint10 = 2.20 * Math.cos(10 * Math.PI / 180);
  const expectedTotal10 = expectedFootprint10 + 1.90;
  assert.strictEqual(elements['faldon-clear-spacing-val'].textContent, '1.90 m');
  assert.strictEqual(elements['faldon-total-pitch-val'].textContent, `${expectedTotal10.toFixed(2)} m`);
  console.log('✔ TEST 3 PASADO: Throttling RAF, RAundo + sync downstream y conservación de pasillo libre al inclinar.');
}

// TEST 4: Este-Oeste (V-Dome) muestra valle de mantenimiento sin alarma CTE e ignora slider
{
  const { sandbox, elements } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'triangles_15_ew',
    modTilt: 15,
    orientationPref: 'portrait',
    _mockResolvedOrient: 'portrait',
    _mockModLen: 2.20,
    _mockDeltaTilt: 12
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  sandbox.wpUpdateFaldonRowPitchUI(0);
  assert.strictEqual(elements['faldon-row-pitch-slider-container'].style.display, 'none');
  assert.strictEqual(elements['faldon-pitch-status-badge'].textContent, 'Este-Oeste (Valle)');
  assert.strictEqual(elements['faldon-clear-spacing-val'].textContent, '0.52 m');

  sandbox.wpSetPolyManualRowPitchCommit(0, '2.50');
  assert.strictEqual(Boolean(poly.lockRowPitch), false, 'Este-Oeste no debe activar lockRowPitch manual');
  console.log('✔ TEST 4 PASADO: Este-Oeste V-Dome muestra pasillo en valle real y bloquea falsas alarmas CTE.');
}

// TEST 5: Pérgola abierta (spaced_rows) con modTilt='auto' no se oculta como coplanar
{
  const { sandbox, elements } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'pergola',
    pergolaSubtype: 'spaced_rows',
    estructura: { tipo: 'pergola', subtype: 'spaced_rows', clearance: 1.80 },
    modTilt: 'auto',
    orientationPref: 'portrait',
    _mockResolvedOrient: 'portrait',
    _mockModLen: 2.20,
    _mockDeltaTilt: 15
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  sandbox.wpUpdateFaldonRowPitchUI(0);
  assert.strictEqual(elements['faldon-row-pitch-slider-container'].style.display, 'block');
  console.log('✔ TEST 5 PASADO: Pérgola con filas espaciadas y modTilt=auto muestra slider correctamente.');
}

// TEST 6: Reset AUTO + desactivar candado limpian manualClearSpacingM y registran Undo + recálculo
{
  const { sandbox, calls } = createTestSandbox();
  const poly = {
    points: [{}],
    structureType: 'triangles_30',
    modTilt: 30,
    lockRowPitch: true,
    manualClearSpacingM: 1.85,
    lockedRowPitchM: 3.75,
    _mockResolvedOrient: 'portrait',
    _mockModLen: 2.20,
    _mockDeltaTilt: 30
  };
  poly.roofInfo = sandbox.computeSinglePolylineRoofInfo(poly.points, poly);
  sandbox.WP.polylines = [poly];

  sandbox.wpResetPolyRowPitchToAuto(0);
  assert.strictEqual(poly.lockRowPitch, false);
  assert.strictEqual(poly.manualClearSpacingM, undefined);
  assert.strictEqual(poly.lockedRowPitchM, undefined);
  assert.strictEqual(calls.undoSnaps.length, 1);
  assert.strictEqual(calls.yieldCount, 1);
  assert.strictEqual(calls.cablesCount, 1);

  poly.lockRowPitch = true;
  poly.manualClearSpacingM = 1.60;
  sandbox.wpTogglePolyLockRowPitch(0, false);
  assert.strictEqual(poly.lockRowPitch, false);
  assert.strictEqual(poly.manualClearSpacingM, undefined);
  console.log('✔ TEST 6 PASADO: Reset AUTO y desbloqueo limpian estado y sincronizan ingeniería.');
}

// TEST 7: Persistencia preserva 0° sin convertirlo en 'auto'
{
  assert(!/modTilt:\s*poly\.modTilt\s*\|\|\s*'auto'/.test(storageCode), 'No debe usar || auto para modTilt en project-storage.js');
  assert(!/modAzimuth:\s*poly\.modAzimuth\s*\|\|\s*'auto'/.test(storageCode), 'No debe usar || auto para modAzimuth en project-storage.js');
  console.log('✔ TEST 7 PASADO: project-storage.js preserva 0° numérico en modTilt y modAzimuth.');
}
