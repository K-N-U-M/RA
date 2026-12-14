/**
 * ═════════════════════════════════════════════════════════════════════════
 * test-project-management-safety.js — Auditoría y Regresión de Gestión de Proyectos
 * Verifica:
 *   1. Cero sobreescritura cruzada de handles entre carpetas (abrir local / Recientes)
 *   2. Sincronización 100% de nombre interno y nombre de fichero al guardar/renombrar
 *   3. Deduplicación de Recientes por nombre de fichero normalizado (sin pisar proyectos)
 *   4. Autosalvado real (RAAutosave): conexión a raExportProjectData, guarda contra
 *      escena vacía, persistencia de configuración y restauración.
 * ═════════════════════════════════════════════════════════════════════════
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('═════════════════════════════════════════════════════════════════════════');
console.log('🛡️  TEST SUITE: SEGURIDAD DE PROYECTOS Y AUTOSALVADO (.raproject)');
console.log('═════════════════════════════════════════════════════════════════════════');

// ── Mocks de entorno navegador ──
const _ls = new Map();
global.localStorage = {
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
  clear: () => _ls.clear(),
};

const _domElements = new Map();
function makeEl(id, initial = {}) {
  const el = Object.assign({
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    disabled: false,
    title: '',
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
  }, initial);
  _domElements.set(id, el);
  return el;
}

makeEl('ra-proj-active-file-label');
makeEl('ra-autosave-interval-sel', { value: '120000' });
makeEl('ra-autosave-restore-btn');
makeEl('ra-projects-modal');
makeEl('ra-projects-list');

global.document = {
  getElementById: (id) => _domElements.get(id) || null,
  querySelector: () => null,
  createElement: () => ({ click() {}, setAttribute() {}, appendChild() {}, style: {}, classList: { add() {}, remove() {} } }),
  head: { appendChild() {} },
  body: { appendChild() {}, removeChild() {} },
  addEventListener() {},
};

global.window = global;
global.navigator = {};
global.alert = () => {};
global.confirm = () => true;
global.Blob = class MockBlob {
  constructor(parts) { this.parts = parts; }
};
global.URL = {
  createObjectURL: () => 'blob:mock',
  revokeObjectURL: () => {},
};
global.wpShowToast = () => {};
global.wpHideProjectsModal = () => {};

// Mock mínimo de FileReader (síncrono en microtask)
global.FileReader = class MockFileReader {
  readAsText(file) {
    setTimeout(() => {
      if (this.onload) this.onload({ target: { result: file._content } });
    }, 0);
  }
};

// Mock mínimo de IndexedDB en memoria para RAAutosave
const _idbStore = new Map();
global.indexedDB = {
  open: () => {
    const req = {};
    setTimeout(() => {
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        close: () => {},
        transaction: () => {
          const tx = {
            objectStore: () => ({
              put: (val) => {
                const r = {};
                _idbStore.set(val.id, JSON.parse(JSON.stringify(val)));
                setTimeout(() => {
                  if (r.onsuccess) r.onsuccess({ target: r });
                  if (tx.oncomplete) tx.oncomplete();
                }, 0);
                return r;
              },
              get: (key) => {
                const r = { result: _idbStore.get(key) || null };
                setTimeout(() => r.onsuccess && r.onsuccess({ target: r }), 0);
                return r;
              },
              delete: (key) => {
                const r = {};
                _idbStore.delete(key);
                setTimeout(() => {
                  if (r.onsuccess) r.onsuccess({ target: r });
                  if (tx.oncomplete) tx.oncomplete();
                }, 0);
                return r;
              },
            }),
          };
          return tx;
        },
      };
      req.result = db;
      if (req.onsuccess) req.onsuccess({ target: req });
    }, 0);
    return req;
  },
};

// Cargar módulos reales en ámbito global (igual que <script> en navegador)
const rootDir = path.resolve(__dirname, '..');
(0, eval)(fs.readFileSync(path.join(rootDir, 'js/project-storage.js'), 'utf8'));
(0, eval)(fs.readFileSync(path.join(rootDir, 'js/autosave-idb.js'), 'utf8'));

// Sobrescribir raExportProjectData / raImportProjectData con stubs controlados
let _mockProjectPayload = null;
let _lastImportedPayload = null;

window.raExportProjectData = function () {
  return JSON.parse(JSON.stringify(_mockProjectPayload));
};

window.raImportProjectData = function (data) {
  _lastImportedPayload = JSON.parse(JSON.stringify(data));
  return true;
};

// Helper para crear un mock de FileSystemFileHandle
function createMockHandle(name) {
  const writes = [];
  return {
    name,
    writes,
    async createWritable() {
      return {
        async write(content) { writes.push(content); },
        async close() {},
      };
    },
  };
}

async function runTests() {
  let passed = 0;

  // ── TEST 1: Sin sobreescritura cruzada al abrir archivo local de otra carpeta ──
  {
    _ls.clear();
    const handleA = createMockHandle('CarpetaA_ProyectoA.raproject');
    const handleB = createMockHandle('CarpetaB_ProyectoB.raproject');
    let pickerCalls = [];

    window.showSaveFilePicker = async (opts) => {
      pickerCalls.push(opts.suggestedName);
      return pickerCalls.length === 1 ? handleA : handleB;
    };

    _mockProjectPayload = {
      version: '2.0',
      metadata: { name: 'Proyecto A', address: 'Calle A 1', kwp: 5.5, panelCount: 10 },
      workingPlane: { planes: [{}], polylines: [{}] },
    };

    // Guardar Proyecto A -> adquiere handleA
    await window.raSaveProjectToFile(false);
    assert.strictEqual(handleA.writes.length, 1, 'Handle A debe recibir el guardado inicial');

    // Abrir Proyecto B desde disco (otra carpeta)
    const projBJson = JSON.stringify({
      version: '2.0',
      metadata: { name: 'Proyecto B', address: 'Calle B 2', kwp: 8.0, panelCount: 16 },
      workingPlane: { planes: [{}], polylines: [{}] },
    });
    window.raHandleFileSelect({
      target: {
        files: [{ name: 'CarpetaB_ProyectoB.raproject', _content: projBJson }],
        value: '',
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    // Ahora pulsar Ctrl+S (raSaveProjectToFile(false)) -> NO debe pisar handleA
    _mockProjectPayload = JSON.parse(projBJson);
    await window.raSaveProjectToFile(false);

    assert.strictEqual(handleA.writes.length, 1, 'CRÍTICO: Handle A NO debe volver a escribirse tras abrir Proyecto B');
    assert.strictEqual(pickerCalls.length, 2, 'Debe abrirse el selector de guardado al no haber handle vinculado');
    assert.strictEqual(pickerCalls[1], 'CarpetaB_ProyectoB.raproject', 'El nombre sugerido debe corresponder a Proyecto B');
    assert.strictEqual(handleB.writes.length, 1, 'Handle B debe recibir el guardado de Proyecto B');
    console.log('✅ Test 1 OK: Abrir archivo local invalida el handle previo (cero pisado entre carpetas)');
    passed++;
  }

  // ── TEST 2: Sin sobreescritura cruzada al cargar desde Recientes + sincronización de nombre ──
  {
    _ls.clear();
    const handleA = createMockHandle('Proyecto_A.raproject');
    const handleC = createMockHandle('Proyecto_C.raproject');
    let pickerCalls = [];

    window.showSaveFilePicker = async (opts) => {
      pickerCalls.push(opts.suggestedName);
      return pickerCalls.length === 1 ? handleA : handleC;
    };

    _mockProjectPayload = {
      version: '2.0',
      metadata: { name: 'Proyecto A', address: 'Dir A', kwp: 4.0, panelCount: 8 },
      workingPlane: { planes: [{}], polylines: [{}] },
    };
    await window.raSaveProjectToFile(true);
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(handleA.writes.length, 1);

    // Registrar Proyecto C en Recientes
    const projC = {
      version: '2.0',
      metadata: { name: 'Proyecto C', fileName: 'Proyecto_C.raproject', address: 'Dir C', kwp: 12.0, panelCount: 24 },
      workingPlane: { planes: [{}], polylines: [{}] },
    };
    await window.raSaveToRecentProjects(projC, 'Proyecto_C.raproject');

    // Cargar Proyecto C desde Recientes (índice 0 porque se inserta al principio)
    await window.raLoadRecentProjectByIndex(0);

    // Guardar con Ctrl+S -> NO debe pisar handleA y debe sugerir Proyecto_C.raproject
    _mockProjectPayload = projC;
    await window.raSaveProjectToFile(false);

    assert.strictEqual(handleA.writes.length, 1, 'CRÍTICO: Cargar desde Recientes debe soltar handleA');
    assert.strictEqual(pickerCalls.length, 2, 'Debe pedir ubicación para Proyecto C');
    assert.strictEqual(pickerCalls[1], 'Proyecto_C.raproject', 'El nombre sugerido debe ser Proyecto_C.raproject');
    console.log('✅ Test 2 OK: Cargar desde Recientes suelta el handle previo y sincroniza el nombre activo');
    passed++;
  }

  // ── TEST 3: Renombrar en el diálogo "Guardar como..." sincroniza JSON interno y Recientes ──
  {
    _ls.clear();
    if (window.RAProjectStorage && window.RAProjectStorage.setCurrentProjectName) {
      window.RAProjectStorage.setCurrentProjectName('Proyecto_Solar');
    }
    const handleRenamed = createMockHandle('Nave_Industrial_V2.raproject');
    window.showSaveFilePicker = async () => handleRenamed;

    _mockProjectPayload = {
      version: '2.0',
      metadata: { name: 'Proyecto Solar', address: 'Polígono Norte', kwp: 50, panelCount: 100 },
      workingPlane: { planes: [{}], polylines: [{}] },
    };

    await window.raSaveProjectToFile(true);
    assert.strictEqual(handleRenamed.writes.length, 1);

    const written = JSON.parse(handleRenamed.writes[0]);
    assert.strictEqual(written.metadata.fileName, 'Nave_Industrial_V2.raproject', 'metadata.fileName debe coincidir con el fichero elegido');
    assert.strictEqual(written.metadata.name, 'Nave_Industrial_V2', 'metadata.name genérico debe actualizarse al nombre del fichero');

    const recents = window.raGetRecentProjects();
    assert.strictEqual(recents[0].fileName, 'Nave_Industrial_V2.raproject', 'Recientes debe guardar el fileName exacto');
    console.log('✅ Test 3 OK: Renombrar al guardar sincroniza JSON interno, nombre activo y Recientes');
    passed++;
  }

  // ── TEST 4: Deduplicación de Recientes por nombre de fichero (sin pisar proyectos genéricos) ──
  {
    _ls.clear();
    const p1 = { version: '2.0', metadata: { name: 'Proyecto Solar', fileName: 'Casa_A.raproject', address: 'Ubicación', kwp: 5, panelCount: 10 } };
    const p2 = { version: '2.0', metadata: { name: 'Proyecto Solar', fileName: 'Casa_B.raproject', address: 'Ubicación', kwp: 7, panelCount: 14 } };

    await window.raSaveToRecentProjects(p1);
    await window.raSaveToRecentProjects(p2);

    const recents = window.raGetRecentProjects();
    assert.strictEqual(recents.length, 2, 'Dos ficheros distintos con metadatos genéricos NO deben pisarse en Recientes');
    assert.strictEqual(recents[0].fileName, 'Casa_B.raproject');
    assert.strictEqual(recents[1].fileName, 'Casa_A.raproject');

    // Re-guardar Casa_A.raproject sí debe deduplicar (actualizar en vez de duplicar)
    const p1Lower = { version: '2.0', metadata: { name: 'Proyecto Solar', fileName: 'casa_a.raproject', address: 'Ubicación', kwp: 5, panelCount: 10 } };
    await window.raSaveToRecentProjects(p1Lower);
    const recentsAfter = window.raGetRecentProjects();
    assert.strictEqual(recentsAfter.length, 2, 'Re-guardar el mismo fichero (case-insensitive) debe deduplicar');
    console.log('✅ Test 4 OK: Recientes deduplica por nombre de fichero sin perder proyectos distintos');
    passed++;
  }

  // ── TEST 5: Autosalvado real (RAAutosave): conexión, guarda vacía, config y restauración ──
  {
    _ls.clear();
    _idbStore.clear();
    _lastImportedPayload = null;
    window._raImportInProgress = false;

    // 5a. Escena vacía -> NO debe guardar snapshot
    _mockProjectPayload = {
      version: '2.0',
      metadata: { name: 'Proyecto Solar', panelCount: 0 },
      workingPlane: { planes: [], polylines: [] },
      obstacles: [],
      buildings: [],
      panels: [],
    };
    const savedEmpty = await window.RAAutosave.saveSnapshot();
    assert.strictEqual(savedEmpty, false, 'Una escena vacía NO debe sobrescribir el autosalvado');

    // 5b. Escena con contenido -> SÍ debe guardar snapshot usando raExportProjectData
    _mockProjectPayload = {
      version: '2.0',
      metadata: { name: 'Chalet Sur', panelCount: 12 },
      workingPlane: { planes: [{ id: 1 }], polylines: [{ id: 1 }] },
      obstacles: [],
      buildings: [],
      panels: [{ id: 'p1' }],
    };
    const savedReal = await window.RAAutosave.saveSnapshot();
    assert.strictEqual(savedReal, true, 'Una escena con contenido debe guardarse en IndexedDB');

    const snap = await window.RAAutosave.loadSnapshot();
    assert.ok(snap && snap.payload && snap.payload.metadata.name === 'Chalet Sur', 'Debe recuperarse el snapshot guardado');

    // 5c. Configuración persistente en localStorage
    const cfg = window.RAAutosave.setConfig({ enabled: true, intervalMs: 300000 });
    assert.strictEqual(cfg.enabled, true);
    assert.strictEqual(cfg.intervalMs, 300000);
    const cfgRead = window.RAAutosave.getConfig();
    assert.strictEqual(cfgRead.intervalMs, 300000, 'La configuración de intervalo debe persistir en localStorage');

    // Desactivar autosalvado (0)
    window.raSetAutosaveInterval('0');
    assert.strictEqual(window.RAAutosave.getConfig().enabled, false, 'Seleccionar 0 debe desactivar el autosalvado');

    // 5d. Restauración manual desde snapshot
    const restored = await window.RAAutosave.restoreLatest();
    assert.strictEqual(restored, true, 'restoreLatest debe restaurar el último snapshot');
    assert.strictEqual(_lastImportedPayload.metadata.name, 'Chalet Sur', 'raImportProjectData debe recibir los datos del snapshot');

    // Limpiar timer si quedara activo
    window.RAAutosave.stop();
    console.log('✅ Test 5 OK: Autosalvado conectado, protege escenas vacías, persiste config y restaura correctamente');
    passed++;
  }

  // ── TEST 6: Autosalvado bloqueado durante importación activa + sincronía de nombre al restaurar ──
  {
    window._raImportInProgress = true;
    const savedDuringImport = await window.RAAutosave.saveSnapshot(true);
    window._raImportInProgress = false;
    assert.strictEqual(savedDuringImport, false, 'Autosalvado NO debe ejecutarse mientras hay una importación en curso');

    await window.raRestoreAutosaveSnapshot();
    assert.strictEqual(window.RAProjectStorage.getCurrentProjectName(), 'Chalet Sur', 'Restaurar copia debe sincronizar el nombre activo');
    console.log('✅ Test 6 OK: Autosalvado bloqueado durante importación y nombre sincronizado al restaurar');
    passed++;
  }

  console.log('═════════════════════════════════════════════════════════════════════════');
  console.log(`🎉 TODAS LAS PRUEBAS SUPERADAS (${passed}/6)`);
  console.log('═════════════════════════════════════════════════════════════════════════');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ FALLO EN TEST SUITE:', err);
  process.exit(1);
});
