/**
 * tests/test-cad-mutual-exclusion.js
 * Regresión del flujo 3D: exclusión mutua entre polilínea/vértice, obstáculo/chimenea,
 * edificio/vértice y equipo eléctrico/codos para el Gizmo Universal y Supr.
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

console.log('--- TEST SUITE: EXCLUSIÓN MUTUA CAD Y SELECCIÓN EN ESCENA 3D ---');

const noop = function () {};
const mockCartesian = function (x, y, z) {
  this.x = x || 0;
  this.y = y || 0;
  this.z = z || 0;
};

const CesiumMock = {
  Cartesian3: Object.assign(mockCartesian, {
    clone: (p) => (p ? new mockCartesian(p.x, p.y, p.z) : null),
    add: (a, b, r) => { const o = r || new mockCartesian(); o.x = a.x + b.x; o.y = a.y + b.y; o.z = a.z + b.z; return o; },
    subtract: (a, b, r) => { const o = r || new mockCartesian(); o.x = a.x - b.x; o.y = a.y - b.y; o.z = a.z - b.z; return o; },
    divideByScalar: (a, s, r) => { const o = r || new mockCartesian(); o.x = a.x / s; o.y = a.y / s; o.z = a.z / s; return o; },
    multiplyByScalar: (a, s, r) => { const o = r || new mockCartesian(); o.x = a.x * s; o.y = a.y * s; o.z = a.z * s; return o; },
    normalize: (a, r) => {
      const m = Math.hypot(a.x, a.y, a.z) || 1;
      const o = r || new mockCartesian();
      o.x = a.x / m; o.y = a.y / m; o.z = a.z / m;
      return o;
    },
    magnitude: (a) => Math.hypot(a.x, a.y, a.z),
    distance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z),
    midpoint: (a, b, r) => {
      const o = r || new mockCartesian();
      o.x = (a.x + b.x) / 2; o.y = (a.y + b.y) / 2; o.z = (a.z + b.z) / 2;
      return o;
    },
    cross: (a, b, r) => {
      const o = r || new mockCartesian();
      o.x = a.y * b.z - a.z * b.y;
      o.y = a.z * b.x - a.x * b.z;
      o.z = a.x * b.y - a.y * b.x;
      return o;
    },
    dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
    magnitudeSquared: (a) => a.x * a.x + a.y * a.y + a.z * a.z,
    UNIT_X: new mockCartesian(1, 0, 0),
    UNIT_Z: new mockCartesian(0, 0, 1)
  }),
  Ellipsoid: {
    WGS84: { geodeticSurfaceNormal: (p, r) => CesiumMock.Cartesian3.normalize(p, r) }
  },
  Cartographic: { fromCartesian: () => ({ longitude: 0, latitude: 0, height: 10 }) },
  Math: {
    toRadians: (d) => d * Math.PI / 180,
    toDegrees: (r) => r * 180 / Math.PI,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  },
  Color: {
    WHITE: {}, BLACK: {}, CYAN: {}, YELLOW: {}, RED: {},
    fromCssColorString: () => ({ withAlpha: () => ({}) })
  },
  PolygonHierarchy: function (pts) { this.positions = pts; },
  ColorMaterialProperty: function (c) { this.color = c; },
  PolylineOutlineMaterialProperty: function () {},
  PolylineDashMaterialProperty: function () {},
  ShadowMode: { DISABLED: 0, ENABLED: 1 },
  ConstantPositionProperty: function (p) { this.value = p; },
  ArcType: { NONE: 0 },
  ClassificationType: { BOTH: 0, TERRAIN: 1, CESIUM_3D_TILE: 2 },
  HeightReference: { NONE: 0 },
  LabelStyle: { FILL_AND_OUTLINE: 0 },
  VerticalOrigin: { BOTTOM: 0, CENTER: 1 },
  HorizontalOrigin: { CENTER: 0 },
  NearFarScalar: function () {},
  DistanceDisplayCondition: function () {},
  Cartesian2: function (x, y) { this.x = x || 0; this.y = y || 0; }
};

const sandbox = {
  console,
  Math,
  Date,
  Set,
  Map,
  Array,
  Object,
  Number,
  String,
  Boolean,
  Cesium: CesiumMock,
  cesiumColor: () => ({ withAlpha: () => ({}) }),
  addEventListener: noop,
  removeEventListener: noop,
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 720,
  document: {
    readyState: 'complete',
    addEventListener: noop,
    getElementById: () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop, contains: () => false }, value: '', textContent: '', innerHTML: '', appendChild: noop, setAttribute: noop, removeAttribute: noop, getContext: () => null }),
    createElement: () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop }, setAttribute: noop, removeAttribute: noop, getContext: () => null }),
    querySelectorAll: () => [],
    body: { appendChild: noop }
  },
  showStatus: noop,
  showToast: noop,
  setElemText: noop,
  renderTriad2D: noop,
  requestTriadRedraw: noop,
  updatePanelSelectionUI: noop,
  render3DObstaclesInCesium: noop,
  render3DBuildingsInCesium: noop,
  recalculateLayoutAndObstacles: noop,
  addPolylineEntity: () => ({}),
  addPolygonEntity: () => ({}),
  addPointEntity: () => ({}),
  addLabelEntity: () => ({}),
  wpFastRenderSimulatedPanels: noop,
  wpUpdateLayoutFastMetrics: noop,
  wpPopulateFaldonCard: noop,
  wpUpdateStep3UI: noop,
  wpSyncVertexInputs: noop,
  wpRenderAllPolylines: noop,
  wpUpdateUI: noop,
  wpRenderActivePlaneGizmo: noop,
  wpCheckObstacleInsideRoof: noop,
  wpInvalidateHeatmap: noop,
  viewer: { scene: { requestRender: noop }, entities: { add: () => ({}), remove: noop, getById: () => null } },
  scene: { requestRender: noop },
  WP: {
    mode: 'idle',
    activePlaneIdx: 0,
    planes: [{
      id: 'pl_1',
      origin: new mockCartesian(6378137, 0, 0),
      normal: new mockCartesian(1, 0, 0),
      uVec: new mockCartesian(0, 1, 0),
      vVec: new mockCartesian(0, 0, 1)
    }],
    polylines: [{
      id: 'poly_1',
      name: 'Faldón #1',
      planeIdx: 0,
      visible: true,
      area: 40,
      points: [
        new mockCartesian(6378137, 0, 0),
        new mockCartesian(6378137, 8, 0),
        new mockCartesian(6378137, 8, 5),
        new mockCartesian(6378137, 0, 5)
      ]
    }],
    selectedPolyIdx: 0,
    selectedVtxIdx: -1,
    selectedVertexIdx: -1,
    selectedPlaneVtxIdx: -1,
    movePolyGizmoIdx: -1,
    activePolyPts: [],
    planePts: [],
    ents: { polys: [], activePoly: [], plane: [], activePlaneGizmo: [], inactivePlanes: [] }
  },
  obstacles: [{
    id: 'obs_chim_1',
    name: 'Chimenea #1',
    type: 'chimenea',
    visible: true,
    planeIdx: 0,
    u: 4,
    v: 2.5,
    w: 1,
    l: 1,
    h: 1.5,
    rot: 0,
    cartesian: new mockCartesian(6378137, 4, 2.5)
  }],
  buildings: [{
    id: 'bld_1',
    name: 'Edificio #1',
    visible: true,
    height: 6,
    points: [
      new mockCartesian(6378137, 20, 0),
      new mockCartesian(6378137, 30, 0),
      new mockCartesian(6378137, 30, 10),
      new mockCartesian(6378137, 20, 10)
    ]
  }],
  bldFootprintState: { editing: false, selectedVtxIdx: -1 },
  selectedObstacleId: null,
  selectedPanelIndex: -1,
  selectedPanelIndices: [],
  selectedElectricalId: null,
  selectedBuildingId: null,
  selectedVertexIndex: -1,
  selectedRouteVertex: null,
  isPolygonDesignConfirmed: true,
  wpCurrentStep: 1,
  polygonPoints: [],
  roofPanelsCache: { sig: '' }
};
sandbox.window = sandbox;
sandbox.global = sandbox;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);

const root = path.join(__dirname, '..');
const files = [
  'js/obstacles.js',
  'js/working-plane.js',
  'js/electrical-ui-bridge.js',
  'js/universal-gizmo-3d.js'
];
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
}

// 1. Flujo reportado: polilínea -> chimenea -> seleccionar vértice de polilínea
sandbox.selectObstacle('obs_chim_1');
assert.strictEqual(sandbox.selectedObstacleId, 'obs_chim_1', 'La chimenea debe quedar seleccionada');
let target = sandbox.getUniversalSelectedTarget();
assert.strictEqual(target.type, 'obstacle', 'El Gizmo debe apuntar al obstáculo tras crear/seleccionar chimenea');

sandbox.wpSelectVertex(1);
assert.strictEqual(sandbox.WP.selectedVtxIdx, 1, 'Debe quedar seleccionado el vértice #2 (idx 1)');
assert.strictEqual(sandbox.selectedObstacleId, null, 'Al seleccionar un vértice de polilínea debe deseleccionarse la chimenea');
target = sandbox.getUniversalSelectedTarget();
assert.strictEqual(target.type, 'vertex', 'El Gizmo Universal debe cambiar del obstáculo al vértice de polilínea');

// 2. Volver a seleccionar chimenea debe limpiar el vértice activo
sandbox.selectObstacle('obs_chim_1');
assert.strictEqual(sandbox.selectedObstacleId, 'obs_chim_1', 'La chimenea debe volver a seleccionarse');
assert.strictEqual(sandbox.WP.selectedVtxIdx, -1, 'Seleccionar obstáculo debe limpiar WP.selectedVtxIdx');
assert.strictEqual(sandbox.WP.selectedVertexIdx, -1, 'Seleccionar obstáculo debe limpiar WP.selectedVertexIdx');
target = sandbox.getUniversalSelectedTarget();
assert.strictEqual(target.type, 'obstacle', 'El Gizmo debe volver al obstáculo');

// 3. Seleccionar polilínea debe limpiar la chimenea
sandbox.wpSelectPolyline(0);
assert.strictEqual(sandbox.selectedObstacleId, null, 'Seleccionar polilínea debe deseleccionar la chimenea');
assert.strictEqual(sandbox.WP.selectedPolyIdx, 0, 'Debe quedar activo Faldón #1');

// 4. Seleccionar codo de ruta eléctrica debe limpiar vértice de polilínea y obstáculo
sandbox.wpSelectVertex(2);
sandbox.inverterEquipmentState = {
  routes: { dc: [new mockCartesian(6378137, 1, 1)] }
};
sandbox.selectElectricalObject({ id: 'route_handle', type: 'dc', index: 0 });
assert.strictEqual(sandbox.WP.selectedVtxIdx, -1, 'Seleccionar codo de ruta debe limpiar vértice de polilínea');
assert.strictEqual(sandbox.selectedObstacleId, null, 'Seleccionar codo de ruta debe limpiar obstáculo');
target = sandbox.getUniversalSelectedTarget();
assert.strictEqual(target.type, 'route_vertex', 'El Gizmo debe apuntar al codo de ruta eléctrica');

// 5. Borrar vértice seleccionado respeta al vértice cuando está seleccionado y actualiza recuento
sandbox.wpSelectVertex(0);
const beforePts = sandbox.WP.polylines[0].points.length;
const deleted = sandbox.deleteUniversalSelectedObject();
assert.strictEqual(deleted, true, 'deleteUniversalSelectedObject debe borrar el vértice seleccionado');
assert.strictEqual(sandbox.WP.polylines[0].points.length, beforePts - 1, 'La polilínea debe tener un vértice menos');

console.log('✓ PASS: Todos los flujos de exclusión mutua CAD y Gizmo Universal pasaron.');
