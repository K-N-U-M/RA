/**
 * ============================================================================
 * RA — MÓDULO DE ANEXO DE ELEGIBILIDAD FISCAL, BONIFICACIONES Y SUBVENCIONES
 * ============================================================================
 * Evalúa automáticamente el perfil del proyecto (particular/empresa, conectado/
 * aislado, urbano/rústico, batería, CEL, potencia) y genera el Anexo oficial
 * del Estudio Previo con el desglose de:
 *   1. Bonificaciones Fiscales Municipales (IBI / ICIO)
 *   2. Deducciones Estatales (IRPF / Impuesto de Sociedades / CAE / IVA 10%)
 *   3. Subvenciones Directas (Autonómicas / Almacenamiento / CEL / Rurales)
 */
(function (root) {
  'use strict';

  function _esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function _eur(v) {
    return Math.round(Number(v) || 0).toLocaleString('es-ES') + ' €';
  }

  function evaluateEligibility(d, m, ctx) {
    m = m || {};
    ctx = ctx || {};
    var eq = ctx.eq || {};
    var isCompany = (m.customerProfile && m.customerProfile !== 'particular');
    var isOffGrid = Boolean(ctx.isOffGrid || m.isOffGrid);
    var isRustic = (m.soilType === 'rustico');
    var includeCEL = Boolean(ctx.includeCEL);
    var hasBat = Boolean(eq.hasBat || (m.batCost && m.batCost > 0));
    var hasWind = Boolean(eq.hasWind || (m.windCost && m.windCost > 0));
    var kwp = Number(m.kwp) || 0;
    var munName = (d && d.tit && d.tit.mun) ? String(d.tit.mun).trim() : '';
    var provName = (d && d.tit && d.tit.prov) ? String(d.tit.prov).trim() : '';
    var locLabel = [munName, provName].filter(Boolean).join(', ') || 'Municipio del emplazamiento';

    var groups = [];

    // ── BLOQUE 1: BONIFICACIONES FISCALES MUNICIPALES (AYUNTAMIENTO) ─────────
    var muniItems = [];

    // 1.1 IBI
    var ibiEur = Math.round(Number(m.ahorroIBITotal) || 0);
    if (isRustic) {
      muniItems.push({
        name: 'Bonificación en el IBI (Impuesto sobre Bienes Inmuebles)',
        status: 'na',
        badge: 'NO APLICA',
        amountEur: 0,
        amountText: '0 €',
        reason: 'Suelo calificado como rústico / no urbano: la bonificación fotovoltaica del IBI (art. 74.5 TRLRHL) se limita habitualmente a bienes inmuebles de naturaleza urbana.',
        clientReq: 'Confirmar referencia catastral urbana si existiera edificación legalizada asimilada.'
      });
    } else if (ibiEur > 0) {
      muniItems.push({
        name: 'Bonificación en el IBI (Impuesto sobre Bienes Inmuebles)',
        status: 'cond',
        badge: 'CONDICIONADA',
        amountEur: ibiEur,
        amountText: _eur(ibiEur),
        reason: 'Inmueble urbano elegible' + (isOffGrid ? ' (instalación aislada válida si la ordenanza local no exige conexión a red).' : ' para bonificación habitual del 25 %–50 % durante 3–5 años.'),
        clientReq: 'Verificar ordenanza vigente en ' + locLabel + ', presentar CIE registrado y estar al corriente de pagos municipales.'
      });
    } else {
      muniItems.push({
        name: 'Bonificación en el IBI (Impuesto sobre Bienes Inmuebles)',
        status: 'cond',
        badge: 'SIN ESTIMAR',
        amountEur: 0,
        amountText: 'Según ordenanza',
        reason: 'Bonificación desactivada o a 0 € en el estudio económico actual, aunque el suelo urbano suele admitir bonificación municipal.',
        clientReq: 'Consultar ordenanza fiscal de ' + locLabel + ' antes de la solicitud.'
      });
    }

    // 1.2 ICIO
    var icioEur = Math.round(Number(m.ahorroICIO) || 0);
    muniItems.push({
      name: 'Bonificación en el ICIO (Impuesto sobre Construcciones y Obras)',
      status: icioEur > 0 ? 'cond' : 'cond',
      badge: icioEur > 0 ? 'APLICA (ORD.)' : 'CONDICIONADA',
      amountEur: icioEur,
      amountText: icioEur > 0 ? _eur(icioEur) : 'Hasta 95 % tasa',
      reason: 'Las instalaciones solares térmicas y fotovoltaicas pueden bonificar hasta el 95 % de la cuota del ICIO (art. 103.2.b TRLRHL) tanto en residencial como en empresas.',
      clientReq: 'Solicitar expresamente la bonificación junto con la declaración responsable o licencia de obra previa al inicio.'
    });

    groups.push({
      code: 'A',
      title: '1. Bonificaciones Fiscales Municipales (Ayuntamiento)',
      subtitle: 'Tributos locales sujetos a ordenanza fiscal vigente en ' + locLabel,
      items: muniItems
    });

    // ── BLOQUE 2: DEDUCCIONES ESTATALES (AGENCIA TRIBUTARIA / HACIENDA) ──────
    var stateItems = [];

    // 2.1 IRPF
    var irpfEur = Math.round(Number(m.ahorroIRPF) || 0);
    var irpfPctDisp = Math.round((Number(m.irpfPct) || 0.40) * 100);
    if (isCompany) {
      stateItems.push({
        name: 'Deducción en el IRPF por Eficiencia Energética (20 % / 40 % / 60 %)',
        status: 'na',
        badge: 'NO APLICA',
        amountEur: 0,
        amountText: '0 €',
        reason: 'El cliente figura como Empresa / Sociedad: el IRPF es exclusivo de personas físicas (aplica Impuesto de Sociedades).',
        clientReq: '—'
      });
    } else if (isOffGrid) {
      stateItems.push({
        name: 'Deducción en el IRPF por Eficiencia Energética (' + irpfPctDisp + ' %)',
        status: 'cond',
        badge: 'CONDICIONADA',
        amountEur: irpfEur,
        amountText: irpfEur > 0 ? _eur(irpfEur) : 'Sujeta a CEE',
        reason: 'Instalación aislada de red en vivienda particular: deducción condicionada a acreditar mejora energética mediante CEE previo y posterior (o sustitución de grupo electrógeno fósil).',
        clientReq: 'CEE antes y después de la obra (reducción ≥ 30 % energía primaria no renovable o clase A/B) y pago íntegro por transferencia bancaria.'
      });
    } else {
      stateItems.push({
        name: 'Deducción en el IRPF por Eficiencia Energética (' + irpfPctDisp + ' %)',
        status: irpfEur > 0 ? 'cond' : 'cond',
        badge: irpfEur > 0 ? 'CONDICIONADA' : 'REVISAR CEE',
        amountEur: irpfEur,
        amountText: irpfEur > 0 ? _eur(irpfEur) : 'Según CEE',
        reason: 'Vivienda particular conectada elegible para deducción estatal (20 %, 40 % o 60 % según alcance y límites vigentes) si se certifica la reducción de consumo de energía primaria no renovable.',
        clientReq: 'CEE previo (vigencia máx. 2 años) + CEE posterior registrado, vivienda habitual/alquilada y abono bancario (sin efectivo).'
      });
    }

    // 2.2 Impuesto de Sociedades
    var isEur = Math.round(Number(m.ahorroSociedades) || 0);
    if (isCompany) {
      stateItems.push({
        name: 'Libertad de Amortización en Impuesto de Sociedades (IS)',
        status: 'ok',
        badge: 'APLICA',
        amountEur: isEur,
        amountText: isEur > 0 ? _eur(isEur) : 'Amort. acelerada',
        reason: 'Perfil Empresa / Pyme: las inversiones en autoconsumo renovable permiten libertad de amortización / amortización acelerada en el Impuesto de Sociedades (DA 17ª LIS).',
        clientReq: 'Factura a nombre de la sociedad, puesta en funcionamiento y mantenimiento de plantilla según requisitos fiscales vigentes.'
      });
    } else {
      stateItems.push({
        name: 'Libertad de Amortización en Impuesto de Sociedades (IS)',
        status: 'na',
        badge: 'NO APLICA',
        amountEur: 0,
        amountText: '0 €',
        reason: 'Incentivo exclusivo para personas jurídicas (empresas/sociedades) o actividades económicas con bienes afectos.',
        clientReq: '—'
      });
    }

    // 2.3 CAE
    var caeEur = Math.round(Number(m.ahorroCAE) || 0);
    if (isCompany || kwp >= 15) {
      stateItems.push({
        name: 'Certificados de Ahorro Energético (CAE · RD 36/2023)',
        status: 'cond',
        badge: 'CONDICIONADA',
        amountEur: caeEur,
        amountText: caeEur > 0 ? _eur(caeEur) : 'Monetizable',
        reason: 'Instalación ' + (isCompany ? 'empresarial' : 'de potencia ≥ 15 kWp') + ' (' + kwp.toFixed(2) + ' kWp): elegible para estudiar monetización del ahorro energético verificado mediante sujeto delegado.',
        clientReq: 'Convenio CAE previo con sujeto delegado / verificador acreditado y justificación de ahorro energético.'
      });
    } else {
      stateItems.push({
        name: 'Certificados de Ahorro Energético (CAE · RD 36/2023)',
        status: 'na',
        badge: 'NO APLICA',
        amountEur: 0,
        amountText: '0 €',
        reason: 'En instalaciones residenciales pequeñas (< 15 kWp), el coste de verificación individual suele superar el retorno salvo agregación.',
        clientReq: '—'
      });
    }

    // 2.4 IVA reducido 10% (si está seleccionado en el estudio)
    if (m.ivaCompliance && m.ivaCompliance.isRenovacion10) {
      var ivaOk = !!m.ivaCompliance.isCompliant;
      stateItems.push({
        name: 'Tipo de IVA Reducido del 10 % (Obra de Renovación en Vivienda)',
        status: ivaOk ? 'ok' : 'na',
        badge: ivaOk ? 'CUMPLE' : 'NO CUMPLE',
        amountEur: 0,
        amountText: ivaOk ? '10 % aplicado' : 'Requiere 21 %',
        reason: ivaOk
          ? 'Cumple los requisitos de la Ley del IVA (particular, vivienda > 2 años y materiales aportados ≤ 40 % de la base).'
          : ('Incumplimiento detectado: ' + (m.ivaCompliance.reasons || []).join('; ') + '.'),
        clientReq: 'Declaración firmada de vivienda particular con antigüedad superior a 2 años.'
      });
    }

    groups.push({
      code: 'B',
      title: '2. Deducciones Estatales y Fiscalidad Directa (Hacienda)',
      subtitle: 'Evaluado para perfil: ' + (isCompany ? 'Empresa / Sociedad' : 'Particular / Residencial') + ' · ' + (isOffGrid ? 'Aislada (Off-Grid)' : 'Conectada a Red'),
      items: stateItems
    });

    // ── BLOQUE 3: SUBVENCIONES DIRECTAS (AUTONÓMICAS Y EUROPEAS) ─────────────
    var grantItems = [];

    // 3.1 Almacenamiento / Baterías
    grantItems.push({
      name: 'Subvenciones Autonómicas / Fondos UE a Almacenamiento (Baterías)',
      status: hasBat ? 'cond' : 'na',
      badge: hasBat ? 'ELEGIBLE (CONV.)' : 'NO APLICA',
      amountEur: 0,
      amountText: hasBat ? 'Según CCAA' : '0 €',
      reason: hasBat
        ? 'El proyecto incorpora sistema de almacenamiento LFP, línea prioritaria en convocatorias autonómicas y fondos europeos vigentes.'
        : 'El diseño actual no incluye batería de almacenamiento.',
      clientReq: hasBat ? 'Comprobar convocatoria abierta en la Comunidad Autónoma antes de iniciar la obra (efecto incentivador).' : '—'
    });

    // 3.2 Comunidades Energéticas (CEL / CE Implementa)
    grantItems.push({
      name: 'Programas de Comunidades Energéticas (CE Implementa / CEL)',
      status: includeCEL ? 'cond' : 'na',
      badge: includeCEL ? 'ELEGIBLE (CEL)' : 'NO APLICA',
      amountEur: 0,
      amountText: includeCEL ? 'Prioridad pública' : '0 €',
      reason: includeCEL
        ? 'Modalidad de Comunidad Energética Local activa: acceso preferente y mayor intensidad de ayuda en convocatorias IDAE / autonómicas.'
        : 'Proyecto planteado como autoconsumo individual' + (isOffGrid ? ' aislado.' : '.'),
      clientReq: includeCEL ? 'Constitución jurídica de la Comunidad Energética y acuerdo de reparto de coeficientes.' : '—'
    });

    // 3.3 Ayudas Desarrollo Rural / Agrario (FEADER / LEADER)
    var isRuralEligible = isOffGrid || isRustic || hasWind;
    grantItems.push({
      name: 'Líneas de Desarrollo Rural, Agrario e Hibridación (FEADER / LEADER)',
      status: isRuralEligible ? 'cond' : 'na',
      badge: isRuralEligible ? 'ELEGIBLE (RURAL)' : 'NO APLICA',
      amountEur: 0,
      amountText: isRuralEligible ? 'Según CCAA / GAL' : '0 €',
      reason: isRuralEligible
        ? 'Cumple criterio de entorno rural, finca rústica, instalación aislada o hibridación renovable (solar + eólica).'
        : 'Emplazamiento urbano conectado estándar: fuera del foco prioritario de fondos de desarrollo rural.',
      clientReq: isRuralEligible ? 'Tramitar solicitud ante el Grupo de Acción Local (LEADER) o Consejería de Agricultura antes de ejecutar la inversión.' : '—'
    });

    groups.push({
      code: 'C',
      title: '3. Subvenciones Directas (Autonómicas y Europeas)',
      subtitle: 'Ayudas a fondo perdido sujetas a apertura de convocatoria y concurrencia competitiva',
      items: grantItems
    });

    var counts = { ok: 0, cond: 0, na: 0 };
    groups.forEach(function (g) {
      g.items.forEach(function (it) {
        if (counts[it.status] !== undefined) counts[it.status]++;
      });
    });

    return {
      profileSummary: (isCompany ? 'Empresa / Sociedad' : 'Residencial / Particular') +
        ' · ' + (isOffGrid ? 'Aislada (Off-Grid)' : (includeCEL ? 'Conectada + CEL' : 'Conectada a Red')) +
        ' · ' + (isRustic ? 'Suelo Rústico' : 'Suelo Urbano') +
        (hasBat ? ' · Con Batería' : '') +
        (hasWind ? ' · Híbrida Eólica' : ''),
      totalEstimatedEur: Math.round(Number(m.totalAhorroFiscal) || (ibiEur + icioEur + irpfEur + isEur + caeEur)),
      counts: counts,
      groups: groups,
      locLabel: locLabel
    };
  }

  function buildAnnexPageHTML(d, m, pal, pageNum, totalPages, companyName, buildInnerHeaderHTML, ctx) {
    var ev = evaluateEligibility(d, m, ctx);
    pal = pal || { primary: '#e8a204', secondary: '#0284c7', dark: '#0f172a' };

    var statusStyles = {
      ok:   { bg: '#dcfce7', border: '#86efac', color: '#166534', icon: '✓' },
      cond: { bg: '#fef3c7', border: '#fcd34d', color: '#92400e', icon: '!' },
      na:   { bg: '#f1f5f9', border: '#cbd5e1', color: '#64748b', icon: '—' }
    };

    var groupsHtml = ev.groups.map(function (g) {
      var rows = g.items.map(function (it) {
        var st = statusStyles[it.status] || statusStyles.cond;
        return '<tr style="border-bottom:1px solid #e2e8f0;">' +
          '<td style="padding:5px 6px;vertical-align:top;width:30%;">' +
            '<div style="font-weight:800;font-size:9.2px;color:#0f172a;line-height:1.25;">' + _esc(it.name) + '</div>' +
          '</td>' +
          '<td style="padding:5px 4px;vertical-align:top;text-align:center;width:14%;">' +
            '<span style="display:inline-block;padding:2px 6px;border-radius:999px;font-size:7.6px;font-weight:800;background:' + st.bg + ';border:1px solid ' + st.border + ';color:' + st.color + ';white-space:nowrap;">' + st.icon + ' ' + _esc(it.badge) + '</span>' +
          '</td>' +
          '<td style="padding:5px 6px;vertical-align:top;text-align:right;font-weight:800;font-size:9.2px;color:' + (it.amountEur > 0 ? '#15803d' : '#475569') + ';white-space:nowrap;width:13%;">' + _esc(it.amountText) + '</td>' +
          '<td style="padding:5px 6px;vertical-align:top;font-size:8.3px;color:#334155;line-height:1.3;width:43%;">' +
            '<div>' + _esc(it.reason) + '</div>' +
            (it.clientReq && it.clientReq !== '—'
              ? '<div style="margin-top:2px;color:#475569;font-size:7.8px;"><strong>Requisito cliente:</strong> ' + _esc(it.clientReq) + '</div>'
              : '') +
          '</td>' +
        '</tr>';
      }).join('');

      return '<div style="margin-bottom:10px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:4px 8px;background:#f8fafc;border-left:3.5px solid ' + pal.primary + ';border-radius:3px;margin-bottom:4px;">' +
          '<span style="font-size:10px;font-weight:900;color:#0f172a;">' + _esc(g.title) + '</span>' +
          '<span style="font-size:8px;color:#64748b;">' + _esc(g.subtitle) + '</span>' +
        '</div>' +
        '<table style="width:100%;border-collapse:collapse;margin:0;background:#ffffff;">' +
          '<thead><tr style="background:#f1f5f9;font-size:7.8px;color:#475569;text-transform:uppercase;">' +
            '<th style="padding:4px 6px;text-align:left;">Ayuda / Incentivo</th>' +
            '<th style="padding:4px 4px;text-align:center;">Estado RA</th>' +
            '<th style="padding:4px 6px;text-align:right;">Estimación</th>' +
            '<th style="padding:4px 6px;text-align:left;">Diagnóstico y Requisitos de Cumplimiento</th>' +
          '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>';
    }).join('');

    var headerHtml = (typeof buildInnerHeaderHTML === 'function')
      ? buildInnerHeaderHTML('ANEXO FISCAL &amp; <span style="color:' + pal.primary + '">ELEGIBILIDAD DE AYUDAS</span>', 'Verificación Automática de Bonificaciones Municipales · Deducciones Estatales · Subvenciones', pageNum)
      : '';

    return '' +
      '<div class="page" style="display:flex;flex-direction:column;justify-content:space-between;">' +
        '<div>' +
          headerHtml +
          '<div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px;margin:6px 0 10px 0;">' +
            '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:3.5px solid ' + pal.primary + ';border-radius:6px;padding:7px 10px;">' +
              '<div style="font-size:7.8px;font-weight:800;color:#64748b;text-transform:uppercase;">Perfil Evaluado del Proyecto</div>' +
              '<div style="font-size:9.8px;font-weight:900;color:#0f172a;margin-top:2px;">' + _esc(ev.profileSummary) + '</div>' +
            '</div>' +
            '<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:7px 10px;text-align:center;">' +
              '<div style="font-size:7.8px;font-weight:800;color:#166534;text-transform:uppercase;">Ahorro Fiscal Estimado</div>' +
              '<div style="font-size:13px;font-weight:900;color:#15803d;margin-top:1px;">' + _eur(ev.totalEstimatedEur) + '</div>' +
            '</div>' +
            '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:7px 10px;text-align:center;">' +
              '<div style="font-size:7.8px;font-weight:800;color:#64748b;text-transform:uppercase;">Veredicto Automático</div>' +
              '<div style="font-size:9px;font-weight:800;color:#0f172a;margin-top:3px;">' +
                '<span style="color:#15803d;">' + ev.counts.ok + ' Aplica</span> · ' +
                '<span style="color:#b45309;">' + ev.counts.cond + ' Condic.</span> · ' +
                '<span style="color:#64748b;">' + ev.counts.na + ' N/A</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          groupsHtml +
          '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:7px 10px;margin-top:6px;font-size:8px;color:#78350f;line-height:1.35;">' +
            '<strong>Cláusula de prudencia fiscal y tramitación:</strong> Este anexo constituye un diagnóstico técnico-fiscal automatizado según los parámetros configurados en el proyecto. Las bonificaciones de IBI/ICIO dependen de la ordenanza municipal vigente, las deducciones de IRPF/IS requieren acreditación documental (CEE previo y posterior cuando proceda y pagos trazables) y las subvenciones directas están sujetas a convocatoria abierta y disponibilidad presupuestaria. Confirmar siempre con asesoría fiscal antes de su inclusión contractual.' +
          '</div>' +
        '</div>' +
        '<div class="cover-footer" style="margin-top:auto;padding-top:10px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;font-size:9px;color:#64748b;">' +
          '<span>Anexo Fiscal y Elegibilidad de Ayudas · Hoja ' + pageNum + ' de ' + totalPages + '</span>' +
          '<span>' + _esc(companyName) + ' · Ref: ' + _esc(d && d.refNum) + '</span>' +
        '</div>' +
      '</div>';
  }

  root.RAFiscalAnnex = {
    evaluateEligibility: evaluateEligibility,
    buildAnnexPageHTML: buildAnnexPageHTML
  };
  if (!root.RA) root.RA = {};
  root.RA.FiscalAnnex = root.RAFiscalAnnex;
})(typeof window !== 'undefined' ? window : global);
