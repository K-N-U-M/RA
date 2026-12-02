// ═══════════════════════════════════════════════════════════════════════════
// GEOMETRÍA 2D Y PROYECCIÓN DE SOMBRAS DE EDIFICIOS (MODULARIZADO)
// ═══════════════════════════════════════════════════════════════════════════

function isPointInPolygon2D(pt, poly) {
  if (!pt || !Array.isArray(poly) || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].u, yi = poly[i].v;
    const xj = poly[j].u, yj = poly[j].v;
    const denom = yj - yi;
    if (denom === 0) continue;
    const intersect = ((yi > pt.v) !== (yj > pt.v)) && (pt.u < (xj - xi) * (pt.v - yi) / denom + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}
if (typeof window !== 'undefined') window.isPointInPolygon2D = isPointInPolygon2D;

function segmentsIntersect2D(p1, p2, p3, p4) {
  function orient(p, q, r) {
    const val = (q.v - p.v) * (r.u - q.u) - (q.u - p.u) * (r.v - q.v);
    if (Math.abs(val) < 1e-9) return 0;
    return (val > 0) ? 1 : 2;
  }
  function onSeg(p, q, r) {
    return q.u <= Math.max(p.u, r.u) && q.u >= Math.min(p.u, r.u) &&
           q.v <= Math.max(p.v, r.v) && q.v >= Math.min(p.v, r.v);
  }
  const o1 = orient(p1, p2, p3);
  const o2 = orient(p1, p2, p4);
  const o3 = orient(p3, p4, p1);
  const o4 = orient(p3, p4, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSeg(p1, p3, p2)) return true;
  if (o2 === 0 && onSeg(p1, p4, p2)) return true;
  if (o3 === 0 && onSeg(p3, p1, p4)) return true;
  if (o4 === 0 && onSeg(p3, p2, p4)) return true;
  return false;
}

function polygonsIntersect2D(polyA, polyB) {
  if (!polyA || !polyB || polyA.length < 3 || polyB.length < 3) return false;
  for (let i = 0; i < polyA.length; i++) {
    if (isPointInPolygon2D(polyA[i], polyB)) return true;
  }
  for (let i = 0; i < polyB.length; i++) {
    if (isPointInPolygon2D(polyB[i], polyA)) return true;
  }
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsIntersect2D(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}


function convexHull2D(points) {
  if (!points || points.length <= 3) return points || [];
  const pts = points.slice().sort((a, b) => a.u === b.u ? a.v - b.v : a.u - b.u);
  function cross(o, a, b) {
    return (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u);
  }
  const lower = [];
  for (let p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Proyecta un polígono 3D de coronación (ECEF) sobre el plano inclinado o plano de un faldón,
 * recortando exactamente (Sutherland-Hodgman) la parte que sobresale por encima del plano de los paneles
 * y devolviendo su huella proyectada en el plano (U, V) junto con la altura vertical exacta por vértice.
 */
function projectTopPoints3DToRoofPlane(topPts3D, roof, effClearance) {
  if (!Array.isArray(topPts3D) || topPts3D.length < 3 || !roof || typeof Cesium === 'undefined' || !Cesium.Cartesian3) {
    return null;
  }
  const pNorm = roof.normal || new Cesium.Cartesian3(0, 0, 1);
  if (Math.abs(pNorm.z) < 0.25 || (typeof roof.tiltDeg === 'number' && roof.tiltDeg > 75)) {
    return null;
  }
  const uVec = roof.uVec || new Cesium.Cartesian3(1, 0, 0);
  const vVec = roof.vVec || new Cesium.Cartesian3(0, 1, 0);
  const roofOrigin = roof.origin || roof.center || (roof.points && roof.points[0]) || topPts3D[0];
  let invT = roof.invTransform || null;
  if (!invT && roof.transform && Cesium.Matrix4) {
    invT = Cesium.Matrix4.inverse(roof.transform, new Cesium.Matrix4());
  }
  if (!invT && roofOrigin && Cesium.Transforms && Cesium.Matrix4) {
    invT = Cesium.Matrix4.inverse(Cesium.Transforms.eastNorthUpToFixedFrame(roofOrigin), new Cesium.Matrix4());
  }
  if (!invT || !Cesium.Matrix4) return null;

  const clearM = (typeof effClearance === 'number' && isFinite(effClearance)) ? effClearance : 0;
  const upCos = Math.max(0.25, pNorm.z || 1.0);

  const rawVerts = [];
  let maxH = -Infinity;
  let minH = Infinity;
  for (let i = 0; i < topPts3D.length; i++) {
    const pt = topPts3D[i];
    if (!pt) continue;
    const loc = Cesium.Matrix4.multiplyByPoint(invT, pt, new Cesium.Cartesian3());
    const hNorm = Cesium.Cartesian3.dot(loc, pNorm) - clearM;
    const hVert = hNorm / upCos;
    if (hVert > maxH) maxH = hVert;
    if (hVert < minH) minH = hVert;
    rawVerts.push({ x: loc.x, y: loc.y, z: loc.z, h: hVert });
  }
  if (rawVerts.length < 3 || maxH <= 0.05) return null;

  // Recorte Sutherland-Hodgman contra el semiplano h >= 0 (donde la coronación sobresale del plano inclinado)
  let clipped = rawVerts;
  if (minH < 0) {
    clipped = [];
    const n = rawVerts.length;
    for (let i = 0; i < n; i++) {
      const a = rawVerts[i];
      const b = rawVerts[(i + 1) % n];
      const aIn = a.h >= 0;
      const bIn = b.h >= 0;
      if (aIn && bIn) {
        clipped.push(b);
      } else if (aIn && !bIn) {
        const denom = a.h - b.h;
        const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, a.h / denom)) : 0;
        clipped.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          h: 0
        });
      } else if (!aIn && bIn) {
        const denom = b.h - a.h;
        const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, -a.h / denom)) : 0;
        clipped.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          h: 0
        });
        clipped.push(b);
      }
    }
  }
  if (clipped.length < 3) return null;

  const points2D = [];
  const vertexHeights = [];
  let maxClippedH = 0;
  for (let i = 0; i < clipped.length; i++) {
    const cv = clipped[i];
    const hVal = Math.max(0, cv.h);
    if (hVal > maxClippedH) maxClippedH = hVal;
    // Punto pie exacto sobre el plano del panel: locBase = locTop - (0, 0, hVal) => dot(locBase, pNorm) === clearM
    const bx = cv.x;
    const by = cv.y;
    const bz = cv.z - hVal;
    points2D.push({
      u: bx * uVec.x + by * uVec.y + bz * uVec.z,
      v: bx * vVec.x + by * vVec.y + bz * vVec.z
    });
    vertexHeights.push(hVal);
  }
  if (maxClippedH <= 0.05) return null;

  return {
    height: maxClippedH,
    vertexHeights: vertexHeights,
    points2D: points2D
  };
}

function _isRoofCentroidInsideBuildingFootprint(roofCenterCarto, rawCartoList, marginMeters) {
  if (!roofCenterCarto || !Array.isArray(rawCartoList) || rawCartoList.length < 3) return false;
  if (typeof isPointInPolygon2D !== 'function') return false;
  const pt2D = { u: roofCenterCarto.longitude, v: roofCenterCarto.latitude };
  const bldPoly2D = rawCartoList.map(c => ({ u: c.longitude, v: c.latitude }));
  if (isPointInPolygon2D(pt2D, bldPoly2D)) return true;
  if (marginMeters && marginMeters > 0) {
    let cLon = 0, cLat = 0;
    for (let i = 0; i < rawCartoList.length; i++) {
      cLon += rawCartoList[i].longitude;
      cLat += rawCartoList[i].latitude;
    }
    cLon /= rawCartoList.length;
    cLat /= rawCartoList.length;
    const R_EARTH = 6378137.0;
    const cosLat = Math.max(0.1, Math.cos(cLat));
    const expanded = rawCartoList.map(c => {
      const dx = (c.longitude - cLon) * R_EARTH * cosLat;
      const dy = (c.latitude - cLat) * R_EARTH;
      const len = Math.hypot(dx, dy) || 1;
      const scale = (len + marginMeters) / len;
      return {
        u: cLon + (dx * scale) / (R_EARTH * cosLat),
        v: cLat + (dy * scale) / R_EARTH
      };
    });
    return isPointInPolygon2D(pt2D, expanded);
  }
  return false;
}

function _getRoofCentroidCarto(roof, poly) {
  if (poly && Array.isArray(poly.points) && poly.points.length >= 3 && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
    let sumLon = 0, sumLat = 0, sumH = 0, cnt = 0;
    for (let i = 0; i < poly.points.length; i++) {
      if (!poly.points[i]) continue;
      const c = Cesium.Cartographic.fromCartesian(poly.points[i]);
      if (c && isFinite(c.longitude) && isFinite(c.latitude)) {
        sumLon += c.longitude; sumLat += c.latitude; sumH += (c.height || 0); cnt++;
      }
    }
    if (cnt >= 3) {
      return { longitude: sumLon / cnt, latitude: sumLat / cnt, height: sumH / cnt };
    }
  }
  if (roof && roof.carto && typeof roof.carto.height === 'number') {
    return roof.carto;
  }
  if (roof && roof.center && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
    const c = Cesium.Cartographic.fromCartesian(roof.center);
    if (c) return c;
  }
  if (roof && roof.origin && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
    const c = Cesium.Cartographic.fromCartesian(roof.origin);
    if (c) return c;
  }
  return null;
}

function getBuildingPolygon2DForRoof(building, roof, poly) {
  if (!building || !building.points || building.points.length < 3) return null;
  if (!roof) return null;
  const pNorm = roof.normal || null;
  if ((pNorm && Math.abs(pNorm.z) < 0.25) || (typeof roof.tiltDeg === 'number' && roof.tiltDeg > 75)) {
    return null;
  }

  const rawCartoList = [];
  building.points.forEach(p => {
    if (p) {
      const c = Cesium.Cartographic.fromCartesian(p);
      if (c) rawCartoList.push(c);
    }
  });
  if (rawCartoList.length < 3) return null;

  let avgBaseHeight = 0;
  rawCartoList.forEach(c => { avgBaseHeight += (c.height || 0); });
  avgBaseHeight /= rawCartoList.length;

  const bldHeight = Math.max(building.height || 6.0, 1.0);
  const rType = building.roofType || 'flat';
  const parH = (typeof building.parapetHeight === 'number' && building.parapetHeight > 0) ? building.parapetHeight : 0;
  const hasParapet = parH > 0.05 && (rType === 'flat' || rType === 'l_shape');
  const roofHeight = avgBaseHeight + bldHeight;
  const coronacionHeight = roofHeight + (hasParapet ? parH : 0);

  const roofCenterCarto = _getRoofCentroidCarto(roof, poly);
  const roofZ = (roofCenterCarto && typeof roofCenterCarto.height === 'number') ? roofCenterCarto.height : avgBaseHeight;

  // Comprobar si el faldón o cubierta pertenece a este mismo edificio.
  // Verificamos TAMBIÉN que el centroide del faldón esté dentro de la huella del edificio:
  // si el usuario hizo clic en P1 sobre la esquina de un muro/edificio colindante, el centroide del
  // tejado queda fuera de dicho muro y NUNCA debe descartarse como isSameBuilding.
  const idMatched = !!(
    (roof.buildingId && roof.buildingId === building.id) ||
    (poly && poly.buildingId && poly.buildingId === building.id) ||
    (typeof roof.planeIdx === 'number' && typeof WP !== 'undefined' && WP && WP.planes && WP.planes[roof.planeIdx] && WP.planes[roof.planeIdx].buildingId === building.id) ||
    (poly && typeof poly.planeIdx === 'number' && typeof WP !== 'undefined' && WP && WP.planes && WP.planes[poly.planeIdx] && WP.planes[poly.planeIdx].buildingId === building.id)
  );
  const centroidInside = _isRoofCentroidInsideBuildingFootprint(roofCenterCarto, rawCartoList, 0.45);

  let isSameBuilding = false;
  if (idMatched && (centroidInside || !roofCenterCarto)) {
    isSameBuilding = true;
  } else if (centroidInside && roofZ >= (roofHeight - 2.5)) {
    isSameBuilding = true;
  }

  if (isSameBuilding) {
    // El volumen macizo del edificio no sombrea su propia cubierta superior;
    // sus petos/pretiles perimetrales y alas elevadas en L se proyectan en getBuildingParapetObstacles2DForRoof.
    return null;
  }

  // Altura libre de montaje de los paneles sobre la cubierta destino
  const effClearance = (poly && poly.estructura && typeof poly.estructura.clearance === 'number')
    ? poly.estructura.clearance
    : ((poly && poly.modStructure === 'pergola')
      ? 1.80
      : ((roof && roof.estructura && typeof roof.estructura.clearance === 'number') ? roof.estructura.clearance : 0));

  // Construir vértices 3D de coronación reales del edificio colindante (respetando cubierta inclinada si aplica)
  const pitch = (typeof building.roofPitch === 'number') ? building.roofPitch : 25;
  const pitchRad = (pitch * Math.PI) / 180;
  let topHeights = rawCartoList.map(() => coronacionHeight);

  if (rType === 'shed' && pitch > 0.5) {
    const az = (typeof building.roofAzimuth === 'number') ? building.roofAzimuth : 180;
    const azRad = (az * Math.PI) / 180;
    const dirX = Math.sin(azRad), dirY = Math.cos(azRad);
    let cLon = 0, cLat = 0;
    rawCartoList.forEach(c => { cLon += c.longitude; cLat += c.latitude; });
    cLon /= rawCartoList.length; cLat /= rawCartoList.length;
    const R_EARTH = 6378137.0;
    const cosLat = Math.cos(cLat) || 1;
    const rawH = rawCartoList.map(c => {
      const dx = (c.longitude - cLon) * R_EARTH * cosLat;
      const dy = (c.latitude - cLat) * R_EARTH;
      return roofHeight + (dx * dirX + dy * dirY) * Math.tan(pitchRad);
    });
    const minH = Math.min.apply(null, rawH);
    const lift = Math.max(0, (avgBaseHeight + 1.0) - minH);
    topHeights = rawH.map(h => h + lift);
  } else if (rType === 'l_shape' && building.lParams && building.lParams.roofDesign === 'l_stepped') {
    const deltaH = (typeof building.lParams.wingBHeightDelta === 'number') ? building.lParams.wingBHeightDelta : 0;
    if (deltaH > 0.05) {
      topHeights = rawCartoList.map(() => Math.max(coronacionHeight, avgBaseHeight + bldHeight + deltaH + parH));
    }
  }

  const topPts3D = rawCartoList.map((c, idx) => Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, topHeights[idx]));
  const projected = projectTopPoints3DToRoofPlane(topPts3D, roof, effClearance);
  if (projected && projected.points2D && projected.points2D.length >= 3 && projected.height > 0.05) {
    return {
      height: projected.height,
      vertexHeights: projected.vertexHeights,
      points2D: projected.points2D,
      isBuilding: true,
      buildingId: building.id
    };
  }

  // Fallback legacy cuando no hay invTransform/normal disponibles
  const effectiveHeight = coronacionHeight - roofZ - effClearance;
  const SHADOW_OFFSET_START_M = 0.05;
  if (effectiveHeight <= SHADOW_OFFSET_START_M) return null;

  const uVec = roof.uVec || new Cesium.Cartesian3(1, 0, 0);
  const vVec = roof.vVec || new Cesium.Cartesian3(0, 1, 0);
  const roofOrigin = roof.origin || roof.center || (roof.points && roof.points[0]) || building.points[0];
  let originCarto = null;
  if (roofOrigin && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
    originCarto = Cesium.Cartographic.fromCartesian(roofOrigin);
  }
  const basePoly = rawCartoList.map(c => {
    if (originCarto) {
      const R_EARTH = 6378137.0;
      const locEnu = new Cesium.Cartesian3(
        (c.longitude - originCarto.longitude) * R_EARTH * Math.cos(originCarto.latitude),
        (c.latitude - originCarto.latitude) * R_EARTH,
        roofZ - (originCarto.height || 0)
      );
      return {
        u: Cesium.Cartesian3.dot(locEnu, uVec),
        v: Cesium.Cartesian3.dot(locEnu, vVec)
      };
    }
    return { u: 0, v: 0 };
  });
  if (!basePoly || basePoly.length < 3) return null;

  return {
    height: effectiveHeight,
    points2D: basePoly,
    isBuilding: true,
    buildingId: building.id
  };
}

/**
 * Extrae los muros perimetrales del pretil/peto de un edificio de cubierta plana (o L plana/mixta/escalonada)
 * y, en edificios en L escalonados/mixtos, las alas elevadas que sombrean al ala inferior,
 * como obstáculos 2D en el plano local (U, V) del faldón con altura exacta por vértice.
 */
function getBuildingParapetObstacles2DForRoof(building, roof, poly) {
  if (!building || !building.points || building.points.length < 3 || !roof) return [];

  const rType = building.roofType || 'flat';
  const lDesign = (building.lParams && building.lParams.roofDesign) || building.lRoofDesign || '';
  const rendersParapet = (rType === 'flat') || (rType === 'l_shape' && (lDesign === 'l_stepped' || lDesign === 'l_mixed' || lDesign === 'l_flat'));
  const isLSteppedOrMixed = (rType === 'l_shape' && (lDesign === 'l_stepped' || lDesign === 'l_mixed'));
  const parH = (typeof building.parapetHeight === 'number' && building.parapetHeight > 0) ? building.parapetHeight : 0;
  if ((!rendersParapet || parH <= 0.05) && !isLSteppedOrMixed) return [];

  // Descartar planos verticales de fachada
  const pNorm = roof.normal || null;
  if ((pNorm && Math.abs(pNorm.z) < 0.25) || (typeof roof.tiltDeg === 'number' && roof.tiltDeg > 75)) {
    return [];
  }

  // Deduplicar vértices y garantizar orientación CCW (idéntico a buildings.js)
  const rawCartos = [];
  for (let i = 0; i < building.points.length; i++) {
    const p = building.points[i];
    if (!p) continue;
    const c = Cesium.Cartographic.fromCartesian(p);
    if (!c || !isFinite(c.longitude) || !isFinite(c.latitude)) continue;
    if (rawCartos.length > 0) {
      const prev = rawCartos[rawCartos.length - 1];
      if (Math.hypot(c.longitude - prev.longitude, c.latitude - prev.latitude) < 1e-7) continue;
    }
    rawCartos.push(c);
  }
  if (rawCartos.length > 2) {
    const first = rawCartos[0], last = rawCartos[rawCartos.length - 1];
    if (Math.hypot(first.longitude - last.longitude, first.latitude - last.latitude) < 1e-7) rawCartos.pop();
  }
  if (rawCartos.length < 3) return [];

  let signedArea = 0;
  for (let i = 0; i < rawCartos.length; i++) {
    const j = (i + 1) % rawCartos.length;
    signedArea += (rawCartos[i].longitude * rawCartos[j].latitude - rawCartos[j].longitude * rawCartos[i].latitude);
  }
  if (signedArea < 0) rawCartos.reverse();

  let avgBaseHeight = 0;
  rawCartos.forEach(c => { avgBaseHeight += (c.height || 0); });
  avgBaseHeight /= rawCartos.length;

  const bldHeight = Math.max(building.height || 6.0, 1.0);
  const roofHeight = avgBaseHeight + bldHeight;
  const parW = (typeof building.parapetWidth === 'number' && building.parapetWidth > 0) ? building.parapetWidth : 0.25;
  const wallTopHeight = roofHeight + parH;

  const roofCenterCarto = _getRoofCentroidCarto(roof, poly);
  const roofZ = (roofCenterCarto && typeof roofCenterCarto.height === 'number') ? roofCenterCarto.height : roofHeight;

  // Solo aplicar a la cubierta del propio edificio (los colindantes ya se simulan como volumen completo)
  const idMatched = !!(
    (roof.buildingId && roof.buildingId === building.id) ||
    (poly && poly.buildingId && poly.buildingId === building.id) ||
    (typeof roof.planeIdx === 'number' && typeof WP !== 'undefined' && WP && WP.planes && WP.planes[roof.planeIdx] && WP.planes[roof.planeIdx].buildingId === building.id) ||
    (poly && typeof poly.planeIdx === 'number' && typeof WP !== 'undefined' && WP && WP.planes && WP.planes[poly.planeIdx] && WP.planes[poly.planeIdx].buildingId === building.id)
  );
  const centroidInside = _isRoofCentroidInsideBuildingFootprint(roofCenterCarto, rawCartos, 0.45);
  const isSameBuilding = (idMatched && (centroidInside || !roofCenterCarto)) || (centroidInside && roofZ >= (roofHeight - 2.5));
  if (!isSameBuilding) return [];

  // Altura libre de montaje de los paneles sobre la cubierta
  const effClearance = (poly && poly.estructura && typeof poly.estructura.clearance === 'number')
    ? poly.estructura.clearance
    : ((poly && poly.modStructure === 'pergola')
      ? 1.80
      : ((roof && roof.estructura && typeof roof.estructura.clearance === 'number') ? roof.estructura.clearance : 0));

  const segments = [];

  // 1. Auto-sombreado interno entre alas en edificios en L escalonados (l_stepped) o mixtos (l_mixed)
  if (isLSteppedOrMixed && rawCartos.length === 6) {
    const wingACartos = [rawCartos[0], rawCartos[1], rawCartos[2], rawCartos[3]];
    const wingBCartos = [rawCartos[0], rawCartos[3], rawCartos[4], rawCartos[5]];
    if (lDesign === 'l_stepped') {
      const deltaH = (building.lParams && typeof building.lParams.wingBHeightDelta === 'number') ? building.lParams.wingBHeightDelta : 0;
      if (Math.abs(deltaH) > 0.1) {
        const hA = roofHeight + parH;
        const hB = avgBaseHeight + Math.max(1.5, bldHeight + deltaH) + parH;
        const higherWing = (hB > hA) ? wingBCartos : wingACartos;
        const higherTopH = Math.max(hA, hB);
        if (higherTopH > roofZ + effClearance + 0.1) {
          const topPts = higherWing.map(c => Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, higherTopH));
          const projWing = projectTopPoints3DToRoofPlane(topPts, roof, effClearance);
          if (projWing) {
            segments.push({
              height: projWing.height,
              vertexHeights: projWing.vertexHeights,
              points2D: projWing.points2D,
              isBuilding: true,
              isParapet: true,
              buildingId: building.id
            });
          }
        }
      }
    } else if (lDesign === 'l_mixed' && (typeof roof.tiltDeg !== 'number' || roof.tiltDeg < 6)) {
      // Si el faldón activo es la terraza plana del Ala B, proyectar el volumen a dos aguas del Ala A
      const R_EARTH = 6378137.0;
      const cosLat = Math.cos(wingACartos[1].latitude) || 1;
      const wA = Math.max(2.0, Math.hypot((wingACartos[2].longitude - wingACartos[1].longitude) * R_EARTH * cosLat, (wingACartos[2].latitude - wingACartos[1].latitude) * R_EARTH));
      const pitch = (typeof building.roofPitch === 'number') ? building.roofPitch : 25;
      const ridgeH = roofHeight + (wA * 0.5) * Math.tan((pitch * Math.PI) / 180);
      if (ridgeH > roofZ + effClearance + 0.1) {
        const topPts = wingACartos.map(c => Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, (roofHeight + ridgeH) * 0.5));
        const projWing = projectTopPoints3DToRoofPlane(topPts, roof, effClearance);
        if (projWing) {
          segments.push({
            height: projWing.height,
            vertexHeights: projWing.vertexHeights,
            points2D: projWing.points2D,
            isBuilding: true,
            isParapet: true,
            buildingId: building.id
          });
        }
      }
    }
  }

  if (!rendersParapet || parH <= 0.05) return segments;

  // 2. Muros perimetrales del pretil/peto (anillo exterior vs anillo interior CCW idéntico a buildings.js)
  const R_EARTH = 6378137.0;
  const N = rawCartos.length;
  const innerCartos = [];
  for (let i = 0; i < N; i++) {
    const c0 = rawCartos[(i - 1 + N) % N], c1 = rawCartos[i], c2 = rawCartos[(i + 1) % N];
    const p0x = c0.longitude * R_EARTH * Math.cos(c0.latitude), p0y = c0.latitude * R_EARTH;
    const p1x = c1.longitude * R_EARTH * Math.cos(c1.latitude), p1y = c1.latitude * R_EARTH;
    const p2x = c2.longitude * R_EARTH * Math.cos(c2.latitude), p2y = c2.latitude * R_EARTH;
    const dx1 = p1x - p0x, dy1 = p1y - p0y; const len1 = Math.hypot(dx1, dy1) || 1;
    const nx1 = -dy1 / len1, ny1 = dx1 / len1;
    const dx2 = p2x - p1x, dy2 = p2y - p1y; const len2 = Math.hypot(dx2, dy2) || 1;
    const nx2 = -dy2 / len2, ny2 = dx2 / len2;
    let nx = nx1 + nx2, ny = ny1 + ny2; const nlen = Math.hypot(nx, ny);
    if (nlen > 1e-6) {
      nx /= nlen; ny /= nlen;
      let dot = nx * nx1 + ny * ny1;
      if (dot < 0.25) dot = 0.25;
      const disp = Math.min(parW / dot, parW * 4.0);
      const ox = p1x + nx * disp, oy = p1y + ny * disp;
      innerCartos.push({
        longitude: ox / (R_EARTH * Math.cos(c1.latitude)),
        latitude: oy / R_EARTH
      });
    } else {
      innerCartos.push({ longitude: c1.longitude, latitude: c1.latitude });
    }
  }

  for (let i = 0; i < N; i++) {
    const nextI = (i + 1) % N;
    const oA = rawCartos[i], oB = rawCartos[nextI];
    const iA = innerCartos[i], iB = innerCartos[nextI];
    const wallTopPts3D = [
      Cesium.Cartesian3.fromRadians(oA.longitude, oA.latitude, wallTopHeight),
      Cesium.Cartesian3.fromRadians(oB.longitude, oB.latitude, wallTopHeight),
      Cesium.Cartesian3.fromRadians(iB.longitude, iB.latitude, wallTopHeight),
      Cesium.Cartesian3.fromRadians(iA.longitude, iA.latitude, wallTopHeight)
    ];
    const projWall = projectTopPoints3DToRoofPlane(wallTopPts3D, roof, effClearance);
    if (projWall && projWall.points2D.length >= 3 && projWall.height > 0.05) {
      segments.push({
        height: projWall.height,
        vertexHeights: projWall.vertexHeights,
        points2D: projWall.points2D,
        isBuilding: true,
        isParapet: true,
        buildingId: building.id
      });
    }
  }

  return segments;
}

function _projectShadowPolygonsWithVertexHeights(basePoly, vertexHeights, fallbackH, sU, sV, maxShadowLen, startOffsetM, capLenM) {
  if (!Array.isArray(basePoly) || basePoly.length < 3) return null;
  const hasPerVtx = Array.isArray(vertexHeights) && vertexHeights.length === basePoly.length;
  const startPoly = (startOffsetM > 0)
    ? basePoly.map(p => ({ u: p.u + sU * startOffsetM, v: p.v + sV * startOffsetM }))
    : basePoly;
  let anyCast = false;
  const topPoly = basePoly.map((p, idx) => {
    const h = hasPerVtx ? Math.max(0, vertexHeights[idx] || 0) : Math.max(0, fallbackH || 0);
    const len = Math.min(h * maxShadowLen, capLenM);
    if (len > Math.max(0.02, startOffsetM)) {
      anyCast = true;
      return { u: p.u + sU * len, v: p.v + sV * len };
    }
    return startPoly[idx];
  });
  if (!anyCast) return null;

  if (basePoly.length <= 4 && typeof convexHull2D === 'function') {
    const unified = convexHull2D([...startPoly, ...topPoly]);
    return (unified && unified.length >= 3) ? [unified] : null;
  }
  const quads = [];
  if (typeof convexHull2D === 'function') {
    const topHull = convexHull2D(topPoly);
    if (topHull && topHull.length >= 3) quads.push(topHull);
  }
  for (let i = 0; i < basePoly.length; i++) {
    const next = (i + 1) % basePoly.length;
    const hA = hasPerVtx ? (vertexHeights[i] || 0) : (fallbackH || 0);
    const hB = hasPerVtx ? (vertexHeights[next] || 0) : (fallbackH || 0);
    if (hA > 0.02 || hB > 0.02) {
      quads.push([startPoly[i], startPoly[next], topPoly[next], topPoly[i]]);
    }
  }
  return quads.length > 0 ? quads : null;
}

function getBuildingShadowPolygons2DForRoof(building, roof, sU, sV, shadowLenPerM, poly) {
  const bldObs = getBuildingPolygon2DForRoof(building, roof, poly);
  const maxShadowLen = Math.min(shadowLenPerM || 0, 50.0);
  const SHADOW_OFFSET_START_M = 0.05;

  if (bldObs) {
    return _projectShadowPolygonsWithVertexHeights(
      bldObs.points2D, bldObs.vertexHeights, bldObs.height,
      sU, sV, maxShadowLen, SHADOW_OFFSET_START_M, 120.0
    );
  }

  // Si es el mismo edificio, proyectar sombras de los muros de su pretil/peto perimetral y alas elevadas
  const parapetSegs = getBuildingParapetObstacles2DForRoof(building, roof, poly);
  if (!parapetSegs || parapetSegs.length === 0) return null;

  const outQuads = [];
  for (let si = 0; si < parapetSegs.length; si++) {
    const seg = parapetSegs[si];
    const segQuads = _projectShadowPolygonsWithVertexHeights(
      seg.points2D, seg.vertexHeights, seg.height,
      sU, sV, maxShadowLen, 0, 45.0
    );
    if (segQuads && segQuads.length > 0) outQuads.push(...segQuads);
  }
  return outQuads.length > 0 ? outQuads : null;
}
if (typeof window !== 'undefined') {
  if (typeof getObstaclePolygon2DForRoof === 'function') window.getObstaclePolygon2DForRoof = getObstaclePolygon2DForRoof;
  window.projectTopPoints3DToRoofPlane = projectTopPoints3DToRoofPlane;
  window.getObstacleShadowPolygons2DForRoof = getObstacleShadowPolygons2DForRoof;
  window.getBuildingPolygon2DForRoof = getBuildingPolygon2DForRoof;
  window.getBuildingParapetObstacles2DForRoof = getBuildingParapetObstacles2DForRoof;
  window.getBuildingShadowPolygons2DForRoof = getBuildingShadowPolygons2DForRoof;
}

function getObstacleShadowPolygons2DForRoof(obs, roof, sU, sV, shadowLenPerM) {
  // Para aerogeneradores, la sombra sobre cubierta proviene del fuste/mástil cilíndrico esbelto
  const isTurbine = (obs.type === 'wind_turbine');
  let h = Math.max(obs.h || 1.2, 0.2);
  if (isTurbine) {
    const mastH = Math.max(obs.mastHeight || 6.0, 1.0);
    let roofZ = 0;
    if (roof && roof.carto && typeof roof.carto.height === 'number') {
      roofZ = roof.carto.height;
    } else if (roof && roof.center && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
      const c = Cesium.Cartographic.fromCartesian(roof.center);
      if (c) roofZ = c.height;
    }
    let turbineZ = 0;
    if (obs.positionCartographic && typeof obs.positionCartographic.altitudeM === 'number') {
      turbineZ = obs.positionCartographic.altitudeM;
    } else if (obs.cartesian && typeof Cesium !== 'undefined' && Cesium.Cartographic) {
      const c = Cesium.Cartographic.fromCartesian(obs.cartesian);
      if (c) turbineZ = c.height;
    }
    const tipZ = turbineZ + mastH;
    const effH = tipZ - roofZ;
    if (effH <= 0.2) return null; // La punta de la turbina no sobrepasa la cota del tejado
    h = effH;
  }
  const maxObstacleShadowLen = 45.0; // Límite físico para evitar proyecciones infinitas con sol rasante
  const shadowLen = Math.min(h * (shadowLenPerM || 0), maxObstacleShadowLen);
  
  // <i data-lucide=\"zap\" class=\"icon-sm\"></i> SEPARACIÓN DE SEGURIDAD (5 cm): Iniciar la sombra a 0.05m del obstáculo para erradicar artefactos y shadow acne
  const SHADOW_OFFSET_START_M = 0.05;
  if (shadowLen <= SHADOW_OFFSET_START_M) return null;

  const basePoly = getObstaclePolygon2DForRoof(obs, 0.0, roof);
  if (!basePoly || basePoly.length < 3) return null;

  // Inicio de la sombra desplazado 5 cm en la dirección del vector solar proyectado
  const deltaUStart = sU * SHADOW_OFFSET_START_M;
  const deltaVStart = sV * SHADOW_OFFSET_START_M;
  const startShadowPoly = basePoly.map(p => ({ u: p.u + deltaUStart, v: p.v + deltaVStart }));

  // Extremo de la sombra proyectada
  const deltaU = sU * shadowLen;
  const deltaV = sV * shadowLen;
  const topShadowPoly = basePoly.map(p => ({ u: p.u + deltaU, v: p.v + deltaV }));

  // Silueta unificada convexa: Elimina solapamientos internos, costuras dobles y artefactos de alpha blending
  const unifiedShadow = convexHull2D([...startShadowPoly, ...topShadowPoly]);
  if (!unifiedShadow || unifiedShadow.length < 3) return null;

  return [unifiedShadow];
}

function defaultPanelFilter(center, corners, dims, ctx) {
  const panelPoly = corners || [
    { u: center.u - dims.wid/2, v: center.v - dims.len/2 },
    { u: center.u + dims.wid/2, v: center.v - dims.len/2 },
    { u: center.u + dims.wid/2, v: center.v + dims.len/2 },
    { u: center.u - dims.wid/2, v: center.v + dims.len/2 }
  ];

  const obsSetback = typeof ctx.obsSetback === "number" ? ctx.obsSetback : 0.50;
  const roof = ctx.roof || null;
  let obstacleList = Array.isArray(ctx.obstacles) ? ctx.obstacles.slice() : ((typeof obstacles !== "undefined" && Array.isArray(obstacles)) ? obstacles.slice() : []);
  const turbines = (typeof windTurbines !== 'undefined' && Array.isArray(windTurbines))
    ? windTurbines
    : ((typeof window !== 'undefined' && Array.isArray(window.windTurbines)) ? window.windTurbines : []);

  if (turbines.length > 0) {
    turbines.forEach(t => {
      if (!t || (t.operationalState && t.operationalState.enabled === false)) return;
      const hubH = (t.supportStructure && t.supportStructure.hubHeightM) ? t.supportStructure.hubHeightM : 18;
      const rotorR = (t._catalog && t._catalog.rotorDiameterM) ? (t._catalog.rotorDiameterM / 2) : 3;
      let cartesian = null;
      if (t.cartesian) {
        cartesian = t.cartesian;
      } else if (t.positionCartographic && typeof Cesium !== 'undefined' && Cesium.Cartesian3) {
        try {
          cartesian = Cesium.Cartesian3.fromRadians(
            t.positionCartographic.longitudeRad,
            t.positionCartographic.latitudeRad,
            t.positionCartographic.altitudeM || 0
          );
        } catch (eC) {}
      }
      obstacleList.push({
        id: t.id,
        type: 'wind_turbine',
        name: t.name || 'Aerogenerador',
        mastHeight: hubH + rotorR,
        h: hubH + rotorR,
        w: 1.5,
        l: 1.5,
        cartesian: cartesian,
        positionCartographic: t.positionCartographic,
        isTurbine: true
      });
    });
  }

  // 1. Deteccion rigurosa de obstaculos y casetones 3D (excluir cualquier panel que colisione)
  for (const obs of obstacleList) {
    const obsPoly = getObstaclePolygon2DForRoof(obs, obsSetback, roof);
    if (!obsPoly || obsPoly.length < 3) continue;

    // A. Centro del panel dentro del perimetro del obstaculo
    if (center && isPointInPolygon2D(center, obsPoly)) {
      return { accept: false, isShaded: false };
    }
    // B. Algun vertice del panel dentro del perimetro del obstaculo
    for (const c of panelPoly) {
      if (isPointInPolygon2D(c, obsPoly)) {
        return { accept: false, isShaded: false };
      }
    }
    // C. Interseccion o solape entre el panel y el perimetro del obstaculo
    if (polygonsIntersect2D(panelPoly, obsPoly)) {
      return { accept: false, isShaded: false };
    }
    // D. Detección de contención bidireccional: si el obstáculo está dentro del panel FV
    for (const oc of obsPoly) {
      if (isPointInPolygon2D(oc, panelPoly)) {
        return { accept: false, isShaded: false };
      }
    }
  }

  // 2. Analisis de sombras 3D (CTE DB-HE5)
  let isShaded = false;
  for (const obs of obstacleList) {
    const shadowQuads = getObstacleShadowPolygons2DForRoof(obs, roof, ctx.sU || 0, ctx.sV || 0, ctx.shadowLenPerM || 0);
    if (shadowQuads) {
      for (const quad of shadowQuads) {
        if (polygonsIntersect2D(panelPoly, quad)) {
          isShaded = true;
          break;
        }
      }
      if (isShaded) break;
    }
  }

  if (isShaded && ctx.shadingStrategy === "exclude") {
    return { accept: false, isShaded: true };
  }

  return { accept: true, isShaded: isShaded };
}

/**
 * Discretiza un cuadrilátero 2D de panel en 3 sub-cadenas (sub-strings S1, S2, S3)
 * representativas de las 3 ramas de diodos de bypass de un módulo comercial estándar / half-cut.
 * @param {Array<{u:number,v:number}>} quad 4 vértices del módulo
 * @returns {Array<Array<{u:number,v:number}>>} 3 sub-polígonos
 */
function dividePanelIntoSubstrings2D(quad) {
  if (!quad || quad.length !== 4) return quad ? [quad] : [];
  const p0 = quad[0], p1 = quad[1], p2 = quad[2], p3 = quad[3];
  const d01 = Math.hypot(p1.u - p0.u, p1.v - p0.v);
  const d12 = Math.hypot(p2.u - p1.u, p2.v - p1.v);

  const lerp = (a, b, t) => ({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });

  if (d12 >= d01) {
    const a0 = p0, b0 = p3;
    const a1 = lerp(p0, p1, 1 / 3), b1 = lerp(p3, p2, 1 / 3);
    const a2 = lerp(p0, p1, 2 / 3), b2 = lerp(p3, p2, 2 / 3);
    const a3 = p1, b3 = p2;
    return [
      [a0, a1, b1, b0],
      [a1, a2, b2, b1],
      [a2, a3, b3, b2]
    ];
  } else {
    const a0 = p0, b0 = p1;
    const a1 = lerp(p0, p3, 1 / 3), b1 = lerp(p1, p2, 1 / 3);
    const a2 = lerp(p0, p3, 2 / 3), b2 = lerp(p1, p2, 2 / 3);
    const a3 = p3, b3 = p2;
    return [
      [a0, b0, b1, a1],
      [a1, b1, b2, a2],
      [a2, b2, b3, a3]
    ];
  }
}

/**
 * Precalcula la caja delimitadora AABB 2D (uMin, uMax, vMin, vMax) directamente sobre el cuadrilátero/polígono.
 * @param {Array<{u:number,v:number}>} quad
 * @returns {Array<{u:number,v:number}>}
 */
function precalcQuadAABB(quad) {
  if (!quad || quad.length === 0) return quad;
  let qUMin = Infinity, qUMax = -Infinity, qVMin = Infinity, qVMax = -Infinity;
  for (let qi = 0; qi < quad.length; qi++) {
    const qpt = quad[qi];
    if (qpt.u < qUMin) qUMin = qpt.u;
    if (qpt.u > qUMax) qUMax = qpt.u;
    if (qpt.v < qVMin) qVMin = qpt.v;
    if (qpt.v > qVMax) qVMax = qpt.v;
  }
  quad.uMin = qUMin;
  quad.uMax = qUMax;
  quad.vMin = qVMin;
  quad.vMax = qVMax;
  return quad;
}

/**
 * Reconstruye la base ortonormal (transform, invTransform, uVec, vVec, normal, poly2D, rangeU/V, coplanar)
 * de poly.roofInfo sin sobrescribir sus paneles. Compartido por solar-heatmap.js y project-storage.js.
 * @param {Object} poly
 * @param {boolean} [forceRecompute=false]
 * @returns {Object|null}
 */
function rehydratePolylineRoofInfo(poly, forceRecompute) {
  if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) return poly ? poly.roofInfo : null;
  if (!poly.roofInfo) poly.roofInfo = {};
  const ri = poly.roofInfo;
  if (!forceRecompute) {
    const hasGeo = !!(ri.invTransform && ri.transform && ri.uVec && ri.vVec && ri.normal && ri.center && Array.isArray(ri.poly2D) && ri.poly2D.length >= 3);
    if (hasGeo) {
      if (typeof ri.coplanar !== 'boolean') {
        const st = String(poly.structureType || ri.structureType || '').toLowerCase();
        const estT = String((poly.estructura && poly.estructura.tipo) || (ri.estructura && ri.estructura.tipo) || '').toLowerCase();
        ri.coplanar = st.includes('coplanar') || estT === 'coplanar' || ((ri.tiltDeg || 0) >= 8 && (!poly.modTilt || poly.modTilt === 'auto' || poly.modTilt === 'coplanar'));
      }
      return ri;
    }
  }
  if (typeof polygonAnalysis !== 'function' || typeof Cesium === 'undefined' || !Cesium.Matrix4 || !Cesium.Cartesian3) {
    return ri;
  }
  const pa = polygonAnalysis(poly.points);
  if (!pa) return ri;
  let uVec = pa.uVec, vVec = pa.vVec, normal = pa.normal, poly2D = pa.poly2D;
  const wpPlane = (typeof WP !== 'undefined' && WP && Array.isArray(WP.planes) && typeof poly.planeIdx === 'number' && poly.planeIdx >= 0)
    ? WP.planes[poly.planeIdx] : null;
  if (wpPlane && wpPlane.uVec && wpPlane.vVec && wpPlane.normal && pa.invTransform) {
    const uLoc = Cesium.Matrix4.multiplyByPointAsVector(pa.invTransform, wpPlane.uVec, new Cesium.Cartesian3());
    const vLoc = Cesium.Matrix4.multiplyByPointAsVector(pa.invTransform, wpPlane.vVec, new Cesium.Cartesian3());
    const nLoc = Cesium.Matrix4.multiplyByPointAsVector(pa.invTransform, wpPlane.normal, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(uLoc) > 0.01 && Cesium.Cartesian3.magnitude(vLoc) > 0.01) {
      uVec = Cesium.Cartesian3.normalize(uLoc, new Cesium.Cartesian3());
      vVec = Cesium.Cartesian3.normalize(vLoc, new Cesium.Cartesian3());
      normal = Cesium.Cartesian3.normalize(nLoc, new Cesium.Cartesian3());
      if (normal.z < 0) Cesium.Cartesian3.negate(normal, normal);
      poly2D = pa.localPoints.map(pt => ({
        u: Cesium.Cartesian3.dot(pt, uVec),
        v: Cesium.Cartesian3.dot(pt, vVec)
      }));
    }
  }
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  poly2D.forEach(pt => {
    if (pt.u < minU) minU = pt.u;
    if (pt.u > maxU) maxU = pt.u;
    if (pt.v < minV) minV = pt.v;
    if (pt.v > maxV) maxV = pt.v;
  });
  ri.center = pa.center;
  ri.origin = pa.center;
  ri.carto = pa.carto;
  ri.latDeg = pa.latDeg;
  ri.lonDeg = pa.lonDeg;
  ri.transform = pa.transform;
  ri.invTransform = pa.invTransform;
  ri.localPoints = pa.localPoints;
  ri.uVec = uVec;
  ri.vVec = vVec;
  ri.normal = normal;
  ri.poly2D = poly2D;
  ri.minU = minU; ri.maxU = maxU; ri.minV = minV; ri.maxV = maxV;
  ri.rangeU = maxU - minU; ri.rangeV = maxV - minV;
  ri.tiltRad = pa.tiltRad;
  ri.tiltDeg = pa.tiltDeg;
  ri.azimuthDeg = pa.azimuthDeg;
  ri.azimuthN = pa.azimuthN;
  ri.area3D = pa.area3D;
  ri.structureType = poly.structureType || ri.structureType || 'coplanar_teja';
  ri.estructura = poly.estructura || ri.estructura || null;
  if (typeof ri.coplanar !== 'boolean') {
    const st = String(ri.structureType || '').toLowerCase();
    const estT = String((ri.estructura && ri.estructura.tipo) || '').toLowerCase();
    ri.coplanar = st.includes('coplanar') || estT === 'coplanar' || (pa.tiltDeg >= 8 && (!poly.modTilt || poly.modTilt === 'auto' || poly.modTilt === 'coplanar'));
  }
  poly.roofInfo = ri;
  return ri;
}

(function(root) {
  if (!root) return;
  root.isPointInPolygon2D = isPointInPolygon2D;
  root.segmentsIntersect2D = segmentsIntersect2D;
  root.polygonsIntersect2D = polygonsIntersect2D;
  root.convexHull2D = convexHull2D;
  root.projectTopPoints3DToRoofPlane = projectTopPoints3DToRoofPlane;
  root.getBuildingPolygon2DForRoof = getBuildingPolygon2DForRoof;
  root.getBuildingParapetObstacles2DForRoof = getBuildingParapetObstacles2DForRoof;
  root.getBuildingShadowPolygons2DForRoof = getBuildingShadowPolygons2DForRoof;
  root.getObstacleShadowPolygons2DForRoof = getObstacleShadowPolygons2DForRoof;
  if (typeof getObstaclePolygon2DForRoof === 'function') root.getObstaclePolygon2DForRoof = getObstaclePolygon2DForRoof;
  root.defaultPanelFilter = defaultPanelFilter;
  root.dividePanelIntoSubstrings2D = dividePanelIntoSubstrings2D;
  root.precalcQuadAABB = precalcQuadAABB;
  root.rehydratePolylineRoofInfo = rehydratePolylineRoofInfo;
  if (typeof checkPanelObstacles !== 'undefined') root.checkPanelObstacles = checkPanelObstacles;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this)));
