// ============================================================================
// RA-BILL-AUDITOR — MÓDULO INDEPENDIENTE DE AUDITORÍA Y COMPARATIVA DE FACTURAS
// Doble Motor Canónico:
// 1. Motor Local Determinista (Regex multiformato, CSV Curvas Datadis, JSON).
// 2. Motor IA Multimodal (Google Gemini API: PDFs digitales/escaneados, fotos móviles y texto).
// Calidad AAA: Selector de motor inteligente, UI Glassmorphic, Gráficos comparativos SVG,
// diagnóstico IA y sincronización no invasiva con el modelo financiero y presupuesto.
// ============================================================================
(function() {
  'use strict';

  // Namespace seguro
  window.RA = window.RA || {};

  const BILL_AUDITOR_STATE = {
    currentBill: null,       // Datos de la factura analizada
    comparison: null,        // Comparativa técnica/económica con el sistema FV
    modalOpen: false,
    activeEngine: 'auto',    // 'auto' | 'ai' | 'local'
    isAnalyzing: false,      // Estado de carga durante análisis IA
    pendingFile: null        // Archivo en espera si se requiere API Key
  };

  // Cliente IA delegado en window.RA.AI (con fallback directo en tests aislados)

  /**
   * 1. PARSER DETERMINISTA LOCAL DE FACTURAS ELÉCTRICAS (ESPAÑA)
   */
  const BillParser = {
    cleanText(raw) {
      return (raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    },

    parseLocaleNumber(rawVal) {
      if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : NaN;
      if (rawVal == null) return NaN;
      let s = String(rawVal).trim().replace(/\s+/g, '');
      if (!s) return NaN;
      s = s.replace(/[^0-9.,-]/g, '');
      if (!s) return NaN;
      const hasComma = s.includes(',');
      const hasDot = s.includes('.');
      if (hasComma && hasDot) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
          s = s.replace(/\./g, '').replace(',', '.');
        } else {
          s = s.replace(/,/g, '');
        }
      } else if (hasDot) {
        if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
          s = s.replace(/\./g, '');
        }
      } else if (hasComma) {
        if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
          s = s.replace(/,/g, '');
        } else {
          s = s.replace(',', '.');
        }
      }
      return parseFloat(s);
    },

    parseText(text) {
      const clean = this.cleanText(text);
      const data = {
        cups: null,
        distribuidora: 'Desconocida',
        comercializadora: 'Desconocida',
        tarifaAcceso: '2.0TD',
        periodoInicio: null,
        periodoFin: null,
        diasFactura: 30,
        potenciasContratadasKW: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0 },
        costePotenciaEUR: 0,
        consumosKWh: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, total: 0 },
        preciosEnergiaEURKWh: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0 },
        costeEnergiaEUR: 0,
        impuestoElectricoEUR: 0,
        alquilerContadorEUR: 0,
        ivaEUR: 0,
        totalFacturaEUR: 0,
        historicoMensualKWh: null,
        historicoMensualEtiquetas: null,
        consumoAnualLiteralKWh: null,
        consumoAnualEstimadoKWh: null,
        annualSourceMode: null,
        diagnosticoIA: null,
        titular: { nombre: null, nif: null, direccion: null, cp: null, municipio: null, provincia: null, telefono: null, email: null },
        fuente: 'local',
        rawSnippet: clean.slice(0, 300)
      };

      // 1. Detección de CUPS
      const cupsMatch = clean.match(/ES\s*([0-9]{16}[A-Za-z0-9]{2,6})/i) || clean.match(/(ES[0-9]{16,20}[A-Za-z]{2})/i);
      if (cupsMatch) {
        data.cups = cupsMatch[0].replace(/\s+/g, '').toUpperCase();
      }

      // 2. Detección de Comercializadora
      if (/iberdrola/i.test(clean)) data.comercializadora = 'Iberdrola';
      else if (/endesa/i.test(clean)) data.comercializadora = 'Endesa';
      else if (/naturgy/i.test(clean)) data.comercializadora = 'Naturgy';
      else if (/totalenergies/i.test(clean)) data.comercializadora = 'TotalEnergies';
      else if (/repsol/i.test(clean)) data.comercializadora = 'Repsol';
      else if (/octopus/i.test(clean)) data.comercializadora = 'Octopus Energy';
      else if (/curenergia|energia\s*xxi|gas\s*&\s*power|baser/i.test(clean) || /pvpc/i.test(clean)) data.comercializadora = 'Mercado Regulado (PVPC)';

      // 3. Tarifa de Acceso y Periodo de Facturación
      const peajeMatch = clean.match(/peaje\s*(?:de\s*acceso|transporte)?[:\s]*([0-9]\.[0-9]\s*[A-Za-z]+|[0-9]\.[0-9][A-Za-z]*)/i) ||
                         clean.match(/\b([236]\.[0-9]\s*TD|[23]\.[01]\s*A)\b/i);
      if (peajeMatch) {
        data.tarifaAcceso = peajeMatch[1].replace(/\s+/g, '').toUpperCase();
      }

      const datesMatch = clean.match(/(?:per[íi]odo|desde|del)[\s:]*([0-3]?\d[\/\-.][0-1]?\d[\/\-.]\d{2,4})[\s\w]*(?:al|hasta)[\s:]*([0-3]?\d[\/\-.][0-1]?\d[\/\-.]\d{2,4})/i);
      if (datesMatch) {
        data.periodoInicio = datesMatch[1];
        data.periodoFin = datesMatch[2];
      }
      const daysMatch = clean.match(/(?:d[íi]as\s*facturados?|n[úu]mero\s*de\s*d[íi]as|n[ºo]\s*d[íi]as)[\s:]*([0-9]{1,3})/i);
      if (daysMatch) {
        data.diasFactura = parseInt(daysMatch[1], 10);
      }

      // 3b. Datos identificativos del titular / cliente (best-effort para documentación)
      const nifMatch = clean.match(/\b([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])\b/);
      if (nifMatch) data.titular.nif = nifMatch[1].toUpperCase();

      const cpMatch = clean.match(/\b(0[1-9]\d{3}|[1-5]\d{4})\b/);
      if (cpMatch) data.titular.cp = cpMatch[1];

      const dirMatch = clean.match(/((?:c\/|calle|avda\.?|avenida|plaza|pza\.?|pol[íi]gono|ctra\.?|carretera|ronda|camino)[ \t]+[^\n]{3,60})/i);
      if (dirMatch) data.titular.direccion = dirMatch[1].replace(/\s+/g, ' ').trim();

      const telMatch = clean.match(/(?:\+34[\s.\-]?)?\b([6789]\d{8})\b/);
      if (telMatch) data.titular.telefono = telMatch[1];

      const emailMatch = clean.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/);
      if (emailMatch) data.titular.email = emailMatch[0];

      const nombreMatch = clean.match(/(?:titular|cliente|nombre(?:\s+y\s+apellidos)?)[:\s]+([A-ZÁÉÍÓÚÑ][^\n]{2,60})/i);
      if (nombreMatch) data.titular.nombre = nombreMatch[1].replace(/\s{2,}/g, ' ').trim();

      // 4. Importe Total de la Factura (€)
      const totalMatch = clean.match(/(?:TOTAL\s*FACTURA|TOTAL\s*IMPORTE|IMPORTE\s*TOTAL|TOTAL\s*A\s*PAGAR)[^0-9\n]{0,30}((?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,5})[,.]\d{2})\s*€?/i) ||
                         clean.match(/(?:TOTAL|IMPORTE)[^0-9\n]{0,20}((?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,5})[,.]\d{2})\s*€/i) ||
                         clean.match(/((?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,5})[,.]\d{2})\s*€/i);
      if (totalMatch) {
        const parsedTotal = this.parseLocaleNumber(totalMatch[1]);
        if (Number.isFinite(parsedTotal)) data.totalFacturaEUR = parsedTotal;
      }

      // 5. Consumo Total de Energía (kWh) con soporte de separador de miles español (1.250 -> 1250)
      const NUM_KWH_RE = '([0-9]{1,3}(?:\\.[0-9]{3})+(?:,[0-9]{1,2})?|[0-9]{1,6}(?:[,.][0-9]{1,2})?)';
      const kwhMatches = clean.match(new RegExp('(?:total\\s*energ[ií]a|consumo\\s*total|consumo\\s*facturado)[^0-9\\n]{0,30}' + NUM_KWH_RE + '\\s*kWh', 'i')) ||
                         clean.match(new RegExp(NUM_KWH_RE + '\\s*kWh', 'i'));
      if (kwhMatches) {
        const parsedKwh = this.parseLocaleNumber(kwhMatches[1]);
        if (Number.isFinite(parsedKwh)) data.consumosKWh.total = parsedKwh;
      }

      // Consumos por periodo (P1 a P6 para 2.0TD / 3.0TD / 6.1TD)
      const p1Match = clean.match(new RegExp('P1[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      const p2Match = clean.match(new RegExp('P2[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      const p3Match = clean.match(new RegExp('P3[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      const p4Match = clean.match(new RegExp('P4[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      const p5Match = clean.match(new RegExp('P5[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      const p6Match = clean.match(new RegExp('P6[^0-9\\n]{0,20}' + NUM_KWH_RE + '\\s*kWh', 'i'));
      if (p1Match) data.consumosKWh.p1 = this.parseLocaleNumber(p1Match[1]) || 0;
      if (p2Match) data.consumosKWh.p2 = this.parseLocaleNumber(p2Match[1]) || 0;
      if (p3Match) data.consumosKWh.p3 = this.parseLocaleNumber(p3Match[1]) || 0;
      if (p4Match) data.consumosKWh.p4 = this.parseLocaleNumber(p4Match[1]) || 0;
      if (p5Match) data.consumosKWh.p5 = this.parseLocaleNumber(p5Match[1]) || 0;
      if (p6Match) data.consumosKWh.p6 = this.parseLocaleNumber(p6Match[1]) || 0;
      const sumP = (data.consumosKWh.p1 || 0) + (data.consumosKWh.p2 || 0) + (data.consumosKWh.p3 || 0) +
                   (data.consumosKWh.p4 || 0) + (data.consumosKWh.p5 || 0) + (data.consumosKWh.p6 || 0);
      if ((!data.consumosKWh.total || (sumP > data.consumosKWh.total && data.consumosKWh.total < 20)) && sumP > 0) {
        data.consumosKWh.total = sumP;
      }

      // 6. Potencias Contratadas (kW)
      const potP1 = clean.match(/(?:potencia|punta|p1)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      const potP2 = clean.match(/(?:valle|p2)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      const potP3 = clean.match(/(?:p3)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      const potP4 = clean.match(/(?:p4)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      const potP5 = clean.match(/(?:p5)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      const potP6 = clean.match(/(?:p6)[^0-9\n]{0,20}([0-9]{1,3}(?:[,.]\d{1,3})?)\s*kW/i);
      if (potP1) data.potenciasContratadasKW.p1 = this.parseLocaleNumber(potP1[1]) || 0;
      if (potP2) data.potenciasContratadasKW.p2 = this.parseLocaleNumber(potP2[1]) || 0;
      if (potP3) data.potenciasContratadasKW.p3 = this.parseLocaleNumber(potP3[1]) || 0;
      if (potP4) data.potenciasContratadasKW.p4 = this.parseLocaleNumber(potP4[1]) || 0;
      if (potP5) data.potenciasContratadasKW.p5 = this.parseLocaleNumber(potP5[1]) || 0;
      if (potP6) data.potenciasContratadasKW.p6 = this.parseLocaleNumber(potP6[1]) || 0;
      if (!data.potenciasContratadasKW.p2 && data.potenciasContratadasKW.p1) {
        data.potenciasContratadasKW.p2 = data.potenciasContratadasKW.p1;
      }

      // 7. Estimación de precios de energía
      if (data.consumosKWh.total > 0 && data.totalFacturaEUR > 0) {
        const estPrecioKwh = (data.totalFacturaEUR * 0.65) / data.consumosKWh.total;
        data.preciosEnergiaEURKWh.p1 = parseFloat((estPrecioKwh * 1.25).toFixed(4));
        data.preciosEnergiaEURKWh.p2 = parseFloat((estPrecioKwh * 1.00).toFixed(4));
        data.preciosEnergiaEURKWh.p3 = parseFloat((estPrecioKwh * 0.65).toFixed(4));
        data.costeEnergiaEUR = parseFloat((data.totalFacturaEUR * 0.65).toFixed(2));
        data.costePotenciaEUR = parseFloat((data.totalFacturaEUR * 0.25).toFixed(2));
      } else if (data.consumosKWh.total > 0 && !data.totalFacturaEUR) {
        data.preciosEnergiaEURKWh.p1 = 0.22;
        data.preciosEnergiaEURKWh.p2 = 0.17;
        data.preciosEnergiaEURKWh.p3 = 0.12;
        data.totalFacturaEUR = parseFloat((data.consumosKWh.total * 0.18 + 25).toFixed(2));
      } else if (data.totalFacturaEUR > 0 && !data.consumosKWh.total) {
        data.consumosKWh.total = Math.round((data.totalFacturaEUR * 0.70) / 0.18);
      }

      return data;
    },

    parseCSV(csvText) {
      const lines = csvText.split(/\r?\n/).filter(l => l.trim().length > 0);
      let totalKwh = 0;
      let cups = null;
      let countHours = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!cups) {
          const m = line.match(/(ES[0-9]{16,20}[A-Za-z]{2})/i);
          if (m) cups = m[1].toUpperCase();
        }
        const parts = line.split(/[;,]/);
        // Buscar cualquier columna que sea un número flotante de consumo (e.g. 0.45)
        for (let p = parts.length - 1; p >= 0; p--) {
          const valCandidate = parseFloat(parts[p].trim().replace(',', '.'));
          if (!isNaN(valCandidate) && valCandidate >= 0 && valCandidate < 500 && parts[p].trim().match(/^[0-9]+([.,][0-9]+)?$/)) {
            totalKwh += valCandidate;
            countHours++;
            break;
          }
        }
      }

      const days = Math.max(Math.round(countHours / 24), 30);
      const totalEur = totalKwh * 0.18 + (days * 0.85);

      return {
        cups: cups || 'ES0021000000000000XX',
        distribuidora: 'Distribuidora (Datadis)',
        comercializadora: 'Archivo Horario CSV',
        tarifaAcceso: '2.0TD',
        diasFactura: days,
        potenciasContratadasKW: { p1: 4.6, p2: 4.6, p3: 0 },
        costePotenciaEUR: parseFloat((days * 0.85).toFixed(2)),
        consumosKWh: {
          p1: parseFloat((totalKwh * 0.35).toFixed(2)),
          p2: parseFloat((totalKwh * 0.30).toFixed(2)),
          p3: parseFloat((totalKwh * 0.35).toFixed(2)),
          total: parseFloat(totalKwh.toFixed(2))
        },
        preciosEnergiaEURKWh: { p1: 0.22, p2: 0.17, p3: 0.11 },
        costeEnergiaEUR: parseFloat((totalKwh * 0.18).toFixed(2)),
        impuestoElectricoEUR: parseFloat((totalEur * 0.05112).toFixed(2)),
        alquilerContadorEUR: 0.85,
        ivaEUR: parseFloat((totalEur * 0.21).toFixed(2)),
        totalFacturaEUR: parseFloat(totalEur.toFixed(2)),
        historicoMensualKWh: null,
        historicoMensualEtiquetas: null,
        consumoAnualLiteralKWh: null,
        consumoAnualEstimadoKWh: null,
        annualSourceMode: null,
        diagnosticoIA: null,
        titular: { nombre: null, nif: null, direccion: null, cp: null, municipio: null, provincia: null, telefono: null, email: null },
        fuente: 'local'
      };
    },

    parseJSON(jsonStr) {
      try {
        const obj = JSON.parse(jsonStr);
        return {
          cups: obj.cups || null,
          distribuidora: obj.distribuidora || 'Importado JSON',
          comercializadora: obj.comercializadora || 'Importado JSON',
          tarifaAcceso: obj.tarifaAcceso || '2.0TD',
          diasFactura: obj.diasFactura || 30,
          potenciasContratadasKW: obj.potenciasContratadasKW || { p1: 4.6, p2: 4.6, p3: 0 },
          costePotenciaEUR: (typeof obj.costePotenciaEUR === 'number') ? obj.costePotenciaEUR : 20,
          consumosKWh: obj.consumosKWh || { total: (typeof obj.consumoTotal === 'number') ? obj.consumoTotal : 350, p1: 120, p2: 110, p3: 120 },
          preciosEnergiaEURKWh: obj.preciosEnergiaEURKWh || { p1: 0.22, p2: 0.17, p3: 0.11 },
          costeEnergiaEUR: obj.costeEnergiaEUR || 60,
          impuestoElectricoEUR: obj.impuestoElectricoEUR || 4,
          alquilerContadorEUR: obj.alquilerContadorEUR || 0.85,
          ivaEUR: obj.ivaEUR || 18,
          totalFacturaEUR: obj.totalFacturaEUR || 102.85,
          historicoMensualKWh: Array.isArray(obj.historicoMensualKWh) ? obj.historicoMensualKWh : null,
          historicoMensualEtiquetas: Array.isArray(obj.historicoMensualEtiquetas) ? obj.historicoMensualEtiquetas : null,
          consumoAnualLiteralKWh: obj.consumoAnualLiteralKWh || null,
          consumoAnualEstimadoKWh: obj.consumoAnualEstimadoKWh || null,
          annualSourceMode: obj.annualSourceMode || null,
          diagnosticoIA: obj.diagnosticoIA || null,
          titular: obj.titular || {
            nombre: obj.titularNombre || null,
            nif: obj.titularNIF || null,
            direccion: obj.direccionSuministro || null,
            cp: obj.codigoPostal || null,
            municipio: obj.municipio || null,
            provincia: obj.provincia || null,
            telefono: obj.telefono || null,
            email: obj.email || null
          },
          fuente: 'local'
        };
      } catch (e) {
        return null;
      }
    }
  };

  /**
   * 1.1 MOTOR INTELIGENTE IA (GOOGLE GEMINI MULTIMODAL)
   */
  const AIBillParser = {
    getApiKey() {
      let key = '';
      try {
        if (window.RA && typeof window.RA.getGeminiApiKey === 'function') {
          key = window.RA.getGeminiApiKey();
        }
        if (!key) {
          if (window.RA && window.RA.geminiApiKey) {
            key = window.RA.geminiApiKey;
          } else {
            const raw = localStorage.getItem('ra_gemini_api_key') || '';
            if (raw.startsWith('enc:')) {
              try { key = decodeURIComponent(escape(atob(raw.slice(4)))); } catch (e) { key = raw.slice(4); }
            } else {
              key = raw;
            }
          }
        }
      } catch (e) { key = ''; }
      return (key || '').trim();
    },

    setApiKey(key) {
      const cleanKey = (key || '').trim();
      try {
        if (window.RA && typeof window.RA.setGeminiApiKey === 'function') {
          window.RA.setGeminiApiKey(cleanKey);
          return cleanKey;
        }
        if (cleanKey) {
          const enc = 'enc:' + btoa(unescape(encodeURIComponent(cleanKey)));
          localStorage.setItem('ra_gemini_api_key', enc);
        } else {
          localStorage.removeItem('ra_gemini_api_key');
        }
      } catch (e) {}
      window.RA = window.RA || {};
      window.RA.geminiApiKey = cleanKey;
      return cleanKey;
    },

    _redactPII(text) {
      if (!text || typeof text !== 'string') return text;
      return text
        .replace(/\b[0-9XYZ][0-9]{7}[TRWAGMYFPDXBNJZSQVHLCKE]\b/gi, '[DNI_REDACTADO]')
        .replace(/\b[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]\b/gi, '[CIF_REDACTADO]')
        .replace(/\bES\d{2}[ \d]{20,24}\b/gi, '[IBAN_REDACTADO]')
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL_REDACTADO]')
        .replace(/\b(?:\+34|0034)?[6789]\d{8}\b/g, '[TEL_REDACTADO]');
    },

    async analyzeDocument({ base64Data, mimeType, textData, fileName }) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        const err = new Error('No se ha configurado la API Key de Google Gemini.');
        err.code = 'NO_API_KEY';
        throw err;
      }

      const prompt = `Eres un auditor energético experto en el mercado eléctrico español (tarifas 2.0TD, 3.0TD, 6.1TD, PVPC y mercado libre).
Analiza minuciosamente este documento de factura eléctrica (PDF, imagen fotográfica o texto).
Extrae los datos técnicos, energéticos, económicos y de identificación del titular/suministro con precisión (no extraigas cuentas bancarias ni IBAN).

Devuelve EXCLUSIVAMENTE un objeto JSON válido con la siguiente estructura exacta:
{
  "cups": "Código CUPS (e.g. ES0021000000000000XX) o null si no figura",
  "distribuidora": "Nombre de la distribuidora (i-DE, E-Distribución, UFD, E-Redes, etc.) o null",
  "comercializadora": "Nombre comercial de la comercializadora (Iberdrola, Endesa, Naturgy, TotalEnergies, Repsol, Octopus, Curenergía, etc.)",
  "tarifaAcceso": "2.0TD",
  "titularNombre": "Nombre completo o razón social del titular si figura en la factura, o null",
  "titularNIF": "NIF/CIF del titular si figura en la factura, o null",
  "direccionSuministro": "Dirección completa del punto de suministro si figura en la factura, o null",
  "codigoPostal": "Código postal de 5 dígitos o null",
  "municipio": "Municipio/localidad o null",
  "provincia": "Provincia o null",
  "telefono": "Teléfono de contacto si figura, o null",
  "email": "Email de contacto si figura, o null",
  "periodoInicio": "YYYY-MM-DD o null",
  "periodoFin": "YYYY-MM-DD o null",
  "diasFactura": 30,
  "potenciasContratadasKW": {
    "p1": 4.6,
    "p2": 4.6,
    "p3": 0.0,
    "p4": 0.0,
    "p5": 0.0,
    "p6": 0.0
  },
  "costePotenciaEUR": 25.40,
  "consumosKWh": {
    "p1": 120.0,
    "p2": 95.0,
    "p3": 140.0,
    "p4": 0.0,
    "p5": 0.0,
    "p6": 0.0,
    "total": 355.0
  },
  "preciosEnergiaEURKWh": {
    "p1": 0.185,
    "p2": 0.142,
    "p3": 0.098,
    "p4": 0.0,
    "p5": 0.0,
    "p6": 0.0
  },
  "costeEnergiaEUR": 55.30,
  "impuestoElectricoEUR": 2.80,
  "alquilerContadorEUR": 0.85,
  "ivaEUR": 17.50,
  "totalFacturaEUR": 101.85,
  "historicoMensualKWh": null,
  "historicoMensualEtiquetas": null,
  "consumoAnualLiteralFacturaKWh": null,
  "consumoAnualEstimadoKWh": null,
  "diagnosticoIA": "Diagnóstico breve (máx 35 palabras) evaluando si la potencia está sobredimensionada y la competitividad del precio por kWh para amortización solar."
}

Normas estrictas:
1. Si detectas el gráfico de barras de consumo mensual (últimos 12 meses), extrae los valores numéricos mensuales (en kWh totales del mes, de izquierda a derecha, hasta 12 meses más recientes) en 'historicoMensualKWh' y sus etiquetas cortas de mes (ej. 'May', 'Jun') en 'historicoMensualEtiquetas'. NO incluyas barras repetidas si hay 13 columnas ni las promedies.
2. Si la factura indica expresamente en texto un dato oficial de 'Consumo acumulado último año' o 'Consumo últimos 12 meses', asígnalo POR SEPARADO a 'consumoAnualLiteralFacturaKWh' (o null si no aparece escrito). En 'consumoAnualEstimadoKWh' pon el literal oficial si existe o la suma del gráfico.
3. Los importes y consumos deben ser números flotantes limpios (no strings con símbolos).
4. No inventes cifras. Si un dato no figura, usa 0 o null.
5. Devuelve solo el JSON puro sin bloques markdown ni texto conversational.`;

      const parts = [];
      if (base64Data) {
        parts.push({
          inlineData: {
            mimeType: mimeType || 'application/pdf',
            data: base64Data
          }
        });
      }
      if (textData) {
        parts.push({
          text: (base64Data ? 'Texto auxiliar:\n' : '') + this._redactPII(textData)
        });
      }
      parts.push({ text: prompt });

      const requestBody = {
        contents: [{ role: 'user', parts: parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      };

      const rawModels = (window.RA && window.RA.AI && typeof window.RA.AI.discoverModels === 'function')
        ? await window.RA.AI.discoverModels(apiKey)
        : ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.0-flash'];
      const filteredModels = (Array.isArray(rawModels) ? rawModels : []).filter((m) => !/omni|exp|pro/i.test(String(m)));
      const models = filteredModels.length > 0 ? filteredModels : ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.0-flash'];
      let lastError = null;

      for (let mIdx = 0; mIdx < Math.min(models.length, 3); mIdx++) {
        const model = models[mIdx];
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
          const reqOpts = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
          };
          const resp = (window.RA && window.RA.AI && typeof window.RA.AI.fetch === 'function')
            ? await window.RA.AI.fetch(url, reqOpts, 90000, apiKey)
            : ((window.RA && typeof window.RA.geminiFetch === 'function')
                ? await window.RA.geminiFetch(url, reqOpts, 90000, apiKey)
                : await fetch(url, Object.assign({}, reqOpts, { headers: Object.assign({}, reqOpts.headers, apiKey ? { 'x-goog-api-key': apiKey } : {}) })));

          if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            const errMsg = (errData.error && errData.error.message) ? errData.error.message : `HTTP ${resp.status}`;
            const err = new Error(resp.status === 429 ? ('Cuota temporal de Gemini agotada (429): ' + errMsg) : errMsg);
            err.status = resp.status;
            throw err;
          }

          const resData = await resp.json();
          let rawText = '';
          if (resData.candidates && resData.candidates[0] && resData.candidates[0].content &&
              resData.candidates[0].content.parts && resData.candidates[0].content.parts[0]) {
            rawText = resData.candidates[0].content.parts[0].text || '';
          }

          if (!rawText.trim()) throw new Error('Respuesta vacía del servicio de IA');

          const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
          const parsed = JSON.parse(cleaned);

          return this.normalizeAIData(parsed);
        } catch (e) {
          lastError = e;
          if (e && e.status === 429 && mIdx < 2) {
            await new Promise((r) => setTimeout(r, 2500));
          }
          continue;
        }
      }

      throw lastError || new Error('No se pudo completar el análisis con IA.');
    },

    normalizeAIData(d) {
      const parseNum = (v) => {
        if (typeof this.parseLocaleNumber === 'function') return this.parseLocaleNumber(v);
        if (typeof BillExtractor !== 'undefined' && typeof BillExtractor.parseLocaleNumber === 'function') {
          return BillExtractor.parseLocaleNumber(v);
        }
        const n = parseFloat(String(v ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : NaN;
      };

      const p1Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p1) || 4.6;
      const p2Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p2) || p1Pot;
      const p3Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p3) || 0;
      const p4Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p4) || 0;
      const p5Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p5) || 0;
      const p6Pot = (d.potenciasContratadasKW && d.potenciasContratadasKW.p6) || 0;

      const p1Kwh = parseNum(d.consumosKWh && d.consumosKWh.p1) || 0;
      const p2Kwh = parseNum(d.consumosKWh && d.consumosKWh.p2) || 0;
      const p3Kwh = parseNum(d.consumosKWh && d.consumosKWh.p3) || 0;
      const p4Kwh = parseNum(d.consumosKWh && d.consumosKWh.p4) || 0;
      const p5Kwh = parseNum(d.consumosKWh && d.consumosKWh.p5) || 0;
      const p6Kwh = parseNum(d.consumosKWh && d.consumosKWh.p6) || 0;
      const sumPeriodsKwh = p1Kwh + p2Kwh + p3Kwh + p4Kwh + p5Kwh + p6Kwh;
      let totalKwh = parseNum(d.consumosKWh && d.consumosKWh.total) || sumPeriodsKwh;
      if (sumPeriodsKwh > 0 && totalKwh > 0 && Math.abs(sumPeriodsKwh - totalKwh * 1000) < 50) {
        totalKwh = sumPeriodsKwh;
      }

      const totalEur = parseNum(d.totalFacturaEUR) || 0;
      if (!totalKwh && totalEur > 0) totalKwh = Math.round((totalEur * 0.70) / 0.18);

      let histArray = null;
      let histTrimmed13 = false;
      if (Array.isArray(d.historicoMensualKWh) && d.historicoMensualKWh.length >= 6) {
        const cleanedHist = d.historicoMensualKWh
          .map(v => parseNum(v))
          .filter(v => Number.isFinite(v) && v >= 0);
        if (cleanedHist.length >= 6) {
          if (cleanedHist.length > 12) {
            histTrimmed13 = true;
            histArray = cleanedHist.slice(cleanedHist.length - 12);
          } else {
            histArray = cleanedHist;
          }
        }
      }

      let histLabels = null;
      if (Array.isArray(d.historicoMensualEtiquetas) && histArray) {
        const rawLbl = d.historicoMensualEtiquetas.map(s => String(s || '').trim().slice(0, 8));
        histLabels = rawLbl.length > histArray.length
          ? rawLbl.slice(rawLbl.length - histArray.length)
          : rawLbl;
      }

      const rawLiteral = parseNum(d.consumoAnualLiteralFacturaKWh);
      const rawEstimado = parseNum(d.consumoAnualEstimadoKWh);
      const chartSum = histArray ? histArray.reduce((acc, curr) => acc + curr, 0) : 0;

      // Separar consumo anual literal de texto vs suma visual de barras del gráfico
      let literalKwh = (Number.isFinite(rawLiteral) && rawLiteral > 0) ? Math.round(rawLiteral) : null;
      if (!literalKwh && Number.isFinite(rawEstimado) && rawEstimado > 0) {
        if (!histArray || Math.abs(rawEstimado - chartSum) > 5) {
          literalKwh = Math.round(rawEstimado);
        }
      }

      let consumoAnualEst = literalKwh || 0;
      if (!consumoAnualEst && histArray && histArray.length === 12) {
        consumoAnualEst = Math.round(chartSum);
      } else if (!consumoAnualEst && histArray && histArray.length >= 6) {
        consumoAnualEst = Math.round((chartSum / histArray.length) * 12);
      }

      const initialSourceMode = literalKwh
        ? 'literal'
        : (histArray && histArray.length === 12
            ? 'chart'
            : (histArray && histArray.length >= 6 ? 'chart_partial' : 'extrapolated'));

      return {
        cups: d.cups ? String(d.cups).replace(/\s+/g, '').toUpperCase() : null,
        distribuidora: d.distribuidora || 'Distribuidora',
        comercializadora: d.comercializadora || 'Comercializadora Detectada',
        tarifaAcceso: (d.tarifaAcceso || '2.0TD').toUpperCase(),
        periodoInicio: d.periodoInicio || null,
        periodoFin: d.periodoFin || null,
        diasFactura: (() => {
          let days = parseInt(d.diasFactura, 10);
          if (d.periodoInicio && d.periodoFin) {
            const parseD = s => {
              if (!s) return null;
              const parts = String(s).split(/[\/\-.]/);
              if (parts.length === 3) {
                if (parts[0].length === 4) return new Date(parts[0], parts[1] - 1, parts[2]);
                return new Date(parts[2], parts[1] - 1, parts[0]);
              }
              return new Date(s);
            };
            const dt1 = parseD(d.periodoInicio);
            const dt2 = parseD(d.periodoFin);
            if (dt1 && dt2 && !isNaN(dt1.getTime()) && !isNaN(dt2.getTime()) && dt2 > dt1) {
              const diffDays = Math.round((dt2 - dt1) / (1000 * 60 * 60 * 24));
              if (diffDays >= 7 && diffDays <= 120) days = diffDays;
            }
          }
          return (Number.isFinite(days) && days > 0) ? days : 30;
        })(),
        potenciasContratadasKW: {
          p1: parseFloat(p1Pot) || 4.6,
          p2: parseFloat(p2Pot) || 4.6,
          p3: parseFloat(p3Pot) || 0,
          p4: parseFloat(p4Pot) || 0,
          p5: parseFloat(p5Pot) || 0,
          p6: parseFloat(p6Pot) || 0
        },
        costePotenciaEUR: parseFloat(d.costePotenciaEUR) || parseFloat((totalEur * 0.25).toFixed(2)),
        consumosKWh: {
          p1: parseFloat(p1Kwh) || parseFloat((totalKwh * 0.35).toFixed(2)),
          p2: parseFloat(p2Kwh) || parseFloat((totalKwh * 0.30).toFixed(2)),
          p3: parseFloat(p3Kwh) || parseFloat((totalKwh * 0.35).toFixed(2)),
          p4: parseFloat(p4Kwh) || 0,
          p5: parseFloat(p5Kwh) || 0,
          p6: parseFloat(p6Kwh) || 0,
          total: Number.isFinite(parseFloat(totalKwh)) ? parseFloat(totalKwh) : 350
        },
        preciosEnergiaEURKWh: {
          p1: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p1) || 0.20),
          p2: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p2) || 0.15),
          p3: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p3) || 0.10),
          p4: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p4) || 0.12),
          p5: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p5) || 0.10),
          p6: parseFloat((d.preciosEnergiaEURKWh && d.preciosEnergiaEURKWh.p6) || 0.08)
        },
        costeEnergiaEUR: parseFloat(d.costeEnergiaEUR) || parseFloat((totalEur * 0.65).toFixed(2)),
        impuestoElectricoEUR: parseFloat(d.impuestoElectricoEUR) || parseFloat((totalEur * 0.05).toFixed(2)),
        alquilerContadorEUR: parseFloat(d.alquilerContadorEUR) || 0.85,
        ivaEUR: parseFloat(d.ivaEUR) || parseFloat((totalEur * 0.21).toFixed(2)),
        totalFacturaEUR: totalEur,
        historicoMensualKWh: histArray,
        historicoMensualEtiquetas: histLabels,
        histTrimmed13: histTrimmed13,
        consumoAnualLiteralKWh: literalKwh,
        consumoAnualEstimadoKWh: consumoAnualEst > 0 ? Math.round(consumoAnualEst) : null,
        annualSourceMode: initialSourceMode,
        diagnosticoIA: d.diagnosticoIA || null,
        titular: {
          nombre: (d.titularNombre || (d.titular && d.titular.nombre) || d.nombreTitular || d.cliente)
            ? String(d.titularNombre || (d.titular && d.titular.nombre) || d.nombreTitular || d.cliente).trim()
            : null,
          nif: (d.titularNIF || (d.titular && d.titular.nif))
            ? String(d.titularNIF || (d.titular && d.titular.nif)).replace(/\s+/g, '').toUpperCase()
            : null,
          direccion: d.direccionSuministro ? String(d.direccionSuministro).trim() : null,
          cp: d.codigoPostal ? String(d.codigoPostal).trim() : null,
          municipio: d.municipio ? String(d.municipio).trim() : null,
          provincia: d.provincia ? String(d.provincia).trim() : null,
          telefono: d.telefono ? String(d.telefono).trim() : null,
          email: d.email ? String(d.email).trim() : null
        },
        fuente: 'ia'
      };
    }
  };

  /**
   * Resuelve con trazabilidad completa cómo se obtiene el consumo anual de red acumulado (kWh/año),
   * separando dato literal de factura, suma de gráfico de barras y extrapolación por días.
   */
  const SEASONAL_MONTH_WEIGHTS = [1.18, 1.12, 1.02, 0.92, 0.84, 0.88, 1.06, 1.02, 0.94, 0.94, 1.02, 1.16];
  const MONTH_LABELS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  function _parseMonthLabelToIndex(lbl) {
    if (!lbl) return -1;
    const raw = String(lbl).trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!raw) return -1;
    const keys = [
      ['ene', 'jan'], ['feb'], ['mar'], ['abr', 'apr'], ['may'], ['jun'],
      ['jul'], ['ago', 'aug'], ['sep', 'set'], ['oct'], ['nov'], ['dic', 'dec']
    ];
    for (let m = 0; m < keys.length; m++) {
      for (let k = 0; k < keys[m].length; k++) {
        if (raw.startsWith(keys[m][k]) || raw.indexOf(keys[m][k]) !== -1) return m;
      }
    }
    const isoMatch = raw.match(/(?:^|\D)(?:20\d{2})[-/](0?[1-9]|1[0-2])(?:\D|$)/);
    if (isoMatch) return parseInt(isoMatch[1], 10) - 1;
    const slashMatch = raw.match(/^(0?[1-9]|1[0-2])[-/](?:\d{2}|\d{4})$/);
    if (slashMatch) return parseInt(slashMatch[1], 10) - 1;
    return -1;
  }

  /**
   * Mapea historicoMensualKWh + etiquetas al calendario real Ene..Dic (12 valores en kWh).
   */
  function _resolveMonthlyCalendarConsumption(bill, targetAnnualKWh) {
    const annualTarget = (Number.isFinite(targetAnnualKWh) && targetAnnualKWh > 0) ? targetAnnualKWh : 4500;
    const rawHist = (bill && Array.isArray(bill.historicoMensualKWh))
      ? bill.historicoMensualKWh.map(v => parseFloat(v))
      : [];
    const validEntries = rawHist.filter(v => Number.isFinite(v) && v >= 0);

    if (validEntries.length === 0) {
      const wSum = SEASONAL_MONTH_WEIGHTS.reduce((a, b) => a + b, 0);
      return {
        monthlyKWh: SEASONAL_MONTH_WEIGHTS.map(w => Math.round(annualTarget * (w / wSum))),
        source: 'seasonal_weights',
        hasMonthlyData: false
      };
    }

    const labels = (bill && Array.isArray(bill.historicoMensualEtiquetas)) ? bill.historicoMensualEtiquetas : [];
    const cal = new Array(12).fill(null);
    let labelMatches = 0;
    for (let i = 0; i < rawHist.length; i++) {
      const val = rawHist[i];
      if (!Number.isFinite(val) || val < 0) continue;
      const mIdx = _parseMonthLabelToIndex(labels[i]);
      if (mIdx >= 0 && mIdx < 12) {
        cal[mIdx] = val;
        labelMatches++;
      }
    }

    const minMatchesRequired = Math.min(validEntries.length, 3);
    if (labelMatches < minMatchesRequired) {
      for (let m = 0; m < 12; m++) cal[m] = null;
      const limit = Math.min(12, rawHist.length);
      for (let i = 0; i < limit; i++) {
        if (Number.isFinite(rawHist[i]) && rawHist[i] >= 0) cal[i] = rawHist[i];
      }
    }

    let sumKnown = 0;
    let knownCount = 0;
    let missingWeightSum = 0;
    for (let m = 0; m < 12; m++) {
      if (typeof cal[m] === 'number' && Number.isFinite(cal[m])) {
        sumKnown += cal[m];
        knownCount++;
      } else {
        missingWeightSum += SEASONAL_MONTH_WEIGHTS[m];
      }
    }

    if (knownCount < 12 && missingWeightSum > 0) {
      const residual = Math.max(0, annualTarget - sumKnown);
      const fallbackTotal = residual > 0 ? residual : (sumKnown > 0 ? (sumKnown / Math.max(knownCount, 1)) * (12 - knownCount) : annualTarget);
      for (let m = 0; m < 12; m++) {
        if (cal[m] === null) {
          cal[m] = fallbackTotal * (SEASONAL_MONTH_WEIGHTS[m] / missingWeightSum);
        }
      }
    }

    const sumCal = cal.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    // Si el anual objetivo coincide con la suma mensual editada ('chart'), preservar valores exactos kWh a kWh;
    // si viene de literal de factura distinto (>2%), escalar manteniendo la forma horaria/estacional exacta.
    const needsScale = (sumCal > 0 && annualTarget > 0 && Math.abs(sumCal - annualTarget) > Math.max(12, annualTarget * 0.015));
    const scaleFactor = needsScale ? (annualTarget / sumCal) : 1.0;

    return {
      monthlyKWh: cal.map(v => Math.max(0, Math.round((Number.isFinite(v) ? v : 0) * scaleFactor))),
      source: knownCount >= 12 ? 'bill_monthly' : 'bill_partial',
      hasMonthlyData: true
    };
  }

  function _syncMonthlyConsumptionSSOT(bill, comp) {
    if (typeof window === 'undefined') return;
    if (!window.solarProjectConfig) window.solarProjectConfig = {};
    const targetAnnual = (comp && comp.consumoAnualKWh > 0) ? comp.consumoAnualKWh : 4500;
    const trace = _resolveMonthlyCalendarConsumption(bill, targetAnnual);
    if (bill) bill._resolvedMonthlyKWh = trace.monthlyKWh.slice();
    if (trace.hasMonthlyData) {
      window.solarProjectConfig.billMonthlyConsumptionKWh = {
        monthlyKWh: trace.monthlyKWh.slice(),
        source: trace.source,
        labels: (bill && Array.isArray(bill.historicoMensualEtiquetas)) ? bill.historicoMensualEtiquetas.slice() : MONTH_LABELS_ES.slice(),
        historicoMensualKWh: (bill && Array.isArray(bill.historicoMensualKWh)) ? bill.historicoMensualKWh.slice() : null,
        updatedAt: Date.now()
      };
    } else if (window.solarProjectConfig.billMonthlyConsumptionKWh) {
      delete window.solarProjectConfig.billMonthlyConsumptionKWh;
    }
    return trace;
  }

  function _resolveAnnualGridConsumption(bill) {
    const days = Math.max(parseInt(bill && bill.diasFactura, 10) || 30, 1);
    const factorAnual = 365.0 / days;
    const periodKwh = Math.max(0, parseFloat(bill && bill.consumosKWh && bill.consumosKWh.total) || 0);

    // Factor estacional según perfil de usuario (residencial vs comercial/oficina vs industrial) y mes de la factura
    const rawProfile = ((typeof window !== 'undefined' && window.solarProjectConfig && window.solarProjectConfig.loadProfile) || 'residencial').toLowerCase();
    const profileKey = rawProfile.includes('indust') ? 'industrial' : ((rawProfile.includes('comerc') || rawProfile.includes('ofic')) ? 'comercial' : 'residencial');
    const seasonalTable = {
      residencial: [1.14, 1.08, 0.96, 0.88, 0.86, 0.96, 1.12, 1.14, 0.96, 0.88, 0.98, 1.14],
      comercial:   [1.04, 1.02, 0.98, 0.95, 0.96, 1.04, 1.08, 0.88, 1.00, 0.98, 1.02, 1.05],
      industrial:  [1.02, 1.02, 1.03, 1.01, 1.02, 1.03, 1.02, 0.75, 1.02, 1.03, 1.03, 1.02]
    };
    const monthNamesShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const profileLabels = { residencial: 'Residencial', comercial: 'Comercial', industrial: 'Industrial' };
    let monthIdx = new Date().getMonth();
    const dateStr = (bill && (bill.periodoFin || bill.fechaEmision || bill.periodoInicio)) || '';
    const isoMatch = String(dateStr).match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
    const esMatch = String(dateStr).match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/);
    if (isoMatch) {
      const m = parseInt(isoMatch[2], 10);
      if (m >= 1 && m <= 12) monthIdx = m - 1;
    } else if (esMatch) {
      const m = parseInt(esMatch[2], 10);
      if (m >= 1 && m <= 12) monthIdx = m - 1;
    }
    const seasonalFactor = (seasonalTable[profileKey] && seasonalTable[profileKey][monthIdx]) || 1.0;
    const extrapolatedLinearKWh = periodKwh > 0 ? Math.round(periodKwh * factorAnual) : 0;
    const extrapolatedKWh = periodKwh > 0 ? Math.round((periodKwh * factorAnual) / seasonalFactor) : 0;

    const rawHist = (bill && Array.isArray(bill.historicoMensualKWh))
      ? bill.historicoMensualKWh.map(v => parseFloat(v)).filter(v => Number.isFinite(v) && v >= 0)
      : [];
    const chartMonthsCount = rawHist.length;
    const chartRawSum = rawHist.reduce((a, b) => a + b, 0);
    const chartAnnualKWh = chartMonthsCount >= 12
      ? Math.round(chartRawSum)
      : (chartMonthsCount >= 6 ? Math.round((chartRawSum / chartMonthsCount) * 12) : 0);

    const literalKWh = (bill && Number.isFinite(parseFloat(bill.consumoAnualLiteralKWh)) && parseFloat(bill.consumoAnualLiteralKWh) > 0)
      ? Math.round(parseFloat(bill.consumoAnualLiteralKWh))
      : ((bill && Number.isFinite(parseFloat(bill.consumoAnualEstimadoKWh)) && parseFloat(bill.consumoAnualEstimadoKWh) > 0 && chartMonthsCount === 0)
          ? Math.round(parseFloat(bill.consumoAnualEstimadoKWh))
          : 0);

    const hasBothHistorical = (literalKWh > 0 && chartAnnualKWh > 0);
    const discrepancyPct = hasBothHistorical
      ? Math.round((Math.abs(chartAnnualKWh - literalKWh) / Math.max(literalKWh, 1)) * 1000) / 10
      : 0;
    const hasDiscrepancy = hasBothHistorical && discrepancyPct > 5.0;

    let mode = (bill && bill.annualSourceMode) || null;
    if (mode === 'literal' && literalKWh <= 0) mode = null;
    if (mode === 'chart' && chartMonthsCount < 12) mode = chartMonthsCount >= 6 ? 'chart_partial' : null;
    if (mode === 'chart_partial' && chartMonthsCount < 6) mode = null;
    if (mode === 'extrapolated' && extrapolatedKWh <= 0 && !periodKwh) mode = null;

    if (!mode) {
      if (literalKWh > 0) mode = 'literal';
      else if (chartMonthsCount >= 12) mode = 'chart';
      else if (chartMonthsCount >= 6) mode = 'chart_partial';
      else if (extrapolatedKWh > 0) mode = 'extrapolated';
      else mode = 'fallback';
    }

    let annualKWh = 4500;
    let badgeLabel = 'Estimación base';
    let formulaText = 'Sin consumo facturado ni histórico; referencia base de 4.500 kWh/año.';

    if (mode === 'literal') {
      annualKWh = literalKWh;
      badgeLabel = 'Literal factura';
      formulaText = 'Dato explícito leído en factura ("últimos 12 meses"): ' + literalKWh.toLocaleString('es-ES') + ' kWh/año.';
    } else if (mode === 'chart') {
      annualKWh = chartAnnualKWh;
      badgeLabel = 'Gráfico 12m';
      formulaText = 'Suma exacta de las ' + chartMonthsCount + ' barras mensuales = ' + chartAnnualKWh.toLocaleString('es-ES') + ' kWh/año' + (bill.histTrimmed13 ? ' (recortado a los últimos 12 meses).' : '.');
    } else if (mode === 'chart_partial') {
      annualKWh = chartAnnualKWh;
      badgeLabel = 'Media ' + chartMonthsCount + 'm';
      formulaText = 'Media anualizada de ' + chartMonthsCount + ' barras: ' + Math.round(chartRawSum).toLocaleString('es-ES') + ' kWh ÷ ' + chartMonthsCount + ' × 12 = ' + chartAnnualKWh.toLocaleString('es-ES') + ' kWh/año.';
    } else if (mode === 'extrapolated' && extrapolatedKWh > 0) {
      annualKWh = extrapolatedKWh;
      badgeLabel = 'Extrapolado (' + days + 'd · ' + profileLabels[profileKey] + ')';
      formulaText = 'Ajuste estacional (' + profileLabels[profileKey] + ' · ' + monthNamesShort[monthIdx] + '): ' +
        Math.round(periodKwh).toLocaleString('es-ES') + ' kWh ÷ ' + days + ' días × 365 ÷ ' +
        seasonalFactor.toFixed(2).replace('.', ',') + ' = ' + extrapolatedKWh.toLocaleString('es-ES') + ' kWh/año.';
    }

    return {
      annualKWh: Math.round(annualKWh),
      mode: mode,
      badgeLabel: badgeLabel,
      formulaText: formulaText,
      literalKWh: literalKWh,
      chartAnnualKWh: chartAnnualKWh,
      chartRawSum: Math.round(chartRawSum),
      chartMonthsCount: chartMonthsCount,
      extrapolatedKWh: extrapolatedKWh,
      hasBothHistorical: hasBothHistorical,
      discrepancyPct: discrepancyPct,
      hasDiscrepancy: hasDiscrepancy
    };
  }

  /**
   * 2. MOTOR DE COMPARATIVA FOTOVOLTAICA (BEFORE VS AFTER SOLAR)
   */
  function computeComparison(bill) {
    if (!bill) return null;

    let kwp = 4.5;
    let annualYieldKWh = 6500;
    let batCap = 0;

    if (typeof getProjectCalcs === 'function') {
      const d = getProjectCalcs();
      if (d && d.numPanels > 0) {
        kwp = (d.numPanels * (d.cfg.potencia || 450)) / 1000.0;
        annualYieldKWh = d.annualKWh || (kwp * 1450);
      }
    }
    const batEl = document.getElementById('cfg-pres-bat-opt');
    if (batEl) batCap = parseFloat(batEl.value) || 0;

    const days = bill.diasFactura || 30;
    const factorAnual = 365.0 / Math.max(days, 1);

    // [SSOT Trazabilidad]: Separar literal de factura, suma de gráfico de barras y extrapolación por días
    const annualTrace = _resolveAnnualGridConsumption(bill);
    const consumoAnualKWh = annualTrace.annualKWh;
    const monthlyTrace = _resolveMonthlyCalendarConsumption(bill, consumoAnualKWh);
    bill._resolvedMonthlyKWh = monthlyTrace.monthlyKWh.slice();
    BILL_AUDITOR_STATE.currentBill = bill;

    const gastoAnualActualEUR = bill.totalFacturaEUR > 0 ? (bill.totalFacturaEUR * factorAnual) : (consumoAnualKWh * 0.22);
    const gastoMensualActualEUR = gastoAnualActualEUR / 12.0;

    let _fin = null;
    if (typeof calculateFinancialModel === 'function') {
      try { _fin = calculateFinancialModel(); } catch (errFin) {
        if (window.RA && window.RA.log) window.RA.log.warn('calculateFinancialModel no disponible para comparativa', errFin);
      }
    }
    let baseAutarquia = Math.min(0.95, annualYieldKWh / Math.max(consumoAnualKWh, 1));
    if (_fin && Number.isFinite(_fin.autarquiaPct) && _fin.autarquiaPct > 0) {
      baseAutarquia = Math.max(0.05, Math.min(0.95, _fin.autarquiaPct / 100));
    }
    const autarquiaReal = Math.min(baseAutarquia, annualYieldKWh / Math.max(consumoAnualKWh, 1));
    const autoconsumoAnualKWh = consumoAnualKWh * autarquiaReal;
    const excedenteAnualKWh = Math.max(annualYieldKWh - autoconsumoAnualKWh, 0);

    const precioMedioCompra = (bill.consumosKWh.total > 0 && bill.costeEnergiaEUR > 0)
      ? (bill.costeEnergiaEUR / bill.consumosKWh.total)
      : 0.19;
    const precioCompensacion = (_fin && Number.isFinite(_fin.precioCompensacionEUR)) ? _fin.precioCompensacionEUR : 0.09;

    const _alquilerMensualFallback = (typeof window.RA_BILL_METER_RENTAL_EUR_MO === 'number' && Number.isFinite(window.RA_BILL_METER_RENTAL_EUR_MO) && window.RA_BILL_METER_RENTAL_EUR_MO >= 0) ? window.RA_BILL_METER_RENTAL_EUR_MO : 0.85;
    const costeAlquilerAnual = (typeof bill.alquilerContadorEUR === 'number' && Number.isFinite(bill.alquilerContadorEUR) && bill.alquilerContadorEUR >= 0)
      ? (bill.alquilerContadorEUR > 0 ? bill.alquilerContadorEUR * factorAnual : 0)
      : (12 * _alquilerMensualFallback);
    const costeTerminoFijoAnual = (bill.costePotenciaEUR > 0 ? (bill.costePotenciaEUR * factorAnual) : 220) + costeAlquilerAnual;
    const energiaCompradaRedAnualKWh = Math.max(consumoAnualKWh - autoconsumoAnualKWh, 0);
    const costeEnergiaRedAnual = energiaCompradaRedAnualKWh * precioMedioCompra;
    const ingresoCompensacionExcedenteAnual = excedenteAnualKWh * precioCompensacion;

    const costeEnergiaNetoAnual = Math.max(costeEnergiaRedAnual - ingresoCompensacionExcedenteAnual, 0);
    const subtotalConSolar = costeTerminoFijoAnual + costeEnergiaNetoAnual;
    const ieFactor = (bill.impuestoElectricoEUR > 0 || bill.impuestoElectricoPct > 0) ? 1.0511269632 : 1.0;
    const baseIvaConSolar = subtotalConSolar * ieFactor;
    const ivaConSolar = baseIvaConSolar * 0.21;
    const gastoAnualConSolarEUR = baseIvaConSolar + ivaConSolar;
    const gastoMensualConSolarEUR = gastoAnualConSolarEUR / 12.0;

    const ahorroAnualEUR = Math.max(gastoAnualActualEUR - gastoAnualConSolarEUR, 0);
    const ahorroMensualEUR = ahorroAnualEUR / 12.0;
    const porcentajeAhorro = gastoAnualActualEUR > 0 ? Math.round((ahorroAnualEUR / gastoAnualActualEUR) * 100) : 70;

    let cuotaFinanciacionMensual = 0;
    let balanceNetoConFinanciacion = ahorroMensualEUR;
    if (_fin && _fin.cuotaMensual) {
      cuotaFinanciacionMensual = _fin.cuotaMensual;
      balanceNetoConFinanciacion = ahorroMensualEUR - cuotaFinanciacionMensual;
    }

    const titOut = bill.titular || {};
    const potMaxKW = Math.max(
      (bill.potenciasContratadasKW && bill.potenciasContratadasKW.p1) || 0,
      (bill.potenciasContratadasKW && bill.potenciasContratadasKW.p2) || 0
    );

    return {
      consumoAnualKWh: Math.round(consumoAnualKWh),
      annualTrace: annualTrace,
      monthlyConsumptionKWh: monthlyTrace.monthlyKWh.slice(),
      monthlyConsumptionSource: monthlyTrace.source,
      titular: titOut.nombre || '',
      cifNif: titOut.nif || '',
      telefono: titOut.telefono || '',
      email: titOut.email || '',
      direccionSuministro: titOut.direccion || '',
      municipio: titOut.municipio || '',
      provincia: titOut.provincia || '',
      cp: titOut.cp || '',
      cups: bill.cups || '',
      distribuidora: bill.distribuidora || '',
      potenciaContratadaP1: potMaxKW,
      precioMedioKWh: Number(precioMedioCompra.toFixed(4)),
      gastoAnualActualEUR: Math.round(gastoAnualActualEUR),
      gastoMensualActualEUR: Math.round(gastoMensualActualEUR),
      gastoAnualConSolarEUR: Math.round(gastoAnualConSolarEUR),
      gastoMensualConSolarEUR: Math.round(gastoMensualConSolarEUR),
      ahorroAnualEUR: Math.round(ahorroAnualEUR),
      ahorroMensualEUR: Math.round(ahorroMensualEUR),
      porcentajeAhorro: Math.min(porcentajeAhorro, 95),
      autoconsumoAnualKWh: Math.round(autoconsumoAnualKWh),
      excedenteAnualKWh: Math.round(excedenteAnualKWh),
      autarquiaPct: Math.round(autarquiaReal * 100),
      cuotaFinanciacionMensual: Math.round(cuotaFinanciacionMensual),
      balanceNetoConFinanciacion: Math.round(balanceNetoConFinanciacion),
      kwp: kwp,
      annualYieldKWh: Math.round(annualYieldKWh),
      batCap: batCap
    };
  }

  /**
   * 3. RENDERIZADO DEL MODAL GLASSMORFICO DE AUDITORÍA
   */
  function ensureModalDOM() {
    let modal = document.getElementById('ra-bill-auditor-modal');
    if (modal) return modal;

    const modalHTML = `
      <div id="ra-bill-auditor-modal" style="display:none;position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(231,234,238,0.82);backdrop-filter:blur(10px);z-index:150000;align-items:center;justify-content:center;font-family:var(--font-sans, system-ui, -apple-system, sans-serif);">
        <div style="width:960px;max-width:96vw;max-height:94vh;background:#ebedf0;border:1px solid rgba(255,255,255,0.88);box-shadow:14px 14px 32px rgba(163,177,198,0.52),-10px -10px 26px rgba(255,255,255,0.94);border-radius:22px;overflow:hidden;display:flex;flex-direction:column;color:#382a21;">
          
          <!-- Header -->
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #dfe3e8;background:#f3f5f8;">
            <div style="display:flex;align-items:center;gap:12px;">
              <div style="width:38px;height:38px;border-radius:9px;background:linear-gradient(135deg,#f59e0b,#d97706);display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px rgba(245,158,11,0.45);">
                <span style="font-size:20px;">📄</span>
              </div>
              <div>
                <h3 style="margin:0;font-size:15px;font-weight:600;letter-spacing:-0.3px;color:#382a21;text-transform:uppercase;">Auditoría de Factura Eléctrica &amp; Comparativa de Ahorro</h3>
                <span style="font-size:10.5px;color:#57606a;font-weight:600;">Doble motor: IA Multimodal (PDF / Fotos) + Motor Local Offline (CSV / Reglas)</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <div id="bill-ai-key-pill" style="display:flex;align-items:center;gap:6px;background:rgba(168,85,247,0.15);border:1px solid rgba(168,85,247,0.35);padding:4px 10px;border-radius:20px;font-size:10px;cursor:pointer;transition:all 0.2s;">
                <span id="bill-ai-key-dot" style="width:7px;height:7px;border-radius:50%;background:#a855f7;"></span>
                <span id="bill-ai-key-text" style="color:#7c3aed;font-weight:600;">IA Gemini</span>
              </div>
              <button id="btn-close-bill-modal" style="background:#ebedf0;border:1px solid rgba(255,255,255,0.85);color:#382a21;width:32px;height:32px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:14px;transition:all 0.2s;">✕</button>
            </div>
          </div>

          <!-- Body (Grid 2 columnas) -->
          <div style="display:grid;grid-template-columns:1.08fr 1fr;gap:20px;padding:20px 24px;overflow-y:auto;flex:1;">
            
            <!-- Columna Izquierda: Controles y Extracción -->
            <div style="display:flex;flex-direction:column;gap:14px;">
              
              <!-- Selector de Motor (Tabs Segmentados) -->
              <div style="display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:10px;font-weight:600;color:#57606a;text-transform:uppercase;letter-spacing:0.5px;">Motor de Procesamiento:</span>
                  <span id="engine-hint-label" style="font-size: 10px;color:#a855f7;font-weight:600;">Recomendado para PDFs y fotos</span>
                </div>
                <div style="display:grid;grid-template-columns:1.2fr 1.3fr 1.1fr;gap:6px;background:#f3f5f8;padding:4px;border-radius:8px;border:1px solid #dfe3e8;">
                  <button id="engine-tab-auto" type="button" style="background:rgba(245,158,11,0.25);border:1px solid #f59e0b;color:#b45309;font-size:10px;font-weight:600;padding:6px;border-radius:6px;cursor:pointer;transition:all 0.2s;">
                    🔄 Auto (Inteligente)
                  </button>
                  <button id="engine-tab-ai" type="button" style="background:transparent;border:1px solid transparent;color:#57606a;font-size:10px;font-weight:600;padding:6px;border-radius:6px;cursor:pointer;transition:all 0.2s;">
                    🧠 Motor IA (Gemini)
                  </button>
                  <button id="engine-tab-local" type="button" style="background:transparent;border:1px solid transparent;color:#57606a;font-size:10px;font-weight:600;padding:6px;border-radius:6px;cursor:pointer;transition:all 0.2s;">
                    ⚡ Local (CSV/Reglas)
                  </button>
                </div>
              </div>

              <!-- Mini Diálogo de Configuración de API Key (Oculto por defecto) -->
              <div id="bill-api-key-box" style="display:none;background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);border-radius:8px;padding:10px;flex-direction:column;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:10px;font-weight:600;color:#7c3aed;">🔑 Configuración de Google Gemini API Key</span>
                  <button id="btn-close-key-box" type="button" style="background:none;border:none;color:#57606a;cursor:pointer;font-size:11px;">✕</button>
                </div>
                <div style="font-size: 10px;color:#57606a;">
                  Introduce tu clave para habilitar la extracción multimodal (PDFs y fotos):
                </div>
                <div style="display:flex;gap:6px;">
                  <input type="password" id="bill-gemini-key-input" placeholder="AIzaSy..." style="flex:1;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:5px 8px;border-radius:4px;">
                  <button id="btn-save-bill-gemini-key" type="button" style="background:#a855f7;border:none;color:#382a21;font-size:10px;font-weight:600;padding:5px 12px;border-radius:4px;cursor:pointer;">Guardar</button>
                </div>
              </div>

              <!-- Dropzone Dual -->
              <div id="bill-dropzone" style="border:2px dashed rgba(245,158,11,0.45);background:rgba(245,158,11,0.04);border-radius:10px;padding:18px;text-align:center;cursor:pointer;transition:all 0.2s;display:flex;flex-direction:column;align-items:center;gap:6px;position:relative;">
                <input type="file" id="bill-file-input" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.json" style="display:none;">
                
                <div id="dropzone-idle-content" style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                  <span style="font-size:28px;">📄⚡</span>
                  <span style="font-size:12px;font-weight:600;color:#c27d03;">Arrastra tu factura aquí o haz clic para subir</span>
                  <span style="font-size: 10px;color:#57606a;">Soporta: <b>PDF oficial</b> · <b>Fotos del móvil (JPG/PNG)</b> · <b>CSV Datadis</b> · <b>TXT</b></span>
                </div>

                <div id="dropzone-loading-content" style="display:none;flex-direction:column;align-items:center;gap:10px;padding:6px 0;">
                  <div style="width:26px;height:26px;border:3px solid rgba(168,85,247,0.3);border-top-color:#c084fc;border-radius:50%;animation:billSpin 0.8s linear infinite;"></div>
                  <span id="dropzone-loading-msg" style="font-size:11.5px;font-weight:600;color:#7c3aed;">Analizando factura con IA de Google Gemini...</span>
                  <span style="font-size: 10px;color:#57606a;">Extrayendo CUPS, potencias contratadas, consumos horarios y términos económicos...</span>
                </div>
              </div>

              <!-- Pegar texto directo opcional -->
              <div style="display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:10px;font-weight:600;color:#57606a;text-transform:uppercase;">O pega el texto copiado de la factura:</span>
                  <div style="display:flex;gap:6px;">
                    <button id="btn-parse-pasted-local" type="button" style="font-size: 10px;background:rgba(245,158,11,0.18);border:1px solid #f59e0b;color:#b45309;padding:2px 8px;border-radius:4px;cursor:pointer;font-weight:600;">⚡ Analizar Local</button>
                    <button id="btn-parse-pasted-ai" type="button" style="font-size: 10px;background:rgba(168,85,247,0.22);border:1px solid #a855f7;color:#7c3aed;padding:2px 8px;border-radius:4px;cursor:pointer;font-weight:600;">🧠 Analizar con IA</button>
                  </div>
                </div>
                <textarea id="bill-raw-textarea" rows="2" placeholder="Pega aquí el texto copiado de tu factura (Endesa, Iberdrola, Naturgy, etc.)..." style="width:100%;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;color:#382a21;font-size: 10px;font-family:monospace;padding:8px;resize:none;box-sizing:border-box;"></textarea>
              </div>

              <!-- Formulario de Campos Auditados / Editables -->
              <div style="background:#f3f5f8;border:1px solid #dfe3e8;border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:8px;">
                <div style="font-size:10px;font-weight:600;color:#c27d03;text-transform:uppercase;border-bottom:1px solid #dfe3e8;padding-bottom:6px;display:flex;justify-content:space-between;align-items:center;">
                  <span>Datos Extraídos de la Factura</span>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span id="bill-detected-source-badge" style="display:none;background:rgba(16,185,129,0.2);border:1px solid #10b981;color:#059669;font-size: 10px;font-weight:600;padding:1px 6px;border-radius:4px;">🧠 IA</span>
                    <span id="bill-detected-company" style="color:#0284c7;font-weight:600;">Sin factura</span>
                  </div>
                </div>

                <!-- Datos del Titular / Cliente detectados (vista previa editable → documentación) -->
                <div id="bill-titular-block" style="display:none;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.28);border-radius:6px;padding:8px 10px;">
                  <div style="font-size: 10px;font-weight:600;color:#0284c7;text-transform:uppercase;margin-bottom:6px;">Datos del Titular / Cliente (se aplican a la documentación si están vacíos)</div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                    <input type="text" id="bill-edit-tit-nombre" placeholder="Nombre / Razón social" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-nif" placeholder="NIF / CIF" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-tel" placeholder="Teléfono" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-email" placeholder="Email" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-dir" placeholder="Dirección de suministro" style="grid-column:1 / -1;width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-cp" placeholder="C.P." style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-mun" placeholder="Municipio" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                    <input type="text" id="bill-edit-tit-prov" placeholder="Provincia" style="grid-column:1 / -1;width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                </div>

                <!-- Tarjeta de Diagnóstico Inteligente IA -->
                <div id="bill-ai-diag-card" style="display:none;background:#f3f5f8;border:1px solid rgba(168,85,247,0.35);border-radius:6px;padding:8px 10px;gap:6px;align-items:flex-start;">
                  <span style="font-size:14px;">💡</span>
                  <div style="display:flex;flex-direction:column;gap:2px;">
                    <span style="font-size: 10px;font-weight:600;color:#7c3aed;text-transform:uppercase;">Diagnóstico Inteligente:</span>
                    <span id="bill-ai-diag-text" style="font-size: 10px;color:#382a21;line-height:1.35;">-</span>
                  </div>
                </div>

                <!-- Tarjeta Transparente de Trazabilidad del Consumo Anual de Red -->
                <div id="bill-ai-history-card" style="display:none;flex-direction:column;gap:6px;background:#f3f5f8;border:1px solid rgba(14,165,233,0.35);border-radius:7px;padding:8px 10px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span style="font-size:12px;">📊</span>
                      <span style="font-size:10px;font-weight:600;color:#382a21;">Consumo Anual Acumulado:</span>
                      <span id="bill-annual-source-pill" style="font-size:9px;font-weight:600;padding:1px 6px;border-radius:4px;background:rgba(56,189,248,0.2);border:1px solid rgba(56,189,248,0.45);color:#0284c7;">--</span>
                    </div>
                    <span id="bill-ai-history-kwh" style="font-size:12px;font-weight:600;color:#0284c7;">0 kWh/año</span>
                  </div>
                  <div id="bill-annual-formula-text" style="font-size:9.5px;color:#382a21;line-height:1.35;">--</div>
                  <div id="bill-annual-discrepancy-alert" style="display:none;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.45);border-radius:5px;padding:5px 8px;font-size:9.5px;color:#b45309;line-height:1.35;"></div>
                  <div id="bill-annual-mode-switch" style="display:none;flex-wrap:wrap;gap:4px;"></div>
                  <div id="bill-monthly-bars-wrap" style="display:none;flex-direction:column;gap:4px;border-top:1px dashed #cbd5e1;padding-top:6px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:9px;color:#57606a;font-weight:600;">
                      <span>MESES EXTRAÍDOS DEL GRÁFICO (EDITABLES EN kWh):</span>
                      <span id="bill-monthly-bars-sum" style="color:#0284c7;font-weight:600;">0 kWh</span>
                    </div>
                    <div id="bill-monthly-bars-strip" style="display:grid;grid-template-columns:repeat(6, minmax(0, 1fr));gap:4px;"></div>
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">CUPS:</label>
                    <input type="text" id="bill-edit-cups" value="" placeholder="ES0021..." style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Tarifa Acceso:</label>
                    <input type="text" id="bill-edit-tarifa" value="2.0TD" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Importe Factura (€):</label>
                    <input type="number" id="bill-edit-total" value="125.00" step="1" style="width:100%;background:#ffffff;border:1px solid rgba(245,158,11,0.5);color:#c27d03;font-weight:600;font-size:11px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Consumo Facturado (kWh):</label>
                    <input type="number" id="bill-edit-kwh" value="450" step="10" style="width:100%;background:#ffffff;border:1px solid rgba(14,165,233,0.5);color:#0284c7;font-weight:600;font-size:11px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Días Facturados:</label>
                    <input type="number" id="bill-edit-days" value="30" step="1" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Potencia P1 / P2 (kW):</label>
                    <input type="text" id="bill-edit-pot" value="4.6 kW" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Precio Energía P1 (€/kWh):</label>
                    <input type="number" id="bill-edit-price-p1" value="0.20" step="0.01" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                  <div>
                    <label style="font-size: 10px;color:#57606a;display:block;margin-bottom:2px;">Precio Energía Valle P3 (€/kWh):</label>
                    <input type="number" id="bill-edit-price-p3" value="0.11" step="0.01" style="width:100%;background:#ffffff;border:1px solid #cbd5e1;color:#382a21;font-size:10px;padding:4px 6px;border-radius:4px;box-sizing:border-box;">
                  </div>
                </div>

                <button id="btn-recalculate-bill" style="background:rgba(245,158,11,0.2);border:1px solid #f59e0b;color:#b45309;font-size:10px;font-weight:600;padding:6px;border-radius:5px;cursor:pointer;margin-top:2px;">
                  🔄 Actualizar Comparativa de Ahorro
                </button>
              </div>

            </div>

            <!-- Columna Derecha: Comparativa Antes vs Con Solar & Gráficos -->
            <div style="display:flex;flex-direction:column;gap:12px;">
              
              <!-- Tarjeta de Resumen de Impacto -->
              <div style="background:#f3f5f8;border:1px solid rgba(16,185,129,0.35);border-radius:10px;padding:14px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div style="font-size: 10px;color:#57606a;font-weight:600;text-transform:uppercase;">Ahorro Anual Estimado</div>
                  <div id="bill-resumen-ahorro-anual" style="font-size:22px;font-weight:600;color:#059669;">0 € / año</div>
                  <div id="bill-resumen-ahorro-mes" style="font-size:11px;color:#059669;font-weight:600;">0 € / mes de reducción</div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size: 10px;color:#57606a;font-weight:600;text-transform:uppercase;">Reducción en Factura</div>
                  <div id="bill-resumen-pct-ahorro" style="font-size:24px;font-weight:600;color:#b45309;">-0%</div>
                  <div id="bill-resumen-autarquia" style="font-size:10px;color:#382a21;font-weight:600;">Autarquía: 0%</div>
                </div>
              </div>

              <!-- Gráfico SVG Comparativo: Factura Actual vs Con Solar -->
              <div style="background:#f3f5f8;border:1px solid #dfe3e8;border-radius:8px;padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                  <span style="font-size:10px;font-weight:600;color:#382a21;text-transform:uppercase;">Comparativa Mensual (€/mes)</span>
                  <span style="font-size: 10px;color:#059669;font-weight:600;">Antes vs Después</span>
                </div>
                <div id="bill-comparison-chart-wrap" style="height:140px;width:100%;position:relative;">
                  <!-- SVG Inyectado dinámicamente -->
                </div>
              </div>

              <!-- Desglose Comparativo en Tabla -->
              <div style="background:#f3f5f8;border:1px solid #dfe3e8;border-radius:8px;padding:10px;font-size:10px;">
                <table style="width:100%;border-collapse:collapse;">
                  <thead>
                    <tr style="border-bottom:1px solid #dfe3e8;color:#57606a;">
                      <th style="text-align:left;padding:4px;">Concepto</th>
                      <th style="text-align:right;padding:4px;color:#ef4444;">Sin Solar</th>
                      <th style="text-align:right;padding:4px;color:#059669;">Con RA</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style="border-bottom:1px solid #dfe3e8;">
                      <td style="padding:4px;">Gasto Mensual Medio</td>
                      <td id="table-val-gasto-sin" style="text-align:right;padding:4px;font-weight:600;">125 €</td>
                      <td id="table-val-gasto-con" style="text-align:right;padding:4px;font-weight:600;color:#059669;">35 €</td>
                    </tr>
                    <tr style="border-bottom:1px solid #dfe3e8;">
                      <td style="padding:4px;">Gasto Anual Acumulado</td>
                      <td id="table-val-anual-sin" style="text-align:right;padding:4px;font-weight:600;">1.500 €</td>
                      <td id="table-val-anual-con" style="text-align:right;padding:4px;font-weight:600;color:#059669;">420 €</td>
                    </tr>
                    <tr style="border-bottom:1px solid #dfe3e8;">
                      <td style="padding:4px;">
                        <div>Consumo Red (kWh/año)</div>
                        <div id="table-val-kwh-source" style="font-size:8.5px;color:#0284c7;opacity:0.85;">--</div>
                      </td>
                      <td id="table-val-kwh-sin" style="text-align:right;padding:4px;">5.450 kWh</td>
                      <td id="table-val-kwh-con" style="text-align:right;padding:4px;color:#0284c7;">1.635 kWh</td>
                    </tr>
                    <tr>
                      <td style="padding:4px;">Balance Neto (con cuota fin.)</td>
                      <td style="text-align:right;padding:4px;color:#57606a;">-</td>
                      <td id="table-val-balance-fin" style="text-align:right;padding:4px;font-weight:600;color:#b45309;">+38 €/mes</td>
                    </tr>
                  </tbody>
                </table>
              </div>

            </div>

          </div>

          <!-- Footer Acciones -->
          <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 24px;border-top:1px solid #dfe3e8;background:#f3f5f8;">
            <div style="font-size: 10px;color:#57606a;">
              Los datos auditados se aplican automáticamente al modelo financiero y a la propuesta PDF.
            </div>
            <div style="display:flex;gap:10px;">
              <button id="btn-cancel-bill-modal" style="background:#ebedf0;border:1px solid rgba(255,255,255,0.85);color:#382a21;font-size:11px;font-weight:600;padding:8px 16px;border-radius:6px;cursor:pointer;">
                Cerrar
              </button>
              <button id="btn-apply-bill-data" style="background:linear-gradient(135deg,#e8a204,#d63d1b);border:none;color:#ffffff;font-size:11px;font-weight:600;padding:8px 20px;border-radius:6px;cursor:pointer;box-shadow:0 0 12px rgba(16,185,129,0.35);">
                ✓ Aplicar Datos Reales al Presupuesto
              </button>
            </div>
          </div>

        </div>
      </div>
      <style>
        @keyframes billSpin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      </style>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHTML);
    modal = document.getElementById('ra-bill-auditor-modal');
    setupModalEvents(modal);
    return modal;
  }

  /**
   * 4. RENDERIZADO DEL GRÁFICO COMPARATIVO EN SVG
   */
  function renderComparisonSVG(comp) {
    const wrap = document.getElementById('bill-comparison-chart-wrap');
    if (!wrap) return;

    if (!comp) {
      wrap.innerHTML = '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:#57606a;font-size:11px;">Sube una factura para generar el gráfico comparativo</div>';
      return;
    }

    const sin = comp.gastoMensualActualEUR || 120;
    const con = comp.gastoMensualConSolarEUR || 35;
    const maxVal = Math.max(sin, con, 150) * 1.2;

    const barHeightSin = Math.round((sin / maxVal) * 90);
    const barHeightCon = Math.round((con / maxVal) * 90);

    const svgHTML = `
      <svg viewBox="0 0 380 130" style="width:100%;height:100%;overflow:visible;">
        <line x1="40" y1="20" x2="360" y2="20" stroke="#dfe3e8" stroke-dasharray="3,3" />
        <line x1="40" y1="65" x2="360" y2="65" stroke="#dfe3e8" stroke-dasharray="3,3" />
        <line x1="40" y1="110" x2="360" y2="110" stroke="#cbd5e1" />

        <g>
          <rect x="90" y="${110 - barHeightSin}" width="65" height="${barHeightSin}" rx="4" fill="url(#gradSinSolar)" />
          <text x="122.5" y="${102 - barHeightSin}" fill="#dc2626" font-size="11" font-weight="900" text-anchor="middle">${sin} €/mes</text>
          <text x="122.5" y="124" fill="#57606a" font-size="9" font-weight="700" text-anchor="middle">FACTURA ACTUAL</text>
        </g>

        <g>
          <rect x="225" y="${110 - barHeightCon}" width="65" height="${barHeightCon}" rx="4" fill="url(#gradConSolar)" />
          <text x="257.5" y="${102 - barHeightCon}" fill="#059669" font-size="11" font-weight="900" text-anchor="middle">${con} €/mes</text>
          <text x="257.5" y="124" fill="#059669" font-size="9" font-weight="800" text-anchor="middle">CON RA</text>
        </g>

        <path d="M 160 50 Q 190 35 220 50" fill="none" stroke="#c27d03" stroke-width="2" stroke-dasharray="2,2" />
        <text x="190" y="32" fill="#c27d03" font-size="9.5" font-weight="800" text-anchor="middle">-${comp.porcentajeAhorro}%</text>

        <defs>
          <linearGradient id="gradSinSolar" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#ef4444" stop-opacity="0.9"/>
            <stop offset="100%" stop-color="#b91c1c" stop-opacity="0.7"/>
          </linearGradient>
          <linearGradient id="gradConSolar" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#047857" stop-opacity="0.75"/>
          </linearGradient>
        </defs>
      </svg>
    `;

    wrap.innerHTML = svgHTML;
  }

  function _renderAnnualProvenanceUI(bill, comp) {
    const histCard = document.getElementById('bill-ai-history-card');
    if (!histCard) return;

    const trace = (comp && comp.annualTrace) ? comp.annualTrace : _resolveAnnualGridConsumption(bill);
    histCard.style.display = 'flex';

    const pillEl = document.getElementById('bill-annual-source-pill');
    const histText = document.getElementById('bill-ai-history-kwh');
    const formulaEl = document.getElementById('bill-annual-formula-text');
    const alertEl = document.getElementById('bill-annual-discrepancy-alert');
    const switchEl = document.getElementById('bill-annual-mode-switch');
    const barsWrap = document.getElementById('bill-monthly-bars-wrap');
    const barsStrip = document.getElementById('bill-monthly-bars-strip');
    const barsSumEl = document.getElementById('bill-monthly-bars-sum');

    if (pillEl) pillEl.textContent = trace.badgeLabel || '--';
    if (histText) histText.textContent = trace.annualKWh.toLocaleString('es-ES') + ' kWh/año';
    if (formulaEl) formulaEl.textContent = trace.formulaText || '';

    if (alertEl) {
      if (trace.hasDiscrepancy) {
        alertEl.style.display = 'block';
        alertEl.textContent = '⚠️ Discrepancia del ' + trace.discrepancyPct.toFixed(1) + '% entre fuentes: Factura literal (' + trace.literalKWh.toLocaleString('es-ES') + ' kWh) vs Gráfico de barras (' + trace.chartAnnualKWh.toLocaleString('es-ES') + ' kWh). Revisa o edita los meses abajo.';
      } else {
        alertEl.style.display = 'none';
        alertEl.textContent = '';
      }
    }

    if (switchEl) {
      while (switchEl.firstChild) switchEl.removeChild(switchEl.firstChild);
      const options = [];
      if (trace.literalKWh > 0) {
        options.push({ id: 'literal', label: 'Usar literal (' + trace.literalKWh.toLocaleString('es-ES') + ')' });
      }
      if (trace.chartMonthsCount >= 6) {
        const chartMode = trace.chartMonthsCount >= 12 ? 'chart' : 'chart_partial';
        options.push({ id: chartMode, label: 'Usar gráfico (' + trace.chartAnnualKWh.toLocaleString('es-ES') + ')' });
      }
      if (trace.extrapolatedKWh > 0) {
        options.push({ id: 'extrapolated', label: 'Extrapolar periodo (' + trace.extrapolatedKWh.toLocaleString('es-ES') + ')' });
      }

      if (options.length > 1) {
        switchEl.style.display = 'flex';
        options.forEach(opt => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = opt.label;
          const isActive = (trace.mode === opt.id);
          btn.style.cssText = 'font-size:9px;font-weight:600;padding:2px 7px;border-radius:4px;cursor:pointer;border:1px solid ' +
            (isActive ? '#38bdf8' : 'rgba(255,255,255,0.2)') + ';background:' +
            (isActive ? 'rgba(56,189,248,0.25)' : 'rgba(0,0,0,0.35)') + ';color:' +
            (isActive ? '#e0f2fe' : '#cbd5e1') + ';';
          btn.onclick = () => {
            bill.annualSourceMode = opt.id;
            BILL_AUDITOR_STATE.comparison = computeComparison(bill);
            updateModalUI(bill, BILL_AUDITOR_STATE.comparison);
          };
          switchEl.appendChild(btn);
        });
      } else {
        switchEl.style.display = 'none';
      }
    }

    function _applyComparisonToSummaryDOM(c, b) {
      if (!c) return;
      const traceC = c.annualTrace || _resolveAnnualGridConsumption(b);
      if (pillEl) pillEl.textContent = traceC.badgeLabel || '--';
      if (histText) histText.textContent = traceC.annualKWh.toLocaleString('es-ES') + ' kWh/año';
      if (formulaEl) formulaEl.textContent = traceC.formulaText || '';
      const ahorroAnualEl = document.getElementById('bill-resumen-ahorro-anual');
      if (ahorroAnualEl) ahorroAnualEl.textContent = c.ahorroAnualEUR.toLocaleString('es-ES') + ' € / año';
      const ahorroMesEl = document.getElementById('bill-resumen-ahorro-mes');
      if (ahorroMesEl) ahorroMesEl.textContent = c.ahorroMensualEUR.toLocaleString('es-ES') + ' € / mes de reducción';
      const pctAhorroEl = document.getElementById('bill-resumen-pct-ahorro');
      if (pctAhorroEl) pctAhorroEl.textContent = '-' + c.porcentajeAhorro + '%';
      const autarquiaEl = document.getElementById('bill-resumen-autarquia');
      if (autarquiaEl) autarquiaEl.textContent = 'Autarquía: ' + c.autarquiaPct + '%';
      const kwhSin = document.getElementById('table-val-kwh-sin');
      if (kwhSin) kwhSin.textContent = c.consumoAnualKWh.toLocaleString('es-ES') + ' kWh';
      const kwhCon = document.getElementById('table-val-kwh-con');
      if (kwhCon) kwhCon.textContent = Math.round(c.consumoAnualKWh * (1 - c.autarquiaPct / 100)).toLocaleString('es-ES') + ' kWh';
      renderComparisonSVG(c);
    }

    if (barsWrap && barsStrip) {
      const histArr = Array.isArray(bill.historicoMensualKWh) ? bill.historicoMensualKWh : [];
      barsWrap.style.display = 'flex';
      while (barsStrip.firstChild) barsStrip.removeChild(barsStrip.firstChild);

      if (histArr.length >= 1) {
        barsStrip.style.gridTemplateColumns = 'repeat(6, minmax(0, 1fr))';
        if (barsSumEl) {
          const sumVal = Math.round(histArr.reduce((a, b) => a + (parseFloat(b) || 0), 0));
          barsSumEl.textContent = sumVal.toLocaleString('es-ES') + ' kWh (' + histArr.length + 'm)';
        }
        const labels = Array.isArray(bill.historicoMensualEtiquetas) ? bill.historicoMensualEtiquetas : [];

        histArr.forEach((val, idx) => {
          const cell = document.createElement('div');
          cell.style.cssText = 'display:flex;flex-direction:column;gap:2px;background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.12);border-radius:4px;padding:3px 4px;';
          const lbl = document.createElement('span');
          lbl.textContent = (labels[idx] && String(labels[idx]).trim()) ? String(labels[idx]).trim() : (MONTH_LABELS_ES[idx] || ('M' + (idx + 1)));
          lbl.style.cssText = 'font-size:8px;color:#94a3b8;font-weight:600;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
          const inp = document.createElement('input');
          inp.type = 'number';
          inp.min = '0';
          inp.step = '1';
          inp.value = Math.round(parseFloat(val) || 0);
          inp.style.cssText = 'width:100%;box-sizing:border-box;background:transparent;border:none;border-top:1px solid rgba(255,255,255,0.08);color:#38bdf8;font-size:9.5px;font-weight:600;text-align:center;padding:2px 0;outline:none;';

          const _applyMonthInputChange = (fullRefresh) => {
            const newVal = Math.max(0, parseFloat(inp.value) || 0);
            bill.historicoMensualKWh[idx] = Math.round(newVal);
            bill.annualSourceMode = (bill.historicoMensualKWh.length >= 12) ? 'chart' : 'chart_partial';
            const updatedSum = Math.round(bill.historicoMensualKWh.reduce((a, b) => a + (parseFloat(b) || 0), 0));
            bill.consumoAnualEstimadoKWh = (bill.historicoMensualKWh.length >= 12)
              ? updatedSum
              : Math.round((updatedSum / bill.historicoMensualKWh.length) * 12);
            if (barsSumEl) {
              barsSumEl.textContent = updatedSum.toLocaleString('es-ES') + ' kWh (' + bill.historicoMensualKWh.length + 'm)';
            }
            BILL_AUDITOR_STATE.comparison = computeComparison(bill);
            _syncMonthlyConsumptionSSOT(bill, BILL_AUDITOR_STATE.comparison);
            if (fullRefresh) {
              updateModalUI(bill, BILL_AUDITOR_STATE.comparison);
              if (typeof window.renderSolarBarChart === 'function' && Array.isArray(window.lastMonthlyYields)) {
                window.renderSolarBarChart(window.lastMonthlyYields);
              }
              if (typeof window.dispatchEvent === 'function') {
                try { window.dispatchEvent(new CustomEvent('ra-project-changed', { detail: { reason: 'bill_monthly_updated' } })); } catch (eEv) {}
              }
            } else {
              _applyComparisonToSummaryDOM(BILL_AUDITOR_STATE.comparison, bill);
            }
          };

          inp.oninput = () => _applyMonthInputChange(false);
          inp.onchange = () => _applyMonthInputChange(true);
          cell.appendChild(lbl);
          cell.appendChild(inp);
          barsStrip.appendChild(cell);
        });
      } else {
        barsStrip.style.gridTemplateColumns = '1fr';
        if (barsSumEl) barsSumEl.textContent = 'Sin desglose';
        const seedBtn = document.createElement('button');
        seedBtn.type = 'button';
        seedBtn.textContent = '📅 Introducir consumos mensuales (Ene–Dic)';
        seedBtn.style.cssText = 'width:100%;font-size:10px;font-weight:600;padding:6px 10px;border-radius:5px;cursor:pointer;border:1px dashed rgba(56,189,248,0.5);background:rgba(14,165,233,0.12);color:#7dd3fc;';
        seedBtn.onclick = () => {
          const baseAnnual = (trace && trace.annualKWh > 0) ? trace.annualKWh : 4500;
          const seeded = _resolveMonthlyCalendarConsumption(null, baseAnnual);
          bill.historicoMensualKWh = seeded.monthlyKWh.slice();
          bill.historicoMensualEtiquetas = MONTH_LABELS_ES.slice();
          bill.consumoAnualEstimadoKWh = bill.historicoMensualKWh.reduce((a, b) => a + b, 0);
          bill.annualSourceMode = 'chart';
          BILL_AUDITOR_STATE.comparison = computeComparison(bill);
          _syncMonthlyConsumptionSSOT(bill, BILL_AUDITOR_STATE.comparison);
          updateModalUI(bill, BILL_AUDITOR_STATE.comparison);
          if (typeof window.renderSolarBarChart === 'function' && Array.isArray(window.lastMonthlyYields)) {
            window.renderSolarBarChart(window.lastMonthlyYields);
          }
        };
        barsStrip.appendChild(seedBtn);
      }
    }
  }

  /**
   * 5. ACTUALIZAR INTERFAZ DEL MODAL CON LOS DATOS DE FACTURA
   */
  function updateModalUI(bill, comp) {
    if (!bill) return;

    // Badge comercializadora y tarifa
    const companyEl = document.getElementById('bill-detected-company');
    if (companyEl) companyEl.textContent = bill.comercializadora + (bill.tarifaAcceso ? ' (' + bill.tarifaAcceso + ')' : '');

    // Badge origen (IA / Local / Manual)
    const sourceBadge = document.getElementById('bill-detected-source-badge');
    if (sourceBadge) {
      sourceBadge.style.display = 'inline-block';
      if (bill.fuente === 'ia') {
        sourceBadge.textContent = '🧠 IA Gemini 2.0';
        sourceBadge.style.background = 'rgba(168,85,247,0.2)';
        sourceBadge.style.borderColor = '#a855f7';
        sourceBadge.style.color = '#d8b4fe';
      } else if (bill.fuente === 'local') {
        sourceBadge.textContent = '⚡ Motor Local';
        sourceBadge.style.background = 'rgba(245,158,11,0.2)';
        sourceBadge.style.borderColor = '#f59e0b';
        sourceBadge.style.color = '#fbbf24';
      } else {
        sourceBadge.textContent = '✏️ Manual';
        sourceBadge.style.background = 'rgba(148,163,184,0.2)';
        sourceBadge.style.borderColor = '#94a3b8';
        sourceBadge.style.color = '#cbd5e1';
      }
    }

    // Tarjeta Diagnóstico IA
    const diagCard = document.getElementById('bill-ai-diag-card');
    const diagText = document.getElementById('bill-ai-diag-text');
    if (diagCard && diagText) {
      if (bill.diagnosticoIA) {
        diagText.textContent = bill.diagnosticoIA;
        diagCard.style.display = 'flex';
      } else {
        diagCard.style.display = 'none';
      }
    }

    // Tarjeta Transparente de Trazabilidad del Consumo Anual
    _renderAnnualProvenanceUI(bill, comp);
    _syncMonthlyConsumptionSSOT(bill, comp);

    const tit = bill.titular || {};
    const titBlock = document.getElementById('bill-titular-block');
    const hasTitular = !!(tit.nombre || tit.nif || tit.direccion || tit.cp || tit.municipio || tit.provincia || tit.telefono || tit.email);
    if (titBlock) titBlock.style.display = hasTitular ? 'block' : 'none';
    const fillTit = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    fillTit('bill-edit-tit-nombre', tit.nombre);
    fillTit('bill-edit-tit-nif', tit.nif);
    fillTit('bill-edit-tit-tel', tit.telefono);
    fillTit('bill-edit-tit-email', tit.email);
    fillTit('bill-edit-tit-dir', tit.direccion);
    fillTit('bill-edit-tit-cp', tit.cp);
    fillTit('bill-edit-tit-mun', tit.municipio);
    fillTit('bill-edit-tit-prov', tit.provincia);

    // Sincronización automática ligera con #doc-* y solarProjectConfig cuando llega una factura real
    if (bill.fuente === 'ia' || bill.fuente === 'local') {
      _syncBillClientToDocFields(bill, false);
    }

    const cupsEl = document.getElementById('bill-edit-cups');
    if (cupsEl) cupsEl.value = bill.cups || '';

    const tarifaEl = document.getElementById('bill-edit-tarifa');
    if (tarifaEl && bill.tarifaAcceso) tarifaEl.value = bill.tarifaAcceso;

    const totalEl = document.getElementById('bill-edit-total');
    if (totalEl) totalEl.value = bill.totalFacturaEUR ? bill.totalFacturaEUR.toFixed(2) : '125.00';

    const kwhEl = document.getElementById('bill-edit-kwh');
    if (kwhEl) kwhEl.value = bill.consumosKWh.total ? bill.consumosKWh.total : '450';

    const daysEl = document.getElementById('bill-edit-days');
    if (daysEl) daysEl.value = bill.diasFactura || 30;

    const potEl = document.getElementById('bill-edit-pot');
    if (potEl) potEl.value = (bill.potenciasContratadasKW.p1 || 4.6) + ' kW';

    const priceP1El = document.getElementById('bill-edit-price-p1');
    if (priceP1El && bill.preciosEnergiaEURKWh && bill.preciosEnergiaEURKWh.p1) {
      priceP1El.value = bill.preciosEnergiaEURKWh.p1.toFixed(3);
    }

    const priceP3El = document.getElementById('bill-edit-price-p3');
    if (priceP3El && bill.preciosEnergiaEURKWh && bill.preciosEnergiaEURKWh.p3) {
      priceP3El.value = bill.preciosEnergiaEURKWh.p3.toFixed(3);
    }

    if (comp) {
      const ahorroAnualEl = document.getElementById('bill-resumen-ahorro-anual');
      if (ahorroAnualEl) ahorroAnualEl.textContent = comp.ahorroAnualEUR.toLocaleString('es-ES') + ' € / año';

      const ahorroMesEl = document.getElementById('bill-resumen-ahorro-mes');
      if (ahorroMesEl) ahorroMesEl.textContent = comp.ahorroMensualEUR.toLocaleString('es-ES') + ' € / mes de reducción';

      const pctAhorroEl = document.getElementById('bill-resumen-pct-ahorro');
      if (pctAhorroEl) pctAhorroEl.textContent = '-' + comp.porcentajeAhorro + '%';

      const autarquiaEl = document.getElementById('bill-resumen-autarquia');
      if (autarquiaEl) autarquiaEl.textContent = 'Autarquía: ' + comp.autarquiaPct + '%';

      const gastoSin = document.getElementById('table-val-gasto-sin');
      if (gastoSin) gastoSin.textContent = comp.gastoMensualActualEUR + ' €';

      const gastoCon = document.getElementById('table-val-gasto-con');
      if (gastoCon) gastoCon.textContent = comp.gastoMensualConSolarEUR + ' €';

      const anualSin = document.getElementById('table-val-anual-sin');
      if (anualSin) anualSin.textContent = comp.gastoAnualActualEUR.toLocaleString('es-ES') + ' €';

      const anualCon = document.getElementById('table-val-anual-con');
      if (anualCon) anualCon.textContent = comp.gastoAnualConSolarEUR.toLocaleString('es-ES') + ' €';

      const kwhSin = document.getElementById('table-val-kwh-sin');
      if (kwhSin) kwhSin.textContent = comp.consumoAnualKWh.toLocaleString('es-ES') + ' kWh';

      const kwhSourceEl = document.getElementById('table-val-kwh-source');
      if (kwhSourceEl && comp.annualTrace) {
        kwhSourceEl.textContent = '[' + comp.annualTrace.badgeLabel + '] ' + comp.annualTrace.formulaText;
      }

      const kwhCon = document.getElementById('table-val-kwh-con');
      if (kwhCon) kwhCon.textContent = Math.round(comp.consumoAnualKWh * (1 - comp.autarquiaPct / 100)).toLocaleString('es-ES') + ' kWh';

      const balFin = document.getElementById('table-val-balance-fin');
      if (balFin) balFin.textContent = (comp.balanceNetoConFinanciacion >= 0 ? '+' : '') + comp.balanceNetoConFinanciacion + ' €/mes';

      renderComparisonSVG(comp);
    }
  }

  /**
   * 6. ACTUALIZAR ESTADO DE LA API KEY EN LA UI
   */
  function refreshApiKeyIndicator() {
    const key = AIBillParser.getApiKey();
    const pill = document.getElementById('bill-ai-key-pill');
    const dot = document.getElementById('bill-ai-key-dot');
    const txt = document.getElementById('bill-ai-key-text');
    if (!pill || !dot || !txt) return;

    if (key) {
      dot.style.background = '#10b981';
      dot.style.boxShadow = '0 0 8px #10b981';
      txt.textContent = 'IA Gemini Conectada';
      txt.style.color = '#6ee7b7';
      pill.style.background = 'rgba(16,185,129,0.12)';
      pill.style.borderColor = 'rgba(16,185,129,0.35)';
      pill.title = 'Haz clic para cambiar tu API Key de Gemini';
    } else {
      dot.style.background = '#f59e0b';
      dot.style.boxShadow = 'none';
      txt.textContent = 'Conectar IA Gemini';
      txt.style.color = '#fde68a';
      pill.style.background = 'rgba(245,158,11,0.12)';
      pill.style.borderColor = 'rgba(245,158,11,0.35)';
      pill.title = 'Haz clic para introducir tu API Key de Gemini';
    }
  }

  /**
   * 7. ESTADO DE CARGA DEL DROPZONE
   */
  function setDropzoneLoading(loading, message) {
    BILL_AUDITOR_STATE.isAnalyzing = loading;
    const idleEl = document.getElementById('dropzone-idle-content');
    const loadEl = document.getElementById('dropzone-loading-content');
    const msgEl = document.getElementById('dropzone-loading-msg');
    const dropzone = document.getElementById('bill-dropzone');

    if (idleEl) idleEl.style.display = loading ? 'none' : 'flex';
    if (loadEl) loadEl.style.display = loading ? 'flex' : 'none';
    if (msgEl && message) msgEl.textContent = message;

    if (dropzone) {
      if (loading) {
        dropzone.style.borderColor = '#c084fc';
        dropzone.style.background = 'rgba(168,85,247,0.1)';
        dropzone.style.cursor = 'wait';
      } else {
        dropzone.style.borderColor = 'rgba(245,158,11,0.45)';
        dropzone.style.background = 'rgba(245,158,11,0.04)';
        dropzone.style.cursor = 'pointer';
      }
    }
  }

  /**
   * 8. CONVERTIDOR DE ARCHIVO A BASE64
   */
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result || '';
        const commaIdx = result.indexOf(',');
        if (commaIdx !== -1) {
          resolve(result.slice(commaIdx + 1));
        } else {
          resolve(result);
        }
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  /**
   * 9. EVENTOS DEL MODAL
   */
  function setupModalEvents(modal) {
    const closeBtn = document.getElementById('btn-close-bill-modal');
    const cancelBtn = document.getElementById('btn-cancel-bill-modal');
    const dropzone = document.getElementById('bill-dropzone');
    const fileInput = document.getElementById('bill-file-input');
    const parseLocalBtn = document.getElementById('btn-parse-pasted-local');
    const parseAIBtn = document.getElementById('btn-parse-pasted-ai');
    const recalculateBtn = document.getElementById('btn-recalculate-bill');
    const applyBtn = document.getElementById('btn-apply-bill-data');

    const keyPill = document.getElementById('bill-ai-key-pill');
    const keyBox = document.getElementById('bill-api-key-box');
    const closeKeyBoxBtn = document.getElementById('btn-close-key-box');
    const saveKeyBtn = document.getElementById('btn-save-bill-gemini-key');
    const keyInput = document.getElementById('bill-gemini-key-input');

    const tabAuto = document.getElementById('engine-tab-auto');
    const tabAI = document.getElementById('engine-tab-ai');
    const tabLocal = document.getElementById('engine-tab-local');
    const engineHint = document.getElementById('engine-hint-label');

    const closeModal = () => {
      modal.style.display = 'none';
      BILL_AUDITOR_STATE.modalOpen = false;
    };

    if (closeBtn) closeBtn.onclick = closeModal;
    if (cancelBtn) cancelBtn.onclick = closeModal;

    // Selector de motor
    const setEngine = (engine) => {
      BILL_AUDITOR_STATE.activeEngine = engine;
      const tabs = [
        { btn: tabAuto, id: 'auto', text: '🔄 Auto: Enruta fotos/PDFs a IA y CSV a Local' },
        { btn: tabAI, id: 'ai', text: '🧠 IA Forzada: Todo documento o texto pasa por Gemini' },
        { btn: tabLocal, id: 'local', text: '⚡ Local: 100% offline (CSV Datadis / Reglas)' }
      ];
      tabs.forEach(t => {
        if (!t.btn) return;
        if (t.id === engine) {
          t.btn.style.background = 'rgba(245,158,11,0.25)';
          t.btn.style.borderColor = '#f59e0b';
          t.btn.style.color = '#fbbf24';
          t.btn.style.fontWeight = '800';
          if (engineHint) engineHint.textContent = t.text;
        } else {
          t.btn.style.background = 'transparent';
          t.btn.style.borderColor = 'transparent';
          t.btn.style.color = 'rgba(255,255,255,0.6)';
          t.btn.style.fontWeight = '700';
        }
      });
    };

    if (tabAuto) tabAuto.onclick = () => setEngine('auto');
    if (tabAI) tabAI.onclick = () => setEngine('ai');
    if (tabLocal) tabLocal.onclick = () => setEngine('local');

    // Configuración interactiva de la clave API
    if (keyPill && keyBox) {
      keyPill.onclick = () => {
        const isVisible = keyBox.style.display === 'flex';
        keyBox.style.display = isVisible ? 'none' : 'flex';
        if (!isVisible && keyInput) {
          keyInput.value = AIBillParser.getApiKey();
          keyInput.focus();
        }
      };
    }
    if (closeKeyBoxBtn && keyBox) {
      closeKeyBoxBtn.onclick = () => { keyBox.style.display = 'none'; };
    }
    if (saveKeyBtn && keyInput) {
      saveKeyBtn.onclick = () => {
        const val = keyInput.value.trim();
        AIBillParser.setApiKey(val);
        refreshApiKeyIndicator();
        if (keyBox) keyBox.style.display = 'none';
        if (typeof showToast === 'function') {
          showToast('CLAVE GUARDADA', val ? 'API Key de Gemini sincronizada.' : 'Clave de Gemini eliminada.', 'success', 2500);
        }
        if (BILL_AUDITOR_STATE.pendingFile) {
          const pending = BILL_AUDITOR_STATE.pendingFile;
          BILL_AUDITOR_STATE.pendingFile = null;
          handleUploadedFile(pending);
        }
      };
    }

    // Dropzone
    if (dropzone && fileInput) {
      dropzone.onclick = () => {
        if (!BILL_AUDITOR_STATE.isAnalyzing) fileInput.click();
      };

      dropzone.ondragover = (e) => {
        e.preventDefault();
        if (!BILL_AUDITOR_STATE.isAnalyzing) {
          dropzone.style.background = 'rgba(245,158,11,0.12)';
          dropzone.style.borderColor = '#fbbf24';
        }
      };
      dropzone.ondragleave = () => {
        if (!BILL_AUDITOR_STATE.isAnalyzing) {
          dropzone.style.background = 'rgba(245,158,11,0.04)';
          dropzone.style.borderColor = 'rgba(245,158,11,0.45)';
        }
      };
      dropzone.ondrop = (e) => {
        e.preventDefault();
        if (BILL_AUDITOR_STATE.isAnalyzing) return;
        dropzone.style.background = 'rgba(245,158,11,0.04)';
        dropzone.style.borderColor = 'rgba(245,158,11,0.45)';
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleUploadedFile(e.dataTransfer.files[0]);
        }
      };

      fileInput.onchange = (e) => {
        if (e.target.files && e.target.files.length > 0) {
          handleUploadedFile(e.target.files[0]);
        }
      };
    }

    // Botones de análisis de texto pegado
    if (parseLocalBtn) {
      parseLocalBtn.onclick = () => {
        const area = document.getElementById('bill-raw-textarea');
        if (area && area.value.trim().length > 0) {
          processRawContent(area.value, 'pasted-bill.txt', false, false);
        }
      };
    }

    if (parseAIBtn) {
      parseAIBtn.onclick = async () => {
        const area = document.getElementById('bill-raw-textarea');
        const text = area ? area.value.trim() : '';
        if (!text) {
          (typeof raAlert === 'function' ? raAlert : console.warn)('Pega primero el texto de la factura en el cuadro de texto.');
          return;
        }
        const apiKey = AIBillParser.getApiKey();
        if (!apiKey) {
          if (keyBox) {
            keyBox.style.display = 'flex';
            if (keyInput) keyInput.focus();
          }
          (typeof raAlert === 'function' ? raAlert : console.warn)('Para analizar con IA necesitas configurar tu Google Gemini API Key.');
          return;
        }

        setDropzoneLoading(true, 'Analizando texto con IA de Google Gemini...');
        try {
          const bill = await AIBillParser.analyzeDocument({ textData: text, fileName: 'texto-factura.txt' });
          BILL_AUDITOR_STATE.currentBill = bill;
          BILL_AUDITOR_STATE.comparison = computeComparison(bill);
          updateModalUI(bill, BILL_AUDITOR_STATE.comparison);
          if (typeof showToast === 'function') {
            showToast('Texto analizado con IA: ' + bill.comercializadora + ' · ' + bill.totalFacturaEUR + ' €', 'success', 3500);
          }
        } catch (err) {
          (typeof raAlert === 'function' ? raAlert : console.warn)('Error en análisis IA: ' + (err.message || err), 'error');
        } finally {
          setDropzoneLoading(false);
        }
      };
    }

    const parsePotKw = (raw, fallback) => {
      const m = String(raw || '').replace(/,/g, '.').match(/\d+(\.\d+)?/);
      const v = m ? parseFloat(m[0]) : NaN;
      return (Number.isFinite(v) && v >= 0.5 && v <= 500) ? v : fallback;
    };

    // Recalcular manualmente
    if (recalculateBtn) {
      recalculateBtn.onclick = () => {
        const total = parseFloat(document.getElementById('bill-edit-total').value) || 0;
        const kwh = parseFloat(document.getElementById('bill-edit-kwh').value) || 0;
        const days = parseInt(document.getElementById('bill-edit-days').value) || 30;
        const cups = document.getElementById('bill-edit-cups').value || '';
        const tarifa = document.getElementById('bill-edit-tarifa').value || '2.0TD';
        const priceP1 = parseFloat(document.getElementById('bill-edit-price-p1').value) || 0.20;
        const priceP3 = parseFloat(document.getElementById('bill-edit-price-p3').value) || 0.11;

        // Conservar histórico/literal previo; si el usuario modificó kWh o días del periodo, conmutar a extrapolado para que el cambio surta efecto inmediato
        const prev = BILL_AUDITOR_STATE.currentBill || {};
        const prevPotP1 = (prev.potenciasContratadasKW && prev.potenciasContratadasKW.p1) || 4.6;
        const potEl = document.getElementById('bill-edit-pot');
        const potKw = potEl ? parsePotKw(potEl.value, prevPotP1) : prevPotP1;
        const prevKwh = (prev.consumosKWh && prev.consumosKWh.total) || 0;
        const prevDays = prev.diasFactura || 30;
        const periodChanged = (Math.abs(prevKwh - kwh) > 0.5) || (prevDays !== days);

        BILL_AUDITOR_STATE.currentBill = {
          cups: cups,
          distribuidora: prev.distribuidora || 'Ajuste Manual',
          comercializadora: prev.comercializadora || 'Personalizado',
          tarifaAcceso: tarifa,
          diasFactura: days,
          potenciasContratadasKW: {
            p1: potKw,
            p2: potKw,
            p3: (prev.potenciasContratadasKW && prev.potenciasContratadasKW.p3) || 0
          },
          costePotenciaEUR: parseFloat((total * 0.25).toFixed(2)),
          consumosKWh: { total: kwh, p1: kwh * 0.35, p2: kwh * 0.30, p3: kwh * 0.35 },
          preciosEnergiaEURKWh: { p1: priceP1, p2: (priceP1 + priceP3) / 2, p3: priceP3 },
          costeEnergiaEUR: parseFloat((total * 0.65).toFixed(2)),
          totalFacturaEUR: total,
          historicoMensualKWh: prev.historicoMensualKWh || null,
          historicoMensualEtiquetas: prev.historicoMensualEtiquetas || null,
          histTrimmed13: Boolean(prev.histTrimmed13),
          consumoAnualLiteralKWh: prev.consumoAnualLiteralKWh || null,
          consumoAnualEstimadoKWh: prev.consumoAnualEstimadoKWh || null,
          annualSourceMode: periodChanged ? 'extrapolated' : (prev.annualSourceMode || null),
          diagnosticoIA: prev.diagnosticoIA || null,
          titular: collectTitularFromModal(),
          fuente: 'manual'
        };

        BILL_AUDITOR_STATE.comparison = computeComparison(BILL_AUDITOR_STATE.currentBill);
        updateModalUI(BILL_AUDITOR_STATE.currentBill, BILL_AUDITOR_STATE.comparison);
      };
    }

    // Aplicar al presupuesto
    if (applyBtn) {
      applyBtn.onclick = () => {
        if (BILL_AUDITOR_STATE.currentBill) {
          BILL_AUDITOR_STATE.currentBill.titular = collectTitularFromModal();
          const cupsIn = document.getElementById('bill-edit-cups');
          if (cupsIn && cupsIn.value.trim()) BILL_AUDITOR_STATE.currentBill.cups = cupsIn.value.trim();
          const potIn = document.getElementById('bill-edit-pot');
          if (potIn) {
            const prevP1 = (BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW && BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW.p1) || 4.6;
            const potKw = parsePotKw(potIn.value, prevP1);
            BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW = Object.assign(
              { p1: potKw, p2: potKw, p3: 0 },
              BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW || {},
              { p1: potKw, p2: potKw }
            );
          }
        }
        applyBillToBudget();
        closeModal();
      };
    }

    // Sincronizar edición en vivo de campos de titular, CUPS y potencia hacia currentBill, tarjeta 3.1 y #doc-*
    ['nombre', 'nif', 'tel', 'email', 'dir', 'cp', 'mun', 'prov'].forEach((k) => {
      const inp = document.getElementById('bill-edit-tit-' + k);
      if (!inp) return;
      inp.addEventListener('input', () => {
        if (!BILL_AUDITOR_STATE.currentBill) return;
        BILL_AUDITOR_STATE.currentBill.titular = collectTitularFromModal();
        BILL_AUDITOR_STATE.comparison = computeComparison(BILL_AUDITOR_STATE.currentBill);
        _syncBillClientToDocFields(BILL_AUDITOR_STATE.currentBill, true);
      });
    });
    const cupsEditEl = document.getElementById('bill-edit-cups');
    if (cupsEditEl) {
      cupsEditEl.addEventListener('input', () => {
        if (!BILL_AUDITOR_STATE.currentBill) return;
        BILL_AUDITOR_STATE.currentBill.cups = cupsEditEl.value.trim();
        _syncBillClientToDocFields(BILL_AUDITOR_STATE.currentBill, true);
      });
    }
    const potEditEl = document.getElementById('bill-edit-pot');
    if (potEditEl) {
      potEditEl.addEventListener('change', () => {
        if (!BILL_AUDITOR_STATE.currentBill) return;
        const prevP1 = (BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW && BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW.p1) || 4.6;
        const potKw = parsePotKw(potEditEl.value, prevP1);
        BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW = Object.assign(
          { p1: potKw, p2: potKw, p3: 0 },
          BILL_AUDITOR_STATE.currentBill.potenciasContratadasKW || {},
          { p1: potKw, p2: potKw }
        );
        BILL_AUDITOR_STATE.comparison = computeComparison(BILL_AUDITOR_STATE.currentBill);
        potEditEl.value = potKw + ' kW';
        const s3Pot = document.getElementById('step3-bill-pot-contr');
        if (s3Pot && document.activeElement !== s3Pot) s3Pot.value = potKw.toFixed(2);
        const docPot = document.getElementById('doc-potcontr');
        if (docPot && document.activeElement !== docPot) docPot.value = potKw.toFixed(2);
      });
    }
  }

  /**
   * 10. ENRUTADOR Y PROCESADOR DE ARCHIVOS SUBIDOS
   */
  async function handleUploadedFile(file) {
    if (!file) return;

    const fileName = file.name || '';
    const lowerName = fileName.toLowerCase();
    const isJSON = lowerName.endsWith('.json');
    const isCSV = lowerName.endsWith('.csv');
    const isPDF = lowerName.endsWith('.pdf') || (file.type === 'application/pdf');
    const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lowerName);

    const mode = BILL_AUDITOR_STATE.activeEngine; // 'auto' | 'ai' | 'local'

    // Caso A: Tabulares estructurados (CSV / JSON) → siempre motor local instantáneo
    if (isCSV || isJSON) {
      const reader = new FileReader();
      reader.onload = (e) => {
        processRawContent(e.target.result, fileName, isJSON, isCSV);
      };
      reader.readAsText(file);
      return;
    }

    // Caso B: Documentos visuales / multimodales (PDF o Fotos)
    if (isPDF || isImage) {
      if (mode === 'local') {
        (typeof raAlert === 'function' ? raAlert : console.warn)('Los documentos en formato PDF o fotos requieren el Motor IA. Cambia al modo "Auto" o "Motor IA" para procesarlos.');
        return;
      }

      const apiKey = AIBillParser.getApiKey();
      if (!apiKey) {
        BILL_AUDITOR_STATE.pendingFile = file;
        const keyBox = document.getElementById('bill-api-key-box');
        if (keyBox) {
          keyBox.style.display = 'flex';
          const keyIn = document.getElementById('bill-gemini-key-input');
          if (keyIn) keyIn.focus();
        }
        (typeof raAlert === 'function' ? raAlert : console.warn)('Para procesar facturas en PDF o fotos con IA es necesario conectar tu API Key de Google Gemini. Introdúcela en la ventana emergente.');
        return;
      }

      setDropzoneLoading(true, isPDF ? 'Analizando PDF de factura con IA de Google Gemini...' : 'Procesando foto de factura con visión artificial...');
      try {
        const base64Data = await readFileAsBase64(file);
        const mimeType = file.type || (isPDF ? 'application/pdf' : 'image/jpeg');
        const bill = await AIBillParser.analyzeDocument({
          base64Data,
          mimeType,
          fileName
        });

        BILL_AUDITOR_STATE.currentBill = bill;
        BILL_AUDITOR_STATE.comparison = computeComparison(bill);
        updateModalUI(bill, BILL_AUDITOR_STATE.comparison);

        if (typeof showToast === 'function') {
          showToast('Factura analizada con IA: ' + bill.comercializadora + ' · ' + bill.totalFacturaEUR + ' € · ' + bill.consumosKWh.total + ' kWh', 'success', 4000);
        }
      } catch (err) {
        console.error('Error en análisis IA de factura:', err);
        (typeof raAlert === 'function' ? raAlert : console.warn)('No se pudo analizar el archivo con IA: ' + (err.message || err) + '. Puedes ingresar los datos manualmente o usar el motor local.', 'error');
      } finally {
        setDropzoneLoading(false);
      }
      return;
    }

    // Caso C: Archivos de texto (.txt u otros)
    const reader = new FileReader();
    reader.onload = async (e) => {
      const content = e.target.result;
      if (mode === 'ai' && AIBillParser.getApiKey()) {
        setDropzoneLoading(true, 'Analizando texto con IA de Google Gemini...');
        try {
          const bill = await AIBillParser.analyzeDocument({ textData: content, fileName });
          BILL_AUDITOR_STATE.currentBill = bill;
          BILL_AUDITOR_STATE.comparison = computeComparison(bill);
          updateModalUI(bill, BILL_AUDITOR_STATE.comparison);
          if (typeof showToast === 'function') {
            showToast('Factura analizada con IA: ' + bill.comercializadora + ' · ' + bill.totalFacturaEUR + ' €', 'success', 4000);
          }
        } catch (err) {
          processRawContent(content, fileName, false, false);
        } finally {
          setDropzoneLoading(false);
        }
      } else {
        processRawContent(content, fileName, false, false);
      }
    };
    reader.readAsText(file);
  }

  function processRawContent(content, fileName, isJSON, isCSV) {
    let bill = null;

    if (isJSON || (fileName && fileName.endsWith('.json'))) {
      bill = BillParser.parseJSON(content);
    } else if (isCSV || (fileName && fileName.endsWith('.csv')) || content.includes(';Hora;')) {
      bill = BillParser.parseCSV(content);
    } else {
      bill = BillParser.parseText(content);
    }

    if (!bill) {
      (typeof raAlert === 'function' ? raAlert : console.warn)('No se pudieron reconocer datos válidos en el archivo. Puedes ingresar los importes manualmente en el formulario.', 'warning');
      return;
    }

    BILL_AUDITOR_STATE.currentBill = bill;
    BILL_AUDITOR_STATE.comparison = computeComparison(bill);
    updateModalUI(bill, BILL_AUDITOR_STATE.comparison);

    if (typeof showToast === 'function') {
      showToast('Factura procesada (Local): ' + bill.totalFacturaEUR + ' € · ' + bill.consumosKWh.total + ' kWh', 'success', 3500);
    }
  }

  /**
   * 10.b RECOGER DATOS DEL TITULAR DESDE LA VISTA PREVIA EDITABLE DEL MODAL
   */
  function collectTitularFromModal() {
    const read = (id) => {
      const el = document.getElementById(id);
      return el && el.value ? el.value.trim() : '';
    };
    return {
      nombre: read('bill-edit-tit-nombre') || null,
      nif: read('bill-edit-tit-nif').toUpperCase() || null,
      direccion: read('bill-edit-tit-dir') || null,
      cp: read('bill-edit-tit-cp') || null,
      municipio: read('bill-edit-tit-mun') || null,
      provincia: read('bill-edit-tit-prov') || null,
      telefono: read('bill-edit-tit-tel') || null,
      email: read('bill-edit-tit-email') || null
    };
  }

  function _isDocTemplateDefault(id, val, el) {
    const clean = String(val || '').trim();
    if (!clean) return true;
    if (el && el.defaultValue && clean === String(el.defaultValue).trim()) return true;
    return /^(PROPIETARIO EJEMPLO S\.?L\.?|Titular de la Instalación|B12345678|XXXXXXXXX|\+34 600 123 456|contacto@empresa\.es|Pol[íi]gono Industrial Sur, Parcela 12|ES00210000XXXXXXXXXX|ES0021000000000000XX|Madrid|28001)$/i.test(clean);
  }

  function _syncBillClientToDocFields(bill, overwriteNonEmpty) {
    if (!bill || typeof document === 'undefined') return;
    const tit = bill.titular || {};
    const setDocField = (id, value, clearIfTemplateOnly) => {
      const el = document.getElementById(id);
      if (!el) return;
      const cur = String(el.value || '').trim();
      const isTpl = _isDocTemplateDefault(id, cur, el);
      if (value && (overwriteNonEmpty || isTpl)) {
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (!value && clearIfTemplateOnly && isTpl) {
        // Evitar dejar datos falsos de demo (e.g. PROPIETARIO EJEMPLO / 28001) cuando hay una factura real cargada sin ese campo
        el.value = '';
      }
    };

    const hasRealBill = (bill.fuente === 'ia' || bill.fuente === 'local');
    setDocField('doc-cups', bill.cups, hasRealBill);
    setDocField('doc-nombre', tit.nombre, hasRealBill);
    setDocField('doc-nif', tit.nif, hasRealBill);
    setDocField('doc-tel', tit.telefono, hasRealBill);
    setDocField('doc-email', tit.email, hasRealBill);
    setDocField('doc-dir', tit.direccion, hasRealBill);
    setDocField('doc-mun', tit.municipio, hasRealBill);
    setDocField('doc-prov', tit.provincia, hasRealBill);
    setDocField('doc-cp', tit.cp, hasRealBill);

    const potP1 = (bill.potenciasContratadasKW && bill.potenciasContratadasKW.p1) || 0;
    const potP2 = (bill.potenciasContratadasKW && bill.potenciasContratadasKW.p2) || 0;
    const potContrReal = Math.max(potP1, potP2);
    if (potContrReal > 0) {
      setDocField('doc-potcontr', String(Math.round(potContrReal * 100) / 100), false);
    }

    if (bill.distribuidora && bill.distribuidora !== 'Desconocida') {
      const distEl = document.getElementById('doc-dist');
      if (distEl && distEl.tagName === 'SELECT' && (overwriteNonEmpty || distEl.selectedIndex === 0)) {
        const needle = String(bill.distribuidora).toLowerCase();
        for (let i = 0; i < distEl.options.length; i++) {
          const text = distEl.options[i].text.toLowerCase();
          if (text.includes(needle) || needle.includes(text.split(' ')[0])) {
            distEl.selectedIndex = i;
            break;
          }
        }
      }
    }

    if (typeof window !== 'undefined') {
      if (!window.solarProjectConfig) window.solarProjectConfig = {};
      window.solarProjectConfig.clientData = Object.assign({}, window.solarProjectConfig.clientData || {}, {
        nombre: tit.nombre || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.nombre) || '',
        nif: tit.nif || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.nif) || '',
        telefono: tit.telefono || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.telefono) || '',
        email: tit.email || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.email) || '',
        direccion: tit.direccion || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.direccion) || '',
        municipio: tit.municipio || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.municipio) || '',
        provincia: tit.provincia || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.provincia) || '',
        cp: tit.cp || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.cp) || '',
        cups: bill.cups || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.cups) || '',
        distribuidora: bill.distribuidora || (window.solarProjectConfig.clientData && window.solarProjectConfig.clientData.distribuidora) || ''
      });
    }
  }

  /**
   * 11. APLICAR DATOS DE FACTURA AL PRESUPUESTO & ESTUDIO DE LA APLICACIÓN
   */
  function applyBillToBudget() {
    const bill = BILL_AUDITOR_STATE.currentBill;
    if (!bill) return;
    BILL_AUDITOR_STATE.comparison = computeComparison(bill);
    const comp = BILL_AUDITOR_STATE.comparison;
    if (!comp) return;

    const facturaInput = document.getElementById('cfg-pres-factura-mes');
    if (facturaInput) {
      facturaInput.value = Math.round(comp.gastoMensualActualEUR);
      facturaInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const consumoInput = document.getElementById('cfg-pres-consumo-anual');
    if (consumoInput) {
      consumoInput.value = Math.round(comp.consumoAnualKWh);
      consumoInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Volcar datos reales del titular/cliente y consumos mensuales a documentación y configuración SSOT
    _syncBillClientToDocFields(bill, true);
    _syncMonthlyConsumptionSSOT(bill, comp);
    if (typeof window.wpPopulateStep3BillFromSSOT === 'function') {
      window.wpPopulateStep3BillFromSSOT();
    }
    if (typeof window.wpUpdateCommercialPathsUI === 'function') {
      window.wpUpdateCommercialPathsUI();
    }
    if (window.solarProjectConfig) {
      window.solarProjectConfig.billAlreadyThreePhase = false;
    }
    if (typeof window.wpSyncGridSupplyUI === 'function') {
      window.wpSyncGridSupplyUI();
    }

    if (typeof window.renderSolarBarChart === 'function' && Array.isArray(window.lastMonthlyYields)) {
      window.renderSolarBarChart(window.lastMonthlyYields);
    }

    // Sincronizar targetKwp en solarProjectConfig según el consumo anual auditado
    if (!window.solarProjectConfig) window.solarProjectConfig = {};
    const hspEst = (window.solarYieldResults && window.solarYieldResults.hsp) || 1450;
    const targetKwp = Math.max(0.5, Math.round((comp.consumoAnualKWh / hspEst) * 100) / 100);
    window.solarProjectConfig.targetKwp = targetKwp;

    // Si el usuario tiene activo el criterio de ajuste por consumo, regenerar layout con la nueva meta
    const radios = document.getElementsByName('project_objective');
    let isTargetKwh = false;
    for (let r of radios) {
      if (r.checked && r.value === 'target_kwh') {
        isTargetKwh = true;
        break;
      }
    }

    if (isTargetKwh || window.solarProjectConfig.selectedObjective === 'target_kwh') {
      if (typeof roofPanelsCache !== 'undefined' && roofPanelsCache) {
        roofPanelsCache.sig = "";
        roofPanelsCache.data = null;
      }
      if (typeof wpFastRenderSimulatedPanels === 'function') {
        wpFastRenderSimulatedPanels();
      } else if (typeof step5RegenerateLayout === 'function') {
        step5RegenerateLayout();
      }
      if (typeof recalculateSolarYield === 'function') {
        recalculateSolarYield();
      }
      if (typeof wpUpdateStep3UI === 'function') {
        wpUpdateStep3UI();
      }
    }

    if (typeof wpSelectCommercialPath === 'function') {
      wpSelectCommercialPath('just_saving');
    } else if (typeof wpUpdateCommercialPathsUI === 'function') {
      wpUpdateCommercialPathsUI();
    }

    if (typeof wpPopulateStep3BillFromSSOT === 'function') {
      wpPopulateStep3BillFromSSOT();
    }

    if (typeof showToast === 'function') {
      const traceLabel = (comp && comp.annualTrace && comp.annualTrace.badgeLabel) ? (' [' + comp.annualTrace.badgeLabel + ']') : '';
      showToast('¡Datos de factura aplicados al presupuesto! Meta: ' + targetKwp + ' kWp (' + Math.round(comp.consumoAnualKWh) + ' kWh/año)' + traceLabel, 'success', 4500);
    }
  }

  /**
   * 12. APERTURA Y CONTROL EXTERNO DEL MODAL
   */
  function openBillAuditorModal() {
    const modal = ensureModalDOM();
    modal.style.display = 'flex';
    BILL_AUDITOR_STATE.modalOpen = true;

    refreshApiKeyIndicator();

    if (!BILL_AUDITOR_STATE.currentBill) {
      const curFactura = parseFloat((document.getElementById('step3-bill-cost-month') || document.getElementById('cfg-pres-factura-mes') || {}).value) || 125;
      const curConsumo = parseFloat((document.getElementById('step3-bill-kwh-year') || document.getElementById('cfg-pres-consumo-anual') || {}).value) || 5450;
      BILL_AUDITOR_STATE.currentBill = {
        cups: 'ES0021000000000000XX',
        distribuidora: 'Distribuidora',
        comercializadora: 'Mercado Libre / Regulado',
        tarifaAcceso: '2.0TD',
        diasFactura: 30,
        potenciasContratadasKW: { p1: 4.6, p2: 4.6, p3: 0 },
        costePotenciaEUR: 28.50,
        consumosKWh: { total: Math.round(curConsumo / 12), p1: 150, p2: 120, p3: 180 },
        preciosEnergiaEURKWh: { p1: 0.22, p2: 0.17, p3: 0.11 },
        costeEnergiaEUR: curFactura * 0.65,
        totalFacturaEUR: curFactura,
        historicoMensualKWh: null,
        historicoMensualEtiquetas: null,
        consumoAnualLiteralKWh: null,
        consumoAnualEstimadoKWh: null,
        annualSourceMode: null,
        diagnosticoIA: null,
        titular: { nombre: null, nif: null, direccion: null, cp: null, municipio: null, provincia: null, telefono: null, email: null },
        fuente: 'manual'
      };
    }
    BILL_AUDITOR_STATE.comparison = computeComparison(BILL_AUDITOR_STATE.currentBill);
    updateModalUI(BILL_AUDITOR_STATE.currentBill, BILL_AUDITOR_STATE.comparison);
  }

  // API pública canónica
  window.RA.billAuditor = {
    openModal: openBillAuditorModal,
    parseText: (txt) => BillParser.parseText(txt),
    parseCSV: (csv) => BillParser.parseCSV(csv),
    parseJSON: (j) => BillParser.parseJSON(j),
    analyzeWithAI: (params) => AIBillParser.analyzeDocument(params),
    computeComparison: computeComparison,
    getMonthlyConsumptionKWh: (annualFallback) => {
      const b = BILL_AUDITOR_STATE.currentBill;
      const c = BILL_AUDITOR_STATE.comparison;
      const target = (annualFallback > 0) ? annualFallback : ((c && c.consumoAnualKWh > 0) ? c.consumoAnualKWh : 4500);
      return _resolveMonthlyCalendarConsumption(b, target);
    },
    getState: () => BILL_AUDITOR_STATE,
    reset: () => {
      BILL_AUDITOR_STATE.currentBill = null;
      BILL_AUDITOR_STATE.comparison = null;
      BILL_AUDITOR_STATE.pendingFile = null;
      BILL_AUDITOR_STATE.isAnalyzing = false;
      BILL_AUDITOR_STATE.modalOpen = false;
      if (typeof document !== 'undefined') {
        [
          'bill-edit-tit-nombre', 'bill-edit-tit-nif', 'bill-edit-tit-tel', 'bill-edit-tit-email',
          'bill-edit-tit-dir', 'bill-edit-tit-cp', 'bill-edit-tit-mun', 'bill-edit-tit-prov',
          'bill-edit-cups', 'step3-bill-cups', 'step3-bill-titular'
        ].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.value = '';
        });
        const titBlock = document.getElementById('bill-titular-block');
        if (titBlock) titBlock.style.display = 'none';
      }
    },
    applyToBudget: applyBillToBudget,
    setEngine: (eng) => { BILL_AUDITOR_STATE.activeEngine = eng; },
    get currentBill() { return BILL_AUDITOR_STATE.currentBill; },
    get comparison() { return BILL_AUDITOR_STATE.comparison; }
  };

  window.openBillAuditorModal = openBillAuditorModal;
  window.RABillAuditor = window.RA.billAuditor;

})();
