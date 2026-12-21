(function (global) {
  'use strict';

  const CACHE_KEY = 'ra_ree_live_prices_v1';
  const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

  function _todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function _readCache() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== _todayIsoDate()) return null;
      if (Date.now() - (parsed.fetchedAt || 0) > CACHE_TTL_MS) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function _writeCache(data) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      }
    } catch (e) {}
  }

  function _avgEurKwh(series) {
    if (!series || !series.attributes || !Array.isArray(series.attributes.values) || series.attributes.values.length === 0) {
      return null;
    }
    const vals = series.attributes.values
      .map(v => Number(v && v.value))
      .filter(v => Number.isFinite(v) && v >= 0);
    if (vals.length === 0) return null;
    const avgMwh = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Number((avgMwh / 1000).toFixed(4));
  }

  function _extractHourly(series) {
    if (!series || !series.attributes || !Array.isArray(series.attributes.values)) return [];
    return series.attributes.values.map((v, idx) => {
      const dt = v && v.datetime ? new Date(v.datetime) : null;
      const h = dt && !isNaN(dt.getTime()) ? String(dt.getHours()).padStart(2, '0') + 'h' : String(idx).padStart(2, '0') + 'h';
      const valMwh = Number(v && v.value);
      return { hour: h, eurKwh: Number.isFinite(valMwh) ? Number((valMwh / 1000).toFixed(4)) : null };
    });
  }

  async function fetchLivePrices(forceRefresh) {
    if (!forceRefresh) {
      const cached = _readCache();
      if (cached && Array.isArray(cached.hourlyPvpc)) {
        global.RAReeLivePrices.lastData = cached;
        return cached;
      }
    }

    const today = _todayIsoDate();
    const url = `https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real?start_date=${today}T00:00&end_date=${today}T23:59&time_trunc=hour`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const included = Array.isArray(json && json.included) ? json.included : [];

    const spotSeries = included.find(x => String(x.id) === '600' || /spot/i.test(String(x.type || '')));
    const pvpcSeries = included.find(x => String(x.id) === '1001' || /pvpc/i.test(String(x.type || '')));

    const spotEurKwh = _avgEurKwh(spotSeries);
    const pvpcEurKwh = _avgEurKwh(pvpcSeries);

    const result = {
      date: today,
      fetchedAt: Date.now(),
      spotEurKwh: spotEurKwh,
      pvpcEurKwh: pvpcEurKwh,
      hourlySpot: _extractHourly(spotSeries),
      hourlyPvpc: _extractHourly(pvpcSeries),
      source: 'REE · ESIOS'
    };
    _writeCache(result);
    global.RAReeLivePrices.lastData = result;
    return result;
  }

  function renderWidget(data, errMsg) {
    const box = document.getElementById('ra-ree-live-prices-box');
    if (!box) return;

    box.style.background = '#f8fafc';
    box.style.border = '1px solid #cbd5e1';
    box.style.borderRadius = '6px';
    box.style.padding = '7px 8px';

    if (errMsg) {
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9.5px;color:#64748b;">
          <span>⚡ Mercado REE: no disponible ahora</span>
          <button type="button" onclick="window.RAReeLivePrices.refresh(true)" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0369a1;border-radius:4px;padding:2px 6px;font-size:9px;font-weight:700;cursor:pointer;">Reintentar</button>
        </div>`;
      return;
    }

    if (!data || (data.spotEurKwh == null && data.pvpcEurKwh == null)) {
      box.innerHTML = `<div style="font-size:9.5px;color:#64748b;">Consultando precios oficiales de Red Eléctrica (REE)...</div>`;
      return;
    }

    const spotStr = data.spotEurKwh != null ? data.spotEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const pvpcStr = data.pvpcEurKwh != null ? data.pvpcEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const appliedVal = global.solarProjectConfig && typeof global.solarProjectConfig.customSurplusPriceEur === 'number'
      ? global.solarProjectConfig.customSurplusPriceEur
      : null;
    const isApplied = appliedVal != null && data.spotEurKwh != null && Math.abs(appliedVal - data.spotEurKwh) < 0.0005;

    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
        <span style="font-size:9px;font-weight:800;color:#0369a1;text-transform:uppercase;">⚡ Mercado Hoy · REE (${data.date})</span>
        <div style="display:flex;align-items:center;gap:4px;">
          <button type="button" onclick="window.RAReeLivePrices.open24hModal()" title="Ver curva horaria de precios últimas 24h" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0369a1;border-radius:4px;padding:1px 6px;font-size:8.5px;font-weight:800;cursor:pointer;">📊 24h</button>
          <button type="button" onclick="window.RAReeLivePrices.refresh(true)" title="Actualizar precios REE" style="background:#e2e8f0;border:none;color:#334155;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700;cursor:pointer;">↻</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:5px;padding:5px 6px;">
          <div style="font-size:8px;color:#64748b;font-weight:700;text-transform:uppercase;">Compra PVPC</div>
          <div style="font-size:11px;font-weight:900;color:#b45309;margin-top:1px;">${pvpcStr}</div>
        </div>
        <div style="background:#ffffff;border:1px solid #bbf7d0;border-radius:5px;padding:5px 6px;display:flex;align-items:center;justify-content:space-between;gap:4px;">
          <div>
            <div style="font-size:8px;color:#047857;font-weight:700;text-transform:uppercase;">Excedente Spot</div>
            <div style="font-size:11px;font-weight:900;color:#059669;margin-top:1px;">${spotStr}</div>
          </div>
          ${data.spotEurKwh != null ? `<button type="button" onclick="window.RAReeLivePrices.applySpotPrice()" style="background:${isApplied ? '#059669' : '#ecfdf5'};border:1px solid #10b981;color:${isApplied ? '#fff' : '#047857'};border-radius:4px;padding:2px 6px;font-size:8.5px;font-weight:800;cursor:pointer;">${isApplied ? '✓' : 'Aplicar'}</button>` : ''}
        </div>
      </div>`;
  }

  async function refresh(force) {
    renderWidget(null, null);
    try {
      const data = await fetchLivePrices(!!force);
      renderWidget(data, null);
      return data;
    } catch (e) {
      renderWidget(null, e && e.message ? e.message : 'error');
      return null;
    }
  }

  function applySpotPrice() {
    const data = global.RAReeLivePrices && global.RAReeLivePrices.lastData;
    if (!data || data.spotEurKwh == null) return;
    if (!global.solarProjectConfig) global.solarProjectConfig = {};
    global.solarProjectConfig.customSurplusPriceEur = data.spotEurKwh;
    const inp = document.getElementById('step3-bill-surplus-price');
    if (inp) inp.value = data.spotEurKwh.toFixed(3);
    renderWidget(data, null);
    if (typeof global.recalculateFinancials === 'function') {
      try { global.recalculateFinancials(); } catch (e) {}
    }
    if (typeof global.showStatus === 'function') {
      global.showStatus(`⚡ Precio excedentes REE aplicado: ${data.spotEurKwh.toFixed(3).replace('.', ',')} €/kWh`, 3000);
    }
  }

  function open24hModal() {
    const data = global.RAReeLivePrices && global.RAReeLivePrices.lastData;
    if (!data || (!Array.isArray(data.hourlyPvpc) && !Array.isArray(data.hourlySpot))) {
      refresh(true).then(d => { if (d) open24hModal(); });
      return;
    }
    let modal = document.getElementById('ra-ree-24h-modal');
    if (modal) modal.remove();

    const pvpcArr = data.hourlyPvpc || [];
    const spotArr = data.hourlySpot || [];
    const len = Math.max(pvpcArr.length, spotArr.length, 24);
    const allVals = [...pvpcArr.map(x => x.eurKwh), ...spotArr.map(x => x.eurKwh)].filter(v => v != null);
    const maxV = Math.max(...allVals, 0.25);
    const pvpcVals = pvpcArr.map(x => x.eurKwh).filter(v => v != null);
    const spotVals = spotArr.map(x => x.eurKwh).filter(v => v != null);
    const minPvpc = pvpcVals.length ? Math.min(...pvpcVals).toFixed(3).replace('.', ',') : 'N/D';
    const maxPvpc = pvpcVals.length ? Math.max(...pvpcVals).toFixed(3).replace('.', ',') : 'N/D';
    const minSpot = spotVals.length ? Math.min(...spotVals).toFixed(3).replace('.', ',') : 'N/D';
    const maxSpot = spotVals.length ? Math.max(...spotVals).toFixed(3).replace('.', ',') : 'N/D';

    const W = 620, H = 200, PAD_L = 42, PAD_R = 12, PAD_T = 16, PAD_B = 26;
    const cw = W - PAD_L - PAD_R, ch = H - PAD_T - PAD_B;
    const colW = cw / len;
    const nowH = new Date().getHours();

    let bars = '';
    for (let i = 0; i < len; i++) {
      const pv = pvpcArr[i] && pvpcArr[i].eurKwh != null ? pvpcArr[i].eurKwh : 0;
      const sp = spotArr[i] && spotArr[i].eurKwh != null ? spotArr[i].eurKwh : 0;
      const x = PAD_L + i * colW;
      const hPv = (pv / maxV) * ch;
      const hSp = (sp / maxV) * ch;
      const isNow = i === nowH;
      if (isNow) {
        bars += `<rect x="${x.toFixed(1)}" y="${PAD_T}" width="${colW.toFixed(1)}" height="${ch}" fill="rgba(56,189,248,0.12)"/>`;
      }
      bars += `<rect x="${(x + colW * 0.12).toFixed(1)}" y="${(PAD_T + ch - hPv).toFixed(1)}" width="${(colW * 0.36).toFixed(1)}" height="${hPv.toFixed(1)}" rx="1.5" fill="#f59e0b"/>`;
      bars += `<rect x="${(x + colW * 0.52).toFixed(1)}" y="${(PAD_T + ch - hSp).toFixed(1)}" width="${(colW * 0.36).toFixed(1)}" height="${hSp.toFixed(1)}" rx="1.5" fill="#10b981"/>`;
      if (i % 3 === 0 || isNow) {
        bars += `<text x="${(x + colW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="8.5" font-weight="${isNow ? '800' : '600'}" fill="${isNow ? '#0284c7' : '#64748b'}">${String(i).padStart(2, '0')}h</text>`;
      }
    }

    const svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block;width:100%;height:auto;aspect-ratio:${W}/${H};">
      <line x1="${PAD_L}" y1="${PAD_T}" x2="${W - PAD_R}" y2="${PAD_T}" stroke="#e2e8f0" stroke-dasharray="3,3"/>
      <line x1="${PAD_L}" y1="${PAD_T + ch / 2}" x2="${W - PAD_R}" y2="${PAD_T + ch / 2}" stroke="#e2e8f0" stroke-dasharray="3,3"/>
      <line x1="${PAD_L}" y1="${PAD_T + ch}" x2="${W - PAD_R}" y2="${PAD_T + ch}" stroke="#cbd5e1"/>
      <text x="${PAD_L - 5}" y="${PAD_T + 4}" text-anchor="end" font-size="8.5" fill="#64748b">${maxV.toFixed(2)}€</text>
      <text x="${PAD_L - 5}" y="${PAD_T + ch / 2 + 3}" text-anchor="end" font-size="8.5" fill="#64748b">${(maxV / 2).toFixed(2)}€</text>
      <text x="${PAD_L - 5}" y="${PAD_T + ch + 3}" text-anchor="end" font-size="8.5" fill="#64748b">0€</text>
      ${bars}
    </svg>`;

    modal = document.createElement('div');
    modal.id = 'ra-ree-24h-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.innerHTML = `
      <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;max-width:680px;width:100%;padding:16px;box-shadow:0 20px 50px rgba(15,23,42,0.28);font-family:Inter,system-ui,sans-serif;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">
          <div>
            <div style="font-size:13px;font-weight:900;color:#0f172a;">⚡ Precios de la Energía · Últimas 24h (REE)</div>
            <div style="font-size:10.5px;color:#64748b;">Fecha: ${data.date} · Compra PVPC vs. Excedente Spot horario (€/kWh)</div>
          </div>
          <button type="button" onclick="document.getElementById('ra-ree-24h-modal').remove()" style="background:#f1f5f9;border:none;border-radius:6px;width:28px;height:28px;font-size:14px;font-weight:800;color:#475569;cursor:pointer;">✕</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 10px;">
            <div style="font-size:9px;font-weight:800;color:#b45309;text-transform:uppercase;">🟨 Compra PVPC (€/kWh)</div>
            <div style="font-size:11px;color:#78350f;margin-top:2px;">Mín: <b>${minPvpc} €</b> · Medio: <b>${data.pvpcEurKwh != null ? data.pvpcEurKwh.toFixed(3).replace('.', ',') : 'N/D'} €</b> · Máx: <b>${maxPvpc} €</b></div>
          </div>
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:7px 10px;">
            <div style="font-size:9px;font-weight:800;color:#047857;text-transform:uppercase;">🟩 Excedente Spot (€/kWh)</div>
            <div style="font-size:11px;color:#064e3b;margin-top:2px;">Mín: <b>${minSpot} €</b> · Medio: <b>${data.spotEurKwh != null ? data.spotEurKwh.toFixed(3).replace('.', ',') : 'N/D'} €</b> · Máx: <b>${maxSpot} €</b></div>
          </div>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px;">${svg}</div>
      </div>`;
    document.body.appendChild(modal);
  }

  global.RAReeLivePrices = {
    lastData: null,
    fetchLivePrices,
    refresh,
    applySpotPrice,
    open24hModal
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { refresh(false); });
    } else {
      refresh(false);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
