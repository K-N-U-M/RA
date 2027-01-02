/**
 * js/consumption-simulator.js
 * Simulador interactivo de consumo con la instalación fotovoltaica proyectada.
 * Fase 1: Experiencia en directo (curva 24h, comparativa mensual por tramos, banco de electrodomésticos).
 * Fase 2: Integración comercial (hoja extra invierno/verano para propuesta y dossier PDF).
 */
(function (global) {
  'use strict';

  const MONTHS_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  // Factores estacionales de irradiación relativa en España (media = 1.0)
  const SOLAR_MONTH_FACTORS = [0.58, 0.72, 0.96, 1.12, 1.28, 1.38, 1.44, 1.34, 1.10, 0.86, 0.62, 0.52];
  const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  // Horas de salida y puesta del sol aproximadas por mes
  const SUN_WINDOWS = [
    [8.3, 18.0], [7.8, 18.7], [7.2, 19.3], [7.4, 20.8], [6.8, 21.4], [6.6, 21.8],
    [6.8, 21.7], [7.3, 21.1], [7.8, 20.2], [8.3, 19.3], [7.9, 17.9], [8.3, 17.7]
  ];

  // Tarifa 2.0TD España por defecto (€/kWh)
  const DEFAULT_TARIFF = {
    punta: 0.245,
    llano: 0.155,
    valle: 0.095,
    surplus: 0.075
  };

  // Banco de electrodomésticos en vivo
  const APPLIANCES = [
    { id: 'fridge', name: 'Nevera / Combi', kw: 0.18, icon: '❄️', defaultOn: true },
    { id: 'ac', name: 'Aire Acondicionado', kw: 1.80, icon: '🌬️', defaultOn: false },
    { id: 'oven', name: 'Horno Eléctrico', kw: 2.40, icon: '🔥', defaultOn: false },
    { id: 'vitro', name: 'Vitrocerámica', kw: 2.20, icon: '🍳', defaultOn: false },
    { id: 'washer', name: 'Lavadora', kw: 1.60, icon: '🧺', defaultOn: false },
    { id: 'thermo', name: 'Termo Eléctrico', kw: 1.50, icon: '🚿', defaultOn: false },
    { id: 'pool', name: 'Bomba Piscina', kw: 1.10, icon: '🏊', defaultOn: false },
    { id: 'ev', name: 'Cargador Coche EV', kw: 7.40, icon: '🚗', defaultOn: false }
  ];

  const state = {
    month: 6, // Julio por defecto (0-11)
    dayType: 'laborable', // 'laborable' | 'finde'
    activeAppliances: new Set(), // Vacío por defecto: la factura base ya incluye consumos habituales
    applianceHours: {
      fridge: 24,
      ac: 4,
      oven: 1,
      vitro: 1.5,
      washer: 2,
      thermo: 3,
      pool: 4,
      ev: 4
    },
    applianceStart: {
      fridge: 0,
      ac: 14,
      oven: 13,
      vitro: 13,
      washer: 10,
      thermo: 11,
      pool: 11,
      ev: 0
    },
    tariff: {
      punta: DEFAULT_TARIFF.punta,
      llano: DEFAULT_TARIFF.llano,
      valle: DEFAULT_TARIFF.valle,
      surplus: DEFAULT_TARIFF.surplus
    },
    includeInPdf: false,
    modalOpen: false
  };

  function getTramo20TD(hour, dayType) {
    if (dayType === 'finde') return 'valle';
    if ((hour >= 10 && hour < 14) || (hour >= 18 && hour < 22)) return 'punta';
    if ((hour >= 8 && hour < 10) || (hour >= 14 && hour < 18) || (hour >= 22 && hour < 24)) return 'llano';
    return 'valle';
  }

  function getProjectParams() {
    const cfg = global.solarProjectConfig || {};
    const cat = global.equipmentCatalog || {};
    const sim = global.solarSimState || {};

    // Potencia pico instalada real (kWp): priorizar paneles en cubierta sobre targetKwp obsoleto
    let kwp = 0;
    if (Array.isArray(global.simulatedPanelEntities) && global.simulatedPanelEntities.length > 0) {
      const mod = (cat.modules || []).find(m => m.id === cfg.selectedModuleId) || (cat.modules || [])[0];
      const wp = mod ? Number(mod.powerWp || mod.wp || 450) : 450;
      kwp = (global.simulatedPanelEntities.length * wp) / 1000;
    }
    if (!kwp) kwp = Number(cfg.totalKwp || cfg.targetKwp || 0);
    if (!kwp) kwp = 5.4;

    // Inversor
    const inv = (cat.inverters || []).find(i => i.id === cfg.selectedInverterId) || (cat.inverters || [])[0];
    const invCount = (cfg.autoSizing && cfg.autoSizing.inverters && cfg.autoSizing.inverters.count) || 1;
    const inverterKw = inv ? Number(inv.powerKw || inv.kw || 5) * invCount : 5.0;

    // Batería alineada exactamente con Paso 4 (sin inventar unidades si count === 0 o bat_none)
    const hasBatSelection = Boolean(cfg.selectedBatteryId && cfg.selectedBatteryId !== 'bat_none');
    const bat = hasBatSelection ? (cat.batteries || []).find(b => b.id === cfg.selectedBatteryId) : null;
    const rawBatCount = (cfg.autoSizing && cfg.autoSizing.batteries && typeof cfg.autoSizing.batteries.count === 'number')
      ? Math.max(0, Math.round(cfg.autoSizing.batteries.count))
      : (bat ? 1 : 0);
    const batCount = bat ? rawBatCount : 0;
    const unitBatKwh = bat ? Number(bat.capacityKwh || bat.kwh || bat.energyKwh || bat.capacity || 0) : 0;
    const batteryKwh = unitBatKwh * batCount;
    const hasBattery = batteryKwh > 0;
    const batteryName = bat ? (bat.name || [bat.brand, bat.model].filter(Boolean).join(' ') || 'Batería') : '';
    const batteryLabel = hasBattery ? `${batCount}× ${batteryName} (${batteryKwh.toFixed(1)} kWh)` : 'Sin batería (0 uds)';

    // Consumo mensual real de factura (si existe) o simulado
    const billArr = (cfg.billMonthlyConsumptionKWh && Array.isArray(cfg.billMonthlyConsumptionKWh.monthlyKWh) && cfg.billMonthlyConsumptionKWh.monthlyKWh.length === 12)
      ? cfg.billMonthlyConsumptionKWh.monthlyKWh.map(v => Math.max(0, Number(v) || 0))
      : null;
    const hasBill = Boolean(billArr && billArr.some(v => v > 0));

    const annualConsumptionKwh = hasBill
      ? billArr.reduce((a, b) => a + b, 0)
      : (Number(cfg.manualAnnualConsumptionKWh || 0) || 4800);

    const consFactors = [1.18, 1.08, 0.96, 0.88, 0.86, 0.98, 1.16, 1.14, 0.94, 0.88, 0.94, 1.00];
    const consSum = consFactors.reduce((a, b) => a + b, 0);
    const monthlyBillKwh = hasBill
      ? billArr
      : consFactors.map(f => (annualConsumptionKwh * f) / consSum);

    // Producción solar mensual (kWh)
    let monthlySolarKwh = null;
    if (!sim.annualHeatmapDirty && Array.isArray(sim.monthlyKwh) && sim.monthlyKwh.length === 12 && sim.monthlyKwh.some(v => v > 0)) {
      monthlySolarKwh = sim.monthlyKwh.map(Number);
    } else {
      const annualEst = kwp * 1550;
      const sumF = SOLAR_MONTH_FACTORS.reduce((a, b) => a + b, 0);
      monthlySolarKwh = SOLAR_MONTH_FACTORS.map(f => (annualEst * f) / sumF);
    }

    // Producción eólica mensual (kWh) alineada con window.windParkSummary (SSOT)
    let monthlyWindKwh = new Array(12).fill(0);
    const wPark = global.windParkSummary;
    if (wPark && Array.isArray(wPark.monthlyKwh) && wPark.monthlyKwh.length === 12 && wPark.monthlyKwh.some(v => v > 0)) {
      monthlyWindKwh = wPark.monthlyKwh.map(v => Math.max(0, Number(v) || 0));
    } else if (Array.isArray(sim.monthlyWindKwh) && sim.monthlyWindKwh.length === 12) {
      monthlyWindKwh = sim.monthlyWindKwh.map(v => Math.max(0, Number(v) || 0));
    } else if (global.windSimState && Array.isArray(global.windSimState.monthlyKwh) && global.windSimState.monthlyKwh.length === 12) {
      monthlyWindKwh = global.windSimState.monthlyKwh.map(v => Math.max(0, Number(v) || 0));
    }

    const surplusPrice = (typeof cfg.customSurplusPriceEur === 'number' && cfg.customSurplusPriceEur > 0)
      ? cfg.customSurplusPriceEur
      : DEFAULT_TARIFF.surplus;

    return {
      kwp,
      inverterKw,
      batteryKwh: hasBattery ? batteryKwh : 0,
      batteryCount: batCount,
      batteryLabel,
      hasBill,
      annualConsumptionKwh,
      monthlyBillKwh,
      monthlySolarKwh,
      monthlyWindKwh,
      tariff: {
        punta: Number.isFinite(Number(state.tariff.punta)) && Number(state.tariff.punta) >= 0 ? Number(state.tariff.punta) : DEFAULT_TARIFF.punta,
        llano: Number.isFinite(Number(state.tariff.llano)) && Number(state.tariff.llano) >= 0 ? Number(state.tariff.llano) : DEFAULT_TARIFF.llano,
        valle: Number.isFinite(Number(state.tariff.valle)) && Number(state.tariff.valle) >= 0 ? Number(state.tariff.valle) : DEFAULT_TARIFF.valle,
        surplus: Number.isFinite(Number(state.tariff.surplus)) && Number(state.tariff.surplus) >= 0 ? Number(state.tariff.surplus) : surplusPrice
      }
    };
  }

  function simulate24h(monthIdx, dayType, includeAppliances, preloadedParams) {
    const params = preloadedParams || getProjectParams();
    const daysInMonth = DAYS_IN_MONTH[monthIdx];
    const labDays = Math.round(daysInMonth * (5 / 7));
    const finDays = daysInMonth - labDays;
    // Normalización exacta para que la media ponderada laborable/finde coincida al kWh con la factura mensual
    const rawLab = 0.96;
    const rawFin = 1.12;
    const weightedAvg = (labDays * rawLab + finDays * rawFin) / daysInMonth;
    const dayFactor = (dayType === 'finde' ? rawFin : rawLab) / weightedAvg;

    const dailySolarKwh = params.monthlySolarKwh[monthIdx] / daysInMonth;
    const dailyWindKwh = (params.monthlyWindKwh[monthIdx] || 0) / daysInMonth;
    const dailyBaseKwh = (params.monthlyBillKwh[monthIdx] / daysInMonth) * dayFactor;

    const [sunrise, sunset] = SUN_WINDOWS[monthIdx];
    const solarRaw = [];
    let solarSum = 0;
    for (let h = 0; h < 24; h++) {
      const mid = h + 0.5;
      let val = 0;
      if (mid > sunrise && mid < sunset) {
        const x = (mid - sunrise) / (sunset - sunrise);
        val = Math.sin(x * Math.PI);
      }
      solarRaw.push(val);
      solarSum += val;
    }

    // Perfil horario residencial típico
    const loadProfile = [
      0.28, 0.24, 0.22, 0.22, 0.24, 0.30, 0.48, 0.72,
      0.85, 0.78, 0.74, 0.76, 0.88, 1.05, 0.98, 0.82,
      0.78, 0.86, 1.02, 1.24, 1.38, 1.32, 0.95, 0.52
    ];
    const loadSum = loadProfile.reduce((a, b) => a + b, 0);

    // Precalcular carga horaria de electrodomésticos y pico simultáneo real
    const appLoads = new Array(24).fill(0);
    let peakExtraKw = 0;
    let extraDailyKwh = 0;
    if (includeAppliances) {
      for (let h = 0; h < 24; h++) {
        let sumH = 0;
        APPLIANCES.forEach(app => {
          if (!state.activeAppliances.has(app.id)) return;
          const hrs = Math.max(0.5, Math.min(24, Number(state.applianceHours[app.id] || 2)));
          if (hrs >= 24) {
            sumH += app.kw;
          } else {
            const startH = Number(state.applianceStart[app.id] ?? 10);
            const relH = (h - startH + 24) % 24;
            if (relH < hrs) {
              sumH += app.kw * Math.min(1, hrs - relH);
            }
          }
        });
        appLoads[h] = sumH;
        if (sumH > peakExtraKw) peakExtraKw = sumH;
        extraDailyKwh += sumH;
      }
    }

    const batCap = params.batteryKwh;
    const minSoc = batCap * 0.1;
    const chargeEff = 0.95;
    let socKwh = batCap * 0.5;
    let hours = [];
    let totals = {};

    // 2 pasadas: la primera lleva la batería a régimen permanente periódico; la segunda registra el día final
    for (let pass = 0; pass < (batCap > 0 ? 2 : 1); pass++) {
      hours = [];
      totals = {
        solar: 0,
        wind: 0,
        gen: 0,
        load: 0,
        solarDirect: 0,
        batCharge: 0,
        batDischarge: 0,
        gridImport: 0,
        surplus: 0
      };

      for (let h = 0; h < 24; h++) {
        const solarH = solarSum > 0 ? (dailySolarKwh * solarRaw[h]) / solarSum : 0;
        const windH = dailyWindKwh / 24;
        const gen = solarH + windH;
        const baseLoad = (dailyBaseKwh * loadProfile[h]) / loadSum;
        const totalLoad = baseLoad + appLoads[h];

        const solarDirect = Math.min(gen, totalLoad);
        let remainingLoad = totalLoad - solarDirect;
        let availSurplus = gen - solarDirect;

        let batCharge = 0;
        let batDischarge = 0;

        if (batCap > 0) {
          if (availSurplus > 0 && socKwh < batCap) {
            const maxStore = (batCap - socKwh) / chargeEff;
            batCharge = Math.min(availSurplus, maxStore, params.inverterKw);
            socKwh += batCharge * chargeEff;
            availSurplus -= batCharge;
          }
          if (remainingLoad > 0 && socKwh > minSoc) {
            batDischarge = Math.min(remainingLoad, socKwh - minSoc, params.inverterKw);
            socKwh -= batDischarge;
            remainingLoad -= batDischarge;
          }
        }

        const surplus = Math.max(0, availSurplus);
        const gridImport = Math.max(0, remainingLoad);
        const socPct = batCap > 0 ? Math.round((socKwh / batCap) * 100) : 0;
        const tramo = getTramo20TD(h, dayType);

        totals.solar += solarH;
        totals.wind += windH;
        totals.gen += gen;
        totals.load += totalLoad;
        totals.solarDirect += solarDirect;
        totals.batCharge += batCharge;
        totals.batDischarge += batDischarge;
        totals.gridImport += gridImport;
        totals.surplus += surplus;

        hours.push({
          hour: h,
          tramo,
          solar: gen,
          solarOnly: solarH,
          windOnly: windH,
          totalLoad,
          solarDirect,
          batDischarge,
          batCharge,
          gridImport,
          surplus,
          socPct
        });
      }
    }

    return { hours, params, extraKw: peakExtraKw, extraDailyKwh, totals };
  }

  function computeMonthlyComparison(preloadedParams) {
    const params = preloadedParams || getProjectParams();
    const months = [];
    let totalBeforeEur = 0;
    let totalAfterEur = 0;
    let totalSurplusKwh = 0;
    const totalTramosBefore = { punta: 0, llano: 0, valle: 0 };
    const totalTramosAfter = { punta: 0, llano: 0, valle: 0 };

    for (let m = 0; m < 12; m++) {
      const days = DAYS_IN_MONTH[m];
      const simLab = simulate24h(m, 'laborable', false, params);
      const simFin = simulate24h(m, 'finde', false, params);

      const tramosBefore = { punta: 0, llano: 0, valle: 0 };
      const tramosAfter = { punta: 0, llano: 0, valle: 0 };
      let surplusKwh = 0;

      const labDays = Math.round(days * (5 / 7));
      const finDays = days - labDays;

      simLab.hours.forEach(h => {
        tramosBefore[h.tramo] += h.totalLoad * labDays;
        tramosAfter[h.tramo] += h.gridImport * labDays;
        surplusKwh += h.surplus * labDays;
      });
      simFin.hours.forEach(h => {
        tramosBefore[h.tramo] += h.totalLoad * finDays;
        tramosAfter[h.tramo] += h.gridImport * finDays;
        surplusKwh += h.surplus * finDays;
      });

      totalTramosBefore.punta += tramosBefore.punta;
      totalTramosBefore.llano += tramosBefore.llano;
      totalTramosBefore.valle += tramosBefore.valle;
      totalTramosAfter.punta += tramosAfter.punta;
      totalTramosAfter.llano += tramosAfter.llano;
      totalTramosAfter.valle += tramosAfter.valle;

      const eurBefore =
        tramosBefore.punta * params.tariff.punta +
        tramosBefore.llano * params.tariff.llano +
        tramosBefore.valle * params.tariff.valle;

      const eurGridAfter =
        tramosAfter.punta * params.tariff.punta +
        tramosAfter.llano * params.tariff.llano +
        tramosAfter.valle * params.tariff.valle;

      const eurAfter = Math.max(0, eurGridAfter - surplusKwh * params.tariff.surplus);

      totalBeforeEur += eurBefore;
      totalAfterEur += eurAfter;
      totalSurplusKwh += surplusKwh;

      months.push({
        monthIdx: m,
        name: MONTHS_ES[m].slice(0, 3),
        eurBefore,
        eurAfter,
        tramosBefore,
        tramosAfter,
        surplusKwh
      });
    }

    return { months, totalBeforeEur, totalAfterEur, totalSurplusKwh, totalTramosBefore, totalTramosAfter };
  }

  function compute24hMaxKwh(simResult) {
    return Math.max(
      1.5,
      ...simResult.hours.map(h => Math.max(h.totalLoad, h.solar, h.solarDirect + h.batDischarge + h.gridImport + h.batCharge + h.surplus))
    ) * 1.08;
  }

  function render24hSvg(simResult, forcedMaxKwh) {
    const W = 680;
    const H = 230;
    const padL = 42;
    const padR = 42;
    const padT = 18;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxKwh = (typeof forcedMaxKwh === 'number' && forcedMaxKwh > 0)
      ? forcedMaxKwh
      : compute24hMaxKwh(simResult);

    const barW = (plotW / 24) * 0.72;
    const stepX = plotW / 24;

    let bars = '';
    let loadPoints = [];
    let socPoints = [];

    // Guías horizontales sutiles
    const yMid = (padT + plotH * 0.5).toFixed(1);
    const yTop = padT.toFixed(1);
    bars += `<line x1="${padL}" y1="${yMid}" x2="${W - padR}" y2="${yMid}" stroke="#1E293B" stroke-width="1" stroke-dasharray="3 3"/>`;
    bars += `<line x1="${padL}" y1="${yTop}" x2="${W - padR}" y2="${yTop}" stroke="#1E293B" stroke-width="1" stroke-dasharray="3 3"/>`;

    simResult.hours.forEach((h, i) => {
      const x = padL + i * stepX + (stepX - barW) / 2;
      const cx = padL + i * stepX + stepX / 2;

      const hSolar = (h.solarDirect / maxKwh) * plotH;
      const hBat = (h.batDischarge / maxKwh) * plotH;
      const hGrid = (h.gridImport / maxKwh) * plotH;
      const hCharge = (h.batCharge / maxKwh) * plotH;
      const hSurp = (h.surplus / maxKwh) * plotH;

      let y = padT + plotH;
      if (hSolar > 0.5) {
        y -= hSolar;
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${hSolar.toFixed(1)}" fill="#F59E0B" rx="1"/>`;
      }
      if (hBat > 0.5) {
        y -= hBat;
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${hBat.toFixed(1)}" fill="#10B981" rx="1"/>`;
      }
      if (hGrid > 0.5) {
        y -= hGrid;
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${hGrid.toFixed(1)}" fill="#EF4444" rx="1"/>`;
      }
      if (hCharge > 0.5) {
        y -= hCharge;
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${hCharge.toFixed(1)}" fill="#8B5CF6" opacity="0.82" rx="1"/>`;
      }
      if (hSurp > 0.5) {
        y -= hSurp;
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${hSurp.toFixed(1)}" fill="#38BDF8" opacity="0.85" rx="1"/>`;
      }

      const yLoad = padT + plotH - (h.totalLoad / maxKwh) * plotH;
      loadPoints.push(`${cx.toFixed(1)},${yLoad.toFixed(1)}`);

      const ySoc = padT + plotH - (h.socPct / 100) * plotH;
      socPoints.push(`${cx.toFixed(1)},${ySoc.toFixed(1)}`);

      // Tooltip interactivo por hora
      const tip = `${String(h.hour).padStart(2, '0')}h (${h.tramo}) · Consumo: ${h.totalLoad.toFixed(2)} kWh · Gen: ${h.solar.toFixed(2)} kWh · Carga bat: ${h.batCharge.toFixed(2)} · Excedente: ${h.surplus.toFixed(2)} · Red: ${h.gridImport.toFixed(2)} · SOC: ${h.socPct}%`;
      bars += `<rect x="${(padL + i * stepX).toFixed(1)}" y="${padT}" width="${stepX.toFixed(1)}" height="${plotH}" fill="transparent"><title>${tip}</title></rect>`;

      if (i % 3 === 0) {
        bars += `<text x="${cx.toFixed(1)}" y="${H - 8}" fill="#94A3B8" font-size="9" text-anchor="middle">${String(h.hour).padStart(2, '0')}h</text>`;
      }
    });

    const hasBat = simResult.params && simResult.params.batteryKwh > 0;
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#0F172A;border-radius:8px;border:1px solid #1E293B;">
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="1"/>
        <text x="6" y="${padT + 8}" fill="#94A3B8" font-size="9">${maxKwh.toFixed(1)} kW</text>
        <text x="6" y="${padT + plotH * 0.5 + 3}" fill="#64748B" font-size="8">${(maxKwh / 2).toFixed(1)} kW</text>
        ${hasBat ? `<text x="${W - 6}" y="${padT + 8}" fill="#A78BFA" font-size="9" text-anchor="end">100% Bat</text><text x="${W - 6}" y="${padT + plotH * 0.5 + 3}" fill="#6D28D9" font-size="8" text-anchor="end">50%</text>` : ''}
        ${bars}
        <polyline fill="none" stroke="#F8FAFC" stroke-width="2" points="${loadPoints.join(' ')}"/>
        ${hasBat ? `<polyline fill="none" stroke="#C4B5FD" stroke-width="2" stroke-dasharray="4 3" points="${socPoints.join(' ')}"/>` : ''}
      </svg>
    `;
  }

  function renderMonthlySvg(comp) {
    const W = 680;
    const H = 205;
    const padL = 42;
    const padR = 14;
    const padT = 22;
    const padB = 36;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxEur = Math.max(40, ...comp.months.map(m => m.eurBefore));
    const groupW = plotW / 12;
    const barW = groupW * 0.34;

    let bars = '';
    comp.months.forEach((m, i) => {
      const gx = padL + i * groupW;
      const cx = gx + groupW / 2;
      const h1 = (m.eurBefore / maxEur) * plotH;
      const h2 = (m.eurAfter / maxEur) * plotH;
      const y1 = padT + plotH - h1;
      const y2 = padT + plotH - h2;
      const kwhMes = Math.round(m.tramosBefore.punta + m.tramosBefore.llano + m.tramosBefore.valle);
      const tip = `${MONTHS_ES[m.monthIdx]} · Consumo: ${kwhMes} kWh · Antes: ${m.eurBefore.toFixed(1)}€ · Después: ${m.eurAfter.toFixed(1)}€ · Excedentes: ${Math.round(m.surplusKwh)} kWh`;
      bars += `<g><title>${tip}</title>`;
      bars += `<rect x="${(gx + 3).toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${h1.toFixed(1)}" fill="#EF4444" opacity="0.85" rx="2"/>`;
      bars += `<rect x="${(gx + 5 + barW).toFixed(1)}" y="${y2.toFixed(1)}" width="${barW.toFixed(1)}" height="${h2.toFixed(1)}" fill="#10B981" rx="2"/>`;
      bars += `<text x="${(gx + 3 + barW / 2).toFixed(1)}" y="${Math.max(11, y1 - 3).toFixed(1)}" fill="#FCA5A5" font-size="7.5" text-anchor="middle">${Math.round(m.eurBefore)}€</text>`;
      bars += `<text x="${(gx + 5 + barW * 1.5).toFixed(1)}" y="${Math.max(11, y2 - 3).toFixed(1)}" fill="#6EE7B7" font-size="7.5" text-anchor="middle">${Math.round(m.eurAfter)}€</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${H - 18}" fill="#E2E8F0" font-size="9" font-weight="600" text-anchor="middle">${m.name}</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${H - 6}" fill="#94A3B8" font-size="7.5" text-anchor="middle">${kwhMes} kWh</text>`;
      bars += `</g>`;
    });

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#0F172A;border-radius:8px;border:1px solid #1E293B;">
        <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${W - padR}" y2="${padT + plotH * 0.5}" stroke="#1E293B" stroke-width="1" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="1"/>
        <text x="6" y="${padT + 8}" fill="#94A3B8" font-size="9">${Math.round(maxEur)} €</text>
        ${bars}
      </svg>
    `;
  }

  function formatAutonomy(batteryKwh, activeKw) {
    if (!batteryKwh || batteryKwh <= 0) return 'Sin batería física';
    const loadKw = Math.max(0.25, activeKw);
    const totalHours = (batteryKwh * 0.9) / loadKw;
    const h = Math.floor(totalHours);
    const m = Math.round((totalHours - h) * 60);
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }

  function interpolateSim24h(fromSim, toSim, t) {
    const hours = toSim.hours.map((toH, i) => {
      const fromH = (fromSim && fromSim.hours && fromSim.hours[i]) || toH;
      const lerp = (a, b) => a + (b - a) * t;
      return {
        hour: toH.hour,
        tramo: toH.tramo,
        solar: lerp(fromH.solar, toH.solar),
        solarOnly: lerp(fromH.solarOnly || 0, toH.solarOnly || 0),
        windOnly: lerp(fromH.windOnly || 0, toH.windOnly || 0),
        totalLoad: lerp(fromH.totalLoad, toH.totalLoad),
        solarDirect: lerp(fromH.solarDirect, toH.solarDirect),
        batDischarge: lerp(fromH.batDischarge, toH.batDischarge),
        batCharge: lerp(fromH.batCharge, toH.batCharge),
        gridImport: lerp(fromH.gridImport, toH.gridImport),
        surplus: lerp(fromH.surplus, toH.surplus),
        socPct: Math.round(lerp(fromH.socPct, toH.socPct))
      };
    });
    return { hours, params: toSim.params };
  }

  function animate24hChart(fromSim, toSim, durationMs) {
    if (state._animRafId) {
      cancelAnimationFrame(state._animRafId);
      state._animRafId = null;
    }
    const wrap = document.getElementById('ra-sim-24h-chart-wrap');
    if (!wrap || !fromSim || !toSim || typeof requestAnimationFrame !== 'function') {
      state._lastRenderedSim = toSim;
      state._lastMaxKwh = compute24hMaxKwh(toSim);
      if (wrap) wrap.innerHTML = render24hSvg(toSim);
      return;
    }

    const fromMax = state._lastMaxKwh || compute24hMaxKwh(fromSim);
    const toMax = compute24hMaxKwh(toSim);
    const startTs = performance.now();
    const dur = Math.max(100, durationMs || 1000);

    function frame(now) {
      const wrapLive = document.getElementById('ra-sim-24h-chart-wrap');
      if (!wrapLive || !state.modalOpen) {
        state._animRafId = null;
        return;
      }
      const rawT = Math.min(1, (now - startTs) / dur);
      const easeT = 1 - Math.pow(1 - rawT, 3); // Cubic ease-out
      const interp = interpolateSim24h(fromSim, toSim, easeT);
      const interpMax = fromMax + (toMax - fromMax) * easeT;
      state._lastRenderedSim = interp;
      state._lastMaxKwh = interpMax;
      wrapLive.innerHTML = render24hSvg(interp, interpMax);

      if (rawT < 1) {
        state._animRafId = requestAnimationFrame(frame);
      } else {
        state._animRafId = null;
        state._lastRenderedSim = toSim;
        state._lastMaxKwh = toMax;
        wrapLive.innerHTML = render24hSvg(toSim, toMax);
      }
    }

    state._animRafId = requestAnimationFrame(frame);
  }

  function renderModalContent(options) {
    const container = document.getElementById('ra-consumption-sim-body');
    if (!container) return;

    const shouldAnimate = Boolean(options && options.animate24h && state._lastRenderedSim);
    const fromSim = shouldAnimate ? state._lastRenderedSim : null;

    const params = getProjectParams();
    const sim = simulate24h(state.month, state.dayType, true, params);
    const comp = computeMonthlyComparison(params);
    const savingsEur = Math.max(0, comp.totalBeforeEur - comp.totalAfterEur);
    const invPct = Math.min(100, Math.round((sim.extraKw / Math.max(1, sim.params.inverterKw)) * 100));
    const overInverter = sim.extraKw > sim.params.inverterKw;
    const initial24hSvg = shouldAnimate
      ? render24hSvg(fromSim, state._lastMaxKwh || compute24hMaxKwh(fromSim))
      : render24hSvg(sim);

    const monthOptions = MONTHS_ES.map((m, i) =>
      `<option value="${i}" ${i === state.month ? 'selected' : ''}>${m}</option>`
    ).join('');

    const hourChoices = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 24];
    const startChoices = Array.from({ length: 24 }, (_, i) => i);
    const applianceButtons = APPLIANCES.map(app => {
      const on = state.activeAppliances.has(app.id);
      const curH = Number(state.applianceHours[app.id] || 2);
      const curS = Number(state.applianceStart[app.id] ?? 10);
      const opts = hourChoices.map(hVal =>
        `<option value="${hVal}" ${curH === hVal ? 'selected' : ''}>${hVal}h</option>`
      ).join('');
      const startOpts = startChoices.map(sVal =>
        `<option value="${sVal}" ${curS === sVal ? 'selected' : ''}>${String(sVal).padStart(2, '0')}h</option>`
      ).join('');
      const is24h = curH >= 24;
      return `
        <div style="display:flex;align-items:center;gap:4px;">
          <button type="button" onclick="window.RAConsumptionSim.toggleAppliance('${app.id}')"
            style="flex:1;display:flex;align-items:center;justify-content:space-between;padding:5px 7px;border-radius:6px;cursor:pointer;font-size:11px;border:1px solid ${on ? '#38BDF8' : '#334155'};background:${on ? 'rgba(56,189,248,0.16)' : '#1E293B'};color:${on ? '#F8FAFC' : '#94A3B8'};">
            <span>${app.icon} ${app.name}</span>
            <strong style="color:${on ? '#38BDF8' : '#64748B'};">${app.kw.toFixed(2)}</strong>
          </button>
          <select ${is24h ? 'disabled' : ''} onchange="window.RAConsumptionSim.setApplianceStart('${app.id}', this.value)" title="${is24h ? 'Funciona todo el día (24h)' : 'Hora de inicio'}"
            style="width:52px;padding:5px 2px;border-radius:6px;font-size:10px;background:#0F172A;color:#38BDF8;border:1px solid ${on && !is24h ? '#38BDF8' : '#334155'};opacity:${is24h ? '0.45' : '1'};">
            ${startOpts}
          </select>
          <select onchange="window.RAConsumptionSim.setApplianceHours('${app.id}', this.value)" title="Duración (horas/día)"
            style="width:48px;padding:5px 2px;border-radius:6px;font-size:10px;background:#0F172A;color:#E2E8F0;border:1px solid ${on ? '#38BDF8' : '#334155'};">
            ${opts}
          </select>
        </div>
      `;
    }).join('');

    const savingsPct = comp.totalBeforeEur > 0 ? Math.round((savingsEur / comp.totalBeforeEur) * 100) : 0;
    const autonomyRefKw = Math.max(sim.extraKw, sim.totals.load / 24);

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:10px;padding:10px;background:#0F172A;border-radius:8px;border:1px solid #1E293B;">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <label style="font-size:11px;color:#94A3B8;">Mes:
            <select onchange="window.RAConsumptionSim.setMonth(this.value)" style="background:#1E293B;color:#F8FAFC;border:1px solid #334155;border-radius:5px;padding:4px 8px;font-size:11px;">
              ${monthOptions}
            </select>
          </label>
          <button type="button" onclick="window.RAConsumptionSim.setDayType('laborable')" style="padding:4px 10px;border-radius:5px;font-size:11px;cursor:pointer;border:1px solid ${state.dayType === 'laborable' ? '#38BDF8' : '#334155'};background:${state.dayType === 'laborable' ? '#0284C7' : '#1E293B'};color:#fff;">Laborable</button>
          <button type="button" onclick="window.RAConsumptionSim.setDayType('finde')" style="padding:4px 10px;border-radius:5px;font-size:11px;cursor:pointer;border:1px solid ${state.dayType === 'finde' ? '#38BDF8' : '#334155'};background:${state.dayType === 'finde' ? '#0284C7' : '#1E293B'};color:#fff;">Fin de semana</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span style="font-size:11px;color:#F87171;">Sin FV: <strong>${Math.round(comp.totalBeforeEur)} €/año</strong></span>
          <span style="font-size:11px;color:#38BDF8;">Con FV: <strong>${Math.round(comp.totalAfterEur)} €/año</strong></span>
          <span style="font-size:11px;color:#10B981;font-weight:700;background:rgba(16,185,129,0.14);padding:3px 8px;border-radius:5px;">Ahorro: ${Math.round(savingsEur)} €/año (${savingsPct}%)</span>
          <button type="button" onclick="window.RAConsumptionSim.togglePdfExport()" style="padding:5px 11px;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;border:1px solid ${state.includeInPdf ? '#10B981' : '#F59E0B'};background:${state.includeInPdf ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.18)'};color:${state.includeInPdf ? '#34D399' : '#FBBF24'};">
            ${state.includeInPdf ? '✅ Incluido en Propuesta y Dossier PDF' : '📄 Volcar comparativa a Propuesta y Dossier PDF'}
          </button>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px;padding:8px 10px;background:#0F172A;border-radius:8px;border:1px solid #1E293B;font-size:11px;color:#94A3B8;">
        <span style="font-weight:600;color:#E2E8F0;">💶 Precio electricidad (€/kWh):</span>
        <label>Punta: <input type="number" step="0.005" min="0" value="${state.tariff.punta}" onchange="window.RAConsumptionSim.setTariff('punta', this.value)" style="width:66px;background:#1E293B;color:#F8FAFC;border:1px solid #334155;border-radius:4px;padding:2px 5px;font-size:11px;"></label>
        <label>Llano: <input type="number" step="0.005" min="0" value="${state.tariff.llano}" onchange="window.RAConsumptionSim.setTariff('llano', this.value)" style="width:66px;background:#1E293B;color:#F8FAFC;border:1px solid #334155;border-radius:4px;padding:2px 5px;font-size:11px;"></label>
        <label>Valle: <input type="number" step="0.005" min="0" value="${state.tariff.valle}" onchange="window.RAConsumptionSim.setTariff('valle', this.value)" style="width:66px;background:#1E293B;color:#F8FAFC;border:1px solid #334155;border-radius:4px;padding:2px 5px;font-size:11px;"></label>
        <label>Excedente: <input type="number" step="0.005" min="0" value="${state.tariff.surplus}" onchange="window.RAConsumptionSim.setTariff('surplus', this.value)" style="width:66px;background:#1E293B;color:#38BDF8;border:1px solid #334155;border-radius:4px;padding:2px 5px;font-size:11px;"></label>
        <button type="button" onclick="window.RAConsumptionSim.resetTariffToBill()" title="Restablecer precios desde la factura" style="margin-left:auto;padding:2px 8px;border-radius:4px;font-size:10px;cursor:pointer;background:#1E293B;color:#94A3B8;border:1px solid #334155;">↺ Factura</button>
      </div>

      <div style="display:grid;grid-template-columns:2fr 1fr;gap:14px;">
        <div>
          <div style="font-size:11px;font-weight:600;color:#E2E8F0;margin-bottom:6px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;">
            <span>Curva Horaria 24h — ${MONTHS_ES[state.month]} (${state.dayType})</span>
            <span style="font-size:10px;color:#94A3B8;">🟡 Solar · 🟢 Desc. bat · 🟣 Carga bat · 🔵 Excedente · 🔴 Red · ⚪ Consumo</span>
          </div>
          <div id="ra-sim-24h-chart-wrap">${initial24hSvg}</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;margin-top:6px;padding:6px 10px;background:#0F172A;border:1px solid #1E293B;border-radius:6px;font-size:10px;color:#94A3B8;">
            <span>Gen: <strong style="color:#FBBF24;">${sim.totals.gen.toFixed(1)} kWh</strong></span>
            <span>Consumo: <strong style="color:#F8FAFC;">${sim.totals.load.toFixed(1)} kWh</strong></span>
            <span>Directo: <strong style="color:#F59E0B;">${sim.totals.solarDirect.toFixed(1)} kWh</strong></span>
            <span>Carga bat: <strong style="color:#A78BFA;">${sim.totals.batCharge.toFixed(1)} kWh</strong></span>
            <span>Excedentes: <strong style="color:#38BDF8;">${sim.totals.surplus.toFixed(1)} kWh</strong></span>
            <span>Red: <strong style="color:#F87171;">${sim.totals.gridImport.toFixed(1)} kWh</strong></span>
          </div>

          <div style="font-size:11px;font-weight:600;color:#E2E8F0;margin:10px 0 6px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <span>Comparativa Mensual: Factura (Antes) vs. FV + Batería + Eólica (Después) · Exced./año: <strong style="color:#38BDF8;">${Math.round(comp.totalSurplusKwh)} kWh</strong></span>
            <span style="font-size:10px;padding:2px 7px;border-radius:4px;font-weight:600;${sim.params.hasBill ? 'background:rgba(16,185,129,0.15);color:#34D399;border:1px solid rgba(16,185,129,0.35);' : 'background:rgba(245,158,11,0.15);color:#FBBF24;border:1px solid rgba(245,158,11,0.35);'}">
              ${sim.params.hasBill ? '📄 Datos reales de factura' : '⚠️ Consumo simulado (sin factura)'}
            </span>
          </div>
          ${renderMonthlySvg(comp)}
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px;font-size:10px;">
            ${['punta', 'llano', 'valle'].map(t => {
              const b = comp.totalTramosBefore[t];
              const a = comp.totalTramosAfter[t];
              const pct = b > 0 ? Math.round(((b - a) / b) * 100) : 0;
              const col = t === 'punta' ? '#F87171' : (t === 'llano' ? '#FBBF24' : '#34D399');
              const label = t === 'punta' ? 'Punta' : (t === 'llano' ? 'Llano' : 'Valle');
              return `<div style="background:#0F172A;border:1px solid #1E293B;border-radius:6px;padding:5px 8px;display:flex;justify-content:space-between;align-items:center;">
                <span style="color:${col};font-weight:700;">${label}</span>
                <span style="color:#CBD5E1;">${Math.round(b)} → <strong style="color:#F8FAFC;">${Math.round(a)} kWh</strong> <span style="color:#10B981;">(-${pct}%)</span></span>
              </div>`;
            }).join('')}
          </div>
        </div>

        <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11px;font-weight:700;color:#F8FAFC;">⚡ Cargas Extra en Vivo (sobre factura)</div>
          <div style="font-size:10px;color:${overInverter ? '#F87171' : '#94A3B8'};display:flex;justify-content:space-between;">
            <span>Pico simultáneo: <strong>${sim.extraKw.toFixed(2)} kW</strong></span>
            <span>Lím: <strong>${sim.params.inverterKw.toFixed(1)} kW</strong></span>
          </div>
          <div style="height:6px;background:#1E293B;border-radius:4px;overflow:hidden;">
            <div style="height:100%;width:${invPct}%;background:${overInverter ? '#EF4444' : '#38BDF8'};transition:width 0.2s;"></div>
          </div>
          <div style="font-size:10px;color:#94A3B8;display:flex;justify-content:space-between;">
            <span>Extra añadido/día: <strong style="color:#E2E8F0;">+${sim.extraDailyKwh.toFixed(1)} kWh</strong></span>
            <span>(0 = factura base)</span>
          </div>
          <div style="font-size:11px;color:#A78BFA;background:rgba(167,139,250,0.1);padding:6px 8px;border-radius:6px;border:1px solid rgba(167,139,250,0.25);">
            <div>🔋 <strong>${sim.params.batteryLabel}</strong></div>
            <div style="font-size:10px;color:#C4B5FD;margin-top:2px;">Autonomía @ ${autonomyRefKw.toFixed(2)} kW: <strong>${formatAutonomy(sim.params.batteryKwh, autonomyRefKw)}</strong></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr;gap:5px;">
            ${applianceButtons}
          </div>
        </div>
      </div>
    `;

    if (shouldAnimate) {
      animate24hChart(fromSim, sim, 1000);
    } else {
      if (state._animRafId) {
        cancelAnimationFrame(state._animRafId);
        state._animRafId = null;
      }
      state._lastRenderedSim = sim;
      state._lastMaxKwh = compute24hMaxKwh(sim);
    }
  }

  function ensureModal() {
    if (document.getElementById('ra-consumption-sim-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'ra-consumption-sim-modal';
    modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.82);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="width:min(1080px,96vw);max-height:92vh;overflow-y:auto;background:#1E293B;border:1px solid #334155;border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,0.6);color:#F8FAFC;font-family:Inter,system-ui,sans-serif;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #334155;">
          <div style="font-size:14px;font-weight:700;">⚡ Simulador de Consumo con Instalación Proyectada</div>
          <button type="button" onclick="window.RAConsumptionSim.close()" style="background:#334155;color:#F8FAFC;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;">✕ Cerrar</button>
        </div>
        <div id="ra-consumption-sim-body" style="padding:14px 16px;"></div>
      </div>
    `;
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) close();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.modalOpen) close();
    });
    document.body.appendChild(modal);
  }

  function syncTariffFromBill() {
    if (state.tariffEdited) return;
    const p1El = document.getElementById('bill-edit-price-p1');
    const p3El = document.getElementById('bill-edit-price-p3');
    const p1 = p1El ? Number(p1El.value) : 0;
    const p3 = p3El ? Number(p3El.value) : 0;
    if (p1 > 0) state.tariff.punta = p1;
    if (p3 > 0) state.tariff.valle = p3;
    if (p1 > 0 && p3 > 0) state.tariff.llano = Number(((p1 + p3) / 2).toFixed(3));
    const cfg = global.solarProjectConfig || {};
    if (typeof cfg.customSurplusPriceEur === 'number' && cfg.customSurplusPriceEur > 0) {
      state.tariff.surplus = cfg.customSurplusPriceEur;
    }
  }

  function open() {
    syncTariffFromBill();
    ensureModal();
    const modal = document.getElementById('ra-consumption-sim-modal');
    if (modal) {
      modal.style.display = 'flex';
      state.modalOpen = true;
      renderModalContent();
    }
  }

  function close() {
    if (state._animRafId) {
      cancelAnimationFrame(state._animRafId);
      state._animRafId = null;
    }
    const modal = document.getElementById('ra-consumption-sim-modal');
    if (modal) modal.style.display = 'none';
    state.modalOpen = false;
  }

  function setMonth(m) {
    state.month = Math.max(0, Math.min(11, Number(m) || 0));
    renderModalContent();
  }

  function setDayType(dt) {
    state.dayType = dt === 'finde' ? 'finde' : 'laborable';
    renderModalContent();
  }

  function toggleAppliance(id) {
    if (state.activeAppliances.has(id)) state.activeAppliances.delete(id);
    else state.activeAppliances.add(id);
    renderModalContent({ animate24h: true });
  }

  function togglePdfExport() {
    state.includeInPdf = !state.includeInPdf;
    global.raSimIncludeInPdf = state.includeInPdf;
    if (typeof global.showToast === 'function') {
      global.showToast(
        state.includeInPdf
          ? 'Comparativa de consumo activada para Propuesta y Dossier PDF'
          : 'Comparativa de consumo desactivada del PDF',
        'info'
      );
    }
    renderModalContent();
  }

  function buildPdfSectionHtml() {
    if (!state.includeInPdf) return '';
    syncTariffFromBill();
    const params = getProjectParams();
    const winter = simulate24h(0, 'laborable', false, params); // Enero
    const summer = simulate24h(6, 'laborable', false, params); // Julio
    const comp = computeMonthlyComparison(params);
    const savings = Math.round(Math.max(0, comp.totalBeforeEur - comp.totalAfterEur));

    return `
      <div class="page-break" style="page-break-before:always;break-before:page;page-break-inside:avoid;padding:24px;font-family:Inter,system-ui,sans-serif;color:#0F172A;background:#FFFFFF;">
        <h2 style="margin:0 0 6px;font-size:18px;color:#0F172A;border-bottom:2px solid #0284C7;padding-bottom:6px;">
          Simulación de Consumo: Antes vs. Después de la Instalación Solar
        </h2>
        <p style="margin:0 0 6px;font-size:12px;color:#475569;">
          Ahorro anual estimado en factura eléctrica: <strong>${savings} €/año</strong>
          (Antes: ${Math.round(comp.totalBeforeEur)} €/año → Después: ${Math.round(comp.totalAfterEur)} €/año) ·
          Excedentes vertidos estimados: <strong>${Math.round(comp.totalSurplusKwh)} kWh/año</strong>.
        </p>
        <p style="margin:0 0 12px;font-size:10px;color:#64748B;">
          ${params.hasBill ? '📄 Basado en el consumo mensual real de la factura del cliente.' : '⚠️ Aviso: Sin factura aportada — estimación basada en perfil de consumo estacional simulado.'}
          &nbsp;|&nbsp; Leyenda: 🟡 Solar directo · 🟢 Descarga batería · 🟣 Carga batería · 🔵 Excedente · 🔴 Red · ⚪ Consumo · ┄ % Batería
        </p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;">
          <div>
            <div style="font-size:12px;font-weight:700;margin-bottom:4px;">❄️ Día tipo Invierno (Enero)</div>
            ${render24hSvg(winter)}
          </div>
          <div>
            <div style="font-size:12px;font-weight:700;margin-bottom:4px;">☀️ Día tipo Verano (Julio)</div>
            ${render24hSvg(summer)}
          </div>
        </div>
        <div>
          <div style="font-size:12px;font-weight:700;margin-bottom:4px;">📊 Comparativa Mensual de Gasto (Tramos Punta / Llano / Valle)</div>
          ${renderMonthlySvg(comp)}
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px;font-size:10px;">
            ${['punta', 'llano', 'valle'].map(t => {
              const b = comp.totalTramosBefore[t];
              const a = comp.totalTramosAfter[t];
              const pct = b > 0 ? Math.round(((b - a) / b) * 100) : 0;
              const label = t === 'punta' ? 'Punta' : (t === 'llano' ? 'Llano' : 'Valle');
              return `<div style="background:#F1F5F9;border:1px solid #CBD5E1;border-radius:6px;padding:6px 8px;display:flex;justify-content:space-between;">
                <strong>${label}</strong>
                <span>${Math.round(b)} → <strong>${Math.round(a)} kWh</strong> (-${pct}%)</span>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function setApplianceHours(id, hours) {
    state.applianceHours[id] = Math.max(0.5, Math.min(24, Number(hours) || 2));
    renderModalContent({ animate24h: true });
  }

  function setApplianceStart(id, startHour) {
    state.applianceStart[id] = Math.max(0, Math.min(23, Number(startHour) || 0));
    renderModalContent({ animate24h: true });
  }

  function setTariff(key, val) {
    if (key in state.tariff) {
      state.tariff[key] = Math.max(0, Number(val) || 0);
      state.tariffEdited = true;
      renderModalContent();
    }
  }

  function resetTariffToBill() {
    state.tariffEdited = false;
    state.tariff.punta = DEFAULT_TARIFF.punta;
    state.tariff.llano = DEFAULT_TARIFF.llano;
    state.tariff.valle = DEFAULT_TARIFF.valle;
    state.tariff.surplus = DEFAULT_TARIFF.surplus;
    syncTariffFromBill();
    renderModalContent();
  }

  global.RAConsumptionSim = {
    open,
    close,
    setMonth,
    setDayType,
    toggleAppliance,
    setApplianceHours,
    setApplianceStart,
    setTariff,
    resetTariffToBill,
    togglePdfExport,
    buildPdfSectionHtml,
    simulate24h,
    computeMonthlyComparison
  };
  global.openConsumptionSimulator = open;
})(window);
