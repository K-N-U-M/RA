/**
 * js/structure-renderer-3d.js — Motor GPU Volumétrico de Estructuras Solares 3D (AAA)
 * ====================================================================================
 * Renderiza estrictamente el aspecto visual 3D de las estructuras de soporte (sin alterar
 * ningún motor de cálculo ni presupuestario):
 *  - Lote GPU único por faldón (1 única draw call vía Cesium.Primitive + PerInstanceColorAppearance)
 *    con iluminación direccional solar real y proyección de sombras físicas (ShadowMode.ENABLED).
 *  - Agrupación continua por filas: raíles continuos, escuadras A-Frame deduplicadas en juntas
 *    compartidas, bloques prismáticos de lastre de hormigón, grapas finales anodizadas y arriostramiento.
 *  - Pérgolas elevadas con pilares cilíndricos deduplicados, placas de anclaje base (zapatas),
 *    vigas maestras longitudinales continuas y correas de aluminio en el intradós.
 * ====================================================================================
 */
(function(root) {
  'use strict';

  const COLORS = {
    ALUMINUM_SATIN: '#CBD5E1',     // Perfilería continua y correas de aluminio extruido
    ALUMINUM_ANODIZED: '#475569',  // Escuadras A-frame, montantes y vigas principales
    CLAMP_DARK: '#1E293B',         // Grapas terminales y placas base anclaje
    CONCRETE_BALLAST: '#8C8982',   // Bloques prismáticos de hormigón prefabricado
    RUBBER_PAD: '#44403C',         // Calzo EPDM / apoyo delantero
    GALVANIZED_STEEL: '#94A3B8'    // Riostras horizontales y cruces de San Andrés
  };

  function _cssColor(hex) {
    return Cesium.Color.fromCssColorString(hex);
  }

  /**
   * Construye un perfil prismático orientado exactamente de pA a pB con vector de referencia upHint.
   */
  function _addBoxBeam(instances, pA, pB, widthM, heightM, upHint, cssHex, id) {
    const delta = Cesium.Cartesian3.subtract(pB, pA, new Cesium.Cartesian3());
    const len = Cesium.Cartesian3.magnitude(delta);
    if (!isFinite(len) || len < 0.02) return;

    const dir = Cesium.Cartesian3.divideByScalar(delta, len, new Cesium.Cartesian3());
    let ref = upHint;
    if (!ref || Math.abs(Cesium.Cartesian3.dot(dir, ref)) > 0.96) {
      ref = (Math.abs(dir.z) < 0.9) ? new Cesium.Cartesian3(0, 0, 1) : new Cesium.Cartesian3(1, 0, 0);
    }

    const side = Cesium.Cartesian3.cross(dir, ref, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitudeSquared(side) < 1e-8) return;
    Cesium.Cartesian3.normalize(side, side);
    const up = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(dir, side, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    // Asegurar triedro derecho (det = +1): X=side, Y=up, Z=dir -> side × up = +dir
    const rot = new Cesium.Matrix3(
      side.x, up.x, dir.x,
      side.y, up.y, dir.y,
      side.z, up.z, dir.z
    );
    const mid = Cesium.Cartesian3.midpoint(pA, pB, new Cesium.Cartesian3());
    const modelMatrix = Cesium.Matrix4.fromRotationTranslation(rot, mid, new Cesium.Matrix4());

    instances.push(new Cesium.GeometryInstance({
      geometry: Cesium.BoxGeometry.fromDimensions({
        dimensions: new Cesium.Cartesian3(widthM, heightM, len),
        vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT
      }),
      modelMatrix: modelMatrix,
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(_cssColor(cssHex))
      },
      id: id
    }));
  }

  /**
   * Construye un bloque ortogonal (zapata de lastre, placa base o grapa) con ejes locales explícitos.
   */
  function _addOrientedBlock(instances, center, xDir, yDir, zDir, sizeX, sizeY, sizeZ, cssHex, id) {
    if (!center) return;
    const xN = Cesium.Cartesian3.normalize(xDir, new Cesium.Cartesian3());
    const yRaw = Cesium.Cartesian3.cross(zDir, xN, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitudeSquared(yRaw) < 1e-8) return;
    const yN = Cesium.Cartesian3.normalize(yRaw, new Cesium.Cartesian3());
    const zN = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(xN, yN, new Cesium.Cartesian3()), new Cesium.Cartesian3());

    const rot = new Cesium.Matrix3(
      xN.x, yN.x, zN.x,
      xN.y, yN.y, zN.y,
      xN.z, yN.z, zN.z
    );
    const modelMatrix = Cesium.Matrix4.fromRotationTranslation(rot, center, new Cesium.Matrix4());

    instances.push(new Cesium.GeometryInstance({
      geometry: Cesium.BoxGeometry.fromDimensions({
        dimensions: new Cesium.Cartesian3(sizeX, sizeY, sizeZ),
        vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT
      }),
      modelMatrix: modelMatrix,
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(_cssColor(cssHex))
      },
      id: id
    }));
  }

  /**
   * Construye un pilar cuadrado 3D (100×100 mm) con placa base 250×250 mm, 4 cartelas y 8 pernos (ficha Sunfer 38V).
   */
  function _addSquarePostAndBaseplate(instances, bottom, top, alignDir, widthM, cssHex, idPrefix) {
    const V = Cesium.Cartesian3.subtract(top, bottom, new Cesium.Cartesian3());
    const len = Cesium.Cartesian3.magnitude(V);
    if (!isFinite(len) || len < 0.08) return;

    const zAxis = Cesium.Cartesian3.divideByScalar(V, len, new Cesium.Cartesian3());
    const mid = Cesium.Cartesian3.midpoint(bottom, top, new Cesium.Cartesian3());

    let ref = alignDir;
    if (!ref || Math.abs(Cesium.Cartesian3.dot(zAxis, ref)) > 0.96) {
      ref = (Math.abs(zAxis.z) < 0.9) ? new Cesium.Cartesian3(0, 0, 1) : new Cesium.Cartesian3(1, 0, 0);
    }
    const yAxis = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(zAxis, ref, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const xAxis = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(yAxis, zAxis, new Cesium.Cartesian3()), new Cesium.Cartesian3());

    const pushLocalBox = (lx, ly, lz, sx, sy, sz, hex, id) => {
      const worldPos = new Cesium.Cartesian3(
        mid.x + xAxis.x * lx + yAxis.x * ly + zAxis.x * lz,
        mid.y + xAxis.y * lx + yAxis.y * ly + zAxis.y * lz,
        mid.z + xAxis.z * lx + yAxis.z * ly + zAxis.z * lz
      );
      const rot = new Cesium.Matrix3(
        xAxis.x, yAxis.x, zAxis.x,
        xAxis.y, yAxis.y, zAxis.y,
        xAxis.z, yAxis.z, zAxis.z
      );
      const mm = Cesium.Matrix4.fromRotationTranslation(rot, worldPos, new Cesium.Matrix4());
      instances.push(new Cesium.GeometryInstance({
        geometry: Cesium.BoxGeometry.fromDimensions({
          dimensions: new Cesium.Cartesian3(sx, sy, sz),
          vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT
        }),
        modelMatrix: mm,
        attributes: {
          color: Cesium.ColorGeometryInstanceAttribute.fromColor(_cssColor(hex))
        },
        id: id
      }));
    };

    // 1. Pilar cuadrado 100×100 mm
    pushLocalBox(0, 0, 0, widthM, widthM, len, cssHex, `${idPrefix}_col`);

    // 2. Placa base cuadrada 250×250×20 mm
    const zBase = -len * 0.5 + 0.010;
    pushLocalBox(0, 0, zBase, 0.25, 0.25, 0.020, COLORS.GALVANIZED_STEEL, `${idPrefix}_plate`);

    // 3. Cuatro cartelas (rigidizadores) en las 4 caras del pilar sobre la placa base
    const halfW = widthM * 0.5;
    const gOut = halfW + 0.028;
    const zGusset = -len * 0.5 + 0.068;
    pushLocalBox( gOut,  0,    zGusset, 0.056, 0.014, 0.10, COLORS.ALUMINUM_ANODIZED, `${idPrefix}_g0`);
    pushLocalBox(-gOut,  0,    zGusset, 0.056, 0.014, 0.10, COLORS.ALUMINUM_ANODIZED, `${idPrefix}_g1`);
    pushLocalBox( 0,     gOut, zGusset, 0.014, 0.056, 0.10, COLORS.ALUMINUM_ANODIZED, `${idPrefix}_g2`);
    pushLocalBox( 0,    -gOut, zGusset, 0.014, 0.056, 0.10, COLORS.ALUMINUM_ANODIZED, `${idPrefix}_g3`);

    // 4. Ocho pernos de anclaje perimetrales Ø14 (paso 95 mm en placa 250×250 mm)
    const zBolt = -len * 0.5 + 0.026;
    const bOff = 0.095;
    [
      [-bOff, -bOff], [0, -bOff], [bOff, -bOff],
      [-bOff,  0   ],             [bOff,  0   ],
      [-bOff,  bOff], [0,  bOff], [bOff,  bOff]
    ].forEach((bp, bi) => {
      pushLocalBox(bp[0], bp[1], zBolt, 0.020, 0.020, 0.024, COLORS.CLAMP_DARK, `${idPrefix}_b${bi}`);
    });
  }

  /**
   * Construye el marco metálico perimetral 3D de aluminio anodizado (espesor 35 mm) en cada panel solar.
   */
  function _addPanelAluminumFrame(instances, f, idPrefix) {
    if (!f || !f.panel || !f.panel.corners || f.panel.corners.length < 4) return;
    const c = f.panel.corners;
    // Centrar el perfil del marco ligeramente por debajo de la cara superior de vidrio (-1.4 cm)
    // para que el borde metálico rodee nítidamente el módulo sin tapar las células por z-fighting
    const frameOff = Cesium.Cartesian3.multiplyByScalar(f.normal, -0.014, new Cesium.Cartesian3());
    const p0 = Cesium.Cartesian3.add(c[0], frameOff, new Cesium.Cartesian3());
    const p1 = Cesium.Cartesian3.add(c[1], frameOff, new Cesium.Cartesian3());
    const p2 = Cesium.Cartesian3.add(c[2], frameOff, new Cesium.Cartesian3());
    const p3 = Cesium.Cartesian3.add(c[3], frameOff, new Cesium.Cartesian3());

    const barW = 0.032; // Ancho visible del perfil metálico perimetral
    const barH = 0.038; // Canto del marco de aluminio (28-40 mm según ficha)
    _addBoxBeam(instances, p0, p1, barW, barH, f.normal, COLORS.ALUMINUM_SATIN, `${idPrefix}_f0`);
    _addBoxBeam(instances, p1, p2, barW, barH, f.normal, COLORS.ALUMINUM_SATIN, `${idPrefix}_f1`);
    _addBoxBeam(instances, p2, p3, barW, barH, f.normal, COLORS.ALUMINUM_SATIN, `${idPrefix}_f2`);
    _addBoxBeam(instances, p3, p0, barW, barH, f.normal, COLORS.ALUMINUM_SATIN, `${idPrefix}_f3`);
  }

  /**
   * Extrae la geometría canónica de cada módulo: arista baja -> arista alta, vector fila y normal superior.
   */
  function _extractPanelFrame(p, rowRefDir) {
    if (!p || !p.corners || p.corners.length < 4) return null;
    const h0 = Cesium.Cartographic.fromCartesian(p.corners[0]).height;
    const h1 = Cesium.Cartographic.fromCartesian(p.corners[1]).height;
    const h2 = Cesium.Cartographic.fromCartesian(p.corners[2]).height;
    const h3 = Cesium.Cartographic.fromCartesian(p.corners[3]).height;

    let pairA, pairB;
    if (Math.abs(h0 - h3) >= Math.abs(h0 - h1)) {
      pairA = (h0 <= h3) ? { low: p.corners[0], high: p.corners[3] } : { low: p.corners[3], high: p.corners[0] };
      pairB = (h1 <= h2) ? { low: p.corners[1], high: p.corners[2] } : { low: p.corners[2], high: p.corners[1] };
    } else {
      pairA = (h0 <= h1) ? { low: p.corners[0], high: p.corners[1] } : { low: p.corners[1], high: p.corners[0] };
      pairB = (h3 <= h2) ? { low: p.corners[3], high: p.corners[2] } : { low: p.corners[2], high: p.corners[3] };
    }

    // Ordenar pairA (izquierda) y pairB (derecha) coherentemente según rowRefDir
    const rawRow = Cesium.Cartesian3.subtract(pairB.low, pairA.low, new Cesium.Cartesian3());
    if (rowRefDir && Cesium.Cartesian3.dot(rawRow, rowRefDir) < 0) {
      const tmp = pairA;
      pairA = pairB;
      pairB = tmp;
    }

    const v1 = Cesium.Cartesian3.subtract(p.corners[1], p.corners[0], new Cesium.Cartesian3());
    const v2 = Cesium.Cartesian3.subtract(p.corners[3], p.corners[0], new Cesium.Cartesian3());
    const normal = Cesium.Cartesian3.cross(v1, v2, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitudeSquared(normal) < 1e-8) return null;
    Cesium.Cartesian3.normalize(normal, normal);

    const skyUp = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(p.corners[0], new Cesium.Cartesian3());
    if (Cesium.Cartesian3.dot(normal, skyUp) < 0) {
      Cesium.Cartesian3.negate(normal, normal);
    }

    const rowVec = Cesium.Cartesian3.subtract(pairB.low, pairA.low, new Cesium.Cartesian3());
    const rowWidth = Cesium.Cartesian3.magnitude(rowVec);
    const rowDir = rowWidth > 1e-4 ? Cesium.Cartesian3.divideByScalar(rowVec, rowWidth, new Cesium.Cartesian3()) : new Cesium.Cartesian3(1, 0, 0);

    const slopeVec = Cesium.Cartesian3.subtract(pairA.high, pairA.low, new Cesium.Cartesian3());
    const slopeLen = Cesium.Cartesian3.magnitude(slopeVec);
    const slopeDir = slopeLen > 1e-4 ? Cesium.Cartesian3.divideByScalar(slopeVec, slopeLen, new Cesium.Cartesian3()) : new Cesium.Cartesian3(0, 1, 0);

    const center = new Cesium.Cartesian3(
      (p.corners[0].x + p.corners[1].x + p.corners[2].x + p.corners[3].x) * 0.25,
      (p.corners[0].y + p.corners[1].y + p.corners[2].y + p.corners[3].y) * 0.25,
      (p.corners[0].z + p.corners[1].z + p.corners[2].z + p.corners[3].z) * 0.25
    );

    return {
      panel: p,
      pairLeft: pairA,
      pairRight: pairB,
      normal: normal,
      skyUp: skyUp,
      rowDir: rowDir,
      rowWidth: rowWidth,
      slopeDir: slopeDir,
      slopeLen: slopeLen,
      center: center
    };
  }

  /**
   * Agrupa los paneles de un faldón en tiras continuas por fila para fusionar raíles y deduplicar patas.
   */
  function _clusterIntoRowRuns(panels) {
    if (!panels || panels.length === 0) return [];
    let firstFrame = null;
    for (let i = 0; i < panels.length; i++) {
      firstFrame = _extractPanelFrame(panels[i], null);
      if (firstFrame) break;
    }
    if (!firstFrame) return [];

    const origin = firstFrame.center;
    const rowRefDir = firstFrame.rowDir;
    const skyRef = firstFrame.skyUp;
    const colRefDir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(skyRef, rowRefDir, new Cesium.Cartesian3()), new Cesium.Cartesian3());

    const rowMap = new Map();
    panels.forEach(p => {
      const f = _extractPanelFrame(p, rowRefDir);
      if (!f) return;
      const rel = Cesium.Cartesian3.subtract(f.center, origin, new Cesium.Cartesian3());
      const colProj = Cesium.Cartesian3.dot(rel, colRefDir);
      const rowProj = Cesium.Cartesian3.dot(rel, rowRefDir);
      f.rowProj = rowProj;
      f.colProj = colProj;

      // Separar filas paralelas (~0.35m) y caras opuestas (Este/Oeste V-Dome)
      const slopeSign = Cesium.Cartesian3.dot(f.slopeDir, colRefDir) >= 0 ? 1 : -1;
      const key = `${Math.round(colProj / 0.35)}_${slopeSign}`;
      if (!rowMap.has(key)) rowMap.set(key, []);
      rowMap.get(key).push(f);
    });

    const runs = [];
    rowMap.forEach(group => {
      group.sort((a, b) => a.rowProj - b.rowProj);
      let curRun = [];
      for (let i = 0; i < group.length; i++) {
        const cur = group[i];
        if (curRun.length === 0) {
          curRun.push(cur);
        } else {
          const prev = curRun[curRun.length - 1];
          const expectedDist = (prev.rowWidth + cur.rowWidth) * 0.5;
          const actualGap = (cur.rowProj - prev.rowProj) - expectedDist;
          if (actualGap > 0.30) {
            runs.push(curRun);
            curRun = [cur];
          } else {
            curRun.push(cur);
          }
        }
      }
      if (curRun.length > 0) runs.push(curRun);
    });

    return runs;
  }

  /**
   * Calcula las coordenadas de una escuadra A-Frame en un lateral [lowPt, highPt] bajo el intradós del panel.
   */
  function _computeAFrameTrianglePts(lowPt, highPt, normal, skyUp, slopeLen) {
    const underOffset = Cesium.Cartesian3.multiplyByScalar(normal, -0.052, new Cesium.Cartesian3());
    const legVec = Cesium.Cartesian3.subtract(highPt, lowPt, new Cesium.Cartesian3());
    const legLen = Cesium.Cartesian3.magnitude(legVec);
    const legDir = (legLen > 0.01) ? Cesium.Cartesian3.normalize(legVec, new Cesium.Cartesian3()) : new Cesium.Cartesian3();

    const clampInsetLow = Cesium.Cartesian3.multiplyByScalar(legDir, 0.08, new Cesium.Cartesian3());
    const clampInsetHigh = Cesium.Cartesian3.multiplyByScalar(legDir, -0.08, new Cesium.Cartesian3());

    const topLow = Cesium.Cartesian3.add(Cesium.Cartesian3.add(lowPt, underOffset, new Cesium.Cartesian3()), clampInsetLow, new Cesium.Cartesian3());
    const topHigh = Cesium.Cartesian3.add(Cesium.Cartesian3.add(highPt, underOffset, new Cesium.Cartesian3()), clampInsetHigh, new Cesium.Cartesian3());

    const groundFront = Cesium.Cartesian3.subtract(
      topLow,
      Cesium.Cartesian3.multiplyByScalar(skyUp, 0.035, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );

    const dropBackH = Math.max(0.08, Cesium.Cartesian3.dot(
      Cesium.Cartesian3.subtract(topHigh, groundFront, new Cesium.Cartesian3()),
      skyUp
    ));
    let groundBack = Cesium.Cartesian3.subtract(
      topHigh,
      Cesium.Cartesian3.multiplyByScalar(skyUp, dropBackH, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );

    const baseVec = Cesium.Cartesian3.subtract(groundBack, groundFront, new Cesium.Cartesian3());
    const baseLen = Cesium.Cartesian3.magnitude(baseVec);
    if (baseLen > 0.05) {
      const baseDir = Cesium.Cartesian3.divideByScalar(baseVec, baseLen, new Cesium.Cartesian3());
      const maxBaseLen = Math.min(baseLen, (slopeLen || 2.10) * 0.95);
      groundBack = Cesium.Cartesian3.add(groundFront, Cesium.Cartesian3.multiplyByScalar(baseDir, maxBaseLen, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    }

    return { topLow, topHigh, groundFront, groundBack, dropBackH };
  }

  /**
   * Renderiza la estructura 3D volumétrica completa de un faldón en una única Cesium.Primitive (1 draw call).
   */
  function renderFaldonSupports(opts) {
    const viewer = opts.viewer;
    const poly = opts.poly;
    const polyIdx = opts.polyIdx;
    const panels = opts.panels;
    const pInfo = opts.pInfo;
    const esPergola = !!opts.esPergola;
    const esCoplanar = !!opts.esCoplanar;
    const est = opts.est || {};
    const projectPointToRoof = opts.projectPointToRoof;

    if (!viewer || !viewer.scene || !viewer.scene.primitives || !panels || panels.length === 0) return null;
    if (typeof Cesium.BoxGeometry === 'undefined' || typeof Cesium.PerInstanceColorAppearance === 'undefined') {
      return null;
    }

    const instances = [];
    const runs = _clusterIntoRowRuns(panels);
    if (runs.length === 0) return null;

    if (esCoplanar) {
      // ── 0. MONTAJE COPLANAR (Teja / Chapa): Marco metálico perimetral 3D en cada panel ──
      runs.forEach((run, rIdx) => {
        run.forEach((f, mIdx) => {
          _addPanelAluminumFrame(instances, f, `cop_frame_${polyIdx}_${rIdx}_${mIdx}`);
        });
      });
    } else if (esPergola) {
      // ── 1. PÉRGOLA ELEVADA: Pilares cilíndricos + zapatas + vigas continuas + correas ──
      const pergolaPostCandidates = [];
      panels.forEach(p => {
        if (!p.corners || p.corners.length < 4) return;
        const gCorners = p.corners.map(c => projectPointToRoof(c));
        for (let ci = 0; ci < 4; ci++) {
          pergolaPostCandidates.push({
            top: p.corners[ci],
            bottom: gCorners[ci]
          });
        }
      });

      // Deduplicación espacial de pilares compartidos (< 0.40m)
      const deduplicatedPosts = [];
      const distThreshold = 0.40;
      const invCell = 1 / distThreshold;
      const postGrid = new Map();
      pergolaPostCandidates.forEach(cand => {
        const cx = Math.floor(cand.top.x * invCell);
        const cy = Math.floor(cand.top.y * invCell);
        const cz = Math.floor(cand.top.z * invCell);
        let exists = false;
        for (let dx = -1; dx <= 1 && !exists; dx++) {
          for (let dy = -1; dy <= 1 && !exists; dy++) {
            for (let dz = -1; dz <= 1 && !exists; dz++) {
              const bucket = postGrid.get(`${cx + dx},${cy + dy},${cz + dz}`);
              if (bucket) {
                for (let i = 0; i < bucket.length; i++) {
                  if (Cesium.Cartesian3.distance(bucket[i].top, cand.top) < distThreshold) {
                    exists = true;
                    break;
                  }
                }
              }
            }
          }
        }
        if (!exists) {
          deduplicatedPosts.push(cand);
          const key = `${cx},${cy},${cz}`;
          if (!postGrid.has(key)) postGrid.set(key, []);
          postGrid.get(key).push(cand);
        }
      });

      const _postAlignDir = (runs[0] && runs[0][0] && runs[0][0].rowDir) ? runs[0][0].rowDir : null;
      deduplicatedPosts.forEach((post, pIdx) => {
        const upDir = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(post.bottom, new Cesium.Cartesian3());
        // Terminar el pilar bajo la viga maestra (-5.5 cm) para que no atraviese el marco ni el cristal del panel
        const cleanTop = Cesium.Cartesian3.subtract(
          post.top,
          Cesium.Cartesian3.multiplyByScalar(upDir, 0.055, new Cesium.Cartesian3()),
          new Cesium.Cartesian3()
        );
        _addSquarePostAndBaseplate(instances, post.bottom, cleanTop, _postAlignDir, 0.10, COLORS.ALUMINUM_ANODIZED, `perg_post_${polyIdx}_${pIdx}`);
      });

      // Vigas maestras continuas + correas de aluminio + marco metálico 3D por cada panel
      runs.forEach((run, rIdx) => {
        const fFirst = run[0];
        const fLast = run[run.length - 1];
        const underGirders = Cesium.Cartesian3.multiplyByScalar(fFirst.normal, -0.075, new Cesium.Cartesian3());
        const underPurlins = Cesium.Cartesian3.multiplyByScalar(fFirst.normal, -0.038, new Cesium.Cartesian3());

        // Vigas maestras delanteras y traseras a lo largo de toda la fila
        const gLowStart = Cesium.Cartesian3.add(fFirst.pairLeft.low, underGirders, new Cesium.Cartesian3());
        const gLowEnd = Cesium.Cartesian3.add(fLast.pairRight.low, underGirders, new Cesium.Cartesian3());
        const gHighStart = Cesium.Cartesian3.add(fFirst.pairLeft.high, underGirders, new Cesium.Cartesian3());
        const gHighEnd = Cesium.Cartesian3.add(fLast.pairRight.high, underGirders, new Cesium.Cartesian3());

        _addBoxBeam(instances, gLowStart, gLowEnd, 0.065, 0.095, fFirst.normal, COLORS.ALUMINUM_ANODIZED, `perg_girder_low_${polyIdx}_${rIdx}`);
        _addBoxBeam(instances, gHighStart, gHighEnd, 0.065, 0.095, fFirst.normal, COLORS.ALUMINUM_ANODIZED, `perg_girder_high_${polyIdx}_${rIdx}`);

        // Correas continuas de aluminio al 25% y 75% bajo los módulos
        const p25Start = Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fFirst.pairLeft.low, fFirst.pairLeft.high, 0.25, new Cesium.Cartesian3()), underPurlins, new Cesium.Cartesian3());
        const p25End = Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fLast.pairRight.low, fLast.pairRight.high, 0.25, new Cesium.Cartesian3()), underPurlins, new Cesium.Cartesian3());
        const p75Start = Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fFirst.pairLeft.low, fFirst.pairLeft.high, 0.75, new Cesium.Cartesian3()), underPurlins, new Cesium.Cartesian3());
        const p75End = Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fLast.pairRight.low, fLast.pairRight.high, 0.75, new Cesium.Cartesian3()), underPurlins, new Cesium.Cartesian3());

        _addBoxBeam(instances, p25Start, p25End, 0.042, 0.042, fFirst.normal, COLORS.ALUMINUM_SATIN, `perg_purlin_a_${polyIdx}_${rIdx}`);
        _addBoxBeam(instances, p75Start, p75End, 0.042, 0.042, fFirst.normal, COLORS.ALUMINUM_SATIN, `perg_purlin_b_${polyIdx}_${rIdx}`);

        // Cabios transversales en los extremos de la fila
        _addBoxBeam(instances, gLowStart, gHighStart, 0.055, 0.075, fFirst.normal, COLORS.ALUMINUM_ANODIZED, `perg_rafter_l_${polyIdx}_${rIdx}`);
        _addBoxBeam(instances, gLowEnd, gHighEnd, 0.055, 0.075, fFirst.normal, COLORS.ALUMINUM_ANODIZED, `perg_rafter_r_${polyIdx}_${rIdx}`);

        // Marco metálico perimetral de aluminio en cada placa solar de la fila
        run.forEach((f, mIdx) => {
          _addPanelAluminumFrame(instances, f, `perg_frame_${polyIdx}_${rIdx}_${mIdx}`);
        });
      });

    } else {
      // ── 2. ESTRUCTURA TRIANGULAR / LASTRADA (A-Frame): Raíles continuos + juntas compartidas + lastres hormigón ──
      runs.forEach((run, rIdx) => {
        const fFirst = run[0];
        const fLast = run[run.length - 1];
        const rowDir = fFirst.rowDir;
        const underRail = Cesium.Cartesian3.multiplyByScalar(fFirst.normal, -0.042, new Cesium.Cartesian3());

        // A. Raíles continuos de aluminio extruido por fila (25% y 75% de la pendiente) con 2.5 cm de vuelo para grapas finales
        const overhangL = Cesium.Cartesian3.multiplyByScalar(rowDir, -0.025, new Cesium.Cartesian3());
        const overhangR = Cesium.Cartesian3.multiplyByScalar(rowDir, 0.025, new Cesium.Cartesian3());

        const rA_S = Cesium.Cartesian3.add(Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fFirst.pairLeft.low, fFirst.pairLeft.high, 0.25, new Cesium.Cartesian3()), underRail, new Cesium.Cartesian3()), overhangL, new Cesium.Cartesian3());
        const rA_E = Cesium.Cartesian3.add(Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fLast.pairRight.low, fLast.pairRight.high, 0.25, new Cesium.Cartesian3()), underRail, new Cesium.Cartesian3()), overhangR, new Cesium.Cartesian3());
        const rB_S = Cesium.Cartesian3.add(Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fFirst.pairLeft.low, fFirst.pairLeft.high, 0.75, new Cesium.Cartesian3()), underRail, new Cesium.Cartesian3()), overhangL, new Cesium.Cartesian3());
        const rB_E = Cesium.Cartesian3.add(Cesium.Cartesian3.add(Cesium.Cartesian3.lerp(fLast.pairRight.low, fLast.pairRight.high, 0.75, new Cesium.Cartesian3()), underRail, new Cesium.Cartesian3()), overhangR, new Cesium.Cartesian3());

        _addBoxBeam(instances, rA_S, rA_E, 0.042, 0.042, fFirst.normal, COLORS.ALUMINUM_SATIN, `rail_a_${polyIdx}_${rIdx}`);
        _addBoxBeam(instances, rB_S, rB_E, 0.042, 0.042, fFirst.normal, COLORS.ALUMINUM_SATIN, `rail_b_${polyIdx}_${rIdx}`);

        // Marco metálico perimetral de aluminio en cada placa solar de la fila
        run.forEach((f, mIdx) => {
          _addPanelAluminumFrame(instances, f, `af_frame_${polyIdx}_${rIdx}_${mIdx}`);
        });

        // Grapas finales anodizadas (End Clamps) en los 4 extremos de la fila
        const clampOffset = Cesium.Cartesian3.multiplyByScalar(fFirst.normal, 0.022, new Cesium.Cartesian3());
        [rA_S, rA_E, rB_S, rB_E].forEach((endPt, cIdx) => {
          const clampCenter = Cesium.Cartesian3.add(endPt, clampOffset, new Cesium.Cartesian3());
          _addOrientedBlock(instances, clampCenter, fFirst.slopeDir, fFirst.normal, fFirst.normal, 0.055, 0.028, 0.032, COLORS.CLAMP_DARK, `clamp_${polyIdx}_${rIdx}_${cIdx}`);
        });

        // B. Posiciones deduplicadas de escuadras A-Frame (N + 1 apoyos para N paneles en la fila)
        const frameStations = [];
        const insetEdge = Math.min(0.05, fFirst.rowWidth * 0.06);
        frameStations.push({
          low: Cesium.Cartesian3.add(fFirst.pairLeft.low, Cesium.Cartesian3.multiplyByScalar(fFirst.rowDir, insetEdge, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
          high: Cesium.Cartesian3.add(fFirst.pairLeft.high, Cesium.Cartesian3.multiplyByScalar(fFirst.rowDir, insetEdge, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
          normal: fFirst.normal,
          skyUp: fFirst.skyUp,
          slopeLen: fFirst.slopeLen
        });

        for (let k = 1; k < run.length; k++) {
          const prevF = run[k - 1];
          const nextF = run[k];
          frameStations.push({
            low: Cesium.Cartesian3.midpoint(prevF.pairRight.low, nextF.pairLeft.low, new Cesium.Cartesian3()),
            high: Cesium.Cartesian3.midpoint(prevF.pairRight.high, nextF.pairLeft.high, new Cesium.Cartesian3()),
            normal: nextF.normal,
            skyUp: nextF.skyUp,
            slopeLen: nextF.slopeLen
          });
        }

        frameStations.push({
          low: Cesium.Cartesian3.add(fLast.pairRight.low, Cesium.Cartesian3.multiplyByScalar(fLast.rowDir, -insetEdge, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
          high: Cesium.Cartesian3.add(fLast.pairRight.high, Cesium.Cartesian3.multiplyByScalar(fLast.rowDir, -insetEdge, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
          normal: fLast.normal,
          skyUp: fLast.skyUp,
          slopeLen: fLast.slopeLen
        });

        const triList = [];
        frameStations.forEach((st, sIdx) => {
          const tri = _computeAFrameTrianglePts(st.low, st.high, st.normal, st.skyUp, st.slopeLen);
          triList.push(tri);

          // 1) Perfil inclinado superior bajo marco
          _addBoxBeam(instances, tri.topLow, tri.topHigh, 0.044, 0.044, st.normal, COLORS.ALUMINUM_ANODIZED, `af_top_${polyIdx}_${rIdx}_${sIdx}`);
          // 2) Montante trasero vertical
          _addBoxBeam(instances, tri.groundBack, tri.topHigh, 0.044, 0.044, st.skyUp, COLORS.ALUMINUM_ANODIZED, `af_back_${polyIdx}_${rIdx}_${sIdx}`);
          // 3) Perfil de apoyo en cubierta (base)
          _addBoxBeam(instances, tri.groundFront, tri.groundBack, 0.050, 0.036, st.skyUp, COLORS.GALVANIZED_STEEL, `af_base_${polyIdx}_${rIdx}_${sIdx}`);
          // 4) Apoyo delantero si hay despegue apreciable
          if (Cesium.Cartesian3.distance(tri.groundFront, tri.topLow) > 0.045) {
            _addBoxBeam(instances, tri.groundFront, tri.topLow, 0.044, 0.044, st.skyUp, COLORS.ALUMINUM_ANODIZED, `af_front_${polyIdx}_${rIdx}_${sIdx}`);
          }

          // 5) Bloques prismáticos reales de hormigón (lastres CTE sobre la base trasera y apoyo EPDM delantero)
          const baseDelta = Cesium.Cartesian3.subtract(tri.groundBack, tri.groundFront, new Cesium.Cartesian3());
          const baseMag = Cesium.Cartesian3.magnitude(baseDelta);
          if (baseMag > 0.25) {
            const baseDir = Cesium.Cartesian3.divideByScalar(baseDelta, baseMag, new Cesium.Cartesian3());
            const rearBallastLen = Math.min(0.42, baseMag * 0.42);
            const rearCenterGround = Cesium.Cartesian3.subtract(
              tri.groundBack,
              Cesium.Cartesian3.multiplyByScalar(baseDir, rearBallastLen * 0.52, new Cesium.Cartesian3()),
              new Cesium.Cartesian3()
            );
            const rearBallastCenter = Cesium.Cartesian3.add(
              rearCenterGround,
              Cesium.Cartesian3.multiplyByScalar(st.skyUp, 0.048, new Cesium.Cartesian3()),
              new Cesium.Cartesian3()
            );
            _addOrientedBlock(instances, rearBallastCenter, baseDir, st.skyUp, st.skyUp, rearBallastLen, 0.16, 0.105, COLORS.CONCRETE_BALLAST, `bal_rear_${polyIdx}_${rIdx}_${sIdx}`);

            // Calzo / zapata de goma delantera
            const frontPadGround = Cesium.Cartesian3.add(
              tri.groundFront,
              Cesium.Cartesian3.multiplyByScalar(baseDir, 0.10, new Cesium.Cartesian3()),
              new Cesium.Cartesian3()
            );
            const frontPadCenter = Cesium.Cartesian3.add(
              frontPadGround,
              Cesium.Cartesian3.multiplyByScalar(st.skyUp, 0.018, new Cesium.Cartesian3()),
              new Cesium.Cartesian3()
            );
            _addOrientedBlock(instances, frontPadCenter, baseDir, st.skyUp, st.skyUp, 0.18, 0.13, 0.042, COLORS.RUBBER_PAD, `bal_front_${polyIdx}_${rIdx}_${sIdx}`);
          }
        });

        // C. Riostras horizontales continuas (delantera y trasera) + arriostramiento diagonal contra viento
        if (triList.length >= 2) {
          const tFirst = triList[0];
          const tLast = triList[triList.length - 1];
          _addBoxBeam(instances, tFirst.groundFront, tLast.groundFront, 0.032, 0.032, fFirst.skyUp, COLORS.GALVANIZED_STEEL, `tie_front_${polyIdx}_${rIdx}`);
          _addBoxBeam(instances, tFirst.groundBack, tLast.groundBack, 0.032, 0.032, fFirst.skyUp, COLORS.GALVANIZED_STEEL, `tie_back_${polyIdx}_${rIdx}`);

          // Cruz de San Andrés trasera en el primer y último vano si hay altura suficiente (>0.25m)
          if (tFirst.dropBackH > 0.25 && triList.length >= 2) {
            _addBoxBeam(instances, triList[0].groundBack, triList[1].topHigh, 0.024, 0.024, fFirst.skyUp, COLORS.GALVANIZED_STEEL, `brace_1a_${polyIdx}_${rIdx}`);
            _addBoxBeam(instances, triList[0].topHigh, triList[1].groundBack, 0.024, 0.024, fFirst.skyUp, COLORS.GALVANIZED_STEEL, `brace_1b_${polyIdx}_${rIdx}`);
            if (triList.length >= 3) {
              const m = triList.length - 1;
              _addBoxBeam(instances, triList[m - 1].groundBack, triList[m].topHigh, 0.024, 0.024, fLast.skyUp, COLORS.GALVANIZED_STEEL, `brace_2a_${polyIdx}_${rIdx}`);
              _addBoxBeam(instances, triList[m - 1].topHigh, triList[m].groundBack, 0.024, 0.024, fLast.skyUp, COLORS.GALVANIZED_STEEL, `brace_2b_${polyIdx}_${rIdx}`);
            }
          }
        }
      });
    }

    if (instances.length === 0) return null;

    const prim = new Cesium.Primitive({
      geometryInstances: instances,
      appearance: new Cesium.PerInstanceColorAppearance({
        flat: false,
        translucent: false,
        closed: true
      }),
      asynchronous: false,
      shadows: Cesium.ShadowMode.ENABLED
    });
    prim._isRASupportPrimitive = true;
    prim._isRAVolumetricStructure = true;
    prim._raFaldonIdx = polyIdx;

    const addedPrim = viewer.scene.primitives.add(prim);
    addedPrim._isRASupportPrimitive = true;
    addedPrim._isRAVolumetricStructure = true;
    addedPrim._raFaldonIdx = polyIdx;

    return {
      primitive: addedPrim,
      instanceCount: instances.length,
      rowRunCount: runs.length
    };
  }

  root.RAStructureRenderer3D = {
    renderFaldonSupports: renderFaldonSupports,
    _clusterIntoRowRuns: _clusterIntoRowRuns
  };
})(typeof window !== 'undefined' ? window : globalThis);
