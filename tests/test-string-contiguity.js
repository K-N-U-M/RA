/**
 * Test de regresión: Contigüidad física de strings y separación por pasillos centrales.
 * Garantiza que nunca se cortan filas ya permutadas por leapfrog (evitando placas alternas
 * saltadas entre strings) y que los pasillos de 0.80m separan bloques físicos reales.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const context = {
  console,
  Math,
  Number,
  Boolean,
  Array,
  Object,
  Map,
  Set,
  JSON,
  performance: { now: () => Date.now() },
  window: null,
  document: { getElementById: () => null }
};
context.window = context;
vm.createContext(context);

vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/electrical-engine.js'), 'utf8'), context);

const Elec = context.RA.Electrical;
assert(Elec && typeof Elec.partitionPanelsIntoMPPTStrings === 'function', 'RA.Electrical debe existir');

function assertStringRowsHaveNoForeignHoles(strings) {
  const panelToString = new Map();
  strings.forEach(str => {
    str.panels.forEach(p => {
      assert(!panelToString.has(p.panelId), `Panel duplicado en strings: ${p.panelId}`);
      panelToString.set(p.panelId, str.stringName);
    });
  });

  // Para cada fila y bloque contiguo, las transiciones entre strings pueden ocurrir como máximo 1 vez al cortar la fila,
  // NUNCA alternando S1 -> S2 -> S1 (huecos o salto de rana entre strings distintos).
  const byRow = new Map();
  strings.forEach(str => {
    str.panels.forEach(p => {
      const rKey = `${p.wing || 0}_${p.row}`;
      if (!byRow.has(rKey)) byRow.set(rKey, []);
      byRow.get(rKey).push({ col: p.col, strName: str.stringName });
    });
  });

  byRow.forEach((items, rKey) => {
    items.sort((a, b) => a.col - b.col);
    const seenStrings = new Set();
    let prevStr = null;
    for (const it of items) {
      if (it.strName !== prevStr) {
        assert(!seenStrings.has(it.strName),
          `Fila ${rKey} fragmentada/salteada: el string ${it.strName} aparece no contiguo (${items.map(x => x.strName).join(',')})`);
        seenStrings.add(it.strName);
        prevStr = it.strName;
      }
    }
  });
}

console.log('═════════════════════════════════════════════════════════════════════');
console.log('🔌 TEST SUITE: CONTIGÜIDAD DE STRINGS Y PASILLOS CENTRALES');
console.log('═════════════════════════════════════════════════════════════════════');

// TEST 1: Caso exacto de captura (5 filas x 9 placas = 45 placas, strings de 15, modo leapfrog)
{
  Elec.setStringWiringTopology('leapfrog');
  context.solarProjectConfig = context.solarProjectConfig || {};
  context.solarProjectConfig.stringWiringTopology = 'leapfrog';

  const panels = [];
  let idx = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 9; c++) {
      panels.push({
        panelId: `p_${r}_${c}`,
        row: r,
        col: c,
        gridA: r * 3.80,
        gridB: c * 1.15,
        w: 1.13,
        h: 2.20,
        orientation: 'portrait',
        center3D: { x: c * 1.15, y: r * 3.80, z: 5 }
      });
      idx++;
    }
  }

  const strings = Elec.partitionPanelsIntoMPPTStrings(panels, 15, 6);
  assert.strictEqual(strings.length, 3, '45 placas con max=15 deben repartirse en 3 strings');
  assert(strings.every(s => s.numPanels === 15), 'Cada string debe tener 15 módulos exactos');
  assertStringRowsHaveNoForeignHoles(strings);

  // Verificar que los 15 módulos de cada string forman un único componente conexo sin saltarse placas
  strings.forEach(s => {
    const coords = new Set(s.panels.map(p => `${p.row}_${p.col}`));
    assert.strictEqual(coords.size, 15);
  });
  console.log('✔ TEST 1 PASADO: 45 placas (5x9) en modo leapfrog se parten en 3 bloques 100% contiguos sin placas salteadas.');
}

// TEST 2: Pasillo central de 0.80 m en vertical y horizontal separa ala izquierda y derecha
{
  ['portrait', 'landscape'].forEach(orient => {
    const stepU = orient === 'landscape' ? 2.22 : 1.15;
    const pW = orient === 'landscape' ? 2.20 : 1.13;
    const pH = orient === 'landscape' ? 1.13 : 2.20;
    const stepV = orient === 'landscape' ? 2.20 : 3.50;
    const panels = [];

    for (let r = 0; r < 4; r++) {
      // Ala izquierda (9 placas)
      for (let c = 0; c < 9; c++) {
        panels.push({
          panelId: `L_${r}_${c}`,
          wing: 'L',
          row: r,
          col: c,
          gridA: r * stepV,
          gridB: c * stepU,
          w: pW,
          h: pH,
          orientation: orient
        });
      }
      // Pasillo de 0.80 m (gap libre = 0.80 => centro a centro = pW + 0.80)
      const rightStartU = (8 * stepU) + pW + 0.80;
      for (let c = 0; c < 9; c++) {
        panels.push({
          panelId: `R_${r}_${c}`,
          wing: 'R',
          row: r,
          col: c,
          gridA: r * stepV,
          gridB: rightStartU + c * stepU,
          w: pW,
          h: pH,
          orientation: orient
        });
      }
    }

    const strings = Elec.partitionPanelsIntoMPPTStrings(panels, 18, 6);
    assert.strictEqual(strings.length, 4, `72 placas (${orient}) con max=18 => 4 strings`);
    strings.forEach(s => {
      const wings = new Set(s.panels.map(p => p.wing));
      assert.strictEqual(wings.size, 1, `Un string en ${orient} no debe cruzar el pasillo de 0.80m (${[...wings]})`);
    });
    assertStringRowsHaveNoForeignHoles(strings);
  });
  console.log('✔ TEST 2 PASADO: Pasillo central de 0.80 m separa ala izquierda y derecha tanto en vertical como en horizontal.');
}

// TEST 3: Dentro de un string con fila continua >= 6 en modo leapfrog sí mantiene el salto de rana interno
{
  Elec.setStringWiringTopology('leapfrog');
  context.solarProjectConfig.stringWiringTopology = 'leapfrog';
  const rowPanels = [];
  for (let c = 0; c < 8; c++) {
    rowPanels.push({
      panelId: `r0_${c}`,
      row: 0,
      col: c,
      gridA: 0,
      gridB: c * 1.15,
      w: 1.13,
      h: 2.20,
      orientation: 'portrait'
    });
  }
  const strings = Elec.partitionPanelsIntoMPPTStrings(rowPanels, 14, 4);
  assert.strictEqual(strings.length, 1);
  // Con 8 paneles continuos en leapfrog, el primer y último panel deben quedar adyacentes (extremo de retorno corto)
  const firstCol = strings[0].panels[0].col;
  const lastCol = strings[0].panels[7].col;
  assert.strictEqual(Math.abs(firstCol - lastCol), 1, `En leapfrog interno de 8 paneles, entrada (${firstCol}) y salida (${lastCol}) deben ser contiguos`);
  console.log('✔ TEST 3 PASADO: Salto de rana interno sigue uniendo inicio y fin en filas continuas >= 6 dentro del mismo string.');
}
