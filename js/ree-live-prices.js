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

  async function fetchLivePrices(forceRefresh) {
    if (!forceRefresh) {
      const cached = _readCache();
      if (cached) {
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
      source: 'REE · ESIOS'
    };
    _writeCache(result);
    global.RAReeLivePrices.lastData = result;
    return result;
  }

  function renderWidget(data, errMsg) {
    const box = document.getElementById('ra-ree-live-prices-box');
    if (!box) return;

    if (errMsg) {
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9.5px;color:#94a3b8;">
          <span>⚡ Mercado REE: no disponible ahora</span>
          <button type="button" onclick="window.RAReeLivePrices.refresh(true)" style="background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);color:#38bdf8;border-radius:4px;padding:2px 6px;font-size:9px;font-weight:700;cursor:pointer;">Reintentar</button>
        </div>`;
      return;
    }

    if (!data || (data.spotEurKwh == null && data.pvpcEurKwh == null)) {
      box.innerHTML = `<div style="font-size:9.5px;color:#94a3b8;">Consultando precios oficiales de Red Eléctrica (REE)...</div>`;
      return;
    }

    const spotStr = data.spotEurKwh != null ? data.spotEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const pvpcStr = data.pvpcEurKwh != null ? data.pvpcEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const appliedVal = global.solarProjectConfig && typeof global.solarProjectConfig.customSurplusPriceEur === 'number'
      ? global.solarProjectConfig.customSurplusPriceEur
      : null;
    const isApplied = appliedVal != null && data.spotEurKwh != null && Math.abs(appliedVal - data.spotEurKwh) < 0.0005;

    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
        <div style="font-size:9.5px;line-height:1.35;color:#cbd5e1;">
          <span style="color:#38bdf8;font-weight:800;">⚡ REE Hoy (${data.date}):</span>
          <span>Excedentes PVPC/Spot <b style="color:#34d399;">${spotStr}</b></span>
          <span style="color:#64748b;"> · </span>
          <span>PVPC <b style="color:#fbbf24;">${pvpcStr}</b></span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;">
          ${data.spotEurKwh != null ? `<button type="button" onclick="window.RAReeLivePrices.applySpotPrice()" style="background:${isApplied ? '#059669' : 'rgba(16,185,129,0.16)'};border:1px solid ${isApplied ? '#059669' : 'rgba(16,185,129,0.45)'};color:${isApplied ? '#fff' : '#34d399'};border-radius:4px;padding:2px 7px;font-size:9px;font-weight:800;cursor:pointer;">${isApplied ? '✓ Aplicado' : 'Aplicar'}</button>` : ''}
          <button type="button" onclick="window.RAReeLivePrices.refresh(true)" title="Actualizar precios REE" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);color:#cbd5e1;border-radius:4px;padding:2px 6px;font-size:9px;cursor:pointer;">↻</button>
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
    renderWidget(data, null);
    if (typeof global.recalculateFinancials === 'function') {
      try { global.recalculateFinancials(); } catch (e) {}
    }
    if (typeof global.showStatus === 'function') {
      global.showStatus(`⚡ Precio excedentes REE aplicado: ${data.spotEurKwh.toFixed(3).replace('.', ',')} €/kWh`, 3000);
    }
  }

  global.RAReeLivePrices = {
    lastData: null,
    fetchLivePrices,
    refresh,
    applySpotPrice
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
      refresh(false);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
