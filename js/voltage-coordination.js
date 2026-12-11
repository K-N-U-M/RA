/**
 * ============================================================================
 * ⚡ VOLTAGE COORDINATION ENGINE (SSOT) — PROYECTO RA
 * ============================================================================
 * Valida la coordinación integral de tensiones de trabajo entre todos los
 * equipos de la instalación fotovoltaica según IEC 62548 y REBT ITC-BT-40:
 *   1. Cadena DC en frío vs eslabón más débil (módulo, inversor, cuadro DC, cable)
 *   2. Arranque (Vstart), ventana MPPT operativa y ventana MPPT nominal a plena carga
 *   3. Compatibilidad de tensión Batería ↔ Inversor (DC LV/HV y acoplamiento AC)
 *   4. Compatibilidad Módulo ↔ Microinversor / Optimizador (MLPE)
 *   5. Coherencia de tensión nominal AC (230V 1F / 400V 3F), cuadro AC y cable RV-K
 * ============================================================================
 */
(function(root) {
  'use strict';

  function _num(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function _inferBatteryCoupling(bat) {
    if (!bat) return 'none';
    if (bat.coupling) return String(bat.coupling).toLowerCase();
    const txt = ((bat.type || '') + ' ' + (bat.model || '')).toLowerCase();
    if (/\bac\b|enphase|iq battery/.test(txt)) return 'ac';
    return 'dc';
  }

  function _inferBatteryVoltageRange(bat) {
    if (!bat) return null;
    const coupling = _inferBatteryCoupling(bat);
    if (coupling === 'ac') {
      const vAc = _num(bat.vAcNom || bat.vBatNom, 230);
      return { coupling: 'ac', vClass: 'AC', vNom: vAc, vMin: _num(bat.vBatMin, Math.round(vAc * 0.9)), vMax: _num(bat.vBatMax, Math.round(vAc * 1.1)) };
    }
    const txt = ((bat.brand || '') + ' ' + (bat.type || '') + ' ' + (bat.model || '')).toLowerCase();
    const isLv = bat.vBatClass === 'LV' ||
      /48\s*v|51[.,]?2\s*v|24\s*v|12\s*v|bajo\s*voltaje|baja\s*tensi[oó]n|low\s*voltage|(?<![a-z])lv(?![a-z])|us2000|us3000|us5000|pylontech|pytes|se-g5|rw-m/.test(txt);
    if (bat.vBatMin && bat.vBatMax) {
      return {
        coupling: 'dc',
        vClass: bat.vBatClass || (bat.vBatMax <= 80 ? 'LV' : 'HV'),
        vNom: _num(bat.vBatNom || bat.voltage, Math.round((bat.vBatMin + bat.vBatMax) / 2)),
        vMin: Number(bat.vBatMin),
        vMax: Number(bat.vBatMax)
      };
    }
    const explicitNom = _num(bat.vBatNom || bat.voltage, 0);
    if (explicitNom > 0) {
      if (explicitNom <= 80) {
        return { coupling: 'dc', vClass: 'LV', vNom: explicitNom, vMin: Math.round(explicitNom * 0.82), vMax: Math.round(explicitNom * 1.16) };
      }
      return { coupling: 'dc', vClass: 'HV', vNom: explicitNom, vMin: Math.round(explicitNom * 0.85), vMax: Math.round(explicitNom * 1.15) };
    }
    if (isLv) {
      return { coupling: 'dc', vClass: 'LV', vNom: 51.2, vMin: 40, vMax: 60 };
    }
    return { coupling: 'dc', vClass: 'HV', vNom: 380, vMin: 200, vMax: 600 };
  }

  function _inferInverterBatteryPort(inv) {
    if (!inv) return { supported: false };
    if (inv.batterySupported === false) return { supported: false };
    if (inv.vBatMin && inv.vBatMax) {
      return {
        supported: true,
        vClass: inv.vBatMax <= 80 ? 'LV' : 'HV',
        vNom: _num(inv.vBatNom, Math.round((inv.vBatMin + inv.vBatMax) / 2)),
        vMin: Number(inv.vBatMin),
        vMax: Number(inv.vBatMax)
      };
    }
    const txt = ((inv.type || '') + ' ' + (inv.model || '')).toLowerCase();
    const isHybrid = /h[ií]brido|hybrid|gen24|plenticore|-l1|-m1|sh\d|goodwe.*et|deye|victron/.test(txt);
    if (!isHybrid) return { supported: false };
    if (/48\s*v|deye|victron|lv/.test(txt)) {
      return { supported: true, vClass: 'LV', vNom: 48, vMin: 40, vMax: 60 };
    }
    return { supported: true, vClass: 'HV', vNom: 380, vMin: 150, vMax: 600 };
  }

  /**
   * Evalúa la coordinación integral de tensiones de trabajo del proyecto.
   * @param {Object} ctx Contexto eléctrico y equipos activos
   * @returns {Object} Reporte { status, errors, warnings, checks, weakestDcLimitV, weakestDcElement }
   */
  function evaluate(ctx) {
    const c = ctx || {};
    const topology = c.topology || (c.isMicroinverter ? 'microinverter' : 'inverter');
    const isMicro = topology === 'microinverter';
    const isOptimizer = topology === 'optimizer';

    const mod = c.mod || {};
    const inv = c.inv || {};
    const mlpe = c.micro || c.mlpe || {};
    const bat = c.battery || null;
    const dcPanel = c.dcPanel || null;
    const acPanel = c.acPanel || null;
    const dcCable = c.dcCable || null;
    const acCable = c.acCable || null;

    const modsPerString = Math.max(1, Number(c.modsPerString) || 1);
    const minModsInStrings = Math.max(1, Number(c.minModsInStrings) || modsPerString);

    const Voc_cold_mod = _num(c.Voc_cold, _num(mod.voc, 45) * 1.10);
    const Voc_hot_mod = _num(c.Voc_hot, _num(mod.voc, 45) * 0.87);
    const Vmp_hot_mod = _num(c.Vmp_hot, _num(mod.vmp, 36) * 0.86);
    const Vmp_cold_mod = _num(c.Vmp_cold, _num(mod.vmp, 36) * 1.09);

    const Voc_str_max = _num(c.Voc_str_max, Voc_cold_mod * modsPerString);
    const Voc_str_hot = _num(c.Voc_str_hot, Voc_hot_mod * minModsInStrings);
    const Vmp_str_hot = _num(c.Vmp_str_hot, Vmp_hot_mod * minModsInStrings);
    const Vmp_str_cold = _num(c.Vmp_str_cold, Vmp_cold_mod * modsPerString);

    const errors = [];
    const warnings = [];
    const checks = [];

    let weakestDcLimitV = null;
    let weakestDcElement = null;

    function addCheck(equipment, parameter, projectVal, limitVal, status, detail) {
      checks.push({ equipment, parameter, projectVal, limitVal, status, detail });
      if (status === 'error') errors.push(detail);
      else if (status === 'warning') warnings.push(detail);
    }

    // 1. MÓDULO FV — TENSIÓN MÁXIMA DE SISTEMA (IEC 61730)
    const modVMaxSys = _num(mod.vMaxSystem || mod.vMaxDc || mod.maxSystemVoltage, 1000);
    const dcPeakV = isMicro ? Voc_cold_mod : Voc_str_max;
    if (dcPeakV > modVMaxSys) {
      addCheck(
        'Módulo FV',
        'Tensión máx. sistema (IEC)',
        `${dcPeakV.toFixed(1)} V`,
        `≤ ${modVMaxSys} V DC`,
        'error',
        `La tensión en frío (${dcPeakV.toFixed(1)} V) supera la tensión máxima de sistema certificada del módulo (${modVMaxSys} V DC).`
      );
    } else {
      addCheck(
        'Módulo FV',
        'Tensión máx. sistema (IEC)',
        `${dcPeakV.toFixed(1)} V`,
        `≤ ${modVMaxSys} V DC`,
        'ok',
        `Aislamiento del módulo conforme (${dcPeakV.toFixed(1)} V ≤ ${modVMaxSys} V).`
      );
    }

    // 2. INVERSOR / MICROINVERSOR / OPTIMIZADOR
    if (isMicro) {
      const mlpeVMax = _num(mlpe.vDcMax || mlpe.vMax, 60);
      const mlpeMpptMin = _num(mlpe.vMpptMin, 16);
      const mlpeMpptMax = _num(mlpe.vMpptMax, 55);
      const mlpeStart = _num(mlpe.vStart, 22);

      weakestDcLimitV = Math.min(modVMaxSys, mlpeVMax);
      weakestDcElement = mlpeVMax <= modVMaxSys ? 'Microinversor' : 'Módulo FV';

      if (Voc_cold_mod > mlpeVMax) {
        addCheck(
          'Microinversor',
          'Tensión máx. DC en frío',
          `${Voc_cold_mod.toFixed(1)} V`,
          `≤ ${mlpeVMax} V DC`,
          'error',
          `Voc del módulo en frío (${Voc_cold_mod.toFixed(1)} V) supera la tensión máxima de entrada del microinversor (${mlpeVMax} V DC). Riesgo destructivo.`
        );
      } else {
        addCheck(
          'Microinversor',
          'Tensión máx. DC en frío',
          `${Voc_cold_mod.toFixed(1)} V`,
          `≤ ${mlpeVMax} V DC`,
          'ok',
          `Entrada DC del microinversor segura (${Voc_cold_mod.toFixed(1)} V ≤ ${mlpeVMax} V).`
        );
      }

      let mlpeMpptIssues = 0;
      if (Voc_hot_mod < mlpeStart) {
        mlpeMpptIssues++;
        addCheck(
          'Microinversor',
          'Tensión de arranque (Vstart)',
          `${Voc_hot_mod.toFixed(1)} V (Voc caliente)`,
          `≥ ${mlpeStart} V DC`,
          'error',
          `La tensión en circuito abierto en caliente del módulo (${Voc_hot_mod.toFixed(1)} V) no alcanza la tensión de arranque del microinversor (${mlpeStart} V).`
        );
      } else if (Vmp_hot_mod < mlpeStart) {
        mlpeMpptIssues++;
        addCheck(
          'Microinversor',
          'Tensión de arranque (Vstart)',
          `${Vmp_hot_mod.toFixed(1)} V (Vmp caliente)`,
          `≥ ${mlpeStart} V DC`,
          'warning',
          `Vmp en caliente (${Vmp_hot_mod.toFixed(1)} V) queda por debajo de Vstart (${mlpeStart} V); posibles retrasos de reenganche con calor extremo.`
        );
      }
      if (Vmp_hot_mod < mlpeMpptMin || Vmp_cold_mod > mlpeMpptMax) {
        mlpeMpptIssues++;
        addCheck(
          'Microinversor',
          'Ventana MPPT unitaria',
          `${Vmp_hot_mod.toFixed(1)}–${Vmp_cold_mod.toFixed(1)} V`,
          `${mlpeMpptMin}–${mlpeMpptMax} V`,
          'warning',
          `El rango Vmp del módulo (${Vmp_hot_mod.toFixed(1)}–${Vmp_cold_mod.toFixed(1)} V) rebasa parcialmente la ventana MPPT del microinversor (${mlpeMpptMin}–${mlpeMpptMax} V).`
        );
      }
      if (mlpeMpptIssues === 0) {
        addCheck(
          'Microinversor',
          'Ventana MPPT y arranque',
          `${Vmp_hot_mod.toFixed(1)}–${Vmp_cold_mod.toFixed(1)} V`,
          `${mlpeMpptMin}–${mlpeMpptMax} V (Vstart ${mlpeStart} V)`,
          'ok',
          `Ventana MPPT y arranque (${mlpeStart} V) óptimos para el módulo.`
        );
      }
    } else {
      const invVMax = _num(inv.vDcMax || inv.vMax || c.V_max_inv, 1000);
      const invMpptMin = _num(inv.vMpptMin || c.V_mppt_min, 160);
      const invMpptMax = _num(inv.vMpptMax || c.V_mppt_max, 850);
      const invStart = _num(inv.vStart, Math.round(invMpptMin * 1.15));
      const invNomMin = _num(inv.vMpptNomMin, 0);
      const invNomMax = _num(inv.vMpptNomMax, 0);

      // 2a. Optimizador DC por módulo si topología = optimizer
      if (isOptimizer) {
        const optVMax = _num(mlpe.vDcMax || mlpe.vMax, 125);
        if (Voc_cold_mod > optVMax) {
          addCheck(
            'Optimizador DC',
            'Tensión máx. entrada módulo',
            `${Voc_cold_mod.toFixed(1)} V`,
            `≤ ${optVMax} V DC`,
            'error',
            `Voc del módulo en frío (${Voc_cold_mod.toFixed(1)} V) supera el límite del optimizador DC (${optVMax} V).`
          );
        } else {
          addCheck(
            'Optimizador DC',
            'Tensión máx. entrada módulo',
            `${Voc_cold_mod.toFixed(1)} V`,
            `≤ ${optVMax} V DC`,
            'ok',
            `Entrada unitaria del optimizador conforme (${Voc_cold_mod.toFixed(1)} V ≤ ${optVMax} V).`
          );
        }
      }

      // 2b. Límite destructivo del inversor
      if (Voc_str_max > invVMax) {
        addCheck(
          'Inversor FV',
          'Tensión máx. DC en frío',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${invVMax} V DC`,
          'error',
          `Voc de cadena en frío (${Voc_str_max.toFixed(1)} V) supera la tensión máxima absoluta del inversor (${invVMax} V DC). Riesgo de destrucción.`
        );
      } else {
        addCheck(
          'Inversor FV',
          'Tensión máx. DC en frío',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${invVMax} V DC`,
          'ok',
          `Tensión en frío segura frente al inversor (${Voc_str_max.toFixed(1)} V ≤ ${invVMax} V).`
        );
      }

      // 2c. Ventana MPPT operativa (suelo y techo) + Tensión de arranque (Vstart) — independientes para no enmascarar fallos simultáneos
      let invMpptIssues = 0;
      if (Vmp_str_hot < invMpptMin) {
        invMpptIssues++;
        addCheck(
          'Inversor FV',
          'Ventana MPPT mínima (caliente)',
          `${Vmp_str_hot.toFixed(1)} V`,
          `≥ ${invMpptMin} V DC`,
          'error',
          `Vmp de cadena en caliente (${Vmp_str_hot.toFixed(1)} V) cae por debajo del mínimo MPPT del inversor (${invMpptMin} V). Añade módulos por string.`
        );
      }
      if (Voc_str_hot < invStart) {
        invMpptIssues++;
        addCheck(
          'Inversor FV',
          'Tensión de arranque (Vstart)',
          `${Voc_str_hot.toFixed(1)} V (Voc caliente)`,
          `≥ ${invStart} V DC`,
          'error',
          `Voc de cadena en caliente (${Voc_str_hot.toFixed(1)} V) no alcanza la tensión de arranque del inversor (${invStart} V); la cadena puede no arrancar en verano.`
        );
      } else if (Vmp_str_hot < invStart && Vmp_str_hot >= invMpptMin) {
        invMpptIssues++;
        addCheck(
          'Inversor FV',
          'Tensión de arranque (Vstart)',
          `${Vmp_str_hot.toFixed(1)} V (Voc ${Voc_str_hot.toFixed(0)} V)`,
          `≥ ${invStart} V DC`,
          'warning',
          `Vmp de cadena en caliente (${Vmp_str_hot.toFixed(1)} V) queda por debajo de Vstart (${invStart} V); arranca en vacío pero puede tardar en reenganchar con calor extremo.`
        );
      }
      if (Vmp_str_cold > invMpptMax) {
        invMpptIssues++;
        addCheck(
          'Inversor FV',
          'Techo MPPT operativo (frío)',
          `${Vmp_str_cold.toFixed(1)} V`,
          `≤ ${invMpptMax} V DC`,
          'warning',
          `Vmp de cadena en frío (${Vmp_str_cold.toFixed(1)} V) supera el techo MPPT operativo del inversor (${invMpptMax} V); puede sufrir recorte o desconexión MPPT en mañanas frías.`
        );
      }
      if (invMpptIssues === 0) {
        addCheck(
          'Inversor FV',
          'Arranque y MPPT operativo',
          `${Vmp_str_hot.toFixed(1)}–${Vmp_str_cold.toFixed(1)} V`,
          `${invMpptMin}–${invMpptMax} V (Vstart ${invStart} V)`,
          'ok',
          `Cadena dentro de ventana MPPT operativa (${invMpptMin}–${invMpptMax} V) y por encima de arranque (${invStart} V).`
        );
      }

      // 2d. Ventana MPPT nominal a plena carga (rendimiento / derating)
      if (invNomMin > 0 && invNomMax > 0) {
        if (Vmp_str_hot < invNomMin || Vmp_str_cold > invNomMax) {
          addCheck(
            'Inversor FV',
            'Ventana MPPT plena carga',
            `${Vmp_str_hot.toFixed(1)}–${Vmp_str_cold.toFixed(1)} V`,
            `${invNomMin}–${invNomMax} V`,
            'warning',
            `La tensión de trabajo (${Vmp_str_hot.toFixed(1)}–${Vmp_str_cold.toFixed(1)} V) sale del rango MPPT a plena potencia (${invNomMin}–${invNomMax} V); posible ligera pérdida de rendimiento o recorte térmico.`
          );
        } else {
          addCheck(
            'Inversor FV',
            'Ventana MPPT plena carga',
            `${Vmp_str_hot.toFixed(1)}–${Vmp_str_cold.toFixed(1)} V`,
            `${invNomMin}–${invNomMax} V`,
            'ok',
            `Trabajo óptimo dentro de la ventana MPPT nominal a plena carga.`
          );
        }
      }

      // 3. CUADRO DE PROTECCIONES DC Y CABLE SOLAR DC (ESLABÓN MÁS DÉBIL)
      const dcPanelVMax = _num(dcPanel && (dcPanel.vMax || dcPanel.vDcMax), 1000);
      const dcCableVMax = _num(dcCable && (dcCable.vMaxDc || dcCable.vMax), 1500);

      const candidates = [
        { name: 'Módulo FV', v: modVMaxSys },
        { name: 'Inversor FV', v: invVMax },
        { name: 'Cuadro DC / SPD', v: dcPanelVMax },
        { name: 'Cable Solar DC', v: dcCableVMax }
      ];
      candidates.sort((a, b) => a.v - b.v);
      weakestDcLimitV = candidates[0].v;
      weakestDcElement = candidates[0].name;

      if (Voc_str_max > dcPanelVMax) {
        addCheck(
          'Cuadro DC / SPD',
          'Tensión máx. protecciones DC',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${dcPanelVMax} V DC`,
          'error',
          `Voc de cadena en frío (${Voc_str_max.toFixed(1)} V) supera el aislamiento del Cuadro DC / SPD (${dcPanelVMax} V). Se requieren protecciones de 1100–1500 V DC.`
        );
      } else {
        addCheck(
          'Cuadro DC / SPD',
          'Tensión máx. protecciones DC',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${dcPanelVMax} V DC`,
          'ok',
          `Protecciones DC y descargadores SPD conformes (${Voc_str_max.toFixed(1)} V ≤ ${dcPanelVMax} V).`
        );
      }

      if (Voc_str_max > dcCableVMax) {
        addCheck(
          'Cable Solar DC',
          'Tensión asignada aislamiento',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${dcCableVMax} V DC`,
          'error',
          `Voc en frío (${Voc_str_max.toFixed(1)} V) supera la tensión asignada del cable DC (${dcCableVMax} V).`
        );
      } else {
        addCheck(
          'Cable Solar DC',
          'Tensión asignada aislamiento',
          `${Voc_str_max.toFixed(1)} V`,
          `≤ ${dcCableVMax} V DC`,
          'ok',
          `Cable solar ZZ-F conforme (${Voc_str_max.toFixed(1)} V ≤ ${dcCableVMax} V DC).`
        );
      }
    }

    // 4. COMPATIBILIDAD BATERÍA ↔ INVERSOR
    if (bat && bat.id !== 'bat_none' && (_num(bat.kwh, 0) > 0 || _num(bat.vBatNom, 0) > 0)) {
      const batV = _inferBatteryVoltageRange(bat);
      if (batV && batV.coupling === 'ac') {
        addCheck(
          'Batería AC',
          'Acoplamiento de tensión AC',
          `${batV.vNom} V CA`,
          `230 V CA ±10%`,
          'ok',
          isMicro
            ? `Batería acoplada en alterna (${bat.model || 'AC'}, ${batV.vNom} V CA): compatible con microinversores mediante AC Coupling en paralelo al bus AC.`
            : `Batería acoplada en alterna (${bat.model || 'AC'}, ${batV.vNom} V CA): compatible con cualquier inversor o microinversor.`
        );
        if (isMicro) {
          const isOffGridAc = (typeof document !== 'undefined' && document.getElementById('doc-modalidad') && document.getElementById('doc-modalidad').value === 'aislada') ||
            (typeof window !== 'undefined' && window.RAProposalStyleStudio && typeof window.RAProposalStyleStudio.getActiveConfig === 'function' && window.RAProposalStyleStudio.getActiveConfig()?.installationModality === 'off_grid');
          if (isOffGridAc) {
            const _micCfg = (typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.autoSizing && window.solarProjectConfig.autoSizing.microinverters) || null;
            const _micCntV = Math.max(1, Number((_micCfg && _micCfg.count) || c.invCount || 1));
            const _micKwV = _num(c.P_ac_kW, 0) > 0 ? _num(c.P_ac_kW, 0) : (_num(inv && inv.kw, 0) * _micCntV);
            addCheck(
              'AC Coupling Off-Grid',
              'Grid-Forming y Regla 1:1',
              `Microinv. AC (${_micKwV.toFixed(2)} kW)`,
              'P_bat_AC ≥ P_micro + Freq. Shifting',
              'warning',
              `Instalación aislada con microinversores + batería AC: verifica que el inversor-cargador integrado soporte modo Grid-Forming + Frequency Shifting y tenga potencia AC ≥ potencia total de microinversores (Regla 1:1).`
            );
          }
        }
      } else if (batV) {
        if (isMicro) {
          addCheck(
            'Batería DC ↔ Microinv.',
            'Compatibilidad acoplamiento',
            `${batV.vMin}–${batV.vMax} V DC (${batV.vClass})`,
            'Requiere batería AC o cargador',
            'error',
            `Una batería DC (${batV.vClass}, ${batV.vMin}–${batV.vMax} V) no puede conectarse directamente a microinversores; usa una batería acoplada en AC.`
          );
        } else {
          const invPort = _inferInverterBatteryPort(inv);
          if (!invPort.supported) {
            addCheck(
              'Batería DC ↔ Inversor',
              'Puerto DC de batería',
              `${batV.vMin}–${batV.vMax} V DC (${batV.vClass})`,
              'Sin puerto batería (Inversor Red)',
              'error',
              `El inversor seleccionado (${inv.model || 'Red'}) no dispone de puerto DC para batería. Cambia a un inversor híbrido o a una batería acoplada en AC.`
            );
          } else {
            const overlapMin = Math.max(invPort.vMin, batV.vMin);
            const overlapMax = Math.min(invPort.vMax, batV.vMax);
            if (overlapMin > overlapMax) {
              addCheck(
                'Batería DC ↔ Inversor',
                'Rango tensión batería',
                `${batV.vMin}–${batV.vMax} V (${batV.vClass})`,
                `${invPort.vMin}–${invPort.vMax} V (${invPort.vClass})`,
                'error',
                `Incompatibilidad de tensión: la batería opera en ${batV.vMin}–${batV.vMax} V (${batV.vClass}) y el inversor admite ${invPort.vMin}–${invPort.vMax} V (${invPort.vClass}).`
              );
            } else {
              addCheck(
                'Batería DC ↔ Inversor',
                'Rango tensión batería',
                `${batV.vMin}–${batV.vMax} V (${batV.vClass})`,
                `${invPort.vMin}–${invPort.vMax} V (${invPort.vClass})`,
                'ok',
                `Tensiones batería-inversor compatibles (solape útil ${overlapMin}–${overlapMax} V DC).`
              );
            }
          }
        }
      }
    }

    // 5. RED AC, SUMINISTRO REAL DEL CLIENTE Y CABLE AC (230 V 1F / 400 V 3F)
    const phases = Number(c.phases) || (inv.phases === 3 ? 3 : 1);
    const vAcProject = _num(c.V_ac, phases === 3 ? 400 : 230);
    const acCableVMax = _num(acCable && (acCable.vMaxAc || acCable.vMax), 1000);
    const gridSupply = c.gridSupply || null; // 'single_phase' | 'three_phase' | null
    const supplyPhases = gridSupply === 'three_phase' ? 3 : (gridSupply === 'single_phase' ? 1 : null);

    if (supplyPhases === 1 && phases === 3) {
      addCheck(
        'Red AC ↔ Suministro',
        'Tensión nominal AC',
        `Inversor 400 V (3F)`,
        `Acometida 230 V (1F)`,
        'error',
        `Incompatibilidad de red: el inversor seleccionado es trifásico (400 V) pero la acometida del emplazamiento es monofásica (230 V).`
      );
    } else if (supplyPhases === 3 && phases === 1) {
      addCheck(
        'Red AC ↔ Suministro',
        'Tensión nominal AC',
        `Inversor 230 V (1F)`,
        `Acometida 400 V (3F)`,
        'warning',
        `Inversor monofásico (230 V) conectado en suministro trifásico (400 V): posible desequilibrio entre fases (límite habitual 5 kW en una sola fase).`
      );
    } else if (acPanel && acPanel.phases && Number(acPanel.phases) !== phases) {
      const acPanelPhases = Number(acPanel.phases);
      const acPanelV = acPanelPhases === 3 ? 400 : 230;
      addCheck(
        'Cuadro AC / Red',
        'Tensión nominal AC',
        `${vAcProject} V (${phases}F)`,
        `${acPanelV} V (${acPanelPhases}F)`,
        'error',
        `Desajuste de tensión AC: la instalación es ${vAcProject} V (${phases}F) pero el cuadro AC seleccionado es de ${acPanelV} V (${acPanelPhases}F).`
      );
    } else {
      addCheck(
        'Red y Cable AC',
        'Tensión nominal y aislamiento',
        `${vAcProject} V CA (${phases === 3 ? '3F+N' : '1F+N'})`,
        `Cable RV-K ≤ ${acCableVMax} V`,
        'ok',
        `Evacuación AC conforme (${vAcProject} V CA con cable 0,6/1 kV).`
      );
    }

    // 6. GENERACIÓN EÓLICA HÍBRIDA (Acoplamiento AC/DC + Freno Reostático Dump Load)
    const windList = Array.isArray(c.windTurbines) ? c.windTurbines.filter(Boolean) : [];
    if (windList.length > 0) {
      const batVForWind = (bat && bat.id !== 'bat_none' && (_num(bat.kwh, 0) > 0 || _num(bat.vBatNom, 0) > 0))
        ? _inferBatteryVoltageRange(bat)
        : null;

      windList.forEach((wt, wIdx) => {
        const wLabel = windList.length > 1 ? `Eólica #${wIdx + 1}` : 'Aerogenerador';
        const wV = _num(wt.outputVoltageV, 400);
        const wKw = _num(wt.ratedKw, 3.0);
        const wIsDc = wV <= 120;
        const wIs3Ph = wV >= 380;

        if (wt.kitMaxKw && _num(wt.kitMaxKw, 0) > 0 && wKw > Number(wt.kitMaxKw)) {
          addCheck(
            wLabel,
            'Capacidad kit electrónica eólica',
            `Turbina ${wKw.toFixed(1)} kW`,
            `Kit máx. ${Number(wt.kitMaxKw).toFixed(1)} kW`,
            'error',
            `Kit infradimensionado: ${wLabel} (${wKw.toFixed(1)} kW) supera la potencia máxima del kit de electrónica eólica elegido (${Number(wt.kitMaxKw).toFixed(1)} kW).`
          );
        }

        if (wIsDc) {
          if (!batVForWind || batVForWind.coupling !== 'dc') {
            addCheck(
              wLabel,
              'Acoplamiento bus DC eólico',
              `${wV} V DC (${wKw.toFixed(1)} kW)`,
              'Requiere banco baterías DC compatible',
              'error',
              `${wLabel} con salida ${wV} V DC requiere un banco de baterías DC a la misma tensión nominal (no puede verter directamente a red AC sin inversor-cargador).`
            );
          } else if (wV < batVForWind.vMin * 0.85 || wV > batVForWind.vMax * 1.15) {
            addCheck(
              wLabel,
              'Tensión DC eólica ↔ Batería',
              `${wV} V DC`,
              `Batería ${batVForWind.vMin}–${batVForWind.vMax} V (${batVForWind.vClass})`,
              'error',
              `Incompatibilidad híbrida DC: ${wLabel} trabaja en ${wV} V DC pero la batería seleccionada es ${batVForWind.vClass} (${batVForWind.vMin}–${batVForWind.vMax} V).`
            );
          } else {
            addCheck(
              wLabel,
              'Acoplamiento bus DC eólico',
              `${wV} V DC (${wKw.toFixed(1)} kW)`,
              `Batería ${batVForWind.vMin}–${batVForWind.vMax} V DC`,
              'ok',
              `${wLabel} acoplado en bus continuo (${wV} V DC) compatible con el banco de baterías.`
            );
          }
        } else if (wIs3Ph && supplyPhases === 1) {
          addCheck(
            wLabel,
            'Acoplamiento AC ↔ Suministro',
            `Turbina ${wV} V (3F)`,
            `Acometida 230 V (1F)`,
            'error',
            `Incompatibilidad de red: ${wLabel} evacúa en trifásica (${wV} V) pero la acometida del proyecto es monofásica (230 V).`
          );
        } else if (!wIs3Ph && supplyPhases === 3) {
          addCheck(
            wLabel,
            'Acoplamiento AC ↔ Suministro',
            `Turbina ${wV} V (1F)`,
            `Acometida 400 V (3F)`,
            'warning',
            `${wLabel} monofásico (${wV} V) conectado a acometida trifásica (400 V): verificar equilibrio de fases en cuadro agrupador.`
          );
        } else {
          const dumpKw = _num(wt.dumpLoadKw, Number((wKw * 1.2).toFixed(1)));
          const cableOk = wt.cableCompliesREBT !== false;
          addCheck(
            wLabel,
            'Acoplamiento AC + Dump Load',
            `${wV} V ${wIs3Ph ? '3F' : '1F'} · Freno ${dumpKw.toFixed(1)} kW`,
            `ID Clase B + ΔU ≤ 1,5%`,
            cableOk ? 'ok' : 'warning',
            cableOk
              ? `${wLabel} acoplado en bus AC común (${wV} V) con electrónica independiente, freno reostático (${dumpKw.toFixed(1)} kW) y diferencial Clase B.`
              : `${wLabel} supera el límite de caída de tensión REBT (1,5%) en su línea hasta el cuadro agrupador; aumentar sección.`
          );
        }
      });
    }

    const status = errors.length > 0 ? 'error' : (warnings.length > 0 ? 'warning' : 'ok');

    return {
      status,
      errors,
      warnings,
      checks,
      weakestDcLimitV,
      weakestDcElement,
      summary: status === 'ok'
        ? `Coordinación de tensiones OK (eslabón límite DC: ${weakestDcElement || 'N/D'} ${weakestDcLimitV ? weakestDcLimitV + ' V' : ''}).`
        : (status === 'error'
          ? `${errors.length} conflicto(s) crítico(s) de tensión detectado(s).`
          : `${warnings.length} aviso(s) de rendimiento por ventana de tensión.`)
    };
  }

  /**
   * Renderiza una tarjeta compacta con semáforo para el Paso 4 (Ingeniería).
   */
  function renderChecklistCardHtml(report) {
    if (!report || !Array.isArray(report.checks) || report.checks.length === 0) return '';
    const isErr = report.status === 'error';
    const isWarn = report.status === 'warning';
    const borderCol = isErr ? '#EF4444' : (isWarn ? '#F59E0B' : '#10B981');
    const bgCol = isErr ? 'rgba(239,68,68,0.12)' : (isWarn ? 'rgba(245,158,11,0.10)' : 'rgba(16,185,129,0.10)');
    const titleCol = isErr ? '#B91C1C' : (isWarn ? '#92400E' : '#047857');
    const badgeText = isErr
      ? `${report.errors.length} BLOQUEO${report.errors.length === 1 ? '' : 'S'}`
      : (isWarn ? `${report.warnings.length} AVISO${report.warnings.length === 1 ? '' : 'S'}` : 'CONFORME');

    const rowsHtml = report.checks.map(ch => {
      const dot = ch.status === 'error' ? '🔴' : (ch.status === 'warning' ? '🟠' : '🟢');
      const txtCol = ch.status === 'error' ? '#B91C1C' : (ch.status === 'warning' ? '#92400E' : '#1E293B');
      return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;font-size:9.5px;line-height:1.3;padding:2px 0;border-top:1px solid rgba(148,163,184,0.14);">
        <span style="color:${txtCol};font-weight:700;">${dot} ${_esc(ch.equipment)} · ${_esc(ch.parameter)}</span>
        <span style="color:#0F172A;font-family:monospace;white-space:nowrap;">${_esc(ch.projectVal)} <span style="color:#475569;">(${_esc(ch.limitVal)})</span></span>
      </div>`;
    }).join('');

    const alertsHtml = (report.errors.concat(report.warnings)).map((msg, idx) => {
      const isItemErr = idx < report.errors.length;
      return `<div style="font-size:9.5px;line-height:1.3;color:${isItemErr ? '#991B1B' : '#92400E'};font-weight:600;padding:3px 6px;border-radius:4px;background:${isItemErr ? 'rgba(239,68,68,0.14)' : 'rgba(245,158,11,0.14)'};">
        ${isItemErr ? '⛔ ' : '⚠️ '}${_esc(msg)}
      </div>`;
    }).join('');

    const fixesHtml = _buildRecommendedFixesHtml(report);

    return `<div style="margin-top:6px;background:${bgCol};border:1px solid ${borderCol};border-radius:7px;padding:7px 8px;display:flex;flex-direction:column;gap:4px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <span style="font-size:10px;font-weight:900;color:${titleCol};letter-spacing:0.2px;">⚡ COORDINACIÓN DE TENSIONES (IEC 62548)</span>
        <span style="background:${borderCol};color:${isWarn ? '#0F172A' : '#FFFFFF'};font-size:8.5px;font-weight:900;padding:1px 6px;border-radius:4px;">${badgeText}</span>
      </div>
      ${alertsHtml}
      ${fixesHtml}
      <details style="margin-top:1px;">
        <summary style="font-size:9px;color:#475569;cursor:pointer;font-weight:700;user-select:none;">Ver desglose por equipo (${report.checks.length} comprobaciones)</summary>
        <div style="margin-top:4px;display:flex;flex-direction:column;gap:2px;">${rowsHtml}</div>
      </details>
    </div>`;
  }

  function _buildRecommendedFixesHtml(report) {
    if (!report || !Array.isArray(report.errors) || report.errors.length === 0) return '';
    const errAll = report.errors.join(' | ');
    const btns = [];
    const catalog = (typeof window !== 'undefined' && window.equipmentCatalog) ? window.equipmentCatalog : null;
    const cfg = (typeof window !== 'undefined' && window.solarProjectConfig) ? window.solarProjectConfig : {};
    const invs = (catalog && Array.isArray(catalog.inverters)) ? catalog.inverters : [];
    const curInv = invs.find(i => i && i.id === cfg.selectedInverterId) || null;
    const reqPhases = (cfg.gridSupply === 'single_phase') ? 1 : ((cfg.gridSupply === 'three_phase') ? 3 : null);

    // 1. Bloqueo por string corto (Vmp caliente < vMpptMin o Voc caliente < Vstart)
    if (/mínimo MPPT|tensión de arranque/i.test(errAll)) {
      const mVmp = errAll.match(/en caliente\s*\(([\d.]+)\s*V\)/i);
      const hotV = mVmp ? parseFloat(mVmp[1]) : 0;
      if (hotV > 0 && invs.length > 0) {
        const lowMpptInv = invs.find(i => {
          if (!i || (curInv && i.id === curInv.id)) return false;
          const ph = (Number(i.phases) === 3 || /trif/i.test(i.type || '')) ? 3 : 1;
          if (reqPhases === 1 && ph === 3) return false;
          const mMin = Number(i.vMpptMin) || 120;
          const vSt = Number(i.vStart) || Math.round(mMin * 1.15);
          return mMin <= hotV && vSt <= (hotV * 1.18);
        });
        if (lowMpptInv) {
          btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('select_inverter','${_esc(lowMpptInv.id)}')" style="background:#0284C7;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">⚡ Cambiar a ${_esc(lowMpptInv.brand)} ${_esc(lowMpptInv.model)} (MPPT ${Number(lowMpptInv.vMpptMin)} V)</button>`);
        }
      }
      btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('switch_microinverter','')" style="background:#059669;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">🧩 Cambiar a Microinversores (sin mínimo de string)</button>`);
    }

    // 2. Bloqueo por sobretensión en frío
    if (/en frío|supera la tensión máxima/i.test(errAll)) {
      const mCold = errAll.match(/en frío\s*\(([\d.]+)\s*V\)/i);
      const coldV = mCold ? parseFloat(mCold[1]) : 0;
      if (coldV > 0 && invs.length > 0) {
        const highVInv = invs.find(i => {
          if (!i || (curInv && i.id === curInv.id)) return false;
          const ph = (Number(i.phases) === 3 || /trif/i.test(i.type || '')) ? 3 : 1;
          if (reqPhases === 1 && ph === 3) return false;
          return (Number(i.vDcMax) || 600) >= coldV;
        });
        if (highVInv) {
          btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('select_inverter','${_esc(highVInv.id)}')" style="background:#0284C7;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">⚡ Cambiar a ${_esc(highVInv.brand)} ${_esc(highVInv.model)} (Vmax ${Number(highVInv.vDcMax)} V)</button>`);
        }
      }
    }

    // 3. Bloqueo por batería DC incompatible (LV vs HV, sin puerto DC o microinversores)
    if (/batería.*incompatib|puerto DC para batería|directamente a microinversores/i.test(errAll)) {
      btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('auto_match_battery','')" style="background:#059669;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">🔋 Auto-casar batería compatible</button>`);
    }

    // 4. Bloqueo de red AC (inversor trifásico en acometida monofásica)
    if (/acometida.*monofásica|trifásico.*monofásica/i.test(errAll)) {
      btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('set_grid_3p','')" style="background:#0284C7;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">🔌 Pasar acometida a Trifásica (400 V)</button>`);
      const monoInv = invs.find(i => i && Number(i.phases) !== 3 && !/trif/i.test(i.type || ''));
      if (monoInv) {
        btns.push(`<button type="button" onclick="window.RAVoltageCoordination && window.RAVoltageCoordination.applyRecommendedFix('select_inverter','${_esc(monoInv.id)}')" style="background:#0F766E;color:#FFFFFF;border:none;border-radius:5px;padding:4px 8px;font-size:9px;font-weight:800;cursor:pointer;">⚡ Usar ${_esc(monoInv.brand)} ${_esc(monoInv.model)} (1F)</button>`);
      }
    }

    if (btns.length === 0) return '';
    return `<div style="background:rgba(255,255,255,0.75);border:1px dashed #94A3B8;border-radius:6px;padding:5px 7px;display:flex;flex-direction:column;gap:4px;">
      <span style="font-size:8.8px;font-weight:900;color:#0F172A;letter-spacing:0.2px;">💡 ALTERNATIVAS RECOMENDADAS (1 CLIC):</span>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">${btns.join('')}</div>
    </div>`;
  }

  function applyRecommendedFix(actionType, targetId) {
    try {
      if (actionType === 'switch_microinverter') {
        if (typeof window.step3SetTopology === 'function') window.step3SetTopology('microinverter');
        if (typeof window.showToast === 'function') window.showToast('SOLUCIÓN APLICADA', 'Topología cambiada a Microinversores con batería compatible.', 'success', 3500);
      } else if (actionType === 'select_inverter' && targetId) {
        const invSel = document.getElementById('step3-sel-inverter');
        if (window.solarProjectConfig) window.solarProjectConfig.selectedInverterId = targetId;
        if (invSel) invSel.value = targetId;
        if (typeof window.wpAutoMatchCompatibleBattery === 'function') window.wpAutoMatchCompatibleBattery('solución bloqueo');
        if (typeof window.populateStep3EquipmentSelectors === 'function') window.populateStep3EquipmentSelectors();
        if (typeof window.step3UpdateHardwareSelection === 'function') window.step3UpdateHardwareSelection();
        if (typeof window.showToast === 'function') window.showToast('INVERSOR ACTUALIZADO', 'Se ha aplicado el inversor recomendado sin bloqueo de tensión.', 'success', 3500);
      } else if (actionType === 'auto_match_battery') {
        if (typeof window.wpAutoMatchCompatibleBattery === 'function') window.wpAutoMatchCompatibleBattery('solución bloqueo', false);
        if (typeof window.populateStep3EquipmentSelectors === 'function') window.populateStep3EquipmentSelectors();
        if (typeof window.step3UpdateHardwareSelection === 'function') window.step3UpdateHardwareSelection();
      } else if (actionType === 'set_grid_3p') {
        if (window.solarProjectConfig) window.solarProjectConfig.gridSupply = 'three_phase';
        if (typeof window.wpSyncGridSupplyUI === 'function') window.wpSyncGridSupplyUI();
        if (typeof window.step3UpdateHardwareSelection === 'function') window.step3UpdateHardwareSelection();
      }
      if (typeof window.wpUpdateStep4Checklist === 'function') window.wpUpdateStep4Checklist();
    } catch (e) {
      console.warn('[RAVoltageCoordination] applyRecommendedFix error:', e);
    }
  }

  /**
   * Renderiza la tabla oficial para Memoria Técnica / Expediente de Legalización.
   */
  function renderDocTableHtml(report) {
    if (!report || !Array.isArray(report.checks) || report.checks.length === 0) return '';
    const rows = report.checks.map(ch => {
      const badge = ch.status === 'error'
        ? '<span style="color:#b91c1c;font-weight:800;">✗ NO CONFORME</span>'
        : (ch.status === 'warning'
          ? '<span style="color:#b45309;font-weight:800;">⚠ AVISO</span>'
          : '<span style="color:#15803d;font-weight:800;">✓ CONFORME</span>');
      return '<tr>' +
        '<td><strong>' + _esc(ch.equipment) + '</strong></td>' +
        '<td>' + _esc(ch.parameter) + '</td>' +
        '<td>' + _esc(ch.projectVal) + '</td>' +
        '<td>' + _esc(ch.limitVal) + '</td>' +
        '<td style="text-align:center;">' + badge + '</td>' +
      '</tr>';
    }).join('');

    const alertBox = report.errors.length > 0
      ? '<div class="warn" style="border-left-color:#dc2626;background:#fef2f2;color:#991b1b;"><strong>⛔ Conflictos de tensión detectados:</strong> ' + report.errors.map(_esc).join(' · ') + '</div>'
      : (report.warnings.length > 0
        ? '<div class="warn"><strong>⚠️ Observaciones de ventana de tensión:</strong> ' + report.warnings.map(_esc).join(' · ') + '</div>'
        : '');

    return '<h3>Coordinación de Tensiones de Trabajo por Equipo (IEC 62548 / REBT)</h3>' +
      alertBox +
      '<table>' +
        '<tr><th>Equipo</th><th>Parámetro de tensión</th><th>Valor proyecto</th><th>Límite admisible</th><th style="text-align:center;">Estado</th></tr>' +
        rows +
      '</table>';
  }

  const api = {
    evaluate,
    renderChecklistCardHtml,
    renderDocTableHtml,
    applyRecommendedFix,
    _inferBatteryVoltageRange,
    _inferInverterBatteryPort
  };

  root.RAVoltageCoordination = api;
  root.RA = root.RA || {};
  root.RA.VoltageCoordination = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
