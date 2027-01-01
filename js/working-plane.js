// RA-WORKING-PLANE-GUARDED — Módulo de Planos de Trabajo 3D y Tríada CAD (Arquitectura v2)
(function() {
  'use strict';
  // ── HELPERS GLOBALES Y FALLBACKS SEGUROS ──────────────────────────────
  function setElemText(id, val) {
    const el = (typeof document !== 'undefined') ? document.getElementById(id) : null;
    if (el) el.textContent = val;
  }
  if (typeof window !== 'undefined') {
    window.setElemText = setElemText;
  }

  if (typeof window !== 'undefined') {
    window.polygonPoints = window.polygonPoints || [];
    window.panelConfig = window.panelConfig || {
      modelo: 'Tier 1 Mono PERC 450W',
      tecnologia: 'Monocristalino',
      potencia: 450,
      largo: 2.10,
      ancho: 1.05,
      rendimiento: 21.5,
      precio: 135
    };
    window.magneticSnapActive = (typeof window.magneticSnapActive !== 'undefined') ? window.magneticSnapActive : true;
    window.userPanelOrientationPref = (typeof window.userPanelOrientationPref !== 'undefined') ? window.userPanelOrientationPref : 'portrait';
  }

  function getAddPointEntity() {
    return (typeof addPointEntity === 'function') ? addPointEntity : (typeof window !== 'undefined' ? window.addPointEntity : null);
  }
  function getAddPolylineEntity() {
    return (typeof addPolylineEntity === 'function') ? addPolylineEntity : (typeof window !== 'undefined' ? window.addPolylineEntity : null);
  }
  function getAddLabelEntity() {
    return (typeof addLabelEntity === 'function') ? addLabelEntity : (typeof window !== 'undefined' ? window.addLabelEntity : null);
  }



function getPolylineStringColor(polyIdx) {
  if (typeof window !== 'undefined' && window.RA && window.RA.Electrical && typeof window.RA.Electrical.getPolylineStringColor === 'function') {
    try {
      return window.RA.Electrical.getPolylineStringColor(polyIdx);
    } catch (e) {}
  }
  const palette = (typeof window !== 'undefined' && Array.isArray(window.RA_STRING_PALETTE)) ? window.RA_STRING_PALETTE : [];
  if (!palette.length) return "#00F0FF";
  const item = palette[polyIdx % palette.length];
  return item ? item.hex : "#00F0FF";
}

// SISTEMA INTEGRAL DE PLANOS DE TRABAJO 3D, MULTIPLANO Y TRÍADA RGB CAD
// ═════════════════════════════════════════════════════════════════════════════

window.WP = window.WP || {

  mode: 'idle',               // 'idle' | 'define-plane' | 'draw-poly'
  planes: [],                 // [{ id, name, pts3D: [p1,p2,p3], origin, normal, uVec, vVec, d, tiltDeg, azimuthDeg }]
  activePlaneIdx: -1,         // Índice del plano de trabajo activo
  planePts: [],               // Puntos temporales para definir plano (3 puntos)
  axisMode: 'p1p2',           // 'p1p2' | 'p1p3' | 'auto' — eje X del plano de trabajo
  polylines: [],              // [{ id, planeIdx, points: [Cartesian3], area, lineEnt, fillEnt }]
  activePolyPts: [],          // Vértices de la polilínea en curso
  selectedPolyIdx: 0,         // Polilínea seleccionada para edición
  selectedVtxIdx: -1,         // Vértice seleccionado para edición
  selectedPlaneVtxIdx: -1,    // Vértice maestro del plano activo seleccionado (0, 1, 2)
  isPlaneSelected: false,     // Si el plano activo está seleccionado explícitamente en escena
  showPlaneVertices: true,    // Visibilidad de vértices maestros y contorno de planos
  
  cursorPos: undefined,
  ents: {
    planePreview: [],
    activePoly: [],
    polys: [],
    gizmos: [],
    activePlaneMarker: [],
    inactivePlanes: []
  }
};

// ── Overlay 2D en Canvas para la Tríada RGB (100% visible sin oclusión) ───────
let triadCanvas = null;
let triadCtx = null;
let triadState = {
  active: false,
  x: 0,
  y: 0,
  scale: 1.0,
  pos3D: null,
  normal: null,
  xAxis: null,
  yAxis: null,
  zAxis: null,
  tiltDeg: 0,
  azimuthDeg: 0,
  camDist: 100,
  snapTarget: null,
  ents3D: [],
  previewEnts: []
};
window.triadState = triadState;

// ── Variables de seguimiento del ratón para cursor de fallback ──────────
// -- Tracking global del raton y activacion inteligente de la Triada 3D --
var _triadMouseX = -9999;
var _triadMouseY = -9999;

function cursorGizmoClear() {
  triadState.active = false;
  triadState.snapTarget = null;
  renderTriad2D();
}

function updateTriadAtMouse(clientX, clientY, target) {
  _triadMouseX = clientX;
  _triadMouseY = clientY;

  let isEditingObj = false;
  if (typeof getUniversalSelectedTarget === 'function') {
    try { isEditingObj = !!getUniversalSelectedTarget(); } catch(e){}
  }

  // La tríada del cursor con su telemetría SÓLO aparece al pulsar el botón para definir plano (WP.mode === 'define-plane')
  const isDefiningPlane = !isEditingObj && (typeof WP !== 'undefined' && WP && WP.mode === 'define-plane');

  if (!isDefiningPlane) {
    if (typeof triadState !== 'undefined' && triadState) {
      triadState.active = false;
      triadState.snapTarget = null;
      triadState.pos3D = null;
    }
    if (typeof cursorGizmoHide === 'function') {
      cursorGizmoHide();
    } else {
      renderTriad2D();
    }
    return;
  }

  // 1. Deteccion de elementos UI (sidebar, modales, paneles, controles)
  // Si el cursor esta sobre la interfaz, ocultar la triada y dejar el cursor estandar de Windows
  const el = target || document.elementFromPoint(clientX, clientY);
  if (el) {
    const isUI = el.closest && el.closest("#ra-sidebar, .sidebar, #ra-doc-modal, .doc-modal-box, .modal, .pane-dock, .engine-bar, #ra-rosa, #ra-status, #ra-autorot, button, input, select, textarea, .btn, [role=\"dialog\"], .engine-card-opt");
    const isCesium = el.id === "cesiumContainer" || (el.tagName === "CANVAS" && el.id !== "ra-triad-overlay") || (el.closest && el.closest("#cesiumContainer"));
    if (isUI || !isCesium) {
      cursorGizmoClear();
      return;
    }
  }

  // 2. Calculo 3D sobre el viewport de Cesium
  const currentViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
  const currentScene = currentViewer ? currentViewer.scene : null;
  const currentCamera = currentViewer ? currentViewer.camera : null;
  if (currentScene && currentScene.canvas) {
    try {
      const rect = currentScene.canvas.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
        cursorGizmoClear();
        return;
      }
      const winPos = new Cesium.Cartesian2(clientX - rect.left, clientY - rect.top);
      let pos3D = (typeof get3DPosition === "function") ? get3DPosition(winPos) : null;
      if (!Cesium.defined(pos3D) && typeof WP !== "undefined" && WP && WP.mode !== "define-plane") {
        try {
          const ray = currentCamera ? currentCamera.getPickRay(winPos) : null;
          if (ray && currentCamera) {
            pos3D = currentCamera.pickEllipsoid(winPos, currentScene.globe ? currentScene.globe.ellipsoid : Cesium.Ellipsoid.WGS84);
          }
        } catch(err){}
      }
      if (Cesium.defined(pos3D) && isFinite(pos3D.x)) {
        if (typeof WP !== "undefined") WP.cursorPos = pos3D;
        let targetPlane = (typeof wpFindPlaneUnderCursor === "function") ? wpFindPlaneUnderCursor(pos3D) : null;
        if (!targetPlane && typeof WP !== "undefined" && (WP.mode === "draw-poly" || WP.activePlaneIdx >= 0)) {
          targetPlane = (typeof wpGetActivePlane === "function") ? wpGetActivePlane() : null;
        }
        const norm = targetPlane ? targetPlane.normal : null;
        if (typeof cursorGizmoShowAt === "function") {
          cursorGizmoShowAt(pos3D, norm, winPos);
          return;
        }
      }
    } catch(err) {
      console.warn("[Triad] updateTriadAtMouse error:", err);
    }
  }
  if (typeof cursorGizmoHide === "function") cursorGizmoHide();
}

// ── Cursor de fallback: retícula simple cuando no hay hit 3D ─────────────
function renderFallbackCursor(mx, my) {
  if (!triadCtx || !triadCanvas) return;
  var s = 14;
  var gap = 4;
  triadCtx.save();
  triadCtx.strokeStyle = "rgba(255, 255, 255, 0.75)";
  triadCtx.lineWidth = 1.5;
  triadCtx.setLineDash([]);
  // Cruz horizontal
  triadCtx.beginPath();
  triadCtx.moveTo(mx - s, my);  triadCtx.lineTo(mx - gap, my);
  triadCtx.moveTo(mx + gap, my); triadCtx.lineTo(mx + s, my);
  // Cruz vertical
  triadCtx.moveTo(mx, my - s);  triadCtx.lineTo(mx, my - gap);
  triadCtx.moveTo(mx, my + gap); triadCtx.lineTo(mx, my + s);
  triadCtx.stroke();
  // Círculo central punteado
  triadCtx.beginPath();
  triadCtx.arc(mx, my, 5, 0, 2 * Math.PI);
  triadCtx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  triadCtx.lineWidth = 1;
  triadCtx.setLineDash([3, 3]);
  triadCtx.stroke();
  triadCtx.restore();
}

function ensureTriadCanvas() {
  if (!triadCanvas) {
    triadCanvas = document.getElementById('ra-triad-overlay');
    if (!triadCanvas) {
      triadCanvas = document.createElement('canvas');
      triadCanvas.id = 'ra-triad-overlay';
      triadCanvas.style.position = 'fixed';
      triadCanvas.style.left = '0';
      triadCanvas.style.top = '0';
      triadCanvas.style.width = '100vw';
      triadCanvas.style.height = '100vh';
      triadCanvas.style.pointerEvents = 'none';
      triadCanvas.style.zIndex = '10'; // [RA FIX] Render behind main UI panels (which are z-index 998+)
      document.body.appendChild(triadCanvas);
    }
    triadCtx = (typeof triadCanvas.getContext === 'function') ? triadCanvas.getContext('2d') : null;
    window.triadCanvas = triadCanvas;
    window.triadCtx = triadCtx;


    const updateSize = () => {
      if (triadCanvas) {
        const dpr = window.devicePixelRatio || 1;
        triadCanvas.width = window.innerWidth * dpr;
        triadCanvas.height = window.innerHeight * dpr;
        if (triadCtx) {
          triadCtx.resetTransform();
          triadCtx.scale(dpr, dpr);
        }
        if (triadState && triadState.active) renderTriad2D();
      }
    };
    window.addEventListener('resize', updateSize);
    updateSize();
  }
  const dpr = window.devicePixelRatio || 1;
  if (triadCanvas.width !== window.innerWidth * dpr || triadCanvas.height !== window.innerHeight * dpr) {
    triadCanvas.width = window.innerWidth * dpr;
    triadCanvas.height = window.innerHeight * dpr;
    if (triadCtx) {
      triadCtx.resetTransform();
      triadCtx.scale(dpr, dpr);
    }
  }
}

// [PODA FASE 4] wpElevatePointAboveSurface eliminado (0 usos)

// ── Inicialización de Primitivas 3D para el Cursor y Ghost Preview ───────────
function initTriad3DEntities() {
  // Option 1: 3D Triad removed to prevent giant lines piercing geometry
  if (triadState.ents3D) {
    if (viewer && viewer.entities) {
      triadState.ents3D.forEach(e => viewer.entities.remove(e));
    }
    triadState.ents3D = [];
  }
}

function changeTriadScale(delta) {
  triadState.scale = Math.max(0.25, Math.min(5.0, (triadState.scale || 1.0) + delta));
  showStatus('📏 TAMAÑO DE TRÍADA: ' + Math.round(triadState.scale * 100) + '%', 1500);
  const sizeLbl = document.getElementById('wp-triad-scale-lbl');
  if (sizeLbl) sizeLbl.textContent = Math.round(triadState.scale * 100) + '%';
  renderTriad2D();
}

function cursorGizmoHide() {
  triadState.active = false;
  triadState.snapTarget = null;
  renderTriad2D();
}

// ── OPCIÓN 1: LIBERTAD TOTAL DE CURSOR SIN IMANTACIÓN A VÉRTICES CREADOS ─────
function wpFindSnapTarget(cursorPos) {
  if (!cursorPos || !magneticSnapActive) return null;
  let best = null;

  // Únicamente snapping al primer vértice (P0) de la polilínea activa para facilitar cierre limpio
  if (WP.mode === 'draw-poly' && WP.activePolyPts && WP.activePolyPts.length >= 3) {
    const firstPt = WP.activePolyPts[0];
    let isSnapped = false;
    if (typeof scene !== 'undefined' && scene && typeof Cesium !== 'undefined' && Cesium.SceneTransforms) {
      try {
        const p0Screen = Cesium.SceneTransforms.wgs84ToWindowCoordinates(scene, firstPt);
        const curMouseX = (typeof _triadMouseX === 'number') ? _triadMouseX : (triadState.x || (window.innerWidth / 2));
        const curMouseY = (typeof _triadMouseY === 'number') ? _triadMouseY : (triadState.y || (window.innerHeight / 2));
        if (p0Screen && Math.hypot(curMouseX - p0Screen.x, curMouseY - p0Screen.y) <= 24) {
          isSnapped = true;
        }
      } catch (e) {}
    }
    if (!isSnapped) {
      const d = Cesium.Cartesian3.distance(cursorPos, firstPt);
      if (d < 1.0) isSnapped = true;
    }
    if (isSnapped) {
      best = { pos: firstPt, type: 'CLOSE_VTX', label: '<i data-lucide=\"magnet\" class=\"icon-sm\"></i> SNAP: Cerrar Cubierta (Punto Inicial)' };
    }
  }

  return best;
}

function cursorGizmoShowAt(pos, explicitNormal, windowPos) {
  if (typeof WP !== 'undefined' && WP && WP.mode !== 'define-plane') {
    cursorGizmoHide();
    return;
  }
  if (!Cesium.defined(pos) || !windowPos) { cursorGizmoHide(); return; }
  ensureTriadCanvas();
  initTriad3DEntities();

  // Comprobar snapping magnetico
  const snap = wpFindSnapTarget(pos);
  triadState.snapTarget = snap;
  const effectivePos = snap ? snap.pos : pos;

  triadState.active = true;
  triadState.x = windowPos.x;
  triadState.y = windowPos.y;
  triadState.pos3D = Cesium.Cartesian3.clone(effectivePos);

  // Distancia a la camara
  const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
  const camPos = (currentCamera && currentCamera.positionWC) ? currentCamera.positionWC : ((currentCamera && currentCamera.position) ? currentCamera.position : null);
  const camDist = camPos ? Cesium.Cartesian3.distance(camPos, effectivePos) : 100;
  triadState.camDist = camDist;
  
  // Cachear transformación cartográfica (Optimización Arquitectónica)
  try {
    const carto = Cesium.Cartographic.fromCartesian(effectivePos);
    triadState.cachedAltM = carto ? carto.height : 0;
  } catch(e) { triadState.cachedAltM = 0; }

  // 1. Obtener la Normal (desde plano activo, faldon detectado o muestreo)
  let normal = null;
  if (explicitNormal && Cesium.Cartesian3.magnitude(explicitNormal) > 1e-4) {
    normal = Cesium.Cartesian3.normalize(explicitNormal, new Cesium.Cartesian3());
  } else {
    // Si estamos definiendo plano y ya tenemos P1 y P2, calcular la normal provisional con el cursor
    if (typeof WP !== "undefined" && WP && WP.mode === "define-plane" && WP.planePts && WP.planePts.length === 2) {
      const v1 = Cesium.Cartesian3.subtract(WP.planePts[1], WP.planePts[0], new Cesium.Cartesian3());
      const v2 = Cesium.Cartesian3.subtract(effectivePos, WP.planePts[0], new Cesium.Cartesian3());
      const crossN = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
      if (Cesium.Cartesian3.magnitude(crossN) > 0.01) {
        normal = Cesium.Cartesian3.normalize(crossN, new Cesium.Cartesian3());
      }
    }
    
    if (!normal) {
      normal = cursorGizmoSurfaceNormal(windowPos, effectivePos);
    }
  }

  const radial = (typeof Cesium !== "undefined" && Cesium.Ellipsoid && Cesium.Ellipsoid.WGS84)
    ? Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(effectivePos, new Cesium.Cartesian3())
    : Cesium.Cartesian3.normalize(effectivePos, new Cesium.Cartesian3());
  if (!normal || Cesium.Cartesian3.magnitude(normal) < 1e-4) {
    normal = Cesium.Cartesian3.clone(radial);
  } else {
    if (Cesium.Cartesian3.dot(normal, radial) < 0) {
      normal = Cesium.Cartesian3.negate(normal, new Cesium.Cartesian3());
    }
  }

  // 2. BASE ORTONORMAL ORIENTADA AL PLANO DE TRABAJO (Ejes X e Y locales)
  let uVec = null;
  let vVec = null;

  // Caso A: Durante la definicion de plano
  if (typeof WP !== "undefined" && WP && WP.mode === "define-plane") {
    if (WP.planePts && WP.planePts.length === 1) {
      // P1 fijado -> Eje X apunta hacia la posicion actual del cursor
      const dirP1 = Cesium.Cartesian3.subtract(effectivePos, WP.planePts[0], new Cesium.Cartesian3());
      if (Cesium.Cartesian3.magnitude(dirP1) > 0.05) {
        uVec = Cesium.Cartesian3.normalize(dirP1, new Cesium.Cartesian3());
        vVec = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      }
    } else if (WP.planePts && WP.planePts.length === 2) {
      // P1 y P2 fijados -> Eje X fijo P1->P2, Eje Y guiado hacia Cursor
      try {
        const previewPlane = wpComputePlaneFrom3Points(WP.planePts[0], WP.planePts[1], effectivePos, WP.axisMode || "p1p2");
        if (previewPlane && previewPlane.uVec && previewPlane.vVec) {
          uVec = Cesium.Cartesian3.clone(previewPlane.uVec);
          vVec = Cesium.Cartesian3.clone(previewPlane.vVec);
          normal = Cesium.Cartesian3.clone(previewPlane.normal);
        }
      } catch(e){}
    }
  }

  // Caso B: Plano de trabajo activo ya fijado
  if (!uVec) {
    const activePl = (typeof wpGetActivePlane === "function") ? wpGetActivePlane() : null;
    if (activePl && activePl.uVec && activePl.vVec) {
      uVec = Cesium.Cartesian3.clone(activePl.uVec);
      vVec = Cesium.Cartesian3.clone(activePl.vVec);
      if (explicitNormal || WP.mode === "draw-poly" || (typeof currentStep !== "undefined" && currentStep >= 2)) {
        normal = Cesium.Cartesian3.clone(activePl.normal);
      }
    }
  }

  // Caso C: Fallback generico cardinal si no hay plano definido
  if (!uVec || Cesium.Cartesian3.magnitude(uVec) < 1e-4) {
    uVec = Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(uVec) < 1e-4) {
      uVec = Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
    }
    uVec = Cesium.Cartesian3.normalize(uVec, new Cesium.Cartesian3());
  }
  if (!vVec || Cesium.Cartesian3.magnitude(vVec) < 1e-4) {
    vVec = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
  }

  const cosTilt = Math.abs(Cesium.Cartesian3.dot(normal, radial));
  const tiltDeg = Cesium.Math.toDegrees(Math.acos(Cesium.Math.clamp(cosTilt, 0, 1)));

  const east = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.cross(Cesium.Cartesian3.UNIT_Z, radial, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const northVec = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.cross(radial, east, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const nDotNorth = Cesium.Cartesian3.dot(normal, northVec);
  const nDotEast = Cesium.Cartesian3.dot(normal, east);
  let azimuthDeg = Cesium.Math.toDegrees(Math.atan2(nDotEast, nDotNorth));
  azimuthDeg = ((azimuthDeg % 360) + 360) % 360;

  triadState.xAxis = uVec;
  triadState.yAxis = vVec;
  triadState.zAxis = normal;
  triadState.tiltDeg = tiltDeg;
  triadState.azimuthDeg = azimuthDeg;

  renderTriad2D();
}


// ── GIZMO 3D Y GESTIÓN INDIVIDUAL DE PANELES FV ──────────────────────────────

// ── GIZMO 3D INTERACTIVO PARA VÉRTICES DE POLILÍNEA ──────────────────────────
let vtxGizmoState = (typeof window !== 'undefined' && window.vtxGizmoState) ? window.vtxGizmoState : {
  active: false,
  mode: null, // 'u-axis', 'v-axis', 'center-drag'
  hoveredPart: null,
  startMouse: null,
  startVtxU: 0,
  startVtxV: 0,
  startHitU: 0,
  startHitV: 0,
  screen: null,
  wasDragging: false
};
if (typeof window !== 'undefined') window.vtxGizmoState = vtxGizmoState;

window.getSelectedVertexData = getSelectedVertexData;
function getSelectedVertexData() {
  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (!poly || WP.selectedVtxIdx < 0 || WP.selectedVtxIdx >= poly.points.length) return null;
  const pt = poly.points[WP.selectedVtxIdx];
  if (!pt) return null;

  // Obtener el plano asignado a la polilínea o el plano activo
  let wpPlane = null;
  if (poly.planeId && WP.planes && WP.planes.length > 0) {
    wpPlane = WP.planes.find(p => p.id === poly.planeId) || null;
  }
  if (!wpPlane && typeof poly.planeIdx === 'number' && WP.planes && WP.planes[poly.planeIdx]) {
    wpPlane = WP.planes[poly.planeIdx];
  }
  if (!wpPlane) wpPlane = wpGetActivePlane();
  if (!wpPlane && typeof getObstacleActivePlane === 'function') wpPlane = getObstacleActivePlane();

  const origin = (wpPlane && wpPlane.origin) ? wpPlane.origin : pt;

  let normal = (wpPlane && wpPlane.normal) ? wpPlane.normal : null;
  if (!normal || typeof normal.x !== 'number' || isNaN(normal.x) || Cesium.Cartesian3.magnitude(normal) < 1e-4) {
    normal = Cesium.Cartesian3.normalize(pt, new Cesium.Cartesian3());
  } else {
    normal = Cesium.Cartesian3.normalize(normal, new Cesium.Cartesian3());
  }

  let uVec = (wpPlane && wpPlane.uVec) ? wpPlane.uVec : null;
  if (!uVec || typeof uVec.x !== 'number' || isNaN(uVec.x) || Cesium.Cartesian3.magnitude(uVec) < 1e-4) {
    uVec = Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(uVec) < 0.01) {
      Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_X, uVec);
    }
  }
  uVec = Cesium.Cartesian3.normalize(uVec, new Cesium.Cartesian3());

  let vVec = (wpPlane && wpPlane.vVec) ? wpPlane.vVec : null;
  if (!vVec || typeof vVec.x !== 'number' || isNaN(vVec.x) || Cesium.Cartesian3.magnitude(vVec) < 1e-4) {
    vVec = Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3());
  }
  vVec = Cesium.Cartesian3.normalize(vVec, new Cesium.Cartesian3());

  const wp = { origin, normal, uVec, vVec, plane: { origin, normal } };

  const diff = Cesium.Cartesian3.subtract(pt, origin, new Cesium.Cartesian3());
  const u = Cesium.Cartesian3.dot(diff, uVec);
  const v = Cesium.Cartesian3.dot(diff, vVec);
  return { poly, pt, u, v, wp, vIdx: WP.selectedVtxIdx };
}

function checkVertexGizmoHit(mx, my) {
  const vtxData = getSelectedVertexData();
  if (!vtxData || !vtxGizmoState.screen) return null;
  const s = vtxGizmoState.screen;
  const dx = mx - s.ox;
  const dy = my - s.oy;
  const distCenter = Math.sqrt(dx * dx + dy * dy);

  if (distCenter <= 16 * s.scale) return 'center-drag';

  const duX = s.pU.x - s.ox, duY = s.pU.y - s.oy;
  const lenU = Math.sqrt(duX * duX + duY * duY);
  if (lenU > 1) {
    const projU = (dx * duX + dy * duY) / lenU;
    const perpU = Math.abs(-dx * duY + dy * duX) / lenU;
    if (projU >= 0 && projU <= lenU + 10 && perpU <= 14 * s.scale) return 'u-axis';
  }

  const dvX = s.pV.x - s.ox, dvY = s.pV.y - s.oy;
  const lenV = Math.sqrt(dvX * dvX + dvY * dvY);
  if (lenV > 1) {
    const projV = (dx * dvX + dy * dvY) / lenV;
    const perpV = Math.abs(-dx * dvY + dy * dvX) / lenV;
    if (projV >= 0 && projV <= lenV + 10 && perpV <= 14 * s.scale) return 'v-axis';
  }
  return null;
}

// [PODA FASE 4] renderVertexGizmo2D eliminado (0 usos; SSOT renderUniversalGizmo2D)

let panelGizmoState = (typeof window !== 'undefined' && window.panelGizmoState) ? window.panelGizmoState : {
  active: false,
  mode: null,
  startMouse: null,
  startPanelU: 0,
  startPanelV: 0,
  startHitU: 0,
  startHitV: 0,
  startAngleRad: 0,
  screen: null,
  wasDragging: false
};
if (typeof window !== 'undefined') window.panelGizmoState = panelGizmoState;

let obsGizmoState = (typeof window !== 'undefined' && window.obsGizmoState) ? window.obsGizmoState : {
  active: false,
  mode: null,
  startMouse: null,
  startObsU: 0,
  startObsV: 0,
  startObsRot: 0,
  startHitU: 0,
  startHitV: 0,
  startAngleRad: 0,
  hoveredPart: null,
  wasDragging: false
};
if (typeof window !== 'undefined') window.obsGizmoState = obsGizmoState;

function getSelectedPanel() {
  if (typeof selectedPanelIndex === 'undefined' || selectedPanelIndex < 0) return null;
  const panelsArray = (window.allRenderedPanels && window.allRenderedPanels.length > 0)
    ? window.allRenderedPanels
    : (typeof lastRoofInfo !== 'undefined' && lastRoofInfo ? lastRoofInfo.panels : null);
  if (!panelsArray || selectedPanelIndex >= panelsArray.length) return null;
  return panelsArray[selectedPanelIndex] || null;
}
if (typeof window !== 'undefined') window.getSelectedPanel = getSelectedPanel;

// [PODA FASE 4] checkPanelGizmoHit y renderPanelGizmo2D eliminados (0 usos; SSOT renderUniversalGizmo2D)

function deleteSelectedPanel() {
  const indicesToDelete = (typeof window !== 'undefined' && Array.isArray(window.selectedPanelIndices) && window.selectedPanelIndices.length > 0)
    ? Array.from(new Set(window.selectedPanelIndices)).filter(idx => typeof idx === 'number' && idx >= 0).sort((a, b) => b - a)
    : ((typeof selectedPanelIndex !== 'undefined' && selectedPanelIndex >= 0) ? [selectedPanelIndex] : []);

  if (indicesToDelete.length === 0) return;

  const panelsArray = (window.allRenderedPanels && window.allRenderedPanels.length > 0)
    ? window.allRenderedPanels
    : (typeof lastRoofInfo !== 'undefined' && lastRoofInfo ? lastRoofInfo.panels : null);
  if (!panelsArray || panelsArray.length === 0) return;

  const affectedPolyIndices = new Set();
  indicesToDelete.forEach(idx => {
    const p = panelsArray[idx];
    if (p && typeof p.polyIdx !== 'undefined') affectedPolyIndices.add(p.polyIdx);
  });
  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapPanelDelete === 'function') {
    affectedPolyIndices.forEach(pIdx => window.RAundo.snapPanelDelete(pIdx));
  }

  indicesToDelete.forEach(idx => {
    const panel = panelsArray[idx];
    if (!panel) return;
    panel.deleted = true;
    if (panel.rawPanel) panel.rawPanel.deleted = true;

    const pPolyIdx = (typeof panel.polyIdx === 'number') ? panel.polyIdx : ((typeof WP !== 'undefined' && WP && WP.selectedPolyIdx >= 0) ? WP.selectedPolyIdx : 0);

    if (typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines[pPolyIdx]) {
      const poly = WP.polylines[pPolyIdx];
      if (poly) {
        if (!Array.isArray(poly.deletedPanels)) poly.deletedPanels = [];
        poly.deletedPanels.push({
          panelId: panel.panelId || (panel.rawPanel && panel.rawPanel.panelId) || ('pan_' + pPolyIdx + '_' + (panel.layoutIndex ?? panel.localIdx ?? idx)),
          layoutIndex: (typeof panel.layoutIndex === 'number') ? panel.layoutIndex : (panel.rawPanel && panel.rawPanel.layoutIndex),
          localIdx: (typeof panel.localIdx === 'number') ? panel.localIdx : (panel.rawPanel && panel.rawPanel.localIdx),
          u: (typeof panel.u === 'number') ? panel.u : (panel.rawPanel && panel.rawPanel.u),
          v: (typeof panel.v === 'number') ? panel.v : (panel.rawPanel && panel.rawPanel.v),
          center: panel.center ? Cesium.Cartesian3.clone(panel.center) : (panel.rawPanel && panel.rawPanel.center ? Cesium.Cartesian3.clone(panel.rawPanel.center) : null)
        });
        poly.roofInfo = null;
      }
    } else if (typeof lastRoofInfo !== 'undefined' && lastRoofInfo && Array.isArray(lastRoofInfo.panels)) {
      lastRoofInfo.panels = lastRoofInfo.panels.filter((p, pIdx) => pIdx !== idx && !p.deleted);
    }
  });

  if (typeof viewer !== 'undefined' && viewer && viewer.entities && typeof window !== 'undefined' && Array.isArray(window.panelOutlineEntities)) {
    window.panelOutlineEntities.forEach(e => { try { viewer.entities.remove(e); } catch(_) {} });
    window.panelOutlineEntities = [];
    if (typeof panelOutlineEntity !== 'undefined') panelOutlineEntity = null;
  }

  if (typeof window !== 'undefined' && window.allRenderedPanels && Array.isArray(window.allRenderedPanels)) {
    indicesToDelete.forEach(idx => {
      if (idx >= 0 && idx < window.allRenderedPanels.length) {
        window.allRenderedPanels.splice(idx, 1);
      }
    });
  }

  if (typeof window !== 'undefined' && window.solarSimState) {
    if (typeof window.wpInvalidateHeatmap === 'function') {
      window.wpInvalidateHeatmap('panel_eliminado');
    } else {
      window.solarSimState.annualHeatmapData = null;
      window.solarSimState.annualHeatmapDirty = true;
    }
  }

  const deletedCount = indicesToDelete.length;
  if (typeof window !== 'undefined') {
    window.selectedPanelIndices = [];
    window.selectedPanelIndex = -1;
  }
  selectedPanelIndex = -1;
  if (typeof selectPanel === 'function') selectPanel(-1);
  if (typeof updatePanelSelectionUI === 'function') updatePanelSelectionUI();
  if (typeof wpHideUniversalGizmo === 'function') wpHideUniversalGizmo();

  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels(true);
  if (typeof recalculateSolarYield === 'function') recalculateSolarYield();
  if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();
  if (typeof renderTriad2D === 'function') renderTriad2D();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
  if (typeof viewer !== 'undefined' && viewer && viewer.scene && typeof viewer.scene.requestRender === 'function') {
    viewer.scene.requestRender();
  }
  if (typeof showStatus === 'function') {
    showStatus(deletedCount > 1
      ? ('<i data-lucide="trash-2" class="icon-sm"></i> ' + deletedCount + ' MÓDULOS FV ELIMINADOS')
      : '<i data-lucide="trash-2" class="icon-sm"></i> MÓDULO FV ELIMINADO', 2000);
  }
}
if (typeof window !== 'undefined') window.deleteSelectedPanel = deleteSelectedPanel;

function toScreen(pos3D) {
  const scene = typeof viewer !== 'undefined' && viewer ? viewer.scene : (window.viewer ? window.viewer.scene : null);
  if (!scene || !pos3D) return null;
  try {
    if (Cesium.SceneTransforms && Cesium.SceneTransforms.worldToWindowCoordinates) {
      const res = Cesium.SceneTransforms.worldToWindowCoordinates(scene, pos3D);
      if (res && typeof res.x === "number" && isFinite(res.x)) return res;
    }
    if (Cesium.SceneTransforms && Cesium.SceneTransforms.wgs84ToWindowCoordinates) {
      const res = Cesium.SceneTransforms.wgs84ToWindowCoordinates(scene, pos3D);
      if (res && typeof res.x === "number" && isFinite(res.x)) return res;
    }
  } catch(e) {}
  return null;
}

// ── GESTIÓN DE ANIMACIÓN Y FADE IN / FADE OUT ON-HOVER (ZERO CLUTTER) ────────
var _labelHoverStates = (typeof _labelHoverStates !== 'undefined') ? _labelHoverStates : new Map();
var _hoverFadeRafId = null;
var _hasHoverFadeTransitions = false;

function _requestHoverFadeNextFrame() {
  if (_hoverFadeRafId) return;
  if (typeof requestAnimationFrame !== 'function') return;
  _hoverFadeRafId = requestAnimationFrame(() => {
    _hoverFadeRafId = null;
    if (typeof renderTriad2D === 'function') renderTriad2D();
    // [PERF AAA] El canvas 2D es un overlay HTML independiente; no forzar scene.requestRender() WebGL 3D por un fade de etiqueta 2D
  });
}

function _isCursorInBox(mx, my, box, pad) {
  if (!box || typeof mx !== 'number' || typeof my !== 'number') return false;
  const p = (pad !== undefined) ? pad : 8;
  return mx >= box.x - p && mx <= box.x + box.w + p &&
         my >= box.y - p && my <= box.y + box.h + p;
}

function _isPointInScreenPolygon(px, py, screenPts) {
  if (!screenPts || screenPts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = screenPts.length - 1; i < screenPts.length; j = i++) {
    const xi = screenPts[i].x, yi = screenPts[i].y;
    const xj = screenPts[j].x, yj = screenPts[j].y;
    const intersect = ((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function _updateLabelHoverAlpha(key, isHovered, now) {
  let state = _labelHoverStates.get(key);
  if (!state) {
    state = {
      alpha: 0.0,
      targetAlpha: 0.0,
      lastTime: now,
      box: null
    };
    _labelHoverStates.set(key, state);
  }
  const dt = Math.min(0.1, Math.max(0.001, (now - (state.lastTime || now)) / 1000.0));
  state.lastTime = now;
  state.targetAlpha = isHovered ? 1.0 : 0.0;

  if (state.alpha < state.targetAlpha) {
    // Fade in: 150 ms (0.15 s)
    state.alpha = Math.min(1.0, state.alpha + dt / 0.15);
  } else if (state.alpha > state.targetAlpha) {
    // Fade out: 300 ms (0.30 s)
    state.alpha = Math.max(0.0, state.alpha - dt / 0.30);
  }

  if (Math.abs(state.alpha - state.targetAlpha) > 0.002) {
    _hasHoverFadeTransitions = true;
  }

  return state;
}

let _triadScratch = null;
function _getTriadScratch() {
  if (!_triadScratch && typeof Cesium !== 'undefined' && Cesium.Cartesian3) {
    _triadScratch = {
      diff: new Cesium.Cartesian3(),
      scaled: new Cesium.Cartesian3(),
      tipX: new Cesium.Cartesian3(),
      tipY: new Cesium.Cartesian3(),
      tipZ: new Cesium.Cartesian3(),
      center: new Cesium.Cartesian3(),
      toCam: new Cesium.Cartesian3()
    };
  }
  return _triadScratch;
}

function renderTriad2D() {
  if (typeof window !== 'undefined' && window.RACapture && window.RACapture.enabled) return; // [CAPTURA] overlay CAD oculto
  try {
    ensureTriadCanvas();
    const scene = typeof viewer !== 'undefined' && viewer ? viewer.scene : (window.viewer ? window.viewer.scene : null);
    if (!triadCtx || !triadCanvas || !scene) return;
    const camera = scene ? scene.camera : (typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null));
    const _sc = _getTriadScratch();
    triadCtx.clearRect(0, 0, triadCanvas.width, triadCanvas.height);

    _hasHoverFadeTransitions = false;
    const animNow = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const hoverMouseX = (typeof _triadMouseX === 'number') ? _triadMouseX : -9999;
    const hoverMouseY = (typeof _triadMouseY === 'number') ? _triadMouseY : -9999;

    // ── LÍNEA GUÍA ELÁSTICA EN TIEMPO REAL (RUBBER-BAND 2D SCREEN-SPACE AUTÓNOMA) ──
    if (typeof WP !== 'undefined' && WP && WP.mode === 'define-plane' && WP.planePts && WP.planePts.length > 0) {
      try {
        const pCount = WP.planePts.length;
        const p1Screen = toScreen(WP.planePts[0]);
        const camPosWC = (camera && camera.positionWC) ? camera.positionWC : ((camera && camera.position) ? camera.position : null);
        const camDirWC = (camera && camera.directionWC) ? camera.directionWC : ((camera && camera.direction) ? camera.direction : null);
        const isP1Front = p1Screen && camPosWC && camDirWC && Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(WP.planePts[0], camPosWC, _sc ? _sc.diff : new Cesium.Cartesian3()), camDirWC) > 0;

        const curMouseX = (typeof _triadMouseX === 'number') ? _triadMouseX : (triadState.x || (window.innerWidth / 2));
        const curMouseY = (typeof _triadMouseY === 'number') ? _triadMouseY : (triadState.y || (window.innerHeight / 2));
        const active3D = triadState.pos3D || WP.planePts[pCount - 1];

        if (pCount === 1 && isP1Front) {
          // Línea elástica viva P1 -> Cursor del ratón
          triadCtx.save();
          triadCtx.beginPath();
          triadCtx.moveTo(p1Screen.x, p1Screen.y);
          triadCtx.lineTo(curMouseX, curMouseY);
          triadCtx.strokeStyle = "#F59E0B";
          triadCtx.lineWidth = 3.5;
          triadCtx.shadowColor = "#F59E0B";
          triadCtx.shadowBlur = 10;
          triadCtx.stroke();

          // Píldora con distancia métrica en tiempo real en el punto medio
          const midX = (p1Screen.x + curMouseX) / 2;
          const midY = (p1Screen.y + curMouseY) / 2;
          const dM = active3D ? Cesium.Cartesian3.distance(WP.planePts[0], active3D) : 0;
          if (dM > 0.05) {
            const distText = dM.toFixed(2) + " m";
            triadCtx.font = "bold 11px sans-serif";
            const tw = triadCtx.measureText(distText).width;
            triadCtx.fillStyle = "rgba(15, 23, 42, 0.90)";
            triadCtx.strokeStyle = "#F59E0B";
            triadCtx.lineWidth = 1.5;
            triadCtx.shadowBlur = 0;
            triadCtx.beginPath();
            if (triadCtx.roundRect) triadCtx.roundRect(midX - tw / 2 - 8, midY - 10, tw + 16, 20, 4);
            else triadCtx.rect(midX - tw / 2 - 8, midY - 10, tw + 16, 20);
            triadCtx.fill();
            triadCtx.stroke();
            triadCtx.fillStyle = "#FBBF24";
            triadCtx.fillText(distText, midX - tw / 2, midY + 4);
          }
          triadCtx.restore();
        } else if (pCount === 2 && isP1Front) {
          const p2Screen = toScreen(WP.planePts[1]);
          const isP2Front = p2Screen && camPosWC && camDirWC && Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(WP.planePts[1], camPosWC, _sc ? _sc.diff : new Cesium.Cartesian3()), camDirWC) > 0;

          if (isP2Front) {
            // Triángulo elástico cerrado P1 -> P2 -> Cursor -> P1
            triadCtx.save();
            triadCtx.beginPath();
            triadCtx.moveTo(p1Screen.x, p1Screen.y);
            triadCtx.lineTo(p2Screen.x, p2Screen.y);
            triadCtx.lineTo(curMouseX, curMouseY);
            triadCtx.closePath();
            triadCtx.fillStyle = "rgba(56, 189, 248, 0.18)";
            triadCtx.fill();

            // Arista fija P1 - P2
            triadCtx.beginPath();
            triadCtx.moveTo(p1Screen.x, p1Screen.y);
            triadCtx.lineTo(p2Screen.x, p2Screen.y);
            triadCtx.strokeStyle = "#38BDF8";
            triadCtx.lineWidth = 3.5;
            triadCtx.shadowColor = "#38BDF8";
            triadCtx.shadowBlur = 8;
            triadCtx.stroke();

            // Aristas elásticas hacia cursor
            triadCtx.beginPath();
            triadCtx.moveTo(p2Screen.x, p2Screen.y);
            triadCtx.lineTo(curMouseX, curMouseY);
            triadCtx.lineTo(p1Screen.x, p1Screen.y);
            triadCtx.strokeStyle = "#F59E0B";
            triadCtx.lineWidth = 3.0;
            triadCtx.shadowColor = "#F59E0B";
            triadCtx.shadowBlur = 8;
            triadCtx.stroke();

            // Píldora métrica P2 -> Cursor
            const mid2X = (p2Screen.x + curMouseX) / 2;
            const mid2Y = (p2Screen.y + curMouseY) / 2;
            const d2M = active3D ? Cesium.Cartesian3.distance(WP.planePts[1], active3D) : 0;
            if (d2M > 0.05) {
              const dist2Text = d2M.toFixed(2) + " m";
              triadCtx.font = "bold 11px sans-serif";
              const tw2 = triadCtx.measureText(dist2Text).width;
              triadCtx.fillStyle = "rgba(15, 23, 42, 0.90)";
              triadCtx.strokeStyle = "#F59E0B";
              triadCtx.lineWidth = 1.5;
              triadCtx.shadowBlur = 0;
              triadCtx.beginPath();
              if (triadCtx.roundRect) triadCtx.roundRect(mid2X - tw2 / 2 - 8, mid2Y - 10, tw2 + 16, 20, 4);
              else triadCtx.rect(mid2X - tw2 / 2 - 8, mid2Y - 10, tw2 + 16, 20);
              triadCtx.fill();
              triadCtx.stroke();
              triadCtx.fillStyle = "#FBBF24";
              triadCtx.fillText(dist2Text, mid2X - tw2 / 2, mid2Y + 4);
            }
            triadCtx.restore();
          }
        }
      } catch(eRubber) { console.warn("[RubberBand] error:", eRubber); }
    }

    // ── LÍNEA GUÍA ELÁSTICA Y DIANA DE SNAP EN CIERRE DE POLILÍNEA (OPCIÓN 1 SIN BADGE) ──
    if (typeof WP !== 'undefined' && WP && WP.mode === 'draw-poly' && WP.activePolyPts && WP.activePolyPts.length > 0) {
      try {
        const polyCount = WP.activePolyPts.length;
        const pLast = WP.activePolyPts[polyCount - 1];
        const pLastScreen = toScreen(pLast);
        const camPosWC = (camera && camera.positionWC) ? camera.positionWC : ((camera && camera.position) ? camera.position : null);
        const camDirWC = (camera && camera.directionWC) ? camera.directionWC : ((camera && camera.direction) ? camera.direction : null);
        const isLastFront = pLastScreen && camPosWC && camDirWC && Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(pLast, camPosWC, _sc ? _sc.diff : new Cesium.Cartesian3()), camDirWC) > 0;

        const curMouseX = (typeof _triadMouseX === 'number') ? _triadMouseX : (triadState.x || (window.innerWidth / 2));
        const curMouseY = (typeof _triadMouseY === 'number') ? _triadMouseY : (triadState.y || (window.innerHeight / 2));

        let isSnapClose = false;
        let snapTargetX = curMouseX;
        let snapTargetY = curMouseY;
        let p0Screen = null;

        if (polyCount >= 3) {
          const p0 = WP.activePolyPts[0];
          p0Screen = toScreen(p0);
          const isP0Front = p0Screen && camPosWC && camDirWC && Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(p0, camPosWC, _sc ? _sc.diff : new Cesium.Cartesian3()), camDirWC) > 0;
          if (isP0Front && p0Screen) {
            const distToP0 = Math.hypot(curMouseX - p0Screen.x, curMouseY - p0Screen.y);
            if (distToP0 <= 30) {
              isSnapClose = true;
              snapTargetX = p0Screen.x;
              snapTargetY = p0Screen.y;
            }
          }
        }

        // Actualizar snapTarget en triadState para compatibilidad directa de clics en escena
        if (typeof triadState !== 'undefined' && triadState) {
          if (isSnapClose) {
            triadState.snapTarget = { pos: WP.activePolyPts[0], type: 'CLOSE_VTX' };
          } else if (triadState.snapTarget && triadState.snapTarget.type === 'CLOSE_VTX') {
            triadState.snapTarget = null;
          }
        }

        // Conmutar cursor visual del canvas de Cesium: pointer si hace snap de cierre, crosshair si dibuja normal
        if (scene && scene.canvas) {
          scene.canvas.style.cursor = isSnapClose ? 'pointer' : 'crosshair';
        }

        // 1. Línea elástica viva (rubber-band) desde el último vértice
        if (isLastFront) {
          triadCtx.save();
          triadCtx.beginPath();
          triadCtx.moveTo(pLastScreen.x, pLastScreen.y);
          triadCtx.lineTo(snapTargetX, snapTargetY);

          if (isSnapClose) {
            // Imantación a P0 para cierre de polilínea: verde esmeralda brillante sólido
            triadCtx.strokeStyle = "#10B981";
            triadCtx.lineWidth = 3.5;
            triadCtx.shadowColor = "#10B981";
            triadCtx.shadowBlur = 10;
            triadCtx.setLineDash([]);
          } else {
            // Guía al cursor: ámbar discreto punteado
            triadCtx.strokeStyle = "#F59E0B";
            triadCtx.lineWidth = 2.5;
            triadCtx.shadowColor = "#F59E0B";
            triadCtx.shadowBlur = 6;
            triadCtx.setLineDash([6, 4]);
          }
          triadCtx.stroke();
          triadCtx.restore();

          // Medición provisional en vivo (distancia en metros del último vértice al cursor o cierre)
          let liveDist = 0;
          if (isSnapClose && polyCount >= 3) {
            liveDist = Cesium.Cartesian3.distance(pLast, WP.activePolyPts[0]);
          } else if (WP.cursorPos) {
            const plane = (typeof wpGetActivePlane === 'function') ? wpGetActivePlane() : null;
            const targetPos = (plane && typeof wpProjectPointToActivePlane === 'function')
              ? wpProjectPointToActivePlane(WP.cursorPos)
              : WP.cursorPos;
            liveDist = Cesium.Cartesian3.distance(pLast, targetPos);
          }

          if (liveDist > 0.15) {
            const distText = (isSnapClose ? "Cerrar: " : "") + liveDist.toFixed(2) + " m";
            const midX = (pLastScreen.x + snapTargetX) / 2;
            const midY = (pLastScreen.y + snapTargetY) / 2;

            triadCtx.save();
            triadCtx.font = "bold 10.5px 'JetBrains Mono', Inter, monospace";
            const tw = triadCtx.measureText(distText).width;
            const bw = tw + 14;
            const bh = 19;
            const bx = midX - bw / 2;
            const by = midY - bh / 2;

            triadCtx.beginPath();
            if (typeof triadCtx.roundRect === 'function') {
              triadCtx.roundRect(bx, by, bw, bh, 4);
            } else {
              triadCtx.rect(bx, by, bw, bh);
            }
            triadCtx.fillStyle = isSnapClose ? "rgba(6, 78, 59, 0.94)" : "rgba(15, 23, 42, 0.92)";
            triadCtx.fill();
            triadCtx.strokeStyle = isSnapClose ? "#10B981" : "#F59E0B";
            triadCtx.lineWidth = 1.5;
            triadCtx.stroke();

            triadCtx.fillStyle = isSnapClose ? "#6EE7B7" : "#FDE68A";
            triadCtx.textAlign = "center";
            triadCtx.textBaseline = "middle";
            triadCtx.fillText(distText, midX, midY);
            triadCtx.restore();
          }
        }

        // 2. Diana de Snap Magnético sobre el punto de inicio P0 (Opción 1: sin mini-badge ni textos flotantes)
        if (isSnapClose && p0Screen) {
          triadCtx.save();

          // Halo circular exterior pulsante con resplandor
          const pulseR = 16 + 2.5 * Math.sin(animNow * 0.008);
          triadCtx.beginPath();
          triadCtx.arc(p0Screen.x, p0Screen.y, pulseR, 0, Math.PI * 2);
          triadCtx.fillStyle = "rgba(16, 185, 129, 0.22)";
          triadCtx.fill();
          triadCtx.strokeStyle = "#10B981";
          triadCtx.lineWidth = 2.5;
          triadCtx.shadowColor = "#10B981";
          triadCtx.shadowBlur = 12;
          triadCtx.stroke();

          // Anillo interior blanco de contraste CAD
          triadCtx.beginPath();
          triadCtx.arc(p0Screen.x, p0Screen.y, 7, 0, Math.PI * 2);
          triadCtx.strokeStyle = "#FFFFFF";
          triadCtx.lineWidth = 2.0;
          triadCtx.shadowBlur = 0;
          triadCtx.stroke();

          // Núcleo central sólido esmeralda
          triadCtx.beginPath();
          triadCtx.arc(p0Screen.x, p0Screen.y, 3.5, 0, Math.PI * 2);
          triadCtx.fillStyle = "#10B981";
          triadCtx.fill();

          // Cruz reticular sutil de precisión
          triadCtx.beginPath();
          triadCtx.moveTo(p0Screen.x - pulseR - 4, p0Screen.y);
          triadCtx.lineTo(p0Screen.x - 8, p0Screen.y);
          triadCtx.moveTo(p0Screen.x + 8, p0Screen.y);
          triadCtx.lineTo(p0Screen.x + pulseR + 4, p0Screen.y);
          triadCtx.moveTo(p0Screen.x, p0Screen.y - pulseR - 4);
          triadCtx.lineTo(p0Screen.x, p0Screen.y - 8);
          triadCtx.moveTo(p0Screen.x, p0Screen.y + 8);
          triadCtx.lineTo(p0Screen.x, p0Screen.y + pulseR + 4);
          triadCtx.strokeStyle = "#10B981";
          triadCtx.lineWidth = 1.5;
          triadCtx.stroke();

          triadCtx.restore();
        }
      } catch(ePolyRubber) {
        console.warn("[PolyRubberBand] error:", ePolyRubber);
      }
    }

    const hasUniversalTarget = (typeof window.getUniversalSelectedTarget === "function") && !!window.getUniversalSelectedTarget();
    if (triadState.active && triadState.pos3D && !hasUniversalTarget) {
    try {
      const origin3D = triadState.pos3D;
      let pOrigin = toScreen(origin3D);
      if (!pOrigin || typeof pOrigin.x !== "number") {
        pOrigin = { x: triadState.x || _triadMouseX || (window.innerWidth / 2), y: triadState.y || _triadMouseY || (window.innerHeight / 2) };
      }

      const ox = pOrigin.x;
      const oy = pOrigin.y;

      // ESCALADO INVERSO A LA DISTANCIA DE LA CAMARA
      const dist = Math.max(5.0, triadState.camDist || 50);
      const distScaleFactor = Math.min(1.85, Math.max(0.55, Math.sqrt(50.0 / dist)));
      const userScale = (triadState.scale || 1.0) * distScaleFactor;
      const armLenMeters = Math.max(dist * 0.05, 1.0) * userScale;

      const xAxis = triadState.xAxis || Cesium.Cartesian3.UNIT_X;
      const yAxis = triadState.yAxis || Cesium.Cartesian3.UNIT_Y;
      const zAxis = triadState.zAxis || Cesium.Cartesian3.UNIT_Z;

      // Extremos 3D reales (usando scratch prealocado)
      const tipX3D = Cesium.Cartesian3.add(origin3D, Cesium.Cartesian3.multiplyByScalar(xAxis, armLenMeters, _sc ? _sc.scaled : new Cesium.Cartesian3()), _sc ? _sc.tipX : new Cesium.Cartesian3());
      const tipY3D = Cesium.Cartesian3.add(origin3D, Cesium.Cartesian3.multiplyByScalar(yAxis, armLenMeters, _sc ? _sc.scaled : new Cesium.Cartesian3()), _sc ? _sc.tipY : new Cesium.Cartesian3());
      const tipZ3D = Cesium.Cartesian3.add(origin3D, Cesium.Cartesian3.multiplyByScalar(zAxis, armLenMeters, _sc ? _sc.scaled : new Cesium.Cartesian3()), _sc ? _sc.tipZ : new Cesium.Cartesian3());

      // Proyecciones 2D en pantalla
      let pX = toScreen(tipX3D);
      let pY = toScreen(tipY3D);
      let pZ = toScreen(tipZ3D);

      if (!pX || pX.x === undefined) pX = { x: ox + 45 * userScale, y: oy };
      if (!pY || pY.y === undefined) pY = { x: ox, y: oy - 45 * userScale };
      if (!pZ || pZ.x === undefined) pZ = { x: ox - 32 * userScale, y: oy + 32 * userScale };

      // 1. DIANA / RETICULA CENTRAL DE IMPACTO
      triadCtx.beginPath();
      triadCtx.arc(ox, oy, 12 * userScale, 0, 2 * Math.PI);
      triadCtx.strokeStyle = triadState.snapTarget ? "#10B981" : "rgba(255, 255, 255, 0.65)";
      triadCtx.lineWidth = triadState.snapTarget ? 2.5 : 1.5;
      triadCtx.setLineDash([4, 3]);
      triadCtx.stroke();
      triadCtx.setLineDash([]);

      // 2. DIBUJAR EJES 2D PROYECTADOS (X: Rojo, Y: Verde, Z: Azul/Normal)
      drawProjectedTriadAxis(ox, oy, pX, "#EF4444", "X", userScale);
      drawProjectedTriadAxis(ox, oy, pY, "#22C55E", "Y", userScale);
      drawProjectedTriadAxis(ox, oy, pZ, "#3B82F6", "Z", userScale);

      // Centroide / Punto de contacto
      triadCtx.beginPath();
      triadCtx.arc(ox, oy, 4.5 * userScale, 0, 2 * Math.PI);
      triadCtx.fillStyle = triadState.snapTarget ? "#10B981" : "#FFFFFF";
      triadCtx.fill();
      triadCtx.lineWidth = 1.5;
      triadCtx.strokeStyle = "#0F172A";
      triadCtx.stroke();



      // 3. BADGE FLOTANTE HUD CON INFORMACION DE LA ESCENA
      const heightM = triadState.cachedAltM || 0;

      const badgeLines = [];
      if (triadState.snapTarget) {
        badgeLines.push(triadState.snapTarget.label);
      } else if (typeof WP !== "undefined" && WP && WP.mode === "define-plane") {
        const pCount = (WP.planePts ? WP.planePts.length : 0);
        if (pCount === 1 && triadState.pos3D && WP.planePts[0]) {
          const d1 = Cesium.Cartesian3.distance(WP.planePts[0], triadState.pos3D);
          badgeLines.push("🎯 DEFINIR PLANO · P1 ➡️ P2: " + d1.toFixed(2) + " m");
        } else if (pCount === 2 && triadState.pos3D && WP.planePts[1]) {
          const d2 = Cesium.Cartesian3.distance(WP.planePts[1], triadState.pos3D);
          badgeLines.push("🎯 DEFINIR PLANO · P2 ➡️ P3: " + d2.toFixed(2) + " m");
        } else {
          badgeLines.push("🎯 DEFINIR PLANO · CLIC PUNTO " + (pCount + 1) + "/3");
        }
      }
      // Línea 1 eliminada según requerimientos.
      // Línea 2: Altitud cacheada y distancia
      badgeLines.push("📏 Alt: " + heightM.toFixed(1) + "m · Dist: " + dist.toFixed(0) + "m");
      // Línea 3 eliminada según requerimientos.

      triadCtx.font = "bold 11px sans-serif";
      let maxWidth = 0;
      badgeLines.forEach(l => {
        const w = triadCtx.measureText(l).width;
        if (w > maxWidth) maxWidth = w;
      });

      const badgeX = ox + 35 * userScale;
      const badgeY = oy - (badgeLines.length * 18) * userScale;
      const badgeH = badgeLines.length * 18 + 10;
      const badgeW = maxWidth + 20;

      triadCtx.fillStyle = "rgba(15, 23, 42, 0.92)";
      triadCtx.strokeStyle = triadState.snapTarget ? "#10B981" : ((typeof WP !== "undefined" && WP && WP.mode === "define-plane") ? "rgba(245, 158, 11, 0.9)" : "rgba(56, 189, 248, 0.8)");
      triadCtx.lineWidth = 1.5;
      triadCtx.beginPath();
      if (triadCtx.roundRect) {
        triadCtx.roundRect(badgeX, badgeY, badgeW, badgeH, 6);
      } else {
        triadCtx.rect(badgeX, badgeY, badgeW, badgeH);
      }
      triadCtx.fill();
      triadCtx.stroke();

      badgeLines.forEach((line, i) => {
        triadCtx.fillStyle = (i === 0 && triadState.snapTarget) ? "#34D399" : (i === 0 && typeof WP !== "undefined" && WP && WP.mode === "define-plane" ? "#FBBF24" : "#E2E8F0");
        triadCtx.fillText(line, badgeX + 10, badgeY + 16 + i * 18);
      });
    } catch(_triadErr) { console.warn("[Triad] triad block error:", _triadErr); }
    }

    const _drawnAABBs = []; // Cajas 2D delimitadoras para evitar pisado entre etiquetas

    // ── ETIQUETAS 2D DE PLANOS DE TRABAJO (VISIBLES ON-HOVER CON FADE IN 150ms / FADE OUT 300ms) ──
    if (typeof window !== "undefined" && window.areLabelsVisible !== false && typeof WP !== "undefined" && WP && Array.isArray(WP.planes) && WP.planes.length > 0) {
      try {
        const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
        const camPos = (currentCamera && currentCamera.positionWC) ? currentCamera.positionWC : ((currentCamera && currentCamera.position) ? currentCamera.position : null);
        WP.planes.forEach((pl, idx) => {
          if (!pl || !pl.pts3D || pl.pts3D.length < 3) return;
          const isActive = (idx === WP.activePlaneIdx);
          
          // Calcular baricentro geométrico (P1+P2+P3)/3 usando vector scratch
          const p1 = pl.pts3D[0], p2 = pl.pts3D[1], p3 = pl.pts3D[2];
          const center3D = _sc ? _sc.center : new Cesium.Cartesian3();
          center3D.x = (p1.x + p2.x + p3.x) / 3.0;
          center3D.y = (p1.y + p2.y + p3.y) / 3.0;
          center3D.z = (p1.z + p2.z + p3.z) / 3.0;

          // Comprobar si el punto está frente a la cámara
          if (camPos && pl.normal) {
            const toCam = Cesium.Cartesian3.subtract(camPos, center3D, _sc ? _sc.toCam : new Cesium.Cartesian3());
            // Si el faldón mira en dirección contraria a la cámara (> 90°), no dibujar para no saturar
            if (Cesium.Cartesian3.dot(pl.normal, toCam) < -0.1) return;
          }

          const sPt = toScreen(center3D);
          if (!sPt || typeof sPt.x !== "number") return;
          if (sPt.x < -100 || sPt.x > window.innerWidth + 100 || sPt.y < -50 || sPt.y > window.innerHeight + 50) return;

          // ── EVALUACIÓN HOVER DEL PLANO DE TRABAJO ──
          const plKey = 'wp_plane_' + (pl.id || idx);
          let isHovered = false;
          if (window.forceShowAllLabels) {
            isHovered = true;
          } else {
            // 1. Cursor dentro del triángulo proyectado del plano en pantalla
            const p1s = toScreen(p1), p2s = toScreen(p2), p3s = toScreen(p3);
            if (p1s && p2s && p3s && _isPointInScreenPolygon(hoverMouseX, hoverMouseY, [p1s, p2s, p3s])) {
              isHovered = true;
            }
            // 2. Proximidad al centroide del plano
            if (!isHovered && Math.hypot(hoverMouseX - sPt.x, hoverMouseY - sPt.y) <= 45) {
              isHovered = true;
            }
            // 3. Cursor sobre la caja de la propia etiqueta
            const prevState = _labelHoverStates.get(plKey);
            if (!isHovered && prevState && prevState.box && _isCursorInBox(hoverMouseX, hoverMouseY, prevState.box, 8)) {
              isHovered = true;
            }
          }

          const hState = _updateLabelHoverAlpha(plKey, isHovered, animNow);
          if (hState.alpha <= 0.005) return; // Zero Clutter en reposo

          const tiltStr = (typeof pl.tiltDeg === "number" ? pl.tiltDeg.toFixed(1) : "0.0") + "°";
          const cardStr = (typeof getAzimuthCardinal === "function" && typeof pl.azimuthDeg === "number") 
            ? getAzimuthCardinal(pl.azimuthDeg) 
            : "S";
          const titleStr = isActive 
            ? ("📏 " + tiltStr + " · " + cardStr)
            : ("Plano #" + (idx + 1) + " · " + tiltStr);

          triadCtx.save();
          triadCtx.globalAlpha = hState.alpha;
          triadCtx.font = isActive ? "bold 11px sans-serif" : "bold 10px sans-serif";
          const textW = triadCtx.measureText(titleStr).width;
          const padX = 8;
          const padY = 5;
          const boxW = textW + padX * 2;
          const boxH = 22;
          let boxX = sPt.x - boxW / 2;
          let boxY = sPt.y - boxH / 2;

          // Anti-solapamiento AABB
          for (let b = 0; b < _drawnAABBs.length; b++) {
            const prev = _drawnAABBs[b];
            if (boxX < prev.x + prev.w && boxX + boxW > prev.x &&
                boxY < prev.y + prev.h && boxY + boxH > prev.y) {
              boxY = prev.y - boxH - 4; // Desplazar hacia arriba para no pisarse
            }
          }
          if (hState.alpha > 0.1) {
            _drawnAABBs.push({ x: boxX, y: boxY, w: boxW, h: boxH });
          }
          hState.box = { x: boxX, y: boxY, w: boxW, h: boxH };

          // Fondo badge translúcido AAA (Zero-ShadowBlur para 60 FPS en Canvas 2D)
          triadCtx.fillStyle = isActive ? "rgba(15, 23, 42, 0.90)" : "rgba(15, 23, 42, 0.76)";
          triadCtx.strokeStyle = isActive ? "rgba(56, 189, 248, 0.85)" : "rgba(148, 163, 184, 0.4)";
          triadCtx.lineWidth = isActive ? 1.5 : 1.0;

          triadCtx.beginPath();
          if (triadCtx.roundRect) {
            triadCtx.roundRect(boxX, boxY, boxW, boxH, 5);
          } else {
            triadCtx.rect(boxX, boxY, boxW, boxH);
          }
          triadCtx.fill();
          triadCtx.stroke();

          // Texto
          triadCtx.fillStyle = isActive ? "#38BDF8" : "#E2E8F0";
          triadCtx.textAlign = "center";
          triadCtx.textBaseline = "middle";
          triadCtx.fillText(titleStr, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
          triadCtx.restore();
        });
      } catch(_badgeErr) {
        console.warn("[Triad] planes badges 2D error:", _badgeErr);
      }
    }

    // ── ETIQUETAS 2D GLOBALES REGISTRADAS (addLabelEntity / labels2DRegistry) ──
    if (typeof window !== "undefined" && window.areLabelsVisible !== false && Array.isArray(window.labels2DRegistry) && window.labels2DRegistry.length > 0) {
      try {
        const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
        const camPos = (currentCamera && currentCamera.positionWC) ? currentCamera.positionWC : ((currentCamera && currentCamera.position) ? currentCamera.position : null);
        const curStep = (typeof wpCurrentStep !== "undefined") ? wpCurrentStep : ((typeof currentStep !== "undefined") ? currentStep : 1);

        window.labels2DRegistry.forEach(item => {
          if (!item || !item.show || !item.position) return;

          // 1. LOD Contextual por Fase: Si estamos en diseño de plano o polígono (Pasos 1 o 2), ocultar cables DC/AC para no saturar
          if (curStep < 3 && item.opts && item.opts.category === "cable") return;

          let pos3D = (typeof item.position === "function") ? item.position() : item.position;
          if (pos3D && typeof pos3D.getValue === "function") {
            pos3D = pos3D.getValue(typeof Cesium !== "undefined" && Cesium.JulianDate ? Cesium.JulianDate.now() : undefined);
          }
          if (!pos3D) return;

          // Frustum Culling & Distancia a cámara
          if (camPos) {
            const dist = Cesium.Cartesian3.distance(camPos, pos3D);
            if (item.opts && item.opts.maxDist && dist > item.opts.maxDist) return;
            if (dist > 350) return; // Culling por distancia máxima estándar
          }

          const sPt = toScreen(pos3D);
          if (!sPt || typeof sPt.x !== "number") return;
          if (sPt.x < -120 || sPt.x > window.innerWidth + 120 || sPt.y < -60 || sPt.y > window.innerHeight + 60) return;

          const offY = (item.pixelOffsetY !== undefined) ? item.pixelOffsetY : -18;
          const anchorY = sPt.y + offY;

          const text = (typeof item.text === "function") ? item.text() : (item.text || "");
          if (!text) return;

          // ── DETERMINAR SI LA ETIQUETA ES DE TIPO HOVER (FALDÓN, CUADRO ELÉCTRICO, PLANO, CABLE) ──
          const itemCat = (item.opts && item.opts.category) ? item.opts.category : '';
          const isRoof = itemCat === 'roof' || /FALD[OÓ]N/i.test(text);
          const isElectrical = itemCat === 'electrical' || /CUADRO|INVERSOR|COMBINER|CONTADOR|CGMP|PROTECCI[OÓ]N/i.test(text);
          const isPlane = itemCat === 'plane' || /PLANO ACTIVO/i.test(text);
          const isCable = itemCat === 'cable';
          const isHoverOnly = isRoof || isElectrical || isPlane || isCable || (item.opts && item.opts.inspectOnHover);

          const itemKey = item.id || ('lbl_' + text.substring(0, 16));
          let isHovered = false;

          if (window.forceShowAllLabels || !isHoverOnly) {
            isHovered = true;
          } else {
            const prevState = _labelHoverStates.get(itemKey);

            // A) Si el cursor está sobre la propia caja de la etiqueta
            if (prevState && prevState.box && _isCursorInBox(hoverMouseX, hoverMouseY, prevState.box, 8)) {
              isHovered = true;
            }

            // B) Detección según categoría
            if (!isHovered && isRoof) {
              // 1. Proximidad al punto ancla del badge del faldón
              if (Math.hypot(hoverMouseX - sPt.x, hoverMouseY - anchorY) <= 45 || Math.hypot(hoverMouseX - sPt.x, hoverMouseY - sPt.y) <= 45) {
                isHovered = true;
              }
              // 2. O cursor dentro del polígono del faldón en pantalla
              if (!isHovered && typeof WP !== 'undefined' && WP && WP.polylines) {
                let targetPoly = null;
                if (item.opts && item.opts.polyIdx !== undefined && WP.polylines[item.opts.polyIdx]) {
                  targetPoly = WP.polylines[item.opts.polyIdx];
                } else {
                  const m = text.match(/FALD[OÓ]N\s*#(\d+)/i);
                  if (m) {
                    const idx = parseInt(m[1], 10) - 1;
                    targetPoly = WP.polylines[idx];
                  }
                }
                if (targetPoly && (targetPoly.points || targetPoly.pts3D || targetPoly.pts)) {
                  const pts = targetPoly.points || targetPoly.pts3D || targetPoly.pts;
                  const sPolyPts = pts.map(p => toScreen(p)).filter(Boolean);
                  if (sPolyPts.length >= 3 && _isPointInScreenPolygon(hoverMouseX, hoverMouseY, sPolyPts)) {
                    isHovered = true;
                  }
                }
              }
            } else if (!isHovered && isElectrical) {
              // Proximidad al equipo 3D o al ancla de su etiqueta o al pasillo entre ambos
              const dBase = Math.hypot(hoverMouseX - sPt.x, hoverMouseY - sPt.y);
              const dAnchor = Math.hypot(hoverMouseX - sPt.x, hoverMouseY - anchorY);
              const inCorridor = Math.abs(hoverMouseX - sPt.x) <= 32 &&
                hoverMouseY >= Math.min(sPt.y, anchorY) - 12 &&
                hoverMouseY <= Math.max(sPt.y, anchorY) + 12;
              if (dBase <= 42 || dAnchor <= 36 || inCorridor) {
                isHovered = true;
              }
            } else if (!isHovered && isPlane) {
              // Proximidad al origen del plano
              if (Math.hypot(hoverMouseX - sPt.x, hoverMouseY - sPt.y) <= 45) {
                isHovered = true;
              }
            } else if (!isHovered && isCable) {
              // Proximidad al tramo del cable (40px)
              if (Math.hypot(hoverMouseX - sPt.x, hoverMouseY - anchorY) <= 40) {
                isHovered = true;
              }
            }
          }

          const hState = _updateLabelHoverAlpha(itemKey, isHovered, animNow);
          if (hState.alpha <= 0.005) return; // Zero Clutter en reposo

          const lines = text.split("\n");
          triadCtx.save();
          triadCtx.globalAlpha = hState.alpha;
          const font = (item.opts && item.opts.font) ? item.opts.font : "bold 10px 'JetBrains Mono', monospace";
          triadCtx.font = font;

          let maxLineW = 0;
          lines.forEach(l => {
            const w = triadCtx.measureText(l).width;
            if (w > maxLineW) maxLineW = w;
          });

          const padX = (item.opts && item.opts.padX !== undefined) ? item.opts.padX : 7;
          const lineH = 14;
          const padY = 4;
          const boxW = maxLineW + padX * 2;
          const boxH = lines.length * lineH + padY * 2;

          let boxX = sPt.x - boxW / 2;
          let boxY = anchorY - boxH / 2;

          // Comprobación AABB anti-solapamiento (evitar que se pisen entre sí las etiquetas visibles)
          for (let b = 0; b < _drawnAABBs.length; b++) {
            const prev = _drawnAABBs[b];
            if (boxX < prev.x + prev.w && boxX + boxW > prev.x &&
                boxY < prev.y + prev.h && boxY + boxH > prev.y) {
              boxY = prev.y - boxH - 4; // Desplazar hacia arriba para no pisar la etiqueta anterior
            }
          }
          if (hState.alpha > 0.1) {
            _drawnAABBs.push({ x: boxX, y: boxY, w: boxW, h: boxH });
          }
          hState.box = { x: boxX, y: boxY, w: boxW, h: boxH };

          // Fondo (Zero-ShadowBlur para evitar penalización de CPU en postRender)
          triadCtx.fillStyle = (item.opts && item.opts.bg) ? item.opts.bg : "rgba(15, 23, 42, 0.92)";
          triadCtx.strokeStyle = (item.opts && item.opts.borderColor) ? item.opts.borderColor : "rgba(56, 189, 248, 0.75)";
          triadCtx.lineWidth = 1.2;

          triadCtx.beginPath();
          if (triadCtx.roundRect) {
            triadCtx.roundRect(boxX, boxY, boxW, boxH, 4.5);
          } else {
            triadCtx.rect(boxX, boxY, boxW, boxH);
          }
          triadCtx.fill();
          triadCtx.stroke();

          // Renderizar líneas
          triadCtx.fillStyle = (item.opts && item.opts.textColor) ? item.opts.textColor : "#FFFFFF";
          triadCtx.textAlign = "center";
          triadCtx.textBaseline = "middle";
          lines.forEach((l, li) => {
            const ly = boxY + padY + lineH * (li + 0.5);
            triadCtx.fillText(l, boxX + boxW / 2, ly);
          });
          triadCtx.restore();
        });
      } catch(_lblRegErr) {
        console.warn("[Triad] labels2DRegistry error:", _lblRegErr);
      }
    }

    // 🏷️ ETIQUETAS 2D HiDPI DE PANELES FV (estilo unificado con píldoras de polilíneas: fondo oscuro + borde dorado + texto nítido)
    if (
      Array.isArray(window._panelLabels2D) &&
      window._panelLabels2D.length > 0 &&
      window.areLabelsVisible !== false &&
      !(window.RACapture && window.RACapture.active) &&
      (!window._panelNumberLabelCollection || window._panelNumberLabelCollection.show !== false)
    ) {
      try {
        const camPosLbl = (camera && camera.positionWC) ? camera.positionWC : ((camera && camera.position) ? camera.position : null);
        const camDirLbl = (camera && camera.directionWC) ? camera.directionWC : ((camera && camera.direction) ? camera.direction : null);
        triadCtx.save();
        triadCtx.font = "bold 10px 'JetBrains Mono', monospace";
        triadCtx.lineWidth = 1.2;
        triadCtx.textAlign = "center";
        triadCtx.textBaseline = "middle";
        const padX = 5.5;
        const boxH = 17;
        for (let i = 0; i < window._panelLabels2D.length; i++) {
          const item = window._panelLabels2D[i];
          if (!item || !item.pos || !item.text) continue;
          if (camPosLbl) {
            const dist = Cesium.Cartesian3.distance(camPosLbl, item.pos);
            if (dist > 120.0) continue;
            if (camDirLbl) {
              const diff = Cesium.Cartesian3.subtract(item.pos, camPosLbl, _sc ? _sc.diff : new Cesium.Cartesian3());
              if (Cesium.Cartesian3.dot(diff, camDirLbl) <= 0) continue;
            }
          }
          const sPt = toScreen(item.pos);
          if (!sPt || typeof sPt.x !== "number" || !Number.isFinite(sPt.x)) continue;
          if (sPt.x < -40 || sPt.x > window.innerWidth + 40 || sPt.y < -30 || sPt.y > window.innerHeight + 30) continue;

          const textW = triadCtx.measureText(item.text).width;
          const boxW = textW + padX * 2;
          const boxX = sPt.x - boxW / 2;
          const boxY = (sPt.y + (item.offsetY || 0)) - boxH / 2;

          triadCtx.fillStyle = item.bg || "rgba(15, 23, 42, 0.92)";
          triadCtx.strokeStyle = item.borderColor || "#F59E0B";
          triadCtx.beginPath();
          if (triadCtx.roundRect) {
            triadCtx.roundRect(boxX, boxY, boxW, boxH, 4.5);
          } else {
            triadCtx.rect(boxX, boxY, boxW, boxH);
          }
          triadCtx.fill();
          triadCtx.stroke();

          triadCtx.fillStyle = item.textColor || "#FFFFFF";
          triadCtx.fillText(item.text, sPt.x, boxY + boxH / 2 + 0.5);
        }
        triadCtx.restore();
      } catch (_panelLblErr) {
        console.warn("[Triad] panelLabels2D error:", _panelLblErr);
      }
    }

    // 🌟 GIZMO UNIVERSAL 3D: Se dibuja SIEMPRE encima de todo lo demás
    if (typeof window.renderUniversalGizmo2D === "function" && typeof window.getUniversalSelectedTarget === "function") {
      try {
        const _uTarget = window.getUniversalSelectedTarget();
        if (_uTarget) {
          window.renderUniversalGizmo2D();
        }
      } catch(_e) { console.warn("[Triad] renderUniversalGizmo2D error:", _e); }
    }

    // 🎨 OVERLAYS DE LA SUITE CAD (Pre-selección Hover y Marco Marquee)
    if (typeof window.renderCADHoverOverlay === 'function') {
      try { window.renderCADHoverOverlay(triadCtx, scene); } catch(eHover) {}
    }
    if (typeof window.renderCADMarqueeOverlay === 'function') {
      try { window.renderCADMarqueeOverlay(triadCtx); } catch(eMarq) {}
    }

    // ➕ PREVISUALIZACIÓN EN VIVO DE INSERCIÓN DE PUNTO EN POLILÍNEA
    if (typeof WP !== 'undefined' && WP && WP.mode === 'insert-poly-vtx' && WP.insertVtxState && WP.insertVtxState.previewPt) {
      const stIns = WP.insertVtxState;
      const polyIns = (WP.polylines && stIns.polyIdx >= 0) ? WP.polylines[stIns.polyIdx] : null;
      if (polyIns && Array.isArray(polyIns.points) && polyIns.points.length >= 3 && stIns.segIdx >= 0) {
        const scPrev = toScreen(stIns.previewPt);
        const scA = toScreen(polyIns.points[stIns.segIdx]);
        const scB = toScreen(polyIns.points[(stIns.segIdx + 1) % polyIns.points.length]);
        if (scPrev && scA && scB) {
          triadCtx.save();
          triadCtx.strokeStyle = '#F59E0B';
          triadCtx.lineWidth = 2.2;
          triadCtx.setLineDash([5, 4]);
          triadCtx.beginPath();
          triadCtx.moveTo(scA.x, scA.y);
          triadCtx.lineTo(scPrev.x, scPrev.y);
          triadCtx.lineTo(scB.x, scB.y);
          triadCtx.stroke();
          triadCtx.setLineDash([]);

          triadCtx.fillStyle = stIns.snappedToEdge ? '#10B981' : '#F59E0B';
          triadCtx.strokeStyle = '#FFFFFF';
          triadCtx.lineWidth = 2;
          triadCtx.beginPath();
          triadCtx.arc(scPrev.x, scPrev.y, 6, 0, Math.PI * 2);
          triadCtx.fill();
          triadCtx.stroke();
          triadCtx.restore();
        }
      }
    }

    // 🔄 REFRESH AUTOMÁTICO rAF SI HAY TRANSICIONES ACTIVAS (FADE IN 150ms / FADE OUT 300ms)
    if (_hasHoverFadeTransitions) {
      _requestHoverFadeNextFrame();
    }
  } catch(err) {
    console.error("[Triad] renderTriad2D error:", err);
  }
}

function drawProjectedTriadAxis(ox, oy, pTip, color, label, scale) {
  let dx = 38 * scale;
  let dy = 0;
  if (pTip && (typeof pTip.x === "number")) {
    const rawDx = pTip.x - ox;
    const rawDy = pTip.y - oy;
    const rawLen = Math.sqrt(rawDx * rawDx + rawDy * rawDy);
    if (rawLen > 0.5) {
      const fixedLen = 42 * scale;
      dx = (rawDx / rawLen) * fixedLen;
      dy = (rawDy / rawLen) * fixedLen;
    }
  }

  const tx = ox + dx;
  const ty = oy + dy;

  triadCtx.beginPath();
  triadCtx.moveTo(ox, oy);
  triadCtx.lineTo(tx, ty);
  triadCtx.strokeStyle = color;
  triadCtx.lineWidth = Math.max(2.5, 3.2 * scale);
  triadCtx.lineCap = "round";
  triadCtx.stroke();

  const angle = Math.atan2(dy, dx);
  const headLen = Math.max(8, 10 * scale);
  triadCtx.beginPath();
  triadCtx.moveTo(tx, ty);
  triadCtx.lineTo(tx - headLen * Math.cos(angle - Math.PI / 6), ty - headLen * Math.sin(angle - Math.PI / 6));
  triadCtx.lineTo(tx - headLen * Math.cos(angle + Math.PI / 6), ty - headLen * Math.sin(angle + Math.PI / 6));
  triadCtx.closePath();
  triadCtx.fillStyle = color;
  triadCtx.fill();
}

function cursorGizmoSurfaceNormal(winPos, anchor) {
  const currentScene = typeof viewer !== 'undefined' && viewer ? viewer.scene : (window.viewer ? window.viewer.scene : null);
  if (!currentScene || !currentScene.canvas) return null;
  const w = currentScene.canvas.clientWidth;
  const h = currentScene.canvas.clientHeight;

  const _pickOpts = { bypassThrottle: true, raw: true };
  const pCenter = anchor || get3DPosition(winPos, _pickOpts);
  if (!Cesium.defined(pCenter)) return null;

  // 1. Muestreo rapido por diferencias finitas en cruz (±6px)
  try {
    const delta = 6;
    const pR = get3DPosition({ x: Math.min(w - 1, winPos.x + delta), y: winPos.y }, _pickOpts);
    const pL = get3DPosition({ x: Math.max(0, winPos.x - delta), y: winPos.y }, _pickOpts);
    const pD = get3DPosition({ x: winPos.x, y: Math.min(h - 1, winPos.y + delta) }, _pickOpts);
    const pU = get3DPosition({ x: winPos.x, y: Math.max(0, winPos.y - delta) }, _pickOpts);

    let vH = null;
    if (Cesium.defined(pR) && Cesium.defined(pL)) {
      vH = Cesium.Cartesian3.subtract(pR, pL, new Cesium.Cartesian3());
    }
    let vV = null;
    if (Cesium.defined(pD) && Cesium.defined(pU)) {
      vV = Cesium.Cartesian3.subtract(pD, pU, new Cesium.Cartesian3());
    }

    if (vH && vV && Cesium.Cartesian3.magnitude(vH) > 0.005 && Cesium.Cartesian3.magnitude(vV) > 0.005) {
      const n = Cesium.Cartesian3.cross(vH, vV, new Cesium.Cartesian3());
      if (Cesium.Cartesian3.magnitude(n) > 1e-6) {
        const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
        const camPos = (currentCamera && currentCamera.positionWC) ? currentCamera.positionWC : ((currentCamera && currentCamera.position) ? currentCamera.position : null);
        if (camPos) {
          const toCam = Cesium.Cartesian3.subtract(camPos, pCenter, new Cesium.Cartesian3());
          if (Cesium.Cartesian3.dot(n, toCam) < 0) Cesium.Cartesian3.negate(n, n);
        }
        return Cesium.Cartesian3.normalize(n, new Cesium.Cartesian3());
      }
    }
  } catch (e) {}

  // 2. Normal del plano activo si existe
  const activePl = (typeof wpGetActivePlane === "function") ? wpGetActivePlane() : null;
  if (activePl && activePl.normal) return Cesium.Cartesian3.clone(activePl.normal);

  // 3. Fallback: normal geodésica del elipsoide WGS84
  return (typeof Cesium !== "undefined" && Cesium.Ellipsoid && Cesium.Ellipsoid.WGS84)
    ? Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(pCenter, new Cesium.Cartesian3())
    : Cesium.Cartesian3.normalize(pCenter, new Cesium.Cartesian3());
}

function wpRayPlane(ray, plane) {
  if (!ray || !plane || !plane.normal) return null;
  const denom = Cesium.Cartesian3.dot(ray.direction, plane.normal);
  if (Math.abs(denom) < 1e-8) return null;
  const t = Cesium.Cartesian3.dot(
    Cesium.Cartesian3.subtract(plane.origin, ray.origin, new Cesium.Cartesian3()),
    plane.normal
  ) / denom;
  if (t < 0 || t > 10000.0) return null; // El rayo solo viaja hacia adelante dentro del horizonte local (max 10 km)
  return Cesium.Cartesian3.add(
    ray.origin,
    Cesium.Cartesian3.multiplyByScalar(ray.direction, t, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
}

function wpProjectPointToActivePlane(p3D) {
  const plane = wpGetActivePlane();
  if (!plane) return p3D;
  const diff = Cesium.Cartesian3.subtract(p3D, plane.origin, new Cesium.Cartesian3());
  const dist = Cesium.Cartesian3.dot(diff, plane.normal);
  return Cesium.Cartesian3.subtract(
    p3D,
    Cesium.Cartesian3.multiplyByScalar(plane.normal, dist, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
}

function wpRestoreCameraNavigation() {
  const currentViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
  const currentScene = currentViewer ? currentViewer.scene : null;
  if (currentScene && currentScene.screenSpaceCameraController) {
    const sscc = currentScene.screenSpaceCameraController;
    sscc.enableRotate = true;
    sscc.enableTranslate = true;
    sscc.enableZoom = true;
    sscc.enableTilt = true;
    sscc.enableLook = false;
  }
}
window.wpRestoreCameraNavigation = wpRestoreCameraNavigation;

function wpSetMode(mode) {
  if (WP.stampState && mode !== 'stamp-poly') {
    if (typeof wpCancelStampPolyline === 'function') wpCancelStampPolyline(true);
  }
  if (WP.insertVtxState && mode !== 'insert-poly-vtx') {
    WP.insertVtxState = null;
  }
  WP.mode = mode;
  if (typeof reset3DPositionCache === 'function') reset3DPositionCache();
  const currentScene = typeof viewer !== 'undefined' && viewer ? viewer.scene : (window.viewer ? window.viewer.scene : null);
  if (currentScene && currentScene.screenSpaceCameraController) {
    const sscc = currentScene.screenSpaceCameraController;
    if (mode === 'idle') {
      cursorGizmoHide();
      if (currentScene && currentScene.canvas) {
        currentScene.canvas.style.cursor = 'default';
      }
      sscc.enableRotate = true;
      sscc.enableTranslate = true;
      sscc.enableZoom = true;
      sscc.enableTilt = true;
      sscc.enableLook = false;
      if (typeof wpAutoRestoreSolarHUD === 'function') wpAutoRestoreSolarHUD('mode-idle');
    } else {
      // En modos interactivos (dibujo, definición de plano), el paneo y órbita permanecen
      // activos para permitir al usuario navegar libremente por el faldón o escena 3D.
      sscc.enableRotate = true;
      sscc.enableTranslate = true;
      sscc.enableZoom = true;
      sscc.enableTilt = true;
      if (typeof wpAutoMinimizeSolarHUD === 'function') wpAutoMinimizeSolarHUD('mode-active');
    }
  }

  wpUpdateUI();
}

function wpGetActivePlane() {
  if (WP.activePlaneIdx >= 0 && WP.activePlaneIdx < WP.planes.length) {
    return WP.planes[WP.activePlaneIdx];
  }
  return null;
}

function wpSelectActivePlane(idx, shouldFly) {
  if (idx >= 0 && idx < WP.planes.length) {
    WP.activePlaneIdx = idx;

    // 1. Sincronizar automáticamente la polilínea/faldón activo al primer faldón perteneciente a este plano
    if (Array.isArray(WP.polylines) && WP.polylines.length > 0) {
      const matchPolyIdx = WP.polylines.findIndex(p => p && p.planeIdx === idx);
      if (matchPolyIdx !== -1) {
        WP.selectedPolyIdx = matchPolyIdx;
        const selP = WP.polylines[matchPolyIdx];
        if (selP && selP.points) {
          polygonPoints = selP.points.map(pt => Cesium.Cartesian3.clone(pt));
        }
      } else {
        // Aislamiento estricto: este plano no tiene polilíneas creadas aún
        WP.selectedPolyIdx = -1;
        WP.isPlaneSelected = true;
        polygonPoints = [];
      }
    } else {
      WP.selectedPolyIdx = -1;
      WP.isPlaneSelected = true;
      polygonPoints = [];
    }

    // 2. Renderizar gizmo del plano activo y huellas de planos inactivos
    wpRenderActivePlaneGizmo();

    // 3. Renderizar polilíneas/faldones con su aura y badge 3D actualizados
    if (typeof wpRenderAllPolylines === 'function') {
      wpRenderAllPolylines();
    }

    // 4. Redibujar obstáculos 3D vinculados a este y otros planos
    if (typeof render3DObstaclesInCesium === 'function') {
      render3DObstaclesInCesium();
    }

    // 5. Invalidar caché y regenerar paneles FV de toda la escena
    if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
      roofPanelsCache.sig = '';
      roofPanelsCache.data = null;
    }
    if (typeof wpFastRenderSimulatedPanels === 'function') {
      wpFastRenderSimulatedPanels();
    }

    // 6. Actualizar UI
    wpUpdateUI();

    const pl = WP.planes[idx];
    if (pl && pl.origin && pl.normal) {
      // 7. Enfoque suave de cámara sobre el plano seleccionado (Opción 2)
      const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
      if (shouldFly !== false && currentCamera) {
        try {
          const camHeight = (currentCamera.positionCartographic) ? Math.max(currentCamera.positionCartographic.height, 35.0) : 60.0;
          const targetHeading = currentCamera.heading || 0.0;
          const targetPitch = Cesium.Math.toRadians(-40.0); // Perspectiva isométrica CAD limpia
          const boundingSphere = new Cesium.BoundingSphere(pl.origin, 22.0);

          currentCamera.flyToBoundingSphere(boundingSphere, {
            duration: 1.0,
            offset: new Cesium.HeadingPitchRange(targetHeading, targetPitch, Math.min(camHeight, 55.0))
          });
        } catch(eCam) {
          window.RA && window.RA.log && window.RA.log.warn('[catch silenciado flyTo plane]', eCam);
        }
      }
    }

    if (typeof viewer !== 'undefined' && viewer && viewer.scene && typeof viewer.scene.requestRender === 'function') {
      viewer.scene.requestRender();
    }
    if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
      ProjectHierarchy.notify('plane_selected', { index: idx });
    }

    showStatus('<i data-lucide=\"check\" class=\"icon-sm\"></i> ' + pl.name.toUpperCase() + ' ACTIVADO Y ENFOCADO (' + (typeof pl.tiltDeg === 'number' ? pl.tiltDeg.toFixed(1) : '—') + '°)', 2500);
  }
}

// Cálculo de Inclinación y Azimut a partir de 3 Puntos
function wpComputePlaneFrom3Points(p1, p2, p3, axisMode) {
  // Vector normal del plano (geometria pura — siempre igual independiente del modo de ejes)
  const v1 = Cesium.Cartesian3.subtract(p2, p1, new Cesium.Cartesian3());
  const v2 = Cesium.Cartesian3.subtract(p3, p1, new Cesium.Cartesian3());
  const cross = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
  const magCross = Cesium.Cartesian3.magnitude(cross);
  if (magCross < 1e-4) {
    if (typeof showToast === 'function') {
      showToast('PUNTOS COLINEALES', 'Los 3 puntos seleccionados están en línea recta o son idénticos. Selecciona un punto no colineal.', 'warning', 3500);
    }
    return null;
  }
  let normal = Cesium.Cartesian3.multiplyByScalar(cross, 1.0 / magCross, new Cesium.Cartesian3());

  const radial = (typeof Cesium !== "undefined" && Cesium.Ellipsoid && Cesium.Ellipsoid.WGS84)
    ? Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(p1, new Cesium.Cartesian3())
    : Cesium.Cartesian3.normalize(p1, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.dot(normal, radial) < 0) {
    normal = Cesium.Cartesian3.negate(normal, new Cesium.Cartesian3());
  }

  // Inclinacion y azimut (solo dependen de la normal — invariantes)
  const east = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.cross(Cesium.Cartesian3.UNIT_Z, radial, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const cosTilt = Math.abs(Cesium.Cartesian3.dot(normal, radial));
  const tiltDeg = Cesium.Math.toDegrees(Math.acos(Cesium.Math.clamp(cosTilt, 0, 1)));
  const northVec = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.cross(radial, east, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const nDotNorth = Cesium.Cartesian3.dot(normal, northVec);
  const nDotEast  = Cesium.Cartesian3.dot(normal, east);
  let azimuthDeg  = Cesium.Math.toDegrees(Math.atan2(nDotEast, nDotNorth));
  azimuthDeg = ((azimuthDeg % 360) + 360) % 360;

  // ─────────────────────────────────────────────────────────────────
  // CALCULO DE EJES LOCALES segun modo de usuario
  // ─────────────────────────────────────────────────────────────────
  const mode = axisMode || (typeof WP !== "undefined" ? WP.axisMode : "auto") || "p1p2";

  let uVec, vVec;

  if (mode === "p1p2") {
    // Opcion B: P1->P2 = Eje X, P2->P3 orienta el Eje Y (esquina de L)
    // X = normalize(P2 - P1)
    uVec = Cesium.Cartesian3.normalize(v1, new Cesium.Cartesian3());
    // Y = projectado al plano la direccion P2->P3, luego perpendicular a X
    const v3 = Cesium.Cartesian3.subtract(p3, p2, new Cesium.Cartesian3());
    // Proyectar v3 sobre el plano (eliminar componente normal)
    const v3ProjN = Cesium.Cartesian3.multiplyByScalar(normal, Cesium.Cartesian3.dot(v3, normal), new Cesium.Cartesian3());
    const v3Plane = Cesium.Cartesian3.subtract(v3, v3ProjN, new Cesium.Cartesian3());
    // Gram-Schmidt: ortogonalizar respecto a uVec
    const v3MinusU = Cesium.Cartesian3.subtract(v3Plane,
      Cesium.Cartesian3.multiplyByScalar(uVec, Cesium.Cartesian3.dot(v3Plane, uVec), new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    if (Cesium.Cartesian3.magnitude(v3MinusU) > 1e-4) {
      vVec = Cesium.Cartesian3.normalize(v3MinusU, new Cesium.Cartesian3());
    } else {
      // Fallback si P2->P3 es paralelo a P1->P2
      vVec = Cesium.Cartesian3.normalize(
        Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3()),
        new Cesium.Cartesian3()
      );
    }
    // Asegurar orientacion consistente (Y apunta "hacia arriba" del plano)
    if (Cesium.Cartesian3.dot(vVec, Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3())) < 0) {
      vVec = Cesium.Cartesian3.negate(vVec, new Cesium.Cartesian3());
    }

  } else if (mode === "p1p3") {
    // Opcion D variante: P1->P3 = Eje X
    uVec = Cesium.Cartesian3.normalize(v2, new Cesium.Cartesian3());
    vVec = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );

  } else {
    // Auto: usar orientacion cardinal (comportamiento original)
    uVec = Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(uVec) < 1e-4) {
      uVec = Cesium.Cartesian3.cross(normal, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
    }
    uVec = Cesium.Cartesian3.normalize(uVec, new Cesium.Cartesian3());
    vVec = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.cross(normal, uVec, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
  }

  // Origen = P1 (no centroide) — P1 es el origen natural del sistema local
  const origin = Cesium.Cartesian3.clone(p1);
  const d = -Cesium.Cartesian3.dot(normal, origin);

  return { p1, p2, p3, origin, normal, uVec, vVec, d, tiltDeg, azimuthDeg };
}

// Área 3D real de un polígono cerrado (método de Newell)
function wpPolylineArea3D(pts) {
  if (!pts || pts.length < 3) return 0;
  let n = new Cesium.Cartesian3(0, 0, 0);
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i], nxt = pts[(i + 1) % pts.length];
    n.x += (cur.y - nxt.y) * (cur.z + nxt.z);
    n.y += (cur.z - nxt.z) * (cur.x + nxt.x);
    n.z += (cur.x - nxt.x) * (cur.y + nxt.y);
  }
  return Cesium.Cartesian3.magnitude(n) / 2;
}

// ── 2.1. CREACIÓN Y GESTIÓN DE MÚLTIPLES PLANOS DE TRABAJO ──────────────────
function wpStartDefinePlane() {
  wpSetMode('define-plane');
  WP.planePts = [];
  wpClearEntGroup('planePreview');
  wpUpdateUI();
  showStatus('<i data-lucide=\"target\" class=\"icon-sm\"></i> CREACIÓN DE PLANO: HAZ CLIC EN 3 PUNTOS SOBRE LA CUBIERTA (P1, P2, P3)', 4000);
}

function wpUndoLastPlanePoint() {
  if (typeof WP === 'undefined' || !WP) return false;
  if (WP.mode === 'define-plane' && Array.isArray(WP.planePts) && WP.planePts.length > 0) {
    WP.planePts.pop();
    wpClearEntGroup('planePreview');
    const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
    if (curViewer && curViewer.entities) {
      if (curViewer.entities.getById('wp_plane_preview_pt_1')) curViewer.entities.removeById('wp_plane_preview_pt_1');
      if (curViewer.entities.getById('wp_plane_preview_pt_2')) curViewer.entities.removeById('wp_plane_preview_pt_2');
      if (curViewer.entities.getById('wp_plane_preview_line_1_2')) curViewer.entities.removeById('wp_plane_preview_line_1_2');
    }
    if (WP.planePts.length === 1) {
      const ptEnt = (getAddPointEntity() || addPointEntity)(WP.planePts[0], '#F59E0B', 12, '#FFFFFF', 2.5, 'wp_plane_preview_pt_1');
      WP.ents.planePreview.push(ptEnt);
      showStatus('<i data-lucide="target" class="icon-sm"></i> PUNTO P2 DESHECHO · HAZ CLIC EN EL 2º PUNTO (P2)', 2500);
    } else {
      showStatus('<i data-lucide="target" class="icon-sm"></i> PUNTO P1 DESHECHO · HAZ CLIC EN EL 1er PUNTO (P1)', 2500);
    }
    wpUpdateUI();
    return true;
  }
  return false;
}
window.wpUndoLastPlanePoint = wpUndoLastPlanePoint;

function wpAddPlanePoint(pos3D) {
  if (!pos3D || !Cesium.defined(pos3D)) return;
  const radial = Cesium.Cartesian3.normalize(pos3D, new Cesium.Cartesian3());
  let normal = (triadState && triadState.zAxis) ? triadState.zAxis : radial;
  if (Cesium.Cartesian3.dot(normal, radial) < 0) normal = radial;

  // Elevación de 8 cm sólo para el marcador visual sobre la malla fotogramétrica
  const surfacePos = Cesium.Cartesian3.add(
    pos3D,
    Cesium.Cartesian3.multiplyByScalar(normal, 0.08, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );

  // El modelo matemático del plano almacena la cota física exacta de la superficie
  WP.planePts.push(Cesium.Cartesian3.clone(pos3D));
  const idx = WP.planePts.length;

  const ptId = 'wp_plane_preview_pt_' + idx;
  if (typeof viewer !== 'undefined' && viewer && viewer.entities && viewer.entities.getById(ptId)) {
    viewer.entities.removeById(ptId);
  }
  const ptColor = (idx === 1) ? '#F59E0B' : '#0284C7';
  const ptEnt = (getAddPointEntity() || addPointEntity)(surfacePos, ptColor, 12, '#FFFFFF', 2.5, ptId);
  WP.ents.planePreview.push(ptEnt);

  if (WP.planePts.length === 1) {
    showStatus('<i data-lucide=\"target\" class=\"icon-sm\"></i> PLANO DE TRABAJO: PUNTO P1 FIJADO · HAZ CLIC EN EL 2º PUNTO (P2)', 3500);
    if (typeof showToast === 'function') {
      showToast('PUNTO P1 FIJADO', 'Haz clic sobre el segundo punto (P2) de la cubierta.', 'info', 3000);
    }
  } else if (WP.planePts.length === 2) {
    const lineId = 'wp_plane_preview_line_1_2';
    if (typeof viewer !== 'undefined' && viewer && viewer.entities && viewer.entities.getById(lineId)) {
      viewer.entities.removeById(lineId);
    }
    const lineEnt = viewer.entities.add({
      id: lineId,
      polyline: {
        positions: [WP.planePts[0], WP.planePts[1]],
        width: 4.0,
        arcType: (typeof Cesium !== "undefined" && Cesium.ArcType) ? Cesium.ArcType.NONE : undefined,
        material: new Cesium.ColorMaterialProperty(Cesium.Color.fromCssColorString('#38BDF8')
        ),
        // depthFailMaterial removed,
        disableDepthTestDistance: Number.POSITIVE_INFINITY
      }
    });
    WP.ents.planePreview.push(lineEnt);
    showStatus('<i data-lucide=\"target\" class=\"icon-sm\"></i> PLANO DE TRABAJO: P1 y P2 FIJADOS · HAZ CLIC EN EL 3er PUNTO (P3)', 3500);
    if (typeof showToast === 'function') {
      showToast('PUNTOS P1 Y P2 FIJADOS', 'Haz clic sobre el tercer punto (P3) para cerrar el plano.', 'info', 3000);
    }
  } else if (WP.planePts.length >= 3) {
    const planeData = wpComputePlaneFrom3Points(WP.planePts[0], WP.planePts[1], WP.planePts[2]);
    if (!planeData) {
      WP.planePts.pop(); // Retirar P3 colineal para permitir al usuario hacer clic en un punto válido
      return;
    }
    let detectedBldId = null;
    const bldList = (typeof buildings !== 'undefined' && Array.isArray(buildings))
      ? buildings
      : ((typeof window !== 'undefined' && Array.isArray(window.buildings)) ? window.buildings : []);
    if (bldList.length > 0 && planeData.tiltDeg <= 75 && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
      const cPts = [WP.planePts[0], WP.planePts[1], WP.planePts[2]]
        .map(p => p ? Cesium.Cartographic.fromCartesian(p) : null)
        .filter(Boolean);
      if (cPts.length >= 3) {
        const pt2D = {
          u: (cPts[0].longitude + cPts[1].longitude + cPts[2].longitude) / 3,
          v: (cPts[0].latitude + cPts[1].latitude + cPts[2].latitude) / 3
        };
        for (let b = 0; b < bldList.length; b++) {
          const bld = bldList[b];
          if (bld && Array.isArray(bld.points) && bld.points.length >= 3) {
            const bldCartos = bld.points.map(p => Cesium.Cartographic.fromCartesian(p)).filter(Boolean);
            if (bldCartos.length >= 3) {
              const bldPoly2D = bldCartos.map(c => ({ u: c.longitude, v: c.latitude }));
              if (typeof isPointInPolygon2D === 'function' && isPointInPolygon2D(pt2D, bldPoly2D)) {
                detectedBldId = bld.id;
                break;
              }
            }
          }
        }
      }
    }

    const planeObj = Object.assign({
      id: 'plane_' + Date.now(),
      name: 'Plano Cubierta #' + (WP.planes.length + 1) + ' (' + planeData.tiltDeg.toFixed(0) + '°)',
      pts3D: WP.planePts.slice(0, 3),
      origin: planeData.origin,
      normal: planeData.normal,
      uVec: planeData.uVec,
      vVec: planeData.vVec,
      tiltDeg: planeData.tiltDeg,
      azimuthDeg: planeData.azimuthDeg,
      buildingId: detectedBldId
    }, planeData);

    if (window.RAundo && typeof window.RAundo.snapPlanes === 'function') window.RAundo.snapPlanes('Crear ' + planeObj.name);
    WP.planes.push(planeObj);
    WP.activePlaneIdx = WP.planes.length - 1;
    WP.isPlaneSelected = true;
    WP.planePts = [];
    WP.activePolyPts = [];
    if (typeof polygonPoints !== 'undefined') polygonPoints = [];
    if (typeof window !== 'undefined') window.polygonPoints = [];
    if (typeof triadState !== 'undefined' && triadState) {
      triadState.pos3D = null;
      triadState.snapTarget = null;
    }
    if (typeof reset3DPositionCache === 'function') reset3DPositionCache();
    wpClearEntGroup('planePreview');
    wpClearEntGroup('activePoly');

    wpRenderActivePlaneGizmo();
    wpSetMode('idle');
    if (typeof appMode !== 'undefined') appMode = 'navigate';
    wpUpdateUI();
    if (typeof wpUpdateControlsAvailability === 'function') wpUpdateControlsAvailability();
    if (typeof showToast === 'function') {
      showToast('PLANO CREADO', 'Plano definido con éxito (' + planeData.tiltDeg.toFixed(1) + '°). Ya puedes dibujar polilíneas de cubierta o faldones.', 'success', 4000);
    }
    showStatus('<i data-lucide=\"check\" class=\"icon-sm\"></i> PLANO DE TRABAJO CREADO CON ÉXITO', 3500);
    var axisSel = document.getElementById("wp-axis-mode-selector");
    if (axisSel) axisSel.style.display = "block";
    if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
      ProjectHierarchy.notify('plane_added', { plane: planeObj, index: WP.activePlaneIdx });
    }
    if (typeof wpToggleEmplacementSection === 'function') {
      wpToggleEmplacementSection('roof', true);
      const brushPanel = document.getElementById('ra-brush-panel') || document.getElementById('btn-draw-polyline');
      if (brushPanel) brushPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    showStatus('<i data-lucide=\"check\" class=\"icon-sm\"></i> ' + planeObj.name.toUpperCase() + ' FIJADO · PULSA "DIBUJAR POLILÍNEA EN PLANO" PARA TRAZAR', 4500);
  }
  if (typeof viewer !== 'undefined' && viewer && viewer.scene && typeof viewer.scene.requestRender === 'function') viewer.scene.requestRender();
}

function wpClearAllPlaneGizmos() {
  wpClearEntGroup("activePlaneMarker");
  wpClearEntGroup("inactivePlanes");

  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.entities) {
    const fixedIds = [
      'wp_active_plane_mesh',
      'wp_active_plane_border',
      'wp_active_plane_origin_dot',
      'wp_active_plane_vtx_0',
      'wp_active_plane_vtx_1',
      'wp_active_plane_vtx_2',
      'wp_plane_preview_pt_1',
      'wp_plane_preview_pt_2',
      'wp_plane_preview_pt_3',
      'wp_plane_preview_line_1_2'
    ];
    fixedIds.forEach(id => {
      try {
        if (curViewer.entities.getById(id)) curViewer.entities.removeById(id);
      } catch (eId) {}
    });
    for (let pi = 0; pi <= 64; pi++) {
      try {
        if (curViewer.entities.getById('wp_inactive_plane_mesh_' + pi)) curViewer.entities.removeById('wp_inactive_plane_mesh_' + pi);
        if (curViewer.entities.getById('wp_inactive_plane_border_' + pi)) curViewer.entities.removeById('wp_inactive_plane_border_' + pi);
        for (let vi = 0; vi <= 10; vi++) {
          if (curViewer.entities.getById('wp_inactive_plane_vtx_' + pi + '_' + vi)) curViewer.entities.removeById('wp_inactive_plane_vtx_' + pi + '_' + vi);
        }
      } catch (eInact) {}
    }
  }

  // Purga de etiquetas 2D asociadas al plano de trabajo
  if (typeof window !== 'undefined') {
    if (Array.isArray(window.labels2DRegistry)) {
      window.labels2DRegistry = window.labels2DRegistry.filter(l => {
        if (!l) return false;
        const txt = typeof l.text === 'function' ? l.text() : (l.text || '');
        return !txt.includes('🎯 PLANO') && !txt.includes('🎯 Plano');
      });
    }
  }

  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') {
    try { curViewer.scene.requestRender(); } catch (eR) {}
  }
}
window.wpClearAllPlaneGizmos = wpClearAllPlaneGizmos;

function wpRenderActivePlaneGizmo() {
  if (typeof window !== 'undefined' && window.RAMeasureTool && typeof window.RAMeasureTool.invalidateSnapCandidates === 'function') {
    window.RAMeasureTool.invalidateSnapCandidates();
  }
  wpClearEntGroup("activePlaneMarker");
  wpClearEntGroup("inactivePlanes");

  // Los planos de trabajo son geometría constructiva exclusiva del Paso 1 (Emplazamiento).
  // Fuera del Paso 1 deben permanecer ocultos para no superponerse sobre paneles ni interferir con simulaciones.
  const curStep = (typeof wpCurrentStep !== 'undefined') ? wpCurrentStep : ((typeof window !== 'undefined' && window.wpCurrentStep) || 1);
  if (curStep > 1) {
    wpClearAllPlaneGizmos();
    return;
  }

  const activePlane = wpGetActivePlane();
  if (!activePlane && (!WP.planes || WP.planes.length === 0)) return;

  // 1. Renderizar planos inactivos (persistentes, sobrios, no se apagan)
  if (Array.isArray(WP.planes)) {
    const showVtx = (WP.showPlaneVertices !== false);
    WP.planes.forEach((p, idx) => {
      if (idx === WP.activePlaneIdx || p.visible === false) return; // El plano activo se renderiza con tríada completa abajo
      if (!p || !p.pts3D || p.pts3D.length < 3) return;

      // Superficie sutil translúcida
      const inactTri = addPolygonEntity(p.pts3D, "#64748B", 0.12, 1, "wp_inactive_plane_mesh_" + idx);
      WP.ents.inactivePlanes.push(inactTri);

      if (showVtx) {
        const inactBorder = (getAddPolylineEntity() || addPolylineEntity)([...p.pts3D, p.pts3D[0]], "#94A3B8", 2.0, 0.7, 0.7, "wp_inactive_plane_border_" + idx);
        WP.ents.inactivePlanes.push(inactBorder);

        // Puntos de esquina discretos
        p.pts3D.forEach((pt, ptIdx) => {
          const inactPt = (getAddPointEntity() || addPointEntity)(pt, "#64748B", 6, "#FFFFFF", 1.5, "wp_inactive_plane_vtx_" + idx + "_" + ptIdx);
          WP.ents.inactivePlanes.push(inactPt);
        });
      }

      // La etiqueta del plano se gestiona exclusivamente en 2D sobre el canvas overlay para erradicar z-fighting
    });
  }

  // 2. Renderizar el plano activo con máxima fidelidad
  if (!activePlane || !activePlane.pts3D || activePlane.pts3D.length < 3 || activePlane.visible === false) return;

  const showVtx = (WP.showPlaneVertices !== false);

  // Triángulo de superficie semitransparente del plano activo
  const tri = addPolygonEntity(activePlane.pts3D, "#38BDF8", 0.22, 2, "wp_active_plane_mesh");
  WP.ents.activePlaneMarker.push(tri);

  if (showVtx) {
    const triBorder = (getAddPolylineEntity() || addPolylineEntity)([...activePlane.pts3D, activePlane.pts3D[0]], "#38BDF8", 3.5, 1.0, 1.0, "wp_active_plane_border");
    WP.ents.activePlaneMarker.push(triBorder);

    // Los 3 Vértices Maestros que definen el Plano (P1: Origen, P2, P3)
    activePlane.pts3D.forEach((pt, idx) => {
      const color = (idx === 0) ? "#F59E0B" : "#0284C7";
      const ptEnt = (getAddPointEntity() || addPointEntity)(pt, color, (idx === 0) ? 14 : 11, "#FFFFFF", 3, "wp_active_plane_vtx_" + idx);
      WP.ents.activePlaneMarker.push(ptEnt);
    });

    const centerPt = (getAddPointEntity() || addPointEntity)(activePlane.origin, "#F59E0B", 8, "#FFFFFF", 2, "wp_active_plane_origin_dot");
    WP.ents.activePlaneMarker.push(centerPt);
  }

  // Baricentro / Centro geométrico entre los 3 puntos que definen el plano
  const p1 = activePlane.pts3D[0];
  const p2 = activePlane.pts3D[1];
  const p3 = activePlane.pts3D[2];
  const centroid = new Cesium.Cartesian3(
    (p1.x + p2.x + p3.x) / 3.0,
    (p1.y + p2.y + p3.y) / 3.0,
    (p1.z + p2.z + p3.z) / 3.0
  );
  // La etiqueta de pendiente se dibuja en tiempo real de forma continua en 2D sobre el canvas overlay (renderTriad2D)
  // en el centroide (P1+P2+P3)/3, garantizando visibilidad 100% libre de colisión u oclusión con geometrías 3D.

  // En lugar de la tríada de ejes físicos, dibujamos una etiqueta 2D informativa sobre el plano
  if (activePlane.origin) {
    const cardAz = (typeof getAzimuthCardinal === 'function') ? getAzimuthCardinal(activePlane.azimuthDeg || 0) : '';
    const tiltStr = (activePlane.tiltDeg || 0).toFixed(1);
    const azStr = (activePlane.azimuthDeg || 0).toFixed(0);
    const lblText = `🎯 ${activePlane.name || 'PLANO ACTIVO'}\n${tiltStr}° · ${cardAz} (${azStr}°)`;
    
    const addLblFn = typeof addLabelEntity === 'function' ? addLabelEntity : (window.addLabelEntity || null);
    if (addLblFn) {
      const lblEnt = addLblFn(activePlane.origin, lblText, -24, {
        bg: 'rgba(245, 158, 11, 0.90)', // Color ámbar corporativo de plano
        borderColor: '#FCD34D',
        textColor: '#FFFFFF',
        font: "bold 11px 'JetBrains Mono', monospace",
        category: 'plane'
      });
      if (lblEnt) WP.ents.activePlaneMarker.push(lblEnt);
    }
  }
  if (typeof window !== 'undefined' && window.RACapture) window.RACapture.reapply(); // [CAPTURA]
}

// ─── Selector de Ejes del Plano de Trabajo (Opcion B + D) ───────────────────
function wpSetAxisMode(mode) {
  WP.axisMode = mode;
  // Actualizar UI: resaltar boton activo
  ["p1p2","p1p3","auto"].forEach(function(m) {
    const btn = document.getElementById("wp-axis-btn-" + m);
    if (btn) {
      btn.style.background    = (m === mode) ? "rgba(245,158,11,0.35)" : "rgba(0,0,0,0.35)";
      btn.style.borderColor   = (m === mode) ? "var(--amber-400)"       : "rgba(255,255,255,0.15)";
      btn.style.color         = (m === mode) ? "var(--amber-400)"       : "var(--text-slate-300)";
      btn.style.fontWeight    = (m === mode) ? "bold"                   : "normal";
    }
  });
  // Recalcular el plano activo con los nuevos ejes
  const plane = wpGetActivePlane();
  if (!plane || !plane.pts3D || plane.pts3D.length < 3) return;
  const newData = wpComputePlaneFrom3Points(plane.pts3D[0], plane.pts3D[1], plane.pts3D[2], mode);
  // Actualizar solo los ejes (la normal y el angulo no cambian)
  plane.uVec = newData.uVec;
  plane.vVec = newData.vVec;
  plane.origin = newData.origin;
  // Actualizar la triada si esta activa
  if (triadState.active) {
    triadState.xAxis = newData.uVec;
    triadState.yAxis = newData.vVec;
    triadState.zAxis = plane.normal;
    renderTriad2D();
  }
  // Redibujar el gizmo del plano con los ejes actualizados
  wpRenderActivePlaneGizmo();
  // Recalcular si hay paneles solares definidos
  if (typeof recalculateLayoutAndObstacles === "function") {
    recalculateLayoutAndObstacles();
  }
  const modeLabels = { p1p2: "P1→P2 = X", p1p3: "P1→P3 = X", auto: "AUTO (cardinal)" };
  showStatus("<i data-lucide=\"settings\" class=\"icon-sm\"></i> EJES ACTUALIZADOS: " + (modeLabels[mode] || mode), 2000);
}

function wpTogglePlaneVertices() {
  WP.showPlaneVertices = !(WP.showPlaneVertices !== false);
  wpRenderActivePlaneGizmo();
  wpUpdateUI();
  showStatus(WP.showPlaneVertices ? '<i data-lucide=\"eye\" class=\"icon-sm\"></i> VÉRTICES DEL PLANO VISIBLES' : '<i data-lucide=\"eye-off\" class=\"icon-sm\"></i> VÉRTICES DEL PLANO OCULTOS', 2000);
}
window.wpTogglePlaneVertices = wpTogglePlaneVertices;

function wpEditActivePlane() {
  const plane = wpGetActivePlane();
  if (!plane) return;
  const _axisSel = document.getElementById("wp-axis-mode-selector");
  if (_axisSel) _axisSel.style.display = "none";
  wpStartDefinePlane();
}

function wpSetPlaneTilt(targetTiltDeg) {
  const plane = wpGetActivePlane();
  if (!plane || !plane.origin) {
    if (typeof showToast === 'function') showToast('SIN PLANO', 'Crea o selecciona un plano de cubierta primero.', 'warning', 2500);
    return;
  }
  const tilt = Math.max(0, Math.min(85, targetTiltDeg));
  const betaRad = Cesium.Math.toRadians(tilt);
  const radial = Cesium.Cartesian3.normalize(plane.origin, new Cesium.Cartesian3());
  
  let slopeDir = null;
  if (plane.normal) {
    const dotN = Cesium.Cartesian3.dot(plane.normal, radial);
    const horizComp = Cesium.Cartesian3.subtract(
      plane.normal,
      Cesium.Cartesian3.multiplyByScalar(radial, dotN, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    if (Cesium.Cartesian3.magnitude(horizComp) > 1e-4) {
      slopeDir = Cesium.Cartesian3.normalize(horizComp, new Cesium.Cartesian3());
    }
  }
  if (!slopeDir) {
    const east = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(Cesium.Cartesian3.UNIT_Z, radial, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const north = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(radial, east, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    slopeDir = Cesium.Cartesian3.negate(north, new Cesium.Cartesian3());
  }

  const oldNormal = plane.normal ? Cesium.Cartesian3.clone(plane.normal) : radial;
  const newNormal = Cesium.Cartesian3.add(
    Cesium.Cartesian3.multiplyByScalar(radial, Math.cos(betaRad), new Cesium.Cartesian3()),
    Cesium.Cartesian3.multiplyByScalar(slopeDir, Math.sin(betaRad), new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  plane.normal = Cesium.Cartesian3.normalize(newNormal, new Cesium.Cartesian3());
  plane.tiltDeg = tilt;

  let uVec = Cesium.Cartesian3.cross(plane.normal, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.magnitude(uVec) < 1e-3) {
    uVec = Cesium.Cartesian3.cross(plane.normal, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
  }
  plane.uVec = Cesium.Cartesian3.normalize(uVec, new Cesium.Cartesian3());
  plane.vVec = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(plane.normal, plane.uVec, new Cesium.Cartesian3()), new Cesium.Cartesian3());

  // Rotar geométricamente pts3D alrededor del origen
  const rotAxis = Cesium.Cartesian3.cross(oldNormal, plane.normal, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.magnitude(rotAxis) > 1e-5) {
    Cesium.Cartesian3.normalize(rotAxis, rotAxis);
    const angle = Cesium.Math.acosClamped(Cesium.Cartesian3.dot(oldNormal, plane.normal));
    const rotQuat = Cesium.Quaternion.fromAxisAngle(rotAxis, angle);
    const rotMat = Cesium.Matrix3.fromQuaternion(rotQuat);
    if (Array.isArray(plane.pts3D)) {
      plane.pts3D = plane.pts3D.map(pt => {
        const rel = Cesium.Cartesian3.subtract(pt, plane.origin, new Cesium.Cartesian3());
        return Cesium.Cartesian3.add(plane.origin, Cesium.Matrix3.multiplyByVector(rotMat, rel, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      });
    }
  }

  plane.name = 'Plano Cubierta #' + (WP.activePlaneIdx + 1) + ' (' + tilt.toFixed(0) + '°)';

  if (WP.polylines) {
    WP.polylines.forEach(poly => {
      if (poly && poly.planeIdx === WP.activePlaneIdx) {
        if (poly.modTilt === 'auto' || poly.modTilt === undefined) {
          if (poly.roofInfo) poly.roofInfo.moduleTiltDeg = tilt;
        }
      }
    });
  }

  wpRenderActivePlaneGizmo();
  wpUpdateUI();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof step5RegenerateLayout === 'function') step5RegenerateLayout();
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Pendiente de cubierta fijada a ' + tilt + '°');

  showStatus('<i data-lucide="compass" class="icon-sm"></i> PENDIENTE DE CUBIERTA ENDEREZADA A ' + tilt + '°', 2500);
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') curViewer.scene.requestRender();
}
window.wpSetPlaneTilt = wpSetPlaneTilt;

// Parametric Azimuth Adjustment (Rotación Yaw alrededor de la Normal Geodésica/Z-Local)
function wpSetPlaneAzimuth(targetAzimuthDeg) {
  const plane = wpGetActivePlane();
  if (!plane || !plane.origin) return;

  const radial = Cesium.Cartesian3.normalize(plane.origin, new Cesium.Cartesian3());
  const east = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(Cesium.Cartesian3.UNIT_Z, radial, new Cesium.Cartesian3()), new Cesium.Cartesian3());
  const north = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(radial, east, new Cesium.Cartesian3()), new Cesium.Cartesian3());

  const azDeg = ((parseFloat(targetAzimuthDeg) % 360) + 360) % 360;
  const azRad = Cesium.Math.toRadians(azDeg);
  const tiltRad = Cesium.Math.toRadians(plane.tiltDeg || 0);

  // Vector de caída en el plano horizontal local
  const slopeDir = Cesium.Cartesian3.add(
    Cesium.Cartesian3.multiplyByScalar(north, Math.cos(azRad), new Cesium.Cartesian3()),
    Cesium.Cartesian3.multiplyByScalar(east, Math.sin(azRad), new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );

  const oldNormal = plane.normal ? Cesium.Cartesian3.clone(plane.normal) : radial;
  plane.normal = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.add(
      Cesium.Cartesian3.multiplyByScalar(radial, Math.cos(tiltRad), new Cesium.Cartesian3()),
      Cesium.Cartesian3.multiplyByScalar(slopeDir, Math.sin(tiltRad), new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    ),
    new Cesium.Cartesian3()
  );
  plane.azimuthDeg = azDeg;

  let uVec = Cesium.Cartesian3.cross(plane.normal, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.magnitude(uVec) < 1e-3) {
    uVec = Cesium.Cartesian3.cross(plane.normal, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
  }
  plane.uVec = Cesium.Cartesian3.normalize(uVec, new Cesium.Cartesian3());
  plane.vVec = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(plane.normal, plane.uVec, new Cesium.Cartesian3()), new Cesium.Cartesian3());

  // Rotar pts3D
  const rotAxis = Cesium.Cartesian3.cross(oldNormal, plane.normal, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.magnitude(rotAxis) > 1e-5) {
    Cesium.Cartesian3.normalize(rotAxis, rotAxis);
    const angle = Cesium.Math.acosClamped(Cesium.Cartesian3.dot(oldNormal, plane.normal));
    const rotQuat = Cesium.Quaternion.fromAxisAngle(rotAxis, angle);
    const rotMat = Cesium.Matrix3.fromQuaternion(rotQuat);
    if (Array.isArray(plane.pts3D)) {
      plane.pts3D = plane.pts3D.map(pt => {
        const rel = Cesium.Cartesian3.subtract(pt, plane.origin, new Cesium.Cartesian3());
        return Cesium.Cartesian3.add(plane.origin, Cesium.Matrix3.multiplyByVector(rotMat, rel, new Cesium.Cartesian3()), new Cesium.Cartesian3());
      });
    }
  }

  wpRenderActivePlaneGizmo();
  wpUpdateUI();
  if (typeof wpRenderAllPolylines === 'function') wpRenderAllPolylines();
  if (typeof step5RegenerateLayout === 'function') step5RegenerateLayout();
  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Azimut fijado a ' + azDeg.toFixed(1) + '°');
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') curViewer.scene.requestRender();
}
window.wpSetPlaneAzimuth = wpSetPlaneAzimuth;

// Parametric Z-Offset Adjustment (Desplazamiento Normal/Vertical sobre Fotogrametría)
function wpOffsetActivePlaneZ(deltaZ) {
  const plane = wpGetActivePlane();
  if (!plane || !plane.origin) return;

  const normal = plane.normal ? Cesium.Cartesian3.normalize(plane.normal, new Cesium.Cartesian3()) : Cesium.Cartesian3.normalize(plane.origin, new Cesium.Cartesian3());
  const shiftVec = Cesium.Cartesian3.multiplyByScalar(normal, deltaZ, new Cesium.Cartesian3());

  if (Array.isArray(plane.pts3D)) {
    plane.pts3D = plane.pts3D.map(pt => Cesium.Cartesian3.add(pt, shiftVec, new Cesium.Cartesian3()));
  }
  plane.origin = Cesium.Cartesian3.add(plane.origin, shiftVec, new Cesium.Cartesian3());
  plane.zOffset = (plane.zOffset || 0) + deltaZ;

  // Propagar a polilíneas asociadas
  if (Array.isArray(WP.polylines)) {
    WP.polylines.forEach(poly => {
      if (poly && poly.planeIdx === WP.activePlaneIdx && Array.isArray(poly.points)) {
        poly.points = poly.points.map(pt => Cesium.Cartesian3.add(pt, shiftVec, new Cesium.Cartesian3()));
        poly._geometryDirty = true;
      }
    });
  }

  wpRenderActivePlaneGizmo();
  wpUpdateUI();
  if (typeof wpRenderAllPolylines === 'function') wpRenderAllPolylines();
  if (typeof step5RegenerateLayout === 'function') step5RegenerateLayout();
  showStatus('<i data-lucide="arrow-up" class="icon-sm"></i> OFFSET Z PLANO: ' + (plane.zOffset >= 0 ? '+' : '') + plane.zOffset.toFixed(2) + 'm', 2000);
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') curViewer.scene.requestRender();
}
window.wpOffsetActivePlaneZ = wpOffsetActivePlaneZ;

async function wpDeleteActivePlane(skipConfirm = false) {
  if (WP.activePlaneIdx < 0 || !WP.planes[WP.activePlaneIdx]) return;

  // ── Paso 1: Confirmación ──────────────────────────────────────────────────
  const deletedIdx  = WP.activePlaneIdx;
  const deletedPlane = WP.planes[deletedIdx];
  const planeName   = deletedPlane.name || ('Plano #' + (deletedIdx + 1));

  // Contar polilíneas y obstáculos afectados para informar al usuario
  const affectedPolys = (Array.isArray(WP.polylines))
    ? WP.polylines.filter(p => p && p.planeIdx === deletedIdx).length : 0;
  const affectedObs = (typeof obstacles !== 'undefined' && Array.isArray(obstacles))
    ? obstacles.filter(o => o && o.planeIdx === deletedIdx).length : 0;

  let msg = '¿Borrar "' + planeName + '"?';
  if (affectedPolys > 0 || affectedObs > 0) {
    msg += '\n\nSe eliminarán también:';
    if (affectedPolys > 0) msg += '\n  • ' + affectedPolys + ' polilínea(s) / faldón(es)';
    if (affectedObs   > 0) msg += '\n  • ' + affectedObs   + ' obstáculo(s)';
    msg += '\n  • Todos los paneles simulados asociados';
    msg += '\n\nPuedes pulsar CTRL+Z para deshacer si lo borras por error.';
  }

  if (!skipConfirm) {
    const ok = (typeof raConfirmAsync === 'function') ? await raConfirmAsync(msg, 'Eliminar plano') : true;
    if (!ok) return;
  }

  if (window.RAundo && typeof window.RAundo.snapProject === 'function') {
    window.RAundo.snapProject('Eliminar plano ' + planeName);
  }

  // Paso 2 eliminado - delegado al regenerador central

  // ── Paso 3: Borrar polilíneas del plano eliminado ─────────────────────────
  if (Array.isArray(WP.polylines)) {
    // BUG FIX: Explícitamente eliminar entidades 3D antes de perder su referencia
    const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
    WP.polylines.forEach(p => {
      if (p && p.planeIdx === deletedIdx && curViewer && curViewer.entities) {
        if (p.lineEnt) try { curViewer.entities.remove(p.lineEnt); } catch(e){}
        if (p.fillEnt) try { curViewer.entities.remove(p.fillEnt); } catch(e){}
      }
    });

    WP.polylines = WP.polylines.filter(p => p && p.planeIdx !== deletedIdx);

    // Reindexar planeIdx de las polilíneas restantes
    WP.polylines.forEach(p => {
      if (p && typeof p.planeIdx === 'number' && p.planeIdx > deletedIdx) {
        p.planeIdx -= 1;
      }
    });

    WP.selectedPolyIdx = -1;
    WP.selectedVtxIdx  = -1;
    WP.selectedPlaneVtxIdx = -1;
  }

  // ── Paso 4: Borrar obstáculos del plano eliminado ─────────────────────────
  // [C4/G3] Mutamos la MISMA lista compartida (splice in-place) en vez de reasignar el array
  // global: los demás módulos (obstacles.js) guardan un alias y, si reasignábamos, seguían
  // viendo la copia antigua → obstáculos fantasma en el 3D.
  if (typeof obstacles !== 'undefined' && Array.isArray(obstacles)) {
    for (let _oi = obstacles.length - 1; _oi >= 0; _oi--) {
      const _ob = obstacles[_oi];
      if (_ob && typeof _ob.planeIdx === 'number' && _ob.planeIdx === deletedIdx) {
        obstacles.splice(_oi, 1);
      }
    }
    // Reindexar también los obstáculos restantes
    obstacles.forEach(o => {
      if (o && typeof o.planeIdx === 'number' && o.planeIdx > deletedIdx) {
        o.planeIdx -= 1;
      }
    });
    if (typeof selectedObstacleId !== 'undefined') selectedObstacleId = null;
  }

  // ── Paso 5: Borrar el plano ───────────────────────────────────────────────
  WP.planes.splice(deletedIdx, 1);
  WP.activePlaneIdx = WP.planes.length > 0 ? WP.planes.length - 1 : -1;

  // Evitar que variables legacy resuciten la polilínea borrada en updateAllVisuals
  if (typeof polygonPoints !== 'undefined') window.polygonPoints = [];

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
    roofPanelsCache.data = null;
  }

  if (WP.polylines.length === 0) {
    window.allRenderedPanels = [];
    if (typeof lastRoofInfo !== 'undefined') window.lastRoofInfo = null;
    if (typeof wpClearInverterAndCables === 'function') wpClearInverterAndCables();
    if (typeof wpCleanupAllSolarPrimitives === 'function') {
      wpCleanupAllSolarPrimitives(null);
    }
    if (typeof wpCleanupPanelNumberLabels === 'function') {
      wpCleanupPanelNumberLabels();
    }
  }
  
  // ── Actualizar UI y Renderizar estado (BARRIDO INTEGRAL DE 4 FASES) ────────
  wpClearEntGroup('activePlaneMarker');
  wpClearEntGroup('inactivePlanes');
  wpClearEntGroup('planePreview');

  // Fase 1: Purga explícita de entidades fijas por ID en el visor Cesium
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.entities) {
    const fixedIds = [
      'wp_active_plane_mesh',
      'wp_active_plane_border',
      'wp_active_plane_origin_dot',
      'wp_active_plane_vtx_0',
      'wp_active_plane_vtx_1',
      'wp_active_plane_vtx_2',
      'wp_plane_preview_pt_1',
      'wp_plane_preview_pt_2',
      'wp_plane_preview_pt_3',
      'wp_plane_preview_line_1_2'
    ];
    fixedIds.forEach(id => {
      try {
        if (curViewer.entities.getById(id)) curViewer.entities.removeById(id);
      } catch (eId) {}
    });
    for (let pi = 0; pi <= 25; pi++) {
      try {
        if (curViewer.entities.getById('wp_inactive_plane_mesh_' + pi)) curViewer.entities.removeById('wp_inactive_plane_mesh_' + pi);
        if (curViewer.entities.getById('wp_inactive_plane_border_' + pi)) curViewer.entities.removeById('wp_inactive_plane_border_' + pi);
        for (let vi = 0; vi <= 5; vi++) {
          if (curViewer.entities.getById('wp_inactive_plane_vtx_' + pi + '_' + vi)) curViewer.entities.removeById('wp_inactive_plane_vtx_' + pi + '_' + vi);
        }
      } catch (eInact) {}
    }
  }

  // Fase 2: Purga garantizada de etiquetas 2D asociadas al plano
  if (typeof window !== 'undefined') {
    if (Array.isArray(window.labels2DRegistry)) {
      window.labels2DRegistry = window.labels2DRegistry.filter(l => {
        if (!l) return false;
        const txt = typeof l.text === 'function' ? l.text() : (l.text || '');
        return !txt.includes('🎯 PLANO') && !txt.includes('🎯 Plano') && !txt.includes(planeName);
      });
    }
    if (Array.isArray(window.LabelEntities)) {
      window.LabelEntities = window.LabelEntities.filter(l => {
        if (!l) return false;
        const txt = (l.label && l.label.text) || '';
        return !txt.includes('🎯 PLANO') && !txt.includes('🎯 Plano') && !txt.includes(planeName);
      });
    }
  }

  // Fase 3: Si queda otro plano, activarlo; si no, limpiar overlay transparente
  if (wpGetActivePlane()) {
    wpRenderActivePlaneGizmo();
  } else {
    if (typeof triadCtx !== 'undefined' && triadCtx && typeof triadCanvas !== 'undefined' && triadCanvas) {
      try { triadCtx.clearRect(0, 0, triadCanvas.width, triadCanvas.height); } catch (eCl) {}
    }
  }

  // Fase 4: Sincronización y refresco completo
  if (typeof renderTriad2D === 'function') {
    try { renderTriad2D(); } catch (eTriad) {}
  }
  
  if (typeof wpRenderAllPolylines === 'function') wpRenderAllPolylines();
  if (typeof render3DObstaclesInCesium === 'function') render3DObstaclesInCesium();
  if (typeof updateAllVisuals === 'function') updateAllVisuals();
  
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Plano de trabajo eliminado');
  }

  if (typeof step5RegenerateLayout === 'function') step5RegenerateLayout();
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels(true);
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof wpUpdateControlsAvailability === 'function') wpUpdateControlsAvailability();

  if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
    try { ProjectHierarchy.notify('plane_removed', { index: deletedIdx }); } catch (ePH) {}
  }
  if (typeof renderUiOutliner === 'function') {
    try { renderUiOutliner(); } catch (eOut) {}
  }

  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') {
    curViewer.scene.requestRender();
  }

  wpUpdateUI();
  showStatus('<i data-lucide="trash-2" class="icon-sm"></i> "' + planeName + '" ELIMINADO — polilíneas y obstáculos borrados', 2500);
}

function wpDeletePlane(planeIdx, skipConfirm = false) {
  if (typeof planeIdx !== 'number' || planeIdx < 0 || !WP.planes || !WP.planes[planeIdx]) return;
  WP.activePlaneIdx = planeIdx;
  wpDeleteActivePlane(skipConfirm);
}


// ── 2.2. FLUJO DE DIBUJO DE POLILÍNEAS COPLANARES ───────────────────────────
function startPolylineDrawMode() {
  let plane = wpGetActivePlane();
  if (!plane) {
    // Si hay un edificio 3D seleccionado o existente, convertir automáticamente su cubierta en plano solar
    if (typeof selectedBuildingId !== 'undefined' && selectedBuildingId) {
      const bld = (typeof buildings !== 'undefined' && Array.isArray(buildings)) ? buildings.find(b => b.id === selectedBuildingId) : null;
      if (bld && bld.points && bld.points.length >= 3 && typeof createSolarPlaneFromBuildingRoof === 'function') {
        if (typeof showToast === 'function') {
          showToast('PLANO DE CUBIERTA CREADO', 'Superficie de ' + bld.name + ' convertida automáticamente en plano solar.', 'success', 3500);
        }
        createSolarPlaneFromBuildingRoof();
        return;
      }
    }
    if (typeof buildings !== 'undefined' && Array.isArray(buildings) && buildings.length > 0) {
      const bld = buildings[0];
      if (bld && bld.points && bld.points.length >= 3 && typeof createSolarPlaneFromBuildingRoof === 'function') {
        if (typeof selectBuilding === 'function') selectBuilding(bld.id);
        if (typeof showToast === 'function') {
          showToast('PLANO DE CUBIERTA CREADO', 'Superficie de ' + bld.name + ' convertida automáticamente en plano solar.', 'success', 3500);
        }
        createSolarPlaneFromBuildingRoof();
        return;
      }
    }
    if (typeof raAlert === 'function') {
      raAlert('Es obligatorio crear primero el plano de trabajo tocando 3 puntos sobre la superficie.', 'warning');
    } else if (typeof showToast === 'function') {
      showToast('PLANO REQUERIDO', 'Toca 3 puntos sobre el tejado para definir el plano de trabajo antes de dibujar polilíneas.', 'warning', 4500);
    }
    return;
  }
  WP.activePolyPts = [];
  if (typeof polygonPoints !== 'undefined') polygonPoints = [];
  if (typeof window !== 'undefined') window.polygonPoints = [];
  if (typeof triadState !== 'undefined' && triadState) {
    triadState.pos3D = null;
    triadState.snapTarget = null;
  }
  if (typeof reset3DPositionCache === 'function') reset3DPositionCache();
  if (typeof selectObstacle === 'function') selectObstacle(null);
  if (typeof selectPanel === 'function') selectPanel(-1);
  if (typeof selectElectricalObject === 'function') selectElectricalObject(null);
  if (typeof selectBuilding === 'function') selectBuilding(null);
  if (typeof wpSelectVertex === 'function') wpSelectVertex(-1);
  wpClearEntGroup('activePoly');
  wpSetMode('draw-poly');
  showStatus('<i data-lucide=\"edit-2\" class=\"icon-sm\"></i> MODO DIBUJO ACTIVO · CLIC EN EL PLANO PARA AÑADIR VÉRTICES (Cierre automático con ≥3 puntos)', 4000);
}

function wpAddPolylinePoint(cartesianPos) {
  const plane = wpGetActivePlane();
  if (!plane) return;

  const ptPlane = wpProjectPointToActivePlane(cartesianPos);

  if (WP.activePolyPts.length >= 3) {
    const pFirst = WP.activePolyPts[0];
    const dist = Cesium.Cartesian3.distance(ptPlane, pFirst);
    if (dist < 2.5) {
      wpCloseActivePolyline();
      return;
    }
  }

  // Filtro Anti-Degeneración Geométrica (CAD AAA): evitar aristas < 0.35m y 2º clic de doble clic
  if (WP.activePolyPts.length > 0) {
    const pLast = WP.activePolyPts[WP.activePolyPts.length - 1];
    if (Cesium.Cartesian3.distance(ptPlane, pLast) < 0.35) {
      return;
    }
  }

  WP.activePolyPts.push(ptPlane);
  WP._lastVtxTime = performance.now();
  polygonPoints = WP.activePolyPts.map(p => Cesium.Cartesian3.clone(p));

  wpRenderActivePolylineVisuals();
  wpUpdateUI();
  // updateAllVisuals(); // [FIX] Eliminado para evitar renderizado duplicado (Doble Creacion)

  showStatus('POLILÍNEA #' + (WP.polylines.length + 1) + ' · VÉRTICE #' + WP.activePolyPts.length + ' AÑADIDO', 1200);
}

function wpUndoLastPolylinePoint() {
  if (typeof WP === 'undefined' || !WP) return false;
  if (WP.mode === 'draw-poly' && Array.isArray(WP.activePolyPts) && WP.activePolyPts.length > 0) {
    WP.activePolyPts.pop();
    if (typeof polygonPoints !== 'undefined') {
      polygonPoints = WP.activePolyPts.map(p => Cesium.Cartesian3.clone(p));
    }
    if (typeof wpRenderActivePolylineVisuals === 'function') wpRenderActivePolylineVisuals();
    if (typeof wpUpdateUI === 'function') wpUpdateUI();
    if (typeof showStatus === 'function') {
      showStatus('ÚLTIMO VÉRTICE DESHECHO (' + WP.activePolyPts.length + ' RESTANTES)', 1500);
    }
    return true;
  }
  return false;
}
window.wpUndoLastPolylinePoint = wpUndoLastPolylinePoint;

function wpCloseActivePolyline() {
  if (WP.activePolyPts.length < 3) {
    const confBar = document.getElementById('ra-confirm-bar');
    if (confBar) {
      confBar.style.display = 'none';
      confBar.classList.remove('open');
    }
    if (typeof bldFootprintState !== 'undefined' && bldFootprintState && bldFootprintState.editing) {
      if (typeof toggleBuildingFootprintEditing === 'function') toggleBuildingFootprintEditing(false);
      if (typeof showToast === 'function') {
        showToast('EDICIÓN FINALIZADA', 'Modo de edición de huella cerrado. Pulsa "Convertir Faldones en Planos Solares" para generar la cubierta.', 'info', 4000);
      }
      return;
    }
    if (typeof showToast === 'function') {
      showToast('AVISO', 'No hay ningún dibujo de polilínea activo. Pulsa "Dibujar Polilínea en Plano" o "Convertir Faldones en Planos Solares".', 'warning', 3500);
    } else {
      showStatus("SE REQUIEREN AL MENOS 3 VERTICES PARA CERRAR LA POLILINEA", 2000);
    }
    return;
  }

  const plane = wpGetActivePlane();
  const rawPts = WP.activePolyPts.map(p => Cesium.Cartesian3.clone(p));
  const pts = (typeof wpEnsureCounterClockwisePoints === 'function')
    ? wpEnsureCounterClockwisePoints(rawPts, plane ? plane.normal : null)
    : rawPts;

  // Validación rigurosa de polígono simple (sin auto-intersecciones ni figuras en 8)
  if (typeof window.isSimplePolygon === 'function' && !window.isSimplePolygon(pts)) {
    if (typeof showToast === 'function') {
      showToast('POLÍGONO NO VÁLIDO', 'El contorno de la cubierta se cruza consigo mismo o tiene forma degenerada. Corrige los vértices.', 'error', 4500);
    } else {
      showStatus("POLÍGONO NO VÁLIDO: CRUCE PROPIO DETECTADO", 3000);
    }
    return;
  }

  const area = wpPolylineArea3D(pts);

  const polyObj = {
    id: "wp_poly_" + Date.now(),
    name: "Faldon #" + (WP.polylines.length + 1),
    planeIdx: WP.activePlaneIdx,
    buildingId: (plane && plane.buildingId) ? plane.buildingId : null,
    points: pts,
    area: area,
    alignToPlane: true,
    orientationPref: (typeof userPanelOrientationPref !== "undefined" ? userPanelOrientationPref : (window.userPanelOrientationPref || "portrait")),
    modTilt: "auto",
    modAzimuth: "auto",
    lineEnt: null,
    fillEnt: null
  };

  if (window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Crear ' + polyObj.name);
  }
  WP.polylines.push(polyObj);
  WP.selectedPolyIdx = WP.polylines.length - 1;
  WP.selectedVtxIdx = -1;
  WP.selectedVertexIdx = -1;
  WP.selectedPlaneVtxIdx = -1;
  WP.movePolyGizmoIdx = -1;
  selectedVertexIndex = -1;

  if (typeof selectedObstacleId !== 'undefined') selectedObstacleId = null;
  if (typeof selectedPanelIndex !== 'undefined') selectedPanelIndex = -1;
  if (typeof selectedElectricalId !== 'undefined') selectedElectricalId = null;
  if (typeof selectedBuildingId !== 'undefined') selectedBuildingId = null;
  if (typeof window !== 'undefined') {
    window.selectedObstacleId = null;
    window.selectedPanelIndex = -1;
    window.selectedPanelIndices = [];
    window.selectedElectricalId = null;
    window.selectedBuildingId = null;
    window.selectedRouteVertex = null;
  }
  if (typeof bldFootprintState !== 'undefined' && bldFootprintState) bldFootprintState.selectedVtxIdx = -1;

  polygonPoints = pts.map(p => Cesium.Cartesian3.clone(p));
  isPolygonDesignConfirmed = true;

  WP.activePolyPts = [];
  wpClearEntGroup("activePoly");
  wpSetMode("idle");

  wpRenderAllPolylines();
  wpUpdateUI();

  if (roofPanelsCache) roofPanelsCache.sig = "";
  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Nuevo faldón añadido');
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels();
  if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
    ProjectHierarchy.notify('polyline_added', { polyline: polyObj, index: WP.selectedPolyIdx });
  }

  showStatus("<i data-lucide=\"check\" class=\"icon-sm\"></i> CONTORNO #" + WP.polylines.length + " CERRADO (" + area.toFixed(1) + " m²) · PASO 2 GENERADOR HABILITADO", 4500);
  if (typeof wpUpdateControlsAvailability === 'function') wpUpdateControlsAvailability();
}

// ── Corrección de Winding Order para Renderizado 3D Universal en WebGL ────────
// ── Corrección de Winding Order para Renderizado 3D Universal en WebGL ────────
function wpEnsureCounterClockwisePoints(pts, refNormal) {
  if (!pts || pts.length < 3) return pts || [];
  let norm = new Cesium.Cartesian3(0, 0, 0);
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const nxt = pts[(i + 1) % pts.length];
    norm.x += (cur.y - nxt.y) * (cur.z + nxt.z);
    norm.y += (cur.z - nxt.z) * (cur.x + nxt.x);
    norm.z += (cur.x - nxt.x) * (cur.y + nxt.y);
  }

  let targetNorm = refNormal;
  if (!targetNorm && pts[0]) {
    targetNorm = Cesium.Cartesian3.normalize(pts[0], new Cesium.Cartesian3());
  }
  if (!targetNorm) targetNorm = new Cesium.Cartesian3(0, 0, 1);

  const dot = Cesium.Cartesian3.dot(norm, targetNorm);
  if (dot < 0) {
    return pts.slice().reverse();
  }
  return pts;
}

function wpElevatePointsForVisuals(pts, planeIdx, offsetM = 0.12) {
  if (!pts || pts.length === 0) return [];
  let norm = null;
  if (typeof WP !== "undefined" && WP && WP.planes && planeIdx >= 0 && WP.planes[planeIdx] && WP.planes[planeIdx].normal) {
    norm = WP.planes[planeIdx].normal;
  }
  if (!norm && pts.length >= 3) {
    const v1 = Cesium.Cartesian3.subtract(pts[1], pts[0], new Cesium.Cartesian3());
    const v2 = Cesium.Cartesian3.subtract(pts[2], pts[0], new Cesium.Cartesian3());
    norm = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(norm) > 0.001) {
      norm = Cesium.Cartesian3.normalize(norm, norm);
    } else {
      norm = new Cesium.Cartesian3(0, 0, 1);
    }
  }
  if (!norm) norm = new Cesium.Cartesian3(0, 0, 1);

  return pts.map(p => {
    const elevated = Cesium.Cartesian3.clone(p);
    Cesium.Cartesian3.add(elevated, Cesium.Cartesian3.multiplyByScalar(norm, offsetM, new Cesium.Cartesian3()), elevated);
    return elevated;
  });
}

function addPolygonEntity(positions, colorHex, alpha, outlineWidth, id) {
  if (!positions || positions.length < 3) return null;
  const ccwPositions = wpEnsureCounterClockwisePoints(positions);
  const color = cesiumColor(colorHex, alpha);

  return viewer.entities.add({
    id: id || ("poly_ent_" + Math.random().toString(36).substring(2, 8)),
    polygon: {
      hierarchy: new Cesium.PolygonHierarchy(ccwPositions),
      material: new Cesium.ColorMaterialProperty(color),
      // depthFailMaterial removed
      perPositionHeight: true,
      outline: outlineWidth !== undefined && outlineWidth > 0,
      outlineColor: outlineWidth !== undefined && outlineWidth > 0 ? Cesium.Color.WHITE : undefined,
      outlineWidth: outlineWidth || 0,
      arcType: Cesium.ArcType.NONE,
      shadows: Cesium.ShadowMode.DISABLED
    }
  });
}

function wpRenderActivePolylineVisuals() {
  wpClearEntGroup('activePoly');
  const pts = WP.activePolyPts;
  if (pts.length === 0) return;

  const elevatedPts = wpElevatePointsForVisuals(pts, WP.activePlaneIdx, 0.12);

  // 1. Puntos
  elevatedPts.forEach((p, i) => {
    const ptEnt = (getAddPointEntity() || addPointEntity)(
      p,
      '#F59E0B',
      10,
      '#000000',
      1.5,
      'wp_active_pt_' + i + '_' + Math.random().toString(36).substring(2, 6)
    );
    WP.ents.activePoly.push(ptEnt);
  });

  // 2. Líneas de conexión visibles entre los vértices ya fijados
  if (pts.length >= 2) {
    const lineEnt = (getAddPolylineEntity() || addPolylineEntity)(
      elevatedPts,
      '#F59E0B',
      3.5,
      1.0,
      1.0,
      'wp_active_line_' + Math.random().toString(36).substring(2, 6)
    );
    WP.ents.activePoly.push(lineEnt);

    // 3. Etiquetas provisionales de distancia entre vértices ya trazados
    const plane = (typeof wpGetActivePlane === 'function') ? wpGetActivePlane() : null;
    const planeNorm = (plane && plane.normal) ? plane.normal : new Cesium.Cartesian3(0, 0, 1);
    for (let i = 0; i < pts.length - 1; i++) {
      const pA = pts[i];
      const pB = pts[i + 1];
      const dist = Cesium.Cartesian3.distance(pA, pB);
      if (dist > 0.05) {
        const midElev = Cesium.Cartesian3.midpoint(elevatedPts[i], elevatedPts[i + 1], new Cesium.Cartesian3());
        const cotaPos = Cesium.Cartesian3.add(
          midElev,
          Cesium.Cartesian3.multiplyByScalar(planeNorm, 0.15, new Cesium.Cartesian3()),
          new Cesium.Cartesian3()
        );
        const cotaEnt = (getAddLabelEntity() || addLabelEntity)(cotaPos, dist.toFixed(2) + ' m', -10, {
          bg: 'rgba(15, 23, 42, 0.90)',
          borderColor: '#F59E0B',
          textColor: '#FDE68A',
          font: "bold 10px 'JetBrains Mono', monospace",
          category: 'draw_cota'
        });
        if (cotaEnt) WP.ents.activePoly.push(cotaEnt);
      }
    }
  }

  if (typeof viewer !== 'undefined' && viewer && viewer.scene && typeof viewer.scene.requestRender === 'function') viewer.scene.requestRender();
}

let _wpRenderPolylinesRaf = null;
function wpRenderAllPolylines(immediate) {
  const forceSync = (immediate === true);
  if (!forceSync && typeof requestAnimationFrame === 'function') {
    if (_wpRenderPolylinesRaf) return;
    _wpRenderPolylinesRaf = requestAnimationFrame(() => {
      _wpRenderPolylinesRaf = null;
      _wpRenderAllPolylinesNow();
    });
    return;
  }
  if (_wpRenderPolylinesRaf) {
    cancelAnimationFrame(_wpRenderPolylinesRaf);
    _wpRenderPolylinesRaf = null;
  }
  _wpRenderAllPolylinesNow();
}

function _wpRenderAllPolylinesNow() {
  if (typeof window !== 'undefined' && window.RAMeasureTool && typeof window.RAMeasureTool.invalidateSnapCandidates === 'function') {
    window.RAMeasureTool.invalidateSnapCandidates();
  }
  wpClearEntGroup('polys');
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.entities) {
    const oldShape = curViewer.entities.getById('ra_active_shape');
    if (oldShape) {
      try { curViewer.entities.remove(oldShape); } catch(_) {}
    }
    if (typeof activeShapeEntity !== 'undefined' && activeShapeEntity) {
      try { curViewer.entities.remove(activeShapeEntity); } catch(_) {}
      activeShapeEntity = null;
    }
  }
  WP.polylines.forEach((poly, i) => {
    if (poly.visible === false) return;
    const isSel = i === WP.selectedPolyIdx;
    const strColor = getPolylineStringColor(i);
    // Faldón a cota rasante limpia (+0.12m) para evitar que la fotogrametría 3D ocluya la línea o el relleno
    const elevatedPts = wpElevatePointsForVisuals(poly.points, poly.planeIdx, 0.12);
    const closedElevatedPts = [...elevatedPts, elevatedPts[0]];
    
    // Modo Foco: si está activo y este faldón no pertenece al plano activo, atenuar (ghosting CAD)
    const isFocusGhost = (window.cadFocusMode !== false && typeof WP.activePlaneIdx === 'number' && WP.activePlaneIdx >= 0 && typeof poly.planeIdx === 'number' && poly.planeIdx !== WP.activePlaneIdx);

    // 1. Contorno perimetral nítido y discreto en color naranja/ámbar (o atenuado en ghosting)
    const polyColor = isFocusGhost ? '#64748B' : (isSel ? '#F59E0B' : '#D97706');
    const lineWidth = isFocusGhost ? 1.2 : (isSel ? 3.0 : 2.0);
    const lineAlpha = isFocusGhost ? 0.35 : 1.0;
    const line = (getAddPolylineEntity() || addPolylineEntity)(
      closedElevatedPts,
      polyColor,
      lineWidth,
      lineAlpha,
      1.0,
      'wp_poly_line_' + i + '_' + Math.random().toString(36).substring(2, 6)
    );
    if (line) WP.ents.polys.push(line);
    
    // 2. Superficie sólida semitransparente generada sobre la cubierta (CCW garantizado)
    const fillAlpha = isFocusGhost ? 0.02 : (isSel ? 0.18 : 0.08);
    const fill = addPolygonEntity(
      elevatedPts,
      polyColor,
      fillAlpha,
      0,
      'wp_poly_fill_' + i + '_' + Math.random().toString(36).substring(2, 6)
    );
    if (fill) WP.ents.polys.push(fill);

    // 3. Floating Badge 3D si es el faldón seleccionado
    if (isSel && typeof Cesium !== 'undefined' && viewer && viewer.entities) {
      // Calcular centroide 3D para anclar el Floating Badge
      let cX = 0, cY = 0, cZ = 0;
      poly.points.forEach(p => { cX += p.x; cY += p.y; cZ += p.z; });
      const nPts = poly.points.length;
      if (nPts > 0) {
        const centroid = new Cesium.Cartesian3(cX / nPts, cY / nPts, cZ / nPts);
        let planeNorm = null;
        let pTilt = 0;
        let pAz = 0;
        if (typeof WP.planes !== 'undefined' && WP.planes && poly.planeIdx >= 0 && WP.planes[poly.planeIdx]) {
          planeNorm = WP.planes[poly.planeIdx].normal;
          pTilt = WP.planes[poly.planeIdx].tiltDeg || 0;
          pAz = WP.planes[poly.planeIdx].azimuthDeg || 0;
        }
        if (!planeNorm && poly.points.length >= 3) {
          const v1 = Cesium.Cartesian3.subtract(poly.points[1], poly.points[0], new Cesium.Cartesian3());
          const v2 = Cesium.Cartesian3.subtract(poly.points[2], poly.points[0], new Cesium.Cartesian3());
          const cr = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
          if (Cesium.Cartesian3.magnitude(cr) > 1e-4) {
            planeNorm = Cesium.Cartesian3.normalize(cr, new Cesium.Cartesian3());
          }
        }
        if (!planeNorm) {
          planeNorm = (Cesium.Ellipsoid && Cesium.Ellipsoid.WGS84)
            ? Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(centroid, new Cesium.Cartesian3())
            : new Cesium.Cartesian3(0, 0, 1);
        }

        // Elevar el badge +0.9m sobre la superficie para lectura limpia
        const badgePos = Cesium.Cartesian3.add(
          centroid,
          Cesium.Cartesian3.multiplyByScalar(planeNorm, 0.9, new Cesium.Cartesian3()),
          new Cesium.Cartesian3()
        );

        const cardAz = typeof getAzimuthCardinal === 'function' ? getAzimuthCardinal(pAz) : '';
        const panelCount = (poly.roofInfo && poly.roofInfo.panels) ? poly.roofInfo.panels.length : 0;
        const badgeText = `🎯 FALDÓN #${i + 1} ACTIVO\n${pTilt.toFixed(1)}° · ${cardAz} (${pAz.toFixed(0)}°) · ${poly.area.toFixed(1)}m²${panelCount > 0 ? ' · ' + panelCount + ' Módulos' : ''}`;

        const badgeEnt = (getAddLabelEntity() || addLabelEntity)(badgePos, badgeText, -10, {
          bg: 'rgba(217, 119, 6, 0.90)',
          borderColor: '#F59E0B',
          textColor: '#FFFFFF',
          font: "bold 10.5px 'JetBrains Mono', monospace",
          category: 'roof',
          polyIdx: i
        });
        if (badgeEnt) WP.ents.polys.push(badgeEnt);
      }
    }

    // 3b. Cotas de distancia por arista (SÓLO se muestran si la polilínea está seleccionada)
    if (isSel && Array.isArray(poly.points) && poly.points.length >= 2) {
      const nPts = poly.points.length;
      let edgeNorm = null;
      if (typeof WP.planes !== 'undefined' && WP.planes && poly.planeIdx >= 0 && WP.planes[poly.planeIdx]) {
        edgeNorm = WP.planes[poly.planeIdx].normal;
      }
      if (!edgeNorm && poly.points.length >= 3) {
        const v1 = Cesium.Cartesian3.subtract(poly.points[1], poly.points[0], new Cesium.Cartesian3());
        const v2 = Cesium.Cartesian3.subtract(poly.points[2], poly.points[0], new Cesium.Cartesian3());
        const cr = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
        if (Cesium.Cartesian3.magnitude(cr) > 1e-4) {
          edgeNorm = Cesium.Cartesian3.normalize(cr, new Cesium.Cartesian3());
        }
      }
      if (!edgeNorm) edgeNorm = new Cesium.Cartesian3(0, 0, 1);

      for (let k = 0; k < nPts; k++) {
        const p1 = poly.points[k];
        const p2 = poly.points[(k + 1) % nPts];
        const edgeDist = Cesium.Cartesian3.distance(p1, p2);
        if (edgeDist > 0.05) {
          const midElev = Cesium.Cartesian3.midpoint(elevatedPts[k], elevatedPts[(k + 1) % nPts], new Cesium.Cartesian3());
          const cotaPos = Cesium.Cartesian3.add(
            midElev,
            Cesium.Cartesian3.multiplyByScalar(edgeNorm, 0.15, new Cesium.Cartesian3()),
            new Cesium.Cartesian3()
          );

          const edgeLabelEnt = (getAddLabelEntity() || addLabelEntity)(cotaPos, edgeDist.toFixed(2) + ' m', -10, {
            bg: 'rgba(15, 23, 42, 0.92)',
            borderColor: '#F59E0B',
            textColor: '#FFFFFF',
            font: "bold 10px 'JetBrains Mono', monospace",
            category: 'roof_edge_cota',
            polyIdx: i
          });
          if (edgeLabelEnt) WP.ents.polys.push(edgeLabelEnt);
        }
      }
    }

    // 4. Vértices interactivos de edición
    elevatedPts.forEach((p, vi) => {
      const isVtxSel = isSel && vi === WP.selectedVtxIdx;
      const ptEnt = (getAddPointEntity() || addPointEntity)(
        p,
        isVtxSel ? '#FFFFFF' : polyColor,
        isVtxSel ? 11 : 7,
        '#000000',
        isVtxSel ? 2.5 : 1.5,
        'wp_saved_vtx_' + i + '_' + vi + '_' + Math.random().toString(36).substring(2, 6)
      );
      WP.ents.polys.push(ptEnt);
    });

    poly.lineEnt = line;
    poly.fillEnt = fill;
  });
  if (typeof viewer !== 'undefined' && viewer && viewer.scene && typeof viewer.scene.requestRender === 'function') viewer.scene.requestRender();
  if (typeof window !== 'undefined' && window.RACapture) window.RACapture.reapply(); // [CAPTURA] re-ocultar andamiaje tras re-render
}

function wpClearEntGroup(key) {
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : ((typeof window !== 'undefined' && window.viewer) ? window.viewer : null);
  const ents = (WP && WP.ents) ? (WP.ents[key] || []) : [];
  if (ents.length > 0) {
    ents.forEach(e => {
      if (e) {
        try {
          if (typeof removeLabel2DEntity === 'function') {
            removeLabel2DEntity(e);
          } else if (typeof window !== 'undefined' && Array.isArray(window.labels2DRegistry)) {
            const eId = (typeof e === 'string') ? e : (e.id || (e._labelItem && e._labelItem.id));
            if (eId) {
              window.labels2DRegistry = window.labels2DRegistry.filter(l => l && l.id !== eId);
            }
          }
          if (curViewer && curViewer.entities) {
            curViewer.entities.remove(e);
          }
        } catch (err) {}
      }
    });
  }
  if (WP && WP.ents) WP.ents[key] = [];
  if (curViewer && curViewer.scene && typeof curViewer.scene.requestRender === 'function') {
    try { curViewer.scene.requestRender(); } catch (eR) {}
  }
}

// ── Actualización de la Interfaz del Módulo 1 ────────────────────────────────

// ── GESTIÓN DE POLILÍNEAS Y LISTADO INTERACTIVO DE VÉRTICES ──────────────────
function wpSelectPolyline(polyIdx) {
  if (WP.polylines.length === 0) {
    WP.selectedPolyIdx = -1;
    WP.selectedVtxIdx = -1;
    WP.selectedVertexIdx = -1;
    WP.movePolyGizmoIdx = -1;
    wpUpdateUI();
    if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
    return;
  }
  if (polyIdx < 0 || polyIdx >= WP.polylines.length) {
    WP.selectedPolyIdx = 0;
  } else {
    WP.selectedPolyIdx = polyIdx;
  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
  }
  WP.selectedVtxIdx = -1;
  WP.selectedVertexIdx = -1;
  WP.selectedPlaneVtxIdx = -1;
  if (WP.movePolyGizmoIdx !== WP.selectedPolyIdx) WP.movePolyGizmoIdx = -1;

  // Deseleccionar otros tipos CAD para evitar colisión de Gizmo/Supr con la polilínea seleccionada
  const _hadObs = (typeof selectedObstacleId !== 'undefined' && selectedObstacleId) || (typeof window !== 'undefined' && window.selectedObstacleId);
  const _hadBld = (typeof selectedBuildingId !== 'undefined' && selectedBuildingId) || (typeof window !== 'undefined' && window.selectedBuildingId);
  const _hadPan = (typeof selectedPanelIndex !== 'undefined' && selectedPanelIndex >= 0) || (typeof window !== 'undefined' && Array.isArray(window.selectedPanelIndices) && window.selectedPanelIndices.length > 0);
  if (typeof selectedObstacleId !== 'undefined') selectedObstacleId = null;
  if (typeof window !== 'undefined') window.selectedObstacleId = null;
  if (typeof selectedPanelIndex !== 'undefined') selectedPanelIndex = -1;
  if (typeof window !== 'undefined') {
    window.selectedPanelIndex = -1;
    window.selectedPanelIndices = [];
    window.selectedElectricalId = null;
    window.selectedBuildingId = null;
    window.selectedRouteVertex = null;
  }
  if (typeof selectedElectricalId !== 'undefined') selectedElectricalId = null;
  if (typeof selectedBuildingId !== 'undefined') selectedBuildingId = null;
  if (typeof bldFootprintState !== 'undefined' && bldFootprintState) bldFootprintState.selectedVtxIdx = -1;
  if (typeof document !== 'undefined') {
    const _obsEd = document.getElementById('obstacle-selected-editor');
    if (_obsEd) _obsEd.style.display = 'none';
    const _bldEd = document.getElementById('bld-editor-box');
    if (_bldEd) _bldEd.style.display = 'none';
  }
  if (_hadPan && typeof updatePanelSelectionUI === 'function') updatePanelSelectionUI();
  if (_hadObs && typeof render3DObstaclesInCesium === 'function') render3DObstaclesInCesium();
  if (_hadBld && typeof render3DBuildingsInCesium === 'function') render3DBuildingsInCesium();

  const poly = WP.polylines[WP.selectedPolyIdx];
  if (poly && typeof poly.planeIdx === "number") {
    if (WP.activePlaneIdx !== poly.planeIdx) {
      WP.activePlaneIdx = poly.planeIdx;
      if (typeof wpRenderActivePlaneGizmo === 'function') wpRenderActivePlaneGizmo();
    }
  }
  if (poly) {
    polygonPoints = poly.points.map(p => Cesium.Cartesian3.clone(p));
    selectedVertexIndex = -1;
  }

  const dropdownP1 = document.getElementById('wp-polylines-dropdown');
  if (dropdownP1 && dropdownP1.value !== String(WP.selectedPolyIdx)) dropdownP1.value = String(WP.selectedPolyIdx);
  const dropdownP2 = document.getElementById('faldon-selector-dropdown');
  if (dropdownP2 && dropdownP2.value !== String(WP.selectedPolyIdx)) dropdownP2.value = String(WP.selectedPolyIdx);

  wpRenderAllPolylines();
  wpUpdateUI();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof renderTriad2D === 'function') renderTriad2D();
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();

  // Recalcular paneles SOLO si el faldón está marcado como sucio o sin paneles generados aún
  if (poly && wpCurrentStep >= 2 && isPolygonDesignConfirmed) {
    const hasDeleted = Array.isArray(poly.deletedPanels) && poly.deletedPanels.length > 0;
    const needsPanelBuild = Boolean(poly._geometryDirty) || ((!Array.isArray(poly.panels) || poly.panels.length === 0) && !hasDeleted);
    if (needsPanelBuild) {
      poly._geometryDirty = false;
      if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(WP.selectedPolyIdx);
      if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels(false, WP.selectedPolyIdx);
    }
  }

  if (poly) {
    showStatus('<i data-lucide="crosshair" class="icon-sm"></i> ' + poly.name.toUpperCase() + ' SELECCIONADA (' + poly.points.length + ' VÉRTICES · ' + poly.area.toFixed(1) + ' m²)', 2000);
  }
}

function wpStep3SelectPolyline(polyIdx) {
  wpSelectFaldon(polyIdx);
  wpSyncStep3Metrics();
}

function wpSelectVertex(vtxIdx) {
  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (!poly || vtxIdx < 0 || vtxIdx >= poly.points.length) {
    WP.selectedVtxIdx = -1;
    WP.selectedVertexIdx = -1;
    selectedVertexIndex = -1;
    wpSyncVertexInputs();
    wpRenderAllPolylines();
    wpUpdateUI();
    if (typeof renderTriad2D === 'function') renderTriad2D();
    return;
  }

  WP.selectedVtxIdx = vtxIdx;
  WP.selectedVertexIdx = vtxIdx;
  WP.selectedPlaneVtxIdx = -1;
  WP.movePolyGizmoIdx = -1;
  selectedVertexIndex = vtxIdx;

  // Exclusión mutua estricta: un vértice seleccionado toma el Gizmo Universal sobre cualquier obstáculo, edificio, panel o equipo
  const _hadObs = (typeof selectedObstacleId !== 'undefined' && selectedObstacleId) || (typeof window !== 'undefined' && window.selectedObstacleId);
  const _hadBld = (typeof selectedBuildingId !== 'undefined' && selectedBuildingId) || (typeof window !== 'undefined' && window.selectedBuildingId);
  const _hadPan = (typeof selectedPanelIndex !== 'undefined' && selectedPanelIndex >= 0) || (typeof window !== 'undefined' && Array.isArray(window.selectedPanelIndices) && window.selectedPanelIndices.length > 0);
  if (typeof selectedObstacleId !== 'undefined') selectedObstacleId = null;
  if (typeof selectedPanelIndex !== 'undefined') selectedPanelIndex = -1;
  if (typeof selectedElectricalId !== 'undefined') selectedElectricalId = null;
  if (typeof window !== 'undefined') {
    window.selectedObstacleId = null;
    window.selectedPanelIndex = -1;
    window.selectedPanelIndices = [];
    window.selectedElectricalId = null;
    window.selectedBuildingId = null;
    window.selectedRouteVertex = null;
  }
  if (typeof selectedBuildingId !== 'undefined') selectedBuildingId = null;
  if (typeof bldFootprintState !== 'undefined' && bldFootprintState) {
    bldFootprintState.selectedVtxIdx = -1;
  }
  if (typeof document !== 'undefined') {
    const _obsEd = document.getElementById('obstacle-selected-editor');
    if (_obsEd) _obsEd.style.display = 'none';
    const _bldEd = document.getElementById('bld-editor-box');
    if (_bldEd) _bldEd.style.display = 'none';
  }
  if (_hadPan && typeof updatePanelSelectionUI === 'function') updatePanelSelectionUI();
  if (_hadObs && typeof render3DObstaclesInCesium === 'function') render3DObstaclesInCesium();
  if (_hadBld && typeof render3DBuildingsInCesium === 'function') render3DBuildingsInCesium();

  if (typeof setAppMode === 'function') setAppMode('edit');
  else if (typeof window !== 'undefined' && typeof window.appMode !== 'undefined') window.appMode = 'edit';

  if (typeof universalGizmoState !== 'undefined') {
    universalGizmoState.active = false;
    universalGizmoState.targetType = 'vertex';
    universalGizmoState.mode = null;
    if (typeof getUniversalSelectedTarget === 'function') {
      universalGizmoState.target = getUniversalSelectedTarget();
    }
  }
  if (typeof triadState !== 'undefined' && triadState) {
    triadState.active = false;
  }
  if (typeof window !== 'undefined' && window.RA_InteractionState) {
    window.RA_InteractionState.mode = 'EDIT';
    if (typeof window.updateInteractionVisibility === 'function') window.updateInteractionVisibility();
    if (typeof window.syncCursorStyle === 'function') window.syncCursorStyle();
  }
  wpSyncVertexInputs();
  wpRenderAllPolylines();
  wpUpdateUI();
  if (typeof renderTriad2D === 'function') renderTriad2D();

  const p = poly.points[vtxIdx];
  showStatus('<i data-lucide=\"map-pin\" class=\"icon-sm\"></i> VÉRTICE #' + (vtxIdx + 1) + ' SELECCIONADO (X: ' + p.x.toFixed(2) + ', Y: ' + p.y.toFixed(2) + ', Z: ' + p.z.toFixed(2) + ')', 2000);
}

function wpSyncVertexInputs() {
  const xInp = document.getElementById('wp-vtx-input-x');
  const yInp = document.getElementById('wp-vtx-input-y');
  const zInp = document.getElementById('wp-vtx-input-z');
  const btnApply = document.getElementById('wp-vtx-apply-btn');
  const btnDel = document.getElementById('wp-vtx-del-btn');
  const badge = document.getElementById('wp-selected-vtx-badge');
  const hint = document.getElementById('wp-vtx-coords-hint');

  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  const hasVtx = poly && WP.selectedVtxIdx >= 0 && WP.selectedVtxIdx < poly.points.length;

  if (xInp && yInp && zInp) {
    xInp.disabled = !hasVtx;
    yInp.disabled = !hasVtx;
    zInp.disabled = !hasVtx;
    if (btnApply) btnApply.disabled = !hasVtx;
    if (btnDel) btnDel.disabled = !hasVtx;

    if (hasVtx) {
      const pt = poly.points[WP.selectedVtxIdx];
      xInp.value = pt.x.toFixed(3);
      yInp.value = pt.y.toFixed(3);
      zInp.value = pt.z.toFixed(3);
      if (badge) badge.textContent = 'VÉRTICE #' + (WP.selectedVtxIdx + 1);
      if (hint) hint.textContent = 'Modifica y pulsa OK o Enter';
    } else {
      xInp.value = '';
      yInp.value = '';
      zInp.value = '';
      if (badge) badge.textContent = 'NINGUNO';
      if (hint) hint.textContent = 'Selecciona un vértice';
    }
  }
}

function wpApplySelectedVtxCoords() {
  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (!poly || WP.selectedVtxIdx < 0 || WP.selectedVtxIdx >= poly.points.length) return;

  const x = parseFloat(document.getElementById('wp-vtx-input-x').value);
  const y = parseFloat(document.getElementById('wp-vtx-input-y').value);
  const z = parseFloat(document.getElementById('wp-vtx-input-z').value);

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    showStatus('COORDENADAS INVÁLIDAS', 2000);
    wpSyncVertexInputs();
    return;
  }

  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapVertex === 'function') {
    window.RAundo.snapVertex(WP.selectedPolyIdx, 'Editar coordenadas de vértice');
  }

  poly.points[WP.selectedVtxIdx] = new Cesium.Cartesian3(x, y, z);
  poly.area = wpPolylineArea3D(poly.points);
  poly._geometryDirty = true;
  polygonPoints = poly.points.map(p => Cesium.Cartesian3.clone(p));

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Coordenadas de vértice modificadas');
  }

  wpRenderAllPolylines();
  wpUpdateUI();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  // updateAllVisuals();

  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(WP.selectedPolyIdx);

  showStatus('<i data-lucide="check" class="icon-sm"></i> VÉRTICE #' + (WP.selectedVtxIdx + 1) + ' ACTUALIZADO', 1800);
}

function wpDeleteSelectedVertexFromList() {
  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (!poly || WP.selectedVtxIdx < 0 || WP.selectedVtxIdx >= poly.points.length) return;

  if (poly.points.length <= 3) {
    (typeof raAlert === 'function' ? raAlert : console.warn)('Una polilínea cerrada debe tener al menos 3 vértices. Para eliminar la polilínea completa, pulsa "BORRAR POLILÍNEA".', 'warning');
    return;
  }

  if (typeof window.RAundo !== 'undefined' && window.RAundo && typeof window.RAundo.snapVertex === 'function') {
    window.RAundo.snapVertex(WP.selectedPolyIdx);
  }

  const deletedIdx = WP.selectedVtxIdx;
  poly.points.splice(deletedIdx, 1);
  poly.area = wpPolylineArea3D(poly.points);
  poly._geometryDirty = true;
  polygonPoints = poly.points.map(p => Cesium.Cartesian3.clone(p));

  WP.selectedVtxIdx = Math.min(deletedIdx, poly.points.length - 1);
  WP.selectedVertexIdx = WP.selectedVtxIdx;
  selectedVertexIndex = WP.selectedVtxIdx;

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Vértice de faldón eliminado');
  }

  wpRenderAllPolylines();
  wpSyncVertexInputs();
  wpUpdateUI();
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof renderTriad2D === 'function') renderTriad2D();
  else if (typeof requestTriadRedraw === 'function') requestTriadRedraw();

  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(WP.selectedPolyIdx);

  showStatus('<i data-lucide="trash-2" class="icon-sm"></i> VÉRTICE #' + (deletedIdx + 1) + ' ELIMINADO (' + poly.points.length + ' RESTANTES)', 2000);
}

function wpInsertPointInSelectedPoly() {
  const poly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (!poly || poly.points.length < 2) return;

  const curIdx = WP.selectedVtxIdx >= 0 ? WP.selectedVtxIdx : 0;
  const nextIdx = (curIdx + 1) % poly.points.length;
  const midPoint = Cesium.Cartesian3.midpoint(poly.points[curIdx], poly.points[nextIdx], new Cesium.Cartesian3());

  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapVertex === 'function') {
    window.RAundo.snapVertex(WP.selectedPolyIdx, 'Insertar vértice de faldón');
  }

  poly.points.splice(curIdx + 1, 0, midPoint);
  poly.area = wpPolylineArea3D(poly.points);
  poly._geometryDirty = true;
  polygonPoints = poly.points.map(p => Cesium.Cartesian3.clone(p));

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Vértice añadido al faldón');
  }

  wpSelectVertex(curIdx + 1);
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(WP.selectedPolyIdx);
  showStatus('<i data-lucide="check" class="icon-sm"></i> NUEVO VÉRTICE INSERTADO TRAS VÉRTICE #' + (curIdx + 1), 2200);
}

function wpStartInsertPolylinePoint(polyIdx) {
  if (WP.mode === 'insert-poly-vtx') {
    wpCancelInsertPolylinePoint();
    return false;
  }
  if (typeof polyIdx !== 'number' || polyIdx < 0 || !WP.polylines || !WP.polylines[polyIdx]) {
    polyIdx = WP.selectedPolyIdx;
  }
  const poly = (typeof polyIdx === 'number' && polyIdx >= 0 && WP.polylines) ? WP.polylines[polyIdx] : null;
  if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) {
    if (typeof showToast === 'function') {
      showToast('SELECCIÓN REQUERIDA', 'Selecciona primero un faldón cerrado para añadirle un punto.', 'warning', 3000);
    }
    return false;
  }
  if (WP.stampState && typeof wpCancelStampPolyline === 'function') wpCancelStampPolyline(true);
  WP.selectedPolyIdx = polyIdx;
  WP.movePolyGizmoIdx = -1;
  WP.insertVtxState = {
    polyIdx: polyIdx,
    segIdx: -1,
    previewPt: null,
    snappedToEdge: false
  };
  wpSetMode('insert-poly-vtx');
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  if (curViewer && curViewer.canvas) curViewer.canvas.style.cursor = 'crosshair';
  if (typeof wpRenderAllPolylines === 'function') wpRenderAllPolylines();
  if (typeof requestTriadRedraw === 'function') requestTriadRedraw();
  if (typeof showToast === 'function') {
    showToast('AÑADIR PUNTO AL FALDÓN', 'Haz clic sobre cualquier borde o zona del faldón para insertar el vértice. Clic derecho o ESC para cancelar.', 'info', 3500);
  }
  showStatus('<i data-lucide="plus-circle" class="icon-sm"></i> HAZ CLIC SOBRE UN BORDE O ÁREA DEL FALDÓN PARA AÑADIR UN PUNTO (ESC: CANCELAR)', 4000);
  return true;
}

function wpUpdateInsertPolylinePointPreview(screenPos, cursor3D) {
  if (!WP.insertVtxState || WP.mode !== 'insert-poly-vtx') return;
  const st = WP.insertVtxState;
  const poly = (WP.polylines && st.polyIdx >= 0) ? WP.polylines[st.polyIdx] : null;
  if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) return;
  const curViewer = (typeof viewer !== 'undefined' && viewer) ? viewer : (window.viewer || null);
  const scene = curViewer ? curViewer.scene : null;
  if (!scene || !screenPos) return;

  // Proyectar punto de ratón sobre el plano del faldón para mantener coplanaridad 100%
  const pl = (typeof poly.planeIdx === 'number' && WP.planes && WP.planes[poly.planeIdx])
    ? WP.planes[poly.planeIdx]
    : (typeof wpGetActivePlane === 'function' ? wpGetActivePlane() : null);

  let planePt = null;
  if (pl && pl.normal && pl.origin && typeof wpRayPlane === 'function') {
    try {
      const ray = scene.camera.getPickRay(screenPos);
      if (ray) planePt = wpRayPlane(ray, pl.origin, pl.normal);
    } catch (_) {}
  }
  if (!planePt && cursor3D) {
    planePt = Cesium.Cartesian3.clone(cursor3D);
    if (pl && pl.normal && pl.origin) {
      const diff = Cesium.Cartesian3.subtract(planePt, pl.origin, new Cesium.Cartesian3());
      const distN = Cesium.Cartesian3.dot(diff, pl.normal);
      planePt = Cesium.Cartesian3.subtract(planePt, Cesium.Cartesian3.multiplyByScalar(pl.normal, distN, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    }
  }
  if (!planePt) return;

  // Buscar arista más cercana en pantalla
  const scrPts = poly.points.map(p => Cesium.SceneTransforms.wgs84ToWindowCoordinates(scene, p));
  let bestSegIdx = -1;
  let minScreenDist = Infinity;
  let bestT = 0.5;
  for (let i = 0; i < scrPts.length; i++) {
    const p1 = scrPts[i];
    const p2 = scrPts[(i + 1) % scrPts.length];
    if (!p1 || !p2) continue;
    const vx = p2.x - p1.x;
    const vy = p2.y - p1.y;
    const lenSq = vx * vx + vy * vy;
    let t = 0.5;
    if (lenSq > 1e-6) {
      t = Math.max(0.05, Math.min(0.95, ((screenPos.x - p1.x) * vx + (screenPos.y - p1.y) * vy) / lenSq));
    }
    const px = p1.x + vx * t;
    const py = p1.y + vy * t;
    const dist = Math.hypot(screenPos.x - px, screenPos.y - py);
    if (dist < minScreenDist) {
      minScreenDist = dist;
      bestSegIdx = i;
      bestT = t;
    }
  }
  if (bestSegIdx < 0) return;

  const snapEdge = minScreenDist <= 28.0;
  let candidatePt = planePt;
  if (snapEdge) {
    const a = poly.points[bestSegIdx];
    const b = poly.points[(bestSegIdx + 1) % poly.points.length];
    const edgeVec = Cesium.Cartesian3.subtract(b, a, new Cesium.Cartesian3());
    candidatePt = Cesium.Cartesian3.add(a, Cesium.Cartesian3.multiplyByScalar(edgeVec, bestT, new Cesium.Cartesian3()), new Cesium.Cartesian3());
  }

  st.segIdx = bestSegIdx;
  st.previewPt = candidatePt;
  st.snappedToEdge = snapEdge;
  if (typeof requestTriadRedraw === 'function') requestTriadRedraw();
  else if (typeof renderTriad2D === 'function') renderTriad2D();
}

function wpCommitInsertPolylinePoint(screenPos, cursor3D) {
  if (!WP.insertVtxState || WP.mode !== 'insert-poly-vtx') return false;
  if (screenPos) wpUpdateInsertPolylinePointPreview(screenPos, cursor3D);
  const st = WP.insertVtxState;
  const polyIdx = st.polyIdx;
  const poly = (WP.polylines && polyIdx >= 0) ? WP.polylines[polyIdx] : null;
  if (!poly || !Array.isArray(poly.points) || poly.points.length < 3 || st.segIdx < 0 || !st.previewPt) {
    return false;
  }

  const insertAt = st.segIdx + 1;
  const newPt = Cesium.Cartesian3.clone(st.previewPt);

  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapVertex === 'function') {
    window.RAundo.snapVertex(polyIdx, 'Añadir punto al faldón');
  }

  poly.points.splice(insertAt, 0, newPt);
  poly.area = wpPolylineArea3D(poly.points);
  poly._geometryDirty = true;
  polygonPoints = poly.points.map(p => Cesium.Cartesian3.clone(p));

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Vértice añadido al faldón');
  }

  WP.insertVtxState = null;
  wpSetMode('idle');
  WP.selectedPolyIdx = polyIdx;
  wpSelectVertex(insertAt);
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof updateAllVisuals === 'function') updateAllVisuals();
  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(polyIdx);

  showStatus('<i data-lucide="check" class="icon-sm"></i> PUNTO #' + (insertAt + 1) + ' AÑADIDO (TOTAL: ' + poly.points.length + ' VÉRTICES)', 2500);
  return true;
}

function wpCancelInsertPolylinePoint(silent) {
  WP.insertVtxState = null;
  if (WP.mode === 'insert-poly-vtx') {
    wpSetMode('idle');
  } else {
    wpUpdateUI();
  }
  if (typeof requestTriadRedraw === 'function') requestTriadRedraw();
  if (!silent && typeof showStatus === 'function') {
    showStatus('INSERCIÓN DE PUNTO CANCELADA', 1500);
  }
}

function wpDeleteSelectedPolyline() {
  if (WP.selectedPolyIdx < 0 || WP.selectedPolyIdx >= WP.polylines.length) return;
  const deletedIdx = WP.selectedPolyIdx;
  const name = WP.polylines[deletedIdx].name;
  if (window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Eliminar ' + name);
  }
  WP.polylines.splice(deletedIdx, 1);
  WP.selectedVtxIdx = -1;
  WP.selectedVertexIdx = -1;
  WP.movePolyGizmoIdx = -1;
  if (typeof selectedVertexIndex !== 'undefined') selectedVertexIndex = -1;

  // Limpiar selección de paneles y gizmo para no dejar referencias huérfanas
  window.selectedPanelIndex = -1;
  if (Array.isArray(window.selectedPanelIndices)) window.selectedPanelIndices = [];
  if (typeof selectedPanelIndex !== 'undefined') selectedPanelIndex = -1;

  // Buscar si queda alguna polilínea en el plano activo
  const nextMatchIdx = WP.polylines.findIndex(p => p && p.planeIdx === WP.activePlaneIdx);
  if (nextMatchIdx !== -1) {
    WP.selectedPolyIdx = nextMatchIdx;
    polygonPoints = (WP.polylines[nextMatchIdx] && WP.polylines[nextMatchIdx].points)
      ? WP.polylines[nextMatchIdx].points.map(p => Cesium.Cartesian3.clone(p))
      : [];
  } else {
    WP.selectedPolyIdx = WP.polylines.length > 0 ? 0 : -1;
    polygonPoints = (WP.selectedPolyIdx >= 0 && WP.polylines[WP.selectedPolyIdx] && WP.polylines[WP.selectedPolyIdx].points)
      ? WP.polylines[WP.selectedPolyIdx].points.map(p => Cesium.Cartesian3.clone(p))
      : [];
  }

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
    roofPanelsCache.data = null;
  }

  if (WP.polylines.length === 0) {
    window.allRenderedPanels = [];
    window._panelLabels2D = [];
    if (typeof lastRoofInfo !== 'undefined') window.lastRoofInfo = null;
    if (typeof wpClearInverterAndCables === 'function') wpClearInverterAndCables();
    if (typeof clearSimulatedPV === 'function') clearSimulatedPV();
  } else {
    // Reajustar polyIdx de paneles supervivientes y limpiar primitivas GPU para regenerar limpio
    if (Array.isArray(window.allRenderedPanels)) {
      window.allRenderedPanels = window.allRenderedPanels.filter(p => p && p.polyIdx !== deletedIdx);
      window.allRenderedPanels.forEach(p => {
        if (typeof p.polyIdx === 'number' && p.polyIdx > deletedIdx) p.polyIdx -= 1;
      });
    }
    if (window.RACableEngine && typeof window.RACableEngine.clearAllCables === 'function') {
      try { window.RACableEngine.clearAllCables(); } catch (_) {}
    }
    if (typeof clearSimulatedPV === 'function') clearSimulatedPV();
  }

  wpRenderAllPolylines();
  wpUpdateUI();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();

  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Faldón eliminado');
  }

  if (WP.polylines.length > 0) {
    if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles();
    if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  } else {
    if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
    if (typeof recalculateSolarYield === 'function') recalculateSolarYield();
  }

  if (typeof requestTriadRedraw === 'function') requestTriadRedraw();

  if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
    ProjectHierarchy.notify('polyline_deleted', { name: name, index: deletedIdx });
  }

  if (typeof wpUpdateControlsAvailability === 'function') wpUpdateControlsAvailability();

  showStatus('<i data-lucide="trash-2" class="icon-sm"></i> ' + name.toUpperCase() + ' ELIMINADA', 2000);
}

// ── MODO ESTAMPAR POLILÍNEA / FALDÓN COMPLETO (OPCIÓN 2) ─────────────────────
function wpStartMovePolyline(sourcePolyIdx) {
  if (typeof sourcePolyIdx !== 'number' || sourcePolyIdx < 0 || !WP.polylines || !WP.polylines[sourcePolyIdx]) {
    sourcePolyIdx = WP.selectedPolyIdx;
  }
  if (typeof sourcePolyIdx !== 'number' || sourcePolyIdx < 0 || !WP.polylines || !WP.polylines[sourcePolyIdx]) {
    if (typeof showToast === 'function') {
      showToast('SELECCIÓN REQUERIDA', 'Selecciona primero un faldón para moverlo.', 'warning', 3000);
    }
    return false;
  }
  if (WP.stampState) wpCancelStampPolyline(true);
  // Limpiar selecciones secundarias para que el Gizmo Universal apunte al faldón
  WP.selectedPolyIdx = sourcePolyIdx;
  WP.selectedVtxIdx = -1;
  WP.movePolyGizmoIdx = sourcePolyIdx;
  if (typeof window !== 'undefined') {
    window.selectedPanelIndex = -1;
    window.selectedObstacleId = null;
    window.selectedElectricalId = null;
  }
  if (typeof universalGizmoState !== 'undefined' && universalGizmoState) {
    universalGizmoState.gizmoMode = 'translate';
  }
  if (typeof renderTriad2D === 'function') renderTriad2D();
  else if (typeof renderUniversalGizmo2D === 'function') renderUniversalGizmo2D();
  if (typeof viewer !== 'undefined' && viewer && viewer.scene) viewer.scene.requestRender();
  if (typeof showStatus === 'function') {
    showStatus('<i data-lucide="move" class="icon-sm"></i> GIZMO FALDÓN ACTIVO: Arrastra ejes U/V o centro (Esc para salir)', 4000);
  }
  return true;
}

function wpStartStampPolyline(sourcePolyIdx, isMoveMode) {
  const moveMode = !!isMoveMode;
  if (typeof sourcePolyIdx !== 'number' || sourcePolyIdx < 0 || !WP.polylines || !WP.polylines[sourcePolyIdx]) {
    sourcePolyIdx = WP.selectedPolyIdx;
  }
  if (typeof sourcePolyIdx !== 'number' || sourcePolyIdx < 0 || !WP.polylines || !WP.polylines[sourcePolyIdx]) {
    if (typeof showToast === 'function') {
      showToast('SELECCIÓN REQUERIDA', 'Selecciona primero una polilínea o faldón para ' + (moveMode ? 'mover.' : 'duplicar.'), 'warning', 3000);
    }
    return false;
  }

  const srcPoly = WP.polylines[sourcePolyIdx];
  if (!srcPoly.points || srcPoly.points.length < 3) {
    if (typeof showToast === 'function') {
      showToast('FALDÓN NO VÁLIDO', 'La polilínea seleccionada debe tener al menos 3 vértices.', 'warning', 3000);
    }
    return false;
  }

  // Cancelar colocaciones previas o modos conflictivos
  if (typeof obsPlacement !== 'undefined' && obsPlacement && obsPlacement.active) {
    if (typeof cancelObstaclePlacement === 'function') cancelObstaclePlacement();
  }
  if (WP.stampState) {
    wpCancelStampPolyline(true);
  }

  // 1. Calcular centroide de la polilínea origen
  const pts = srcPoly.points;
  const centroid = new Cesium.Cartesian3(0, 0, 0);
  for (let i = 0; i < pts.length; i++) {
    Cesium.Cartesian3.add(centroid, pts[i], centroid);
  }
  Cesium.Cartesian3.divideByScalar(centroid, pts.length, centroid);

  // 2. Vector offset de cada vértice respecto al centroide
  const relPoints = pts.map(pt => Cesium.Cartesian3.subtract(pt, centroid, new Cesium.Cartesian3()));

  // 3. Identificar obstáculos interiores pertenecientes al faldón
  const allObs = (typeof obstacles !== 'undefined' && Array.isArray(obstacles)) ? obstacles : [];
  const interiorObs = allObs.filter(obs => {
    if (!obs || !obs.cartesian) return false;
    if (typeof wpCheckObstacleInsideRoof === 'function') {
      const res = wpCheckObstacleInsideRoof(obs);
      return res && res.isInside && (res.polyIdx === sourcePolyIdx || res.polyName === srcPoly.name);
    }
    return false;
  });

  const relObs = interiorObs.map(obs => ({
    obs: obs,
    relPos: Cesium.Cartesian3.subtract(obs.cartesian, centroid, new Cesium.Cartesian3())
  }));

  // 4. Identificar paneles pertenecientes a este faldón para feedback
  const faldonPanels = (Array.isArray(window.allRenderedPanels) ? window.allRenderedPanels : [])
    .filter(p => p && !p.deleted && (p.polyIdx === sourcePolyIdx || (p.rawPanel && p.rawPanel.polyIdx === sourcePolyIdx)));

  const relPanels = faldonPanels.map(p => {
    const c = p.center || (p.rawPanel && p.rawPanel.center);
    return c ? Cesium.Cartesian3.subtract(c, centroid, new Cesium.Cartesian3()) : null;
  }).filter(Boolean);

  // 5. Configurar estado de estampar / mover
  WP.stampState = {
    isMoveMode: moveMode,
    sourcePolyIdx: sourcePolyIdx,
    sourcePoly: srcPoly,
    centroid: centroid,
    curTargetPos: Cesium.Cartesian3.clone(centroid),
    relPoints: relPoints,
    relObs: relObs,
    relPanels: relPanels,
    previewEntities: []
  };
  WP.mode = 'stamp-poly';

  // 6. Crear primitivas/entidades de vista previa si Cesium está activo
  if (typeof viewer !== 'undefined' && viewer && viewer.entities) {
    const initCur = WP.stampState.curTargetPos || centroid;
    const initPts = WP.stampState.relPoints.map(rel => Cesium.Cartesian3.add(initCur, rel, new Cesium.Cartesian3()));
    const initOutline = initPts.length > 0 ? [...initPts, Cesium.Cartesian3.clone(initPts[0])] : [];

    const fillEnt = viewer.entities.add({
      name: 'stamp_preview_fill',
      polygon: {
        hierarchy: new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(initPts)),
        material: Cesium.Color.fromCssColorString('#10B981').withAlpha(0.28),
        perPositionHeight: true
      }
    });

    const outlineEnt = viewer.entities.add({
      name: 'stamp_preview_outline',
      polyline: {
        positions: new Cesium.ConstantProperty(initOutline),
        width: 3.0,
        material: new Cesium.ColorMaterialProperty(Cesium.Color.fromCssColorString('#34D399')),
        arcType: Cesium.ArcType.NONE
      }
    });

    const obsCount = relObs.length;
    const pnlCount = relPanels.length;
    let labelInfo = (moveMode ? '↔️ Mover ' : '📋 Estampar ') + (srcPoly.name || 'Faldón');
    if (pnlCount > 0 || obsCount > 0) {
      labelInfo += ' (' + pnlCount + ' paneles' + (obsCount > 0 ? ', ' + obsCount + ' obst.' : '') + ')';
    }
    labelInfo += '\n[Clic izquierdo: Fijar | Esc: Cancelar]';

    const labelEnt = viewer.entities.add({
      name: 'stamp_preview_label',
      position: new Cesium.ConstantPositionProperty(Cesium.Cartesian3.clone(initCur)),
      label: {
        text: labelInfo,
        font: 'bold 12px "Segoe UI", sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#FFFFFF'),
        outlineColor: Cesium.Color.fromCssColorString('#0F172A'),
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -25),
        disableDepthTestDistance: Number.POSITIVE_INFINITY
      }
    });

    WP.stampState.fillEnt = fillEnt;
    WP.stampState.outlineEnt = outlineEnt;
    WP.stampState.labelEnt = labelEnt;
    WP.stampState.previewEntities.push(fillEnt, outlineEnt, labelEnt);

    if (viewer.scene && viewer.scene.canvas) {
      viewer.scene.canvas.style.cursor = 'crosshair';
      viewer.scene.requestRender();
    }
  }

  if (typeof showStatus === 'function') {
    showStatus('<i data-lucide="copy" class="icon-sm"></i> MODO ESTAMPAR: Haz clic en la cubierta para situar la copia [Esc para cancelar]', 4000);
  }
  if (typeof showToast === 'function') {
    showToast('MODO ESTAMPAR FALDÓN', 'Mueve el ratón sobre la superficie del tejado y haz clic para fijar la copia.', 'info', 3500);
  }

  return true;
}

function wpProjectStampToSourcePlane(pos3D, srcPoly) {
  if (!pos3D || !srcPoly) return pos3D;
  const srcPlane = (typeof srcPoly.planeIdx === 'number' && srcPoly.planeIdx >= 0 && Array.isArray(WP.planes) && WP.planes[srcPoly.planeIdx])
    ? WP.planes[srcPoly.planeIdx]
    : null;
  if (!srcPlane || !srcPlane.origin || !srcPlane.normal) return Cesium.Cartesian3.clone(pos3D);
  const diff = Cesium.Cartesian3.subtract(pos3D, srcPlane.origin, new Cesium.Cartesian3());
  const dist = Cesium.Cartesian3.dot(diff, srcPlane.normal);
  return Cesium.Cartesian3.subtract(
    pos3D,
    Cesium.Cartesian3.multiplyByScalar(srcPlane.normal, dist, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
}

function wpUpdateStampPolylinePreview(cursor3D) {
  if (!WP.stampState || WP.mode !== 'stamp-poly' || !cursor3D) return;
  const cur = wpProjectStampToSourcePlane(cursor3D, WP.stampState.sourcePoly);
  WP.stampState.curTargetPos = cur;
  if (cur && Array.isArray(WP.stampState.relPoints)) {
    const calcPts = WP.stampState.relPoints.map(rel => Cesium.Cartesian3.add(cur, rel, new Cesium.Cartesian3()));
    const outlinePts = calcPts.length > 0 ? [...calcPts, Cesium.Cartesian3.clone(calcPts[0])] : [];
    const fillEnt = WP.stampState.fillEnt;
    if (fillEnt && fillEnt.polygon) {
      const nextH = new Cesium.PolygonHierarchy(calcPts);
      if (fillEnt.polygon.hierarchy && typeof fillEnt.polygon.hierarchy.setValue === 'function') {
        fillEnt.polygon.hierarchy.setValue(nextH);
      } else {
        fillEnt.polygon.hierarchy = new Cesium.ConstantProperty(nextH);
      }
    }
    const outlineEnt = WP.stampState.outlineEnt;
    if (outlineEnt && outlineEnt.polyline) {
      if (outlineEnt.polyline.positions && typeof outlineEnt.polyline.positions.setValue === 'function') {
        outlineEnt.polyline.positions.setValue(outlinePts);
      } else {
        outlineEnt.polyline.positions = new Cesium.ConstantProperty(outlinePts);
      }
    }
    const labelEnt = WP.stampState.labelEnt;
    if (labelEnt) {
      if (labelEnt.position && typeof labelEnt.position.setValue === 'function') {
        labelEnt.position.setValue(cur);
      } else {
        labelEnt.position = new Cesium.ConstantPositionProperty(cur);
      }
    }
  }
  if (typeof viewer !== 'undefined' && viewer && viewer.scene) {
    viewer.scene.requestRender();
  }
}

function wpCommitStampPolyline(targetPos3D) {
  if (!WP.stampState || WP.mode !== 'stamp-poly' || !targetPos3D) return false;

  const srcPoly = WP.stampState.sourcePoly;
  if (!srcPoly) {
    wpCancelStampPolyline(false);
    return false;
  }

  // Proyectar estrictamente al mismo plano de trabajo del faldón origen
  const projectedTarget = wpProjectStampToSourcePlane(targetPos3D, srcPoly);
  const centroid = WP.stampState.centroid;
  const delta = Cesium.Cartesian3.subtract(projectedTarget, centroid, new Cesium.Cartesian3());

  // 1. Calcular nuevos vértices desplazados sobre el mismo plano de trabajo
  const newPts = WP.stampState.relPoints.map(rel => Cesium.Cartesian3.add(projectedTarget, rel, new Cesium.Cartesian3()));

  if (!newPts || newPts.length < 3) {
    if (typeof showToast === 'function') {
      showToast('ERROR', 'No se pudieron calcular los vértices del faldón duplicado.', 'error', 3000);
    }
    return false;
  }

  const newArea = wpPolylineArea3D(newPts);
  const isMoveMode = !!WP.stampState.isMoveMode;
  const srcPolyIdx = WP.stampState.sourcePolyIdx;

  // ── RAMA MOVER FALDÓN COMPLETO EN EL MISMO PLANO ──────────────────────────
  if (isMoveMode && typeof srcPolyIdx === 'number' && WP.polylines[srcPolyIdx]) {
    if (window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
      window.RAundo.snapPolylines('Mover ' + (srcPoly.name || 'Faldón'));
    }
    const relObsListMove = WP.stampState.relObs;
    if (Array.isArray(relObsListMove) && relObsListMove.length > 0 && window.RAundo && typeof window.RAundo.snapObstacles === 'function') {
      window.RAundo.snapObstacles('Mover obstáculos con ' + (srcPoly.name || 'Faldón'));
    }

    srcPoly.points = newPts;
    srcPoly.area = newArea;
    if (Array.isArray(srcPoly.deletedPanels) && srcPoly.deletedPanels.length > 0) {
      srcPoly.deletedPanels = srcPoly.deletedPanels.map(dp => ({
        u: dp.u,
        v: dp.v,
        center: dp.center ? Cesium.Cartesian3.add(dp.center, delta, new Cesium.Cartesian3()) : null
      }));
    }

    if (typeof computeSinglePolylineRoofInfo === 'function') {
      try {
        srcPoly.roofInfo = computeSinglePolylineRoofInfo(srcPoly.points, srcPoly);
        if (srcPoly.roofInfo && Array.isArray(srcPoly.roofInfo.panels)) {
          srcPoly.panels = srcPoly.roofInfo.panels;
        }
      } catch (eMoveRoof) {
        console.warn('[MOVE] Error recalculando roofInfo:', eMoveRoof);
      }
    }

    if (Array.isArray(relObsListMove) && relObsListMove.length > 0) {
      const plMove = (WP.planes && typeof srcPoly.planeIdx === 'number') ? WP.planes[srcPoly.planeIdx] : null;
      relObsListMove.forEach(({ obs, relPos }) => {
        if (!obs) return;
        const newObsCartesian = Cesium.Cartesian3.add(projectedTarget, relPos, new Cesium.Cartesian3());
        obs.cartesian = newObsCartesian;
        if (plMove && plMove.origin && plMove.uVec && plMove.vVec) {
          const relObsPt = Cesium.Cartesian3.subtract(newObsCartesian, plMove.origin, new Cesium.Cartesian3());
          obs.u = Cesium.Cartesian3.dot(relObsPt, plMove.uVec);
          obs.v = Cesium.Cartesian3.dot(relObsPt, plMove.vVec);
        }
      });
      if (typeof render3DObstaclesInCesium === 'function') render3DObstaclesInCesium();
    }

    WP.selectedPolyIdx = srcPolyIdx;
    if (typeof polygonPoints !== 'undefined') polygonPoints = newPts.map(p => Cesium.Cartesian3.clone(p));
    wpCancelStampPolyline(true);
    wpRenderAllPolylines();
    wpUpdateUI();
    if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = "";
    if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Faldón desplazado: ' + (srcPoly.name || 'Faldón'));
    if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles(srcPolyIdx);
    if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels(true, srcPolyIdx);
    if (typeof recalculateSolarYield === 'function') recalculateSolarYield(true);
    if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
    if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
    if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
    if (typeof showStatus === 'function') showStatus('<i data-lucide="check" class="icon-sm"></i> ' + (srcPoly.name || 'FALDÓN').toUpperCase() + ' DESPLAZADO', 3000);
    if (typeof showToast === 'function') showToast('FALDÓN DESPLAZADO', (srcPoly.name || 'Faldón') + ' movido con su contenido sobre el mismo plano.', 'success', 3000);
    return true;
  }

  const newName = "Faldon #" + (WP.polylines.length + 1);
  const newId = "wp_poly_" + Date.now();

  const newPolyObj = {
    id: newId,
    name: newName,
    planeIdx: srcPoly.planeIdx,
    points: newPts,
    area: newArea,
    orientationPref: srcPoly.orientationPref || (typeof userPanelOrientationPref !== 'undefined' ? userPanelOrientationPref : 'portrait'),
    modTilt: srcPoly.modTilt !== undefined ? srcPoly.modTilt : 'auto',
    modAzimuth: srcPoly.modAzimuth !== undefined ? srcPoly.modAzimuth : 'auto',
    structureType: srcPoly.structureType || 'coplanar_teja',
    estructura: srcPoly.estructura ? JSON.parse(JSON.stringify(srcPoly.estructura)) : { tipo: 'coplanar', clearance: 0.05 },
    arrangementMode: srcPoly.arrangementMode || 'coplanar',
    hasWalkway: !!srcPoly.hasWalkway,
    walkwayWidth: (typeof srcPoly.walkwayWidth === 'number') ? srcPoly.walkwayWidth : 0.80,
    walkwayInterval: (typeof srcPoly.walkwayInterval === 'number') ? srcPoly.walkwayInterval : 0,
    obstacleSetback: srcPoly.obstacleSetback || 0,
    structureConfig: srcPoly.structureConfig ? JSON.parse(JSON.stringify(srcPoly.structureConfig)) : {},
    deletedPanels: (Array.isArray(srcPoly.deletedPanels) && srcPoly.deletedPanels.length > 0)
      ? srcPoly.deletedPanels.map(dp => ({
          u: dp.u,
          v: dp.v,
          center: dp.center ? Cesium.Cartesian3.add(dp.center, delta, new Cesium.Cartesian3()) : null
        }))
      : [],
    lineEnt: null,
    fillEnt: null,
    roofInfo: null,
    panels: []
  };

  if (typeof computeSinglePolylineRoofInfo === 'function') {
    try {
      newPolyObj.roofInfo = computeSinglePolylineRoofInfo(newPolyObj.points, newPolyObj);
      if (newPolyObj.roofInfo && Array.isArray(newPolyObj.roofInfo.panels)) {
        newPolyObj.panels = newPolyObj.roofInfo.panels;
      }
    } catch (eRoof) {
      console.warn('[STAMP] Error calculando roofInfo inicial:', eRoof);
    }
  }

  // 2. Snapshot para Undo / Redo
  if (window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Duplicar ' + srcPoly.name + ' como ' + newName);
  }

  // 3. Agregar a la lista de polilíneas
  WP.polylines.push(newPolyObj);
  const newPolyIdx = WP.polylines.length - 1;
  WP.selectedPolyIdx = newPolyIdx;
  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(newPolyIdx);
  if (typeof polygonPoints !== 'undefined') {
    polygonPoints = newPts.map(p => Cesium.Cartesian3.clone(p));
  }
  if (typeof isPolygonDesignConfirmed !== 'undefined') {
    isPolygonDesignConfirmed = true;
  }

  // 4. Clonar obstáculos interiores
  const relObsList = WP.stampState.relObs;
  if (Array.isArray(relObsList) && relObsList.length > 0) {
    if (window.RAundo && typeof window.RAundo.snapObstacles === 'function') {
      window.RAundo.snapObstacles('Clonar obstáculos en ' + newName);
    }
    if (typeof obstacles !== 'undefined' && Array.isArray(obstacles)) {
      relObsList.forEach(({ obs, relPos }) => {
        const newObsCartesian = Cesium.Cartesian3.add(projectedTarget, relPos, new Cesium.Cartesian3());
        const clonedObs = {
          ...JSON.parse(JSON.stringify(obs)),
          id: "obs_" + Date.now() + "-" + (window._obsIdSeq = (window._obsIdSeq || 0) + 1),
          name: (obs.name || 'Obstáculo') + ' (Copia)',
          polyIdx: newPolyIdx,
          planeIdx: newPolyObj.planeIdx,
          cartesian: newObsCartesian
        };
        if (WP.planes && WP.planes[newPolyObj.planeIdx]) {
          const pl = WP.planes[newPolyObj.planeIdx];
          const relObs = Cesium.Cartesian3.subtract(newObsCartesian, pl.origin, new Cesium.Cartesian3());
          clonedObs.u = Cesium.Cartesian3.dot(relObs, pl.uVec);
          clonedObs.v = Cesium.Cartesian3.dot(relObs, pl.vVec);
        }
        obstacles.push(clonedObs);
      });
      if (typeof render3DObstaclesInCesium === 'function') {
        render3DObstaclesInCesium();
      }
    }
  }

  // 5. Limpiar entidades de previsualización y restaurar cursor
  wpCancelStampPolyline(true);

  // 6. Renderizar y calcular el nuevo layout incrementalmente
  wpRenderAllPolylines();
  wpUpdateUI();

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Nuevo faldón duplicado: ' + newName);
  }
  if (typeof recalculateLayoutAndObstacles === 'function') {
    recalculateLayoutAndObstacles(newPolyIdx);
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels(true, newPolyIdx);
  }
  if (typeof recalculateSolarYield === 'function') {
    recalculateSolarYield(true);
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') {
    wpUpdateLayoutFastMetrics();
  }
  if (typeof wpPopulateFaldonCard === 'function') {
    wpPopulateFaldonCard();
  }
  if (typeof wpUpdateStep3UI === 'function') {
    wpUpdateStep3UI();
  }

  if (typeof ProjectHierarchy !== 'undefined' && ProjectHierarchy.notify) {
    ProjectHierarchy.notify('polyline_added', { polyline: newPolyObj, index: newPolyIdx });
  }

  if (typeof showStatus === 'function') {
    showStatus('<i data-lucide="check" class="icon-sm"></i> ' + newName.toUpperCase() + ' ESTAMPADO CON ÉXITO', 3000);
  }
  if (typeof showToast === 'function') {
    showToast('FALDÓN DUPLICADO', newName + ' colocado con su geometría, estructura y obstáculos.', 'success', 3500);
  }

  return true;
}

function wpCancelStampPolyline(isCommit) {
  if (WP.stampState) {
    if (Array.isArray(WP.stampState.previewEntities)) {
      WP.stampState.previewEntities.forEach(ent => {
        try {
          if (typeof viewer !== 'undefined' && viewer && viewer.entities) {
            viewer.entities.remove(ent);
          }
        } catch(e) {}
      });
    }
  }
  WP.stampState = null;
  WP.mode = 'idle';

  if (typeof viewer !== 'undefined' && viewer && viewer.scene) {
    if (viewer.scene.canvas) viewer.scene.canvas.style.cursor = 'default';
    viewer.scene.requestRender();
  }

  if (!isCommit) {
    if (typeof showStatus === 'function') {
      showStatus('DUPLICADO CANCELADO', 1800);
    }
    if (typeof showToast === 'function') {
      showToast('DUPLICADO CANCELADO', 'Modo estampar finalizado.', 'info', 2000);
    }
  }
}


// ── STEPPER 1-2-3 WORKFLOW & CANVAS HUD CONTROLLER ────────────────────────────
// wpCurrentStep: única declaración global en index.html (var wpCurrentStep = 1).
// Aquí solo se lee/escribe; NO redeclarar (un let aquí rompe el bloque inline con SyntaxError).
if (typeof window !== 'undefined' && typeof window.wpCurrentStep === 'undefined') window.wpCurrentStep = 1;

let _wpGoToStepSeq = 0;
async function wpGoToStep(step, force = false) {
  const mySeq = ++_wpGoToStepSeq;

  // 1.1 Bloqueo de pasos no desbloqueados por falta de prerrequisitos
  const targetBtn = document.getElementById('wp-step-' + step + '-btn');
  if (!force && targetBtn && targetBtn.classList.contains('disabled')) {
    if (typeof showToast === 'function') {
      showToast('PASO BLOQUEADO', targetBtn.title || 'Completa los pasos previos requeridos', 'warning', 2500);
    }
    return;
  }

  // 1. Validar y abrir transición en el Orquestador (emitirá step_changed al finalizar UI/async)
  let _orchTx = null;
  if (typeof window.WorkflowOrchestrator !== 'undefined') {
    if (typeof window.WorkflowOrchestrator.beginStepTransition === 'function') {
      _orchTx = window.WorkflowOrchestrator.beginStepTransition(step, force);
      if (!_orchTx || !_orchTx.allowed) return;
    } else if (!window.WorkflowOrchestrator.goToStep(step, force)) {
      return;
    }
  }

  // Asegurar que la pestaña contenedora principal #pane-geometria y .only-draw estén visibles
  const paneGeo = document.getElementById('pane-geometria');
  if (paneGeo && !paneGeo.classList.contains('active')) {
    paneGeo.classList.add('active');
    paneGeo.style.display = '';
  }
  const onlyDraw = paneGeo ? paneGeo.querySelector('.only-draw') : null;
  if (onlyDraw && onlyDraw.style.display === 'none') {
    onlyDraw.style.display = 'flex';
  }

  wpCurrentStep = step;
  if (typeof window !== 'undefined') window.wpCurrentStep = step;

  // 1.2 Limpieza y desacoplo de ingeniería eléctrica en fases 1, 2 y 3 (Cubierta limpia y cero carga CPU)
  if (step < 4) {
    if (typeof RACableEngine !== 'undefined' && typeof RACableEngine.clearAllCables === 'function') {
      RACableEngine.clearAllCables();
    }
    if (typeof setElectricalEquipmentVisibility === 'function') {
      setElectricalEquipmentVisibility(false);
    }
    if (window.simulatedStringsPolylineCollection && typeof viewer !== 'undefined' && viewer && viewer.scene && viewer.scene.primitives) {
      try { viewer.scene.primitives.remove(window.simulatedStringsPolylineCollection); } catch(eW) {}
      window.simulatedStringsPolylineCollection = null;
    }
  } else {
    if (typeof setElectricalEquipmentVisibility === 'function') {
      setElectricalEquipmentVisibility(true);
    }
  }

  // 1.2b Limpieza de geometría auxiliar de planos de trabajo fuera del Paso 1
  if (step > 1) {
    if (typeof wpClearAllPlaneGizmos === 'function') {
      wpClearAllPlaneGizmos();
    }
  } else if (step === 1) {
    if (typeof wpRenderActivePlaneGizmo === 'function') {
      wpRenderActivePlaneGizmo();
    }
  }

  // 1.3 Apagado seguro de herramientas interactivas al cambiar de paso
  if (typeof window.RAMeasureTool !== 'undefined' && typeof window.RAMeasureTool.deactivate === 'function') {
    window.RAMeasureTool.deactivate();
  }
  if (typeof wpCancelCurrentMode === 'function') {
    wpCancelCurrentMode();
  }
  if (typeof cancelObstaclePlacement === 'function') {
    cancelObstaclePlacement();
  }
  if (typeof wpCancelCableRouting === 'function') {
    wpCancelCableRouting();
  }
  if (typeof selectObstacle === 'function') {
    selectObstacle(null);
  }
  if (typeof selectBuilding === 'function') {
    selectBuilding(null);
  }
  if (typeof selectElectricalObject === 'function') {
    selectElectricalObject(null);
  }

  // 2. Conmutar botones activos del Stepper (1..5)
  for (let i = 1; i <= 5; i++) {
    const b = document.getElementById('wp-step-' + i + '-btn');
    if (b) b.classList.toggle('active', i === step);
  }

  // 3. Ocultar todos los contenedores de paso
  const allStepContainers = [
    'wp-step-2-content', 'wp-step-3-content', 'wp-step-4-content', 'wp-step-5-content',
    'wp-p1-plane-content', 'wp-p1-roof-content', 'wp-p1-obs-content'
  ];
  allStepContainers.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  // 5. Mapeo Canónico Virtual a los 5 Pasos Canónicos (Flujo v3.0):
  
  // [MOVER TARJETAS DE FALDONES ENTRE PASOS 1 Y 2]
  

  if (step === 1) {
    // <i data-lucide=\"home\" class=\"icon-sm\"></i> PASO 1: EMPLAZAMIENTO (Plano + Cubierta/Faldones + Obstáculos)
    const c1 = document.getElementById('wp-p1-plane-content');
    const c2 = document.getElementById('wp-p1-roof-content');
    const c3 = document.getElementById('wp-p1-obs-content');
    if (c1) c1.style.display = 'flex';
    if (c2) c2.style.display = 'flex';
    if (c3) c3.style.display = 'flex';
    if (typeof wpToggleEmplacementSection === 'function') {
      const hasPlanes = (typeof WP !== 'undefined' && WP.planes && WP.planes.length > 0);
      wpToggleEmplacementSection(hasPlanes ? 'roof' : 'plane', true);
    }
    // NOTA: NO se destruye el equipo eléctrico colocado al visitar el Paso 1.
    // Antes wpClearInverterAndCables() borraba inversor/contador/cuadro DC y tiradas
    // cada vez que se volvia a Emplazamiento (perdida del gemelo digital).
    if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  } else if (step === 2) {
    // <i data-lucide=\"sun\" class=\"icon-sm\"></i> PASO 2: CAMPO SOLAR
    if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
    // (Arrays 3D, Inclinación, Azimut, Módulos FV)
    const c2 = document.getElementById('wp-step-2-content');
    if (c2) c2.style.display = 'flex';
    if (typeof WP !== 'undefined' && WP && WP.polylines && WP.polylines.length > 0) {
      const activeIdx = (WP.selectedPolyIdx >= 0 && WP.selectedPolyIdx < WP.polylines.length) ? WP.selectedPolyIdx : 0;
      if (WP.polylines[activeIdx] && WP.polylines[activeIdx].points && WP.polylines[activeIdx].points.length >= 3) {
        polygonPoints = WP.polylines[activeIdx].points.map(p => Cesium.Cartesian3.clone(p));
      }
    }
    if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
      roofPanelsCache.sig = '';
      roofPanelsCache.data = null;
    }
    if (typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
    // NOTA: isPolygonDesignConfirmed NO se fuerza aquí. Lo activa step5RegenerateLayout /
    // wpFastRenderSimulatedPanels cuando el layout se genera de verdad (evita desbloquear
    // pasos 3-5 con 0 paneles).
    // Await del pipeline asíncrono: solo regenerar desde cero si no hay paneles aún en memoria
    const hasExistingPanels = (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.some(p => p && !p.deleted)) ||
                              (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.some(p => p && ((p.panels && p.panels.length > 0) || (p.roofInfo && p.roofInfo.panels && p.roofInfo.panels.length > 0))));
    if (!hasExistingPanels && typeof step5RegenerateLayout === 'function') {
      await step5RegenerateLayout();
    } else if (typeof wpFastRenderSimulatedPanels === 'function') {
      await wpFastRenderSimulatedPanels();
    }
    if (mySeq !== _wpGoToStepSeq) return;
    if (typeof wpRenderMonthlyProductionChart === 'function') {
      wpRenderMonthlyProductionChart();
    }
  } else if (step === 3) {
    // <i data-lucide="cloud-sun" class="icon-sm"></i> PASO 3: ANÁLISIS SOLAR (Factura, Demanda, Heatmap Sombras)
    const c3 = document.getElementById('wp-step-3-content');
    if (c3) c3.style.display = 'flex';
    // [LAZY EVALUATION] Disparar física solar y producción de ingeniería al ingresar al Paso 3
    if (typeof recalculateSolarYield === 'function') {
      try { recalculateSolarYield(true); } catch(eY) { console.warn('[LazyEvaluation] Error recalculando rendimiento solar:', eY); }
    }
    // Sincronizar visualmente el criterio técnico sin disparar eventos de recálculo ni invalidación
    if (window.solarProjectConfig && window.solarProjectConfig.selectedObjective) {
      const activeObj = window.solarProjectConfig.selectedObjective;
      const radios = document.getElementsByName('project_objective');
      for (let r of radios) {
        r.checked = (r.value === activeObj);
      }
    }
    if (typeof wpUpdateStep3DirtyAlert === 'function') wpUpdateStep3DirtyAlert();
    if (typeof wpPopulateStep3BillFromSSOT === 'function') wpPopulateStep3BillFromSSOT();
    if (typeof wpUpdateCommercialPathsUI === 'function') wpUpdateCommercialPathsUI();
    if (typeof wpUpdateShadedCleanupUI === 'function') wpUpdateShadedCleanupUI();
  } else if (step === 4) {
    // PASO 4: INGENIERÍA ELÉCTRICA (Inversor, Batería, Strings, Cableado)
    // [AUD-2026 · H7] Cada refrescador va encapsulado: un fallo no bloquea al resto.
    const _safe4 = function (fn) {
      try { fn(); } catch (eS4) {
        console.warn('[Step4-refresh]', eS4 && eS4.message);
        if (typeof window !== 'undefined' && window.RA_ErrorHandler) { window.RA_ErrorHandler.handle(eS4, 'step4-refresh'); }
      }
    };
    const c4 = document.getElementById('wp-step-4-content');
    if (c4) c4.style.display = 'flex';
    if (typeof window !== 'undefined' && window.solarSimState && window.solarSimState.solarYieldDirty && typeof recalculateSolarYield === 'function') {
      _safe4(function () { recalculateSolarYield(true); });
    }
    // Auto-Ingeniería Fotovoltaica Zero-Click: selecciona la electrónica óptima según sombras, orientaciones y potencia
    if (typeof wpAutoSelectOptimalEngineering === 'function') {
      _safe4(function () { wpAutoSelectOptimalEngineering(false); });
    }
    if (typeof populateStep3EquipmentSelectors === 'function') _safe4(populateStep3EquipmentSelectors);
    if (typeof step3UpdateHardwareSelection === 'function') _safe4(step3UpdateHardwareSelection);
    if (typeof wpComputeAutoSizing === 'function') _safe4(wpComputeAutoSizing);
    // [DESPERTAR DE INGENIERÍA]: Al entrar en Paso 4, renderizar latiguillos de string y etiquetas MPPT
    if (typeof wpFastRenderSimulatedPanels === 'function') {
      try { await wpFastRenderSimulatedPanels(true); }
      catch (eS4a) { console.warn('[Step4-refresh]', eS4a && eS4a.message); }
      if (mySeq !== _wpGoToStepSeq) return;
    }
    if (typeof wpCalculateAndRenderInverterCables === 'function') _safe4(wpCalculateAndRenderInverterCables);
    if (typeof wpUpdateCableRoutesUI === 'function') _safe4(wpUpdateCableRoutesUI);
    if (typeof raRenderLossFields === 'function') _safe4(raRenderLossFields);
    if (typeof wpUpdateInverterSmartAssistantUI === 'function') _safe4(wpUpdateInverterSmartAssistantUI);
    if (typeof wpUpdateMeterPlacementGuideUI === 'function') _safe4(wpUpdateMeterPlacementGuideUI);
    if (typeof wpRenderStep4RoofScopeUI === 'function') _safe4(wpRenderStep4RoofScopeUI);
    if (window.RAWindUI && typeof window.RAWindUI.renderStep4Panel === 'function') {
      _safe4(() => window.RAWindUI.renderStep4Panel());
    }
  } else if (step === 5) {
    // <i data-lucide=\"file-text\" class=\"icon-sm\"></i> PASO 5: ENTREGA, PRESUPUESTO & MEMORIA PDF
    const c5 = document.getElementById('wp-step-5-content');
    if (c5) c5.style.display = 'flex';
    if (typeof window !== 'undefined' && window.solarSimState && window.solarSimState.solarYieldDirty && typeof recalculateSolarYield === 'function') {
      try { recalculateSolarYield(true); } catch(eY) { console.warn('[LazyEvaluation] Error recalculando rendimiento solar:', eY); }
    }
    if (typeof wpCalculateAndRenderInverterCables === 'function') {
      wpCalculateAndRenderInverterCables();
    }
    const sumContainer = document.getElementById('step5-executive-summary-container');
    if (sumContainer && typeof EngineeringExplainer !== 'undefined' && typeof EngineeringExplainer.generateExecutiveSummaryHTML === 'function') {
      const pCalcs = (typeof getProjectCalcs === 'function') ? getProjectCalcs() : {};
      sumContainer.innerHTML = EngineeringExplainer.generateExecutiveSummaryHTML(pCalcs);
    }
    if (typeof wpRenderMonthlyProductionChart === 'function') {
      wpRenderMonthlyProductionChart();
    }
    if (typeof wpUpdateStep5PricingBadge === 'function') {
      wpUpdateStep5PricingBadge();
    }
    if (typeof window !== 'undefined' && window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.updateStep5IndicatorUI === 'function') {
      window.RAProposalStyleStudio.updateStep5IndicatorUI();
    }
  }

  if (typeof wpUpdateControlsAvailability === 'function') {
    wpUpdateControlsAvailability();
  }
  if (_orchTx && typeof window.WorkflowOrchestrator !== 'undefined' && typeof window.WorkflowOrchestrator.completeStepTransition === 'function') {
    window.WorkflowOrchestrator.completeStepTransition(_orchTx.previousStep, _orchTx.step);
  }

  // Renderizar iconos SVG de Lucide en todos los pasos
  if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }

  const currentViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
  const currentScene = currentViewer ? currentViewer.scene : null;
  if (currentScene && typeof currentScene.requestRender === 'function') {
    currentScene.requestRender();
  }
}
window.wpGoToStep = wpGoToStep;

function wpToggleEmplacementSection(section, forceOpen) {
  const sections = ['plane', 'roof', 'obs'];
  const targetBody = document.getElementById('wp-subdock-body-' + section);
  const isCurrentlyOpen = targetBody && targetBody.style.display !== 'none';
  const shouldOpenTarget = forceOpen ? true : !isCurrentlyOpen;

  sections.forEach(sec => {
    const hdr = document.getElementById('wp-subdock-hdr-' + sec);
    const body = document.getElementById('wp-subdock-body-' + sec);
    const chev = document.getElementById('wp-subdock-chev-' + sec);
    const shouldOpen = (sec === section) ? shouldOpenTarget : false;

    if (body) {
      body.style.display = shouldOpen ? 'flex' : 'none';
    }
    if (hdr) {
      hdr.classList.toggle('active', shouldOpen);
    }
    if (chev) {
      chev.textContent = shouldOpen ? '▼' : '▶';
    }
  });
}
window.wpToggleEmplacementSection = wpToggleEmplacementSection;

function wpContinueToCubierta() {
  const c2 = document.getElementById('wp-p1-roof-content');
  const c3 = document.getElementById('wp-p1-obs-content');
  if (c2) c2.style.display = 'flex';
  if (c3) c3.style.display = 'flex';
  if (typeof wpToggleEmplacementSection === 'function') {
    wpToggleEmplacementSection('roof', true);
  }
  const brushPanel = document.getElementById('ra-brush-panel') || document.getElementById('btn-draw-polyline');
  if (brushPanel) {
    brushPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (typeof wpRestoreCameraNavigation === 'function') {
    wpRestoreCameraNavigation();
  }
}
window.wpContinueToCubierta = wpContinueToCubierta;

function wpContinueToObstacles() {
  const c3 = document.getElementById('wp-p1-obs-content');
  if (c3) c3.style.display = 'flex';
  if (typeof wpToggleEmplacementSection === 'function') {
    wpToggleEmplacementSection('obs', true);
  }
  const obsHdr = document.getElementById('wp-subdock-hdr-obs');
  if (obsHdr) {
    obsHdr.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
window.wpContinueToObstacles = wpContinueToObstacles;

/**
 * wpUpdateLayoutFastMetrics: Actualización ultraligera O(1) de métricas de campo solar (Pasos 1 y 2).
 * Cero cálculo de física solar pesada (Spencer, Hay-Davies, Perez, pérdidas térmicas ni amortizaciones).
 * Actualiza inmediatamente número de paneles, kWp teóricos y badges de la UI sin bloquear el hilo principal.
 */
function wpUpdateLayoutFastMetrics() {
  if (typeof window !== 'undefined') {
    if (!window.solarSimState) window.solarSimState = {};
    window.solarSimState.solarYieldDirty = true;
  }

  // 1. Sincronizar UI de faldones y badges de Paso 2
  if (typeof wpUpdateStep3UI === 'function') {
    wpUpdateStep3UI();
  }

  // 2. Si hay tarjeta de faldón seleccionada, refrescar conteo y kWp
  if (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.selectedPolyIdx >= 0 && WP.polylines[WP.selectedPolyIdx]) {
    const poly = WP.polylines[WP.selectedPolyIdx];
    const cardModLbl = document.getElementById('faldon-card-stats');
    if (cardModLbl && poly && poly.roofInfo && Array.isArray(poly.roofInfo.panels)) {
      if (poly.panelsDisabled === true) {
        cardModLbl.innerHTML = '<span style="color:#ef4444;font-weight:700;">DESACTIVADO</span> <span style="font-size: 10px;color:var(--text-muted);margin-left:4px;">· 0 kWp</span>';
      } else {
        const c = poly.roofInfo.panels.filter(x => !x.deleted && !x.disabled).length;
        const kw = (c * wpGetPolyWp(poly) / 1000).toFixed(2);
        cardModLbl.innerHTML = c + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kw + ' kWp</span>';
      }
    }
  }

  // 3. Sincronizar indicadores globales de potencia teórica en DOM
  const polys = (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines)) ? WP.polylines : [];
  let totalCount = 0;
  let totalWp = 0;
  polys.forEach(p => {
    if (p.panelsDisabled === true) return;
    const cnt = (p.roofInfo && Array.isArray(p.roofInfo.panels)) ? p.roofInfo.panels.filter(x => !x.deleted && !x.disabled).length : 0;
    totalCount += cnt;
    totalWp += cnt * wpGetPolyWp(p);
  });
  const hasPolys = polys.length > 0;
  if (!hasPolys && totalCount === 0 && typeof window.allRenderedPanels !== 'undefined' && Array.isArray(window.allRenderedPanels)) {
    const activePanels = window.allRenderedPanels.filter(p => p && !p.deleted && !p.disabled);
    totalCount = activePanels.length;
    const defWp = (typeof panelConfig !== 'undefined' && panelConfig && panelConfig.potencia) ? panelConfig.potencia : 450;
    totalWp = totalCount * defWp;
  }
  const kwpVal = (totalWp / 1000).toFixed(2);

  const elP2Kwp = document.getElementById('p2-summary-kwp');
  const elP2Count = document.getElementById('p2-summary-count');
  if (elP2Kwp) elP2Kwp.textContent = kwpVal + ' kWp';
  if (elP2Count) elP2Count.textContent = totalCount;

  const elStatPanels = document.getElementById('stat-total-panels');
  const elStatPower = document.getElementById('stat-total-power');
  if (elStatPanels) elStatPanels.textContent = totalCount;
  if (elStatPower) elStatPower.textContent = kwpVal + ' kWp';

  if (typeof window !== 'undefined' && window.RA) {
    if (!window.RA.solarStats) window.RA.solarStats = {};
    window.RA.solarStats.numPanels = totalCount;
    window.RA.solarStats.peakPowerKW = parseFloat(kwpVal);
    if (totalCount === 0) {
      window.RA.solarStats.annualYieldKWh = 0;
      window.RA.solarStats.annualGrossKWh = 0;
      window.RA.solarStats.annualShadowLossKWh = 0;
      window.RA.solarStats.annualSystemLossKWh = 0;
      window.RA.solarStats.annualKWh = 0;
      window.RA.solarStats.theoreticalAnnualKWh = 0;
    }
  }
  if (typeof raUpdateEnergyHUD === 'function') {
    raUpdateEnergyHUD();
  }

  // 4. Producción estimada. [AUD-2026 · Lazy Evaluation] En Pasos 1-2 NO se ejecuta la
  // física pesada: solo se marca el estado como sucio y se difiere a la entrada al Paso 3.
  // En Paso ≥3 se mantiene el refresco vivo (comportamiento previo).
  if (typeof window !== 'undefined') {
    if (!window.solarSimState) window.solarSimState = {};
    window.solarSimState.solarYieldDirty = true;
  }
  const _fastMetricsStep = (typeof wpCurrentStep !== 'undefined')
    ? wpCurrentStep
    : ((typeof window !== 'undefined' && typeof window.wpCurrentStep !== 'undefined') ? window.wpCurrentStep : 1);
  if (_fastMetricsStep >= 3 && typeof recalculateSolarYield === 'function') {
    if (_fastMetricsStep >= 3) {
      recalculateSolarYield(true);
    } else {
      const nowYieldTs = Date.now();
      if (!wpUpdateLayoutFastMetrics._lastYieldTs || (nowYieldTs - wpUpdateLayoutFastMetrics._lastYieldTs > 120)) {
        wpUpdateLayoutFastMetrics._lastYieldTs = nowYieldTs;
        recalculateSolarYield(true);
      } else {
        clearTimeout(wpUpdateLayoutFastMetrics._yieldTimer);
        wpUpdateLayoutFastMetrics._yieldTimer = setTimeout(() => {
          wpUpdateLayoutFastMetrics._lastYieldTs = Date.now();
          if (typeof recalculateSolarYield === 'function') recalculateSolarYield(true);
          if (typeof wpUpdateLiveSweetSpotTelemetry === 'function') {
            wpUpdateLiveSweetSpotTelemetry(typeof WP !== 'undefined' ? WP.selectedPolyIdx : 0);
          }
        }, 130);
      }
    }
  }
  if (typeof wpUpdateLiveSweetSpotTelemetry === 'function') {
    wpUpdateLiveSweetSpotTelemetry(WP && WP.selectedPolyIdx);
  }
  if (typeof wpUpdateStep2SafetyAdvisory === 'function') {
    wpUpdateStep2SafetyAdvisory(WP && WP.selectedPolyIdx);
  }

  // 5. Actualizar HUD de estado de forma ligera si está disponible
  if (typeof RAProjectStatusHUD !== 'undefined' && RAProjectStatusHUD && typeof RAProjectStatusHUD.update === 'function') {
    if (!wpUpdateLayoutFastMetrics._lastHudTime || (Date.now() - wpUpdateLayoutFastMetrics._lastHudTime > 120)) {
      wpUpdateLayoutFastMetrics._lastHudTime = Date.now();
      RAProjectStatusHUD.update();
    }
  }
}
window.wpUpdateLayoutFastMetrics = wpUpdateLayoutFastMetrics;

function wpToggleEdgeSetback(polyIdx, checked) {
  const idx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : (typeof WP !== 'undefined' && WP.selectedPolyIdx >= 0 ? WP.selectedPolyIdx : 0);
  if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines[idx]) {
    WP.polylines[idx].applyEdgeSetback = !!checked;
    delete WP.polylines[idx].setback;
    delete WP.polylines[idx]._calcSig;
  }
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = '';
  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles();
  if (typeof wpUpdateStep2SafetyAdvisory === 'function') wpUpdateStep2SafetyAdvisory(idx);
}
window.wpToggleEdgeSetback = wpToggleEdgeSetback;

function wpApplySafetySetback(polyIdx, val) {
  const idx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : (typeof WP !== 'undefined' && WP.selectedPolyIdx >= 0 ? WP.selectedPolyIdx : 0);
  const inp = document.getElementById('cfg-obstacle-setback');
  if (inp) inp.value = Number(val).toFixed(2);
  const edgeChk = document.getElementById('cfg-apply-edge-setback');
  if (edgeChk) edgeChk.checked = true;
  if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines[idx]) {
    WP.polylines[idx].applyEdgeSetback = true;
    delete WP.polylines[idx].setback;
    delete WP.polylines[idx]._calcSig;
  }
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = '';
  if (typeof recalculateLayoutAndObstacles === 'function') recalculateLayoutAndObstacles();
  if (typeof wpUpdateStep2SafetyAdvisory === 'function') wpUpdateStep2SafetyAdvisory(idx);
}
window.wpApplySafetySetback = wpApplySafetySetback;

function wpApplySafetyWalkway(polyIdx) {
  if (typeof wpSetPolyWalkwayConfig === 'function') {
    wpSetPolyWalkwayConfig(polyIdx, 0.8, 15);
  }
  const wSel = document.getElementById('faldon-walkway-width-sel');
  if (wSel) wSel.value = '0.8';
  if (typeof wpUpdateStep2SafetyAdvisory === 'function') wpUpdateStep2SafetyAdvisory(polyIdx);
}
window.wpApplySafetyWalkway = wpApplySafetyWalkway;

function wpUpdateStep2SafetyAdvisory(polyIdx) {
  const box = document.getElementById('step2-safety-advisory-box');
  if (!box) return;
  const idx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : (typeof WP !== 'undefined' ? WP.selectedPolyIdx : -1);
  const poly = (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && idx >= 0) ? WP.polylines[idx] : null;
  if (!poly || !poly.points || poly.points.length < 3) {
    box.style.display = 'none';
    return;
  }

  const setbackInp = document.getElementById('cfg-obstacle-setback');
  const setback = (typeof poly.setback === 'number')
    ? poly.setback
    : (setbackInp ? (parseFloat(setbackInp.value) || 0.5) : 0.5);
  const panelCount = (poly.roofInfo && Array.isArray(poly.roofInfo.panels))
    ? poly.roofInfo.panels.filter(p => p && !p.deleted).length
    : 0;
  const hasAisle = (Number(poly.walkwayWidth) >= 0.8 && Number(poly.walkwayInterval) > 0);

  const items = [];
  if (setback < 0.5) {
    items.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
        '<span>⚠️ <b>Retranqueo &lt; 0,50 m:</b> zona de máxima succión de viento (CTE DB-SE-AE) y riesgo de caída en borde.</span>' +
        '<button type="button" onclick="wpApplySafetySetback(' + idx + ', 0.50)" class="doc-mini-btn" style="flex-shrink:0;padding:1px 6px;font-size:9px;color:#fbbf24;border-color:rgba(245,158,11,0.45);">Aplicar 0,50 m</button>' +
      '</div>'
    );
  } else if (setback < 1.0) {
    items.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
        '<span>ℹ️ <b>Perímetro preventivo:</b> sin barandilla definitiva, RD 486/1997 recomienda ≥ 1,00 m al borde.</span>' +
        '<button type="button" onclick="wpApplySafetySetback(' + idx + ', 1.00)" class="doc-mini-btn" style="flex-shrink:0;padding:1px 6px;font-size:9px;color:#fbbf24;border-color:rgba(245,158,11,0.45);">Aplicar 1,00 m</button>' +
      '</div>'
    );
  }

  if (panelCount >= 16 && !hasAisle) {
    items.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;' + (items.length ? 'margin-top:4px;padding-top:4px;border-top:1px dashed rgba(245,158,11,0.28);' : '') + '">' +
        '<span>ℹ️ <b>Pasillo de mantenimiento:</b> campo de ' + panelCount + ' placas sin pasillo de 0,80 m (RD 486/1997).</span>' +
        '<button type="button" onclick="wpApplySafetyWalkway(' + idx + ')" class="doc-mini-btn" style="flex-shrink:0;padding:1px 6px;font-size:9px;color:#fbbf24;border-color:rgba(245,158,11,0.45);">Activar 0,80 m</button>' +
      '</div>'
    );
  }

  if (typeof wpRenderSafetyMargin3D === 'function') {
    wpRenderSafetyMargin3D(idx);
  }

  if (items.length === 0) {
    box.style.display = 'none';
    return;
  }
  box.innerHTML = items.join('');
  box.style.display = 'block';
}
window.wpUpdateStep2SafetyAdvisory = wpUpdateStep2SafetyAdvisory;

function wpRenderSafetyMargin3D(polyIdx) {
  if (typeof viewer === 'undefined' || !viewer || !viewer.entities) return;
  if (typeof WP === 'undefined' || !WP.ents) return;
  if (WP.ents.safetyMargin) {
    try { viewer.entities.remove(WP.ents.safetyMargin); } catch (_) {}
    WP.ents.safetyMargin = null;
  }

  if (window.RACapture && window.RACapture.active) return;
  const curStep = (typeof wpCurrentStep !== 'undefined')
    ? wpCurrentStep
    : ((typeof window !== 'undefined' && typeof window.wpCurrentStep !== 'undefined') ? window.wpCurrentStep : 1);
  if (curStep > 2) return;

  const poly = (Array.isArray(WP.polylines) && polyIdx >= 0) ? WP.polylines[polyIdx] : null;
  if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) return;

  const setbackInp = document.getElementById('cfg-obstacle-setback');
  const setback = (typeof poly.setback === 'number')
    ? poly.setback
    : (setbackInp ? (parseFloat(setbackInp.value) || 0.5) : 0.5);
  if (!(setback > 0.05)) return;

  // Calcular centroide para orientar las normales hacia el interior del faldón
  const pts = poly.points;
  const n = pts.length;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += pts[i].x; cy += pts[i].y; cz += pts[i].z; }
  const centroid = new Cesium.Cartesian3(cx / n, cy / n, cz / n);

  // Normal del plano del faldón
  const e1 = Cesium.Cartesian3.subtract(pts[1], pts[0], new Cesium.Cartesian3());
  const e2 = Cesium.Cartesian3.subtract(pts[2], pts[0], new Cesium.Cartesian3());
  const planeNorm = Cesium.Cartesian3.cross(e1, e2, new Cesium.Cartesian3());
  if (Cesium.Cartesian3.magnitudeSquared(planeNorm) < 1e-8) return;
  Cesium.Cartesian3.normalize(planeNorm, planeNorm);

  const innerPts = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const vPrev = Cesium.Cartesian3.subtract(curr, prev, new Cesium.Cartesian3());
    const vNext = Cesium.Cartesian3.subtract(next, curr, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitudeSquared(vPrev) < 1e-8 || Cesium.Cartesian3.magnitudeSquared(vNext) < 1e-8) return;
    Cesium.Cartesian3.normalize(vPrev, vPrev);
    Cesium.Cartesian3.normalize(vNext, vNext);

    let n1 = Cesium.Cartesian3.cross(planeNorm, vPrev, new Cesium.Cartesian3());
    let n2 = Cesium.Cartesian3.cross(planeNorm, vNext, new Cesium.Cartesian3());
    Cesium.Cartesian3.normalize(n1, n1);
    Cesium.Cartesian3.normalize(n2, n2);

    const toCenter = Cesium.Cartesian3.subtract(centroid, curr, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.dot(n1, toCenter) < 0) Cesium.Cartesian3.negate(n1, n1);
    if (Cesium.Cartesian3.dot(n2, toCenter) < 0) Cesium.Cartesian3.negate(n2, n2);

    const bis = Cesium.Cartesian3.add(n1, n2, new Cesium.Cartesian3());
    const bisMag = Cesium.Cartesian3.magnitude(bis);
    if (bisMag < 1e-6) {
      innerPts.push(Cesium.Cartesian3.add(curr, Cesium.Cartesian3.multiplyByScalar(n1, setback, new Cesium.Cartesian3()), new Cesium.Cartesian3()));
    } else {
      Cesium.Cartesian3.normalize(bis, bis);
      const cosHalf = Math.max(0.28, Cesium.Cartesian3.dot(bis, n1));
      const offsetDist = Math.min(setback * 3.5, setback / cosHalf);
      innerPts.push(Cesium.Cartesian3.add(curr, Cesium.Cartesian3.multiplyByScalar(bis, offsetDist, new Cesium.Cartesian3()), new Cesium.Cartesian3()));
    }
  }

  const elevated = (typeof wpElevatePointsForVisuals === 'function')
    ? wpElevatePointsForVisuals(innerPts, poly.planeIdx, 0.13)
    : innerPts;
  const closed = [...elevated, elevated[0]];

  const mat = (typeof Cesium.PolylineDashMaterialProperty === 'function')
    ? new Cesium.PolylineDashMaterialProperty({
        color: Cesium.Color.fromCssColorString('#FBBF24').withAlpha(0.85),
        dashLength: 14.0
      })
    : Cesium.Color.fromCssColorString('#FBBF24').withAlpha(0.85);

  WP.ents.safetyMargin = viewer.entities.add({
    id: 'wp_safety_margin_' + polyIdx,
    polyline: {
      positions: closed,
      width: 2.0,
      material: mat,
      arcType: Cesium.ArcType.NONE
    }
  });
  if (Array.isArray(WP.ents.polys)) {
    WP.ents.polys.push(WP.ents.safetyMargin);
  }
}
window.wpRenderSafetyMargin3D = wpRenderSafetyMargin3D;

function wpUpdateStep3UI() {
  const polys = (WP && WP.polylines) ? WP.polylines : [];

  // ── Métricas globales (badges del Paso 2) ──
  let totalModules = 0, totalWp = 0;
  polys.forEach(p => {
    if (p.panelsDisabled === true) return;
    const pCount = (p.roofInfo && p.roofInfo.panels) ? p.roofInfo.panels.filter(x => !x.deleted && !x.disabled).length : 0;
    totalModules += pCount;
    totalWp += pCount * wpGetPolyWp(p);
  });
  if (polys.length === 0 && totalModules === 0 && typeof simulatedPanelEntities !== 'undefined') {
    totalModules = simulatedPanelEntities.length;
    const _defWp = (typeof panelConfig !== 'undefined' && panelConfig && panelConfig.potencia) ? panelConfig.potencia : 450;
    totalWp = totalModules * _defWp;
  }
  const p3Panels = document.getElementById('p3-stat-panels');
  const p3Kwp = document.getElementById('p3-stat-kwp');
  const p3Strings = document.getElementById('p3-stat-strings');
  if (p3Panels) p3Panels.textContent = totalModules;
  if (p3Kwp) p3Kwp.textContent = (totalWp / 1000).toFixed(2) + ' kWp';

  let _realStringCount = 0;
  if (totalModules > 0 && typeof window !== 'undefined' && window.allRenderedPanels && window.allRenderedPanels.length > 0) {
    _realStringCount = new Set(window.allRenderedPanels.filter(p => p && !p.disabled && !p.deleted && p.stringName).map(p => p.stringName)).size;
  }
  if (p3Strings) p3Strings.textContent = _realStringCount > 0 ? (_realStringCount + (_realStringCount === 1 ? ' String' : ' Strings')) : '—';

  // ── Sincronizar dropdown selector de faldón ──
  const dropdown = document.getElementById('faldon-selector-dropdown');
  if (dropdown) {
    const unselectedOpt = (WP.selectedPolyIdx === -1)
      ? '<option value="-1" disabled selected>— Sin faldón en plano activo —</option>'
      : '';
    dropdown.innerHTML = unselectedOpt + polys.map((poly, idx) => {
      const pName = poly.name || ('Faldón #' + (idx + 1));
      const planeTag = (typeof poly.planeIdx === 'number' && WP.planes && WP.planes[poly.planeIdx])
        ? ' [' + (WP.planes[poly.planeIdx].name || ('Plano #' + (poly.planeIdx + 1))) + ']'
        : '';
      const pArea = (typeof poly.area === 'number') ? poly.area : 0;
      const modCount = (poly.roofInfo && poly.roofInfo.panels) ? poly.roofInfo.panels.length : 0;
      const disabledTag = poly.panelsDisabled === true ? ' [DESACTIVADO · 0 mods]' : (' (' + modCount + ' mods · ' + pArea.toFixed(1) + ' m²)');
      return '<option value="' + idx + '"' + (idx === WP.selectedPolyIdx ? ' selected' : '') + '>' +
        pName + planeTag + disabledTag + '</option>';
    }).join('');
  }
  const countBadge = document.getElementById('faldon-count-badge');
  if (countBadge) countBadge.textContent = polys.length + (polys.length === 1 ? ' FALDÓN' : ' FALDONES');

  // ── Poblar tarjeta única ──
  wpPopulateFaldonCard();
}

// ─────────────────────────────────────────────────────────────────
// wpPopulateFaldonCard: lee SSOT → rellena la tarjeta estática
// Función pura de presentación. No muta WP ni dispara simulaciones.
// ─────────────────────────────────────────────────────────────────
function wpPopulateFaldonCard() {
  var card = document.getElementById('faldon-edit-card');
  var emptyState = document.getElementById('faldon-empty-state');
  var selectorCtr = document.getElementById('faldon-selector-container');
  var polys = (WP && WP.polylines) ? WP.polylines : [];

  // ── Estado vacío ──
  if (polys.length === 0) {
    if (selectorCtr) selectorCtr.style.display = 'none';
    if (card) card.style.display = 'none';
    if (emptyState) {
      emptyState.style.display = 'block';
      emptyState.innerHTML = 'No hay faldones cerrados todavía. Traza una polilínea y ciérrala para crear un faldón.';
    }
    return;
  }
  if (selectorCtr) selectorCtr.style.display = 'block';

  // Si no hay ningún faldón seleccionado (ej. tras clic en zona vacía), NO re-seleccionar automáticamente
  if (WP.selectedPolyIdx < 0 || WP.selectedPolyIdx >= polys.length) {
    if (card) card.style.display = 'none';
    if (emptyState) {
      emptyState.style.display = 'block';
      emptyState.innerHTML = '<i data-lucide="mouse-pointer-click" class="icon-sm"></i> Ningún faldón seleccionado. Haz clic en un faldón del visor 3D o elígelo en el selector.';
      if (window.lucide) lucide.createIcons();
    }
    return;
  }
  if (emptyState) emptyState.style.display = 'none';
  var poly = polys[WP.selectedPolyIdx];
  if (!poly) { if (card) card.style.display = 'none'; return; }
  if (card) card.style.display = 'block';

  // ── Cabecera ──
  var nameEl = document.getElementById('faldon-card-name');
  if (nameEl) nameEl.textContent = poly.name || ('Faldón #' + (WP.selectedPolyIdx + 1));

  var modCount = (poly.roofInfo && poly.roofInfo.panels) ? poly.roofInfo.panels.length : 0;
  var effectiveModId = poly.moduleId || (window.solarProjectConfig && window.solarProjectConfig.selectedModuleId) || '';
  var polyModWp = 450;
  if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
    var foundM = equipmentCatalog.modules.find(function(m) { return m.id === effectiveModId; });
    if (foundM && foundM.wp) polyModWp = foundM.wp;
    else if (typeof panelConfig !== 'undefined' && panelConfig && panelConfig.potencia) polyModWp = panelConfig.potencia;
  } else if (typeof panelConfig !== 'undefined' && panelConfig && panelConfig.potencia) {
    polyModWp = panelConfig.potencia;
  }
  var kwp = (modCount * polyModWp / 1000).toFixed(2);
  var statsEl = document.getElementById('faldon-card-stats');
  if (statsEl) {
    if (poly.panelsDisabled === true) {
      statsEl.innerHTML = '<span style="color:#ef4444;font-weight:700;">DESACTIVADO</span> <span style="font-size: 10px;color:var(--text-muted);margin-left:4px;">· 0 kWp</span>';
    } else {
      statsEl.innerHTML = modCount + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kwp + ' kWp</span>';
    }
  }

  // Actualizar botón inteligente de Restaurar Malla (detecta borrados, giros/movimientos individuales o desplazamientos de rejilla)
  var resetMeshBtn = document.getElementById('faldon-reset-mesh-btn');
  if (resetMeshBtn) {
    var deletedCount = Array.isArray(poly.deletedPanels) ? poly.deletedPanels.length : 0;
    var manualCount = 0;
    if (poly.roofInfo && Array.isArray(poly.roofInfo.panels)) {
      poly.roofInfo.panels.forEach(function(p) {
        if (p && (p.isManual || (p.rawPanel && p.rawPanel.isManual))) manualCount++;
      });
    } else if (Array.isArray(window.allRenderedPanels)) {
      window.allRenderedPanels.forEach(function(p) {
        if (p && p.polyIdx === WP.selectedPolyIdx && (p.isManual || (p.rawPanel && p.rawPanel.isManual))) manualCount++;
      });
    }
    var hasShift = Math.abs(poly.matrixShiftA || 0) > 0.001 || Math.abs(poly.matrixShiftB || 0) > 0.001;
    var totalEdits = deletedCount + manualCount + (hasShift ? 1 : 0);

    if (totalEdits > 0 || poly.panelsDisabled === true) {
      resetMeshBtn.style.background = 'rgba(245,158,11,0.22)';
      resetMeshBtn.style.borderColor = 'var(--amber-400)';
      resetMeshBtn.style.color = '#FBBF24';
      var badgeTxt = (deletedCount + manualCount) > 0 ? ' (' + (deletedCount + manualCount) + ')' : '';
      resetMeshBtn.innerHTML = '<i data-lucide="rotate-ccw" class="icon-sm"></i> RESET MALLA' + badgeTxt;
      resetMeshBtn.title = 'Restaurar distribución original de este faldón (' + deletedCount + ' borradas, ' + manualCount + ' movidas/giradas' + (hasShift ? ', rejilla desplazada' : '') + ')';
    } else {
      resetMeshBtn.style.background = 'rgba(56,189,248,0.12)';
      resetMeshBtn.style.borderColor = 'rgba(56,189,248,0.3)';
      resetMeshBtn.style.color = '#38BDF8';
      resetMeshBtn.innerHTML = '<i data-lucide="rotate-ccw" class="icon-sm"></i> RESET MALLA';
      resetMeshBtn.title = 'Restaurar distribución limpia de paneles en este faldón';
    }
  }

  // ── Selector de módulo FV ──
  var modSelect = document.getElementById('faldon-module-select');
  if (modSelect && typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
    modSelect.innerHTML = equipmentCatalog.modules.map(function(m) {
      return '<option value="' + m.id + '"' + (m.id === effectiveModId ? ' selected' : '') + '>' +
        m.brand + ' ' + m.model + ' (' + m.wp + 'Wp · ' + m.l.toFixed(2) + '×' + m.w.toFixed(2) + 'm)</option>';
    }).join('');
  }

  // ── Selector de estructura ──
  var structSelect = document.getElementById('faldon-structure-select');
  var effStruct = poly.structureType || (poly.estructura && poly.estructura.tipo === 'pergola' ? 'pergola' : 'coplanar_teja');
  if (structSelect) structSelect.value = effStruct;

  // ── Sincronizar checkbox de retranqueo perimetral por faldón ──
  var edgeSetbackChk = document.getElementById('cfg-apply-edge-setback');
  if (edgeSetbackChk) {
    edgeSetbackChk.checked = (typeof poly.applyEdgeSetback === 'boolean')
      ? poly.applyEdgeSetback
      : (typeof poly.setback === 'number' && poly.setback > 0);
  }

  var pergolaRow = document.getElementById('faldon-pergola-row');
  if (pergolaRow) {
    var isPerg = (effStruct === 'pergola' || (poly.estructura && poly.estructura.tipo === 'pergola'));
    pergolaRow.style.display = isPerg ? 'flex' : 'none';
    if (isPerg) {
      var hInput = document.getElementById('faldon-pergola-h');
      if (hInput) hInput.value = (poly.estructura && poly.estructura.clearance) ? poly.estructura.clearance : 1.80;
      var subSel = document.getElementById('faldon-pergola-subtype');
      if (subSel) {
        var rawSub = poly.pergolaSubtype || (poly.estructura && poly.estructura.subtype) || 'continuous';
        subSel.value = (rawSub === 'spaced_rows') ? 'spaced_rows' : 'continuous';
      }
    }
  }

  var ballastRow = document.getElementById('faldon-ballast-row');
  if (ballastRow) {
    var isBallast = (effStruct === 'ballast_blocks' || (poly.estructura && poly.estructura.tipo === 'balasto_bloques'));
    ballastRow.style.display = isBallast ? 'flex' : 'none';
    if (isBallast) {
      var bCountSel = document.getElementById('faldon-ballast-blocks-count');
      if (bCountSel) bCountSel.value = poly.blocksPerPanel || (poly.estructura && poly.estructura.blocksPerPanel) || 2;
    }
  }

  var tiltNum = document.getElementById('faldon-tilt-num');
  if (tiltNum) {
    tiltNum.value = (poly.modTilt !== undefined && poly.modTilt !== null && poly.modTilt !== 'auto') ? poly.modTilt : '';
  }
  var azNum = document.getElementById('faldon-az-num');
  if (azNum) {
    azNum.value = (poly.modAzimuth !== undefined && poly.modAzimuth !== null && poly.modAzimuth !== 'auto' && poly.modAzimuth !== '') ? poly.modAzimuth : '';
  }

  var structMfgSelect = document.getElementById('faldon-structure-mfg-select');
  if (structMfgSelect) {
    var effectiveMfg = poly.structureManufacturer || (window.RAStructureCatalog ? window.RAStructureCatalog.getActiveManufacturer(WP.selectedPolyIdx) : 'sunfer');
    structMfgSelect.value = effectiveMfg;
  }

  // ── Disposición solar (arrangement) ──
  var tilt = poly.modTilt || 'auto';
  var az = (poly.modAzimuth !== undefined) ? poly.modAzimuth : 'auto';
  var arrMode = poly.arrangementMode || ((tilt === 'auto' || tilt === undefined) ? 'coplanar' : ((tilt === 32 || tilt === 'optimal') ? 'solar_optimal' : 'custom'));

  var arrButtons = {
    coplanar:      { el: document.getElementById('faldon-arr-coplanar'),  border: 'var(--emerald-400)', color: 'var(--emerald-400)', bg: 'rgba(16,185,129,0.2)' },
    solar_optimal: { el: document.getElementById('faldon-arr-optimal'),   border: 'var(--amber-400)',   color: 'var(--amber-400)',   bg: 'rgba(245,158,11,0.25)' },
    custom:        { el: document.getElementById('faldon-arr-custom'),    border: 'var(--sky-400)',     color: 'var(--sky-400)',     bg: 'rgba(56,189,248,0.2)' }
  };
  Object.keys(arrButtons).forEach(function(key) {
    var cfg = arrButtons[key];
    if (!cfg.el) return;
    var isActive = (key === arrMode);
    cfg.el.style.borderColor = isActive ? cfg.border : '';
    cfg.el.style.color       = isActive ? cfg.color  : '';
    cfg.el.style.background  = isActive ? cfg.bg     : '';
  });

  var legendEl = document.getElementById('faldon-arr-legend');
  function wpGetOptimalTiltForPoly(polyObj) {
    var latDeg = null;
    if (polyObj && polyObj.roofInfo && typeof polyObj.roofInfo.latDeg === 'number' && Number.isFinite(polyObj.roofInfo.latDeg)) {
      latDeg = polyObj.roofInfo.latDeg;
    } else if (polyObj && Array.isArray(polyObj.points) && polyObj.points[0] && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
      try {
        var c = Cesium.Cartographic.fromCartesian(polyObj.points[0]);
        if (c && Number.isFinite(c.latitude)) latDeg = Cesium.Math.toDegrees(c.latitude);
      } catch (_) {}
    }
    if (latDeg === null && typeof window.solarProjectConfig !== 'undefined' && window.solarProjectConfig && typeof window.solarProjectConfig.latitude === 'number') {
      latDeg = window.solarProjectConfig.latitude;
    }
    if (latDeg === null || !Number.isFinite(latDeg)) latDeg = 40.4168;
    // Regla estándar PVGIS/IDAE para máxima generación anual en latitud real (ej. Barcelona 41.4° -> 37°)
    return Math.min(45, Math.max(15, Math.round(Math.abs(latDeg) - 4.5)));
  }

  var optTiltDisplay = wpGetOptimalTiltForPoly(poly);
  if (legendEl) {
    var leftTxt = arrMode === 'coplanar'
      ? '<i data-lucide="home" class="icon-sm"></i> Paralelo a faldón · Paso 0.04m'
      : (arrMode === 'solar_optimal'
          ? '<i data-lucide="sun" class="icon-sm"></i> Óptima: ' + optTiltDisplay + '° · Sur (180°)'
          : '<i data-lucide="settings" class="icon-sm"></i> Ajuste personalizado manual');
    var isAntiShadow = (arrMode === 'solar_optimal' || (tilt !== 'auto' && Number(tilt) > 0));
    var rightTxt = isAntiShadow ? '<i data-lucide="check-circle" class="icon-sm"></i> Anti-sombra OK' : 'Coplanar';
    var rightColor = isAntiShadow ? '#34D399' : '#94A3B8';
    legendEl.innerHTML = '<span>' + leftTxt + '</span><span style="color:' + rightColor + ';font-weight:bold;">' + rightTxt + '</span>';
  }

  // ── Alineación con Plano CAD vs Aristas ──
  var alignBtn = document.getElementById("faldon-align-plane-btn");
  if (alignBtn) {
    var isAlignPlane = (poly.alignToPlane !== false);
    if (isAlignPlane) {
      alignBtn.textContent = "🔒 PLANO CAD (P1→P2)";
      alignBtn.style.color = "#38BDF8";
      alignBtn.style.borderColor = "rgba(56,189,248,0.35)";
      alignBtn.style.background = "rgba(56,189,248,0.15)";
      alignBtn.title = "Rejilla acoplada estrictamente al eje P1->P2 del Plano de Trabajo (clic para cambiar a auto-aristas)";
    } else {
      alignBtn.textContent = (poly.arrangementMode === 'custom') ? "📐 AJUSTE LIBRE (MANUAL)" : "📐 AUTO-ARISTAS";
      alignBtn.style.color = "#F59E0B";
      alignBtn.style.borderColor = "rgba(245,158,11,0.35)";
      alignBtn.style.background = "rgba(245,158,11,0.15)";
      alignBtn.title = (poly.arrangementMode === 'custom') ? "Orientación manual libre (clic para volver a fijar a Plano CAD)" : "Rejilla optimizada según la arista más favorable del faldón (clic para fijar a Plano CAD)";
    }
  }

  // ── Orientación y Comparador Vertical vs Horizontal ──
  var orient = poly.orientationPref || (typeof userPanelOrientationPref !== 'undefined' ? userPanelOrientationPref : 'portrait');
  var comp = (typeof wpGetFaldonOrientationComparison === 'function') ? wpGetFaldonOrientationComparison(poly) : null;

  var pLbl = document.getElementById('faldon-orient-portrait-lbl');
  var lLbl = document.getElementById('faldon-orient-landscape-lbl');
  var hLbl = document.getElementById('faldon-orient-hybrid-lbl');
  var recBadge = document.getElementById('faldon-orient-recommend-badge');

  if (comp) {
    if (pLbl) pLbl.textContent = comp.portrait.count + ' mods · ' + comp.portrait.kwp + ' kWp';
    if (lLbl) lLbl.textContent = comp.landscape.count + ' mods · ' + comp.landscape.kwp + ' kWp';
    if (hLbl && comp.hybrid) hLbl.textContent = comp.hybrid.count + ' mods · ' + comp.hybrid.kwp + ' kWp';
    if (recBadge) {
      if (comp.recommended === 'hybrid') {
        var extraH = comp.hybrid.count - Math.max(comp.portrait.count, comp.landscape.count);
        recBadge.textContent = '💡 Híbrido Mixto gana: +' + extraH + ' mods (' + comp.hybrid.kwp + ' kWp)';
        recBadge.style.color = '#C084FC';
        recBadge.style.background = 'rgba(168,85,247,0.18)';
      } else if (comp.recommended === 'landscape') {
        recBadge.textContent = '💡 Horizontal gana: +' + comp.diff + ' mods (+' + comp.diffKwp + ' kWp)';
        recBadge.style.color = '#34D399';
        recBadge.style.background = 'rgba(16,185,129,0.15)';
      } else if (comp.recommended === 'portrait') {
        recBadge.textContent = '💡 Vertical gana: +' + Math.abs(comp.diff) + ' mods (+' + comp.diffKwp + ' kWp)';
        recBadge.style.color = '#34D399';
        recBadge.style.background = 'rgba(16,185,129,0.15)';
      } else {
        recBadge.textContent = '⚖️ Igual rendimiento (' + comp.portrait.count + ' mods)';
        recBadge.style.color = 'var(--text-slate-300)';
        recBadge.style.background = 'rgba(255,255,255,0.06)';
      }
    }
  }

  var isCoplanarPoly = (!poly.estructura || poly.estructura.tipo === 'coplanar' || (typeof poly.estructura.tipo === 'string' && poly.estructura.tipo.startsWith('coplanar')) || poly.structureType === 'coplanar_teja' || poly.structureType === 'coplanar_chapa') && (poly.modTilt === 'coplanar' || poly.modTilt === 0 || poly.modTilt === 'auto');
  var hBtn = document.getElementById('faldon-orient-hybrid');
  if (hBtn) {
    if (!isCoplanarPoly) {
      hBtn.disabled = true;
      hBtn.style.opacity = '0.35';
      hBtn.style.cursor = 'not-allowed';
      hBtn.title = 'Híbrido (V+H) no disponible con triángulos inclinados (evita autosombreado)';
      if (hLbl) hLbl.textContent = 'Solo coplanar';
    } else {
      hBtn.disabled = false;
      hBtn.style.opacity = '1.0';
      hBtn.style.cursor = 'pointer';
      hBtn.title = 'Combina vertical y horizontal en el mismo faldón para aprovechar esquinas y remanentes';
    }
  }

  ['portrait', 'landscape', 'hybrid'].forEach(function(dir) {
    var btn = document.getElementById('faldon-orient-' + dir);
    if (!btn) return;
    var isActive = (orient === dir);
    btn.className = 'doc-mini-btn' + (isActive ? ' active' : '');
    btn.style.borderColor = isActive ? (dir === 'hybrid' ? '#C084FC' : 'var(--amber-400)') : '';
    btn.style.color       = isActive ? (dir === 'hybrid' ? '#C084FC' : 'var(--amber-400)') : '';
    btn.style.background  = isActive ? (dir === 'hybrid' ? 'rgba(168,85,247,0.2)' : 'rgba(245,158,11,0.2)') : '';
    btn.style.fontWeight  = isActive ? 'bold' : '';
  });

  // ── Pasillos de Mantenimiento (Periódico / RSCIEI) ──
  var walkwayBtn = document.getElementById('faldon-walkway-toggle-btn');
  var walkwayCfg = document.getElementById('faldon-walkway-config');
  var walkwayWSel = document.getElementById('faldon-walkway-width-sel');
  var walkwayISel = document.getElementById('faldon-walkway-interval-sel');
  var walkwayICustom = document.getElementById('faldon-walkway-interval-custom');
  var walkwayDesc = document.getElementById('faldon-walkway-desc');
  var hasW = !!poly.hasWalkway;
  var wWidth = (typeof poly.walkwayWidth === 'number' && poly.walkwayWidth > 0) ? poly.walkwayWidth : 0.80;
  var wInterval = (typeof poly.walkwayInterval === 'number' && poly.walkwayInterval >= 0) ? poly.walkwayInterval : 0;

  if (walkwayBtn) {
    walkwayBtn.textContent = hasW
      ? ('✓ SÍ (' + wWidth.toFixed(2) + 'm · ' + (wInterval > 0 ? ('c/' + wInterval + 'm') : 'central') + ')')
      : 'NO (Cobertura total)';
    walkwayBtn.style.color = hasW ? '#34D399' : 'var(--text-slate-400)';
    walkwayBtn.style.background = hasW ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.05)';
    walkwayBtn.style.borderColor = hasW ? 'rgba(16,185,129,0.4)' : '';
  }
  if (walkwayCfg) {
    walkwayCfg.style.display = hasW ? 'flex' : 'none';
  }
  if (walkwayWSel) {
    walkwayWSel.value = String(wWidth);
  }
  if (walkwayISel) {
    var presetVals = ['0', '10', '15', '25', '45'];
    var strI = String(Math.round(wInterval));
    if (presetVals.indexOf(strI) !== -1) {
      walkwayISel.value = strI;
      if (walkwayICustom) walkwayICustom.style.display = 'none';
    } else {
      walkwayISel.value = 'custom';
      if (walkwayICustom) {
        walkwayICustom.style.display = 'inline-block';
        walkwayICustom.value = String(wInterval);
      }
    }
  }
  if (walkwayDesc) {
    if (!hasW) {
      walkwayDesc.textContent = 'Cobertura total sin pasillos internos de mantenimiento.';
    } else if (wInterval > 0) {
      walkwayDesc.textContent = 'Pasillos de ' + wWidth.toFixed(2) + ' m cada ≤ ' + wInterval + ' m en ambos ejes (islas máx. ' + wInterval + '×' + wInterval + ' m).';
    } else {
      walkwayDesc.textContent = '1 pasillo central libre de ' + wWidth.toFixed(2) + ' m para paso y limpieza.';
    }
  }

  // ── Controles personalizados (sliders) ──
  var customCtrl = document.getElementById('faldon-custom-controls');
  if (customCtrl) customCtrl.style.display = arrMode === 'custom' ? 'flex' : 'none';

  var tiltVal = document.getElementById('faldon-tilt-val');
  if (tiltVal) tiltVal.textContent = (tilt === 'auto' ? 'Auto (faldón)' : (tilt + '°'));

  var tiltSlider = document.getElementById('faldon-tilt-slider');
  if (tiltSlider) tiltSlider.value = (tilt === 'auto' ? 0 : tilt);

  var azVal = document.getElementById('faldon-az-val');
  if (azVal) azVal.textContent = (az === 'auto' || az === '') ? '' : (typeof getAzimuthCardinalShort === 'function' ? getAzimuthCardinalShort(Number(az)) : '');

  var azNumEl = document.getElementById('faldon-az-num');
  if (azNumEl) azNumEl.value = (az === 'auto' || az === '') ? '' : az;

  var azSlider = document.getElementById('faldon-az-slider');
  if (azSlider) azSlider.value = (az === 'auto' || az === '') ? 180 : az;

  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(WP.selectedPolyIdx);
  if (typeof wpUpdateLiveSweetSpotTelemetry === "function") wpUpdateLiveSweetSpotTelemetry(WP.selectedPolyIdx);
  if (typeof wpUpdateFaldonShiftUI === "function") wpUpdateFaldonShiftUI(WP.selectedPolyIdx);
  var ignoreTilesChk = document.getElementById("faldon-ignore-tiles-shadows-chk");
  if (ignoreTilesChk && poly) ignoreTilesChk.checked = !!poly.ignore3DTilesShadows;
  var radExcl = (poly && poly.tilesExclusionRadiusM != null) ? Math.max(3.5, Number(poly.tilesExclusionRadiusM) || 3.5) : 3.5;
  var radSlider = document.getElementById("faldon-tiles-exclusion-radius-slider");
  var radVal = document.getElementById("faldon-tiles-exclusion-radius-val");
  var radWrap = document.getElementById("faldon-tiles-exclusion-radius-wrap");
  if (radSlider) { radSlider.value = String(radExcl); radSlider.disabled = !!(poly && poly.ignore3DTilesShadows); }
  if (radVal) radVal.textContent = radExcl.toFixed(1) + " m";
  if (radWrap) radWrap.style.opacity = (poly && poly.ignore3DTilesShadows) ? "0.45" : "1";
  var followTerChk = document.getElementById("faldon-follow-terrain-chk");
  if (followTerChk && poly) followTerChk.checked = !!poly.followTerrain;

  // Refrescar iconos Lucide
  if (window.lucide) try { lucide.createIcons(); } catch(_) {}
}
window.wpPopulateFaldonCard = wpPopulateFaldonCard;

// ─────────────────────────────────────────────────────────────────
// wpSelectFaldon: selección unificada (SSOT → escena + tarjeta)
// Lightweight: no dispara recalculateLayoutAndObstacles ni
// startSolarPanelsSimulation. Para eso usar wpSelectPolyline().
// ─────────────────────────────────────────────────────────────────
function wpSelectFaldon(idx) {
  if (!WP.polylines || WP.polylines.length === 0) {
    WP.selectedPolyIdx = -1;
    WP.selectedVtxIdx = -1;
    wpUpdateStep3UI();
    return;
  }
  if (idx < 0 || idx >= WP.polylines.length) idx = 0;

  WP.selectedPolyIdx = idx;
  WP.selectedVtxIdx = -1;

  var poly = WP.polylines[idx];
  if (poly && typeof poly.planeIdx === 'number') {
    if (WP.activePlaneIdx !== poly.planeIdx) {
      WP.activePlaneIdx = poly.planeIdx;
      if (typeof wpRenderActivePlaneGizmo === 'function') wpRenderActivePlaneGizmo();
    }
  }
  if (poly) {
    polygonPoints = poly.points.map(function(p) { return Cesium.Cartesian3.clone(p); });
    selectedVertexIndex = -1;
  }

  // Sincronizar selectores desplegables si difieren
  var dropdown = document.getElementById('faldon-selector-dropdown');
  if (dropdown && dropdown.value !== String(idx)) dropdown.value = String(idx);
  var dropdownP1 = document.getElementById('wp-polylines-dropdown');
  if (dropdownP1 && dropdownP1.value !== String(idx)) dropdownP1.value = String(idx);

  wpRenderAllPolylines();
  wpUpdateUI();
  wpPopulateFaldonCard();

  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();

  if (poly) {
    showStatus('<i data-lucide="crosshair" class="icon-sm"></i> ' +
      (poly.name || ('FALDÓN #' + (idx + 1))).toUpperCase() + ' SELECCIONADO (' +
      poly.points.length + ' vtx · ' + poly.area.toFixed(1) + ' m²)', 2000);
  }
}
window.wpSelectFaldon = wpSelectFaldon;

function wpSetPolyModule(polyIdx, modId) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  WP.polylines[polyIdx].moduleId = modId;

  // [FIX-MÓDULOS] Ya NO se toca window.solarProjectConfig.selectedModuleId ni el
  // selector global: el módulo elegido pertenece SÓLO a este faldón. Actualizar el
  // global hacía que los faldones sin selección explícita heredasen el módulo del
  // último faldón editado (propagación reportada por el usuario). El selector
  // global de Paso 2 (step2SelectModule) sigue existiendo para "aplicar a todos".

  WP.selectedPolyIdx = polyIdx;

  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }

  if (typeof computeSinglePolylineRoofInfo === "function") {
    WP.polylines[polyIdx].roofInfo = computeSinglePolylineRoofInfo(WP.polylines[polyIdx].points, WP.polylines[polyIdx]);
  }

  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Módulo FV modificado');
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels();
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (typeof wpComputeAutoSizing === "function") wpComputeAutoSizing();
  if (typeof BOMTreeEngine !== "undefined" && typeof BOMTreeEngine.refresh === "function") BOMTreeEngine.refresh();
  if (typeof window.ProjectStatusHUD !== "undefined" && typeof window.ProjectStatusHUD.update === "function") window.ProjectStatusHUD.update();
  if (typeof wpRenderStep4RoofScopeUI === "function") wpRenderStep4RoofScopeUI();

  let modName = modId;
  if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
    const fm = equipmentCatalog.modules.find(m => m.id === modId);
    if (fm) modName = fm.brand + " " + fm.model + " (" + fm.wp + "Wp)";
  }
  showStatus("MÓDULO ASIGNADO A " + (WP.polylines[polyIdx].name || ("FALDÓN #" + (polyIdx + 1))) + ": " + modName, 2500);
}

function wpApplyPolyModuleToAll(sourcePolyIdx) {
  if (!WP.polylines || !WP.polylines[sourcePolyIdx]) return;
  const targetModId = WP.polylines[sourcePolyIdx].moduleId || (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.selectedModuleId);
  if (!targetModId) return;

  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }

  WP.polylines.forEach(poly => {
    poly.moduleId = targetModId;
    if (typeof computeSinglePolylineRoofInfo === "function") {
      poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    }
  });

  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.selectedModuleId = targetModId;
  }
  if (typeof onSelectModuleFromDropdown === 'function') {
    onSelectModuleFromDropdown(targetModId);
  }

  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Módulo FV aplicado a todos los faldones');
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels();
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (typeof wpComputeAutoSizing === "function") wpComputeAutoSizing();
  if (typeof BOMTreeEngine !== "undefined" && typeof BOMTreeEngine.refresh === "function") BOMTreeEngine.refresh();
  if (typeof window.ProjectStatusHUD !== "undefined" && typeof window.ProjectStatusHUD.update === "function") window.ProjectStatusHUD.update();

  let modName = targetModId;
  if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
    const fm = equipmentCatalog.modules.find(m => m.id === targetModId);
    if (fm) modName = fm.brand + " " + fm.model + " (" + fm.wp + "Wp)";
  }
  showStatus("<i data-lucide=\"check\" class=\"icon-sm\"></i> MÓDULO " + modName + " APLICADO A TODOS LOS FALDONES", 3000);
}

window.wpSetPolyModule = wpSetPolyModule;
window.wpApplyPolyModuleToAll = wpApplyPolyModuleToAll;

function wpApplyPanelArrangement(polyIdx, mode) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  WP.selectedPolyIdx = polyIdx;

  let lat = (poly && poly.roofInfo && typeof poly.roofInfo.latDeg === 'number' && Number.isFinite(poly.roofInfo.latDeg))
    ? poly.roofInfo.latDeg
    : null;
  if (lat === null && poly && Array.isArray(poly.points) && poly.points[0] && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
    try {
      const cLat = Cesium.Cartographic.fromCartesian(poly.points[0]);
      if (cLat && Number.isFinite(cLat.latitude)) lat = Cesium.Math.toDegrees(cLat.latitude);
    } catch (_) {}
  }
  if (lat === null) {
    lat = (typeof window.solarProjectConfig !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.latitude)
      ? window.solarProjectConfig.latitude
      : 40.4168;
  }
  const optimalTilt = Math.min(35, Math.max(15, Math.round(3.7 + 0.69 * Math.abs(lat))));

  if (poly._baselineYieldKwh === undefined && typeof wpComputePolyQuickYield === 'function') {
    const baseStats = wpComputePolyQuickYield(poly);
    poly._baselineYieldKwh = baseStats.annualYieldKWh;
    poly._baselinePanelCount = baseStats.numPanels;
  }

  poly.arrangementMode = mode;

  if (mode === 'coplanar') {
    poly.lockRowPitch = false;
    poly.lockedRowPitchM = 0;
    poly.alignToPlane = true;
    poly.modTilt = 'auto';
    poly.modAzimuth = 'auto';
    if (!poly.estructura) poly.estructura = { tipo: 'coplanar', clearance: 0 };
    if (poly.estructura.tipo !== 'pergola') poly.estructura.tipo = 'coplanar';
    if (!poly.structureType || poly.structureType.includes('triangle')) poly.structureType = 'coplanar_teja';
  } else if (mode === 'solar_optimal') {
    // Si la cubierta tiene pendiente > 8º y mira a vertiente Sur, acopla inclinación al faldón
    const slope = (poly.roofInfo && poly.roofInfo.tiltDeg !== undefined) ? poly.roofInfo.tiltDeg : 0;
    const rAz = (poly.roofInfo && poly.roofInfo.azimuthDeg !== undefined) ? poly.roofInfo.azimuthDeg : 180;
    const isSouthFavorable = (slope > 8 && rAz >= 100 && rAz <= 260);

    if (isSouthFavorable) {
      // En cubierta inclinada favorable al sur: integración coplanar técnica normativa (sin velas ni balasto)
      poly.alignToPlane = true;
      poly.estructura = { tipo: 'coplanar', clearance: 0 };
      poly.structureType = 'coplanar_teja';
      poly.modTilt = 'auto';
      poly.modAzimuth = 'auto';
    } else {
      // En cubierta plana o desorientada: estructura de triángulos a Sur estricto (180°)
      poly.alignToPlane = false;
      poly.estructura = { tipo: 'balasto', clearance: 0.20, subtype: 'south' };
      poly.structureType = 'triangles_30';
      poly.modTilt = optimalTilt;
      poly.modAzimuth = 180; // Sur estricto
    }
    // Limpiar explícitamente cualquier residuo previo de configuración Este-Oeste
    if (poly.estructura && poly.estructura.subtype === 'east_west') {
      poly.estructura.subtype = 'south';
    }
    const structSel = document.getElementById('faldon-structure-select');
    if (structSel) structSel.value = poly.structureType;
  } else if (mode === 'custom') {
    if (poly.alignToPlane === undefined) poly.alignToPlane = true;
    if (!poly.estructura) poly.estructura = { tipo: 'balasto', clearance: 0.20 };
    if (poly.estructura.tipo === 'coplanar') poly.estructura.tipo = 'balasto';
    if (!poly.structureType || !poly.structureType.includes('triangle')) poly.structureType = 'triangles_30';

    if (poly.modTilt === 'auto' || poly.modTilt === undefined) poly.modTilt = optimalTilt;
    if (poly.modAzimuth === 'auto' || poly.modAzimuth === undefined) poly.modAzimuth = 180;
  }

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }

  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }

  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Disposición de paneles modificada');
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels(true, polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof wpSyncEstructuraUI === 'function') wpSyncEstructuraUI();
  if (typeof recalculateSolarYield === 'function') recalculateSolarYield(true);

  const slopeVal = (poly.roofInfo && poly.roofInfo.tiltDeg !== undefined) ? poly.roofInfo.tiltDeg : 0;
  const isSouthFav = (slopeVal > 8 && poly.modAzimuth === 'auto');
  const modeNames = {
    coplanar: 'COPLANAR AL FALDÓN',
    solar_optimal: isSouthFav ? `CARA AL SOL (ACOPLADO AL FALDÓN · ${poly.modTilt}°)` : `CARA AL SOL (SUR ESTRICTO · ${optimalTilt}° · 180°)`,
    custom: 'PERSONALIZADA (MANUAL)'
  };
  showStatus(`<i data-lucide="check" class="icon-sm"></i> DISPOSICIÓN ${modeNames[mode] || mode.toUpperCase()} EN ${poly.name || ('FALDÓN #' + (polyIdx + 1))}`, 2500);
}

function wpApplyPanelArrangementToAll(sourcePolyIdx) {
  if (!WP.polylines || !WP.polylines[sourcePolyIdx]) return;
  const src = WP.polylines[sourcePolyIdx];
  const mode = src.arrangementMode || 'coplanar';

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }

  WP.polylines.forEach((poly, idx) => {
    wpApplyPanelArrangement(idx, mode);
  });

  if (typeof window.wpInvalidateHeatmap === 'function') window.wpInvalidateHeatmap('Disposición propagada a todos los faldones');
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();

  showStatus(`<i data-lucide="check" class="icon-sm"></i> DISPOSICIÓN PROPAGADA A TODOS LOS FALDONES (${WP.polylines.length} CUBIERTAS)`, 3000);
}

window.wpApplyPanelArrangement = wpApplyPanelArrangement;
window.wpApplyPanelArrangementToAll = wpApplyPanelArrangementToAll;


function wpGetPolyWp(poly) {
  if (!poly) return (typeof panelConfig !== 'undefined' && panelConfig.potencia) ? panelConfig.potencia : 450;
  const effModId = poly.moduleId || (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.selectedModuleId);
  if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
    const fm = equipmentCatalog.modules.find(m => m.id === effModId);
    if (fm && fm.wp) return fm.wp;
  }
  return (typeof panelConfig !== 'undefined' && panelConfig.potencia) ? panelConfig.potencia : 450;
}
window.wpGetPolyWp = wpGetPolyWp;

let wpAzimuthRafId = null;

function wpSetPolyAzimuthRealtime(polyIdx, val) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const polyRef = WP.polylines[polyIdx];
  if (polyRef._baselineYieldKwh === undefined && window.RA && window.RA.solarStats && window.RA.solarStats.annualYieldKWh > 0) {
    polyRef._baselineYieldKwh = window.RA.solarStats.annualYieldKWh;
  }
  if (polyRef._baselinePanelCount === undefined && polyRef.roofInfo && polyRef.roofInfo.panels) {
    polyRef._baselinePanelCount = polyRef.roofInfo.panels.length;
  }
  let cleanVal = val;
  if (val !== "auto" && val !== "" && val !== null && val !== undefined) {
    const parsedAz = parseFloat(val);
    if (!isNaN(parsedAz)) {
      cleanVal = Math.max(0, Math.min(360, Math.round(parsedAz)));
    } else {
      return;
    }
  } else {
    cleanVal = "auto";
  }

  WP.polylines[polyIdx].modAzimuth = cleanVal;
  WP.polylines[polyIdx].arrangementMode = (cleanVal === "auto") ? 'coplanar' : 'custom';
  if (cleanVal !== "auto") {
    WP.polylines[polyIdx].alignToPlane = false;
  }
  WP.selectedPolyIdx = polyIdx;

  const lbl = document.getElementById("faldon-az-val");
  if (lbl) {
    lbl.textContent = (cleanVal === "auto")
      ? ""
      : (typeof getAzimuthCardinalShort === 'function' ? getAzimuthCardinalShort(Number(cleanVal)) : '');
  }

  const numInput = document.getElementById("faldon-az-num");
  if (numInput) {
    if (cleanVal === "auto") {
      if (val !== "") numInput.value = "";
    } else if (document.activeElement !== numInput || Number(numInput.value) !== cleanVal) {
      numInput.value = cleanVal;
    }
  }

  const slider = document.getElementById("faldon-az-slider");
  if (slider && cleanVal !== "auto") slider.value = cleanVal;

  if (typeof window !== "undefined" && window.requestAnimationFrame) {
    if (wpAzimuthRafId) cancelAnimationFrame(wpAzimuthRafId);
    wpAzimuthRafId = requestAnimationFrame(() => {
      wpAzimuthRafId = null;
      const poly = WP.polylines[polyIdx];
      if (!poly) return;
      const pInfo = computeSinglePolylineRoofInfo(poly.points, poly);
      if (pInfo) {
        poly.roofInfo = pInfo;
        if (poly.lockRowPitch && typeof poly.manualClearSpacingM === 'number' && pInfo.rowPitch > 0) {
          poly.lockedRowPitchM = pInfo.rowPitch;
        }
      }

      if (roofPanelsCache) roofPanelsCache.sig = "";
      wpFastRenderSimulatedPanels(true, polyIdx);

      const cardModLbl = document.getElementById("faldon-card-stats");
      if (cardModLbl && poly && poly.roofInfo && poly.roofInfo.panels) {
        const c = poly.roofInfo.panels.length;
        const kw = (c * wpGetPolyWp(poly) / 1000).toFixed(2);
        cardModLbl.innerHTML = c + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kw + ' kWp</span>';
      }
      if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
      if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
    });
  } else {
    const poly = WP.polylines[polyIdx];
    const pInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    if (pInfo) {
      poly.roofInfo = pInfo;
      if (poly.lockRowPitch && typeof poly.manualClearSpacingM === 'number' && pInfo.rowPitch > 0) {
        poly.lockedRowPitchM = pInfo.rowPitch;
      }
    }

    if (roofPanelsCache) roofPanelsCache.sig = "";
    wpFastRenderSimulatedPanels(true, polyIdx);

    const cardModLbl = document.getElementById("faldon-card-stats");
    if (cardModLbl && poly && poly.roofInfo && poly.roofInfo.panels) {
      const c = poly.roofInfo.panels.length;
      const kw = (c * wpGetPolyWp(poly) / 1000).toFixed(2);
      cardModLbl.innerHTML = c + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kw + ' kWp</span>';
    }
    if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
    if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  }
}

function wpCommitPolyAzimuth(polyIdx) {
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Azimut de módulo fijado');
  }
  if (typeof recalculateSolarYield === 'function') recalculateSolarYield(true);
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
}
window.wpCommitPolyAzimuth = wpCommitPolyAzimuth;

function wpSetPolyOrientation(polyIdx, orientation) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  poly.orientationPref = orientation;
  WP.selectedPolyIdx = polyIdx;

  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) {
    roofPanelsCache.sig = "";
  }

  // Recalcular roofInfo para esta polilínea con la nueva orientación
  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    if (poly.roofInfo && poly.lockRowPitch && typeof poly.manualClearSpacingM === 'number' && poly.roofInfo.rowPitch > 0) {
      poly.lockedRowPitchM = poly.roofInfo.rowPitch;
    }
  }

  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Orientación modificada (' + (orientation === 'landscape' ? 'horizontal' : 'vertical') + ')');
  }
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels();
  wpUpdateStep3UI();

  var orientName = orientation === "landscape" ? "HORIZONTAL" : (orientation === "hybrid" ? "HÍBRIDA MIXTA (V+H)" : "VERTICAL");
  showStatus("DISPOSICIÓN " + orientName + " EN " + (poly.name || ("FALDÓN #" + (polyIdx + 1))), 2000);
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
}

function wpTogglePolyPlaneAlignment(polyIdx) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  var poly = WP.polylines[polyIdx];
  poly.alignToPlane = (poly.alignToPlane === undefined) ? false : !poly.alignToPlane;
  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) {
    roofPanelsCache.sig = "";
    roofPanelsCache.data = null;
  }
  poly._calcSig = null;
  poly.roofInfo = null;
  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === "function") {
    window.wpInvalidateHeatmap("Alineación de rejilla con plano de trabajo conmutada");
  }
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels();
  if (typeof wpUpdateStep3UI === "function") wpUpdateStep3UI();
  if (typeof wpPopulateFaldonCard === "function") wpPopulateFaldonCard();
  var isPlane = (poly.alignToPlane !== false);
  showStatus("ALINEACIÓN DE REJILLA: " + (isPlane ? "PLANO CAD (P1→P2)" : "ARISTA DE CUBIERTA"), 2000);
}
window.wpTogglePolyPlaneAlignment = wpTogglePolyPlaneAlignment;

function wpGetFaldonOrientationComparison(poly) {
  if (!poly || !poly.points || poly.points.length < 3) return null;
  var fnInfo = (typeof computeSinglePolylineRoofInfo === 'function')
    ? computeSinglePolylineRoofInfo
    : (typeof window !== 'undefined' && typeof window.computeSinglePolylineRoofInfo === 'function' ? window.computeSinglePolylineRoofInfo : null);
  if (!fnInfo) return null;

  // Memoización reactiva para evitar congelar el hilo UI con 3 cálculos espaciales síncronos
  var sig = (poly.id || 'poly') + '_' +
            poly.points.length + '_' +
            (poly.points[0] ? poly.points[0].x.toFixed(2) + '_' + poly.points[0].y.toFixed(2) : '') + '_' +
            (poly.modTilt !== undefined && poly.modTilt !== null && poly.modTilt !== '' ? poly.modTilt : 'auto') + '_' +
            (poly.modAzimuth !== undefined && poly.modAzimuth !== null && poly.modAzimuth !== '' ? poly.modAzimuth : 'auto') + '_' +
            (poly.moduleId || '') + '_' +
            (poly.hasWalkway ? 'w1' : 'w0') + '_' +
            (poly.walkwayWidth || 0.8) + '_' +
            (typeof poly.walkwayInterval === 'number' ? poly.walkwayInterval : 0) + '_' +
            (poly.obstacleSetback || 0) + '_' +
            (poly.lockRowPitch ? ('lk' + (poly.lockedRowPitchM || 1) + '_mc' + (typeof poly.manualClearSpacingM === 'number' ? poly.manualClearSpacingM.toFixed(3) : '')) : 'lk0') + '_' +
            ((poly.estructura && poly.estructura.tipo) || '');

  if (poly._orientCompCache && poly._orientCompCache.sig === sig && (Date.now() - poly._orientCompCache.ts < 4000)) {
    return poly._orientCompCache.data;
  }

  try {
    var optP = Object.assign({}, poly, { orientationPref: 'portrait' });
    var infoP = fnInfo(poly.points, optP);
    var countP = (infoP && infoP.panels) ? infoP.panels.length : 0;

    var optL = Object.assign({}, poly, { orientationPref: 'landscape' });
    var infoL = fnInfo(poly.points, optL);
    var countL = (infoL && infoL.panels) ? infoL.panels.length : 0;

    var isCoplanar = (!poly.estructura || poly.estructura.tipo === 'coplanar' || (typeof poly.estructura.tipo === 'string' && poly.estructura.tipo.startsWith('coplanar')) || poly.structureType === 'coplanar_teja' || poly.structureType === 'coplanar_chapa') && (poly.modTilt === 'coplanar' || parseFloat(poly.modTilt) === 0 || poly.modTilt === 'auto' || !poly.modTilt);
    var countH = 0;
    if (isCoplanar) {
      var optH = Object.assign({}, poly, { orientationPref: 'hybrid' });
      var infoH = fnInfo(poly.points, optH);
      countH = (infoH && infoH.panels) ? infoH.panels.length : 0;
    }

    var modWp = 450;
    var effModId = poly.moduleId || (window.solarProjectConfig && window.solarProjectConfig.selectedModuleId) || '';
    if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) {
      var foundM = equipmentCatalog.modules.find(function(m) { return m.id === effModId; });
      if (foundM && foundM.wp) modWp = foundM.wp;
    } else if (typeof panelConfig !== 'undefined' && panelConfig && panelConfig.potencia) {
      modWp = panelConfig.potencia;
    }

    var kwpP = (countP * modWp / 1000).toFixed(2);
    var kwpL = (countL * modWp / 1000).toFixed(2);
    var kwpH = (countH * modWp / 1000).toFixed(2);

    var maxPure = Math.max(countP, countL);
    var diff = countL - countP;
    var diffKwp = (Math.abs(diff) * modWp / 1000).toFixed(2);

    var recommended = 'portrait';
    if (isCoplanar && countH > maxPure) {
      recommended = 'hybrid';
    } else if (countL > countP) {
      recommended = 'landscape';
    } else if (countP === countL) {
      recommended = 'equal';
    }

    var compData = {
      portrait: { count: countP, kwp: kwpP },
      landscape: { count: countL, kwp: kwpL },
      hybrid: { count: countH, kwp: kwpH },
      diff: diff,
      diffKwp: diffKwp,
      recommended: recommended
    };

    poly._orientCompCache = { sig: sig, ts: Date.now(), data: compData };
    return compData;
  } catch(eComp) {
    return null;
  }
}
window.wpGetFaldonOrientationComparison = wpGetFaldonOrientationComparison;

function _wpRefreshFaldonWalkway(poly, statusMsg) {
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
  }
  var fnInfo = (typeof computeSinglePolylineRoofInfo === 'function')
    ? computeSinglePolylineRoofInfo
    : (typeof window !== 'undefined' && typeof window.computeSinglePolylineRoofInfo === 'function' ? window.computeSinglePolylineRoofInfo : null);
  if (fnInfo && poly) {
    poly.roofInfo = fnInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap(statusMsg || 'Configuración de pasillos actualizada');
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  wpPopulateFaldonCard();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
}

function wpTogglePolyWalkway(polyIdx) {
  var pIdx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : WP.selectedPolyIdx;
  if (!WP.polylines || !WP.polylines[pIdx]) return;
  var poly = WP.polylines[pIdx];
  poly.hasWalkway = !poly.hasWalkway;
  if (poly.hasWalkway) {
    if (!poly.walkwayWidth) poly.walkwayWidth = 0.80;
    if (typeof poly.walkwayInterval !== 'number') poly.walkwayInterval = 15;
  }

  var msg = poly.hasWalkway
    ? ('Pasillo activado (' + poly.walkwayWidth.toFixed(2) + 'm' + (poly.walkwayInterval > 0 ? ', cada ' + poly.walkwayInterval + 'm' : ', central') + ')')
    : 'Pasillo de mantenimiento desactivado';
  _wpRefreshFaldonWalkway(poly, msg);
  showStatus(poly.hasWalkway ? ('🚶 ' + msg.toUpperCase()) : 'PASILLOS DESACTIVADOS (COBERTURA TOTAL)', 2200);
}
window.wpTogglePolyWalkway = wpTogglePolyWalkway;

function wpSetPolyWalkwayConfig(polyIdx, widthM, intervalM) {
  var pIdx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : WP.selectedPolyIdx;
  if (!WP.polylines || !WP.polylines[pIdx]) return;
  var poly = WP.polylines[pIdx];
  if (typeof widthM === 'number' && !isNaN(widthM)) {
    poly.walkwayWidth = Math.max(0.40, Math.min(3.00, widthM));
  }
  if (typeof intervalM === 'number' && !isNaN(intervalM)) {
    poly.walkwayInterval = intervalM <= 0 ? 0 : Math.max(4, Math.min(120, Math.round(intervalM)));
  }
  poly.hasWalkway = true;
  var w = (typeof poly.walkwayWidth === 'number') ? poly.walkwayWidth : 0.80;
  var iv = (typeof poly.walkwayInterval === 'number') ? poly.walkwayInterval : 0;
  var msg = 'Pasillos: ' + w.toFixed(2) + 'm · ' + (iv > 0 ? ('cada ' + iv + 'm') : '1 central');
  _wpRefreshFaldonWalkway(poly, msg);
  showStatus('🚶 ' + msg.toUpperCase(), 2000);
}
window.wpSetPolyWalkwayConfig = wpSetPolyWalkwayConfig;

function wpOnWalkwayIntervalSelect(polyIdx, val) {
  var customInput = document.getElementById('faldon-walkway-interval-custom');
  if (val === 'custom') {
    if (customInput) {
      customInput.style.display = 'inline-block';
      customInput.focus();
      var num = parseFloat(customInput.value);
      if (!isNaN(num) && num >= 4) {
        wpSetPolyWalkwayConfig(polyIdx, null, num);
      }
    }
    return;
  }
  if (customInput) customInput.style.display = 'none';
  var parsed = parseFloat(val);
  if (!isNaN(parsed)) {
    wpSetPolyWalkwayConfig(polyIdx, null, parsed);
  }
}
window.wpOnWalkwayIntervalSelect = wpOnWalkwayIntervalSelect;

function wpApplyPolyWalkwayToAll(polyIdx) {
  var pIdx = (typeof polyIdx === 'number' && polyIdx >= 0) ? polyIdx : WP.selectedPolyIdx;
  if (!WP.polylines || !WP.polylines[pIdx]) return;
  var state = !!WP.polylines[pIdx].hasWalkway;
  var width = WP.polylines[pIdx].walkwayWidth || 0.80;
  var interval = (typeof WP.polylines[pIdx].walkwayInterval === 'number') ? WP.polylines[pIdx].walkwayInterval : 0;
  var fnInfo = (typeof computeSinglePolylineRoofInfo === 'function')
    ? computeSinglePolylineRoofInfo
    : (typeof window !== 'undefined' && typeof window.computeSinglePolylineRoofInfo === 'function' ? window.computeSinglePolylineRoofInfo : null);

  WP.polylines.forEach(function(p) {
    if (p) {
      p.hasWalkway = state;
      p.walkwayWidth = width;
      p.walkwayInterval = interval;
      if (fnInfo) {
        p.roofInfo = fnInfo(p.points, p);
      }
    }
  });
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = '';
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  wpPopulateFaldonCard();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof showToast === 'function') {
    var desc = state
      ? ('Pasillos de ' + width.toFixed(2) + 'm (' + (interval > 0 ? 'cada ' + interval + 'm' : 'central') + ') aplicados a todos los faldones.')
      : 'Pasillos desactivados en todos los faldones.';
    showToast('PASILLOS PROPAGADOS', desc, 'info', 2500);
  }
}
window.wpApplyPolyWalkwayToAll = wpApplyPolyWalkwayToAll;

let wpTiltRafId = null;

function wpSetPolyTiltRealtime(polyIdx, val) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const polyRef = WP.polylines[polyIdx];
  if (polyRef._baselineYieldKwh === undefined && window.RA && window.RA.solarStats && window.RA.solarStats.annualYieldKWh > 0) {
    polyRef._baselineYieldKwh = window.RA.solarStats.annualYieldKWh;
  }
  if (polyRef._baselinePanelCount === undefined && polyRef.roofInfo && polyRef.roofInfo.panels) {
    polyRef._baselinePanelCount = polyRef.roofInfo.panels.length;
  }
  WP.polylines[polyIdx].modTilt = val;
  WP.polylines[polyIdx].arrangementMode = (val === "auto" || val === "") ? 'coplanar' : 'custom';
  WP.selectedPolyIdx = polyIdx;

  const lbl = document.getElementById("faldon-tilt-val");
  
  const numInput = document.getElementById("faldon-tilt-num");
  if (numInput && val !== "auto") numInput.value = val;
if (lbl) lbl.textContent = (val === "auto" || val === "") ? "Auto (faldón)" : (val + "°");

  const slider = document.getElementById("faldon-tilt-slider");
  if (slider && val !== "auto") slider.value = val;

  if (typeof window !== "undefined" && window.requestAnimationFrame) {
    if (wpTiltRafId) cancelAnimationFrame(wpTiltRafId);
    wpTiltRafId = requestAnimationFrame(() => {
      wpTiltRafId = null;
      const poly = WP.polylines[polyIdx];
      if (!poly) return;
      const pInfo = computeSinglePolylineRoofInfo(poly.points, poly);
      if (pInfo) {
        poly.roofInfo = pInfo;
        if (poly.lockRowPitch && typeof poly.manualClearSpacingM === 'number' && pInfo.rowPitch > 0) {
          poly.lockedRowPitchM = pInfo.rowPitch;
        }
      }

      if (roofPanelsCache) roofPanelsCache.sig = "";
      wpFastRenderSimulatedPanels(true, polyIdx);

      const cardModLbl = document.getElementById("faldon-card-stats");
      if (cardModLbl && poly && poly.roofInfo && poly.roofInfo.panels) {
        const c = poly.roofInfo.panels.length;
        const kw = (c * wpGetPolyWp(poly) / 1000).toFixed(2);
        cardModLbl.innerHTML = c + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kw + ' kWp</span>';
      }
      if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
      if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
    });
  } else {
    wpSetPolyTilt(polyIdx, val);
  }
}

// ── DESPLAZAMIENTO Y AJUSTE DE PRECISIÓN DE PLACAS POR FALDÓN ─────────────────
let _wpShiftUndoActive = false;
let _wpShiftUndoTimer = null;
let _wpShiftDownstreamTimer = null;

function _wpBeginShiftTransaction() {
  if (typeof window !== 'undefined' && window.RAundo && !_wpShiftUndoActive) {
    if (typeof window.RAundo.beginDrag === 'function') {
      window.RAundo.beginDrag('polyline');
      _wpShiftUndoActive = true;
    }
  }
  if (_wpShiftUndoTimer) clearTimeout(_wpShiftUndoTimer);
  _wpShiftUndoTimer = setTimeout(() => {
    _wpShiftUndoTimer = null;
    if (_wpShiftUndoActive && typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.commitDrag === 'function') {
      window.RAundo.commitDrag('Desplazar matriz de placas');
    }
    _wpShiftUndoActive = false;
  }, 600);
}

function _wpScheduleShiftDownstreamSync(polyIdx) {
  if (typeof window !== 'undefined' && typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Desplazamiento de matriz de placas');
  }
  if (_wpShiftDownstreamTimer) clearTimeout(_wpShiftDownstreamTimer);
  _wpShiftDownstreamTimer = setTimeout(() => {
    _wpShiftDownstreamTimer = null;
    if (typeof recalculateSolarYield === 'function') recalculateSolarYield();
    if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();
    if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
  }, 260);
}

function _wpApplyPolylineShiftInternal(polyIdx, nextA, nextB, opts) {
  opts = opts || {};
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];

  _wpBeginShiftTransaction();

  const reqA = Math.round((Number(nextA) || 0) * 1000) / 1000;
  const reqB = Math.round((Number(nextB) || 0) * 1000) / 1000;

  poly.matrixShiftA = reqA;
  poly.matrixShiftB = reqB;
  poly.matrixShiftU = reqA;
  poly.matrixShiftV = reqB;
  delete poly._calcSig;

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = '';
  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }

  // Si la holgura geométrica bloqueó el desplazamiento para no perder placas, sincronizar el valor real aplicado
  const sb = (poly.roofInfo && poly.roofInfo.shiftBounds) ? poly.roofInfo.shiftBounds : null;
  if (sb && poly.shiftLockCount !== false && sb.clamped) {
    poly.matrixShiftA = poly.matrixShiftU = sb.appliedA;
    poly.matrixShiftB = poly.matrixShiftV = sb.appliedB;
    if (typeof showStatus === 'function') {
      const aCm = Math.round((sb.appliedA || 0) * 100);
      const bCm = Math.round((sb.appliedB || 0) * 100);
      showStatus(`🔒 Tope alcanzado sin perder módulos (${aCm >= 0 ? '+' : ''}${aCm} / ${bCm >= 0 ? '+' : ''}${bCm} cm)`, 2000);
    }
  }

  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels(true, polyIdx);
  }
  if (typeof wpUpdateFaldonShiftUI === 'function') {
    wpUpdateFaldonShiftUI(polyIdx, { skipFocusedInput: !!opts.fromTyping });
  }
  // Actualizar métricas rápidas del faldón sin machacar el foco si se está escribiendo
  const polyPanelsLen = (poly.roofInfo && Array.isArray(poly.roofInfo.panels)) ? poly.roofInfo.panels.length : 0;
  const statsEl = document.getElementById('faldon-card-stats');
  if (statsEl) {
    const wpVal = (typeof wpGetPolyWp === 'function') ? wpGetPolyWp(poly) : 450;
    const kwVal = (polyPanelsLen * wpVal / 1000).toFixed(2);
    statsEl.innerHTML = polyPanelsLen + ' mods <span style="font-size: 10px;color:var(--amber-400);margin-left:4px;">· ' + kwVal + ' kWp</span>';
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') {
    wpUpdateLayoutFastMetrics();
  }
  if (typeof renderTriad2D === 'function' && Array.isArray(window.selectedPanelIndices) && window.selectedPanelIndices.length > 0) {
    renderTriad2D();
  }
  _wpScheduleShiftDownstreamSync(polyIdx);
}

function wpShiftPolylinePanels(polyIdx, deltaA, deltaB) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const oldA = poly.matrixShiftA || 0;
  const oldB = poly.matrixShiftB || 0;
  _wpApplyPolylineShiftInternal(polyIdx, oldA + (deltaA || 0), oldB + (deltaB || 0), { fromTyping: false });
}
window.wpShiftPolylinePanels = wpShiftPolylinePanels;

function wpSetFaldonShiftExact(polyIdx, axis, cmVal, isRealtime) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const raw = String(cmVal == null ? '' : cmVal).trim();
  if (isRealtime && (raw === '' || raw === '-' || raw === '+')) return;
  const parsedCm = raw === '' ? 0 : parseFloat(raw);
  if (isNaN(parsedCm)) return;
  const metersVal = Math.round(parsedCm) / 100.0;
  const curA = poly.matrixShiftA || 0;
  const curB = poly.matrixShiftB || 0;
  if (axis === 'A') {
    _wpApplyPolylineShiftInternal(polyIdx, metersVal, curB, { fromTyping: !!isRealtime });
  } else {
    _wpApplyPolylineShiftInternal(polyIdx, curA, metersVal, { fromTyping: !!isRealtime });
  }
}
window.wpSetFaldonShiftExact = wpSetFaldonShiftExact;

function wpSetFaldonShiftLock(polyIdx, locked) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  poly.shiftLockCount = !!locked;
  _wpApplyPolylineShiftInternal(polyIdx, poly.matrixShiftA || 0, poly.matrixShiftB || 0, { fromTyping: false });
}
window.wpSetFaldonShiftLock = wpSetFaldonShiftLock;

function wpShiftPolylinePanelsByCamera(polyIdx, screenRightM, screenUpM) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const pInfo = poly.roofInfo;
  const samplePanel = (pInfo && Array.isArray(pInfo.panels) && pInfo.panels[0]) ? pInfo.panels[0] : null;
  const cam = (typeof viewer !== 'undefined' && viewer && viewer.camera) ? viewer.camera : null;

  if (cam && cam.rightWC && cam.upWC && pInfo && pInfo.uVec && pInfo.vVec && samplePanel && samplePanel.frame && typeof Cesium !== 'undefined') {
    const f = samplePanel.frame;
    const uV = pInfo.uVec;
    const vV = pInfo.vVec;
    const aWorld = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(
      f.Lu * uV.x + f.Lv * vV.x,
      f.Lu * uV.y + f.Lv * vV.y,
      f.Lu * uV.z + f.Lv * vV.z
    ), new Cesium.Cartesian3());
    const bWorld = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(
      f.Wu * uV.x + f.Wv * vV.x,
      f.Wu * uV.y + f.Wv * vV.y,
      f.Wu * uV.z + f.Wv * vV.z
    ), new Cesium.Cartesian3());

    const rA = Cesium.Cartesian3.dot(aWorld, cam.rightWC);
    const uA = Cesium.Cartesian3.dot(aWorld, cam.upWC);
    const rB = Cesium.Cartesian3.dot(bWorld, cam.rightWC);
    const uB = Cesium.Cartesian3.dot(bWorld, cam.upWC);

    let dA = 0;
    let dB = 0;
    if (Math.abs(screenRightM) > 1e-6) {
      if (Math.abs(rA) >= Math.abs(rB)) dA += (rA >= 0 ? 1 : -1) * screenRightM;
      else dB += (rB >= 0 ? 1 : -1) * screenRightM;
    }
    if (Math.abs(screenUpM) > 1e-6) {
      if (Math.abs(uA) >= Math.abs(uB)) dA += (uA >= 0 ? 1 : -1) * screenUpM;
      else dB += (uB >= 0 ? 1 : -1) * screenUpM;
    }
    wpShiftPolylinePanels(polyIdx, dA, dB);
    return;
  }
  wpShiftPolylinePanels(polyIdx, screenRightM, screenUpM);
}
window.wpShiftPolylinePanelsByCamera = wpShiftPolylinePanelsByCamera;

function wpResetPolylinePanelsShift(polyIdx) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Centrar desplazamiento de faldón');
  }
  _wpApplyPolylineShiftInternal(polyIdx, 0, 0, { fromTyping: false });
}
window.wpResetPolylinePanelsShift = wpResetPolylinePanelsShift;

/**
 * Restaura por completo la malla fotovoltaica del faldón activo:
 * - Recupera todas las placas borradas manualmente (deletedPanels = [])
 * - Deshace desplazamientos y giros manuales individuales (isManual = false)
 * - Centra el desplazamiento milimétrico longitudinal/transversal (matrixShiftA/B = 0)
 * - Reactiva el faldón si estaba desactivado y guarda snapshot en el sistema de Deshacer (Ctrl+Z)
 */
function wpResetFaldonPanels(polyIdx) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) {
    polyIdx = (typeof WP !== 'undefined' && typeof WP.selectedPolyIdx === 'number') ? WP.selectedPolyIdx : 0;
  }
  if (!WP || !Array.isArray(WP.polylines) || !WP.polylines[polyIdx]) {
    if (typeof showToast === 'function') {
      showToast('FALDÓN NO SELECCIONADO', 'Selecciona un faldón activo para restaurar su malla.', 'warning', 2500);
    }
    return;
  }

  const poly = WP.polylines[polyIdx];

  // Guardar estado previo en el gestor de Undo (Ctrl+Z)
  if (typeof window !== 'undefined' && window.RAundo) {
    if (typeof window.RAundo.snapPolylines === 'function') {
      window.RAundo.snapPolylines('Restaurar malla de faldón #' + (polyIdx + 1));
    } else if (typeof window.RAundo.snapPanelDelete === 'function') {
      window.RAundo.snapPanelDelete(polyIdx);
    }
  }

  const deletedCount = Array.isArray(poly.deletedPanels) ? poly.deletedPanels.length : 0;
  let manualCount = 0;

  // 1. Limpiar registro de paneles borrados y desplazamientos de matriz en el faldón
  poly.deletedPanels = [];
  poly.panelsDisabled = false;
  poly.matrixShiftA = 0;
  poly.matrixShiftB = 0;
  poly.matrixShiftU = 0;
  poly.matrixShiftV = 0;
  delete poly._fromProjectImport;
  poly._calcSig = '';

  // 2. Purgar marcas manuales (isManual) en roofInfo y en allRenderedPanels para que computeRoofPanelsData no re-inyecte posiciones movidas/rotadas
  if (poly.roofInfo && Array.isArray(poly.roofInfo.panels)) {
    poly.roofInfo.panels.forEach(p => {
      if (p && (p.isManual || (p.rawPanel && p.rawPanel.isManual))) {
        manualCount++;
        p.isManual = false;
        if (p.rawPanel) p.rawPanel.isManual = false;
      }
    });
  }
  poly.roofInfo = null;

  if (Array.isArray(window.allRenderedPanels)) {
    for (let i = window.allRenderedPanels.length - 1; i >= 0; i--) {
      const rp = window.allRenderedPanels[i];
      if (rp && (rp.polyIdx === polyIdx || (rp.polyIdx === undefined && polyIdx === 0))) {
        if (rp.isManual || (rp.rawPanel && rp.rawPanel.isManual)) {
          manualCount++;
          rp.isManual = false;
          if (rp.rawPanel) rp.rawPanel.isManual = false;
        }
        window.allRenderedPanels.splice(i, 1);
      }
    }
  }

  // 3. Limpiar selección individual activa de paneles
  if (typeof window.selectPanel === 'function') {
    window.selectPanel(-1);
  }
  window.selectedPanelIndices = [];
  window.selectedPanelIndex = -1;

  // 4. Invalidar cachés de geometría y heatmap y regenerar limpiamente el faldón
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }
  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Malla de faldón restaurada');
  }

  // 5. Renderizar inmediatamente y sincronizar todas las métricas, inversores y UI
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels(true, polyIdx);
  }
  if (typeof recalculateSolarYield === 'function') {
    recalculateSolarYield();
  }
  if (typeof wpCalculateAndRenderInverterCables === 'function') {
    wpCalculateAndRenderInverterCables();
  }
  if (typeof wpUpdateFaldonShiftUI === 'function') {
    wpUpdateFaldonShiftUI(polyIdx);
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') {
    wpUpdateLayoutFastMetrics();
  }
  if (typeof wpPopulateFaldonCard === 'function') {
    wpPopulateFaldonCard();
  }
  if (typeof wpUpdateStep3UI === 'function') {
    wpUpdateStep3UI();
  }
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }

  const newTotal = (poly.roofInfo && Array.isArray(poly.roofInfo.panels)) ? poly.roofInfo.panels.length : 0;
  const fName = poly.name || ('Faldón #' + (polyIdx + 1));
  if (typeof showToast === 'function') {
    showToast(
      'MALLA RESTAURADA · ' + fName.toUpperCase(),
      `Distribución limpia regenerada (${newTotal} módulos FV). Recuperadas ${deletedCount} placas borradas y restablecidas posiciones/giros.`,
      'success',
      3000
    );
  } else if (typeof showStatus === 'function') {
    showStatus(`<i data-lucide="rotate-ccw" class="icon-sm"></i> ${fName.toUpperCase()} RESTAURADO · ${newTotal} MÓDULOS FV`, 2800);
  }
}
window.wpResetFaldonPanels = wpResetFaldonPanels;

function wpUpdateFaldonShiftUI(polyIdx, opts) {
  opts = opts || {};
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  const poly = (WP.polylines && WP.polylines[polyIdx]) ? WP.polylines[polyIdx] : null;
  const valA = poly ? (poly.matrixShiftA || 0) : 0;
  const valB = poly ? (poly.matrixShiftB || 0) : 0;
  const cmA = Math.round(valA * 100);
  const cmB = Math.round(valB * 100);

  const shAEl = document.getElementById('faldon-shift-long-val');
  const shBEl = document.getElementById('faldon-shift-trans-val');
  if (shAEl) shAEl.textContent = (cmA >= 0 ? '+' : '') + cmA + ' cm';
  if (shBEl) shBEl.textContent = (cmB >= 0 ? '+' : '') + cmB + ' cm';

  const numAEl = document.getElementById('faldon-shift-long-num');
  if (numAEl && (!opts.skipFocusedInput || document.activeElement !== numAEl)) {
    numAEl.value = cmA;
  }
  const numBEl = document.getElementById('faldon-shift-trans-num');
  if (numBEl && (!opts.skipFocusedInput || document.activeElement !== numBEl)) {
    numBEl.value = cmB;
  }

  const lockChk = document.getElementById('faldon-shift-lock-chk');
  if (lockChk && poly) {
    lockChk.checked = (poly.shiftLockCount !== false);
  }

  const badgeEl = document.getElementById('faldon-shift-margin-badge');
  if (badgeEl) {
    const sb = (poly && poly.roofInfo && poly.roofInfo.shiftBounds) ? poly.roofInfo.shiftBounds : null;
    if (sb) {
      const mMinA = Math.round((sb.minA || 0) * 100);
      const mMaxA = Math.round((sb.maxA || 0) * 100);
      const mMinB = Math.round((sb.minB || 0) * 100);
      const mMaxB = Math.round((sb.maxB || 0) * 100);
      badgeEl.textContent = `Holgura A[${mMinA}..+${mMaxA}] · B[${mMinB}..+${mMaxB}] cm`;
      badgeEl.style.color = (sb.clamped && poly && poly.shiftLockCount !== false) ? '#FBBF24' : '#34D399';
    } else {
      badgeEl.textContent = 'Margen: —';
      badgeEl.style.color = '#94A3B8';
    }
  }
}
window.wpUpdateFaldonShiftUI = wpUpdateFaldonShiftUI;

function selectAllPanelsInCurrentFaldon() {
  const pIdx = (typeof WP !== 'undefined' && typeof WP.selectedPolyIdx === 'number') ? WP.selectedPolyIdx : -1;
  if (pIdx >= 0 && typeof window.selectAllPanelsInPolyline === 'function') {
    window.selectAllPanelsInPolyline(pIdx);
  } else if (typeof showToast === 'function') {
    showToast('FALDÓN NO SELECCIONADO', 'Selecciona primero un faldón para activar sus placas.', 'warning', 2500);
  }
}
window.selectAllPanelsInCurrentFaldon = selectAllPanelsInCurrentFaldon;

function wpTogglePolyLockRowPitch(polyIdx, locked) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines(locked ? 'Fijar paso entre filas' : 'Liberar paso entre filas');
  }
  poly.lockRowPitch = !!locked;
  if (poly.lockRowPitch) {
    const curPitch = (poly.roofInfo && poly.roofInfo.rowPitch > 0) ? poly.roofInfo.rowPitch : 0;
    if (curPitch > 0) poly.lockedRowPitchM = curPitch;
  } else {
    poly.lockedRowPitchM = 0;
    delete poly.manualClearSpacingM;
  }
  if (roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;
  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels(true, polyIdx);
  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (!locked && typeof _wpSyncRowPitchDownstream === 'function') {
    _wpSyncRowPitchDownstream('Bloqueo de paso entre filas desactivado');
  }
}
window.wpTogglePolyLockRowPitch = wpTogglePolyLockRowPitch;

function wpSetPolyRowPitchWindow(polyIdx, hours) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Cambiar ventana horaria CTE entre filas');
  }
  poly.rowPitchDesignWindowH = (hours >= 0.5 && hours <= 3.5) ? hours : 2.0;
  if (roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;
  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels(true, polyIdx);
  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (typeof _wpSyncRowPitchDownstream === 'function') {
    _wpSyncRowPitchDownstream('Ventana solar CTE entre filas modificada');
  }
}
window.wpSetPolyRowPitchWindow = wpSetPolyRowPitchWindow;

function wpTogglePolyIgnoreTilesShadows(polyIdx, ignore) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  poly.ignore3DTilesShadows = !!ignore;
  if (poly.roofInfo) {
    poly.roofInfo.ignore3DTilesShadows = !!ignore;
  }
  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;
  if (typeof recalculateSolarYield === "function") { try { recalculateSolarYield(true); } catch(_) {} }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Configuración de sombras de malla 3D modificada');
  }
  if (typeof showToast === 'function') {
    if (poly.ignore3DTilesShadows) {
      showToast('SOMBRAS 3D FILTRADAS', `Faldón "${poly.name || (polyIdx + 1)}": se ignoran sombras de fotogrametría/tiles obsoletos. Se computan sombras de objetos.`, 'success', 3500);
    } else {
      showToast('SOMBRAS 3D COMPLETAS', `Faldón "${poly.name || (polyIdx + 1)}": computando sombras de entorno 3D y objetos.`, 'info', 3000);
    }
  }
  const radWrap = document.getElementById('faldon-tiles-exclusion-radius-wrap');
  const radSlider = document.getElementById('faldon-tiles-exclusion-radius-slider');
  if (radWrap) radWrap.style.opacity = poly.ignore3DTilesShadows ? '0.45' : '1';
  if (radSlider) radSlider.disabled = !!poly.ignore3DTilesShadows;
}
window.wpTogglePolyIgnoreTilesShadows = wpTogglePolyIgnoreTilesShadows;

function wpSetPolyTilesExclusionRadius(polyIdx, radiusM) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const clamped = Math.max(3.5, Math.min(150, Number(radiusM) || 3.5));
  poly.tilesExclusionRadiusM = clamped;
  if (poly.roofInfo) {
    poly.roofInfo.tilesExclusionRadiusM = clamped;
  }
  const valEl = document.getElementById('faldon-tiles-exclusion-radius-val');
  if (valEl) valEl.textContent = clamped.toFixed(1) + ' m';
  const sliderEl = document.getElementById('faldon-tiles-exclusion-radius-slider');
  if (sliderEl) sliderEl.value = String(clamped);
  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;
  if (typeof recalculateSolarYield === "function") { try { recalculateSolarYield(true); } catch(_) {} }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Radio de exclusión de malla 3D modificado (' + clamped.toFixed(1) + ' m)');
  }
  if (typeof showToast === 'function') {
    showToast('RADIO EXCLUSIÓN 3D TILES', `Faldón "${poly.name || (polyIdx + 1)}": ignorando sombras de Google 3D Tiles en un radio de ${clamped.toFixed(1)} m.`, 'info', 3000);
  }
}
window.wpSetPolyTilesExclusionRadius = wpSetPolyTilesExclusionRadius;

function wpTogglePolyFollowTerrain(polyIdx, enabled) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  poly.followTerrain = !!enabled;
  if (poly.roofInfo) {
    poly.roofInfo.followTerrain = !!enabled;
  }
  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;
  if (typeof recalculateLayoutAndObstacles === 'function') {
    recalculateLayoutAndObstacles();
  } else if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels();
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Adaptación al relieve del terreno ' + (poly.followTerrain ? 'activada' : 'desactivada'));
  }
  if (typeof showToast === 'function') {
    if (poly.followTerrain) {
      showToast('RELIEVE DEL TERRENO ACTIVADO', `Faldón "${poly.name || (polyIdx + 1)}": cada placa y su estructura se adaptan a la cota real del terreno debajo.`, 'success', 3500);
    } else {
      showToast('PLANO RÍGIDO RESTAURADO', `Faldón "${poly.name || (polyIdx + 1)}": placas alineadas al plano de trabajo uniforme.`, 'info', 2500);
    }
  }
}
window.wpTogglePolyFollowTerrain = wpTogglePolyFollowTerrain;

function wpSnapPolyToSweetSpot(polyIdx, mode) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  if (poly._baselineYieldKwh === undefined && window.RA && window.RA.solarStats && window.RA.solarStats.annualYieldKWh > 0) {
    poly._baselineYieldKwh = window.RA.solarStats.annualYieldKWh;
  }
  if (poly._baselinePanelCount === undefined && poly.roofInfo && poly.roofInfo.panels) {
    poly._baselinePanelCount = poly.roofInfo.panels.length;
  }

  let lat = 40.41;
  if (poly.roofInfo && typeof poly.roofInfo.latDeg === 'number') {
    lat = poly.roofInfo.latDeg;
  } else if (window.solarProjectConfig && typeof window.solarProjectConfig.lat === 'number') {
    lat = window.solarProjectConfig.lat;
  } else if (window.solarProjectConfig && typeof window.solarProjectConfig.latitude === 'number') {
    lat = window.solarProjectConfig.latitude;
  }
  const optAzGeo = (lat >= 0) ? 180 : 0;
  const optTiltSouth = Math.min(35, Math.max(15, Math.round(3.7 + 0.69 * Math.abs(lat))));
  let optTilt = optTiltSouth;
  if (mode === 'tilt_only') {
    const curAz = (typeof poly.modAzimuth === 'number') ? poly.modAzimuth : optAzGeo;
    const azDevRad = ((curAz - optAzGeo) * Math.PI) / 180;
    const azFactor = Math.max(0.38, Math.cos(azDevRad));
    optTilt = Math.max(10, Math.round(optTiltSouth * azFactor));
  }

  poly.arrangementMode = 'custom';
  if (mode !== 'azimuth_only') {
    poly.modTilt = optTilt;
  }
  if (mode !== 'tilt_only') {
    poly.modAzimuth = optAzGeo;
    poly.alignToPlane = false;
  }
  if (!poly.estructura) poly.estructura = { tipo: 'balasto', clearance: 0.20 };
  if (poly.estructura.tipo === 'coplanar') poly.estructura.tipo = 'balasto';

  if (mode !== 'azimuth_only') {
    const tiltNum = document.getElementById("faldon-tilt-num");
    if (tiltNum) tiltNum.value = optTilt;
    const tiltSlider = document.getElementById("faldon-tilt-slider");
    if (tiltSlider) tiltSlider.value = optTilt;
    const tiltLbl = document.getElementById("faldon-tilt-val");
    if (tiltLbl) tiltLbl.textContent = optTilt + "°";
  }

  if (mode !== 'tilt_only') {
    const azNum = document.getElementById("faldon-az-num");
    if (azNum) azNum.value = optAzGeo;
    const azSlider = document.getElementById("faldon-az-slider");
    if (azSlider) azSlider.value = optAzGeo;
    const azLbl = document.getElementById("faldon-az-val");
    if (azLbl) azLbl.textContent = (typeof getAzimuthCardinalShort === 'function' ? getAzimuthCardinalShort(optAzGeo) : 'S');
  }

  if (roofPanelsCache) roofPanelsCache.sig = "";
  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Ángulo clavado en el punto dulce solar');
  }
  if (typeof wpFastRenderSimulatedPanels === "function") wpFastRenderSimulatedPanels(true, polyIdx);
  if (typeof wpUpdateFaldonRowPitchUI === "function") wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
  if (typeof wpPopulateFaldonCard === "function") wpPopulateFaldonCard();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
  if (typeof showStatus === 'function') {
    const azWord = (optAzGeo === 180) ? 'SUR' : 'NORTE';
    const msg = (mode === 'azimuth_only')
      ? `🏆 AZIMUT ÓPTIMO CLAVADO EN ${optAzGeo}° ${azWord}`
      : `🏆 PICO SOLAR CLAVADO EN ${optTilt}° · ${mode === 'tilt_only' ? 'INCLINACIÓN ÓPTIMA' : (optAzGeo + '° ' + azWord)}`;
    showStatus(msg, 2500);
  }
}
window.wpSnapPolyToSweetSpot = wpSnapPolyToSweetSpot;

function wpUpdateLiveSweetSpotTelemetry(polyIdx) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const pInfo = poly.roofInfo;

  const badgeEl = document.getElementById('faldon-live-sweetspot-badge');
  const specEl = document.getElementById('faldon-live-specific-yield');
  const countEl = document.getElementById('faldon-live-panel-count');
  const totalEl = document.getElementById('faldon-live-total-yield');
  const lockChk = document.getElementById('faldon-lock-row-pitch-chk');
  if (lockChk) lockChk.checked = !!poly.lockRowPitch;
  const winSel = document.getElementById('faldon-row-pitch-window-sel');
  if (winSel) winSel.value = String(poly.rowPitchDesignWindowH || 2);
  const ignoreTilesChk = document.getElementById('faldon-ignore-tiles-shadows-chk');
  if (ignoreTilesChk) ignoreTilesChk.checked = !!poly.ignore3DTilesShadows;
  const radExclLive = Math.max(3.5, Number(poly.tilesExclusionRadiusM) || 3.5);
  const radSliderLive = document.getElementById('faldon-tiles-exclusion-radius-slider');
  const radValLive = document.getElementById('faldon-tiles-exclusion-radius-val');
  const radWrapLive = document.getElementById('faldon-tiles-exclusion-radius-wrap');
  if (radSliderLive) { radSliderLive.value = String(radExclLive); radSliderLive.disabled = !!poly.ignore3DTilesShadows; }
  if (radValLive) radValLive.textContent = radExclLive.toFixed(1) + ' m';
  if (radWrapLive) radWrapLive.style.opacity = poly.ignore3DTilesShadows ? '0.45' : '1';
  const followTerChkLive = document.getElementById('faldon-follow-terrain-chk');
  if (followTerChkLive) followTerChkLive.checked = !!poly.followTerrain;

  if (!badgeEl && !specEl && !totalEl) return;

  const stats = (window.RA && window.RA.solarStats) ? window.RA.solarStats : null;
  const totalKwh = (stats && stats.annualYieldKWh > 0) ? Math.round(stats.annualYieldKWh) : 0;
  const hsp = (stats && stats.hsp > 0) ? Math.round(stats.hsp) : 0;
  const curPanels = (pInfo && Array.isArray(pInfo.panels)) ? pInfo.panels.length : 0;

  if (poly._baselineYieldKwh === undefined && totalKwh > 0) {
    poly._baselineYieldKwh = totalKwh;
  }
  if (poly._baselinePanelCount === undefined && curPanels > 0) {
    poly._baselinePanelCount = curPanels;
  }

  let lat = 37.38;
  if (pInfo && typeof pInfo.latDeg === 'number') lat = pInfo.latDeg;
  else if (window.solarProjectConfig && typeof window.solarProjectConfig.latitude === 'number') lat = window.solarProjectConfig.latitude;
  const optTilt = Math.min(35, Math.max(15, Math.round(3.7 + 0.69 * Math.abs(lat))));

  const curTilt = (pInfo && typeof pInfo.moduleTiltDeg === 'number') ? Math.round(pInfo.moduleTiltDeg) : (parseFloat(poly.modTilt) || 0);
  const curAzSur = (pInfo && typeof pInfo.moduleAzimuthDeg === 'number') ? pInfo.moduleAzimuthDeg : 0;
  const isAtPeak = (Math.abs(curTilt - optTilt) <= 2 && Math.abs(curAzSur) <= 5);

  if (specEl) specEl.textContent = (hsp > 0 ? hsp.toLocaleString('es-ES') : '—') + ' kWh/kWp';
  if (countEl) countEl.textContent = String(curPanels);
  if (totalEl) totalEl.textContent = (totalKwh > 0 ? totalKwh.toLocaleString('es-ES') : '—') + ' kWh/a';

  if (badgeEl) {
    const diffKwh = (typeof poly._baselineYieldKwh === 'number') ? (totalKwh - poly._baselineYieldKwh) : 0;
    const diffPanels = (typeof poly._baselinePanelCount === 'number') ? (curPanels - poly._baselinePanelCount) : 0;
    const panelWarn = (diffPanels !== 0) ? ` (${diffPanels > 0 ? '+' : ''}${diffPanels} pl)` : '';

    if (isAtPeak) {
      const signStr = diffKwh >= 0 ? `+${diffKwh.toLocaleString('es-ES')}` : diffKwh.toLocaleString('es-ES');
      badgeEl.innerHTML = `🏆 PICO ÓPTIMO (${optTilt}° S)${diffKwh !== 0 ? ' · ' + signStr + ' kWh' : ''}${panelWarn}`;
      badgeEl.style.background = 'rgba(245, 158, 11, 0.25)';
      badgeEl.style.color = '#FBBF24';
      badgeEl.style.border = '1px solid rgba(245, 158, 11, 0.5)';
    } else if (diffKwh > 0) {
      badgeEl.innerHTML = `🔥 +${diffKwh.toLocaleString('es-ES')} kWh/año${panelWarn}`;
      badgeEl.style.background = 'rgba(16, 185, 129, 0.22)';
      badgeEl.style.color = '#34D399';
      badgeEl.style.border = '1px solid rgba(16, 185, 129, 0.45)';
    } else if (diffKwh < 0) {
      badgeEl.innerHTML = `❄️ ${diffKwh.toLocaleString('es-ES')} kWh/año${panelWarn}`;
      badgeEl.style.background = 'rgba(239, 68, 68, 0.22)';
      badgeEl.style.color = '#F87171';
      badgeEl.style.border = '1px solid rgba(239, 68, 68, 0.45)';
    } else {
      badgeEl.innerHTML = `🎯 Pico local: ${optTilt}° · 180° S`;
      badgeEl.style.background = 'rgba(56, 189, 248, 0.15)';
      badgeEl.style.color = '#38BDF8';
      badgeEl.style.border = '1px solid rgba(56, 189, 248, 0.35)';
    }
  }
}
window.wpUpdateLiveSweetSpotTelemetry = wpUpdateLiveSweetSpotTelemetry;

function wpCommitPolyTilt(polyIdx) {
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Inclinación de módulo fijada');
  }
  if (typeof recalculateSolarYield === 'function') recalculateSolarYield(true);
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
}
window.wpCommitPolyTilt = wpCommitPolyTilt;

function wpSetPolyTilt(polyIdx, val) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  WP.polylines[polyIdx].modTilt = val;
  WP.selectedPolyIdx = polyIdx;
  if (roofPanelsCache) roofPanelsCache.sig = "";
  startSolarPanelsSimulation();
  if (typeof wpUpdateLayoutFastMetrics === "function") wpUpdateLayoutFastMetrics();
}

function wpSetPolyStructure(polyIdx, val) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  poly.structureType = val;
  WP.selectedPolyIdx = polyIdx;

  const isTri30 = (val === 'triangles_30');
  const isTri15EW = (val === 'triangles_15_ew' || val === 'pergola_ew');
  const isTriCustom = (val === 'triangles_custom');
  const isTri = isTri30 || isTri15EW || isTriCustom || val.includes('triangle');
  const isPergola = (val === 'pergola' || val === 'pergola_ew');
  const isSunfer38V = (val === 'sunfer_38v');
  const isBallastBlocks = (val === 'ballast_blocks');
  const isCoplanar = !isTri && !isPergola && !isSunfer38V && !isBallastBlocks;

  if (isSunfer38V) {
    poly.estructura = { tipo: 'sunfer_38v', clearance: 3.00, subtype: 'ground_concrete' };
    poly.structureType = 'sunfer_38v';
    poly.arrangementMode = 'custom';
    poly.modTilt = 20;
    if (poly.modAzimuth === 'auto' || poly.modAzimuth === undefined) poly.modAzimuth = 180;
  } else if (isPergola) {
    const curH = (poly.estructura && poly.estructura.clearance > 0) ? poly.estructura.clearance : 1.80;
    if (val === 'pergola_ew') {
      poly.estructura = { tipo: 'pergola', clearance: curH, subtype: 'east_west' };
      poly.pergolaSubtype = 'spaced_rows';
      poly.structureType = 'pergola_ew';
      poly.arrangementMode = 'custom';
      poly.modTilt = 15;
      poly.modAzimuth = 90;
    } else {
      const rawSubP = poly.pergolaSubtype || (poly.estructura && poly.estructura.subtype) || 'continuous';
      const curSub = (rawSubP === 'spaced_rows') ? 'spaced_rows' : 'continuous';
      poly.estructura = { tipo: 'pergola', clearance: curH, subtype: curSub };
      poly.pergolaSubtype = curSub;
      poly.structureType = 'pergola';
      if (poly.modTilt === undefined || poly.modTilt === null) poly.modTilt = 'auto';
      if (poly.modAzimuth === undefined) poly.modAzimuth = 'auto';
    }
  } else if (isBallastBlocks) {
    const curTilt = (typeof poly.modTilt === 'number' && poly.modTilt > 0) ? poly.modTilt : 10;
    poly.estructura = {
      tipo: 'balasto_bloques',
      clearance: 0.10,
      subtype: 'concrete_blocks',
      blocksPerPanel: poly.blocksPerPanel || 2
    };
    poly.structureType = 'ballast_blocks';
    poly.arrangementMode = 'custom';
    poly.modTilt = curTilt;
    if (poly.modAzimuth === 'auto' || poly.modAzimuth === undefined) poly.modAzimuth = 180;
  } else if (isCoplanar) {
    poly.estructura = { tipo: 'coplanar', clearance: 0.05 };
    poly.arrangementMode = 'coplanar';
    poly.modTilt = 'auto';
    poly.modAzimuth = 'auto';
  } else if (isTri15EW) {
    poly.estructura = { tipo: 'balasto', clearance: 0.20, subtype: 'east_west' };
    poly.arrangementMode = 'custom';
    poly.modTilt = 15;
    poly.modAzimuth = 90;
  } else if (isTriCustom) {
    // Triangulos con angulo adaptable
    const currentTilt = (typeof poly.modTilt === 'number' && poly.modTilt > 0) ? poly.modTilt : 20;
    poly.estructura = { tipo: 'balasto', clearance: 0.25, subtype: 'custom_tilt' };
    poly.arrangementMode = 'custom';
    poly.modTilt = currentTilt;
    if (poly.modAzimuth === 'auto' || poly.modAzimuth === undefined) poly.modAzimuth = 180;
  } else {
    // Triangulos 30 Cubierta Plana
    poly.estructura = { tipo: 'balasto', clearance: 0.25, subtype: 'south' };
    poly.arrangementMode = 'solar_optimal';
    poly.modTilt = 30;
    poly.modAzimuth = 180;
  }

  // Sincronizar UI de altura de pergola y bloques de lastre
  const pergolaRow = document.getElementById('faldon-pergola-row');
  if (pergolaRow) {
    pergolaRow.style.display = isPergola ? 'flex' : 'none';
    if (isPergola) {
      const hInput = document.getElementById('faldon-pergola-h');
      if (hInput) hInput.value = (poly.estructura && poly.estructura.clearance) ? poly.estructura.clearance : 1.80;
      const subSel = document.getElementById('faldon-pergola-subtype');
      if (subSel) {
        const rawSubUi = poly.pergolaSubtype || (poly.estructura && poly.estructura.subtype) || 'continuous';
        subSel.value = (rawSubUi === 'spaced_rows') ? 'spaced_rows' : 'continuous';
      }
    }
  }

  const ballastRow = document.getElementById('faldon-ballast-row');
  if (ballastRow) {
    ballastRow.style.display = isBallastBlocks ? 'flex' : 'none';
    if (isBallastBlocks) {
      const bCountSel = document.getElementById('faldon-ballast-blocks-count');
      if (bCountSel) bCountSel.value = poly.blocksPerPanel || 2;
    }
  }

  if (isCoplanar || isTri15EW) {
    poly.lockRowPitch = false;
    poly.lockedRowPitchM = 0;
    delete poly.manualClearSpacingM;
  }

  // Purgar caché de geometría de paneles y regenerar
  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }

  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    if (poly.roofInfo && poly.lockRowPitch && typeof poly.manualClearSpacingM === 'number' && poly.roofInfo.rowPitch > 0) {
      poly.lockedRowPitchM = poly.roofInfo.rowPitch;
    }
  }

  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Estructura de montaje modificada');
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels();
  }

  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpUpdateFaldonRowPitchUI === 'function') wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpSyncEstructuraUI === 'function') wpSyncEstructuraUI();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }

  const names = {
    coplanar_teja: 'COPLANAR TEJA',
    coplanar_chapa: 'COPLANAR CHAPA / SÁNDWICH',
    triangles_30: 'TRIÁNGULOS 30º SUR',
    triangles_15_ew: 'ESTRUCTURA 15º ESTE-OESTE',
    triangles_custom: `TRIÁNGULOS ADAPTABLES (${poly.modTilt}°)`,
    pergola: 'PÉRGOLA ELEVADA'
  };
  if (typeof showStatus === 'function') {
    showStatus(`<i data-lucide="check" class="icon-sm"></i> ESTRUCTURA APLICADA: ${names[val] || val.toUpperCase()} (Tilt: ${poly.modTilt}°)`, 3000);
  }
}

function wpSetPolyPergolaHeight(polyIdx, val) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const h = Math.max(0.5, Math.min(5.0, parseFloat(val) || 1.80));
  if (!poly.estructura) poly.estructura = { tipo: 'pergola', clearance: h };
  else {
    poly.estructura.tipo = 'pergola';
    poly.estructura.clearance = h;
  }
  poly.structureType = 'pergola';

  const p2H = document.getElementById('cfg-p2-estructura-h');
  if (p2H) p2H.value = h.toFixed(2);
  const p1H = document.getElementById('faldon-pergola-h');
  if (p1H) p1H.value = h.toFixed(2);

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }
  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Altura de pérgola modificada');
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels();
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof showToast === 'function') showToast('PÉRGOLA ELEVADA', `Altura libre actualizada a ${h.toFixed(2)} m.`, 'info', 2000);
}
window.wpSetPolyPergolaHeight = wpSetPolyPergolaHeight;

function wpSetPolyPergolaSubtype(polyIdx, val) {
  if (polyIdx === undefined || polyIdx === null) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const sub = (val === 'spaced_rows') ? 'spaced_rows' : 'continuous';
  if (!poly.estructura) poly.estructura = { tipo: 'pergola', clearance: 1.80, subtype: sub };
  else {
    poly.estructura.tipo = 'pergola';
    poly.estructura.subtype = sub;
  }
  poly.pergolaSubtype = sub;

  const sel = document.getElementById('faldon-pergola-subtype');
  if (sel) sel.value = sub;

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
    roofPanelsCache.sig = '';
    roofPanelsCache.data = null;
  }
  if (typeof computeSinglePolylineRoofInfo === 'function') {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Tipo de cubierta de pérgola modificada');
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels();
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpUpdateFaldonRowPitchUI === 'function') wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof showToast === 'function') {
    const lbl = (sub === 'spaced_rows') ? 'Filas independientes con pasillo' : 'Tejadillo continuo';
    showToast('PÉRGOLA', `Tipo de cubierta: ${lbl}`, 'info', 2000);
  }
}
window.wpSetPolyPergolaSubtype = wpSetPolyPergolaSubtype;

function wpApplyPolyStructureToAll(sourcePolyIdx) {
  if (!WP.polylines || !WP.polylines[sourcePolyIdx]) return;
  const srcPoly = WP.polylines[sourcePolyIdx];
  const targetStructureType = srcPoly.structureType || 'coplanar_teja';
  const targetEstructura = srcPoly.estructura ? JSON.parse(JSON.stringify(srcPoly.estructura)) : { tipo: 'coplanar', clearance: 0.05 };
  const targetArrangementMode = srcPoly.arrangementMode || 'coplanar';
  const targetModTilt = srcPoly.modTilt !== undefined ? srcPoly.modTilt : 'auto';
  const targetModAzimuth = srcPoly.modAzimuth !== undefined ? srcPoly.modAzimuth : 'auto';

  if (typeof roofPanelsCache !== "undefined" && roofPanelsCache) {
    roofPanelsCache.sig = "";
    roofPanelsCache.data = null;
  }

  WP.polylines.forEach(poly => {
    poly.structureType = targetStructureType;
    poly.estructura = JSON.parse(JSON.stringify(targetEstructura));
    poly.arrangementMode = targetArrangementMode;
    poly.modTilt = targetModTilt;
    poly.modAzimuth = targetModAzimuth;
    if (typeof computeSinglePolylineRoofInfo === "function") {
      poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    }
  });

  if (typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap('Estructura de montaje aplicada a todos los faldones');
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') {
    wpFastRenderSimulatedPanels();
  }
  if (typeof wpUpdateLayoutFastMetrics === 'function') wpUpdateLayoutFastMetrics();
  if (typeof wpPopulateFaldonCard === 'function') wpPopulateFaldonCard();
  if (typeof wpSyncEstructuraUI === 'function') wpSyncEstructuraUI();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }

  const names = {
    coplanar_teja: 'COPLANAR TEJA',
    coplanar_chapa: 'COPLANAR CHAPA / SÁNDWICH',
    triangles_30: 'TRIÁNGULOS 30º SUR',
    triangles_15_ew: 'ESTRUCTURA 15º ESTE-OESTE',
    triangles_custom: 'TRIÁNGULOS ADAPTABLES',
    pergola: 'PÉRGOLA ELEVADA'
  };
  if (typeof showStatus === 'function') {
    showStatus(`<i data-lucide="check" class="icon-sm"></i> ESTRUCTURA ${names[targetStructureType] || targetStructureType.toUpperCase()} APLICADA A TODOS LOS FALDONES`, 3000);
  }
}
window.wpApplyPolyStructureToAll = wpApplyPolyStructureToAll;

function wpSetPolyAzimuth(polyIdx, val) {
  wpSetPolyAzimuthRealtime(polyIdx, val);
}

function wpGenerateAllPolylinesPanels() {
  if (roofPanelsCache) roofPanelsCache.sig = "";
  if (WP && WP.polylines) {
    WP.polylines.forEach(poly => {
      poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    });
  }
  startSolarPanelsSimulation();
  wpUpdateStep3UI();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
  showStatus("TODAS LAS CUBIERTAS RECALCULADAS CON SUS CONFIGURACIONES INDIVIDUALES", 2500);
}

function wpSyncStep3Metrics() {
  wpUpdateStep3UI();
}

var userPanelOrientationPref = "portrait";

function wpSetPanelOrientation(orientation) {
  if (WP.selectedPolyIdx >= 0 && WP.polylines && WP.polylines[WP.selectedPolyIdx]) {
    wpSetPolyOrientation(WP.selectedPolyIdx, orientation);
  } else {
    userPanelOrientationPref = orientation;
    wpGenerateAllPolylinesPanels();
  }
}

function wpUpdateCanvasHUD() {
  const hud = document.getElementById('ra-canvas-hud');
  const modeIcon = document.getElementById('hud-mode-icon');
  const modeText = document.getElementById('hud-mode-text');
  const ptsBadge = document.getElementById('hud-points-badge');
  if (!hud) return;

  if (WP.mode === 'define-plane') {
    hud.style.display = 'flex';
    if (modeIcon) modeIcon.innerHTML = '<i data-lucide=\"target\" class=\"icon-sm\"></i>'; if(window.lucide) lucide.createIcons();
    if (modeText) modeText.textContent = 'DEFINIENDO PLANO (3 PTOS)';
    if (ptsBadge) ptsBadge.textContent = WP.planePts.length + ' / 3 PTOS';
  } else if (WP.mode === 'draw-poly') {
    hud.style.display = 'flex';
    if (modeIcon) modeIcon.innerHTML = '<i data-lucide=\"edit-2\" class=\"icon-sm\"></i>'; if(window.lucide) lucide.createIcons();
    if (modeText) modeText.textContent = 'DIBUJO DE POLILÍNEA';
    if (ptsBadge) ptsBadge.textContent = WP.activePolyPts.length + ' PTOS';
  } else {
    hud.style.display = 'none';
  }
}

function wpCancelCurrentMode() {
  WP.selectedVtxIdx = -1;
  if (WP.mode !== 'idle' || (Array.isArray(WP.activePolyPts) && WP.activePolyPts.length > 0)) {
    wpSetMode('idle');
    wpClearEntGroup('planePreview');
    wpClearEntGroup('activePoly');
    WP.planePts = [];
    WP.activePolyPts = [];
    if (typeof polygonPoints !== 'undefined') polygonPoints = [];
    if (typeof window !== 'undefined') window.polygonPoints = [];

    // Limpieza de entidad dinámica CallbackProperty activa en dibujo
    if (typeof activeShapeEntity !== 'undefined' && activeShapeEntity) {
      try {
        if (typeof viewer !== 'undefined' && viewer && viewer.entities) viewer.entities.remove(activeShapeEntity);
      } catch(e) {}
      activeShapeEntity = undefined;
      if (typeof window !== 'undefined') window.activeShapeEntity = undefined;
    }

    // Si se estaba dibujando huella de edificio
    if (typeof cancelActiveBuilding === 'function' && (WP.mode === 'draw-building' || (typeof activeBuildingPts !== 'undefined' && activeBuildingPts && activeBuildingPts.length > 0))) {
      try { cancelActiveBuilding(); } catch(e) {}
    }

    const confBar = document.getElementById('ra-confirm-bar');
    if (confBar) {
      confBar.style.display = 'none';
      confBar.classList.remove('open');
    }

    const cancelBldBtn = document.getElementById('btn-cancel-building-panel');
    if (cancelBldBtn) cancelBldBtn.style.display = 'none';

    if (typeof bldFootprintState !== 'undefined' && bldFootprintState && bldFootprintState.editing) {
      if (typeof toggleBuildingFootprintEditing === 'function') toggleBuildingFootprintEditing(false);
      bldFootprintState.editing = false;
    }

    wpUpdateUI();
    if (typeof showStatus === 'function') showStatus('OPERACIÓN CANCELADA', 1500);
    if (typeof viewer !== 'undefined' && viewer.scene) viewer.scene.requestRender();
  }
}
window.wpCancelCurrentMode = wpCancelCurrentMode;
window.wpCancelDrawPoly = wpCancelCurrentMode;

let _wpUpdateUiRaf = null;
function wpUpdateUI(immediate) {
  const forceSync = (immediate === true);
  // Durante arrastre activo de gizmo 3D, evitar reconstruir el DOM lateral a 60 FPS (se actualiza al soltar)
  if (!forceSync && typeof universalGizmoState !== 'undefined' && universalGizmoState && universalGizmoState.active) {
    return;
  }
  if (!forceSync && typeof requestAnimationFrame === 'function') {
    if (_wpUpdateUiRaf) return;
    _wpUpdateUiRaf = requestAnimationFrame(() => {
      _wpUpdateUiRaf = null;
      _wpUpdateUINow();
    });
    return;
  }
  if (_wpUpdateUiRaf) {
    cancelAnimationFrame(_wpUpdateUiRaf);
    _wpUpdateUiRaf = null;
  }
  _wpUpdateUINow();
}

// Coalescer global de lucide.createIcons(): evita múltiples escaneos completos del DOM y forced reflows en el mismo fotograma
function _installLucideCoalescer() {
  if (typeof window === 'undefined' || !window.lucide || typeof window.lucide.createIcons !== 'function' || window.lucide._raCoalesced) return;
  const _origCreateIcons = window.lucide.createIcons.bind(window.lucide);
  let _lucideRaf = null;
  window.lucide.createIcons = function(opts) {
    if (opts && opts.root) return _origCreateIcons(opts);
    if (_lucideRaf) return;
    _lucideRaf = requestAnimationFrame(() => {
      _lucideRaf = null;
      try { _origCreateIcons(); } catch (_) {}
    });
  };
  window.lucide._raCoalesced = true;
}
_installLucideCoalescer();
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && document.readyState !== 'complete') {
  document.addEventListener('DOMContentLoaded', _installLucideCoalescer, { once: true });
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined' && document.readyState !== 'complete') {
  window.addEventListener('load', _installLucideCoalescer, { once: true });
}

function _wpUpdateUINow() {
  const plane = wpGetActivePlane();
  const badge = document.getElementById('wp-plane-status-badge');
  const activeInfo = document.getElementById('wp-plane-active-info');
  const planesSelectorContainer = document.getElementById('wp-planes-selector-container');
  const planesDropdown = document.getElementById('wp-planes-dropdown');
  const planesCountBadge = document.getElementById('wp-planes-count-badge');
  const btnDraw = document.getElementById('btn-draw-polyline');
  const btnCreate = document.getElementById('btn-create-workplane');

  // Actualizar estado del Plano de Trabajo
  if (badge) {
    if (plane) {
      badge.textContent = 'PLANO ACTIVO';
      badge.style.background = 'rgba(16,185,129,0.25)';
      badge.style.color = '#10b981';
    } else {
      badge.textContent = 'SIN PLANO';
      badge.style.background = 'rgba(239,68,68,0.25)';
      badge.style.color = '#ef4444';
    }
  }

  // Multiplano: Actualizar selector desplegable
  if (planesSelectorContainer && planesDropdown) {
    if (WP.planes.length > 0) {
      planesSelectorContainer.style.display = 'block';
      if (planesCountBadge) planesCountBadge.textContent = WP.planes.length + (WP.planes.length === 1 ? ' Plano' : ' Planos');
      planesDropdown.innerHTML = WP.planes.map((p, idx) => 
        '<option value="' + idx + '"' + (idx === WP.activePlaneIdx ? ' selected' : '') + '>' +
          (idx === WP.activePlaneIdx ? '<i data-lucide=\"star\" class=\"icon-sm\"></i> ' : '') + p.name + ' · ' + (typeof p.tiltDeg === 'number' ? p.tiltDeg.toFixed(1) : '—') + '° (' + getAzimuthCardinal(p.azimuthDeg) + ')' +
        '</option>'
      ).join('');
    } else {
      planesSelectorContainer.style.display = 'none';
    }
  }

  if (activeInfo) {
    activeInfo.style.display = plane ? 'block' : 'none';
    if (plane) {
      const nameLbl = document.getElementById('wp-plane-name-lbl');
      const tiltLbl = document.getElementById('wp-plane-tilt-lbl');
      const azLbl = document.getElementById('wp-plane-az-lbl');
      if (nameLbl) nameLbl.textContent = plane.name;
      if (tiltLbl) tiltLbl.textContent = (typeof plane.tiltDeg === 'number' ? plane.tiltDeg.toFixed(1) : '—') + '°';
      if (azLbl) azLbl.textContent = (typeof plane.azimuthDeg === 'number' ? plane.azimuthDeg.toFixed(1) : '—') + '° (' + getAzimuthCardinal(plane.azimuthDeg) + ')';
      
      const vtxToggleBtn = document.getElementById('wp-btn-toggle-plane-vtx');
      if (vtxToggleBtn) {
        const isShown = (WP.showPlaneVertices !== false);
        vtxToggleBtn.innerHTML = isShown ? '<i data-lucide=\"eye-off\" class=\"icon-sm\"></i> OCULTAR VÉRTICES' : '<i data-lucide=\"eye\" class=\"icon-sm\"></i> MOSTRAR VÉRTICES';
        vtxToggleBtn.style.color = isShown ? '#94A3B8' : '#38BDF8';
        vtxToggleBtn.style.borderColor = isShown ? 'rgba(255,255,255,0.15)' : 'rgba(56,189,248,0.4)';
      }
    }
  }

  // Selector de modo de ejes (Opcion B + D)
  const axisSel = document.getElementById("wp-axis-mode-selector");
  if (axisSel) {
    axisSel.style.display = plane ? "block" : "none";
    if (plane) {
      const curMode = WP.axisMode || "p1p2";
      ["p1p2","p1p3","auto"].forEach(function(m) {
        const btn = document.getElementById("wp-axis-btn-" + m);
        if (btn) {
          btn.style.background  = (m === curMode) ? "rgba(245,158,11,0.35)" : "rgba(0,0,0,0.35)";
          btn.style.borderColor = (m === curMode) ? "var(--amber-400)"       : "rgba(255,255,255,0.15)";
          btn.style.color       = (m === curMode) ? "var(--amber-400)"       : "var(--text-slate-300)";
          btn.style.fontWeight  = (m === curMode) ? "bold"                   : "normal";
        }
      });
    }
  }
  // Habilitar botón de polilíneas (siempre clicable para auto-crear plano o guiar)
  if (btnDraw) {
    const hasBuilding = (typeof buildings !== 'undefined' && Array.isArray(buildings) && buildings.length > 0);
    btnDraw.disabled = false;
    btnDraw.style.opacity = (plane || hasBuilding) ? '1' : '0.65';
    btnDraw.style.cursor = 'pointer';
    if (WP.mode === 'draw-poly') {
      btnDraw.innerHTML = '<i data-lucide=\"edit-2\" class=\"icon-sm\"></i> DIBUJANDO... (CLIC EN EL PLANO)'; if(window.lucide) lucide.createIcons();
      btnDraw.style.background = 'var(--grad-emerald)';
    } else {
      btnDraw.innerHTML = '<i data-lucide=\"edit-2\" class=\"icon-sm\"></i> DIBUJAR POLILÍNEA EN PLANO'; if(window.lucide) lucide.createIcons();
      btnDraw.style.background = 'var(--grad-amber)';
    }
  }

  // Actualizar estado de botones Cerrar / Extruir
  const btnClosePoly = document.getElementById('btn-close-polyline');
  const isPolyDrawing = (WP.mode === 'draw-poly' || WP.mode === 'draw-building');
  const isBldEditing = (typeof bldFootprintState !== 'undefined' && bldFootprintState && bldFootprintState.editing);
  const canClosePoly = isPolyDrawing || isBldEditing;
  if (btnClosePoly) {
    btnClosePoly.disabled = !canClosePoly;
    btnClosePoly.classList.toggle('active-cta', canClosePoly && (WP.activePolyPts.length >= 3 || isBldEditing));
    btnClosePoly.style.opacity = canClosePoly ? '1' : '0.72';
  }
  const btnFinishBld = document.getElementById('btn-finish-building-panel');
  const isBldDrawing = (WP.mode === 'draw-building' || WP.mode === 'draw-building-rect' || WP.mode === 'draw-building-l' || isBldEditing);
  if (btnFinishBld) {
    btnFinishBld.disabled = !isBldDrawing;
    btnFinishBld.classList.toggle('active-cta', isBldDrawing);
  }

  // Actualizar contadores y reporte de polilíneas
  const vtxCount = WP.activePolyPts.length;
  setElemText('brush-point-count', vtxCount + ' PUNTOS');
  const _curPolyPts = (typeof polygonPoints !== 'undefined' && Array.isArray(polygonPoints)) ? polygonPoints.length : ((typeof window !== 'undefined' && window.polygonPoints && Array.isArray(window.polygonPoints)) ? window.polygonPoints.length : (WP.polylines && WP.polylines[0] ? WP.polylines[0].points.length : vtxCount));
  setElemText('edit-total-vertices', _curPolyPts);

  // Actualizar estadísticas de la tarjeta de trazado (Polilínea activa/seleccionada)
  const curPoly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (curPoly) {
    setElemText('brush-surface-type', '#' + (WP.selectedPolyIdx + 1));
    let perim = 0;
    for (let i = 0; i < curPoly.points.length; i++) {
      const next = (i + 1) % curPoly.points.length;
      perim += Cesium.Cartesian3.distance(curPoly.points[i], curPoly.points[next]);
    }
    setElemText('brush-perimeter', perim.toFixed(2) + ' m');
    const safeCurArea = (typeof curPoly.area === 'number')
      ? curPoly.area
      : (typeof wpPolylineArea3D === 'function' && curPoly.points && curPoly.points.length >= 3 ? (wpPolylineArea3D(curPoly.points) || 0) : 0);
    setElemText('brush-area', safeCurArea.toFixed(1) + ' m²');
  } else if (WP.activePolyPts.length > 0) {
    setElemText('brush-surface-type', '#' + (WP.polylines.length + 1) + ' (en curso)');
    let perim = 0;
    for (let i = 0; i < WP.activePolyPts.length - 1; i++) {
      perim += Cesium.Cartesian3.distance(WP.activePolyPts[i], WP.activePolyPts[i+1]);
    }
    setElemText('brush-perimeter', perim.toFixed(2) + ' m');
    setElemText('brush-area', (wpPolylineArea3D(WP.activePolyPts) || 0).toFixed(1) + ' m²');
  } else {
    setElemText('brush-surface-type', '#1');
    setElemText('brush-perimeter', '0.00 m');
    setElemText('brush-area', '0 m²');
  }

  // Actualizar selector desplegable de polilíneas (Paso 1 y Paso 3) y panel de vértices
  const polyDropdownContainer = document.getElementById('wp-polylines-selector-container');
  const polyDropdown = document.getElementById('wp-polylines-dropdown');
  const polyCountBadge = document.getElementById('wp-polylines-count-badge');
  // [REFACTOR] step3-poly-selector-container/dropdown eliminados en master-detail refactor
  const vtxManagerContainer = document.getElementById('wp-vertices-manager-container');
  const vtxTable = document.getElementById('wp-vertices-list-table');

  if (polyDropdownContainer && polyDropdown) {
    const unselectedOptP1 = (WP.selectedPolyIdx === -1)
      ? '<option value="-1" disabled selected>— Sin faldón en plano activo —</option>'
      : '';
    const optionsHtml = unselectedOptP1 + WP.polylines.map((poly, idx) => {
      const pName = poly.name || ('Faldon #' + (idx + 1));
      const planeTag = (typeof poly.planeIdx === 'number' && WP.planes && WP.planes[poly.planeIdx])
        ? ' [' + (WP.planes[poly.planeIdx].name || ('Plano #' + (poly.planeIdx + 1))) + ']'
        : '';
      const pArea = (typeof poly.area === 'number')
        ? poly.area
        : (typeof wpPolylineArea3D === 'function' && poly.points && poly.points.length >= 3 ? (wpPolylineArea3D(poly.points) || 0) : 0);
      return '<option value="' + idx + '"' + (idx === WP.selectedPolyIdx ? ' selected' : '') + '>' +
        (idx === WP.selectedPolyIdx ? '<i data-lucide=\"star\" class=\"icon-sm\"></i> ' : '') + pName + planeTag + ' (' + poly.points.length + ' vtx · ' + pArea.toFixed(1) + ' m²)' +
      '</option>';
    }).join('');

    if (WP.polylines.length > 0) {
      polyDropdownContainer.style.display = 'block';
      if (polyCountBadge) polyCountBadge.textContent = WP.polylines.length + (WP.polylines.length === 1 ? ' POLILÍNEA' : ' POLILÍNEAS');
      polyDropdown.innerHTML = optionsHtml;
      const btnInsPt = document.getElementById('wp-btn-insert-poly-point');
      if (btnInsPt) {
        const isInsActive = (WP.mode === 'insert-poly-vtx');
        btnInsPt.style.background = isInsActive ? '#F59E0B' : 'rgba(245,158,11,0.12)';
        btnInsPt.style.color = isInsActive ? '#FFFFFF' : '#F59E0B';
        btnInsPt.style.borderColor = isInsActive ? '#D97706' : 'rgba(245,158,11,0.35)';
      }
    } else {
      polyDropdownContainer.style.display = 'none';
    }


  }

  const selectedPoly = (WP.polylines && WP.selectedPolyIdx >= 0) ? WP.polylines[WP.selectedPolyIdx] : null;
  if (vtxManagerContainer && vtxTable) {
    if (selectedPoly && selectedPoly.points && selectedPoly.points.length > 0) {
      vtxManagerContainer.style.display = 'block';
      const rows = selectedPoly.points.map((pt, vi) => {
        const isSel = vi === WP.selectedVtxIdx;
        return '<div onclick="wpSelectVertex(' + vi + ')" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:' + (isSel ? 'rgba(232, 162, 4,0.12)' : '#f3f5f8') + ';border-radius:6px;border:1px solid ' + (isSel ? '#e8a204' : '#dfe3e8') + ';font-size: 10px;transition:all 0.15s;">' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<span style="display:inline-block;width:14px;height:14px;line-height:14px;text-align:center;border-radius:3px;background:' + (isSel ? '#e8a204' : '#ebedf0') + ';color:' + (isSel ? '#ffffff' : '#382a21') + ';font-weight:bold;font-size: 10px;border:1px solid ' + (isSel ? '#e8a204' : '#dfe3e8') + ';">' + (vi + 1) + '</span>' +
            '<span style="color:' + (isSel ? '#e8a204' : '#382a21') + ';font-weight:bold;">Vértice ' + (vi + 1) + '</span>' +
          '</div>' +
          '<div style="font-family:monospace;font-size: 10px;color:#57606a;">' +
            'X: ' + pt.x.toFixed(1) + ' | Y: ' + pt.y.toFixed(1) + ' | Z: ' + pt.z.toFixed(1) +
          '</div>' +
        '</div>';
      }).join('');
      vtxTable.innerHTML = rows;
    } else {
      vtxManagerContainer.style.display = 'none';
      vtxTable.innerHTML = '';
    }
    wpSyncVertexInputs();
  }
  
    wpUpdateCanvasHUD();
  const nextStepBtn = document.getElementById('wp-goto-step-2-btn');
  if (nextStepBtn) {
    nextStepBtn.disabled = !plane;
    nextStepBtn.style.opacity = plane ? '1' : '0.4';
    nextStepBtn.style.cursor = plane ? 'pointer' : 'not-allowed';
  }
  wpSyncStep3Metrics();
  // Estructura paramétrica del faldón activo → selector del Paso 2
  if (typeof wpSyncEstructuraUI === 'function') wpSyncEstructuraUI();
  // Autoguardado con debounce tras cada actualización de UI/estado (P0 sesión)
  if (typeof wpAutoSaveProjectDebounced === 'function') wpAutoSaveProjectDebounced();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  const report = document.getElementById('wp-polyline-list-report');
  if (report) {
    if (WP.polylines.length === 0) {
      report.innerHTML = '<div style="font-size: 10px;color:#57606a;padding:4px 0;">Sin polilíneas cerradas en esta sesión.</div>';
    } else {
      const totalArea = WP.polylines.reduce((s, p) => s + p.area, 0);
      const rows = WP.polylines.map((poly, i) => {
        const isSel = i === WP.selectedPolyIdx;
        const strColor = getPolylineStringColor(i);
        return '<div onclick="wpSelectPolyline(' + i + ')" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:5px 8px;background:' + (isSel ? 'rgba(232, 162, 4,0.10)' : '#f3f5f8') + ';border-radius:6px;margin-bottom:3px;font-size: 10px;border:1px solid ' + (isSel ? '#e8a204' : '#dfe3e8') + ';transition:all 0.15s ease;">' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + strColor + ';box-shadow:0 0 4px ' + strColor + ';"></span>' +
            '<span style="color:' + (isSel ? '#e8a204' : '#382a21') + ';font-weight:bold;">' + (isSel ? '<i data-lucide=\"star\" class=\"icon-sm\"></i> ' : '') + poly.name + '</span>' +
          '</div>' +
          '<span style="color:' + (isSel ? '#382a21' : '#57606a') + ';font-weight:' + (isSel ? '700' : 'normal') + ';">' + poly.points.length + ' vtx · ' + poly.area.toFixed(1) + ' m²</span>' +
        '</div>';
      }).join('');
      report.innerHTML =
        '<div style="margin-top:4px;padding:5px 8px;background:#ebedf0;border-radius:6px;border:1px solid #dfe3e8;font-size: 10px;color:#382a21;font-weight:bold;display:flex;justify-content:space-between;align-items:center;">' +
          '<span>' + WP.polylines.length + ' FALDÓN' + (WP.polylines.length === 1 ? '' : 'ES') + ' · CLIC PARA ENFOCAR</span>' +
          '<span style="color:#059669;">' + totalArea.toFixed(1) + ' m² TOTAL</span>' +
        '</div>' +
        '<div style="margin-top:4px;max-height:110px;overflow-y:auto;">' + rows + '</div>';
    }
  }

  // Actualizar datos de navegación
  const currentCamera = typeof viewer !== 'undefined' && viewer ? viewer.camera : (window.viewer ? window.viewer.camera : null);
  if (currentCamera && currentCamera.positionCartographic) {
    const lat = Cesium.Math.toDegrees(currentCamera.positionCartographic.latitude);
    const lon = Cesium.Math.toDegrees(currentCamera.positionCartographic.longitude);
    const alt = Math.round(currentCamera.positionCartographic.height);
    const head = Math.round(Cesium.Math.toDegrees(currentCamera.heading));
    const pitch = Math.round(Cesium.Math.toDegrees(currentCamera.pitch));
    setElemText('nav-info-lat', lat.toFixed(4) + '° N');
    setElemText('nav-info-lon', lon.toFixed(4) + '° E');
    setElemText('nav-info-alt', alt + ' m');
    setElemText('nav-info-orient', head + '° / ' + pitch + '°');
  }

  // ── Gating Visual AAA: Apagar botones no operativos en la fase actual ──
  wpUpdateControlsAvailability();
}

function wpUpdateControlsAvailability() {
  const hasPlane = (typeof WP !== 'undefined' && WP && Array.isArray(WP.planes) && WP.planes.length > 0);
  const hasPolys = (typeof WP !== 'undefined' && WP && Array.isArray(WP.polylines) && WP.polylines.length > 0);
  const hasPanels = (
    (typeof window !== 'undefined' && Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0) ||
    (typeof simulatedPanelEntities !== 'undefined' && Array.isArray(simulatedPanelEntities) && simulatedPanelEntities.length > 0) ||
    (hasPolys && WP.polylines.some(p => p && p.roofInfo && Array.isArray(p.roofInfo.panels) && p.roofInfo.panels.length > 0))
  );

  // 1. Botón Flotante Simulación Solar: Siempre accesible para permitir control horario del sol
  const solarFab = document.getElementById('ra-solar-fab-btn');
  if (solarFab) {
    solarFab.classList.remove('hud-btn-disabled');
    solarFab.title = 'Expandir Simulación Solar y Sombras 3D [H]';
  }

  // 2. Botón Flotante Árbol BIM: Requiere al menos un plano de trabajo, cubierta, edificio o paneles
  const hasBuildings = (typeof buildings !== 'undefined' && Array.isArray(buildings) && buildings.length > 0);
  const hasObstacles = (typeof obstacles !== 'undefined' && Array.isArray(obstacles) && obstacles.length > 0);

  const bomFab = document.getElementById('ra-bom-fab-btn');
  if (bomFab) {
    if (hasPlane || hasPolys || hasBuildings || hasPanels || hasObstacles) {
      bomFab.classList.remove('hud-btn-disabled');
      bomFab.title = 'Árbol de Proyecto BIM & Mediciones [BOM]';
    } else {
      bomFab.classList.add('hud-btn-disabled');
      bomFab.title = 'Árbol BIM: Define un plano de trabajo en el Paso 1 para ver mediciones';
    }
  }

  // 3. Botones y Telemetría del HUD Solar (#ra-solar-time-hud)
  const btnHeatmap = document.getElementById('btn-shadow-mode-heatmap');
  if (btnHeatmap) {
    btnHeatmap.classList.toggle('hud-btn-disabled', !hasPanels);
    btnHeatmap.title = hasPanels 
      ? 'Mapa de calor anual: Pérdidas acumuladas por sombra (CTE DB-HE5)' 
      : 'Mapa de calor: Requiere generar paneles fotovoltaicos primero';
  }

  const btnMlpe = document.getElementById('btn-shadow-mode-mlpe');
  if (btnMlpe) {
    btnMlpe.classList.toggle('hud-btn-disabled', !hasPanels);
    btnMlpe.title = hasPanels 
      ? 'Diagnóstico MLPE: Microinversores y optimizadores de potencia' 
      : 'Diagnóstico MLPE: Requiere generar paneles fotovoltaicos primero';
  }

  const btnInverter = document.getElementById('btn-place-inverter');
  if (btnInverter) {
    btnInverter.classList.toggle('hud-btn-disabled', !hasPolys);
    btnInverter.title = hasPolys 
      ? 'Ubicar Inversor Híbrido, Baterías y Cuadro Eléctrico en 3D' 
      : 'Ubicar Inversor: Requiere trazar al menos un faldón de cubierta primero';
  }

  // Píldoras de telemetría del HUD solar
  const telShaded = document.getElementById('solar-telemetry-shaded');
  if (telShaded && telShaded.parentElement) {
    telShaded.parentElement.style.opacity = hasPanels ? '1' : '0.4';
  }
  const telMlpe = document.getElementById('solar-telemetry-mlpe');
  if (telMlpe && telMlpe.parentElement) {
    telMlpe.parentElement.style.opacity = hasPanels ? '1' : '0.4';
  }

  const hasWind = (typeof window !== 'undefined' && Array.isArray(window.windTurbines) && window.windTurbines.some(t => t && (!t.operationalState || t.operationalState.enabled !== false)));
  const hasGenSource = hasPanels || hasWind;

  // 4. Stepper: Deshabilitar proactivamente pasos futuros no desbloqueados (5 Pasos Canónicos v3.0)
  if (typeof window.WorkflowOrchestrator !== 'undefined' && typeof window.WorkflowOrchestrator.refreshGating === 'function') {
    window.WorkflowOrchestrator.refreshGating();
  } else {
    for (let s = 1; s <= 5; s++) {
      const sBtn = document.getElementById('wp-step-' + s + '-btn');
      if (!sBtn) continue;

      let canAccess = true;
      let reason = '';

      if (s === 2) {
        if (!hasPolys && !hasPlane && !hasWind && !(typeof window !== 'undefined' && window.RAWindUI)) {
          canAccess = false;
          reason = 'Requiere definir un emplazamiento en el Paso 1 (Emplazamiento)';
        }
      } else if (s === 3 || s === 4) {
        if (!hasGenSource) {
          canAccess = false;
          reason = 'Requiere generar paneles solares o emplazar al menos un aerogenerador en el Paso 2';
        }
      }

      if (canAccess) {
        sBtn.classList.remove('disabled');
        sBtn.removeAttribute('title');
      } else {
        sBtn.classList.add('disabled');
        sBtn.title = reason;
      }
    }
  }

  // 5. Pestañas de la barra lateral (#tab-btn-*)
  const tabSolar = document.getElementById('tab-btn-solar');
  if (tabSolar) {
    tabSolar.classList.toggle('disabled', !hasPanels);
    tabSolar.title = hasPanels ? 'Solar FV' : 'Requiere generar campo solar primero';
  }
  const tabPresupuesto = document.getElementById('tab-btn-presupuesto');
  if (tabPresupuesto) {
    tabPresupuesto.classList.toggle('disabled', !hasGenSource);
    tabPresupuesto.title = hasGenSource ? 'Costes y Presupuesto' : 'Requiere definir generación solar o eólica primero';
  }
  const tabDocs = document.getElementById('tab-btn-documentacion');
  if (tabDocs) {
    tabDocs.classList.toggle('disabled', !hasGenSource);
    tabDocs.title = hasGenSource ? 'Documentación Técnica y PDF' : 'Requiere definir generación solar o eólica primero';
  }
  const tabAnalisis = document.getElementById('tab-btn-analisis');
  if (tabAnalisis) {
    tabAnalisis.classList.toggle('disabled', !hasGenSource);
    tabAnalisis.title = hasGenSource ? 'Análisis Energético' : 'Requiere definir generación solar o eólica primero';
  }
}
window.wpUpdateControlsAvailability = wpUpdateControlsAvailability;

function getAzimuthCardinal(deg) {
  const norm = ((deg % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'N';
  if (norm >= 22.5 && norm < 67.5) return 'NE';
  if (norm >= 67.5 && norm < 112.5) return 'E';
  if (norm >= 112.5 && norm < 157.5) return 'SE';
  if (norm >= 157.5 && norm < 202.5) return 'S';
  if (norm >= 202.5 && norm < 247.5) return 'SO';
  if (norm >= 247.5 && norm < 292.5) return 'O';
  return 'NO';
}

function clearActivePolyline() {
  wpDeleteSelectedPolyline();
}

// ── Inicialización de Eventos y Handlers de Pantalla ────────────────────────

// ============================================================================
// CATÁLOGO DE EQUIPOS FOTOVOLTAICOS (MÓDULOS, INVERSORES, BATERÍAS, MICROINVERSORES)
// ============================================================================
const DEFAULT_EQUIPMENT_CATALOG = {
  modules: [
    { id: 'ja_550', brand: 'JA Solar', model: 'JAM72S30 550W', tec: 'Mono PERC', l: 2.279, w: 1.134, wp: 550, eff: 21.3, price: 115, voc: 49.9, isc: 14.0, vmp: 41.96, imp: 13.11, vMaxSystem: 1500, tempCoeffVoc: -0.275, tempCoeffPmax: -0.35, bifacial: false, weightKg: 28.6, tier: 'Tier 1' },
    { id: 'longi_435', brand: 'Longi Solar', model: 'Hi-MO 6 Explorer 435W', tec: 'HPBC All-Black', l: 1.722, w: 1.134, wp: 435, eff: 22.3, price: 105, voc: 43.6, isc: 12.8, vmp: 36.6, imp: 11.9, vMaxSystem: 1500, tempCoeffVoc: -0.26, tempCoeffPmax: -0.29, bifacial: false, weightKg: 20.8, tier: 'Tier 1' },
    { id: 'trina_450', brand: 'Trina Solar', model: 'Vertex S+ 450W', tec: 'N-Type TOPCon Dual-Glass', l: 1.762, w: 1.134, wp: 450, eff: 22.5, price: 110, voc: 52.9, isc: 10.74, vmp: 44.6, imp: 10.09, vMaxSystem: 1500, tempCoeffVoc: -0.24, tempCoeffPmax: -0.30, bifacial: true, bifacialityFactor: 0.80, weightKg: 21.0, tier: 'Tier 1' },
    { id: 'canadian_665', brand: 'Canadian Solar', model: 'HiKu7 Mono 665W', tec: 'Mono PERC Industrial', l: 2.384, w: 1.303, wp: 665, eff: 21.4, price: 145, voc: 45.6, isc: 18.51, vmp: 38.3, imp: 17.37, vMaxSystem: 1500, tempCoeffVoc: -0.26, tempCoeffPmax: -0.34, bifacial: false, weightKg: 34.4, tier: 'Tier 1' },
    { id: 'aiko_455', brand: 'Aiko Solar', model: 'Neostar 2S+ 455W', tec: 'All-Black ABC', l: 1.757, w: 1.134, wp: 455, eff: 23.6, price: 135, voc: 40.8, isc: 14.1, vmp: 34.2, imp: 13.3, vMaxSystem: 1500, tempCoeffVoc: -0.22, tempCoeffPmax: -0.26, bifacial: true, bifacialityFactor: 0.70, weightKg: 21.5, tier: 'Tier 1' },
    { id: 'jinko_480', brand: 'Jinko Solar', model: 'Tiger Neo N-Type 480W', tec: 'N-Type TOPCon', l: 1.903, w: 1.134, wp: 480, eff: 22.24, price: 118, voc: 43.16, isc: 14.07, vmp: 35.69, imp: 13.45, vMaxSystem: 1500, tempCoeffVoc: -0.25, tempCoeffPmax: -0.29, bifacial: false, weightKg: 22.0, tier: 'Tier 1' },
    { id: 'tier1_std_450', brand: 'Genérico Tier 1', model: 'Mono PERC 450W', tec: 'Monocristalino', l: 2.10, w: 1.05, wp: 450, eff: 21.5, price: 135, voc: 41.5, isc: 11.8, vmp: 34.5, imp: 13.05, vMaxSystem: 1000, tempCoeffVoc: -0.27, tempCoeffPmax: -0.34, bifacial: false, weightKg: 22.5, tier: 'Tier 1' }
  ],
  inverters: [
    { id: 'inv_huawei_5k', brand: 'Huawei', model: 'SUN2000-5KTL-L1', kw: 5.0, phases: 1, vAcNom: 230, type: 'Monofásico Híbrido (1F+N)', mppt: 2, inputsPerMppt: 1, vDcMax: 600, vMpptMin: 90, vMpptMax: 560, vMpptNomMin: 180, vMpptNomMax: 480, vStart: 100, batterySupported: true, vBatNom: 380, vBatMin: 350, vBatMax: 560, iMaxOperA: 12.5, iMaxScA: 18.0, maxOverload: 1.30, eff: 98.4, price: 1080 },
    { id: 'inv_huawei_10k', brand: 'Huawei', model: 'SUN2000-10KTL-M1', kw: 10.0, phases: 3, vAcNom: 400, type: 'Trifásico Híbrido (3F+N)', mppt: 2, inputsPerMppt: 2, vDcMax: 1100, vMpptMin: 140, vMpptMax: 980, vMpptNomMin: 320, vMpptNomMax: 800, vStart: 200, batterySupported: true, vBatNom: 600, vBatMin: 600, vBatMax: 980, iMaxOperA: 26.0, iMaxScA: 30.0, maxOverload: 1.35, eff: 98.6, price: 1750 },
    { id: 'inv_huawei_15k', brand: 'Huawei', model: 'SUN2000-15KTL-M2', kw: 15.0, phases: 3, vAcNom: 400, type: 'Trifásico Red (3F+N)', mppt: 2, inputsPerMppt: 2, vDcMax: 1080, vMpptMin: 160, vMpptMax: 950, vMpptNomMin: 380, vMpptNomMax: 800, vStart: 200, batterySupported: false, iMaxOperA: 22.0, iMaxScA: 30.0, maxOverload: 1.35, eff: 98.65, price: 1950 },
    { id: 'inv_sungrow_15k', brand: 'Sungrow', model: 'SG15RT', kw: 15.0, phases: 3, vAcNom: 400, type: 'Trifásico Red (3F+N)', mppt: 2, inputsPerMppt: 2, vDcMax: 1100, vMpptMin: 160, vMpptMax: 1000, vMpptNomMin: 350, vMpptNomMax: 850, vStart: 180, batterySupported: false, iMaxOperA: 25.0, iMaxScA: 32.0, maxOverload: 1.35, eff: 98.5, price: 1680 },
    { id: 'inv_huawei_20k', brand: 'Huawei', model: 'SUN2000-20KTL-M2', kw: 20.0, phases: 3, vAcNom: 400, type: 'Trifásico Red (3F+N)', mppt: 2, inputsPerMppt: 2, vDcMax: 1080, vMpptMin: 160, vMpptMax: 950, vMpptNomMin: 380, vMpptNomMax: 800, vStart: 200, batterySupported: false, iMaxOperA: 22.0, iMaxScA: 30.0, maxOverload: 1.35, eff: 98.65, price: 2150 },
    { id: 'inv_fronius_6k', brand: 'Fronius', model: 'Primo GEN24 6.0 Plus', kw: 6.0, phases: 1, vAcNom: 230, type: 'Monofásico Híbrido (1F+N)', mppt: 2, inputsPerMppt: 1, vDcMax: 1000, vMpptMin: 65, vMpptMax: 800, vMpptNomMin: 210, vMpptNomMax: 800, vStart: 80, batterySupported: true, vBatNom: 320, vBatMin: 150, vBatMax: 455, iMaxOperA: 16.0, iMaxScA: 22.0, maxOverload: 1.25, eff: 97.6, price: 1950 },
    { id: 'inv_sungrow_10k', brand: 'Sungrow', model: 'SG10RT', kw: 10.0, phases: 3, vAcNom: 400, type: 'Trifásico Red (3F+N)', mppt: 2, inputsPerMppt: 2, vDcMax: 1100, vMpptMin: 160, vMpptMax: 1000, vMpptNomMin: 350, vMpptNomMax: 850, vStart: 180, batterySupported: false, iMaxOperA: 25.0, iMaxScA: 32.0, maxOverload: 1.30, eff: 98.5, price: 1450 },
    { id: 'inv_kostal_8k', brand: 'Kostal', model: 'PLENTICORE plus 8.5', kw: 8.5, phases: 3, vAcNom: 400, type: 'Trifásico Híbrido (3 MPPT)', mppt: 3, inputsPerMppt: 1, vDcMax: 1000, vMpptMin: 120, vMpptMax: 900, vMpptNomMin: 290, vMpptNomMax: 720, vStart: 150, batterySupported: true, vBatNom: 400, vBatMin: 120, vBatMax: 650, iMaxOperA: 13.0, iMaxScA: 24.0, maxOverload: 1.25, eff: 97.5, price: 1820 },
    { id: 'inv_sma_5k', brand: 'SMA', model: 'Sunny Boy 5.0', kw: 5.0, phases: 1, vAcNom: 230, type: 'Monofásico Red (1F+N)', mppt: 2, inputsPerMppt: 1, vDcMax: 600, vMpptMin: 100, vMpptMax: 550, vMpptNomMin: 175, vMpptNomMax: 480, vStart: 125, batterySupported: false, iMaxOperA: 12.0, iMaxScA: 15.0, maxOverload: 1.25, eff: 97.0, price: 1150 }
  ],
  batteries: [
    { id: 'bat_none', brand: 'Ninguna', model: 'Sin Almacenamiento (0 kWh)', kwh: 0, type: 'Directo Red', coupling: 'none', vBatClass: 'NONE', vBatNom: 0, vBatMin: 0, vBatMax: 0, price: 0 },
    { id: 'bat_huawei_5k', brand: 'Huawei', model: 'LUNA2000-5-S0 (5 kWh)', kwh: 5.0, type: 'LFP Alto Voltaje', coupling: 'dc', vBatClass: 'HV', vBatNom: 360, vBatMin: 350, vBatMax: 980, price: 2400 },
    { id: 'bat_huawei_10k', brand: 'Huawei', model: 'LUNA2000-10-S0 (10 kWh)', kwh: 10.0, type: 'LFP Alto Voltaje', coupling: 'dc', vBatClass: 'HV', vBatNom: 360, vBatMin: 350, vBatMax: 980, price: 4200 },
    { id: 'bat_huawei_15k', brand: 'Huawei', model: 'LUNA2000-15-S0 (15 kWh)', kwh: 15.0, type: 'LFP Alto Voltaje', coupling: 'dc', vBatClass: 'HV', vBatNom: 360, vBatMin: 350, vBatMax: 980, price: 6100 },
    { id: 'bat_byd_hvs_10', brand: 'BYD', model: 'Battery-Box Premium HVS 10.2', kwh: 10.24, type: 'LFP Modular Alto Voltaje', coupling: 'dc', vBatClass: 'HV', vBatNom: 409, vBatMin: 320, vBatMax: 460, price: 4350 },
    { id: 'bat_enphase_5p', brand: 'Enphase', model: 'IQ Battery 5P (5 kWh AC)', kwh: 5.0, type: 'LFP AC Integrada', coupling: 'ac', vBatClass: 'AC', vAcNom: 230, vBatNom: 230, vBatMin: 207, vBatMax: 253, price: 3100 }
  ],
  microinverters: [
    { id: 'mlpe_enphase_iq8', brand: 'Enphase', model: 'IQ8HC Microinversor (1 módulo)', kw: 0.384, type: 'Microinversor 1-en-1', vDcMax: 60, vMpptMin: 29.5, vMpptMax: 45, vStart: 22, iDcMax: 14, vAcNom: 230, compatibilityMode: 'universal', compatibleBrands: [], price: 125 },
    { id: 'mlpe_hoymiles_800', brand: 'Hoymiles', model: 'HMS-800-2T (2 módulos)', kw: 0.800, type: 'Microinversor 2-en-1', vDcMax: 65, vMpptMin: 16, vMpptMax: 60, vStart: 22, iDcMax: 14, vAcNom: 230, compatibilityMode: 'universal', compatibleBrands: [], price: 175 },
    { id: 'mlpe_tigo_ts4', brand: 'Tigo Energy', model: 'Optimizador DC TS4-A-O (700W)', kw: 0.700, type: 'Optimizador DC', vDcMax: 80, vMpptMin: 16, vMpptMax: 80, vStart: 16, iDcMax: 15, compatibilityMode: 'universal', compatibleBrands: [], price: 55 },
    { id: 'mlpe_huawei_450p2', brand: 'Huawei', model: 'Optimizador DC SUN2000-450W-P2', kw: 0.450, type: 'Optimizador DC', vDcMax: 80, vMpptMin: 8, vMpptMax: 80, vStart: 8, iDcMax: 14.5, compatibilityMode: 'proprietary', compatibleBrands: ['Huawei'], price: 58 },
    { id: 'mlpe_huawei_600p', brand: 'Huawei', model: 'Optimizador DC SUN2000-600W-P', kw: 0.600, type: 'Optimizador DC', vDcMax: 80, vMpptMin: 10, vMpptMax: 80, vStart: 10, iDcMax: 14.5, compatibilityMode: 'proprietary', compatibleBrands: ['Huawei'], price: 68 },
    { id: 'mlpe_solaredge_s500', brand: 'SolarEdge', model: 'Optimizador DC S500B', kw: 0.500, type: 'Optimizador DC', vDcMax: 125, vMpptMin: 12.5, vMpptMax: 105, vStart: 12.5, iDcMax: 15, vOutNom: 400, compatibilityMode: 'proprietary', compatibleBrands: ['SolarEdge'], price: 65 },
    { id: 'mlpe_generic_95', brand: 'Genérico MLPE', model: 'Microinversor / Optimizador Estándar', kw: 0.450, type: 'MLPE 1-en-1', vDcMax: 60, vMpptMin: 18, vMpptMax: 55, vStart: 22, iDcMax: 14, vAcNom: 230, compatibilityMode: 'universal', compatibleBrands: [], price: 95 }
  ],
  electricalPanels: [
    { id: 'panel_dc_1mppt', brand: 'Schneider / Dehn', model: 'Cuadro DC 1-MPPT (1000V SPD II + Secc. 25A)', type: 'Protección DC', price: 165, mppt: 1, vMax: 1000 },
    { id: 'panel_dc_2mppt', brand: 'Schneider / Dehn', model: 'Cuadro DC 2-MPPT (1000V 2x SPD II + 2x Secc. 25A)', type: 'Protección DC', price: 245, mppt: 2, vMax: 1000 },
    { id: 'panel_dc_2mppt_1500v', brand: 'Schneider / Dehn', model: 'Cuadro DC 2-MPPT 1500V (2x SPD II 1500V + 2x Secc. 32A)', type: 'Protección DC', price: 325, mppt: 2, vMax: 1500 },
    { id: 'panel_dc_combiner_4str', brand: 'Weidmüller / ABB', model: 'Combiner Box DC 4-Strings (Fusibles gPV 15A + SPD II)', type: 'Combiner Box', price: 340, mppt: 2, vMax: 1000 },
    { id: 'panel_ac_mono_25a', brand: 'Hager / Schneider', model: 'Cuadro General AC 1F (IGA 25A + Dif SI 30mA + SPD II)', type: 'Cuadro AC / CGBT', price: 185, amps: 25, phases: 1, vAcNom: 230 },
    { id: 'panel_ac_mono_40a', brand: 'Hager / Schneider', model: 'Cuadro General AC 1F (IGA 40A + Dif SI 30mA + SPD II)', type: 'Cuadro AC / CGBT', price: 215, amps: 40, phases: 1, vAcNom: 230 },
    { id: 'panel_ac_tri_25a', brand: 'Hager / Schneider', model: 'Cuadro General AC 3F (IGA 4P 25A + Dif SI 4P + SPD II)', type: 'Cuadro AC / CGBT', price: 295, amps: 25, phases: 3, vAcNom: 400 },
    { id: 'panel_ac_tri_40a', brand: 'Hager / Schneider', model: 'Cuadro General AC 3F (IGA 4P 40A + Dif SI 4P + SPD II)', type: 'Cuadro AC / CGBT', price: 360, amps: 40, phases: 3, vAcNom: 400 }
  ],
  cables: [
    { id: 'cable_dc_zzf_4', brand: 'Prysmian / Top Cable', model: 'Solar ZZ-F 1500V 4 mm² Cu', type: 'Cable Solar DC', vMaxDc: 1500, pricePerMeter: 1.45, sec: 4 },
    { id: 'cable_dc_zzf_6', brand: 'Prysmian / Top Cable', model: 'Solar ZZ-F 1500V 6 mm² Cu', type: 'Cable Solar DC', vMaxDc: 1500, pricePerMeter: 1.85, sec: 6 },
    { id: 'cable_dc_zzf_10', brand: 'Prysmian / Top Cable', model: 'Solar ZZ-F 1500V 10 mm² Cu', type: 'Cable Solar DC', vMaxDc: 1500, pricePerMeter: 2.90, sec: 10 },
    { id: 'cable_dc_zzf_16', brand: 'Prysmian / Top Cable', model: 'Solar ZZ-F 1500V 16 mm² Cu', type: 'Cable Solar DC', vMaxDc: 1500, pricePerMeter: 4.20, sec: 16 },
    { id: 'cable_ac_rvk_3g6', brand: 'General Cable / Miguelez', model: 'RV-K 0.6/1kV 3G6 mm² Cu (1F)', type: 'Cable Evacuación AC Monofásico', vMaxAc: 1000, phases: 1, pricePerMeter: 2.40, sec: 6 },
    { id: 'cable_ac_rvk_3g10', brand: 'General Cable / Miguelez', model: 'RV-K 0.6/1kV 3G10 mm² Cu (1F)', type: 'Cable Evacuación AC Monofásico', vMaxAc: 1000, phases: 1, pricePerMeter: 3.80, sec: 10 },
    { id: 'cable_ac_rvk_5g6', brand: 'General Cable / Miguelez', model: 'RV-K 0.6/1kV 5G6 mm² Cu (3F)', type: 'Cable Evacuación AC Trifásico', vMaxAc: 1000, phases: 3, pricePerMeter: 4.10, sec: 6 },
    { id: 'cable_ac_rvk_5g10', brand: 'General Cable / Miguelez', model: 'RV-K 0.6/1kV 5G10 mm² Cu (3F)', type: 'Cable Evacuación AC Trifásico', vMaxAc: 1000, phases: 3, pricePerMeter: 6.20, sec: 10 },
    { id: 'cable_ac_rvk_5g16', brand: 'General Cable / Miguelez', model: 'RV-K 0.6/1kV 5G16 mm² Cu (3F)', type: 'Cable Evacuación AC Trifásico', vMaxAc: 1000, phases: 3, pricePerMeter: 8.90, sec: 16 }
  ]
};

let equipmentCatalog = loadEquipmentCatalog();
window.equipmentCatalog = equipmentCatalog;
window.DEFAULT_EQUIPMENT_CATALOG = DEFAULT_EQUIPMENT_CATALOG;
let currentCatalogTab = 'modules';

function _hydrateVoltageFieldsFromDefault(list, defList, keys) {
  if (!Array.isArray(list) || !Array.isArray(defList)) return;
  const byId = new Map(defList.map(item => [item.id, item]));
  list.forEach(item => {
    if (!item || typeof item !== 'object') return;
    const def = byId.get(item.id);
    if (!def) return;
    keys.forEach(k => {
      if (item[k] === undefined && def[k] !== undefined) {
        item[k] = def[k];
      }
    });
  });
}

function loadEquipmentCatalog() {
  try {
    const raw = localStorage.getItem('ra_equipment_catalog');
    if (raw) {
      const parsed = JSON.parse(raw);
      let inverters = Array.isArray(parsed.inverters) && parsed.inverters.length > 0 ? parsed.inverters : DEFAULT_EQUIPMENT_CATALOG.inverters;
      if (inverters.length > 0 && (!inverters[0].vDcMax || !inverters.some(i => i.id === 'inv_huawei_15k'))) {
        // Asegurar que modelos comerciales de 15k/20k estén presentes en la caché del navegador
        DEFAULT_EQUIPMENT_CATALOG.inverters.forEach(defInv => {
          if (!inverters.some(i => i.id === defInv.id)) {
            inverters.push(defInv);
          }
        });
      }
      // Hidratación suave de campos electrotécnicos y tensiones de trabajo si vienen de una versión previa
      _hydrateVoltageFieldsFromDefault(inverters, DEFAULT_EQUIPMENT_CATALOG.inverters, ['vAcNom', 'batterySupported', 'vBatNom', 'vBatMin', 'vBatMax', 'vMpptNomMin', 'vMpptNomMax', 'vStart']);
      inverters.forEach(inv => {
        if (inv.iMaxOperA === undefined) inv.iMaxOperA = inv.iMaxScA ? Math.round((inv.iMaxScA * 0.75) * 10) / 10 : 15.0;
        if (inv.inputsPerMppt === undefined) inv.inputsPerMppt = (inv.kw && inv.kw >= 8.0) ? 2 : 1;
        if (inv.vStart === undefined) inv.vStart = inv.vMpptMin ? Math.round(inv.vMpptMin * 1.1) : 120;
        if (inv.vAcNom === undefined) inv.vAcNom = inv.phases === 3 ? 400 : 230;
      });
      const modules = Array.isArray(parsed.modules) && parsed.modules.length > 0 ? parsed.modules : DEFAULT_EQUIPMENT_CATALOG.modules;
      const batteries = Array.isArray(parsed.batteries) && parsed.batteries.length > 0 ? parsed.batteries : DEFAULT_EQUIPMENT_CATALOG.batteries;
      const microinverters = Array.isArray(parsed.microinverters) && parsed.microinverters.length > 0 ? parsed.microinverters : DEFAULT_EQUIPMENT_CATALOG.microinverters;
      const electricalPanels = Array.isArray(parsed.electricalPanels) && parsed.electricalPanels.length > 0 ? parsed.electricalPanels : DEFAULT_EQUIPMENT_CATALOG.electricalPanels;
      const cables = Array.isArray(parsed.cables) && parsed.cables.length > 0 ? parsed.cables : DEFAULT_EQUIPMENT_CATALOG.cables;

      // Garantizar existencia de cuadro DC 1500V para inversores de 1100V
      if (!electricalPanels.some(p => p && p.id === 'panel_dc_2mppt_1500v')) {
        const def1500 = DEFAULT_EQUIPMENT_CATALOG.electricalPanels.find(p => p.id === 'panel_dc_2mppt_1500v');
        if (def1500) electricalPanels.push(Object.assign({}, def1500));
      }

      // Garantizar existencia de optimizadores de referencia (Tigo universal + Huawei propietario) en catálogos previos
      ['mlpe_tigo_ts4', 'mlpe_huawei_450p2', 'mlpe_huawei_600p'].forEach(optId => {
        if (!microinverters.some(m => m && m.id === optId)) {
          const defOpt = DEFAULT_EQUIPMENT_CATALOG.microinverters.find(m => m.id === optId);
          if (defOpt) microinverters.push(Object.assign({}, defOpt));
        }
      });

      _hydrateVoltageFieldsFromDefault(modules, DEFAULT_EQUIPMENT_CATALOG.modules, ['vMaxSystem']);
      _hydrateVoltageFieldsFromDefault(batteries, DEFAULT_EQUIPMENT_CATALOG.batteries, ['coupling', 'vBatClass', 'vAcNom', 'vBatNom', 'vBatMin', 'vBatMax']);
      _hydrateVoltageFieldsFromDefault(microinverters, DEFAULT_EQUIPMENT_CATALOG.microinverters, ['vDcMax', 'vMpptMin', 'vMpptMax', 'vStart', 'vAcNom', 'vOutNom', 'iDcMax', 'compatibilityMode', 'compatibleBrands']);
      _hydrateVoltageFieldsFromDefault(electricalPanels, DEFAULT_EQUIPMENT_CATALOG.electricalPanels, ['vMax', 'vAcNom']);
      _hydrateVoltageFieldsFromDefault(cables, DEFAULT_EQUIPMENT_CATALOG.cables, ['vMaxDc', 'vMaxAc', 'phases']);

      return { modules, inverters, batteries, microinverters, electricalPanels, cables };
    }
  } catch (e) {}
  return JSON.parse(JSON.stringify(DEFAULT_EQUIPMENT_CATALOG));
}

function saveEquipmentCatalog() {
  try {
    localStorage.setItem('ra_equipment_catalog', JSON.stringify(equipmentCatalog));
  } catch (e) {}
  window.equipmentCatalog = equipmentCatalog;
window.DEFAULT_EQUIPMENT_CATALOG = DEFAULT_EQUIPMENT_CATALOG;
  populateModuleDropdown();
  populateEquipmentModalUI();
  if (typeof populateStep3EquipmentSelectors === 'function') {
    populateStep3EquipmentSelectors();
  } else if (typeof window !== 'undefined' && typeof window.populateStep3EquipmentSelectors === 'function') {
    window.populateStep3EquipmentSelectors();
  }
}

async function resetEquipmentCatalogToDefault() {
  const ok = (typeof raConfirmAsync === 'function')
    ? await raConfirmAsync('¿Deseas restaurar el catálogo oficial de equipos FV a los valores de fábrica?', 'Restaurar catálogo')
    : true;
  if (ok) {
    equipmentCatalog = JSON.parse(JSON.stringify(DEFAULT_EQUIPMENT_CATALOG));
    window.equipmentCatalog = equipmentCatalog;
    window.DEFAULT_EQUIPMENT_CATALOG = DEFAULT_EQUIPMENT_CATALOG;
    saveEquipmentCatalog();
    showStatus('CATÁLOGO DE EQUIPOS RESTAURADO', 2000);
  }
}

function populateModuleDropdown() {
  const sel = document.getElementById('faldon-module-select') || document.getElementById('cfg-modulo-select');
  if (!sel) return;

  const currentModName = (panelConfig && panelConfig.modelo) ? panelConfig.modelo : '';
  let optionsHtml = equipmentCatalog.modules.map((m, idx) => {
    const isSelected = m.model === currentModName || (m.brand + ' ' + m.model === currentModName) || (idx === 0 && !currentModName);
    return '<option value="' + m.id + '"' + (isSelected ? ' selected' : '') + '>' +
      m.brand + ' · ' + m.model + ' (' + m.wp + 'Wp · ' + m.l.toFixed(2) + '×' + m.w.toFixed(2) + 'm)' +
    '</option>';
  }).join('');

  optionsHtml += '<option value="__custom__"><i data-lucide="settings" class="icon-sm"></i> Personalizado / Otro modelo…</option>';
  sel.innerHTML = optionsHtml;
}

function onSelectModuleFromDropdown(modId) {
  if (modId === '__custom__') {
    openEquipmentCatalogModal('modules');
    return;
  }
  const m = equipmentCatalog.modules.find(mod => mod.id === modId);
  if (!m) return;

  panelConfig.modelo = m.brand + ' ' + m.model;
  panelConfig.tecnologia = m.tec || 'Monocristalino';
  panelConfig.largo = m.l;
  panelConfig.ancho = m.w;
  panelConfig.potencia = m.wp;
  panelConfig.rendimiento = m.eff;
  panelConfig.precio = m.price;
  panelConfig.voc = m.voc;
  panelConfig.isc = m.isc;
  panelConfig.vmp = m.vmp;
  panelConfig.imp = m.imp;
  panelConfig.vMaxSystem = m.vMaxSystem || 1000;
  panelConfig.gammaVoc = m.tempCoeffVoc || m.gammaVoc || m.betaVoc || -0.0028;
  panelConfig.tempCoeffVoc = panelConfig.gammaVoc;
  panelConfig.tempCoeffPmax = m.tempCoeffPmax || m.gammaPmp || -0.0035;
  panelConfig.gammaPmp = panelConfig.tempCoeffPmax;
  panelConfig.bifacial = !!(m.bifacial || m.isBifacial || (m.bifacialityFactor && m.bifacialityFactor > 0) || (m.tec && String(m.tec).toLowerCase().includes('bifacial')));
  panelConfig.bifacialityFactor = typeof m.bifacialityFactor === 'number' ? m.bifacialityFactor : (panelConfig.bifacial ? 0.75 : 0);

  const modInput = document.getElementById('cfg-modelo');
  const tecInput = document.getElementById('cfg-tec');
  const larInput = document.getElementById('cfg-largo');
  const ancInput = document.getElementById('cfg-ancho');
  const potInput = document.getElementById('cfg-pot');
  const renInput = document.getElementById('cfg-rend');
  const preInput = document.getElementById('cfg-precio');
  const tagTier  = document.getElementById('cfg-tag-tier');

  if (modInput) modInput.value = panelConfig.modelo;
  if (tecInput) tecInput.value = panelConfig.tecnologia;
  if (larInput) larInput.value = panelConfig.largo.toFixed(2);
  if (ancInput) ancInput.value = panelConfig.ancho.toFixed(2);
  if (potInput) potInput.value = panelConfig.potencia;
  if (renInput) renInput.value = panelConfig.rendimiento.toFixed(1);
  if (preInput) preInput.value = panelConfig.precio;
  if (tagTier) tagTier.textContent = (m.tier || 'TIER 1').toUpperCase();

  if (window.solarProjectConfig) {
    window.solarProjectConfig.selectedModuleId = m.id;
  }
  const modSel = document.getElementById('faldon-module-select') || document.getElementById('step3-sel-module');
  if (modSel) modSel.value = m.id;

  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  } else {
    updateConfigAndSimulate();
  }
  showStatus('MÓDULO SELECCIONADO: ' + panelConfig.modelo.toUpperCase() + ' (' + m.wp + ' Wp)', 2500);
}

// ── MODAL DEL CATÁLOGO DE EQUIPOS ──────────────────────────────────────────

window.openEquipmentCatalogModal = openEquipmentCatalogModal;
window.closeEquipmentCatalogModal = closeEquipmentCatalogModal;
window.switchCatalogTab = switchCatalogTab;
window.onSelectModuleFromDropdown = onSelectModuleFromDropdown;
window.applyInverterFromCatalog = applyInverterFromCatalog;
window.applyBatteryFromCatalog = applyBatteryFromCatalog;
window.deleteCatalogItem = deleteCatalogItem;
window.addNewEquipmentFromForm = addNewEquipmentFromForm;
window.resetEquipmentCatalogToDefault = resetEquipmentCatalogToDefault;

function openEquipmentCatalogModal(tab) {
  if (tab) currentCatalogTab = tab;
  const modal = document.getElementById('ra-equipment-catalog-modal');
  if (modal) {
    modal.style.display = 'flex';
    switchCatalogTab(currentCatalogTab);
  }
}

function closeEquipmentCatalogModal() {
  const modal = document.getElementById('ra-equipment-catalog-modal');
  if (modal) modal.style.display = 'none';
  if (typeof populateStep3EquipmentSelectors === 'function') {
    populateStep3EquipmentSelectors();
  } else if (typeof window !== 'undefined' && typeof window.populateStep3EquipmentSelectors === 'function') {
    window.populateStep3EquipmentSelectors();
  }
}

function switchCatalogTab(tabName) {
  currentCatalogTab = tabName;
  const editTabBtn = document.getElementById('cat-tab-btn-edit');
  if (editTabBtn) {
    editTabBtn.style.display = (tabName === 'edit') ? 'inline-flex' : 'none';
  }
  ['modules', 'inverters', 'batteries', 'microinverters', 'wind_turbines', 'structures', 'installation_costs', 'add_new', 'edit', 'ai_import', 'ai_search'].forEach(t => {
    const btn = document.getElementById('cat-tab-btn-' + t);
    const pane = document.getElementById('cat-pane-' + t);
    if (btn) btn.classList.toggle('active', t === tabName);
    if (pane) pane.style.display = (t === tabName) ? 'block' : 'none';
  });
  const searchWrap = document.getElementById('cat-search-wrap');
  const searchableTabs = ['modules', 'inverters', 'batteries', 'microinverters', 'wind_turbines'];
  if (searchWrap) {
    searchWrap.style.display = searchableTabs.includes(tabName) ? 'flex' : 'none';
  }
  if (tabName === 'wind_turbines') {
    if (typeof window !== 'undefined' && window.RAWindCatalog && typeof window.RAWindCatalog.refreshPanel === 'function') {
      window.RAWindCatalog.refreshPanel();
    }
  } else if (tabName === 'add_new') {
    const newEqSel = document.getElementById('new-eq-type');
    if (newEqSel && newEqSel.value === 'wind_turbine') {
      if (typeof window.updateNewWindTurbineAreaPreview === 'function') window.updateNewWindTurbineAreaPreview(false);
      const newCurveEl = document.getElementById('new-wt-curve-text');
      if (newCurveEl && !newCurveEl.value && typeof window.autoCalibrateCurveInNew === 'function') {
        window.autoCalibrateCurveInNew();
      }
    }
  } else if (tabName === 'edit') {
    if (typeof window !== 'undefined' && typeof window.updateWindTurbineAreaPreview === 'function') {
      window.updateWindTurbineAreaPreview(false);
    }
  } else if (tabName === 'ai_import') {
    const _aiPane = document.getElementById('cat-pane-ai_import');
    if (typeof window !== 'undefined' && window.RAEquipmentAIImporter && typeof window.RAEquipmentAIImporter.renderInitialUI === 'function') {
      window.RAEquipmentAIImporter.renderInitialUI(_aiPane);
    } else if (typeof window !== 'undefined' && window.RALazyLoader && typeof window.RALazyLoader.loadEquipmentAIImporter === 'function') {
      window.RALazyLoader.loadEquipmentAIImporter().then(function(mod) {
        if (mod && typeof mod.renderInitialUI === 'function') mod.renderInitialUI(_aiPane);
      }).catch(function() {});
    }
  } else if (tabName === 'ai_search') {
    const _wsPane = document.getElementById('cat-pane-ai_search');
    if (typeof window !== 'undefined' && window.RAEquipmentWebSearch && typeof window.RAEquipmentWebSearch.renderUI === 'function') {
      window.RAEquipmentWebSearch.renderUI(_wsPane);
    } else if (typeof window !== 'undefined' && window.RALazyLoader && typeof window.RALazyLoader.loadEquipmentWebSearch === 'function') {
      window.RALazyLoader.loadEquipmentWebSearch().then(function(mod) {
        if (mod && typeof mod.renderUI === 'function') mod.renderUI(_wsPane);
      }).catch(function() {});
    }
  } else if (tabName === 'structures') {
    if (typeof window !== 'undefined' && window.RAStructureCatalog && typeof window.RAStructureCatalog.renderStructuresCatalogUI === 'function') {
      window.RAStructureCatalog.renderStructuresCatalogUI(document.getElementById('cat-pane-structures'));
    }
  } else if (tabName === 'installation_costs') {
    if (typeof window !== 'undefined' && window.RAStructureCatalog && typeof window.RAStructureCatalog.renderInstallationCostsUI === 'function') {
      window.RAStructureCatalog.renderInstallationCostsUI(document.getElementById('cat-pane-installation_costs'));
    }
  } else if (tabName !== 'edit') {
    populateEquipmentModalUI();
  }
}


// ── GESTIÓN DE ORDENACIÓN EN CATÁLOGO DE EQUIPOS ───────────────────────
window._catSortState = window._catSortState || {
  modules: { col: null, asc: true },
  inverters: { col: null, asc: true },
  batteries: { col: null, asc: true },
  microinverters: { col: null, asc: true }
};

function _inferInvPhasesAndHybrid(inv) {
  if (!inv) return { phases: 1, isHybrid: false, batClass: 'NONE' };
  const txt = ((inv.type || '') + ' ' + (inv.model || '') + ' ' + (inv.brand || '')).toLowerCase();
  const phases = (Number(inv.phases) === 3 || /trif[aá]sic|3f|400\s*v/.test(txt)) ? 3 : 1;
  let isHybrid = false;
  if (inv.batterySupported === true) {
    isHybrid = true;
  } else if (inv.batterySupported === false) {
    isHybrid = false;
  } else {
    isHybrid = (Number(inv.vBatMax) > 0) || /h[ií]brid|hybrid|gen24|plenticore|-l1\b|-m1\b|deye|victron/.test(txt);
  }
  let batClass = 'NONE';
  if (isHybrid) {
    const vMaxB = Number(inv.vBatMax) || 0;
    const vNomB = Number(inv.vBatNom) || 0;
    if ((vMaxB > 0 && vMaxB <= 80) || (vNomB > 0 && vNomB <= 80)) {
      batClass = 'LV';
    } else if (vMaxB > 80 || vNomB > 80) {
      batClass = 'HV';
    } else if (/48\s*v|baja\s*tensi[oó]n|bajo\s*voltaje|low\s*voltage|(?<![a-z])lv(?![a-z])|deye|victron/.test(txt)) {
      batClass = 'LV';
    } else {
      batClass = 'HV';
    }
  }
  return { phases, isHybrid, batClass };
}

function _inferBatteryClassForCatalog(bat) {
  if (!bat || bat.id === 'bat_none' || (Number(bat.kwh) <= 0 && !Number(bat.vBatNom) && !Number(bat.vBatMax))) return 'NONE';
  const txt = ((bat.brand || '') + ' ' + (bat.type || '') + ' ' + (bat.model || '')).toLowerCase();
  if (String(bat.coupling || '').toLowerCase() === 'ac' || bat.vBatClass === 'AC' || /\bac\b|enphase|iq battery/.test(txt)) return 'AC';
  if (bat.vBatClass === 'LV') return 'LV';
  if (bat.vBatClass === 'HV') return 'HV';
  const vMaxB = Number(bat.vBatMax) || 0;
  const vNomB = Number(bat.vBatNom || bat.voltage) || 0;
  if ((vMaxB > 0 && vMaxB <= 80) || (vNomB > 0 && vNomB <= 80)) return 'LV';
  if (vMaxB > 80 || vNomB > 80) return 'HV';
  if (/48\s*v|51[.,]?2\s*v|24\s*v|12\s*v|bajo\s*voltaje|baja\s*tensi[oó]n|low\s*voltage|(?<![a-z])lv(?![a-z])|us2000|us3000|us5000|pylontech|pytes|se-g5|rw-m/.test(txt)) return 'LV';
  return 'HV';
}
window._inferInvPhasesAndHybrid = _inferInvPhasesAndHybrid;
window._inferBatteryClassForCatalog = _inferBatteryClassForCatalog;

function sortCatalogCategory(category, columnKey) {
  const targetCat = window.equipmentCatalog || equipmentCatalog;
  if (!targetCat || !Array.isArray(targetCat[category])) return;
  const state = window._catSortState[category] || { col: null, asc: true };
  if (state.col === columnKey) {
    state.asc = !state.asc;
  } else {
    state.col = columnKey;
    state.asc = true;
  }
  window._catSortState[category] = state;

  targetCat[category].sort((a, b) => {
    if (columnKey === 'brand_model') {
      const strA = ((a.brand || '') + ' ' + (a.model || '')).trim();
      const strB = ((b.brand || '') + ' ' + (b.model || '')).trim();
      return state.asc ? strA.localeCompare(strB, 'es', { numeric: true, sensitivity: 'base' })
                       : strB.localeCompare(strA, 'es', { numeric: true, sensitivity: 'base' });
    }
    if (category === 'inverters' && (columnKey === 'phases' || columnKey === 'hybrid' || columnKey === 'batClass')) {
      const infA = _inferInvPhasesAndHybrid(a);
      const infB = _inferInvPhasesAndHybrid(b);
      const rankClass = (c) => c === 'LV' ? 1 : (c === 'HV' ? 2 : 0);
      const nA = columnKey === 'phases' ? infA.phases : (columnKey === 'hybrid' ? (infA.isHybrid ? 1 : 0) : rankClass(infA.batClass));
      const nB = columnKey === 'phases' ? infB.phases : (columnKey === 'hybrid' ? (infB.isHybrid ? 1 : 0) : rankClass(infB.batClass));
      return state.asc ? (nA - nB) : (nB - nA);
    }
    if (category === 'batteries' && columnKey === 'batClass') {
      const rankBat = (c) => c === 'LV' ? 1 : (c === 'HV' ? 2 : (c === 'AC' ? 3 : 0));
      const nA = rankBat(_inferBatteryClassForCatalog(a));
      const nB = rankBat(_inferBatteryClassForCatalog(b));
      return state.asc ? (nA - nB) : (nB - nA);
    }

    const valA = a[columnKey];
    const valB = b[columnKey];

    if (typeof valA === 'number' && typeof valB === 'number') {
      return state.asc ? (valA - valB) : (valB - valA);
    }

    const strA = String(valA !== undefined && valA !== null ? valA : '').trim();
    const strB = String(valB !== undefined && valB !== null ? valB : '').trim();
    return state.asc ? strA.localeCompare(strB, 'es', { numeric: true, sensitivity: 'base' })
                     : strB.localeCompare(strA, 'es', { numeric: true, sensitivity: 'base' });
  });

  populateEquipmentModalUI();
}
window.sortCatalogCategory = sortCatalogCategory;

function _getSortIconHtml(category, columnKey) {
  const state = window._catSortState && window._catSortState[category];
  if (!state || state.col !== columnKey) {
    return ' <span class="cat-sort-icon" style="pointer-events:none;opacity:0.35;font-size:9px;">⇅</span>';
  }
  return state.asc ? ' <span class="cat-sort-icon" style="pointer-events:none;color:#38BDF8;font-size:9px;font-weight:bold;">▲</span>' : ' <span class="cat-sort-icon" style="pointer-events:none;color:#38BDF8;font-size:9px;font-weight:bold;">▼</span>';
}
window._getSortIconHtml = _getSortIconHtml;

function updateCatalogHeaderIcons() {
  const categories = ['modules', 'inverters', 'batteries', 'microinverters'];
  categories.forEach(cat => {
    const thList = document.querySelectorAll('#cat-pane-' + cat + ' th[data-sort-col]');
    thList.forEach(th => {
      const col = th.getAttribute('data-sort-col');
      const iconSpan = th.querySelector('.cat-sort-icon');
      if (iconSpan) {
        const state = window._catSortState && window._catSortState[cat];
        if (!state || state.col !== col) {
          iconSpan.style.opacity = '0.35';
          iconSpan.style.color = '';
          iconSpan.style.fontWeight = 'normal';
          iconSpan.textContent = '⇅';
        } else if (state.asc) {
          iconSpan.style.opacity = '1';
          iconSpan.style.color = '#38BDF8';
          iconSpan.style.fontWeight = 'bold';
          iconSpan.textContent = '▲';
        } else {
          iconSpan.style.opacity = '1';
          iconSpan.style.color = '#38BDF8';
          iconSpan.style.fontWeight = 'bold';
          iconSpan.textContent = '▼';
        }
      } else {
        const baseLabel = th.getAttribute('data-base-label') || (th.textContent || '').replace(/[⇅▲▼]/g, '').trim();
        th.innerHTML = baseLabel + _getSortIconHtml(cat, col);
      }
    });
  });
}

function filterEquipmentCatalogRows(query) {
  const q = String(query || '').trim().toLowerCase();
  const pane = document.getElementById('cat-pane-' + (currentCatalogTab || 'modules'));
  const countEl = document.getElementById('cat-search-count');
  if (!pane) {
    if (countEl) countEl.textContent = '';
    return;
  }
  const rows = pane.querySelectorAll('tbody tr');
  if (!rows || rows.length === 0) {
    if (countEl) countEl.textContent = '';
    return;
  }
  let visible = 0;
  rows.forEach(tr => {
    const txt = (tr.textContent || '').toLowerCase();
    const match = !q || txt.includes(q);
    tr.style.display = match ? '' : 'none';
    if (match) visible++;
  });
  if (countEl) {
    countEl.textContent = q ? (visible + ' / ' + rows.length) : (rows.length + ' equipos');
  }
}
window.filterEquipmentCatalogRows = filterEquipmentCatalogRows;

function populateEquipmentModalUI() {
  const cfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
  const delPlaceholder = '<span class="cat-del-placeholder" aria-hidden="true" style="display:inline-block;width:28px;height:26px;flex-shrink:0;"></span>';
  const svgEdit = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
  const svgCheck = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const svgTrash = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#DC2626" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  const fmtEur = (p) => (Number(p) || 0).toLocaleString('es-ES') + ' €';

  // 1. Módulos
  const modTable = document.getElementById('cat-modules-table-body');
  if (modTable) {
    modTable.innerHTML = equipmentCatalog.modules.map((m, idx) => {
      const isCurrent = (cfg.selectedModuleId === m.id) || (panelConfig && panelConfig.modelo && panelConfig.modelo.includes(m.model));
      const isCustom = idx >= 7;
      const delBtn = isCustom
        ? ('<button class="cat-btn cat-btn-delete cat-btn-icon" onclick="deleteCatalogItem(\'modules\',\'' + m.id + '\')" title="Eliminar">' + svgTrash + '</button>')
        : delPlaceholder;
      const selBtn = isCurrent
        ? '<button class="cat-btn cat-btn-active-row cat-btn-icon" onclick="onSelectModuleFromDropdown(\'' + m.id + '\');closeEquipmentCatalogModal();" title="Módulo activo">' + svgCheck + '</button>'
        : '<button class="cat-btn cat-btn-select cat-btn-icon" onclick="onSelectModuleFromDropdown(\'' + m.id + '\');closeEquipmentCatalogModal();" title="Usar en proyecto">' + svgCheck + '</button>';
      return '<tr class="' + (isCurrent ? 'cat-row-active' : '') + '" style="' + (isCurrent ? 'background:rgba(245,158,11,0.08);' : '') + '">' +
        '<td><b>' + m.brand + '</b><br><span style="color:#0369A1;font-size:10.5px;">' + m.model + '</span>' + (isCurrent ? ' <span class="cat-badge cat-badge-amber">ACTIVO</span>' : '') + '</td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-amber">' + m.wp + ' Wp</span></td>' +
        '<td style="text-align:center;font-size:10.5px;">' + m.eff + ' %</td>' +
        '<td style="text-align:center;font-family:monospace;font-size:10.5px;">' + m.l.toFixed(2) + ' × ' + m.w.toFixed(2) + ' m</td>' +
        '<td style="text-align:center;color:#047857;font-weight:bold;white-space:nowrap;">' + fmtEur(m.price) + '</td>' +
        '<td style="text-align:right;white-space:nowrap;">' +
          '<div style="display:inline-flex;justify-content:flex-end;align-items:center;gap:4px;">' +
            '<button class="cat-btn cat-btn-edit cat-btn-icon" onclick="openEditEquipmentModal(\'modules\', \'' + m.id + '\')" title="Editar módulo">' + svgEdit + '</button>' +
            selBtn +
            delBtn +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  // 2. Inversores
  const invTable = document.getElementById('cat-inverters-table-body');
  if (invTable) {
    invTable.innerHTML = equipmentCatalog.inverters.map((inv, idx) => {
      const isCurrent = cfg.selectedInverterId === inv.id;
      const isCustom = idx >= 5;
      const delBtn = isCustom
        ? ('<button class="cat-btn cat-btn-delete cat-btn-icon" onclick="deleteCatalogItem(\'inverters\',\'' + inv.id + '\')" title="Eliminar">' + svgTrash + '</button>')
        : delPlaceholder;
      const inputs = inv.inputsPerMppt || 1;
      const vMin = inv.vMpptMin || inv.vMpptNomMin || 160;
      const vMax = inv.vMpptMax || inv.vMpptNomMax || 850;
      const iOper = (inv.iMaxOperA || (inv.iMaxScA ? Math.round(inv.iMaxScA * 0.75 * 10) / 10 : 15.0)).toFixed(1);
      const iSc = (inv.iMaxScA || 25.0).toFixed(1);
      const applyBtn = isCurrent
        ? '<button class="cat-btn cat-btn-active-row cat-btn-icon" onclick="applyInverterFromCatalog(\'' + inv.id + '\');closeEquipmentCatalogModal();" title="Inversor activo">' + svgCheck + '</button>'
        : '<button class="cat-btn cat-btn-apply cat-btn-icon" onclick="applyInverterFromCatalog(\'' + inv.id + '\');closeEquipmentCatalogModal();" title="Usar en proyecto">' + svgCheck + '</button>';
      const invMeta = _inferInvPhasesAndHybrid(inv);
      const phasesBadge = invMeta.phases === 3
        ? '<span class="cat-badge cat-badge-purple" title="Trifásico 400 V (3F+N)">3F</span>'
        : '<span class="cat-badge cat-badge-cyan" title="Monofásico 230 V (1F+N)">1F</span>';
      const hybridBadge = invMeta.isHybrid
        ? '<span class="cat-badge cat-badge-emerald" title="Inversor híbrido (compatible con batería)">✓ Sí</span>'
        : '<span style="color:#94A3B8;font-size:10.5px;" title="Solo conexión a red (sin puerto batería)">—</span>';
      const batClassBadge = invMeta.batClass === 'LV'
        ? '<span class="cat-badge cat-badge-cyan" title="Baja tensión de batería (48 V / LV)">LV</span>'
        : (invMeta.batClass === 'HV'
            ? '<span class="cat-badge cat-badge-blue" title="Alta tensión de batería (> 100 V / HV)">HV</span>'
            : '<span style="color:#94A3B8;font-size:10.5px;" title="Sin puerto de batería">—</span>');

      return '<tr class="' + (isCurrent ? 'cat-row-active' : '') + '" style="' + (isCurrent ? 'background:rgba(245,158,11,0.08);' : '') + '">' +
        '<td><b>' + inv.brand + '</b> ' + (isCurrent ? '<span class="cat-badge cat-badge-amber">ACTIVO</span>' : '') + '<br><span style="color:#0369A1;font-size:10.5px;">' + inv.model + '</span> <span style="font-size:10px;color:#64748B;">· ' + (inv.type || 'Híbrido') + '</span></td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-amber">' + inv.kw + ' kW</span></td>' +
        '<td style="text-align:center;white-space:nowrap;">' + phasesBadge + '</td>' +
        '<td style="text-align:center;white-space:nowrap;">' + hybridBadge + '</td>' +
        '<td style="text-align:center;white-space:nowrap;">' + batClassBadge + '</td>' +
        '<td style="text-align:center;font-size:10.5px;">' + inv.mppt + ' MPPT <span style="font-size:10px;color:#047857;">(' + inputs + ' str/mppt)</span></td>' +
        '<td style="text-align:center;font-family:monospace;font-size:10px;">' + (inv.vDcMax || 1000) + 'V <span style="color:#64748B;">(' + vMin + '-' + vMax + 'V)</span></td>' +
        '<td style="text-align:center;font-family:monospace;font-size:10px;"><b style="color:#B45309;">' + iOper + 'A</b> / <span style="color:#047857;">' + iSc + 'A</span></td>' +
        '<td style="text-align:center;color:#047857;font-weight:bold;white-space:nowrap;">' + fmtEur(inv.price) + '</td>' +
        '<td style="text-align:right;white-space:nowrap;">' +
          '<div style="display:inline-flex;justify-content:flex-end;align-items:center;gap:4px;">' +
            '<button class="cat-btn cat-btn-edit cat-btn-icon" onclick="openEditEquipmentModal(\'inverters\', \'' + inv.id + '\')" title="Editar inversor">' + svgEdit + '</button>' +
            applyBtn +
            delBtn +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  // 3. Baterías
  const batTable = document.getElementById('cat-batteries-table-body');
  if (batTable) {
    batTable.innerHTML = equipmentCatalog.batteries.map((bat, idx) => {
      const isCurrent = cfg.selectedBatteryId === bat.id;
      const isCustom = idx >= 6;
      const delBtn = isCustom
        ? ('<button class="cat-btn cat-btn-delete cat-btn-icon" onclick="deleteCatalogItem(\'batteries\',\'' + bat.id + '\')" title="Eliminar">' + svgTrash + '</button>')
        : delPlaceholder;
      const applyBtn = isCurrent
        ? '<button class="cat-btn cat-btn-active-row cat-btn-icon" onclick="applyBatteryFromCatalog(\'' + bat.id + '\');closeEquipmentCatalogModal();" title="Batería activa">' + svgCheck + '</button>'
        : '<button class="cat-btn cat-btn-select cat-btn-icon" onclick="applyBatteryFromCatalog(\'' + bat.id + '\');closeEquipmentCatalogModal();" title="Usar en proyecto">' + svgCheck + '</button>';
      const bCls = _inferBatteryClassForCatalog(bat);
      const bClsBadge = bCls === 'LV'
        ? '<span class="cat-badge cat-badge-cyan" title="Baja tensión (48 V / LV)">LV</span>'
        : (bCls === 'HV'
            ? '<span class="cat-badge cat-badge-blue" title="Alta tensión (> 100 V / HV)">HV</span>'
            : (bCls === 'AC'
                ? '<span class="cat-badge cat-badge-purple" title="Acoplada en alterna (230 V AC)">AC</span>'
                : '<span style="color:#94A3B8;font-size:10.5px;">—</span>'));
      return '<tr class="' + (isCurrent ? 'cat-row-active' : '') + '" style="' + (isCurrent ? 'background:rgba(245,158,11,0.08);' : '') + '">' +
        '<td><b>' + bat.brand + '</b>' + (isCurrent ? ' <span class="cat-badge cat-badge-amber">ACTIVO</span>' : '') + '<br><span style="color:#0369A1;font-size:10.5px;">' + bat.model + '</span></td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-emerald">' + bat.kwh + ' kWh</span></td>' +
        '<td style="text-align:center;white-space:nowrap;">' + bClsBadge + '</td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-cyan">' + (bat.type || 'LFP') + '</span></td>' +
        '<td style="text-align:center;color:#047857;font-weight:bold;white-space:nowrap;">' + fmtEur(bat.price) + '</td>' +
        '<td style="text-align:right;white-space:nowrap;">' +
          '<div style="display:inline-flex;justify-content:flex-end;align-items:center;gap:4px;">' +
            '<button class="cat-btn cat-btn-edit cat-btn-icon" onclick="openEditEquipmentModal(\'batteries\', \'' + bat.id + '\')" title="Editar batería">' + svgEdit + '</button>' +
            applyBtn +
            delBtn +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  // 4. Microinversores
  const mlpeTable = document.getElementById('cat-microinverters-table-body');
  if (mlpeTable) {
    mlpeTable.innerHTML = equipmentCatalog.microinverters.map((mi, idx) => {
      const isCurrent = cfg.selectedMicroinverterId === mi.id;
      const isCustom = idx >= 4;
      const delBtn = isCustom
        ? ('<button class="cat-btn cat-btn-delete cat-btn-icon" onclick="deleteCatalogItem(\'microinverters\',\'' + mi.id + '\')" title="Eliminar">' + svgTrash + '</button>')
        : delPlaceholder;
      const applyBtn = isCurrent
        ? '<button class="cat-btn cat-btn-active-row cat-btn-icon" onclick="applyMicroinverterFromCatalog(\'' + mi.id + '\');closeEquipmentCatalogModal();" title="Microinversor activo">' + svgCheck + '</button>'
        : '<button class="cat-btn cat-btn-select cat-btn-icon" onclick="applyMicroinverterFromCatalog(\'' + mi.id + '\');closeEquipmentCatalogModal();" title="Usar en proyecto">' + svgCheck + '</button>';
      return '<tr class="' + (isCurrent ? 'cat-row-active' : '') + '" style="' + (isCurrent ? 'background:rgba(245,158,11,0.08);' : '') + '">' +
        '<td><b>' + mi.brand + '</b>' + (isCurrent ? ' <span class="cat-badge cat-badge-amber">ACTIVO</span>' : '') + '<br><span style="color:#0369A1;font-size:10.5px;">' + mi.model + '</span></td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-amber">' + (mi.kw * 1000) + ' W</span></td>' +
        '<td style="text-align:center;"><span class="cat-badge cat-badge-purple">' + (mi.type || 'Microinversor') + '</span></td>' +
        '<td style="text-align:center;color:#047857;font-weight:bold;white-space:nowrap;">' + fmtEur(mi.price) + '</td>' +
        '<td style="text-align:right;white-space:nowrap;">' +
          '<div style="display:inline-flex;justify-content:flex-end;align-items:center;gap:4px;">' +
            '<button class="cat-btn cat-btn-edit cat-btn-icon" onclick="openEditEquipmentModal(\'microinverters\', \'' + mi.id + '\')" title="Editar microinversor">' + svgEdit + '</button>' +
            applyBtn +
            delBtn +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  const searchInp = document.getElementById('cat-search-input');
  filterEquipmentCatalogRows(searchInp ? searchInp.value : '');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    try { lucide.createIcons(); } catch(e){}
  }
  if (typeof updateCatalogHeaderIcons === 'function') updateCatalogHeaderIcons();
}

function applyInverterFromCatalog(invId) {
  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.userManuallySelectedInverter = true;
  }
  const inv = equipmentCatalog.inverters.find(i => i.id === invId);
  if (!inv) return;
  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.selectedInverterId = invId;
  }
  const selInv = document.getElementById('step3-sel-inverter');
  if (selInv) selInv.value = invId;
  const invCostEl = document.getElementById('cfg-pres-inv');
  if (invCostEl) invCostEl.value = inv.price;
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
  showStatus('INVERSOR ASIGNADO: ' + inv.brand + ' ' + inv.model + ' (' + inv.kw + ' kW)', 2500);
}

function applyMicroinverterFromCatalog(miId) {
  const cat = (typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : window.equipmentCatalog;
  if (!cat || !Array.isArray(cat.microinverters)) return;
  const mi = cat.microinverters.find(function(m) { return m.id === miId; });
  if (!mi) return;
  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.selectedTopology = 'microinverter';
    window.solarProjectConfig.selectedMicroinverterId = miId;
    window.solarProjectConfig.userManuallySelectedInverter = true;
  }
  if (typeof step3SetTopology === 'function') {
    step3SetTopology('microinverter');
  }
  if (typeof populateStep3EquipmentSelectors === 'function') {
    populateStep3EquipmentSelectors();
  }
  const selMi = document.getElementById('step3-sel-microinverter');
  if (selMi) selMi.value = miId;
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
  if (typeof showStatus === 'function') {
    showStatus('MICROINVERSOR ASIGNADO: ' + mi.brand + ' ' + mi.model + ' (' + (mi.kw * 1000) + ' W)', 2500);
  }
}
window.applyMicroinverterFromCatalog = applyMicroinverterFromCatalog;

function applyBatteryFromCatalog(batId) {
  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.userManuallySelectedBattery = true;
    window.solarProjectConfig.userManuallySelectedInverter = true;
  }
  const bat = equipmentCatalog.batteries.find(b => b.id === batId);
  if (!bat) return;
  if (typeof window !== 'undefined' && window.solarProjectConfig) {
    window.solarProjectConfig.selectedBatteryId = batId;
  }
  if (typeof populateStep3EquipmentSelectors === 'function') {
    populateStep3EquipmentSelectors();
  } else if (typeof window !== 'undefined' && typeof window.populateStep3EquipmentSelectors === 'function') {
    window.populateStep3EquipmentSelectors();
  }
  const selBatId = document.getElementById('step3-sel-battery');
  if (selBatId) selBatId.value = batId;
  const batCostEl = document.getElementById('cfg-pres-bat');
  const rowBat = document.getElementById('row-bat-cost');
  const selBat = document.getElementById('cfg-pres-bat-opt');
  if (batCostEl) batCostEl.value = bat.price;
  if (rowBat) rowBat.style.display = bat.kwh > 0 ? 'flex' : 'none';
  if (selBat) {
    if (bat.kwh === 0) selBat.value = '0';
    else if (bat.kwh <= 5.5) selBat.value = '5';
    else if (bat.kwh <= 10.5) selBat.value = '10';
    else selBat.value = '15';
  }
  if (typeof step3UpdateHardwareSelection === 'function') {
    step3UpdateHardwareSelection();
  }
  if (typeof wpRenderBattery3D === 'function') {
    wpRenderBattery3D();
  }
  showStatus('BATERÍA ASIGNADA: ' + bat.brand + ' ' + bat.model + ' (' + bat.kwh + ' kWh)', 2500);
}

function wpRenderBattery3D(inverterCartesian) {
  if (typeof viewer === 'undefined' || !viewer || !window.inverterEquipmentState) return;
  const s = window.inverterEquipmentState;
  const basePos = inverterCartesian || s.position;
  if (!basePos) return;

  const cat = (typeof equipmentCatalog !== 'undefined') ? equipmentCatalog : (typeof DEFAULT_EQUIPMENT_CATALOG !== 'undefined' ? DEFAULT_EQUIPMENT_CATALOG : null);
  const cfg = window.solarProjectConfig || {};

  // Si no hay batería configurada o es 'bat_none', purgar entidad y etiqueta 3D
  if (!cfg.selectedBatteryId || cfg.selectedBatteryId === 'bat_none') {
    if (s.batteryEntity) {
      try { viewer.entities.remove(s.batteryEntity); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
      s.batteryEntity = null;
    }
    if (s.batteryLabel2D) {
      try { if (typeof removeLabel2DEntity === 'function') removeLabel2DEntity(s.batteryLabel2D); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
      s.batteryLabel2D = null;
    }
    s.batteryPosition = null;
    s.batteryCarto = null;
    if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();
    return;
  }

  const batItem = (cat && cat.batteries) ? cat.batteries.find(b => b.id === cfg.selectedBatteryId) : null;
  if (!batItem || batItem.id === 'bat_none' || (typeof batItem.kwh === 'number' && batItem.kwh <= 0)) {
    if (s.batteryEntity) {
      try { viewer.entities.remove(s.batteryEntity); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
      s.batteryEntity = null;
    }
    if (s.batteryLabel2D) {
      try { if (typeof removeLabel2DEntity === 'function') removeLabel2DEntity(s.batteryLabel2D); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
      s.batteryLabel2D = null;
    }
    s.batteryPosition = null;
    s.batteryCarto = null;
    if (typeof wpCalculateAndRenderInverterCables === 'function') wpCalculateAndRenderInverterCables();
    return;
  }

  const batCount = Math.max(1, (cfg.autoSizing && cfg.autoSizing.batteries && cfg.autoSizing.batteries.count) || 1);
  const batModelName = batItem.brand ? (batItem.brand + ' ' + batItem.model) : (batItem.model || 'Batería LFP 5kWh');
  const batTotalKWh = (batItem.kwh || 5.0) * batCount;
  const batHeight = Math.min(1.4, 0.65 + (batCount - 1) * 0.20);

  // Si ya tiene posición personalizada en la escena, conservarla; si no, colocarla 65cm a la izquierda del inversor
  let batCartesian = s.batteryPosition;
  let batPosCarto = null;
  if (!batCartesian) {
    batPosCarto = Cesium.Cartographic.fromCartesian(basePos);
    batCartesian = Cesium.Cartesian3.fromRadians(batPosCarto.longitude - 0.00000009, batPosCarto.latitude - 0.00000006, batPosCarto.height + (batHeight / 2.0));
    s.batteryPosition = batCartesian;
    s.batteryCarto = { latitude: Cesium.Math.toDegrees(batPosCarto.latitude - 0.00000006), longitude: Cesium.Math.toDegrees(batPosCarto.longitude - 0.00000009), height: batPosCarto.height };
  } else {
    batPosCarto = Cesium.Cartographic.fromCartesian(batCartesian);
  }

  // Purgar entidad anterior antes de crear la actualizada
  if (s.batteryEntity) {
    try { viewer.entities.remove(s.batteryEntity); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
    s.batteryEntity = null;
  }
  if (s.batteryLabel2D) {
    try { if (typeof removeLabel2DEntity === 'function') removeLabel2DEntity(s.batteryLabel2D); } catch(e) { if(window.RA_ErrorHandler) window.RA_ErrorHandler.handle(e, 'Entidad/Primitiva Cesium'); }
    s.batteryLabel2D = null;
  }

  const fnSvgUri = (typeof getSafeSvgDataUri === 'function') ? getSafeSvgDataUri : function(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); };
  const fnScaleDims = (typeof wpBoxDimsScaled === 'function') ? wpBoxDimsScaled : function(d) { return d; };
  const batSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 24 24" fill="#0F172A" stroke="#10B981" stroke-width="2"><rect x="6" y="7" width="12" height="14" rx="2" fill="#1e293b"/><line x1="9" y1="3" x2="15" y2="3"/><line x1="9" y1="11" x2="15" y2="11"/><line x1="9" y1="15" x2="15" y2="15"/></svg>';
  const batEntity = viewer.entities.add({
    id: 'ra_battery_storage_box_3d',
    name: 'Sistema de Baterías LFP (' + batModelName + ')',
    position: batCartesian,
    billboard: {
      image: fnSvgUri(batSvg),
      scale: 0.85,
      heightReference: Cesium.HeightReference.NONE,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      eyeOffset: new Cesium.Cartesian3(0, 0, -10.0),
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM
    },
    box: {
      dimensions: fnScaleDims(new Cesium.Cartesian3(0.60, 0.25, batHeight), batCartesian),
      material: Cesium.Color.fromCssColorString('#0F172A'),
      outline: true,
      outlineColor: Cesium.Color.fromCssColorString('#10B981'),
      shadows: Cesium.ShadowMode.ENABLED
    }
  });
  s.batteryEntity = batEntity;
  if (typeof s.batteryRotation === 'undefined') s.batteryRotation = 0;

  const batCurStep = (typeof wpCurrentStep !== 'undefined') ? wpCurrentStep : ((typeof window !== 'undefined' && window.wpCurrentStep) || 1);
  const batShouldShow = (batCurStep >= 4);
  batEntity.show = batShouldShow;

  const batLabelText = '🔋 BATERÍA LFP (' + batTotalKWh.toFixed(1) + ' kWh)\n' + batCount + 'x ' + (batItem.brand || 'LFP');
  if (typeof addLabelEntity === 'function') {
    s.batteryLabel2D = addLabelEntity(batCartesian, batLabelText, -46, {
      bg: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#10B981',
      textColor: '#FFFFFF',
      font: "bold 10px 'JetBrains Mono', monospace",
      category: 'electrical',
      equipmentType: 'battery'
    });
    if (s.batteryLabel2D) s.batteryLabel2D.show = batShouldShow;
  }

  if (typeof wpCalculateAndRenderInverterCables === 'function') {
    wpCalculateAndRenderInverterCables();
  }
}
window.wpRenderBattery3D = wpRenderBattery3D;

function deleteCatalogItem(category, id) {
  if (category === 'wind_turbines') {
    if (window.RAWindCatalog && typeof window.RAWindCatalog.remove === 'function') {
      window.RAWindCatalog.remove(id);
      window.RAWindCatalog.refreshPanel();
      showStatus('AEROGENERADOR ELIMINADO DEL CATÁLOGO', 1800);
    }
    return;
  }
  if (!equipmentCatalog[category]) return;
  equipmentCatalog[category] = equipmentCatalog[category].filter(item => item.id !== id);
  saveEquipmentCatalog();
  populateEquipmentModalUI();
  showStatus('ELEMENTO ELIMINADO DEL CATÁLOGO', 1800);
}

function addNewEquipmentFromForm() {
  const type = document.getElementById('new-eq-type').value;
  const brand = (document.getElementById('new-eq-brand').value || 'Personalizado').trim();
  const model = (document.getElementById('new-eq-model').value || 'Modelo Custom').trim();
  const price = Math.max(parseFloat(document.getElementById('new-eq-price').value) || 100, 0);

  const id = 'custom_' + Date.now();

  if (type === 'module') {
    const wp = Math.max(parseFloat(document.getElementById('new-mod-wp').value) || 450, 50);
    const l = Math.max(parseFloat(document.getElementById('new-mod-largo').value) || 2.10, 0.4);
    const w = Math.max(parseFloat(document.getElementById('new-mod-ancho').value) || 1.05, 0.3);
    const eff = Math.max(parseFloat(document.getElementById('new-mod-eff').value) || 21.5, 1);
    const vMaxSystem = Math.max(parseFloat(document.getElementById('new-mod-vmaxsys') ? document.getElementById('new-mod-vmaxsys').value : 1500) || 1500, 600);
    const tec = (document.getElementById('new-mod-tec') ? document.getElementById('new-mod-tec').value : 'Monocristalino') || 'Monocristalino';

    equipmentCatalog.modules.push({
      id, brand, model, tec, l, w, wp, eff, price,
      voc: Math.round(wp * 0.092 * 10) / 10,
      isc: Math.round((wp / 34.5) * 10) / 10,
      vmp: Math.round(wp * 0.076 * 10) / 10,
      imp: Math.round((wp / 38.0) * 10) / 10,
      vMaxSystem,
      tier: 'Custom'
    });
    saveEquipmentCatalog();
    onSelectModuleFromDropdown(id);
    switchCatalogTab('modules');
    showStatus('NUEVO MÓDULO "' + brand + ' ' + model + '" AÑADIDO Y SELECCIONADO', 2500);
  } else if (type === 'inverter') {
    const kw = Math.max(parseFloat(document.getElementById('new-inv-kw').value) || 5.0, 0.5);
    const mppt = parseInt(document.getElementById('new-inv-mppt').value, 10) || 2;
    const inputs = parseInt(document.getElementById('new-inv-inputs').value, 10) || 1;
    const vDcMax = parseFloat(document.getElementById('new-inv-vdcmax').value) || 1000;
    const vStart = parseFloat(document.getElementById('new-inv-vstart').value) || 120;
    const iMaxOperA = parseFloat(document.getElementById('new-inv-imaxoper').value) || 15.0;
    const iMaxScA = parseFloat(document.getElementById('new-inv-imaxsc').value) || 25.0;
    const invType = (document.getElementById('new-inv-type') ? document.getElementById('new-inv-type').value : 'Híbrido') || 'Híbrido';
    const vBatMin = parseFloat(document.getElementById('new-inv-vbatmin') ? document.getElementById('new-inv-vbatmin').value : 0) || 0;
    const vBatMax = parseFloat(document.getElementById('new-inv-vbatmax') ? document.getElementById('new-inv-vbatmax').value : 0) || 0;
    const hasBatPort = (vBatMin > 0 && vBatMax >= vBatMin) || /h[ií]brido|hybrid/i.test(invType);
    const phases = /trif[áa]sico|3f/i.test(invType) || kw > 6.0 ? 3 : 1;

    const newInvObj = {
      id, brand, model, kw, phases, vAcNom: phases === 3 ? 400 : 230, mppt, inputsPerMppt: inputs,
      vDcMax, vStart, vMpptMin: Math.round(vStart * 0.8), vMpptMax: Math.round(vDcMax * 0.85),
      vMpptNomMin: Math.round(vStart * 1.1), vMpptNomMax: Math.round(vDcMax * 0.8),
      batterySupported: hasBatPort,
      iMaxOperA, iMaxScA, maxOverload: 1.30,
      type: invType, eff: 98.2, price
    };
    if (vBatMin > 0 && vBatMax >= vBatMin) {
      newInvObj.vBatMin = vBatMin;
      newInvObj.vBatMax = vBatMax;
      newInvObj.vBatNom = Math.round((vBatMin + vBatMax) / 2);
    }
    equipmentCatalog.inverters.push(newInvObj);
    saveEquipmentCatalog();
    applyInverterFromCatalog(id);
    switchCatalogTab('inverters');
    showStatus('NUEVO INVERSOR AÑADIDO Y APLICADO', 2500);
  } else if (type === 'battery') {
    const kwh = Math.max(parseFloat(document.getElementById('new-bat-kwh').value) || 5.0, 1.0);
    const batType = (document.getElementById('new-bat-type') ? document.getElementById('new-bat-type').value : 'LFP Litio') || 'LFP Litio';
    const coupling = (document.getElementById('new-bat-coupling') ? document.getElementById('new-bat-coupling').value : 'dc') || 'dc';
    const vBatMin = Math.max(parseFloat(document.getElementById('new-bat-vmin') ? document.getElementById('new-bat-vmin').value : (coupling === 'ac' ? 207 : 44)) || (coupling === 'ac' ? 207 : 44), 10);
    const vBatMax = Math.max(parseFloat(document.getElementById('new-bat-vmax') ? document.getElementById('new-bat-vmax').value : (coupling === 'ac' ? 253 : 58)) || (coupling === 'ac' ? 253 : 58), vBatMin);
    const vBatNom = Math.round((vBatMin + vBatMax) / 2);
    const vBatClass = coupling === 'ac' ? 'AC' : (vBatMax <= 80 ? 'LV' : 'HV');

    equipmentCatalog.batteries.push({ id, brand, model, kwh, type: batType, coupling, vBatClass, vBatNom, vBatMin, vBatMax, price });
    saveEquipmentCatalog();
    applyBatteryFromCatalog(id);
    switchCatalogTab('batteries');
    showStatus('NUEVA BATERÍA AÑADIDA Y APLICADA', 2500);
  } else if (type === 'microinverter') {
    const kw = Math.max(parseFloat(document.getElementById('new-mi-kw') ? document.getElementById('new-mi-kw').value : 0.45) || 0.45, 0.1);
    const miType = (document.getElementById('new-mi-type') ? document.getElementById('new-mi-type').value : 'Microinversor') || 'Microinversor';
    const vDcMax = Math.max(parseFloat(document.getElementById('new-mi-vdcmax') ? document.getElementById('new-mi-vdcmax').value : 60) || 60, 20);
    const vMpptMin = Math.max(parseFloat(document.getElementById('new-mi-vmpptmin') ? document.getElementById('new-mi-vmpptmin').value : 18) || 18, 10);
    const vMpptMax = Math.max(parseFloat(document.getElementById('new-mi-vmpptmax') ? document.getElementById('new-mi-vmpptmax').value : 55) || 55, vMpptMin);
    const vStart = Math.max(parseFloat(document.getElementById('new-mi-vstart') ? document.getElementById('new-mi-vstart').value : 22) || 22, 10);
    const iDcMaxRaw = document.getElementById('new-mi-idcmax') ? parseFloat(document.getElementById('new-mi-idcmax').value) : NaN;
    const iDcMax = Number.isFinite(iDcMaxRaw) && iDcMaxRaw > 0 ? iDcMaxRaw : undefined;
    const compatibilityMode = (document.getElementById('new-mi-compat-mode') ? document.getElementById('new-mi-compat-mode').value : '').trim();
    const compatBrandsRaw = (document.getElementById('new-mi-compat-brands') ? document.getElementById('new-mi-compat-brands').value : '').trim();
    const compatibleBrands = compatBrandsRaw
      ? compatBrandsRaw.split(/[,;]+/).map(s => s.trim()).filter(Boolean)
      : [];

    const newMlpe = { id, brand, model, kw, type: miType, vDcMax, vMpptMin, vMpptMax, vStart, vAcNom: 230, price };
    if (iDcMax !== undefined) newMlpe.iDcMax = iDcMax;
    if (compatibilityMode) newMlpe.compatibilityMode = compatibilityMode;
    if (compatibleBrands.length > 0) newMlpe.compatibleBrands = compatibleBrands;

    equipmentCatalog.microinverters.push(newMlpe);
    saveEquipmentCatalog();
    if (typeof populateStep3EquipmentSelectors === 'function') populateStep3EquipmentSelectors();
    if (typeof step3UpdateHardwareSelection === 'function') step3UpdateHardwareSelection();
    switchCatalogTab('microinverters');
    showStatus('NUEVO EQUIPO MLPE / OPTIMIZADOR AÑADIDO', 2500);
  } else if (type === 'wind_turbine') {
    const kw = Math.max(parseFloat(document.getElementById('new-wt-kw') ? document.getElementById('new-wt-kw').value : 10) || 10, 0.5);
    const diam = Math.max(parseFloat(document.getElementById('new-wt-diameter') ? document.getElementById('new-wt-diameter').value : 5) || 5, 0.5);
    const wtType = (document.getElementById('new-wt-type') ? document.getElementById('new-wt-type').value : 'HAWT') || 'HAWT';
    const bladeInEl = document.getElementById('new-wt-blade-height');
    const bladeHeight = (bladeInEl && parseFloat(bladeInEl.value) > 0)
      ? parseFloat(bladeInEl.value)
      : (wtType === 'VAWT' ? Math.round(diam * 1.4 * 10) / 10 : Math.round(diam / 2 * 10) / 10);
    const heightsStr = (document.getElementById('new-wt-heights') ? document.getElementById('new-wt-heights').value : '12, 18, 24') || '12, 18, 24';
    const hubHeights = heightsStr.split(',').map(s => parseFloat(s.trim())).filter(n => !isNaN(n) && n > 0);
    const iec = (document.getElementById('new-wt-iec') ? document.getElementById('new-wt-iec').value : 'III') || 'III';
    const noise = Math.max(parseFloat(document.getElementById('new-wt-noise') ? document.getElementById('new-wt-noise').value : 95) || 95, 30);
    const cutin = parseFloat(document.getElementById('new-wt-cutin') ? document.getElementById('new-wt-cutin').value : 2.5) || 2.5;
    const ratedSpeed = parseFloat(document.getElementById('new-wt-ratedspeed') ? document.getElementById('new-wt-ratedspeed').value : 11.0) || 11.0;
    const cutout = parseFloat(document.getElementById('new-wt-cutout') ? document.getElementById('new-wt-cutout').value : 25.0) || 25.0;
    const survival = parseFloat(document.getElementById('new-wt-survival') ? document.getElementById('new-wt-survival').value : 59.5) || 59.5;

    const turbineId = window.RAWindCatalog && typeof window.RAWindCatalog.generateId === 'function'
      ? window.RAWindCatalog.generateId(brand, model)
      : ('wt_' + Date.now());

    const newTurbine = {
      id: turbineId,
      manufacturer: brand,
      model: model,
      type: wtType,
      ratedPowerW: Math.round(kw * 1000),
      rotorDiameterM: diam,
      bladeHeightM: bladeHeight,
      bladeLength: bladeHeight,
      bladeCount: (wtType === 'VAWT') ? 2 : 3,
      hubHeightsAvailableM: hubHeights.length > 0 ? hubHeights : [12, 18, 24],
      cutInSpeedMs: cutin,
      ratedSpeedMs: ratedSpeed,
      cutOutSpeedMs: cutout,
      survivalSpeedMs: survival,
      iecClass: iec,
      acousticPowerLwaDba: noise,
      priceEur: price,
      turbulenceIntensityPct: Math.max(5, Math.min(30, parseFloat(document.getElementById('new-wt-ti') ? document.getElementById('new-wt-ti').value : 14.0) || 14.0)),
      lowLoadEfficiencyPct: Math.max(50, Math.min(98, parseFloat(document.getElementById('new-wt-lowload-eff') ? document.getElementById('new-wt-lowload-eff').value : 80.0) || 80.0)),
      powerCurve: (window.RAWindCatalog && typeof window.RAWindCatalog.parsePowerCurveText === 'function' && document.getElementById('new-wt-curve-text'))
        ? window.RAWindCatalog.parsePowerCurveText(document.getElementById('new-wt-curve-text').value)
        : [],
      electrical: {
        generatorType: 'PMSG',
        outputVoltageV: parseInt(document.getElementById('new-wt-voltage') ? document.getElementById('new-wt-voltage').value : '400', 10) || 400,
        rectifierIncluded: true,
        dumpLoadRequiredKw: Math.max(0.5, parseFloat(document.getElementById('new-wt-dumpload') ? document.getElementById('new-wt-dumpload').value : (kw * 1.2)) || Math.round(kw * 1.2 * 10) / 10)
      },
      structural: {
        nacelleMassKg: Math.round(kw * 30),
        rotorMassKg: Math.round(kw * 12),
        maxThrustKn: Math.round(kw * 0.8 * 10) / 10,
        naturalFrequencyHz: 0.8
      }
    };

    if (window.RAWindCatalog && typeof window.RAWindCatalog.upsert === 'function') {
      window.RAWindCatalog.upsert(newTurbine);
      window.RAWindCatalog.refreshPanel();
    }
    switchCatalogTab('wind_turbines');
    showStatus('NUEVO AEROGENERADOR AÑADIDO Y DISPONIBLE', 2500);
  }
}

function initUnifiedWorkPlaneSystem() {
  const currentViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
  const currentScene = currentViewer ? currentViewer.scene : null;
  if (!currentViewer || !currentScene || !currentScene.canvas) {
    if (typeof window !== 'undefined' && !window._wpInitPending) {
      window._wpInitPending = true;
      const _chkWpViewer = setInterval(() => {
        const checkViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
        const checkScene = checkViewer ? checkViewer.scene : null;
        if (checkViewer && checkScene && checkScene.canvas) {
          clearInterval(_chkWpViewer);
          window._wpInitPending = false;
          initUnifiedWorkPlaneSystem();
        }
      }, 100);
    }
    return;
  }
  ensureTriadCanvas();
  try { initTriad3DEntities(); } catch(e){}
  if (typeof populateModuleDropdown === 'function') populateModuleDropdown();
  if (typeof wpUpdateUI === 'function') wpUpdateUI();
}


  // ── EXPORTACIÓN AL NAMESPACE GLOBAL Y WINDOW.RA ─────────────────────
  window.WP = WP;
  if (typeof triadState !== 'undefined') window.triadState = triadState;
  if (typeof vtxGizmoState !== 'undefined') window.vtxGizmoState = vtxGizmoState;
  if (typeof obsGizmoState !== 'undefined') window.obsGizmoState = obsGizmoState;
  if (typeof panelGizmoState !== 'undefined') window.panelGizmoState = panelGizmoState;
  if (typeof magneticSnapActive !== 'undefined') window.magneticSnapActive = magneticSnapActive;

  // Funciones primarias del Plano de Trabajo 3D y Stepper
  if (typeof wpStartDefinePlane !== 'undefined') window.wpStartDefinePlane = wpStartDefinePlane;
  if (typeof wpAddPlanePoint !== 'undefined') window.wpAddPlanePoint = wpAddPlanePoint;
  if (typeof wpComputePlaneFrom3Points !== 'undefined') window.wpComputePlaneFrom3Points = wpComputePlaneFrom3Points;
  if (typeof wpSetMode !== 'undefined') window.wpSetMode = wpSetMode;
  if (typeof wpGetActivePlane !== 'undefined') window.wpGetActivePlane = wpGetActivePlane;
  if (typeof wpSelectActivePlane !== 'undefined') window.wpSelectActivePlane = wpSelectActivePlane;
  if (typeof wpEditActivePlane !== 'undefined') window.wpEditActivePlane = wpEditActivePlane;
  if (typeof wpDeleteActivePlane !== 'undefined') window.wpDeleteActivePlane = wpDeleteActivePlane;
  if (typeof wpDeletePlane !== 'undefined') window.wpDeletePlane = wpDeletePlane;
  if (typeof wpTogglePlaneVertices !== 'undefined') window.wpTogglePlaneVertices = wpTogglePlaneVertices;
  if (typeof wpSetAxisMode !== 'undefined') window.wpSetAxisMode = wpSetAxisMode;
  if (typeof wpProjectPointToActivePlane !== 'undefined') window.wpProjectPointToActivePlane = wpProjectPointToActivePlane;
  if (typeof wpRayPlane !== 'undefined') window.wpRayPlane = wpRayPlane;
  if (typeof wpGoToStep !== 'undefined') window.wpGoToStep = wpGoToStep;
  if (typeof wpUpdateLayoutFastMetrics !== 'undefined') window.wpUpdateLayoutFastMetrics = wpUpdateLayoutFastMetrics;

  // Polilíneas y faldones
  if (typeof startPolylineDrawMode !== 'undefined') window.startPolylineDrawMode = startPolylineDrawMode;
  if (typeof wpAddPolylinePoint !== 'undefined') window.wpAddPolylinePoint = wpAddPolylinePoint;
  if (typeof wpCloseActivePolyline !== 'undefined') window.wpCloseActivePolyline = wpCloseActivePolyline;
  if (typeof wpSelectPolyline !== 'undefined') window.wpSelectPolyline = wpSelectPolyline;
  if (typeof wpSelectVertex !== 'undefined') window.wpSelectVertex = wpSelectVertex;
  if (typeof wpDeleteSelectedPolyline !== 'undefined') window.wpDeleteSelectedPolyline = wpDeleteSelectedPolyline;
  if (typeof wpStartStampPolyline !== 'undefined') window.wpStartStampPolyline = wpStartStampPolyline;
  if (typeof wpStartMovePolyline !== 'undefined') window.wpStartMovePolyline = wpStartMovePolyline;
  if (typeof wpUpdateStampPolylinePreview !== 'undefined') window.wpUpdateStampPolylinePreview = wpUpdateStampPolylinePreview;
  if (typeof wpCommitStampPolyline !== 'undefined') window.wpCommitStampPolyline = wpCommitStampPolyline;
  if (typeof wpCancelStampPolyline !== 'undefined') window.wpCancelStampPolyline = wpCancelStampPolyline;
  if (typeof wpDeleteSelectedVertexFromList !== 'undefined') window.wpDeleteSelectedVertexFromList = wpDeleteSelectedVertexFromList;
  if (typeof wpInsertPointInSelectedPoly !== 'undefined') window.wpInsertPointInSelectedPoly = wpInsertPointInSelectedPoly;
  if (typeof wpStartInsertPolylinePoint !== 'undefined') window.wpStartInsertPolylinePoint = wpStartInsertPolylinePoint;
  if (typeof wpUpdateInsertPolylinePointPreview !== 'undefined') window.wpUpdateInsertPolylinePointPreview = wpUpdateInsertPolylinePointPreview;
  if (typeof wpCommitInsertPolylinePoint !== 'undefined') window.wpCommitInsertPolylinePoint = wpCommitInsertPolylinePoint;
  if (typeof wpCancelInsertPolylinePoint !== 'undefined') window.wpCancelInsertPolylinePoint = wpCancelInsertPolylinePoint;
  if (typeof wpSyncVertexInputs !== 'undefined') window.wpSyncVertexInputs = wpSyncVertexInputs;
  if (typeof wpRenderAllPolylines !== 'undefined') window.wpRenderAllPolylines = wpRenderAllPolylines;
  if (typeof wpRenderActivePlaneGizmo !== 'undefined') window.wpRenderActivePlaneGizmo = wpRenderActivePlaneGizmo;
  if (typeof wpPolylineArea3D !== 'undefined') window.wpPolylineArea3D = wpPolylineArea3D;
  if (typeof wpClearEntGroup !== 'undefined') window.wpClearEntGroup = wpClearEntGroup;
  if (typeof wpEnsureCounterClockwisePoints !== 'undefined') window.wpEnsureCounterClockwisePoints = wpEnsureCounterClockwisePoints;
  if (typeof wpSetPolyOrientation !== 'undefined') window.wpSetPolyOrientation = wpSetPolyOrientation;
  
function wpSetPolyBallastBlocksCount(polyIdx, count) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const num = parseInt(count, 10) || 2;
  const poly = WP.polylines[polyIdx];
  poly.blocksPerPanel = num;
  if (!poly.estructura) poly.estructura = { tipo: 'balasto_bloques' };
  poly.estructura.blocksPerPanel = num;
  if (typeof updateBOMTreeUI === 'function') updateBOMTreeUI();
  if (typeof wpUpdateStep3UI === 'function') wpUpdateStep3UI();
  if (typeof window.showStatus === 'function') {
    window.showStatus("Bloques de lastre por placa actualizados: " + num + " uds", 2500);
  }
}
window.wpSetPolyBallastBlocksCount = wpSetPolyBallastBlocksCount;

if (typeof wpSetPolyStructure !== 'undefined') window.wpSetPolyStructure = wpSetPolyStructure;
  if (typeof wpGetFaldonOrientationComparison !== 'undefined') window.wpGetFaldonOrientationComparison = wpGetFaldonOrientationComparison;
  if (typeof wpTogglePolyWalkway !== 'undefined') window.wpTogglePolyWalkway = wpTogglePolyWalkway;
  if (typeof wpApplyPolyWalkwayToAll !== 'undefined') window.wpApplyPolyWalkwayToAll = wpApplyPolyWalkwayToAll;
  if (typeof wpSetPolyTilt !== 'undefined') window.wpSetPolyTilt = wpSetPolyTilt;
  if (typeof wpSetPolyTiltRealtime !== 'undefined') window.wpSetPolyTiltRealtime = wpSetPolyTiltRealtime;
  if (typeof wpSetPolyAzimuthRealtime !== 'undefined') window.wpSetPolyAzimuthRealtime = wpSetPolyAzimuthRealtime;
  if (typeof wpUpdatePanelShadingAndMLPE !== 'undefined') window.wpUpdatePanelShadingAndMLPE = wpUpdatePanelShadingAndMLPE;

  // Tríada CAD y Gizmos
  if (typeof ensureTriadCanvas !== 'undefined') window.ensureTriadCanvas = ensureTriadCanvas;
  if (typeof initTriad3DEntities !== 'undefined') window.initTriad3DEntities = initTriad3DEntities;
  if (typeof renderTriad2D !== 'undefined') window.renderTriad2D = renderTriad2D;
  if (typeof updateTriadAtMouse !== 'undefined') window.updateTriadAtMouse = updateTriadAtMouse;
  if (typeof changeTriadScale !== 'undefined') window.changeTriadScale = changeTriadScale;
  if (typeof cursorGizmoShowAt !== 'undefined') window.cursorGizmoShowAt = cursorGizmoShowAt;
  if (typeof cursorGizmoHide !== 'undefined') window.cursorGizmoHide = cursorGizmoHide;
  if (typeof checkVertexGizmoHit !== 'undefined') window.checkVertexGizmoHit = checkVertexGizmoHit;
  if (typeof getSelectedVertexData !== 'undefined') window.getSelectedVertexData = getSelectedVertexData;
  if (typeof obsComputeUV !== 'undefined') window.obsComputeUV = obsComputeUV;

  // Paso 3 Auto-dimensionamiento y Catálogo
  if (typeof wpComputeAutoSizing !== 'undefined') window.wpComputeAutoSizing = wpComputeAutoSizing;
  if (typeof step3RenderAutoSizingUI !== 'undefined') window.step3RenderAutoSizingUI = step3RenderAutoSizingUI;
  if (typeof wpQuickPreview3DFromStep3 !== 'undefined') window.wpQuickPreview3DFromStep3 = wpQuickPreview3DFromStep3;
  if (typeof wpResetAutoSizing !== 'undefined') window.wpResetAutoSizing = wpResetAutoSizing;
  if (typeof step3SetTopology !== 'undefined') window.step3SetTopology = step3SetTopology;
// ═══════════════════════════════════════════════════════════════════════════
// 🌟 INTEGRACIÓN DE INCLINACIÓN ÓPTIMA, CASACIÓN DE INVERSORES Y MLPE
// ═══════════════════════════════════════════════════════════════════════════

function wpApplyRoofPreset(polyIdx, presetType) {
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const lat = (typeof solarProjectConfig !== 'undefined' && solarProjectConfig.latitude) ? solarProjectConfig.latitude : 40.41;
  const lon = (typeof solarProjectConfig !== 'undefined' && solarProjectConfig.longitude) ? solarProjectConfig.longitude : -3.70;

  if (typeof computeTiltYieldCurve === 'function') {
    const yieldData = computeTiltYieldCurve(lat, lon, poly.modAzimuth === 'auto' ? 180 : Number(poly.modAzimuth));
    let targetTilt = 15;
    if (presetType === 'max_annual') targetTilt = yieldData.optimalTilt;
    else if (presetType === 'max_density') targetTilt = 12;
    else if (presetType === 'coplanar') targetTilt = 0;

    poly.modTilt = targetTilt;
    poly.structureConfig = poly.structureConfig || {};
    poly.structureConfig.tiltDeg = targetTilt;
    poly.structureConfig.type = (targetTilt === 0) ? 'coplanar' : (targetTilt >= 25 ? 'triangles_30' : 'triangles_15');

    if (typeof computeInterRowPitch === 'function') {
      const pitchInfo = computeInterRowPitch({ moduleLength: 2.2, tiltDeg: targetTilt, latitude: lat });
      poly.structureConfig.pitchMeters = pitchInfo.totalPitchM;
    }
  }

  wpUpdateStep3UI();
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
}

window.wpOpenSmartInverterMatchingModal = wpOpenSmartInverterMatchingModal;
window.wpApplyInverterScenario = wpApplyInverterScenario;

function wpOpenSmartInverterMatchingModal() {
  const container = document.getElementById('step3-smart-inverter-recommendations');
  if (!container) return;

  const catalog = (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && equipmentCatalog.inverters) ? equipmentCatalog.inverters : [];
  const cfg = window.solarProjectConfig || {};
  const allModules = (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules)) ? equipmentCatalog.modules : [];
  const selectedMod = allModules.find(m => m.id === cfg.selectedModuleId) || allModules[0] || (typeof panelConfig !== 'undefined' ? panelConfig : { wp: 450, isc: 13.8, voc: 41.5, vmp: 34.5, imp: 13.05 });

  let totalPanels = 0;
  let totalKwp = 0;
  if (typeof window.RAModulesBreakdown !== 'undefined' && typeof window.RAModulesBreakdown.getEffectiveFieldTotals === 'function') {
    const _ft = window.RAModulesBreakdown.getEffectiveFieldTotals({
      fallbackEstimated: cfg.lastEstimatedPanels || 24,
      moduleId: cfg.selectedModuleId
    });
    totalPanels = _ft.totalPanels;
    totalKwp = _ft.totalKwp;
  } else {
    totalPanels = (Array.isArray(window.allRenderedPanels) && window.allRenderedPanels.length > 0)
      ? window.allRenderedPanels.filter(p => p && !p.deleted && !p.disabled).length
      : 0;
    if (totalPanels === 0 && typeof WP !== 'undefined' && Array.isArray(WP.polylines)) {
      WP.polylines.forEach(p => {
        if (p && p.panelsDisabled === true) return;
        const pInfo = p.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(p.points, p) : null);
        if (pInfo && pInfo.panels) totalPanels += pInfo.panels.filter(x => x && !x.deleted && !x.disabled).length;
      });
    }
    if (totalPanels === 0) totalPanels = cfg.lastEstimatedPanels || 24;
    totalKwp = (totalPanels * (selectedMod.wp || selectedMod.potencia || 450)) / 1000.0;
  }

  // Analizar orientaciones distintas de faldones (normalizadas a convención única Norte=0° / Sur=180°)
  let distinctOrientations = 1;
  const orientations = [];
  const _normAz360 = (deg) => (((Number(deg) || 0) % 360) + 360) % 360;
  if (typeof WP !== 'undefined' && Array.isArray(WP.polylines) && WP.polylines.length > 0) {
    WP.polylines.forEach(poly => {
      if (poly && poly.points && poly.points.length >= 3) {
        const pInfo = poly.roofInfo || (typeof computeSinglePolylineRoofInfo === 'function' ? computeSinglePolylineRoofInfo(poly.points, poly) : null);
        let az = 180;
        if (pInfo) {
          if (typeof pInfo.moduleAzimuthDeg === 'number' && Number.isFinite(pInfo.moduleAzimuthDeg)) {
            az = _normAz360(pInfo.moduleAzimuthDeg + 180);
          } else if (typeof pInfo.azimuthN === 'number' && Number.isFinite(pInfo.azimuthN)) {
            az = _normAz360(pInfo.azimuthN);
          } else if (typeof pInfo.azimuthDeg === 'number' && Number.isFinite(pInfo.azimuthDeg)) {
            az = _normAz360(pInfo.azimuthDeg);
          }
        }
        const tilt = pInfo ? (pInfo.moduleTiltDeg ?? pInfo.tiltDeg ?? 30) : 30;
        const isDupe = orientations.some(o => {
          const azDiff = Math.abs((((o.az - az) % 360) + 540) % 360 - 180);
          return azDiff < 10 && Math.abs(o.tilt - tilt) < 5;
        });
        if (!isDupe) orientations.push({ az, tilt });
      }
    });
    distinctOrientations = Math.max(1, orientations.length);
  }

  // Diagnóstico de sombras 3D y suministro de red (monofásico ≤ 6 kWp / trifásico > 6 kWp)
  const shading = (typeof wpEvaluateMLPENecessity === 'function') ? wpEvaluateMLPENecessity() : null;
  const gridSupply = (cfg.gridSupply && (totalKwp <= 22.5 || cfg.gridSupply === 'three_phase')) ? cfg.gridSupply : ((totalKwp > 6.0) ? 'three_phase' : 'single_phase');

  if (typeof matchInvertersFromCatalog !== 'function') {
    showStatus('<i data-lucide="alert-triangle" class="icon-sm"></i> Motor de casación no disponible temporalmente', 3000);
    return;
  }

  const match = matchInvertersFromCatalog({
    invertersCatalog: catalog,
    module: {
      wp: selectedMod.wp || selectedMod.potencia || 450,
      isc: selectedMod.isc || 13.8,
      voc: selectedMod.voc || 41.5,
      vmp: selectedMod.vmp || 34.5,
      imp: selectedMod.imp || 13.05,
      tempCoeffVoc: selectedMod.tempCoeffVoc ?? -0.0026,
      tempCoeffPmax: selectedMod.tempCoeffPmax ?? -0.0034
    },
    totalPanels: totalPanels,
    totalKwp: totalKwp,
    gridSupply: gridSupply,
    distinctOrientations: distinctOrientations,
    shadingDiagnostics: shading,
    selectedObjective: cfg.selectedObjective,
    selectedTopology: cfg.selectedTopology,
    tempMinC: cfg.tempMinC,
    tempMaxCellC: cfg.tempMaxCellC ?? 70
  });

  const _isRealScenario = (s) => !!(s && !s.isVirtual && s.inverter && !s.inverter.isVirtual);
  const scA = _isRealScenario(match.recommendedScenarioA) ? match.recommendedScenarioA : null;
  const scB = _isRealScenario(match.recommendedScenarioB) ? match.recommendedScenarioB : null;
  const scC = match.recommendedScenarioC;
  const compatibleList = Array.isArray(match.compatible) ? match.compatible.filter(_isRealScenario) : [];

  window._lastSmartInverterScenarios = { scA, scB, scC, compatibleList };

  // Renderizar listado de modelos reales compatibles del catálogo (o aviso para buscar equipo real)
  let catalogListHtml = '';
  if (compatibleList.length === 0) {
    const reqKwModal = Math.max(1.0, Math.round((totalKwp / 1.15) * 10) / 10);
    const reqPhModal = (gridSupply === 'three_phase' || totalKwp > 15.0) ? 3 : 1;
    const reqMpptModal = Math.max(2, distinctOrientations || 2);
    const reqQueryModal = ('inversor ' + (reqPhModal === 3 ? 'trifasico 400V ' : 'monofasico 230V ') + reqKwModal + 'kW ' + reqMpptModal + ' MPPT').replace(/'/g, "\\'");
    catalogListHtml = `
      <div style="background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;padding:8px;margin-bottom:8px;">
        <div style="font-size:10px;font-weight:900;color:#b45309;margin-bottom:4px;">
          ⚠️ SIN INVERSOR COMPATIBLE EN CATÁLOGO PARA ${totalKwp.toFixed(1)} kWp (${reqPhModal === 3 ? 'Trifásico 400 V' : 'Monofásico 230 V'})
        </div>
        <div style="font-size:9.5px;color:#57606a;line-height:1.35;margin-bottom:6px;">
          No existe ningún inversor real en tu catálogo que cubra estos requisitos. Busca e importa un modelo comercial compatible.
        </div>
        <button type="button" class="doc-mini-btn" onclick="wpOpenAiSearchWithSpec('${reqQueryModal}', 'inverters')" style="background:#0284c7;border-color:#0284c7;color:#fff;width:100%;font-weight:bold;padding:5px;font-size:9.5px;cursor:pointer;">
          🔍 Buscar inversor real (${reqKwModal} kW · ${reqPhModal === 3 ? '3F' : '1F'} · ≥${reqMpptModal} MPPT)
        </button>
      </div>
    `;
  }
  if (compatibleList.length > 0) {
    catalogListHtml = `
      <div style="background:#ebedf0;border:1px solid #dfe3e8;border-radius:8px;padding:8px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:10px;font-weight:900;color:#e8a204;display:flex;align-items:center;gap:4px;">
            <i data-lucide="check-circle" class="icon-sm"></i> MODELOS REALES COMPATIBLES EN CATÁLOGO (${compatibleList.length})
          </span>
          <span style="font-size:9px;color:#57606a;">Verificados por REBT / IEC</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:190px;overflow-y:auto;padding-right:2px;" class="custom-scrollbar">
          ${compatibleList.map((c, idx) => {
            const isSingle = c.count === 1;
            const overloadColor = (c.overloadPct >= 105 && c.overloadPct <= 130) ? '#059669' : '#d97706';
            return `
              <div style="background:#f3f5f8;border:1px solid #dfe3e8;border-radius:6px;padding:6px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;">
                  <div style="display:flex;align-items:center;gap:5px;">
                    <span style="font-size:10px;font-weight:bold;color:#382a21;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                      ${c.count}x ${c.inverter.brand} ${c.inverter.model}
                    </span>
                    <span class="card-tag" style="background:${isSingle ? 'rgba(232, 162, 4,0.12)' : 'rgba(124,58,237,0.12)'};color:${isSingle ? '#e8a204' : '#7c3aed'};font-size:8.5px;padding:1px 4px;">
                      ${isSingle ? '1x Central' : c.count + 'x Modular'}
                    </span>
                  </div>
                  <div style="display:flex;gap:6px;font-size:9px;color:#57606a;">
                    <span>${c.totalAcKw} kW AC</span>
                    <span>·</span>
                    <span style="color:${overloadColor};font-weight:bold;">${c.overloadPct}% DC/AC</span>
                    <span>·</span>
                    <span>${c.mpptCount} MPPTs</span>
                    ${c.hasImpClipping ? '<span style="color:#dc2626;" title="Posible recorte leve por corriente en picos">⚠️ Clipping</span>' : ''}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <span style="font-size:10.5px;font-weight:900;color:#059669;">${c.totalCostEur} €</span>
                  <button type="button" class="doc-mini-btn" onclick="wpApplyInverterScenario('${c.inverter.id}', ${c.count}, 'inverter', 'compat_${idx}')" style="background:#e8a204;border-color:#e8a204;color:#fff;font-size:9.5px;font-weight:bold;padding:3px 7px;cursor:pointer;">
                    Elegir
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  const catalogMicros = (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.microinverters)) ? equipmentCatalog.microinverters : [];
  const microId = (scC && scC.inverter && scC.inverter.id)
    ? scC.inverter.id
    : (catalogMicros.length > 0 ? catalogMicros[0].id : 'mlpe_hoymiles_800');

  container.innerHTML = `
    <div style="background:#f3f5f8;border:1px solid #dfe3e8;border-radius:10px;padding:10px;margin-bottom:8px;box-shadow:0 8px 24px rgba(30,36,43,0.12);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;border-bottom:1px solid #dfe3e8;padding-bottom:4px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="font-weight:900;color:#e8a204;font-size:10.5px;"><i data-lucide="sparkles" class="icon-sm"></i> COMPARATIVA INTELIGENTE DE INVERSORES</span>
          <span class="card-tag" style="background:rgba(232, 162, 4,0.10);color:#e8a204;font-size: 10px;">${totalKwp.toFixed(1)} kWp · ${gridSupply === 'single_phase' ? 'Monofásico 230V' : 'Trifásico 400V'}</span>
        </div>
        <button type="button" class="doc-mini-btn" onclick="document.getElementById('step3-smart-inverter-recommendations').style.display='none'"><i data-lucide="x" class="icon-sm"></i></button>
      </div>

      <div style="font-size: 10px;color:#57606a;margin-bottom:8px;line-height:1.35;">
        El sistema ha analizado la potencia de campo (${totalKwp.toFixed(1)} kWp) y las ${distinctOrientations} orientaciones para calcular 3 alternativas técnicas:
      </div>

      ${catalogListHtml}

      <div style="font-size: 10px;font-weight:900;color:#382a21;margin:8px 0 4px 0;text-transform:uppercase;letter-spacing:0.4px;"><i data-lucide="sliders" class="icon-sm"></i> Escenarios de Arquitectura Comparados:</div>
      <!-- Opción A: Centralizada 1x -->
      ${scA ? `
      <div style="background:#ebedf0;border:1px solid rgba(217,119,6,0.35);border-radius:8px;padding:8px;margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
          <div style="display:flex;align-items:center;gap:5px;">
            <span style="font-size:10px;font-weight:900;color:#d97706;"><i data-lucide="zap" class="icon-sm"></i> OPCIÓN A: Centralizada (1x Inversor)</span>
            <span class="card-tag" style="background:rgba(217,119,6,0.14);color:#b45309;font-size: 10px;">1 Equipo</span>
          </div>
          <span style="font-size:10px;color:#059669;font-weight:900;">${scA.totalCostEur} €</span>
        </div>
        <div style="font-size: 10px;font-weight:bold;color:#382a21;margin:2px 0;">
          1x ${scA.inverter.brand} ${scA.inverter.model} (${scA.totalAcKw} kW AC)
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;font-size: 10px;">
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">Sobrecarga: <b>${scA.overloadPct}%</b></span>
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">MPPTs: <b>${scA.mpptCount} canales</b></span>
          <span style="background:rgba(220,38,38,0.12);padding:2px 5px;border-radius:4px;color:#dc2626;">Redundancia: <b>0%</b></span>
        </div>
        <div style="font-size: 10px;color:#57606a;line-height:1.3;margin-bottom:5px;">
          Mínimo coste de instalación, cableado AC centralizado y un único equipo a monitorizar.
        </div>
        <button type="button" class="doc-mini-btn" style="background:#e8a204;border-color:#e8a204;color:#fff;width:100%;font-weight:bold;padding:5px;font-size: 10px;" onclick="wpApplyInverterScenario('${scA.inverter.id}', 1, 'inverter', 'scA')">
          <i data-lucide="check" class="icon-sm"></i> APLICAR OPCIÓN 1x (${scA.totalAcKw} kW AC)
        </button>
      </div>` : ''}

      <!-- Opción B: Modular Distribuida Nx -->
      ${scB ? `
      <div style="background:#ebedf0;border:1px solid rgba(232, 162, 4,0.3);border-radius:8px;padding:8px;margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
          <div style="display:flex;align-items:center;gap:5px;">
            <span style="font-size:10px;font-weight:900;color:#e8a204;"><i data-lucide="layers" class="icon-sm"></i> OPCIÓN B: Modular Distribuida (${scB.count}x Equipos)</span>
            <span class="card-tag" style="background:rgba(232, 162, 4,0.12);color:#e8a204;font-size: 10px;">${scB.count} Inversores</span>
          </div>
          <span style="font-size:10px;color:#059669;font-weight:900;">${scB.totalCostEur} €</span>
        </div>
        <div style="font-size: 10px;font-weight:bold;color:#382a21;margin:2px 0;">
          ${scB.count}x ${scB.inverter.brand} ${scB.inverter.model} (${scB.totalAcKw} kW AC total · ${scB.count} × ${scB.inverter.kw} kW)
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;font-size: 10px;">
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">Sobrecarga: <b>${scB.overloadPct}%</b></span>
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">MPPTs: <b>${scB.mpptCount} canales</b></span>
          <span style="background:rgba(5,150,105,0.12);padding:2px 5px;border-radius:4px;color:#059669;">Redundancia: <b>${scB.redundancyPct || Math.round((scB.count-1)/scB.count*100)}%</b></span>
        </div>
        <div style="font-size: 10px;color:#57606a;line-height:1.3;margin-bottom:5px;">
          Alta disponibilidad: si 1 equipo sufre una avería, la instalación mantiene el ${scB.redundancyPct || Math.round((scB.count-1)/scB.count*100)}% de producción continua.
        </div>
        <button type="button" class="doc-mini-btn" style="background:#059669;border-color:#059669;color:#fff;width:100%;font-weight:bold;padding:5px;font-size: 10px;" onclick="wpApplyInverterScenario('${scB.inverter.id}', ${scB.count}, 'inverter', 'scB')">
          <i data-lucide="check" class="icon-sm"></i> APLICAR OPCIÓN ${scB.count}x (${scB.totalAcKw} kW AC)
        </button>
      </div>` : ''}

      <!-- Opción C: Microinversores / MLPE -->
      ${scC ? `
      <div style="background:#ebedf0;border:1px solid rgba(5,150,105,0.35);border-radius:8px;padding:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
          <div style="display:flex;align-items:center;gap:5px;">
            <span style="font-size:10px;font-weight:900;color:#059669;"><i data-lucide="cpu" class="icon-sm"></i> OPCIÓN C: Microinversores / MLPE</span>
            <span class="card-tag" style="background:rgba(5,150,105,0.12);color:#059669;font-size: 10px;">MLPE Descentralizado</span>
          </div>
          <span style="font-size:10px;color:#059669;font-weight:900;">${scC.estimatedCostEur} €</span>
        </div>
        <div style="font-size: 10px;font-weight:bold;color:#382a21;margin:2px 0;">
          ${scC.estimatedUnits}x Microinversores 2-en-1 (${scC.totalAcKw.toFixed(1)} kW AC total)
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;font-size: 10px;">
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">Control: <b>Panel a panel</b></span>
          <span style="background:rgba(5,150,105,0.12);padding:2px 5px;border-radius:4px;color:#059669;">Redundancia: <b>~95%</b></span>
          <span style="background:#f3f5f8;border:1px solid #dfe3e8;padding:2px 5px;border-radius:4px;color:#382a21;">Sombras: <b>Inmune</b></span>
        </div>
        <div style="font-size: 10px;color:#57606a;line-height:1.3;margin-bottom:5px;">
          Máxima eficiencia en tejados complejos con múltiples aguas, chimeneas y sombreados severos.
        </div>
        <button type="button" class="doc-mini-btn" style="background:#059669;border-color:#059669;color:#fff;width:100%;font-weight:bold;padding:5px;font-size: 10px;" onclick="wpApplyInverterScenario('${microId}', ${scC.estimatedUnits}, 'microinverter', 'scC')">
          <i data-lucide="check" class="icon-sm"></i> APLICAR OPCIÓN MLPE (${scC.estimatedUnits}x Micros)
        </button>
      </div>` : ''}
    </div>
  `;

  container.style.display = 'block';
  if (typeof container.scrollIntoView === 'function') {
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    try { window.lucide.createIcons(); } catch(e) {}
  }
}

function wpApplyInverterScenario(invId, count, topology, scenarioKey) {
  if (window.solarProjectConfig) {
    window.solarProjectConfig.userManuallySelectedInverter = true;
  }
  let scenarioObj = null;
  if (scenarioKey && window._lastSmartInverterScenarios) {
    if (scenarioKey.startsWith('compat_')) {
      const idx = parseInt(scenarioKey.replace('compat_', ''), 10);
      scenarioObj = (window._lastSmartInverterScenarios.compatibleList && window._lastSmartInverterScenarios.compatibleList[idx]) ? window._lastSmartInverterScenarios.compatibleList[idx] : null;
    } else {
      scenarioObj = window._lastSmartInverterScenarios[scenarioKey];
    }
  }

  if (window.solarProjectConfig) {
    if (topology === 'microinverter') {
      window.solarProjectConfig.selectedTopology = 'microinverter';
      window.solarProjectConfig.selectedMicroinverterId = invId;
      if (window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.microinverters) {
        window.solarProjectConfig.autoSizing.microinverters.count = count;
        window.solarProjectConfig.autoSizing.microinverters.isManual = true;
      }
    } else {
      if (scenarioObj && (scenarioObj.isVirtual || (scenarioObj.inverter && scenarioObj.inverter.isVirtual))) {
        if (typeof showStatus === 'function') {
          showStatus('<i data-lucide="alert-triangle" class="icon-sm"></i> Solo se permiten equipos reales del catálogo. Usa la búsqueda para importar uno compatible.', 4000);
        }
        return;
      }
      window.solarProjectConfig.selectedTopology = 'inverter';
      window.solarProjectConfig.selectedInverterId = invId;
      if (window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.inverters) {
        window.solarProjectConfig.autoSizing.inverters.count = count;
        window.solarProjectConfig.autoSizing.inverters.isManual = true;
      }
      window.solarProjectConfig.lastVirtualInverter = null;
      delete window.solarProjectConfig.missingCatalogInverterSpec;
    }
  }

  if (typeof wpInitEquipmentSelectors === 'function') {
    wpInitEquipmentSelectors();
  }

  const selInv = document.getElementById('step3-sel-inverter');
  if (selInv && topology !== 'microinverter') selInv.value = invId;
  const selMi = document.getElementById('step3-sel-microinverter');
  if (selMi && topology === 'microinverter') selMi.value = invId;

  if (typeof step3SetTopology === 'function') step3SetTopology(topology);
  if (typeof step3UpdateHardwareSelection === 'function') step3UpdateHardwareSelection();
  if (typeof wpComputeAutoSizing === 'function') wpComputeAutoSizing();
  if (typeof wpUpdateStep4Checklist === 'function') wpUpdateStep4Checklist();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();

  const container = document.getElementById('step3-smart-inverter-recommendations');
  if (container) container.style.display = 'none';

  const labelEquip = (scenarioObj && scenarioObj.inverter) ? (scenarioObj.inverter.brand + ' ' + scenarioObj.inverter.model) : invId;
  showStatus(`<i data-lucide="check" class="icon-sm"></i> CONFIGURACIÓN APLICADA: ${count}x ${labelEquip}`, 4000);
}

function wpApplyMLPERecommendationAction() {
  if (typeof wpEvaluateMLPENecessity === 'function') {
    const diag = wpEvaluateMLPENecessity();
    diag.applySelectiveOptimizers();
    showStatus(`<i data-lucide=\"zap\" class=\"icon-sm\"></i> ${diag.criticalLossPanelsCount} OPTIMIZADORES APLICADOS A PLACAS SOMBREADAS`, 4500);
  }
  if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
  const banner = document.getElementById('solar-mlpe-recommendation-banner');
  if (banner) banner.style.display = 'none';
}

  if (typeof step3EditCurrentEquipment !== 'undefined') window.step3EditCurrentEquipment = step3EditCurrentEquipment;
  if (typeof step3UpdateHardwareSelection !== 'undefined') window.step3UpdateHardwareSelection = step3UpdateHardwareSelection;
  if (typeof populateModuleDropdown !== 'undefined') window.populateModuleDropdown = populateModuleDropdown;
  if (typeof onSelectModuleFromDropdown !== 'undefined') window.onSelectModuleFromDropdown = onSelectModuleFromDropdown;
  if (typeof loadEquipmentCatalog !== 'undefined') window.loadEquipmentCatalog = loadEquipmentCatalog;
  if (typeof saveEquipmentCatalog !== 'undefined') window.saveEquipmentCatalog = saveEquipmentCatalog;
  if (typeof resetEquipmentCatalogToDefault !== 'undefined') window.resetEquipmentCatalogToDefault = resetEquipmentCatalogToDefault;
  if (typeof closeEquipmentCatalogModal !== 'undefined') window.closeEquipmentCatalogModal = closeEquipmentCatalogModal;
  if (typeof switchCatalogTab !== 'undefined') window.switchCatalogTab = switchCatalogTab;
  if (typeof populateEquipmentModalUI !== 'undefined') window.populateEquipmentModalUI = populateEquipmentModalUI;
  if (typeof applyInverterFromCatalog !== 'undefined') window.applyInverterFromCatalog = applyInverterFromCatalog;
  if (typeof applyBatteryFromCatalog !== 'undefined') window.applyBatteryFromCatalog = applyBatteryFromCatalog;
  if (typeof deleteCatalogItem !== 'undefined') window.deleteCatalogItem = deleteCatalogItem;
  if (typeof addNewEquipmentFromForm !== 'undefined') window.addNewEquipmentFromForm = addNewEquipmentFromForm;
  if (typeof populateStep3EquipmentSelectors !== 'undefined') window.populateStep3EquipmentSelectors = populateStep3EquipmentSelectors;
  if (typeof openEquipmentCatalogModal !== 'undefined') window.openEquipmentCatalogModal = openEquipmentCatalogModal;
  if (typeof saveEditedEquipment !== 'undefined') window.saveEditedEquipment = saveEditedEquipment;
  if (typeof wpFastRenderSimulatedPanels !== 'undefined') window.wpFastRenderSimulatedPanels = wpFastRenderSimulatedPanels;
  if (typeof wpSyncStep3Metrics !== 'undefined') window.wpSyncStep3Metrics = wpSyncStep3Metrics;
  if (typeof wpUpdateStep3UI !== 'undefined') window.wpUpdateStep3UI = wpUpdateStep3UI;
  if (typeof wpUpdateUI !== 'undefined') window.wpUpdateUI = wpUpdateUI;
  if (typeof wpCancelCurrentMode !== 'undefined') window.wpCancelCurrentMode = wpCancelCurrentMode;
  if (typeof initUnifiedWorkPlaneSystem !== 'undefined') window.initUnifiedWorkPlaneSystem = initUnifiedWorkPlaneSystem;
  if (typeof wpOpenSmartInverterMatchingModal !== 'undefined') window.wpOpenSmartInverterMatchingModal = wpOpenSmartInverterMatchingModal;
  if (typeof wpApplyInverterScenario !== 'undefined') window.wpApplyInverterScenario = wpApplyInverterScenario;
  if (typeof wpApplyPanelArrangement !== 'undefined') window.wpApplyPanelArrangement = wpApplyPanelArrangement;
  if (typeof wpApplyPanelArrangementToAll !== 'undefined') window.wpApplyPanelArrangementToAll = wpApplyPanelArrangementToAll;
  if (typeof wpApplyPolyStructureToAll !== 'undefined') window.wpApplyPolyStructureToAll = wpApplyPolyStructureToAll;

  if (window.RA) {
    window.RA.wpState = WP;
    window.RA.wp = {
      setMode: typeof wpSetMode !== 'undefined' ? wpSetMode : null,
      startDefinePlane: typeof wpStartDefinePlane !== 'undefined' ? wpStartDefinePlane : null,
      addPlanePoint: typeof wpAddPlanePoint !== 'undefined' ? wpAddPlanePoint : null,
      computePlaneFrom3Points: typeof wpComputePlaneFrom3Points !== 'undefined' ? wpComputePlaneFrom3Points : null,
      getActivePlane: typeof wpGetActivePlane !== 'undefined' ? wpGetActivePlane : null,
      selectActivePlane: typeof wpSelectActivePlane !== 'undefined' ? wpSelectActivePlane : null,
      goToStep: typeof wpGoToStep !== 'undefined' ? wpGoToStep : null,
      fastRenderPanels: typeof wpFastRenderSimulatedPanels !== 'undefined' ? wpFastRenderSimulatedPanels : null,
      addPolylinePoint: typeof wpAddPolylinePoint !== 'undefined' ? wpAddPolylinePoint : null,
      closeActivePolyline: typeof wpCloseActivePolyline !== 'undefined' ? wpCloseActivePolyline : null,
      computeAutoSizing: typeof wpComputeAutoSizing !== 'undefined' ? wpComputeAutoSizing : null,
      resetAutoSizing: typeof wpResetAutoSizing !== 'undefined' ? wpResetAutoSizing : null,
      updateUI: typeof wpUpdateUI !== 'undefined' ? wpUpdateUI : null,
      triadState: typeof triadState !== 'undefined' ? triadState : null
    };
  }

  // Inicialización diferida del sistema de eventos
  const currentViewer = typeof viewer !== 'undefined' && viewer ? viewer : (window.viewer || null);
  const currentScene = currentViewer ? currentViewer.scene : null;
  if (currentViewer && currentScene && currentScene.canvas) {
    initUnifiedWorkPlaneSystem();
  }
})(typeof window !== 'undefined' ? window : globalThis);



const _WP_PITCH_ICONS = {
  check: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;vertical-align:middle;"><polyline points="20 6 9 17 4 12"></polyline></svg>',
  alert: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="#FBBF24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;vertical-align:middle;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>',
  checkCircle: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="#34D399" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;vertical-align:middle;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
  shieldCheck: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="#34D399" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;vertical-align:middle;"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path><path d="m9 12 2 2 4-4"></path></svg>'
};

let _wpRowPitchRafId = null;
let _wpRowPitchPendingVal = null;
let _wpRowPitchDragActive = false;
let _wpRowPitchDragTimer = null;

function _wpResolveRowPitchMetrics(poly) {
  const pInfo = (poly && poly.roofInfo) ? poly.roofInfo : null;
  const stType = poly.structureType || (poly.estructura && poly.estructura.tipo);
  const isPergola = (stType === 'pergola' || stType === 'pergola_ew' || !!(poly.estructura && poly.estructura.tipo === 'pergola'));
  const pergSubtype = poly.pergolaSubtype || (poly.estructura && poly.estructura.subtype) || 'continuous';
  const isEastWest = !!(pInfo && pInfo.isEastWest) || (stType === 'triangles_15_ew' || stType === 'pergola_ew' || stType === 'east_west' || !!(poly.estructura && poly.estructura.subtype === 'east_west'));
  const isContinuousCanopy = isPergola && !isEastWest && (pergSubtype !== 'spaced_rows');

  const hasLayouts = !!(pInfo && Array.isArray(pInfo.layouts) && pInfo.layouts.length > 0);
  const isCoplanar = hasLayouts
    ? (!!pInfo.coplanar || isContinuousCanopy)
    : (!isEastWest && ((stType === 'coplanar_teja' || stType === 'coplanar_chapa') || (poly.arrangementMode === 'coplanar' && !isPergola) || (!isPergola && (poly.modTilt === 'auto' || poly.modTilt === 0)) || isContinuousCanopy));

  const resolvedOrient = (pInfo && pInfo.orientation && pInfo.orientation !== 'hybrid')
    ? pInfo.orientation
    : ((poly.orientationPref === 'landscape') ? 'landscape' : 'portrait');
  const isLandscape = (resolvedOrient === 'landscape');

  // Fuente única de verdad dimensional: en horizontal (landscape) la cuerda inclinada es el lado corto (panelW / p0.h)
  let modDimension = isLandscape ? 1.13 : 2.20;
  if (pInfo && typeof pInfo.panelW === 'number' && typeof pInfo.panelH === 'number') {
    modDimension = isLandscape ? pInfo.panelW : pInfo.panelH;
  } else if (pInfo && Array.isArray(pInfo.panels) && pInfo.panels.length > 0 && typeof pInfo.panels[0].h === 'number') {
    modDimension = pInfo.panels[0].h;
  }

  const slopeDeg = (pInfo && typeof pInfo.tiltDeg === 'number') ? pInfo.tiltDeg : 0;
  const tiltVal = (pInfo && typeof pInfo.moduleTiltDeg === 'number')
    ? pInfo.moduleTiltDeg
    : ((typeof poly.modTilt === 'number') ? poly.modTilt : ((stType === 'triangles_30') ? 30 : 15));
  const deltaTilt = isEastWest ? Math.max(5, tiltVal || 15) : Math.max(0, tiltVal - slopeDeg);
  const azSurDeg = (pInfo && typeof pInfo.moduleAzimuthDeg === 'number')
    ? pInfo.moduleAzimuthDeg
    : ((typeof poly.modAzimuth === 'number') ? (((poly.modAzimuth - 180) % 360 + 540) % 360 - 180) : 0);
  const latVal = (pInfo && typeof pInfo.latDeg === 'number')
    ? pInfo.latDeg
    : (typeof latitude === 'number' ? latitude : 40.4168);
  const winH = (typeof poly.rowPitchDesignWindowH === 'number') ? poly.rowPitchDesignWindowH : 2.0;

  let footprintA = (pInfo && typeof pInfo.footprintA === 'number' && pInfo.footprintA > 0)
    ? pInfo.footprintA
    : (modDimension * Math.cos(deltaTilt * Math.PI / 180));
  footprintA = Math.max(0.20, footprintA);

  let autoPitchM = (pInfo && typeof pInfo.autoRowPitch === 'number' && pInfo.autoRowPitch > 0) ? pInfo.autoRowPitch : 0;
  let autoClearM = (pInfo && typeof pInfo.autoClearSpacingM === 'number' && pInfo.autoClearSpacingM >= 0) ? pInfo.autoClearSpacingM : -1;

  if (autoPitchM <= 0 || autoClearM < 0) {
    if (isEastWest) {
      const ridgeH = modDimension * Math.sin((deltaTilt || 15) * Math.PI / 180);
      const latR = latVal * Math.PI / 180;
      const sinEW = Math.sin(latR) * Math.sin(-23.45 * Math.PI / 180) + Math.cos(latR) * Math.cos(-23.45 * Math.PI / 180) * Math.cos(30 * Math.PI / 180);
      const elevR = Math.max(0.174, Math.asin(Math.max(0.01, sinEW)));
      const valley = Math.max(0.35, Math.min(0.85, (ridgeH / Math.tan(elevR)) * 0.50));
      autoClearM = valley;
      autoPitchM = (2 * footprintA) + valley;
    } else if (typeof window !== 'undefined' && typeof window.calculatePVsystRowPitch === 'function') {
      const roofAzN = (pInfo && typeof pInfo.azimuthDeg === 'number') ? pInfo.azimuthDeg : 180;
      const modAzN = (typeof poly.modAzimuth === 'number') ? poly.modAzimuth : (180 + azSurDeg);
      const signedSlope = slopeDeg * Math.cos(((modAzN - roofAzN) * Math.PI) / 180);
      autoPitchM = window.calculatePVsystRowPitch(modDimension, deltaTilt, signedSlope, azSurDeg, latVal, 0.04, winH);
      autoClearM = Math.max(0.02, autoPitchM - footprintA);
    } else {
      autoPitchM = footprintA + 0.20;
      autoClearM = 0.20;
    }
  }

  return {
    pInfo,
    stType,
    isPergola,
    isContinuousCanopy,
    isEastWest,
    isCoplanar,
    isLandscape,
    modDimension,
    tiltVal,
    slopeDeg,
    deltaTilt,
    winH,
    footprintA,
    autoPitchM,
    autoClearM
  };
}

function _wpSyncRowPitchDownstream(reason) {
  if (typeof window !== 'undefined' && typeof window.wpInvalidateHeatmap === 'function') {
    window.wpInvalidateHeatmap(reason || 'Separación entre filas actualizada');
  }
  if (typeof recalculateSolarYield === 'function') {
    recalculateSolarYield();
  }
  if (typeof wpCalculateAndRenderInverterCables === 'function') {
    wpCalculateAndRenderInverterCables();
  }
  if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') {
    BOMTreeEngine.refresh();
  }
}

function wpUpdateFaldonRowPitchUI(polyIdx) {
  if (polyIdx === undefined || polyIdx === null) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const box = document.getElementById('faldon-row-pitch-box');
  if (!box) return;

  const statusBadge = document.getElementById('faldon-pitch-status-badge');
  const clearEl = document.getElementById('faldon-clear-spacing-val');
  const totalEl = document.getElementById('faldon-total-pitch-val');
  const noteEl = document.getElementById('faldon-pitch-note');
  const sliderCont = document.getElementById('faldon-row-pitch-slider-container');
  const resetBtn = document.getElementById('faldon-row-pitch-reset-btn');
  const lockChk = document.getElementById('faldon-lock-row-pitch-chk');
  if (lockChk) lockChk.checked = !!poly.lockRowPitch;

  const m = _wpResolveRowPitchMetrics(poly);

  if (m.isEastWest) {
    if (sliderCont) sliderCont.style.display = 'none';
    if (resetBtn) resetBtn.style.display = 'none';
    if (statusBadge) {
      statusBadge.textContent = 'Este-Oeste (Valle)';
      statusBadge.style.background = 'rgba(16,185,129,0.15)';
      statusBadge.style.color = '#34D399';
    }
    if (clearEl) clearEl.textContent = m.autoClearM.toFixed(2) + ' m';
    if (totalEl) totalEl.textContent = m.autoPitchM.toFixed(2) + ' m';
    if (noteEl) {
      noteEl.innerHTML = `${_WP_PITCH_ICONS.checkCircle} <span>Sistema Este-Oeste a dos aguas: pasillo mínimo de mantenimiento en valle (sin autosombreado frontal CTE)</span>`;
    }
    return;
  }

  if (m.isCoplanar || m.isContinuousCanopy) {
    if (sliderCont) sliderCont.style.display = 'none';
    if (resetBtn) resetBtn.style.display = 'none';
    if (statusBadge) {
      statusBadge.textContent = m.isContinuousCanopy ? 'Tejadillo continuo' : 'Coplanar continuo';
      statusBadge.style.background = 'rgba(56,189,248,0.15)';
      statusBadge.style.color = '#38BDF8';
    }
    if (clearEl) clearEl.textContent = '0,02 m (Junta)';
    if (totalEl) totalEl.textContent = (m.modDimension + 0.02).toFixed(2) + ' m';
    if (noteEl) {
      noteEl.innerHTML = m.isContinuousCanopy
        ? `${_WP_PITCH_ICONS.check} <span>Marquesina continua: placas unidas sin sombras intermedias</span>`
        : `${_WP_PITCH_ICONS.check} <span>Módulos a ras de cubierta sin sombras entre filas</span>`;
    }
    return;
  }

  if (sliderCont) sliderCont.style.display = 'block';

  const isManualLocked = !!(poly.lockRowPitch && (typeof poly.manualClearSpacingM === 'number' || (typeof poly.lockedRowPitchM === 'number' && poly.lockedRowPitchM > 0)));
  let clearVal = m.autoClearM;
  let totalVal = m.autoPitchM;

  if (isManualLocked) {
    if (typeof poly.manualClearSpacingM === 'number') {
      clearVal = poly.manualClearSpacingM;
      totalVal = m.footprintA + clearVal;
    } else if (typeof poly.lockedRowPitchM === 'number' && poly.lockedRowPitchM > 0) {
      totalVal = poly.lockedRowPitchM;
      clearVal = Math.max(0.02, totalVal - m.footprintA);
    }
  }

  const slider = document.getElementById('faldon-row-pitch-slider');
  const sliderVal = document.getElementById('faldon-row-pitch-slider-val');
  const autoMarker = document.getElementById('faldon-row-pitch-auto-marker');

  if (autoMarker) autoMarker.textContent = (m.winH < 1.0 ? 'Compacto: ' : 'CTE: ') + `${m.autoClearM.toFixed(2)} m`;
  if (slider) {
    const dynMax = Math.max(6.00, Math.ceil(Math.max(m.autoClearM, clearVal) + 1.0));
    slider.max = dynMax.toFixed(2);
    slider.value = clearVal.toFixed(2);
  }
  if (sliderVal) sliderVal.textContent = clearVal.toFixed(2) + ' m';
  if (resetBtn) resetBtn.style.display = isManualLocked ? 'inline-block' : 'none';

  if (clearEl) clearEl.textContent = clearVal.toFixed(2) + ' m';
  if (totalEl) totalEl.textContent = totalVal.toFixed(2) + ' m';

  if (statusBadge) {
    if (isManualLocked) {
      const delta = clearVal - m.autoClearM;
      if (delta < -0.05) {
        statusBadge.textContent = `⚠️ Manual (-${Math.abs(delta).toFixed(2)}m)`;
        statusBadge.style.background = 'rgba(245,158,11,0.2)';
        statusBadge.style.color = '#FBBF24';
      } else {
        statusBadge.textContent = 'Manual (Sin sombras)';
        statusBadge.style.background = 'rgba(16,185,129,0.15)';
        statusBadge.style.color = '#34D399';
      }
    } else if (m.winH < 1.0) {
      statusBadge.textContent = '⚡ Compacto (Máx. kWh)';
      statusBadge.style.background = 'rgba(245,158,11,0.18)';
      statusBadge.style.color = '#FBBF24';
    } else {
      statusBadge.textContent = 'Sin sombras (Invierno)';
      statusBadge.style.background = 'rgba(16,185,129,0.15)';
      statusBadge.style.color = '#34D399';
    }
  }

  if (noteEl) {
    const orientTxt = m.isLandscape ? 'horizontal' : 'vertical';
    const labelPrefix = m.isPergola ? 'Pérgola elevada' : 'Placa';
    const winTotalH = (m.winH * 2).toFixed(1).replace('.0', '');
    if (isManualLocked && (clearVal < m.autoClearM - 0.05)) {
      noteEl.innerHTML = `${_WP_PITCH_ICONS.alert} <span>Pasillo manual menor al CTE (${m.autoClearM.toFixed(2)} m): mayor densidad de placas con posibles sombras en solsticio</span>`;
    } else if (isManualLocked) {
      noteEl.innerHTML = `${_WP_PITCH_ICONS.checkCircle} <span>Pasillo manual fijado a ${clearVal.toFixed(2)} m: holgado sin sombras de invierno</span>`;
    } else if (m.winH < 1.0) {
      noteEl.innerHTML = `${_WP_PITCH_ICONS.shieldCheck} <span>${labelPrefix} en ${orientTxt} (${Math.round(m.tiltVal)}°): modo compacto (máx. producción anual, ~2 % sombreado invernal)</span>`;
    } else {
      noteEl.innerHTML = `${_WP_PITCH_ICONS.shieldCheck} <span>${labelPrefix} en ${orientTxt} (${Math.round(m.tiltVal)}°): ${winTotalH}h sol libre en solsticio (CTE/IDAE)</span>`;
    }
  }
}
window.wpUpdateFaldonRowPitchUI = wpUpdateFaldonRowPitchUI;

function _wpApplyManualRowPitchNow(polyIdx, val) {
  if (!WP || !WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];
  const m = _wpResolveRowPitchMetrics(poly);
  if (m.isEastWest || m.isCoplanar || m.isContinuousCanopy) return;

  const slider = document.getElementById('faldon-row-pitch-slider');
  const maxLimit = slider ? Math.max(6.00, parseFloat(slider.max) || 6.00) : 10.0;
  const clearM = Math.max(0.20, Math.min(maxLimit, parseFloat(val) || 0.20));
  const totalPitch = m.footprintA + clearM;

  poly.lockRowPitch = true;
  poly.manualClearSpacingM = clearM;
  poly.lockedRowPitchM = totalPitch;

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;

  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
    if (poly.roofInfo && poly.roofInfo.rowPitch > 0) {
      poly.lockedRowPitchM = poly.roofInfo.rowPitch;
    }
  }
  if (typeof wpFastRenderSimulatedPanels === "function") {
    wpFastRenderSimulatedPanels(true, polyIdx);
  }
  wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === "function") {
    wpUpdateLayoutFastMetrics();
  }
}

function wpSetPolyManualRowPitchRealtime(polyIdx, val) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;

  if (!_wpRowPitchDragActive && typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.beginDrag === 'function') {
    window.RAundo.beginDrag('polyline');
    _wpRowPitchDragActive = true;
  }
  if (_wpRowPitchDragTimer) clearTimeout(_wpRowPitchDragTimer);
  _wpRowPitchDragTimer = setTimeout(() => {
    _wpRowPitchDragTimer = null;
    if (_wpRowPitchDragActive && typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.commitDrag === 'function') {
      window.RAundo.commitDrag('Ajuste manual de pasillo entre filas');
    }
    _wpRowPitchDragActive = false;
  }, 900);

  const sliderValEl = document.getElementById('faldon-row-pitch-slider-val');
  const parsedVal = parseFloat(val);
  if (sliderValEl && !isNaN(parsedVal)) {
    sliderValEl.textContent = parsedVal.toFixed(2) + ' m';
  }

  _wpRowPitchPendingVal = { polyIdx, val };
  if (typeof window !== 'undefined' && window.requestAnimationFrame) {
    if (_wpRowPitchRafId) cancelAnimationFrame(_wpRowPitchRafId);
    _wpRowPitchRafId = requestAnimationFrame(() => {
      _wpRowPitchRafId = null;
      if (_wpRowPitchPendingVal) {
        const pending = _wpRowPitchPendingVal;
        _wpRowPitchPendingVal = null;
        _wpApplyManualRowPitchNow(pending.polyIdx, pending.val);
      }
    });
  } else {
    _wpApplyManualRowPitchNow(polyIdx, val);
  }
}
window.wpSetPolyManualRowPitchRealtime = wpSetPolyManualRowPitchRealtime;

function wpSetPolyManualRowPitchCommit(polyIdx, val) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (_wpRowPitchRafId && typeof window !== 'undefined' && window.cancelAnimationFrame) {
    window.cancelAnimationFrame(_wpRowPitchRafId);
    _wpRowPitchRafId = null;
  }
  _wpRowPitchPendingVal = null;
  if (_wpRowPitchDragTimer) {
    clearTimeout(_wpRowPitchDragTimer);
    _wpRowPitchDragTimer = null;
  }

  _wpApplyManualRowPitchNow(polyIdx, val);

  if (_wpRowPitchDragActive && typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.commitDrag === 'function') {
    window.RAundo.commitDrag('Ajuste manual de pasillo entre filas');
  }
  _wpRowPitchDragActive = false;

  _wpSyncRowPitchDownstream('Separación entre filas modificada manualmente');
}
window.wpSetPolyManualRowPitchCommit = wpSetPolyManualRowPitchCommit;

function wpResetPolyRowPitchToAuto(polyIdx) {
  if (polyIdx === undefined || polyIdx === null || polyIdx < 0) polyIdx = (typeof WP !== 'undefined') ? WP.selectedPolyIdx : 0;
  if (!WP.polylines || !WP.polylines[polyIdx]) return;
  const poly = WP.polylines[polyIdx];

  if (_wpRowPitchRafId && typeof window !== 'undefined' && window.cancelAnimationFrame) {
    window.cancelAnimationFrame(_wpRowPitchRafId);
    _wpRowPitchRafId = null;
  }
  _wpRowPitchPendingVal = null;
  if (_wpRowPitchDragTimer) {
    clearTimeout(_wpRowPitchDragTimer);
    _wpRowPitchDragTimer = null;
  }
  if (_wpRowPitchDragActive && typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.cancelDrag === 'function') {
    window.RAundo.cancelDrag();
  }
  _wpRowPitchDragActive = false;

  if (typeof window !== 'undefined' && window.RAundo && typeof window.RAundo.snapPolylines === 'function') {
    window.RAundo.snapPolylines('Restablecer pasillo automático (CTE)');
  }

  poly.lockRowPitch = false;
  delete poly.manualClearSpacingM;
  delete poly.lockedRowPitchM;

  if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = "";
  delete poly._calcSig;

  if (typeof computeSinglePolylineRoofInfo === "function") {
    poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
  }
  if (typeof wpFastRenderSimulatedPanels === "function") {
    wpFastRenderSimulatedPanels(true, polyIdx);
  }
  wpUpdateFaldonRowPitchUI(polyIdx);
  if (typeof wpUpdateLayoutFastMetrics === "function") {
    wpUpdateLayoutFastMetrics();
  }
  _wpSyncRowPitchDownstream('Separación automática restablecida');
  if (typeof showToast === 'function') {
    showToast('PASO ENTRE FILAS', 'Separación automática óptima (CTE/IDAE) restablecida', 'success', 2500);
  }
}
window.wpResetPolyRowPitchToAuto = wpResetPolyRowPitchToAuto;
