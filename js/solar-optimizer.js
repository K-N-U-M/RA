/**
 * ============================================================================
 * MOTOR DE OPTIMIZACIÓN MULTIVARIABLE SOLAR Y EMPAQUETAMIENTO HÍBRIDO (RA)
 * js/solar-optimizer.js — v1.0 (2026)
 * ============================================================================
 * Capacidades:
 * 1. Empaquetamiento Mixto Híbrido (Vertical + Horizontal en el mismo faldón)
 *    con algoritmo Greedy Residual Fill y detección de colisión 2D (SAT/OBB).
 * 2. Optimizador Automático Multivariable de Producción Anual (kWh/año):
 *    Sondeo instantáneo de combinaciones (Inclinación × Azimut × Orientación)
 *    calculando paso inter-filas CTE DB-HE5, kWp, rendimiento unitario y kWh anuales.
 * 3. Modal de Benchmarking interactivo con podio visual y aplicación en 1 clic.
 */

(function(global) {
  'use strict';

  const RASolarOptimizer = {
    version: '1.0.0',

    // ── 1. UTILIDADES GEOMÉTRICAS 2D PARA COLISIONES Y CONTENCIÓN ───────────

    /**
     * Comprueba si dos rectángulos orientados 2D se intersecan con margen de separación (minGap).
     * Utiliza el Teorema de Ejes Separadores (SAT).
     */
    doRectanglesOverlap2D(cornersA, cornersB, minGap = 0.02) {
      if (!cornersA || cornersA.length < 4 || !cornersB || cornersB.length < 4) return false;

      // AABB Broadphase rápido para descartar el 90% de los casos
      let minU_A = Infinity, maxU_A = -Infinity, minV_A = Infinity, maxV_A = -Infinity;
      for (let i = 0; i < 4; i++) {
        const u = cornersA[i].u, v = cornersA[i].v;
        if (u < minU_A) minU_A = u;
        if (u > maxU_A) maxU_A = u;
        if (v < minV_A) minV_A = v;
        if (v > maxV_A) maxV_A = v;
      }

      let minU_B = Infinity, maxU_B = -Infinity, minV_B = Infinity, maxV_B = -Infinity;
      for (let i = 0; i < 4; i++) {
        const u = cornersB[i].u, v = cornersB[i].v;
        if (u < minU_B) minU_B = u;
        if (u > maxU_B) maxU_B = u;
        if (v < minV_B) minV_B = v;
        if (v > maxV_B) maxV_B = v;
      }

      if (maxU_A + minGap < minU_B || maxU_B + minGap < minU_A ||
          maxV_A + minGap < minV_B || maxV_B + minGap < minV_A) {
        return false;
      }

      // SAT Narrowphase: probar los ejes normales de ambos rectángulos
      const polygons = [cornersA, cornersB];
      for (let p = 0; p < 2; p++) {
        const poly = polygons[p];
        for (let i = 0; i < 4; i++) {
          const next = (i + 1) % 4;
          const edgeU = poly[next].u - poly[i].u;
          const edgeV = poly[next].v - poly[i].v;
          // Normal perpendicular (-edgeV, edgeU)
          const axisU = -edgeV;
          const axisV = edgeU;
          const len = Math.hypot(axisU, axisV);
          if (len < 1e-9) continue;
          const nx = axisU / len;
          const ny = axisV / len;

          // Proyección de cornersA sobre el eje
          let minA = Infinity, maxA = -Infinity;
          for (let j = 0; j < 4; j++) {
            const proj = cornersA[j].u * nx + cornersA[j].v * ny;
            if (proj < minA) minA = proj;
            if (proj > maxA) maxA = proj;
          }

          // Proyección de cornersB sobre el eje
          let minB = Infinity, maxB = -Infinity;
          for (let j = 0; j < 4; j++) {
            const proj = cornersB[j].u * nx + cornersB[j].v * ny;
            if (proj < minB) minB = proj;
            if (proj > maxB) maxB = proj;
          }

          // Si hay separación en esta proyección (incluyendo minGap), no hay colisión
          if (maxA + minGap < minB || maxB + minGap < minA) {
            return false;
          }
        }
      }

      return true; // Hay colisión o solapamiento
    },

    // ── 2. EMPAQUETAMIENTO RESIDUAL HÍBRIDO (VERTICAL + HORIZONTAL) ─────────

    /**
     * Genera un layout híbrido que combina la rejilla base principal con una pasada
     * voraz de relleno en orientación perpendicular en los huecos libres.
     */
    generateHybridLayout(roof, module, cfg, existingLayouts) {
      if (!roof || !roof.poly2D || roof.poly2D.length < 3 || !module) return null;
      if (!Array.isArray(existingLayouts) || existingLayouts.length === 0) return null;

      // 1. Tomar como base el mejor layout homogéneo (el que más paneles colocó)
      const sorted = [...existingLayouts].sort((a, b) => (b.moduleCount || 0) - (a.moduleCount || 0));
      const baseLayout = sorted[0];
      if (!baseLayout || !baseLayout.centers || baseLayout.centers.length === 0) return null;

      // ⚠️ REGLA FÍSICA INQUEBRANTABLE (CTE DB-HE5):
      // El empaquetamiento híbrido mixto (V+H) SOLO es físicamente admisible en cubiertas COPLANARES
      // (sin elevación relativa inter-filas, deltaTilt = 0).
      // En estructuras triangulares o balasto (deltaTilt >= 1), empaquetar paneles en orientación
      // perpendicular dentro del pasillo de sombra provoca un autosombreado severo e inaceptable.
      if (baseLayout.deltaTilt && baseLayout.deltaTilt >= 1.0 && !baseLayout.coplanar) {
        return null;
      }

      const baseOrient = baseLayout.orientation || 'portrait';
      const residualOrient = (baseOrient === 'portrait') ? 'landscape' : 'portrait';

      const poly = roof.poly2D;
      const setback = (typeof cfg.setback === 'number') ? cfg.setback : 0.35;
      const gap = (typeof cfg.gap === 'number') ? cfg.gap : 0.02;
      const safety = (typeof cfg.safetyMarginM === 'number') ? cfg.safetyMarginM : 0.20;

      const moduleLength = module.lengthM || 2.20;
      const moduleWidth = module.widthM || 1.13;

      // Dimensiones según orientación residual
      const resDims = residualOrient === 'landscape'
        ? { len: moduleWidth, wid: moduleLength }
        : { len: moduleLength, wid: moduleWidth };

      const resModLen = resDims.len;
      const resModWid = resDims.wid;
      const deltaTilt = baseLayout.deltaTilt || 0;
      const deltaTiltRad = (deltaTilt * Math.PI) / 180.0;

      const resHalfA = (resModLen / 2) * Math.cos(deltaTiltRad);
      const resHalfB = (resModWid / 2);
      const footprintA = 2 * resHalfA;

      // Paso inter-filas para la orientación residual
      const resRoofAzN = (typeof roof.azimuthDeg === 'number') ? roof.azimuthDeg : 180;
      const resModAzN = 180 + (Number(baseLayout.moduleAzimuthSur) || 0);
      const resSignedSlope = (roof.slopeDeg || 0) * Math.cos(((resModAzN - resRoofAzN) * Math.PI) / 180);
      let resRowPitch = baseLayout.coplanar
        ? (footprintA + gap)
        : (typeof global.calculatePVsystRowPitch === 'function'
            ? global.calculatePVsystRowPitch(resModLen, deltaTilt, resSignedSlope, baseLayout.moduleAzimuthSur, roof.latDeg, 0.04)
            : (footprintA + 1.20));

      const resColPitch = resModWid + gap;

      const frame = baseLayout.frame || {};
      // Componentes 0 son válidas: no usar `||` como fallback (corrompía ejes alineados con u/v)
      const _hasA = (typeof frame.Lu === 'number' && typeof frame.Lv === 'number' && Math.hypot(frame.Lu, frame.Lv) > 1e-6);
      const _hasB = (typeof frame.Wu === 'number' && typeof frame.Wv === 'number' && Math.hypot(frame.Wu, frame.Wv) > 1e-6);
      const AuvN = _hasA ? { x: frame.Lu, y: frame.Lv } : { x: 1, y: 0 };
      const BuvN = _hasB ? { x: frame.Wu, y: frame.Wv } : { x: 0, y: 1 };

      // Bounding box en espacio (A, B)
      const aMin = Math.min(...poly.map(p => p.u * AuvN.x + p.v * AuvN.y));
      const aMax = Math.max(...poly.map(p => p.u * AuvN.x + p.v * AuvN.y));
      const bMin = Math.min(...poly.map(p => p.u * BuvN.x + p.v * BuvN.y));
      const bMax = Math.max(...poly.map(p => p.u * BuvN.x + p.v * BuvN.y));

      // Lista de paneles ya colocados (con sus 4 esquinas 2D)
      const placedPanels = [];
      for (const c of baseLayout.centers) {
        placedPanels.push({
          corners: c.corners,
          u: c.u,
          v: c.v,
          orient: baseOrient
        });
      }

      // Función de contención 2D estricta
      const fnContained = (typeof global.isPanelFullyContainedInPolygon2D === 'function')
        ? global.isPanelFullyContainedInPolygon2D
        : function() { return true; };


      // Muestreo con desfases de fase para explorar intersticios y seleccionar la mejor combinación
      const phaseShifts = [
        [0.0, 0.0],
        [0.5, 0.0],
        [0.0, 0.5],
        [0.5, 0.5]
      ];

      // Probar cada fase de inicio para evitar bloqueo voraz temprano y maximizar el empaquetamiento
      let bestResidualSet = [];

      for (const [initPoA, initPoB] of phaseShifts) {
        const currentPlaced = [...placedPanels];
        const currentResiduals = [];

        // Evaluar las fases empezando por la fase seleccionada
        const orderedPhases = [[initPoA, initPoB], ...phaseShifts.filter(([a, b]) => a !== initPoA || b !== initPoB)];

        for (const [poA, poB] of orderedPhases) {
          const startA = aMin + setback + resHalfA + poA * resRowPitch;
          const startB = bMin + setback + resHalfB + poB * resColPitch;

          for (let a = startA; a <= aMax - setback - resHalfA; a += resRowPitch) {
            for (let b = startB; b <= bMax - setback - resHalfB; b += resColPitch) {
              const cu = a * AuvN.x + b * BuvN.x;
              const cv = a * AuvN.y + b * BuvN.y;

              const candCorners = [];
              for (const [sx, sy] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
                candCorners.push({
                  u: cu + (sx * resHalfA) * AuvN.x + (sy * resHalfB) * BuvN.x,
                  v: cv + (sx * resHalfA) * AuvN.y + (sy * resHalfB) * BuvN.y
                });
              }

              // 1. Contención completa en faldón
              if (!fnContained(candCorners, poly, setback)) continue;

              // 2. Filtro de obstáculos si existe
              if (cfg.panelFilter) {
                const filt = cfg.panelFilter({ u: cu, v: cv }, candCorners, resDims, cfg.filterCtx || {});
                if (!filt.accept) continue;
              }

              // 3. Comprobar colisión contra TODOS los paneles ya colocados (base + residuales previos)
              let collides = false;
              for (let i = 0; i < currentPlaced.length; i++) {
                if (RASolarOptimizer.doRectanglesOverlap2D(candCorners, currentPlaced[i].corners, gap)) {
                  collides = true;
                  break;
                }
              }

              if (!collides) {
                const newPanel = {
                  a: a,
                  b: b,
                  u: cu,
                  v: cv,
                  corners: candCorners,
                  orient: residualOrient,
                  isHybridResidual: true
                };
                currentResiduals.push(newPanel);
                currentPlaced.push(newPanel);
              }
            }
          }
        }

        if (currentResiduals.length > bestResidualSet.length) {
          bestResidualSet = currentResiduals;
        }
      }

      // Si no cupo ningún panel residual adicional, el híbrido no aporta ventaja
      if (bestResidualSet.length === 0) return null;
      const residualCenters = bestResidualSet;

      const allCenters = [...baseLayout.centers.map(c => Object.assign({}, c, { orient: baseOrient })), ...residualCenters];

      return {
        orientation: 'hybrid',
        isHybrid: true,
        baseOrientation: baseOrient,
        residualOrientation: residualOrient,
        moduleCount: allCenters.length,
        baseModuleCount: baseLayout.centers.length,
        residualModuleCount: residualCenters.length,
        installedPowerWp: allCenters.length * (module.powerWp || 450),
        moduleLengthM: baseLayout.moduleLengthM,
        moduleWidthM: baseLayout.moduleWidthM,
        moduleTiltDeg: baseLayout.moduleTiltDeg,
        moduleAzimuthSur: baseLayout.moduleAzimuthSur,
        moduleAzimuthN: baseLayout.moduleAzimuthN,
        deltaTilt: baseLayout.deltaTilt,
        coplanar: baseLayout.coplanar,
        isEastWest: baseLayout.isEastWest,
        rowPitch: baseLayout.rowPitch,
        autoRowPitch: baseLayout.autoRowPitch || baseLayout.rowPitch,
        autoClearSpacingM: (typeof baseLayout.autoClearSpacingM === 'number') ? baseLayout.autoClearSpacingM : baseLayout.gapBetweenRowsM,
        colPitch: baseLayout.colPitch,
        footprintA: baseLayout.footprintA,
        gapBetweenRowsM: baseLayout.gapBetweenRowsM,
        centers: allCenters,
        frame: baseLayout.frame,
        hybridBreakdown: {
          portrait: baseOrient === 'portrait' ? baseLayout.centers.length : residualCenters.length,
          landscape: baseOrient === 'landscape' ? baseLayout.centers.length : residualCenters.length
        }
      };
    },

    // ── 3. OPTIMIZADOR MULTIVARIABLE (BENCHMARK DE COMBINACIONES) ───────────

    /**
     * Evalúa una matriz completa de escenarios para un faldón y clasifica las mejores
     * combinaciones según producción neta anual (kWh/año), potencia (kWp) y rendimiento.
     */
    benchmarkFaldon(polyIdx) {
      if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) {
        if (typeof showToast === 'function') showToast('AVISO', 'Selecciona primero un faldón cerrado.', 'warning', 3000);
        return null;
      }

      const poly = WP.polylines[polyIdx];
      const fnInfo = (typeof computeSinglePolylineRoofInfo === 'function')
        ? computeSinglePolylineRoofInfo
        : (typeof window !== 'undefined' && typeof window.computeSinglePolylineRoofInfo === 'function' ? window.computeSinglePolylineRoofInfo : null);

      if (!fnInfo) {
        console.warn('[SolarOptimizer] computeSinglePolylineRoofInfo no disponible.');
        return null;
      }

      const lat = (typeof solarProjectConfig !== 'undefined' && solarProjectConfig.latitude) ? solarProjectConfig.latitude : 40.41;
      const lon = (typeof solarProjectConfig !== 'undefined' && solarProjectConfig.longitude) ? solarProjectConfig.longitude : -3.70;

      // Inclinación óptima latitudinal teórica
      const optimalTilt = Math.min(35, Math.max(15, Math.round(3.7 + 0.69 * Math.abs(lat))));

      // Detectar ángulo y acimut actual del diseñador + pendiente real de la cubierta
      const roofSlopeDeg = (poly && poly.roofInfo && typeof poly.roofInfo.tiltDeg === 'number')
        ? poly.roofInfo.tiltDeg
        : (Number(poly.slopeDeg) || 0);
      const isFlatRoof = (roofSlopeDeg < 5.0);
      const rawUserTilt = (typeof poly.modTilt === 'number' && !isNaN(poly.modTilt))
        ? poly.modTilt
        : ((poly && poly.roofInfo && typeof poly.roofInfo.moduleTiltDeg === 'number') ? poly.roofInfo.moduleTiltDeg : 5);
      const userTilt = Math.max(0, Math.min(60, Math.round(rawUserTilt)));
      const userAz = (typeof poly.modAzimuth === 'number' && !isNaN(poly.modAzimuth)) ? Math.round(poly.modAzimuth) : 180;

      const fState = RASolarOptimizer._getFilterState();
      const filterMode = fState.mode || 'all';
      const excludeCoplanar = (fState.excludeCoplanarOnFlat !== false);
      const lockAzimuth = !!fState.lockAzimuth;
      const maxTilt = Math.max(5, Math.min(45, Number(fState.maxTilt) || 35));
      const allowedStructs = fState.structures || { coplanar: true, ballast: true, triangles: true, east_west: true, pergola: false };
      const modulesMode = fState.modulesMode || 'top_catalog';
      const studyGoal = fState.goal || 'energy';

      // 1. Selección de módulos candidatos del catálogo (deduplicados por tamaño físico l × w)
      const candidateModules = RASolarOptimizer._selectCandidateModules(poly, modulesMode);

      // 2. Matriz combinatoria de orientaciones (acimut) × estructuras × inclinaciones
      const azCandidates = lockAzimuth
        ? [{ az: userAz, tag: 'Az ' + userAz + '°' }]
        : [
            { az: 180, tag: 'Sur 180°' },
            { az: 135, tag: 'SE 135°' },
            { az: 225, tag: 'SO 225°' }
          ];

      let scenariosToTest = [];
      const _pushTilt = (list, id, title, tilt, numTilt, azimuth, structureType, structLabel, structCostPerMod) => {
        if (typeof numTilt === 'number' && numTilt > maxTilt && id !== 'coplanar' && id !== 'pergola_coplanar') return;
        list.push({ id, title, tilt, numTilt, azimuth, structureType, structLabel, structCostPerMod });
      };

      if (filterMode === 'custom_tilt' && userTilt > 0) {
        azCandidates.forEach(a => {
          if (allowedStructs.triangles) {
            _pushTilt(scenariosToTest, 'user_tri_' + a.az, 'Triángulos ' + userTilt + '° ' + a.tag, userTilt, userTilt, a.az, 'triangles_custom', 'Triángulos', 75);
          }
          if (allowedStructs.ballast) {
            _pushTilt(scenariosToTest, 'user_bal_' + a.az, 'Lastre/Bloques ' + userTilt + '° ' + a.tag, userTilt, userTilt, a.az, 'ballast_blocks', 'Lastre', 55);
          }
        });
        if (!lockAzimuth && allowedStructs.east_west && userTilt >= 5 && userTilt <= 20) {
          _pushTilt(scenariosToTest, 'user_ew', 'Este-Oeste V-Dome ' + userTilt + '°', userTilt, userTilt, 'east_west', 'triangles_15_ew', 'V-Dome E-O', 65);
        }
        if (allowedStructs.pergola) {
          _pushTilt(scenariosToTest, 'user_pergola', 'Pérgola elevada ' + userTilt + '°', userTilt, userTilt, lockAzimuth ? userAz : 180, 'pergola', 'Pérgola', 195);
          if (!lockAzimuth && allowedStructs.east_west) {
            _pushTilt(scenariosToTest, 'user_pergola_ew', 'Pérgola + Este-Oeste 15°', 15, 15, 'east_west', 'pergola_ew', 'Pérgola E-O', 220);
          }
        }
      } else {
        // Coplanar
        if (allowedStructs.coplanar && !(excludeCoplanar && isFlatRoof)) {
          _pushTilt(scenariosToTest, 'coplanar', 'Coplanar Integrado', 'coplanar', 0, 'auto', 'coplanar', 'Coplanar', 35);
        }

        // Lastre / Bloques baja inclinación
        if (allowedStructs.ballast) {
          const balTilts = [5, 10, 15].filter(t => t <= maxTilt);
          balTilts.forEach(t => {
            azCandidates.forEach(a => {
              _pushTilt(scenariosToTest, 'bal_' + t + '_' + a.az, 'Lastre ' + t + '° ' + a.tag, t, t, a.az, 'ballast_blocks', 'Lastre', 55);
            });
          });
        }

        // Triángulos estándar / óptimos
        if (allowedStructs.triangles) {
          const triTilts = Array.from(new Set([10, 15, 20, 30, optimalTilt])).filter(t => t <= maxTilt).sort((a, b) => a - b);
          triTilts.forEach(t => {
            azCandidates.forEach(a => {
              // Limitar inclinaciones intermedias a Sur salvo que el acimut esté fijado
              if (!lockAzimuth && a.az !== 180 && (t !== 15 && t !== optimalTilt)) return;
              const sType = (t === 30) ? 'triangles_30' : 'triangles_custom';
              _pushTilt(scenariosToTest, 'tri_' + t + '_' + a.az, 'Triángulos ' + t + '° ' + a.tag, t, t, a.az, sType, 'Triángulos', 75);
            });
          });
        }

        // Este-Oeste V-Dome
        if (allowedStructs.east_west && !lockAzimuth) {
          [10, 15].filter(t => t <= maxTilt).forEach(t => {
            _pushTilt(scenariosToTest, 'ew_' + t, 'Este-Oeste V-Dome ' + t + '°', t, t, 'east_west', 'triangles_15_ew', 'V-Dome E-O', 65);
          });
        }

        // Pérgola y Pérgola + Este-Oeste
        if (allowedStructs.pergola) {
          _pushTilt(scenariosToTest, 'pergola_coplanar', 'Pérgola Marquesina 5°', 5, 5, lockAzimuth ? userAz : 180, 'pergola', 'Pérgola', 195);
          if (!lockAzimuth && allowedStructs.east_west) {
            _pushTilt(scenariosToTest, 'pergola_ew_15', 'Pérgola + Este-Oeste 15°', 15, 15, 'east_west', 'pergola_ew', 'Pérgola E-O', 220);
          }
        }
      }

      // Respaldo si el usuario desmarcó todas las estructuras
      if (scenariosToTest.length === 0) {
        scenariosToTest.push({
          id: 'fallback_tri_15',
          title: 'Triángulos 15° Sur 180°',
          tilt: 15,
          numTilt: 15,
          azimuth: 180,
          structureType: 'triangles_custom',
          structLabel: 'Triángulos',
          structCostPerMod: 75
        });
      }

      // Respetar explícitamente margen de seguridad y pasillo activo del faldón
      const setbackInpEl = (typeof document !== 'undefined') ? document.getElementById('cfg-obstacle-setback') : null;
      const effSetback = (typeof poly.setback === 'number' && !isNaN(poly.setback))
        ? poly.setback
        : (setbackInpEl ? (parseFloat(setbackInpEl.value) || 0.50) : 0.50);
      const effWalkwayM = (Number(poly.walkwayWidth) >= 0.5 && Number(poly.walkwayInterval) > 0)
        ? Number(poly.walkwayWidth)
        : 0;

      // Radiación base anual adaptada a la localización geográfica (kWh/kWp) con transposición POA estimada
      const baseModWp = (candidateModules[0] && candidateModules[0].wp) || 450;
      let baseSolarResource = 1520;
      const optLat = (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.lat) || (poly && poly.roofInfo && poly.roofInfo.lat) || lat;
      const optLng = (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.lng) || (poly && poly.roofInfo && poly.roofInfo.lng) || lon;
      const fnPhysical = (typeof runPhysicalModel === 'function')
        ? runPhysicalModel
        : ((typeof window !== 'undefined' && typeof window.runPhysicalModel === 'function') ? window.runPhysicalModel : null);
      if (fnPhysical) {
        try {
          const refPhys = fnPhysical(1.0, optLat, optLng, optimalTilt, 180, { potencia: baseModWp, pAcNominalW: 0 });
          if (refPhys && Number.isFinite(refPhys.annualKWh) && refPhys.annualKWh > 400) {
            baseSolarResource = Math.round(refPhys.annualKWh);
          }
        } catch (_) {}
      } else if (typeof getRobustMonthlyGHI === 'function') {
        const mDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        const midDoys = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
        const radMod = (typeof window !== 'undefined' && window.RA && window.RA.Radiation) ? window.RA.Radiation : null;
        let sumPoaKwh = 0;
        let sumGhiKwh = 0;
        for (let m = 0; m < 12; m++) {
          const dailyGhiWh = getRobustMonthlyGHI(optLat, optLng, m);
          const monthGhiKwh = (dailyGhiWh * mDays[m]) / 1000;
          sumGhiKwh += monthGhiKwh;
          if (radMod && typeof radMod.poa === 'function' && typeof radMod.computeSolarPosition === 'function') {
            let dGhi = 0, dPoa = 0;
            for (let h = 8; h <= 16; h += 2) {
              const sp = radMod.computeSolarPosition(optLat, optLng, midDoys[m], h, false);
              if (sp && sp.elevDeg > 5) {
                const ghiH = Math.max(0, (dailyGhiWh / 6.0) * Math.sin(sp.elevDeg * Math.PI / 180));
                const poaRes = radMod.poa(ghiH, optLat, optimalTilt, 0, sp.elevDeg, sp.azDegFromSouth, 0.20, midDoys[m]);
                dGhi += ghiH;
                dPoa += (poaRes && typeof poaRes.G_poa_raw === 'number') ? poaRes.G_poa_raw : (poaRes ? poaRes.G_poa : ghiH);
              }
            }
            const ratio = dGhi > 0 ? Math.max(0.85, Math.min(1.35, dPoa / dGhi)) : 1.12;
            sumPoaKwh += monthGhiKwh * ratio;
          } else {
            const poaGainEst = 1.0 + 0.14 * Math.sin((optimalTilt * Math.PI) / 180);
            sumPoaKwh += monthGhiKwh * poaGainEst;
          }
        }
        const prEst = (typeof window !== 'undefined' && typeof window.raCalculateSystemPR === 'function')
          ? window.raCalculateSystemPR(0.925).prTotal
          : 0.82;
        if (sumGhiKwh > 800) baseSolarResource = Math.round(sumPoaKwh * prEst);
      }

      // ── PASADA 1: BARRIDO GEOMÉTRICO (módulo × estructura × inclinación × azimut × disposición)
      const pass1Candidates = [];
      for (const mod of candidateModules) {
        for (const sc of scenariosToTest) {
          const allowedOrientations = (sc.id === 'coplanar' || sc.id === 'pergola_coplanar')
            ? ['portrait', 'landscape', 'hybrid']
            : ['portrait', 'landscape'];

          for (const orient of allowedOrientations) {
            try {
              const testPolyOpts = Object.assign({}, poly, {
                moduleId: mod.id || poly.moduleId,
                modTilt: sc.tilt,
                modAzimuth: sc.azimuth,
                orientationPref: orient,
                structureType: sc.structureType,
                setback: effSetback,
                estructura: Object.assign({}, poly.estructura || {}, {
                  tipo: (sc.structureType === 'pergola' || sc.structureType === 'pergola_ew') ? 'pergola' : (sc.structureType === 'coplanar' ? 'coplanar' : (sc.structureType === 'ballast_blocks' ? 'balasto_bloques' : 'balasto')),
                  subtype: (sc.azimuth === 'east_west') ? 'east_west' : undefined,
                  clearance: (sc.structureType === 'pergola' || sc.structureType === 'pergola_ew')
                    ? ((poly.estructura && poly.estructura.clearance > 0) ? poly.estructura.clearance : 1.80)
                    : (sc.structureType === 'coplanar' ? 0 : 0.20)
                })
              });

              const info = fnInfo(poly.points, testPolyOpts);
              const count = (info && info.panels) ? info.panels.length : 0;
              if (count === 0) continue;

              const kwp = parseFloat(((count * mod.wp) / 1000.0).toFixed(2));
              const shadedCount = info.panels.filter(p => p.isShaded).length;
              pass1Candidates.push({
                mod,
                sc,
                orient,
                testPolyOpts,
                count,
                kwp,
                rowPitch: (typeof info.rowPitch === 'number') ? info.rowPitch : 0,
                shadedCount,
                tiltDeg: (typeof info.tiltDeg === 'number') ? info.tiltDeg : (poly.slopeDeg || 0),
                azimuthSur: (typeof info.azimuthSur === 'number') ? info.azimuthSur : (poly.azimuthSur || 0),
                isHybrid: !!info.isHybrid
              });
            } catch (_) {
              // Continuar con el resto
            }
          }
        }
      }

      if (pass1Candidates.length === 0) return null;

      // ── PASADA 2: CÁLCULO FINO ENERGÉTICO Y ECONÓMICO (sin retener geometrías pesadas en memoria)
      const results = [];
      for (const c of pass1Candidates) {
        const { mod, sc, orient, testPolyOpts, count, kwp, rowPitch, shadedCount, tiltDeg, azimuthSur, isHybrid } = c;

        let yieldFactor = 1.0;
        if (sc.id === 'coplanar') {
          const deltaB = tiltDeg - optimalTilt;
          const tiltLoss = (0.016 * Math.pow(deltaB, 2)) / 100.0;
          const deltaAzRad = (azimuthSur * Math.PI) / 180.0;
          const azFactor = Math.max(0.55, 1.0 - (0.38 * Math.pow(Math.sin(deltaAzRad / 2.0), 2)));
          yieldFactor = Math.max(0.50, (1.0 - tiltLoss) * azFactor);
        } else if (sc.azimuth === 'east_west') {
          yieldFactor = 0.915;
        } else {
          const deltaB = sc.numTilt - optimalTilt;
          const tiltLoss = (0.016 * Math.pow(deltaB, 2)) / 100.0;
          const azComp = (typeof sc.azimuth === 'number') ? sc.azimuth : 180;
          const azSurDeg = (((azComp - 180) % 360) + 540) % 360 - 180;
          const tiltWeight = Math.min(1.0, Math.sin((Math.max(0, sc.numTilt) * Math.PI) / 180.0) / Math.sin((30 * Math.PI) / 180.0));
          const azLoss = 0.38 * Math.pow(Math.sin((azSurDeg * Math.PI) / 360.0), 2) * tiltWeight;
          yieldFactor = Math.max(0.55, (1.0 - tiltLoss) * (1.0 - azLoss));
        }

        const effectiveModules = Math.max(0, count - shadedCount * 0.70);
        const effectiveKwp = parseFloat(((effectiveModules * mod.wp) / 1000.0).toFixed(2));
        const specificKwhPerKwp = Math.round(baseSolarResource * yieldFactor);
        const totalKwhYear = Math.round(effectiveKwp * specificKwhPerKwp);

        const structPerMod = sc.structCostPerMod || 75;
        const estCostEur = Math.round(count * (mod.price + structPerMod) + kwp * 320);
        const eurPerKwhYear = totalKwhYear > 0 ? parseFloat((estCostEur / totalKwhYear).toFixed(2)) : 0;

        const orientLabel = orient === 'portrait' ? 'Vertical' : (orient === 'landscape' ? 'Horizontal' : 'Híbrido (V+H)');
        const modSizeLabel = (mod.l && mod.w) ? (Number(mod.l).toFixed(2) + '×' + Number(mod.w).toFixed(2) + ' m') : '';

        results.push({
          scenarioId: sc.id,
          key: sc.id + ':' + (mod.id || 'cur') + ':' + orient,
          title: sc.title,
          structLabel: sc.structLabel || sc.structureType,
          tilt: sc.tilt,
          numTilt: sc.numTilt,
          azimuth: sc.azimuth,
          structureType: sc.structureType,
          orientation: orient,
          orientLabel: orientLabel,
          moduleId: mod.id || null,
          moduleLabel: mod.label || (mod.wp + ' Wp'),
          moduleSizeLabel: modSizeLabel,
          moduleWp: mod.wp,
          modules: count,
          kwp: kwp,
          rowPitchM: parseFloat(rowPitch.toFixed(2)),
          specificYield: specificKwhPerKwp,
          yieldFactorPct: parseFloat((yieldFactor * 100).toFixed(1)),
          kwhYear: totalKwhYear,
          estCostEur: estCostEur,
          eurPerKwhYear: eurPerKwhYear,
          isHybrid: (orient === 'hybrid' && isHybrid),
          _testPolyOpts: testPolyOpts
        });
      }

      if (results.length === 0) return null;

      // Ordenar según objetivo prioritario del usuario
      if (studyGoal === 'power') {
        results.sort((a, b) => b.kwp - a.kwp || b.kwhYear - a.kwhYear);
      } else if (studyGoal === 'economy') {
        results.sort((a, b) => (a.eurPerKwhYear || 999) - (b.eurPerKwhYear || 999) || b.kwhYear - a.kwhYear);
      } else {
        results.sort((a, b) => b.kwhYear - a.kwhYear);
      }

      const isSameConfig = (s1, s2) => {
        if (!s1 || !s2) return false;
        return s1.scenarioId === s2.scenarioId &&
               s1.moduleId === s2.moduleId &&
               s1.orientation === s2.orientation &&
               s1.modules === s2.modules;
      };

      const isDifferentFlavor = (s1, s2) => {
        if (!s1 || !s2) return false;
        return s1.structureType !== s2.structureType ||
               s1.moduleId !== s2.moduleId ||
               s1.numTilt !== s2.numTilt ||
               s1.azimuth !== s2.azimuth ||
               s1.orientation !== s2.orientation;
      };

      // Podio forzado de 3 ganadoras DISTINTAS:
      // 🥇 Máx. Energía · 🥈 Máx. Potencia · 🥉 Mejor Inversión (€/kWh·año)
      const byEnergy = [...results].sort((a, b) => b.kwhYear - a.kwhYear);
      const byPower = [...results].sort((a, b) => b.kwp - a.kwp || b.kwhYear - a.kwhYear);
      const byEconomy = [...results].filter(s => s.eurPerKwhYear > 0).sort((a, b) => a.eurPerKwhYear - b.eurPerKwhYear || b.kwhYear - a.kwhYear);
      const byEff = [...results].sort((a, b) => b.specificYield - a.specificYield || b.kwhYear - a.kwhYear);

      const bestEnergy = byEnergy[0];
      let bestPower = byPower.find(s => !isSameConfig(s, bestEnergy) && isDifferentFlavor(s, bestEnergy))
        || byPower.find(s => !isSameConfig(s, bestEnergy))
        || bestEnergy;
      let bestEconomy = byEconomy.find(s => !isSameConfig(s, bestEnergy) && !isSameConfig(s, bestPower) && isDifferentFlavor(s, bestEnergy) && isDifferentFlavor(s, bestPower))
        || byEconomy.find(s => !isSameConfig(s, bestEnergy) && !isSameConfig(s, bestPower))
        || byEff.find(s => !isSameConfig(s, bestEnergy) && !isSameConfig(s, bestPower))
        || results.find(s => !isSameConfig(s, bestEnergy) && !isSameConfig(s, bestPower))
        || bestPower;

      // Generar croquis de planta vectorial (SVG) SOLO para las 3 ganadoras
      const winners = [bestEnergy, bestPower, bestEconomy];
      winners.forEach(w => {
        if (w && !w.sketchSvg && w._testPolyOpts) {
          try {
            const winInfo = fnInfo(poly.points, w._testPolyOpts);
            w.sketchSvg = RASolarOptimizer._buildLayoutSketchSvg(poly, winInfo, w, effSetback);
          } catch (_) {}
        }
      });

      // Liberar referencias temporales de opciones en todo el ranking
      results.forEach(r => { delete r._testPolyOpts; });

      return {
        polyIdx: polyIdx,
        polyName: poly.name || ('Faldón #' + (polyIdx + 1)),
        faldonAreaM2: poly.area ? poly.area.toFixed(1) : '--',
        optimalTilt: optimalTilt,
        userTilt: userTilt,
        userAz: userAz,
        isFlatRoof: isFlatRoof,
        filterMode: filterMode,
        excludeCoplanar: excludeCoplanar,
        lockAzimuth: lockAzimuth,
        maxTilt: maxTilt,
        modulesMode: modulesMode,
        goal: studyGoal,
        structures: allowedStructs,
        candidateModulesCount: candidateModules.length,
        appliedSetbackM: effSetback,
        appliedWalkwayM: effWalkwayM,
        bestEnergy: bestEnergy,
        bestPower: bestPower,
        bestEconomy: bestEconomy,
        allScenarios: results
      };
    },

    _filterState: {
      mode: 'all',
      excludeCoplanarOnFlat: true,
      lockAzimuth: false,
      goal: 'energy',
      modulesMode: 'top_catalog',
      maxTilt: 35,
      structures: { coplanar: true, ballast: true, triangles: true, east_west: true, pergola: false },
      wizardOpen: false
    },

    _getFilterState() {
      if (!RASolarOptimizer._filterState) {
        RASolarOptimizer._filterState = {
          mode: 'all',
          excludeCoplanarOnFlat: true,
          lockAzimuth: false,
          goal: 'energy',
          modulesMode: 'top_catalog',
          maxTilt: 35,
          structures: { coplanar: true, ballast: true, triangles: true, east_west: true, pergola: false },
          wizardOpen: false
        };
      }
      if (!RASolarOptimizer._filterState.structures) {
        RASolarOptimizer._filterState.structures = { coplanar: true, ballast: true, triangles: true, east_west: true, pergola: false };
      }
      return RASolarOptimizer._filterState;
    },

    _selectCandidateModules(poly, modulesMode) {
      const cat = (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules))
        ? equipmentCatalog.modules.filter(m => m && (m.wp || m.potencia) > 0)
        : [];
      const curId = (poly && poly.moduleId) || (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.selectedModuleId) || '';
      const curMod = cat.find(m => m.id === curId) || cat[0] || { id: curId || 'mod_default', brand: 'Actual', model: 'Módulo actual', wp: 450, l: 2.10, w: 1.13, price: 115 };
      const normalize = (m) => ({
        id: m.id,
        wp: Number(m.wp || m.potencia) || 450,
        l: Number(m.l || m.largo || m.lengthM) || 2.10,
        w: Number(m.w || m.ancho || m.widthM) || 1.13,
        price: Number(m.price || m.precio) > 0 ? Number(m.price || m.precio) : 115,
        label: ((m.brand ? (m.brand + ' ') : '') + (m.model || (m.wp + 'W'))).trim()
      });

      if (modulesMode === 'current' || cat.length <= 1) {
        return [normalize(curMod)];
      }

      // Deduplicar por tamaño físico redondeado (conservando el de mayor potencia de cada tamaño)
      const bySize = new Map();
      cat.map(normalize).forEach(m => {
        const key = m.l.toFixed(2) + 'x' + m.w.toFixed(2);
        const prev = bySize.get(key);
        if (!prev || m.wp > prev.wp) bySize.set(key, m);
      });
      const uniqueSizes = Array.from(bySize.values()).sort((a, b) => (a.l * a.w) - (b.l * b.w));
      const normCur = normalize(curMod);

      if (modulesMode === 'all_catalog') {
        if (!uniqueSizes.some(m => m.id === normCur.id)) uniqueSizes.unshift(normCur);
        return uniqueSizes.slice(0, 6);
      }

      // 'top_catalog': actual + compacto + gran formato (máx. 3 tamaños para máxima velocidad)
      const picked = [normCur];
      const smallest = uniqueSizes[0];
      const largest = uniqueSizes[uniqueSizes.length - 1];
      [smallest, largest].forEach(cand => {
        if (cand && !picked.some(p => p.id === cand.id || (Math.abs(p.l - cand.l) < 0.03 && Math.abs(p.w - cand.w) < 0.03))) {
          picked.push(cand);
        }
      });
      return picked.slice(0, 3);
    },

    _buildLayoutSketchSvg(poly, info, scenario, setbackM) {
      try {
        const panels = (info && Array.isArray(info.panels)) ? info.panels : [];
        const pts2D = [];

        // Usar contorno real en coordenadas locales (u, v) si existe
        const rawPoly = (info && Array.isArray(info.poly2D) && info.poly2D.length >= 3)
          ? info.poly2D
          : null;

        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        const addPt = (u, v) => {
          if (!Number.isFinite(u) || !Number.isFinite(v)) return;
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        };

        if (rawPoly) {
          rawPoly.forEach(p => { addPt(p.u, p.v); pts2D.push({ u: p.u, v: p.v }); });
        }

        const panelRects = [];
        panels.forEach(p => {
          if (p && Array.isArray(p.corners2D) && p.corners2D.length >= 4) {
            p.corners2D.forEach(c => addPt(c.u, c.v));
            panelRects.push({ corners: p.corners2D, shaded: !!p.isShaded });
          } else if (p && typeof p.u === 'number' && typeof p.v === 'number') {
            const hw = ((scenario.orientation === 'landscape') ? (p.l || 2.1) : (p.w || 1.13)) / 2;
            const hh = ((scenario.orientation === 'landscape') ? (p.w || 1.13) : (p.l || 2.1)) / 2;
            const cs = [
              { u: p.u - hw, v: p.v - hh },
              { u: p.u + hw, v: p.v - hh },
              { u: p.u + hw, v: p.v + hh },
              { u: p.u - hw, v: p.v + hh }
            ];
            cs.forEach(c => addPt(c.u, c.v));
            panelRects.push({ corners: cs, shaded: !!p.isShaded });
          }
        });

        // Fallback: si los paneles no tienen coordenadas 2D, proyectar sus centros 3D
        if (!Number.isFinite(minU) && panels.length > 0 && typeof Cesium !== 'undefined') {
          const ref = (panels[0].corners && panels[0].corners[0]) || panels[0].center;
          if (ref) {
            const enu = Cesium.Transforms.eastNorthUpToFixedFrame(ref);
            const invEnu = Cesium.Matrix4.inverse(enu, new Cesium.Matrix4());
            const toUV = (c3) => {
              const loc = Cesium.Matrix4.multiplyByPoint(invEnu, c3, new Cesium.Cartesian3());
              return { u: loc.x, v: loc.y };
            };
            if (poly && Array.isArray(poly.points)) {
              poly.points.forEach(c3 => {
                const q = toUV(c3);
                addPt(q.u, q.v);
                pts2D.push(q);
              });
            }
            panels.forEach(p => {
              if (p && Array.isArray(p.corners) && p.corners.length >= 4) {
                const cs = p.corners.map(toUV);
                cs.forEach(c => addPt(c.u, c.v));
                panelRects.push({ corners: cs, shaded: !!p.isShaded });
              }
            });
          }
        }

        if (!Number.isFinite(minU) || panelRects.length === 0) return '';

        const W = 210, H = 96, PAD = 10;
        const spanU = Math.max(1, maxU - minU);
        const spanV = Math.max(1, maxV - minV);
        const scale = Math.min((W - PAD * 2) / spanU, (H - PAD * 2) / spanV);
        const offX = (W - spanU * scale) / 2;
        const offY = (H - spanV * scale) / 2;
        const tx = (u) => (offX + (u - minU) * scale).toFixed(1);
        const ty = (v) => (H - (offY + (v - minV) * scale)).toFixed(1);

        const polySvg = pts2D.length >= 3
          ? `<polygon points="${pts2D.map(p => `${tx(p.u)},${ty(p.v)}`).join(' ')}" fill="#e2e8f0" fill-opacity="0.55" stroke="#475569" stroke-width="1.2" stroke-dasharray="${setbackM > 0 ? '3,2' : 'none'}"/>`
          : '';

        const modsSvg = panelRects.map(r => {
          const ptsStr = r.corners.map(c => `${tx(c.u)},${ty(c.v)}`).join(' ');
          return `<polygon points="${ptsStr}" fill="${r.shaded ? '#f59e0b' : '#0284c7'}" fill-opacity="${r.shaded ? '0.65' : '0.88'}" stroke="#0f172a" stroke-width="0.45"/>`;
        }).join('');

        let northRotDeg = 0;
        if (rawPoly && typeof Cesium !== 'undefined' && typeof WP !== 'undefined' && WP && Array.isArray(WP.planes)) {
          const plRef = (typeof poly.planeIdx === 'number' && WP.planes[poly.planeIdx]) ? WP.planes[poly.planeIdx] : WP.planes[WP.activePlaneIdx || 0];
          if (plRef && plRef.origin && plRef.uVec && plRef.vVec) {
            try {
              const enuN = Cesium.Transforms.eastNorthUpToFixedFrame(plRef.origin);
              const north3D = Cesium.Matrix4.multiplyByPointAsVector(enuN, new Cesium.Cartesian3(0, 1, 0), new Cesium.Cartesian3());
              const nu = Cesium.Cartesian3.dot(north3D, plRef.uVec);
              const nv = Cesium.Cartesian3.dot(north3D, plRef.vVec);
              if (Math.hypot(nu, nv) > 1e-4) {
                northRotDeg = Math.round((Math.atan2(nu, nv) * 180) / Math.PI);
              }
            } catch (_) {}
          }
        }

        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block;width:100%;height:auto;max-width:100%;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;aspect-ratio:${W}/${H};">` +
          polySvg +
          modsSvg +
          `<g transform="translate(${W - 14},14)">` +
            `<circle r="8" fill="rgba(255,255,255,0.92)" stroke="#94a3b8" stroke-width="0.7"/>` +
            `<g transform="rotate(${northRotDeg})"><polygon points="0,-6 2.3,1.5 0,0 -2.3,1.5" fill="#dc2626"/></g>` +
            `<text y="5.8" text-anchor="middle" font-size="4.8" font-weight="900" fill="#0f172a">N</text>` +
          `</g>` +
          `<text x="6" y="${H - 4}" font-size="6.5" font-weight="800" fill="#334155">${panelRects.length} uds · ${scenario.structLabel || ''}</text>` +
        `</svg>`;
      } catch (_) {
        return '';
      }
    },

    setFilterAndRefresh(polyIdx, mode, excludeCoplanar, lockAzimuth) {
      const st = RASolarOptimizer._getFilterState();
      if (mode !== null && mode !== undefined) st.mode = mode;
      if (excludeCoplanar !== null && excludeCoplanar !== undefined) st.excludeCoplanarOnFlat = !!excludeCoplanar;
      if (lockAzimuth !== null && lockAzimuth !== undefined) st.lockAzimuth = !!lockAzimuth;
      RASolarOptimizer.openOptimizerModal(polyIdx);
    },

    updateWizardField(polyIdx, field, value) {
      const st = RASolarOptimizer._getFilterState();
      if (field.startsWith('struct:')) {
        const key = field.slice(7);
        st.structures[key] = !!value;
      } else if (field === 'wizardOpen') {
        st.wizardOpen = !!value;
        const body = document.getElementById('ra-opt-wizard-body');
        if (body) {
          body.style.display = st.wizardOpen ? 'grid' : 'none';
          return;
        }
      } else {
        st[field] = value;
      }
      RASolarOptimizer.openOptimizerModal(polyIdx);
    },

    // ── 4. MODAL UI DE BENCHMARKING Y OPTIMIZACIÓN EN 1 CLIC ────────────────

    openOptimizerModal(polyIdx) {
      const pIdx = (typeof polyIdx === 'number' && polyIdx >= 0)
        ? polyIdx
        : (typeof WP !== 'undefined' && WP.selectedPolyIdx >= 0 ? WP.selectedPolyIdx : 0);

      const benchmark = RASolarOptimizer.benchmarkFaldon(pIdx);
      if (!benchmark) return;

      let modal = document.getElementById('ra-solar-optimizer-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'ra-solar-optimizer-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.cssText = 'display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);z-index:999999;align-items:center;justify-content:center;padding:16px;';
        document.body.appendChild(modal);
      }

      const bE = benchmark.bestEnergy;
      const bP = benchmark.bestPower;
      const bEc = benchmark.bestEconomy || bE;

      const bEIndex = benchmark.allScenarios.indexOf(bE);
      const bPIndex = benchmark.allScenarios.indexOf(bP);
      const bEcIndex = benchmark.allScenarios.indexOf(bEc);

      // Etiquetas honestas: si la ganadora (#1) ya lidera en kWp o €/kWh·año, no etiquetar falsamente la 2.ª/3.ª como "Máx. Potencia" o "Mejor Inversión"
      const bELeadsPower = bE && bP && (Number(bE.kwp) > Number(bP.kwp) + 1e-4);
      const bPTiesPower = bE && bP && (Math.abs(Number(bE.kwp) - Number(bP.kwp)) <= 1e-4);
      const bPBadgeModal = bELeadsPower
        ? '🥈 2.ª OPCIÓN (ALTERNATIVA)'
        : (bPTiesPower ? '🥈 MÁX. POTENCIA (EMPATE)' : '🥈 MÁX. POTENCIA');
      const bPBadgePdf = bELeadsPower
        ? '2.ª Opción'
        : (bPTiesPower ? 'Máx. Potencia (empate)' : 'Máx. Potencia');

      const bestOtherEcon = Math.min(
        (bE && bE.eurPerKwhYear > 0) ? bE.eurPerKwhYear : Infinity,
        (bP && bP.eurPerKwhYear > 0) ? bP.eurPerKwhYear : Infinity
      );
      const bEcIsAlternative = bEc && bEc.eurPerKwhYear > 0 && bestOtherEcon < (bEc.eurPerKwhYear - 1e-4);
      const bEcBadgeModal = bEcIsAlternative ? '🥉 3.ª OPCIÓN (ALTERNATIVA)' : '🥉 MEJOR INVERSIÓN';
      const bEcBadgePdf = bEcIsAlternative ? '3.ª Opción' : 'Mejor €/kWh·a';

      const isPdfTop3Checked = Boolean(
        typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.includeOptimizerTop3InPdf
      );
      const sbTxt = Number(benchmark.appliedSetbackM || 0.5).toFixed(2).replace('.', ',') + ' m';
      const wkTxt = benchmark.appliedWalkwayM > 0
        ? ('Pasillo ' + Number(benchmark.appliedWalkwayM).toFixed(2).replace('.', ',') + ' m')
        : 'Sin pasillo';

      // Snapshot del Top 3 (3 distintas con croquis SVG) listo para el informe PDF
      const rawTop3 = [
        { badge: 'Máx. Energía', key: bE.key, title: bE.title, structLabel: bE.structLabel, moduleLabel: bE.moduleLabel, moduleSizeLabel: bE.moduleSizeLabel, orientLabel: bE.orientLabel, modules: bE.modules, kwp: bE.kwp, kwhYear: bE.kwhYear, specificYield: bE.specificYield, eurPerKwhYear: bE.eurPerKwhYear, sketchSvg: bE.sketchSvg || '' },
        { badge: bPBadgePdf, key: bP.key, title: bP.title, structLabel: bP.structLabel, moduleLabel: bP.moduleLabel, moduleSizeLabel: bP.moduleSizeLabel, orientLabel: bP.orientLabel, modules: bP.modules, kwp: bP.kwp, kwhYear: bP.kwhYear, specificYield: bP.specificYield, eurPerKwhYear: bP.eurPerKwhYear, sketchSvg: bP.sketchSvg || '' },
        { badge: bEcBadgePdf, key: bEc.key, title: bEc.title, structLabel: bEc.structLabel, moduleLabel: bEc.moduleLabel, moduleSizeLabel: bEc.moduleSizeLabel, orientLabel: bEc.orientLabel, modules: bEc.modules, kwp: bEc.kwp, kwhYear: bEc.kwhYear, specificYield: bEc.specificYield, eurPerKwhYear: bEc.eurPerKwhYear, sketchSvg: bEc.sketchSvg || '' }
      ];
      const seenKeys = new Set();
      const uniqueTop3 = rawTop3.filter(it => {
        if (seenKeys.has(it.key)) return false;
        seenKeys.add(it.key);
        return true;
      });
      const top3Snapshot = {
        polyName: benchmark.polyName,
        faldonAreaM2: benchmark.faldonAreaM2,
        appliedSetbackM: benchmark.appliedSetbackM,
        appliedWalkwayM: benchmark.appliedWalkwayM,
        appliedKey: (window.solarProjectConfig && window.solarProjectConfig.optimizerTop3ForPdf && window.solarProjectConfig.optimizerTop3ForPdf.appliedKey) || bE.key,
        items: uniqueTop3
      };
      if (typeof window !== 'undefined') {
        if (!window.solarProjectConfig) window.solarProjectConfig = {};
        window.solarProjectConfig.optimizerTop3ForPdf = top3Snapshot;
      }

      const fState = RASolarOptimizer._getFilterState();
      const stFlags = benchmark.structures || fState.structures;
      const isCustomMode = (benchmark.filterMode === 'custom_tilt' && benchmark.userTilt > 0);
      const isWizardOpen = !!fState.wizardOpen;

      const _renderWinnerCard = (item, idx, badgeTxt, accent, softBg, borderCol, titleCol, mainVal, mainUnit, btnTxt, btnPrimary) => `
        <div style="background:${softBg};border:${btnPrimary ? '2px' : '1px'} solid ${borderCol};border-radius:10px;padding:11px;display:flex;flex-direction:column;justify-content:space-between;position:relative;box-shadow:0 3px 10px rgba(15,23,42,0.06);">
          <div style="position:absolute;top:-9px;right:10px;background:${accent};color:#ffffff;font-size:9.5px;font-weight:900;padding:2px 8px;border-radius:10px;letter-spacing:0.3px;">${badgeTxt}</div>
          <div>
            <div style="font-size:11px;font-weight:800;color:${titleCol};margin-top:4px;line-height:1.25;">${item.title}</div>
            <div style="font-size:9.5px;color:#475569;margin:2px 0 6px 0;">
              ${item.orientLabel} · Paso: <b>${item.rowPitchM > 0 ? item.rowPitchM + ' m' : 'Coplanar'}</b>
            </div>
            <div style="margin-bottom:6px;">
              ${item.sketchSvg || '<div style="height:82px;display:flex;align-items:center;justify-content:center;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;font-size:9.5px;color:#64748b;">Sin croquis disponible</div>'}
            </div>
            <div style="display:flex;align-items:baseline;gap:5px;margin-bottom:2px;">
              <span style="font-size:${btnPrimary ? '21px' : '18px'};font-weight:900;color:#0f172a;font-family:'JetBrains Mono',monospace;">${mainVal}</span>
              <span style="font-size:10px;color:${titleCol};font-weight:800;">${mainUnit}</span>
            </div>
            <div style="font-size:9.5px;color:#1e293b;line-height:1.35;">
              <b>${item.modules} placas</b> · <b style="color:#b45309;">${item.kwp} kWp</b> · ${item.kwhYear.toLocaleString('es-ES')} kWh/a<br>
              <span style="color:#475569;">${item.moduleLabel}${item.moduleSizeLabel ? (' (' + item.moduleSizeLabel + ')') : ''}</span>
            </div>
            <div style="font-size:9.5px;color:${titleCol};margin-top:3px;">
              Ratio: <b>${item.eurPerKwhYear.toFixed(2).replace('.', ',')} €/kWh·año</b> · ~${item.estCostEur.toLocaleString('es-ES')} €
            </div>
          </div>
          <button type="button" onclick="RASolarOptimizer.applyByIndex(${pIdx}, ${idx >= 0 ? idx : 0})" style="margin-top:8px;background:${btnPrimary ? accent : '#ffffff'};color:${btnPrimary ? '#ffffff' : titleCol};border:1px solid ${borderCol};border-radius:6px;padding:6px;font-size:10px;font-weight:900;cursor:pointer;width:100%;">
            ${btnTxt}
          </button>
        </div>`;

      modal.innerHTML = `
        <div style="background:#f8fafc;border:1px solid #cbd5e1;box-shadow:0 24px 60px rgba(15,23,42,0.35);border-radius:12px;width:100%;max-width:980px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;">
          
          <!-- Cabecera Modal -->
          <div style="padding:12px 16px;border-bottom:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;background:#ffffff;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="width:34px;height:34px;border-radius:8px;background:linear-gradient(135deg, #0284c7, #0369a1);display:flex;align-items:center;justify-content:center;color:#fff;font-size:17px;">🏆</div>
              <div>
                <div style="font-size:13.5px;font-weight:900;color:#0f172a;letter-spacing:0.2px;">COMPARATIVA DE INGENIERÍA · 3 ALTERNATIVAS ÓPTIMAS</div>
                <div style="font-size:10px;color:#475569;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px;">
                  <span>Faldón: <b style="color:#0284c7;">${benchmark.polyName}</b> (${benchmark.faldonAreaM2} m²)</span>
                  <span style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;padding:1px 6px;border-radius:999px;font-size:9px;font-weight:700;">Margen: ${sbTxt} · ${wkTxt}</span>
                  <span style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0369a1;padding:1px 6px;border-radius:999px;font-size:9px;font-weight:700;">${benchmark.candidateModulesCount} tamaños de placa · ${benchmark.allScenarios.length} casos</span>
                </div>
              </div>
            </div>
            <button type="button" onclick="document.getElementById('ra-solar-optimizer-modal').style.display='none'" style="background:#f1f5f9;border:1px solid #cbd5e1;color:#334155;width:28px;height:28px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;">✕</button>
          </div>

          <!-- Barra rápida + Asistente de 4 preguntas -->
          <div style="padding:8px 16px;border-bottom:1px solid #cbd5e1;background:#f1f5f9;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <button type="button" onclick="RASolarOptimizer.setFilterAndRefresh(${pIdx}, 'all', null, null)" style="padding:4px 9px;border-radius:6px;font-size:9.5px;font-weight:800;cursor:pointer;border:1px solid ${!isCustomMode ? '#0284c7' : '#cbd5e1'};background:${!isCustomMode ? '#0284c7' : '#ffffff'};color:${!isCustomMode ? '#ffffff' : '#334155'};">
                  Barrido completo
                </button>
                ${benchmark.userTilt > 0 ? `
                <button type="button" onclick="RASolarOptimizer.setFilterAndRefresh(${pIdx}, 'custom_tilt', null, null)" style="padding:4px 9px;border-radius:6px;font-size:9.5px;font-weight:800;cursor:pointer;border:1px solid ${isCustomMode ? '#059669' : '#cbd5e1'};background:${isCustomMode ? '#059669' : '#ffffff'};color:${isCustomMode ? '#ffffff' : '#334155'};">
                  🎯 Solo mi ángulo (${benchmark.userTilt}°)
                </button>` : ''}
                <button type="button" onclick="RASolarOptimizer.updateWizardField(${pIdx}, 'wizardOpen', ${!isWizardOpen})" style="padding:4px 9px;border-radius:6px;font-size:9.5px;font-weight:800;cursor:pointer;border:1px solid #6366f1;background:${isWizardOpen ? '#4f46e5' : '#eef2ff'};color:${isWizardOpen ? '#ffffff' : '#4338ca'};">
                  ⚙️ Ajustar criterios del estudio (4 preguntas)
                </button>
              </div>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <label style="display:flex;align-items:center;gap:4px;font-size:9.5px;font-weight:700;color:#334155;cursor:pointer;">
                  <input type="checkbox" ${benchmark.lockAzimuth ? 'checked' : ''} onchange="RASolarOptimizer.setFilterAndRefresh(${pIdx}, null, null, this.checked)" style="accent-color:#0284c7;">
                  <span>🧭 Fijar acimut (${benchmark.userAz}°)</span>
                </label>
                ${benchmark.isFlatRoof && !isCustomMode ? `
                <label style="display:flex;align-items:center;gap:4px;font-size:9.5px;font-weight:700;color:#334155;cursor:pointer;">
                  <input type="checkbox" ${benchmark.excludeCoplanar ? 'checked' : ''} onchange="RASolarOptimizer.setFilterAndRefresh(${pIdx}, null, this.checked, null)" style="accent-color:#059669;">
                  <span>Excluir Coplanar 0°</span>
                </label>` : ''}
              </div>
            </div>

            <!-- Panel colapsable de 4 preguntas -->
            <div id="ra-opt-wizard-body" style="display:${isWizardOpen ? 'grid' : 'none'};grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:9px 10px;">
              <div>
                <div style="font-size:9px;font-weight:900;color:#475569;text-transform:uppercase;margin-bottom:4px;">1. Objetivo prioritario</div>
                <select onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'goal', this.value)" style="width:100%;font-size:10px;padding:4px 6px;border-radius:5px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;">
                  <option value="energy" ${benchmark.goal === 'energy' ? 'selected' : ''}>Máxima energía anual (kWh/año)</option>
                  <option value="power" ${benchmark.goal === 'power' ? 'selected' : ''}>Máxima potencia instalada (kWp)</option>
                  <option value="economy" ${benchmark.goal === 'economy' ? 'selected' : ''}>Mejor inversión (€/kWh·año)</option>
                </select>
              </div>
              <div>
                <div style="font-size:9px;font-weight:900;color:#475569;text-transform:uppercase;margin-bottom:4px;">2. Estructuras permitidas</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:9.5px;color:#1e293b;">
                  <label><input type="checkbox" ${stFlags.coplanar ? 'checked' : ''} onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'struct:coplanar', this.checked)"> Coplanar</label>
                  <label><input type="checkbox" ${stFlags.ballast ? 'checked' : ''} onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'struct:ballast', this.checked)"> Lastre</label>
                  <label><input type="checkbox" ${stFlags.triangles ? 'checked' : ''} onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'struct:triangles', this.checked)"> Triángulos</label>
                  <label><input type="checkbox" ${stFlags.east_west ? 'checked' : ''} onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'struct:east_west', this.checked)"> E-O</label>
                  <label><input type="checkbox" ${stFlags.pergola ? 'checked' : ''} onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'struct:pergola', this.checked)"> Pérgola</label>
                </div>
              </div>
              <div>
                <div style="font-size:9px;font-weight:900;color:#475569;text-transform:uppercase;margin-bottom:4px;">3. Tamaños de placa</div>
                <select onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'modulesMode', this.value)" style="width:100%;font-size:10px;padding:4px 6px;border-radius:5px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;">
                  <option value="current" ${benchmark.modulesMode === 'current' ? 'selected' : ''}>Solo placa actual del faldón</option>
                  <option value="top_catalog" ${benchmark.modulesMode === 'top_catalog' ? 'selected' : ''}>3 tamaños clave del catálogo (rápido)</option>
                  <option value="all_catalog" ${benchmark.modulesMode === 'all_catalog' ? 'selected' : ''}>Todos los tamaños del catálogo (máx. 6)</option>
                </select>
              </div>
              <div>
                <div style="font-size:9px;font-weight:900;color:#475569;text-transform:uppercase;margin-bottom:4px;">4. Inclinación máx. (viento / estética)</div>
                <select onchange="RASolarOptimizer.updateWizardField(${pIdx}, 'maxTilt', Number(this.value))" style="width:100%;font-size:10px;padding:4px 6px;border-radius:5px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;">
                  <option value="15" ${benchmark.maxTilt === 15 ? 'selected' : ''}>Hasta 15° (perfil bajo / mucho viento)</option>
                  <option value="20" ${benchmark.maxTilt === 20 ? 'selected' : ''}>Hasta 20° (equilibrado)</option>
                  <option value="30" ${benchmark.maxTilt === 30 ? 'selected' : ''}>Hasta 30° (estándar)</option>
                  <option value="35" ${benchmark.maxTilt === 35 ? 'selected' : ''}>Hasta 35° (óptimo anual)</option>
                  <option value="45" ${benchmark.maxTilt === 45 ? 'selected' : ''}>Hasta 45° (libre)</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Contenido Scrolleable -->
          <div style="padding:14px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;">
            
            <!-- PODIO DE 3 ALTERNATIVAS DISTINTAS CON CROQUIS DE PLANTA -->
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding-top:4px;">
              ${_renderWinnerCard(bE, bEIndex, '🥇 MÁX. ENERGÍA ANUAL', '#10b981', '#ecfdf5', '#10b981', '#065f46', bE.kwhYear.toLocaleString('es-ES'), 'kWh/año', '✓ APLICAR GANADORA', true)}
              ${_renderWinnerCard(bP, bPIndex, bPBadgeModal, '#0284c7', '#f0f9ff', '#38bdf8', '#075985', bP.kwp, 'kWp', 'Aplicar esta', false)}
              ${_renderWinnerCard(bEc, bEcIndex, bEcBadgeModal, '#d97706', '#fffbeb', '#fbbf24', '#92400e', bEc.eurPerKwhYear.toFixed(2).replace('.', ','), '€/kWh·año', 'Aplicar esta', false)}
            </div>

            <!-- MATRIZ DETALLADA DE ESCENARIOS EVALUADOS -->
            <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;">
              <div style="padding:7px 12px;background:#f1f5f9;border-bottom:1px solid #cbd5e1;font-size:10px;font-weight:800;color:#0f172a;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
                <span>MATRIZ COMPLETA DE COMBINACIONES (${benchmark.allScenarios.length} CASOS)</span>
                <span style="color:#475569;font-weight:600;">Pre-estudio orientativo · Valida sombras 3D en el Paso 3</span>
              </div>
              <div style="max-height:240px;overflow-y:auto;">
                <table style="width:100%;border-collapse:collapse;font-size:9.5px;text-align:left;color:#0f172a;">
                  <thead>
                    <tr style="color:#475569;border-bottom:1px solid #cbd5e1;background:#f8fafc;">
                      <th style="padding:5px 7px;">#</th>
                      <th style="padding:5px 7px;">Estructura / Ángulo</th>
                      <th style="padding:5px 7px;">Placa</th>
                      <th style="padding:5px 7px;">Disp.</th>
                      <th style="padding:5px 7px;text-align:right;">Paso</th>
                      <th style="padding:5px 7px;text-align:right;">Uds</th>
                      <th style="padding:5px 7px;text-align:right;">kWp</th>
                      <th style="padding:5px 7px;text-align:right;">€/kWh·a</th>
                      <th style="padding:5px 7px;text-align:right;">kWh/año</th>
                      <th style="padding:5px 7px;text-align:center;">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${benchmark.allScenarios.map((s, idx) => {
                      const isBestEcon = (s === bEc);
                      return `
                      <tr style="border-bottom:1px solid #e2e8f0;background:${idx === 0 ? 'rgba(16,185,129,0.12)' : (idx % 2 === 0 ? '#ffffff' : '#f8fafc')};">
                        <td style="padding:5px 7px;color:${idx === 0 ? '#047857' : '#475569'};font-weight:800;">${idx === 0 ? '🥇 1' : (idx === 1 ? '🥈 2' : (idx === 2 ? '🥉 3' : (idx + 1)))}</td>
                        <td style="padding:5px 7px;font-weight:${idx === 0 ? '800' : '600'};color:${idx === 0 ? '#065f46' : '#0f172a'};">${s.title}</td>
                        <td style="padding:5px 7px;color:#475569;" title="${s.moduleLabel}">${s.moduleWp}W ${s.moduleSizeLabel ? ('· ' + s.moduleSizeLabel) : ''}</td>
                        <td style="padding:5px 7px;">
                          <span style="padding:1px 5px;border-radius:4px;font-size:9px;background:${s.isHybrid ? 'rgba(126,34,206,0.12)' : '#e2e8f0'};color:${s.isHybrid ? '#6b21a8' : '#1e293b'};font-weight:700;">
                            ${s.orientLabel}
                          </span>
                        </td>
                        <td style="padding:5px 7px;text-align:right;color:#334155;">${s.rowPitchM > 0 ? s.rowPitchM + ' m' : 'Copl.'}</td>
                        <td style="padding:5px 7px;text-align:right;font-weight:800;">${s.modules}</td>
                        <td style="padding:5px 7px;text-align:right;font-weight:700;color:#b45309;">${s.kwp}</td>
                        <td style="padding:5px 7px;text-align:right;font-weight:${isBestEcon ? '900' : '600'};color:${isBestEcon ? '#047857' : '#334155'};">${s.eurPerKwhYear.toFixed(2).replace('.', ',')} €${isBestEcon ? ' ★' : ''}</td>
                        <td style="padding:5px 7px;text-align:right;font-weight:800;color:${idx === 0 ? '#047857' : '#0f172a'};font-family:'JetBrains Mono',monospace;">${s.kwhYear.toLocaleString('es-ES')}</td>
                        <td style="padding:5px 7px;text-align:center;">
                          <button type="button" onclick="RASolarOptimizer.applyByIndex(${pIdx}, ${idx})" style="background:#f1f5f9;border:1px solid #94a3b8;color:#0f172a;border-radius:4px;padding:2px 7px;font-size:9.5px;font-weight:700;cursor:pointer;">Aplicar</button>
                        </td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- Pie de Modal -->
          <div style="padding:9px 16px;border-top:1px solid #cbd5e1;background:#f1f5f9;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <label style="display:flex;align-items:center;gap:6px;font-size:10px;font-weight:700;color:#1e293b;cursor:pointer;user-select:none;">
              <input type="checkbox" ${isPdfTop3Checked ? 'checked' : ''} onchange="RASolarOptimizer.toggleIncludeTop3InPdf(this.checked)" style="accent-color:#059669;width:14px;height:14px;cursor:pointer;">
              <span>📄 Incluir Top 3 con croquis de planta en el informe comercial PDF</span>
            </label>
            <button type="button" onclick="document.getElementById('ra-solar-optimizer-modal').style.display='none'" style="background:#ffffff;color:#0f172a;border:1px solid #94a3b8;border-radius:6px;padding:5px 14px;font-size:10px;font-weight:700;cursor:pointer;">
              Cerrar
            </button>
          </div>
        </div>
      `;

      RASolarOptimizer._lastBenchmark = benchmark;
      modal.style.display = 'flex';
    },

    toggleIncludeTop3InPdf(checked) {
      if (typeof window === 'undefined') return;
      if (!window.solarProjectConfig) window.solarProjectConfig = {};
      window.solarProjectConfig.includeOptimizerTop3InPdf = !!checked;
    },

    // ── 5. APLICAR ESCENARIO SELECCIONADO ───────────────────────────────────

    applyByIndex(polyIdx, scenarioIndex) {
      if (!RASolarOptimizer._lastBenchmark || !RASolarOptimizer._lastBenchmark.allScenarios) return;
      const scenario = RASolarOptimizer._lastBenchmark.allScenarios[scenarioIndex];
      if (scenario) {
        if (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.optimizerTop3ForPdf) {
          window.solarProjectConfig.optimizerTop3ForPdf.appliedKey = scenario.key || (scenario.scenarioId + ':' + scenario.orientation);
        }
        RASolarOptimizer.applyScenario(polyIdx, scenario);
      }
    },

    applyScenario(polyIdx, scenario) {
      if (typeof WP === 'undefined' || !WP.polylines || !WP.polylines[polyIdx]) return;
      const poly = WP.polylines[polyIdx];

      if (scenario.moduleId) {
        poly.moduleId = scenario.moduleId;
        if (typeof window !== 'undefined' && window.solarProjectConfig) {
          window.solarProjectConfig.selectedModuleId = scenario.moduleId;
        }
        const faldonModSel = (typeof document !== 'undefined') ? document.getElementById('faldon-module-select') : null;
        if (faldonModSel) faldonModSel.value = scenario.moduleId;
        const step3ModSel = (typeof document !== 'undefined') ? document.getElementById('step3-sel-module') : null;
        if (step3ModSel) step3ModSel.value = scenario.moduleId;
        if (typeof equipmentCatalog !== 'undefined' && equipmentCatalog && Array.isArray(equipmentCatalog.modules) && typeof panelConfig !== 'undefined') {
          const m = equipmentCatalog.modules.find(x => x.id === scenario.moduleId);
          if (m) {
            panelConfig.potencia = m.wp || 450;
            panelConfig.largo = m.l || 2.10;
            panelConfig.ancho = m.w || 1.05;
            panelConfig.precio = m.price || 115;
            panelConfig.modelo = ((m.brand || '') + ' ' + (m.model || '')).trim();
            panelConfig.rendimiento = m.eff || 21.5;
            panelConfig.voc = m.voc || 41.5;
            panelConfig.isc = m.isc || 13.8;
            panelConfig.vmp = m.vmp || 34.5;
            panelConfig.imp = m.imp || 13.05;
          }
        }
      }

      poly.modTilt = scenario.tilt;
      poly.modAzimuth = scenario.azimuth;
      poly.orientationPref = scenario.orientation;

      const rawType = scenario.structureType || 'coplanar';
      const prevCoplanar = (poly.structureType === 'coplanar_chapa') ? 'coplanar_chapa' : 'coplanar_teja';
      const sType = (rawType === 'coplanar') ? prevCoplanar : rawType;
      const isPerg = (sType === 'pergola' || sType === 'pergola_ew');
      const isBallast = (sType === 'ballast_blocks');
      const isCoplanarSel = (sType === 'coplanar_teja' || sType === 'coplanar_chapa');
      const isEW = (scenario.azimuth === 'east_west' || sType === 'triangles_15_ew' || sType === 'pergola_ew');
      const tipoEst = isPerg ? 'pergola' : (isCoplanarSel ? 'coplanar' : (isBallast ? 'balasto_bloques' : 'balasto'));

      poly.arrangementMode = isCoplanarSel ? 'coplanar' : ((sType === 'triangles_30') ? 'solar_optimal' : 'custom');

      poly.estructura = poly.estructura || {};
      poly.estructura.tipo = tipoEst;
      poly.estructura.subtype = isEW ? 'east_west' : (isBallast ? 'concrete_blocks' : undefined);
      poly.estructura.clearance = isPerg
        ? ((poly.estructura.clearance > 0) ? poly.estructura.clearance : 1.80)
        : (isCoplanarSel ? 0.05 : (isBallast ? 0.10 : 0.25));
      if (isBallast) poly.estructura.blocksPerPanel = poly.blocksPerPanel || poly.estructura.blocksPerPanel || 2;
      if (isPerg) poly.pergolaSubtype = isEW ? 'spaced_rows' : (poly.pergolaSubtype || 'continuous');

      poly.structureConfig = poly.structureConfig || {};
      poly.structureConfig.type = sType;
      poly.structureConfig.tiltDeg = scenario.numTilt || 0;
      poly.structureConfig.pitchMeters = scenario.rowPitchM || 0;
      poly.structureType = sType;

      const modal = document.getElementById('ra-solar-optimizer-modal');
      if (modal) modal.style.display = 'none';

      const structSel = document.getElementById('faldon-structure-select');
      if (structSel) structSel.value = sType;
      const pergolaRow = document.getElementById('faldon-pergola-row');
      if (pergolaRow) pergolaRow.style.display = isPerg ? 'flex' : 'none';
      const ballastRow = document.getElementById('faldon-ballast-row');
      if (ballastRow) ballastRow.style.display = isBallast ? 'flex' : 'none';
      const tiltSlider = document.getElementById('cfg-p2-tilt-slider');
      const tiltVal = document.getElementById('cfg-p2-tilt-val');
      if (tiltSlider && typeof scenario.numTilt === 'number') {
        tiltSlider.value = scenario.numTilt;
        if (tiltVal) tiltVal.textContent = scenario.numTilt + '°';
      }

      if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) roofPanelsCache.sig = '';
      if (typeof window !== 'undefined' && typeof window.wpInvalidateHeatmap === 'function') {
        window.wpInvalidateHeatmap('Escenario optimizador aplicado');
      } else if (typeof window !== 'undefined' && window.RAProduction && typeof window.RAProduction.clearCache === 'function') {
        window.RAProduction.clearCache();
      }
      if (typeof computeSinglePolylineRoofInfo === 'function') {
        poly.roofInfo = computeSinglePolylineRoofInfo(poly.points, poly);
      }

      if (typeof wpFastRenderSimulatedPanels === 'function') wpFastRenderSimulatedPanels();
      if (typeof wpUpdateUI === 'function') wpUpdateUI();
      if (typeof BOMTreeEngine !== 'undefined' && typeof BOMTreeEngine.refresh === 'function') BOMTreeEngine.refresh();
      if (typeof recalculateSolarYield === 'function') recalculateSolarYield();

      if (typeof showToast === 'function') {
        showToast(
          'CONFIGURACIÓN APLICADA',
          `Se ha aplicado "${scenario.title}" (${scenario.moduleLabel} · ${scenario.orientLabel}): ${scenario.modules} módulos, ${scenario.kwp} kWp y ${scenario.kwhYear.toLocaleString('es-ES')} kWh/año estimados.`,
          'success',
          4000
        );
      }
    }
  };

  // Exportar a global y RA
  global.RASolarOptimizer = RASolarOptimizer;
  global.RA = global.RA || {};
  global.RA.SolarOptimizer = RASolarOptimizer;

})(typeof window !== 'undefined' ? window : globalThis);
