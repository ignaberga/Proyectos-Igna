/**
 * Recibos de sueldo — Apps Script para una planilla de Google.
 *
 * Instalación: ver recibos/README.md. Se pega este único archivo en
 * Extensiones → Apps Script, se guarda, se recarga la planilla y aparece el
 * menú "Recibos".
 *
 * Hojas que usa (las crea "Recibos → Preparar planilla"):
 *   Empresa       datos fijos del empleador y datos del mes (campo | valor)
 *   Parámetros    valores que usan las fórmulas (JORNADA, DETRACCION, ...)
 *   Escalas       básico y remuneración asignada de jornada completa por categoría
 *   Antigüedad    escala de años → porcentaje
 *   Empleados     datos fijos de cada empleado
 *   Conceptos     cómo se calcula cada concepto del recibo
 *   Novedades     lo que cambia cada mes (feriados, licencias, ...)
 *   Liquidación   resultado del cálculo (se rehace cada vez)
 *   Ayuda         explicación de las fórmulas
 */

const HOJA = {
  EMPRESA: 'Empresa',
  PARAM: 'Parámetros',
  ESCALAS: 'Escalas',
  ANTIG: 'Antigüedad',
  EMPLEADOS: 'Empleados',
  CONCEPTOS: 'Conceptos',
  NOVEDADES: 'Novedades',
  LIQ: 'Liquidación',
  AYUDA: 'Ayuda',
};

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO',
  'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

const RUBROS = [
  { clave: 'SINDICAL', nombre: 'Costo sindical', titulo: 'Total Costo Sindical', leyenda: 'Costo Sindical', color: '#9bbb59', trabajador: true },
  { clave: 'INSSJP', nombre: 'INSSJP', titulo: 'Total Costo INSSJP', leyenda: 'INSSJP', color: '#4bacc6', trabajador: true },
  { clave: 'SEGURIDAD_SOCIAL', nombre: 'Seguridad social', titulo: 'Total Costo Seg. Social', leyenda: 'Seguridad Social', color: '#c0504d', trabajador: true },
  { clave: 'ART', nombre: 'ART', titulo: 'Total Costo ART', leyenda: 'ART', color: '#f79646', trabajador: false },
  { clave: 'OBRA_SOCIAL', nombre: 'Obra social', titulo: 'Total Costo Obra Social', leyenda: 'Obra Social', color: '#8064a2', trabajador: true },
  { clave: 'SVCO', nombre: 'SVCO', titulo: 'Total Costo SVCO', leyenda: 'SVCO', color: '#e6b800', trabajador: false },
  { clave: 'CAMARAS', nombre: 'Cámaras', titulo: 'Total Costo Cámaras o Entidades Empresariales', leyenda: 'Cámaras', color: '#1f3864', trabajador: false },
  { clave: 'OTROS', nombre: 'Otros rubros', titulo: 'Total Costo Otros rubros', leyenda: 'Otros rubros', color: '#7f7f7f', trabajador: true },
  { clave: 'FAL', nombre: 'Fondo de Asistencia Laboral', titulo: 'Total Costo Fondo de Asistencia Laboral', leyenda: 'Fdo. Asist. Laboral', color: '#2e8b57', trabajador: false },
];

const TIPOS = ['Remunerativo', 'No remunerativo', 'Descuento', 'Contribución', 'Subtítulo'];

// En qué liquidación va cada concepto (columna Liquidación de Conceptos). Vacío = Todas.
const LIQUIDACIONES = ['Mensual', 'SAC', 'Todas'];

// ═════════════════════════════════════════════════════════════════════════
// Menú
// ═════════════════════════════════════════════════════════════════════════

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Recibos')
    .addItem('Calcular liquidación', 'calcularLiquidacion')
    .addItem('Generar recibos en PDF', 'generarRecibos')
    .addSeparator()
    .addItem('Agregar empleados a Novedades', 'prepararNovedades')
    .addItem('Limpiar novedades (mes nuevo)', 'limpiarNovedades')
    .addSeparator()
    .addItem('Preparar planilla', 'prepararPlanilla')
    .addItem('Actualizar planilla (SAC y FAL)', 'actualizarPlanilla')
    .addToUi();
}

function libro_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function calcularLiquidacion() {
  const res = liquidarDesdePlanilla_();
  if (!res) return;
  libro_().getSheetByName(HOJA.LIQ).activate();
  const sin = res.sinImporte && res.sinImporte.length ? ' Sin importes (no tienen recibo): ' + res.sinImporte.join(', ') + '.' : '';
  libro_().toast(res.recibos.length + ' empleados liquidados (' + res.periodo + '). Revisá la hoja Liquidación.' + sin, 'Recibos', 8);
}

function generarRecibos() {
  const res = liquidarDesdePlanilla_();
  if (!res) return;
  if (!res.recibos.length) {
    SpreadsheetApp.getUi().alert('No hay empleados activos para liquidar.');
    return;
  }
  const html = HtmlService.createHtmlOutput(htmlRecibos_(res))
    .setWidth(900)
    .setHeight(680);
  SpreadsheetApp.getUi().showModalDialog(html, 'Recibos de sueldo — ' + res.periodo);
}

/** Lee la planilla, liquida y escribe la hoja Liquidación. Si hay errores los muestra y devuelve null. */
function liquidarDesdePlanilla_() {
  const ui = SpreadsheetApp.getUi();
  let res;
  try {
    res = liquidar_(leerDatos_());
  } catch (e) {
    ui.alert('No se pudo liquidar', e.message, ui.ButtonSet.OK);
    return null;
  }
  if (res.errores.length) {
    const lista = res.errores.slice(0, 15).map(function (t) { return '• ' + t; }).join('\n');
    const mas = res.errores.length > 15 ? '\n… y ' + (res.errores.length - 15) + ' más.' : '';
    ui.alert('Hay que corregir esto antes de liquidar', lista + mas, ui.ButtonSet.OK);
    return null;
  }
  escribirLiquidacion_(res);
  return res;
}

/** La llama el diálogo con el PDF ya armado. Lo guarda en la carpeta de Drive. */
function guardarPdf(base64, nombre) {
  const empresa = leerEmpresa_();
  const nombreCarpeta = String(empresa.CARPETA_DE_DRIVE || 'Recibos de sueldo').trim() || 'Recibos de sueldo';
  const carpetas = DriveApp.getFoldersByName(nombreCarpeta);
  const carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder(nombreCarpeta);
  // Si ya había un PDF del mismo mes lo manda a la papelera (se puede recuperar).
  const anteriores = carpeta.getFilesByName(nombre);
  while (anteriores.hasNext()) anteriores.next().setTrashed(true);
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), 'application/pdf', nombre);
  const archivo = carpeta.createFile(blob);
  return { url: archivo.getUrl(), carpeta: carpeta.getName() };
}

// ═════════════════════════════════════════════════════════════════════════
// Novedades
// ═════════════════════════════════════════════════════════════════════════

/** Agrega a Novedades una fila por cada empleado activo que todavía no esté. */
function prepararNovedades() {
  const ss = libro_();
  const shN = ss.getSheetByName(HOJA.NOVEDADES);
  if (!shN) {
    SpreadsheetApp.getUi().alert('Falta la hoja Novedades. Usá Recibos → Preparar planilla.');
    return;
  }
  const empleados = leerTabla_(HOJA.EMPLEADOS).filas.filter(function (f) { return esSi_(f.ACTIVO, true); });
  const nov = leerTabla_(HOJA.NOVEDADES);
  const ya = {};
  nov.filas.forEach(function (f) { ya[claveCodigo_(f.LEGAJO)] = true; });
  const nuevas = [];
  empleados.forEach(function (e) {
    const k = claveCodigo_(e.LEGAJO);
    if (!k || ya[k]) return;
    const fila = nov.encabezados.map(function (h) {
      if (h === 'LEGAJO') return e.LEGAJO;
      if (h === 'APELLIDO_Y_NOMBRE') return e.APELLIDO_Y_NOMBRE;
      return '';
    });
    nuevas.push(fila);
  });
  if (nuevas.length) {
    shN.getRange(shN.getLastRow() + 1, 1, nuevas.length, nov.encabezados.length).setValues(nuevas);
  }
  shN.activate();
  ss.toast(nuevas.length ? 'Agregué ' + nuevas.length + ' empleados.' : 'Ya estaban todos los empleados activos.', 'Novedades', 5);
}

/** Borra los números cargados en Novedades (deja legajo y nombre). Pide confirmación. */
function limpiarNovedades() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.alert('Limpiar novedades',
    'Se van a borrar los feriados, licencias y demás novedades cargadas en la hoja Novedades ' +
    '(quedan los legajos y nombres). Hacelo solo cuando ya tengas los recibos del mes anterior. ¿Seguimos?',
    ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  const sh = libro_().getSheetByName(HOJA.NOVEDADES);
  if (!sh || sh.getLastRow() < 2) return;
  const heads = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(normalizarNombre_);
  heads.forEach(function (h, i) {
    if (h === 'LEGAJO' || h === 'APELLIDO_Y_NOMBRE') return;
    sh.getRange(2, i + 1, sh.getLastRow() - 1, 1).clearContent();
  });
  libro_().toast('Novedades en blanco. Listo para el mes nuevo.', 'Novedades', 5);
}

// ═════════════════════════════════════════════════════════════════════════
// Lectura de la planilla
// ═════════════════════════════════════════════════════════════════════════

function leerTabla_(nombre) {
  const sh = libro_().getSheetByName(nombre);
  if (!sh) throw new Error('Falta la hoja "' + nombre + '". Usá Recibos → Preparar planilla.');
  const vals = sh.getDataRange().getValues();
  if (!vals.length) return { encabezados: [], filas: [] };
  const heads = vals[0].map(normalizarNombre_);
  const filas = [];
  for (let r = 1; r < vals.length; r++) {
    const row = vals[r];
    if (row.every(function (v) { return v === '' || v === null; })) continue;
    const o = { _fila: r + 1 };
    heads.forEach(function (h, c) { if (h) o[h] = row[c]; });
    filas.push(o);
  }
  return { encabezados: heads, filas: filas };
}

function leerEmpresa_() {
  const out = {};
  leerTabla_(HOJA.EMPRESA).filas.forEach(function (f) {
    const k = normalizarNombre_(f.CAMPO);
    if (k) out[k] = f.VALOR;
  });
  return out;
}

function fechaCelda_(v, tz) {
  if (v === '' || v === null || v === undefined) return null;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const t = Utilities.formatDate(v, tz, 'yyyy-M-d').split('-');
    return { y: +t[0], m: +t[1], d: +t[2] };
  }
  return parsearFecha_(String(v));
}

/** Período "NOVIEMBRE 2026". Si Sheets convirtió lo escrito en fecha, se arma con el mes y el año. */
function periodoCelda_(v, tz) {
  if (v === '' || v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const f = fechaCelda_(v, tz);
    return MESES[f.m - 1] + ' ' + f.y;
  }
  return String(v).trim().toUpperCase();
}

/** Arma el objeto de datos que necesita liquidar_() a partir de las hojas. */
function leerDatos_() {
  const tz = libro_().getSpreadsheetTimeZone();
  const errores = [];
  const emp = leerEmpresa_();
  const fecha = function (v, donde) {
    const f = fechaCelda_(v, tz);
    if (!f && v !== '' && v !== null && v !== undefined) errores.push(donde + ': "' + v + '" no es una fecha (escribila como 04/12/2026).');
    return f;
  };

  const params = {};
  leerTabla_(HOJA.PARAM).filas.forEach(function (f) {
    const k = normalizarNombre_(f.NOMBRE);
    if (!k) return;
    const n = numeroCelda_(f.VALOR);
    if (n === null || isNaN(n)) errores.push('Parámetros, fila ' + f._fila + ': el valor de ' + k + ' no es un número.');
    else params[k] = n;
  });

  const escalas = leerTabla_(HOJA.ESCALAS).filas.map(function (f) {
    return {
      fila: f._fila,
      categoria: String(f.CATEGORIA_LABORAL || '').trim(),
      calificacion: String(f.CALIFICACION_PROFESIONAL || '').trim(),
      basico: numeroCelda_(f.BASICO_JORNADA_COMPLETA),
      remAsignada: numeroCelda_(f.REM_ASIGNADA_JORNADA_COMPLETA),
    };
  });

  const antiguedad = leerTabla_(HOJA.ANTIG).filas.map(function (f) {
    return { desde: numeroCelda_(f.DESDE_ANOS), pct: porcentajeCelda_(f.PORCENTAJE) };
  });

  const tablaEmp = leerTabla_(HOJA.EMPLEADOS);
  const columnasFijasEmp = ['LEGAJO', 'APELLIDO_Y_NOMBRE', 'CUIL', 'FECHA_DE_INGRESO', 'FECHA_RECONOCIDA', 'CATEGORIA_LABORAL',
    'SECCION', 'MODALIDAD_DE_CONTRATACION', 'HORAS_SEMANALES', 'OBRA_SOCIAL', 'GRUPO', 'SUELDO_PACTADO', 'ACTIVO'];
  const columnasExtraEmp = tablaEmp.encabezados.filter(function (h) { return h && columnasFijasEmp.indexOf(h) < 0; });
  const empleados = tablaEmp.filas.map(function (f) {
    // Las columnas que se agreguen a Empleados (por ejemplo RIFL) son variables para las fórmulas:
    // SI = 1, NO o vacío = 0, o el número que tengan.
    const extra = {};
    columnasExtraEmp.forEach(function (c) {
      const v = f[c];
      if (v === '' || v === null || v === undefined) extra[c] = 0;
      else if (typeof v === 'number') extra[c] = v;
      else if (typeof v === 'boolean') extra[c] = v ? 1 : 0;
      else if (esSi_(v, null) !== null) extra[c] = esSi_(v, false) ? 1 : 0;
      else { const n = numeroCelda_(v); if (n !== null && !isNaN(n)) extra[c] = n; }
    });
    return {
      vars: extra,
      fila: f._fila,
      legajo: String(f.LEGAJO === undefined ? '' : f.LEGAJO).trim(),
      nombre: String(f.APELLIDO_Y_NOMBRE || '').trim(),
      cuil: String(f.CUIL || '').trim(),
      ingreso: fecha(f.FECHA_DE_INGRESO, 'Empleados, fila ' + f._fila + ', fecha de ingreso'),
      reconocida: fecha(f.FECHA_RECONOCIDA, 'Empleados, fila ' + f._fila + ', fecha reconocida'),
      categoria: String(f.CATEGORIA_LABORAL || '').trim(),
      seccion: String(f.SECCION || '').trim(),
      modalidad: String(f.MODALIDAD_DE_CONTRATACION || '').trim(),
      horas: numeroCelda_(f.HORAS_SEMANALES),
      obraSocial: String(f.OBRA_SOCIAL || '').trim(),
      grupo: normalizarNombre_(f.GRUPO),
      sueldoPactado: numeroCelda_(f.SUELDO_PACTADO),
      activo: esSi_(f.ACTIVO, true),
    };
  });

  const tablaCon = leerTabla_(HOJA.CONCEPTOS);
  const conceptos = tablaCon.filas.map(function (f) {
    return {
      fila: f._fila,
      liquidacion: String(f.LIQUIDACION || '').trim(),
      codigo: textoCelda_(f.CODIGO),
      descripcion: String(f.DESCRIPCION || '').trim(),
      tipo: String(f.TIPO || ''),
      aplica: String(f.APLICA_A || ''),
      cantidad: textoCelda_(f.CANTIDAD),
      porcentaje: textoCelda_(f.PORCENTAJE, true),
      base: textoCelda_(f.BASE),
      unidad: String(f.UNIDAD || '').trim(),
      mostrar: esSi_(f.MOSTRAR_UNIDAD_Y_BASE, true),
      rubro: String(f.RUBRO_DEL_COSTO || ''),
      activo: esSi_(f.ACTIVO, true),
    };
  });

  const nov = leerTabla_(HOJA.NOVEDADES);
  const columnas = nov.encabezados.filter(function (h) {
    return h && h !== 'LEGAJO' && h !== 'APELLIDO_Y_NOMBRE' && h !== 'OBSERVACIONES';
  });
  const porLegajo = {};
  nov.filas.forEach(function (f) {
    const k = claveCodigo_(f.LEGAJO);
    if (!k) return;
    const vars = {};
    columnas.forEach(function (c) {
      const v = f[c];
      if (v === '' || v === null || v === undefined) { vars[c] = 0; return; }
      if (typeof v === 'boolean') { vars[c] = v ? 1 : 0; return; }
      if (typeof v === 'string' && esSi_(v, null) !== null) { vars[c] = esSi_(v, false) ? 1 : 0; return; }
      const n = numeroCelda_(v);
      if (n === null || isNaN(n)) {
        errores.push('Novedades, fila ' + f._fila + ': en la columna ' + c + ' hay "' + v + '" y tiene que ir un número.');
        vars[c] = 0;
      } else vars[c] = n;
    });
    porLegajo[k] = { vars: vars, observaciones: String(f.OBSERVACIONES || '').trim() };
  });

  return {
    erroresLectura: errores,
    empresa: {
      razonSocial: String(emp.RAZON_SOCIAL || '').trim(),
      cuit: String(emp.CUIT || '').trim(),
      domicilio: String(emp.DOMICILIO || '').trim(),
      lugarPago: String(emp.LUGAR_DE_PAGO || '').trim(),
      mes: numeroCelda_(emp.MES_A_LIQUIDAR),
      anio: numeroCelda_(emp.ANO),
      fechaPago: fecha(emp.FECHA_DE_PAGO, 'Empresa, fecha de pago'),
      depFecha: fecha(emp.ULTIMO_DEPOSITO_FECHA, 'Empresa, fecha del último depósito'),
      depPeriodo: periodoCelda_(emp.ULTIMO_DEPOSITO_PERIODO, tz),
      depBanco: String(emp.ULTIMO_DEPOSITO_BANCO || '').trim(),
      observaciones: String(emp.OBSERVACIONES || '').trim(),
      redondear: esSi_(emp.REDONDEAR_NETO_AL_PESO, true),
      tipo: String(emp.TIPO_DE_LIQUIDACION || '').trim(),
    },
    params: params,
    escalas: escalas,
    antiguedad: antiguedad,
    empleados: empleados,
    conceptos: conceptos,
    conceptosConLiquidacion: tablaCon.encabezados.indexOf('LIQUIDACION') >= 0,
    novedades: { columnas: columnas, porLegajo: porLegajo },
  };
}

// ═════════════════════════════════════════════════════════════════════════
// Motor de liquidación (no toca la planilla: se puede probar aparte)
// ═════════════════════════════════════════════════════════════════════════

function tipoConcepto_(t) {
  const n = normalizarNombre_(t);
  if (n === 'REMUNERATIVO') return 'REM';
  if (n === 'NO_REMUNERATIVO') return 'NOREM';
  if (n === 'DESCUENTO' || n === 'DESCUENTOS') return 'DESC';
  if (n === 'CONTRIBUCION' || n === 'CONTRIBUCIONES') return 'CONTRIB';
  if (n === 'SUBTITULO') return 'SUB';
  return null;
}

function rubroConcepto_(t) {
  const n = normalizarNombre_(t);
  if (!n) return 'OTROS';
  for (let i = 0; i < RUBROS.length; i++) {
    const r = RUBROS[i];
    if (n === r.clave || n === normalizarNombre_(r.nombre) || n === normalizarNombre_(r.leyenda)) return r.clave;
  }
  if (n.indexOf('SINDIC') >= 0) return 'SINDICAL';
  if (n.indexOf('CAMARA') >= 0) return 'CAMARAS';
  if (n === 'FAL' || n.indexOf('ASISTENCIA_LABORAL') >= 0) return 'FAL';
  return null;
}

/**
 * Liquida a todos los empleados activos.
 * Devuelve { errores, recibos, conceptosUsados, periodo, nombreArchivo, empresa }.
 */
function liquidar_(d) {
  const errores = (d.erroresLectura || []).slice();
  const E = d.empresa;
  if (!(E.mes >= 1 && E.mes <= 12)) errores.push('Empresa: "Mes a liquidar" tiene que ser un número del 1 al 12.');
  if (!(E.anio >= 2000)) errores.push('Empresa: falta el año a liquidar.');
  if (!(E.mes >= 1 && E.mes <= 12) || !(E.anio >= 2000)) return { errores: errores, recibos: [] };

  // Tipo de liquidación: Mensual (vacío) o SAC
  const tipoN = normalizarNombre_(E.tipo);
  if (tipoN && tipoN !== 'MENSUAL' && tipoN !== 'SAC') {
    return { errores: errores.concat(['Empresa: "Tipo de liquidación" tiene que ser Mensual o SAC.']), recibos: [] };
  }
  const tipoLiq = tipoN === 'SAC' ? 'SAC' : 'MENSUAL';
  if (tipoLiq === 'SAC' && d.conceptosConLiquidacion === false) {
    return { errores: errores.concat(['Para liquidar el SAC, la hoja Conceptos necesita la columna "Liquidación". ' +
      'Usá Recibos → Actualizar planilla (SAC y FAL).']), recibos: [] };
  }
  const primerSemestre = E.mes <= 6;

  const params = Object.assign({ JORNADA: 48, DIAS_MES: 30 }, d.params);

  // Escalas
  const escalas = {};
  d.escalas.forEach(function (s) {
    if (!s.categoria) return;
    if (s.basico === null || isNaN(s.basico)) errores.push('Escalas, fila ' + s.fila + ': falta el básico de ' + s.categoria + '.');
    escalas[normalizarNombre_(s.categoria)] = s;
  });

  const antig = d.antiguedad
    .filter(function (a) { return a.desde !== null && !isNaN(a.desde) && a.pct !== null && !isNaN(a.pct); })
    .sort(function (a, b) { return a.desde - b.desde; });

  // Conceptos: se compilan una sola vez
  const erroresAntes = errores.length;
  const conceptos = [];
  const porCodigo = {};
  let subtitulo = '';
  d.conceptos.forEach(function (c) {
    if (!c.activo) return;
    const tipo = tipoConcepto_(c.tipo);
    const donde = 'Conceptos, fila ' + c.fila + (c.codigo ? ' (' + c.codigo + ')' : '');
    if (!tipo) { errores.push(donde + ': el tipo "' + c.tipo + '" no existe. Usá: ' + TIPOS.join(', ') + '.'); return; }
    if (tipo === 'SUB') { subtitulo = c.descripcion; return; }
    if (!c.codigo) { errores.push(donde + ': falta el código.'); return; }
    const clave = claveCodigo_(c.codigo);
    if (porCodigo[clave]) { errores.push(donde + ': el código ' + c.codigo + ' está repetido.'); return; }
    const rubro = rubroConcepto_(c.rubro);
    if ((tipo === 'DESC' || tipo === 'CONTRIB') && rubro === null) {
      errores.push(donde + ': el rubro "' + c.rubro + '" no existe.');
      return;
    }
    const liq = normalizarNombre_(c.liquidacion) || 'TODAS';
    if (['MENSUAL', 'SAC', 'TODAS'].indexOf(liq) < 0) {
      errores.push(donde + ': en Liquidación va Mensual, SAC o Todas (dice "' + c.liquidacion + '").');
      return;
    }
    const descripcion = String(c.descripcion).replace(/\{SEMESTRE\}/gi, primerSemestre ? 'PRIMER' : 'SEGUNDO');
    const comp = { clave: clave, codigo: c.codigo, descripcion: descripcion, tipo: tipo, unidad: c.unidad, liquidacion: liq,
      mostrar: c.mostrar, rubro: rubro || 'OTROS', subtitulo: subtitulo, fila: c.fila,
      aplica: String(c.aplica || '').split(/[,;]/).map(normalizarNombre_).filter(function (g) { return g && g !== 'TODOS'; }) };
    subtitulo = '';
    try {
      comp.cantidad = c.cantidad ? compilarFormula_(c.cantidad) : null;
      comp.porcentaje = c.porcentaje ? compilarFormula_(c.porcentaje) : null;
      comp.base = c.base ? compilarFormula_(c.base) : null;
    } catch (e) {
      errores.push(donde + ': ' + e.message);
      return;
    }
    if (!comp.cantidad && !comp.porcentaje && !comp.base) { errores.push(donde + ': no tiene cantidad, porcentaje ni base.'); return; }
    conceptos.push(comp);
    porCodigo[clave] = comp;
  });
  // Con un concepto roto fallarían todos los empleados: mejor avisar solo eso.
  if (errores.length > erroresAntes) return { errores: errores, recibos: [] };

  // Fin del período (para la antigüedad)
  const ultimoDia = new Date(Date.UTC(E.anio, E.mes, 0)).getUTCDate();
  const finPeriodo = { y: E.anio, m: E.mes, d: ultimoDia };
  const periodo = tipoLiq === 'SAC'
    ? 'SAC ' + (primerSemestre ? '1ra' : '2da') + ' CUOTA ' + E.anio
    : MESES[E.mes - 1] + ' ' + E.anio;
  const semestre = primerSemestre
    ? { inicio: { y: E.anio, m: 1, d: 1 }, fin: { y: E.anio, m: 6, d: 30 } }
    : { inicio: { y: E.anio, m: 7, d: 1 }, fin: { y: E.anio, m: 12, d: 31 } };

  // Conceptos de cada tipo de liquidación
  const delTipo = function (t) {
    const lista = conceptos.filter(function (c) { return c.liquidacion === 'TODAS' || c.liquidacion === t; });
    const claves = {};
    lista.forEach(function (c) { claves[c.clave] = true; });
    return { lista: lista, claves: claves };
  };
  const conceptosTipo = delTipo(tipoLiq);
  const conceptosMensual = delTipo('MENSUAL');

  const ctx = { params: params, escalas: escalas, antig: antig, porCodigo: porCodigo,
    tipo: tipoLiq, conceptos: conceptosTipo.lista, claves: conceptosTipo.claves,
    conceptosMensual: conceptosMensual, semestre: semestre,
    novedades: d.novedades, finPeriodo: finPeriodo, redondear: E.redondear };

  const recibos = [];
  const sinImporte = [];
  const usados = {};
  const legajosVistos = {};
  d.empleados.forEach(function (e) {
    if (!e.activo) return;
    const quien = 'Legajo ' + (e.legajo || '?') + ' (' + (e.nombre || 'sin nombre') + ')';
    if (!e.legajo) { errores.push('Empleados, fila ' + e.fila + ': falta el legajo.'); return; }
    const k = claveCodigo_(e.legajo);
    if (legajosVistos[k]) { errores.push('Empleados, fila ' + e.fila + ': el legajo ' + e.legajo + ' está repetido.'); return; }
    legajosVistos[k] = true;
    try {
      const r = liquidarEmpleado_(e, ctx);
      // Sin ningún importe (por ejemplo, el socio en el SAC): no lleva recibo.
      if (!r.lineas.length) { sinImporte.push(e.nombre || e.legajo); return; }
      r.lineas.forEach(function (l) { if (l.clave) usados[l.clave] = true; });
      recibos.push(r);
    } catch (err) {
      errores.push(quien + ': ' + err.message);
    }
  });

  const conceptosUsados = conceptos.filter(function (c) { return usados[c.clave]; })
    .map(function (c) { return { clave: c.clave, codigo: c.codigo, descripcion: c.descripcion, tipo: c.tipo }; });
  if (recibos.some(function (r) { return r.totales.redondeo; })) {
    conceptosUsados.push({ clave: '9999', codigo: '9999', descripcion: 'REDONDEO', tipo: 'NOREM' });
  }

  return {
    errores: errores,
    recibos: recibos,
    sinImporte: sinImporte,
    tipo: tipoLiq,
    conceptosUsados: conceptosUsados,
    periodo: periodo,
    empresa: E,
    nombreArchivo: limpiarNombreArchivo_('Recibos ' + (E.razonSocial || '') + ' - ' + periodo) + '.pdf',
  };
}

function liquidarEmpleado_(e, ctx) {
  const vars = Object.assign({}, ctx.params);
  const horas = e.horas > 0 ? e.horas : vars.JORNADA;
  const esc = ctx.escalas[normalizarNombre_(e.categoria)];
  if (!esc && !e.sueldoPactado) {
    throw new Error('la categoría "' + e.categoria + '" no está en la hoja Escalas (y no tiene sueldo pactado).');
  }
  vars.HORAS = horas;
  vars.BASICO = esc && esc.basico ? esc.basico : 0;
  vars.BASICO_JORNADA = vars.BASICO * horas / vars.JORNADA;
  vars.VALOR_DIA = vars.BASICO_JORNADA / vars.DIAS_MES;
  vars.SUELDO_PACTADO = e.sueldoPactado || 0;
  // Lo que figura en el casillero REM. ASIGNADA: el básico prorrateado (o el sueldo pactado si no tiene escala).
  // Si la hoja Escalas tiene una columna "Rem. asignada jornada completa" con valor, se usa esa.
  const remAsignada = esc && esc.remAsignada ? esc.remAsignada * horas / vars.JORNADA
    : (esc && esc.basico ? vars.BASICO_JORNADA : (e.sueldoPactado || 0));
  vars.REM_ASIGNADA = remAsignada;

  const desde = e.reconocida || e.ingreso;
  const anios = desde ? aniosCumplidos_(desde, ctx.finPeriodo) : 0;
  let pctAntig = 0;
  ctx.antig.forEach(function (a) { if (anios >= a.desde) pctAntig = a.pct; });
  vars.ANIOS = anios;
  vars.ANTIGUEDAD = pctAntig;

  // Ingreso dentro del mes liquidado: días que no corresponden (mes de 30 días).
  // Ej.: ingreso el 13 → 12 días antes del ingreso → cobra 18.
  const fp = ctx.finPeriodo;
  vars.DIAS_ANTES_INGRESO = 0;
  if (e.ingreso) {
    const iv = e.ingreso.y * 12 + e.ingreso.m;
    const pv = fp.y * 12 + fp.m;
    if (iv > pv) throw new Error('la fecha de ingreso (' + formatoFecha_(e.ingreso) + ') es posterior al mes que se liquida.');
    // En el "mes completo" que se usa para el SAC no se descuentan los días antes del ingreso.
    if (iv === pv && !ctx.teorico) vars.DIAS_ANTES_INGRESO = Math.min(e.ingreso.d - 1, vars.DIAS_MES);
  }

  // SAC: días corridos trabajados en el semestre (desde el ingreso si entró en el semestre).
  vars.SAC = ctx.tipo === 'SAC' ? 1 : 0;
  vars.MES = fp.m;
  vars.ANIO = fp.y;
  const sem = ctx.semestre;
  vars.DIAS_SEMESTRE = diasEntre_(sem.inicio, sem.fin) + 1;
  const desdeSac = e.ingreso && diasEntre_(sem.inicio, e.ingreso) > 0 ? e.ingreso : sem.inicio;
  vars.DIAS_SAC = Math.max(0, diasEntre_(desdeSac, sem.fin) + 1);

  // Modalidad de contratación: el número del principio ("710 - RÉGIMEN DE ...") queda en MODALIDAD.
  // RIFL = 1 si es la modalidad 710 (Régimen de Incentivo para la Formalización Laboral, Ley 27.802).
  const modalidad = String(e.modalidad || '');
  const codMod = modalidad.match(/^\s*(\d+)/);
  vars.MODALIDAD = codMod ? Number(codMod[1]) : 0;
  const modNorm = normalizarNombre_(modalidad);
  vars.RIFL = vars.MODALIDAD === 710 || modNorm.indexOf('FORMALIZACION_LABORAL') >= 0 || modNorm.indexOf('27_802') >= 0 ? 1 : 0;

  // Las columnas que se agreguen a Empleados pisan estos valores (por ejemplo, una columna RIFL).
  Object.keys(e.vars || {}).forEach(function (k) { vars[k] = e.vars[k]; });

  // En el "mes completo" teórico del SAC no se usan las novedades.
  const nov = ctx.teorico ? null : ctx.novedades.porLegajo[claveCodigo_(e.legajo)];
  ctx.novedades.columnas.forEach(function (c) { vars[c] = nov ? (nov.vars[c] || 0) : 0; });

  // Remunerativo de un mes completo, con la escala actual y sin novedades (para el SAC).
  let remMensual = null;
  function remuneracionMensual() {
    if (remMensual === null) {
      const m = ctx.conceptosMensual;
      remMensual = liquidarEmpleado_(e, Object.assign({}, ctx, {
        tipo: 'MENSUAL', conceptos: m.lista, claves: m.claves, teorico: true })).totales.rem;
    }
    return remMensual;
  }

  const grupo = e.grupo;
  const memo = {};
  const enCurso = {};
  const totales = {};
  const totalEnCurso = {};

  function aplica(c) {
    return !c.aplica.length || c.aplica.indexOf(grupo) >= 0;
  }

  function evaluar(ast) {
    return evaluarFormula_(ast, { variable: variable, concepto: concepto });
  }

  function calcular(c) {
    if (memo[c.clave]) return memo[c.clave];
    if (enCurso[c.clave]) throw new Error('el concepto ' + c.codigo + ' se usa a sí mismo (referencia circular).');
    enCurso[c.clave] = true;
    let r = { monto: 0, cantidad: null, porcentaje: null, base: null, aplica: false };
    if (aplica(c)) {
      try {
        const cant = c.cantidad ? evaluar(c.cantidad) : null;
        const pct = c.porcentaje ? evaluar(c.porcentaje) : null;
        const base = c.base ? evaluar(c.base) : null;
        const monto = (base === null ? 1 : base) * (cant === null ? 1 : cant) * (pct === null ? 1 : pct);
        r = { monto: r2_(monto), cantidad: cant, porcentaje: pct, base: base, aplica: true };
      } catch (err) {
        if (!err.conConcepto) {
          err.message = 'concepto ' + c.codigo + ' (' + c.descripcion + '): ' + err.message;
          err.conConcepto = true;
        }
        throw err;
      }
    }
    delete enCurso[c.clave];
    memo[c.clave] = r;
    return r;
  }

  function concepto(codigo) {
    const c = ctx.porCodigo[claveCodigo_(codigo)];
    if (!c) throw new Error('no existe el concepto [' + codigo + '].');
    if (!ctx.claves[c.clave]) return 0; // es de la otra liquidación (Mensual o SAC)
    return calcular(c).monto;
  }

  function suma(tipo) {
    if (totales[tipo] !== undefined) return totales[tipo];
    if (totalEnCurso[tipo]) throw new Error('hay una referencia circular con los totales (REM, DESCUENTOS, etc.).');
    totalEnCurso[tipo] = true;
    let s = 0;
    ctx.conceptos.forEach(function (c) { if (c.tipo === tipo) s += calcular(c).monto; });
    delete totalEnCurso[tipo];
    totales[tipo] = r2_(s);
    return totales[tipo];
  }

  function redondeo() {
    if (totales.REDONDEO !== undefined) return totales.REDONDEO;
    if (!ctx.redondear) return (totales.REDONDEO = 0);
    const neto = r2_(suma('REM') + suma('NOREM') - suma('DESC'));
    return (totales.REDONDEO = r2_(Math.ceil(neto - 0.000001) - neto));
  }

  function variable(nombre) {
    switch (nombre) {
      case 'REM': case 'REMUNERATIVO': return suma('REM');
      case 'NO_REM': case 'NO_REMUNERATIVO': return r2_(suma('NOREM') + redondeo());
      case 'DESCUENTOS': return suma('DESC');
      case 'BRUTO': return r2_(suma('REM') + suma('NOREM') + redondeo());
      case 'NETO': return r2_(suma('REM') + suma('NOREM') + redondeo() - suma('DESC'));
      case 'REM_MENSUAL': return remuneracionMensual();
      case 'MEJOR_REMUNERACION': return vars.MEJOR_REMUNERACION > 0 ? vars.MEJOR_REMUNERACION : remuneracionMensual();
    }
    if (Object.prototype.hasOwnProperty.call(vars, nombre)) return vars[nombre];
    throw new Error('no conozco "' + nombre + '". Fijate que esté en Parámetros, en una columna de Novedades o en la hoja Ayuda.');
  }

  // Calcula todo
  const lineas = [];
  ctx.conceptos.forEach(function (c) {
    const r = calcular(c);
    if (!r.aplica || r.monto === 0) return;
    const conCant = r.cantidad !== null;
    const conPct = r.porcentaje !== null;
    let unidad = '';
    if (c.mostrar) {
      if (conCant) unidad = formatoCantidad_(Math.abs(r.cantidad)) + c.unidad;
      else if (conPct) unidad = formatoPorcentaje_(r.porcentaje);
    }
    lineas.push({
      clave: c.clave, codigo: c.codigo, descripcion: c.descripcion, tipo: c.tipo, rubro: c.rubro,
      subtitulo: c.subtitulo, unidad: unidad,
      base: c.mostrar && (conCant || conPct) && r.base !== null ? r2_(r.base) : null,
      monto: r.monto,
    });
  });

  const rem = suma('REM');
  const noRemSin = suma('NOREM');
  const desc = suma('DESC');
  const contrib = suma('CONTRIB');
  const red = redondeo();
  if (red) {
    lineas.push({ clave: '9999', codigo: '9999', descripcion: 'REDONDEO', tipo: 'NOREM', rubro: '', subtitulo: '', unidad: '', base: null, monto: red });
  }
  const noRem = r2_(noRemSin + red);
  const bruto = r2_(rem + noRem);
  const neto = r2_(bruto - desc);
  const costo = r2_(bruto + contrib);

  // Composición del costo
  const comp = {};
  RUBROS.forEach(function (rb) { comp[rb.clave] = { empleador: 0, trabajador: 0 }; });
  lineas.forEach(function (l) {
    if (l.tipo === 'DESC') comp[l.rubro].trabajador = r2_(comp[l.rubro].trabajador + l.monto);
    if (l.tipo === 'CONTRIB') comp[l.rubro].empleador = r2_(comp[l.rubro].empleador + l.monto);
  });

  return {
    empleado: {
      legajo: e.legajo, nombre: e.nombre, cuil: e.cuil,
      ingreso: formatoFecha_(e.ingreso), reconocida: formatoFecha_(e.reconocida),
      antiguedad: anios + (anios === 1 ? ' Año' : ' Años'),
      calificacion: esc && esc.calificacion ? esc.calificacion : e.categoria,
      categoria: e.categoria, seccion: e.seccion, modalidad: e.modalidad, obraSocial: e.obraSocial,
      remAsignada: r2_(remAsignada),
    },
    observaciones: nov ? nov.observaciones : '',
    lineas: lineas,
    totales: { rem: rem, noRem: noRem, redondeo: red, desc: desc, contrib: contrib, bruto: bruto, neto: neto, costo: costo },
    composicion: comp,
  };
}

/** Días entre dos fechas {y, m, d} (hasta − desde). */
function diasEntre_(desde, hasta) {
  return Math.round((Date.UTC(hasta.y, hasta.m - 1, hasta.d) - Date.UTC(desde.y, desde.m - 1, desde.d)) / 86400000);
}

function aniosCumplidos_(desde, hasta) {
  let a = hasta.y - desde.y;
  if (hasta.m < desde.m || (hasta.m === desde.m && hasta.d < desde.d)) a--;
  return Math.max(a, 0);
}

// ═════════════════════════════════════════════════════════════════════════
// Fórmulas de los conceptos
// ═════════════════════════════════════════════════════════════════════════
//
// Números (con coma o punto decimal), porcentajes (10% o 10,77%), variables
// (VALOR_DIA, REM, FERIADOS_TRABAJADOS...), conceptos entre corchetes
// ([2010]), + - * / ( ), comparaciones (< > <= >= = <>) y las funciones
// SI(condición; si_sí; si_no), MIN(...), MAX(...), REDONDEAR(x; decimales),
// ABS(x). Los argumentos se separan con punto y coma.

const FUNCIONES_ = {
  SI: function (a) { if (a.length !== 3) throw new Error('SI lleva tres partes: SI(condición; si sí; si no).'); return null; },
  MIN: function (a) { return Math.min.apply(null, a); },
  MAX: function (a) { return Math.max.apply(null, a); },
  ABS: function (a) { return Math.abs(a[0]); },
  REDONDEAR: function (a) { const f = Math.pow(10, a.length > 1 ? a[1] : 0); return Math.round(a[0] * f + (a[0] >= 0 ? 1e-7 : -1e-7)) / f; },
};

function compilarFormula_(texto) {
  const s = String(texto).trim().replace(/^=/, '');
  const toks = tokenizar_(s);
  let i = 0;
  const ver = function () { return toks[i]; };
  const es = function (t, v) { const k = toks[i]; return k && k.t === t && (v === undefined || k.v === v); };
  const comer = function (t, v) {
    if (!es(t, v)) throw new Error('la fórmula "' + s + '" está mal escrita' + (toks[i] ? ' cerca de "' + toks[i].v + '"' : ' (está incompleta)') + '.');
    return toks[i++];
  };

  function expr() { return comparacion(); }
  function comparacion() {
    let a = suma();
    while (es('op') && ['<', '>', '<=', '>=', '=', '<>'].indexOf(ver().v) >= 0) {
      const op = toks[i++].v;
      a = { k: 'bin', op: op, a: a, b: suma() };
    }
    return a;
  }
  function suma() {
    let a = termino();
    while (es('op', '+') || es('op', '-')) {
      const op = toks[i++].v;
      a = { k: 'bin', op: op, a: a, b: termino() };
    }
    return a;
  }
  function termino() {
    let a = unario();
    while (es('op', '*') || es('op', '/')) {
      const op = toks[i++].v;
      a = { k: 'bin', op: op, a: a, b: unario() };
    }
    return a;
  }
  function unario() {
    if (es('op', '-')) { i++; return { k: 'neg', a: unario() }; }
    if (es('op', '+')) { i++; return unario(); }
    let a = primario();
    while (es('op', '%')) { i++; a = { k: 'pct', a: a }; }
    return a;
  }
  function primario() {
    const t = ver();
    if (!t) throw new Error('la fórmula "' + s + '" está incompleta.');
    if (t.t === 'num') { i++; return { k: 'num', v: t.v }; }
    if (t.t === 'ref') { i++; return { k: 'ref', v: t.v }; }
    if (t.t === 'id') {
      i++;
      if (es('op', '(')) {
        if (!FUNCIONES_[t.v]) throw new Error('no conozco la función ' + t.v + '. Se puede usar SI, MIN, MAX, REDONDEAR y ABS.');
        i++;
        const args = [];
        if (!es('op', ')')) {
          args.push(expr());
          while (es('op', ';')) { i++; args.push(expr()); }
        }
        comer('op', ')');
        if (t.v === 'SI') FUNCIONES_.SI(args);
        return { k: 'fn', f: t.v, args: args };
      }
      return { k: 'var', v: t.v };
    }
    if (t.t === 'op' && t.v === '(') { i++; const a = expr(); comer('op', ')'); return a; }
    throw new Error('la fórmula "' + s + '" está mal escrita cerca de "' + t.v + '".');
  }

  if (!toks.length) return null;
  const ast = expr();
  if (i < toks.length) throw new Error('la fórmula "' + s + '" está mal escrita cerca de "' + toks[i].v + '".');
  return ast;
}

function tokenizar_(s) {
  const toks = [];
  let i = 0;
  const dig = /[0-9]/;
  const letra = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ_]/;
  const letraNum = /[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ_]/;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (dig.test(ch) || ((ch === ',' || ch === '.') && dig.test(s[i + 1] || ''))) {
      let j = i;
      while (j < s.length && dig.test(s[j])) j++;
      if ((s[j] === ',' || s[j] === '.') && dig.test(s[j + 1] || '')) {
        j++;
        while (j < s.length && dig.test(s[j])) j++;
      }
      toks.push({ t: 'num', v: parseFloat(s.slice(i, j).replace(',', '.')) });
      i = j;
      continue;
    }
    if (ch === '[') {
      const j = s.indexOf(']', i);
      if (j < 0) throw new Error('en "' + s + '" falta cerrar el corchete ].');
      toks.push({ t: 'ref', v: s.slice(i + 1, j).trim() });
      i = j + 1;
      continue;
    }
    if (letra.test(ch)) {
      let j = i;
      while (j < s.length && letraNum.test(s[j])) j++;
      toks.push({ t: 'id', v: normalizarNombre_(s.slice(i, j)) });
      i = j;
      continue;
    }
    const dos = s.slice(i, i + 2);
    if (dos === '<=' || dos === '>=' || dos === '<>') { toks.push({ t: 'op', v: dos }); i += 2; continue; }
    if ('+-*/();<>=%'.indexOf(ch) >= 0) { toks.push({ t: 'op', v: ch }); i++; continue; }
    throw new Error('en la fórmula "' + s + '" hay un carácter que no entiendo: "' + ch + '".');
  }
  return toks;
}

function evaluarFormula_(n, ctx) {
  switch (n.k) {
    case 'num': return n.v;
    case 'var': return ctx.variable(n.v);
    case 'ref': return ctx.concepto(n.v);
    case 'neg': return -evaluarFormula_(n.a, ctx);
    case 'pct': return evaluarFormula_(n.a, ctx) / 100;
    case 'fn': {
      if (n.f === 'SI') {
        return evaluarFormula_(n.args[0], ctx) ? evaluarFormula_(n.args[1], ctx) : evaluarFormula_(n.args[2], ctx);
      }
      return FUNCIONES_[n.f](n.args.map(function (a) { return evaluarFormula_(a, ctx); }));
    }
    case 'bin': {
      const a = evaluarFormula_(n.a, ctx);
      const b = evaluarFormula_(n.b, ctx);
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/':
          if (b === 0) throw new Error('hay una división por cero (¿faltan las horas semanales o algún valor?).');
          return a / b;
        case '<': return a < b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '=': return Math.abs(a - b) < 1e-9 ? 1 : 0;
        case '<>': return Math.abs(a - b) >= 1e-9 ? 1 : 0;
      }
    }
  }
  throw new Error('fórmula inválida.');
}

// ═════════════════════════════════════════════════════════════════════════
// Utilidades
// ═════════════════════════════════════════════════════════════════════════

function normalizarNombre_(s) {
  return String(s === null || s === undefined ? '' : s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().trim()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Clave para comparar códigos y legajos: sin espacios ni ceros adelante. */
function claveCodigo_(v) {
  return String(v === null || v === undefined ? '' : v).trim().toUpperCase().replace(/^0+(?=\w)/, '');
}

function textoCelda_(v, esPorcentaje) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number') {
    // Un número en la columna Porcentaje que la planilla ya tomó como % (0,1 = 10%)
    return esPorcentaje ? String(v * 100) + '%' : String(v);
  }
  return String(v).trim();
}

function numeroCelda_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  let s = String(v).replace(/\$/g, '').replace(/\s/g, '');
  if (!s) return null;
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s);
}

function porcentajeCelda_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  if (s.indexOf('%') >= 0) return numeroCelda_(s.replace('%', '')) / 100;
  return numeroCelda_(s);
}

function esSi_(v, porDefecto) {
  if (v === true) return true;
  if (v === false) return false;
  const n = normalizarNombre_(v);
  if (!n) return porDefecto;
  if (n === 'SI' || n === 'S' || n === 'X' || n === 'VERDADERO' || n === 'TRUE') return true;
  if (n === 'NO' || n === 'N' || n === 'FALSO' || n === 'FALSE') return false;
  return porDefecto;
}

function parsearFecha_(s) {
  const m = String(s).trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (!m) return null;
  let y = +m[3];
  if (y < 100) y += 2000;
  return { d: +m[1], m: +m[2], y: y };
}

function formatoFecha_(f) {
  if (!f) return '';
  return ('0' + f.d).slice(-2) + '/' + ('0' + f.m).slice(-2) + '/' + f.y;
}

function r2_(x) {
  const s = x < 0 ? -1 : 1;
  return s * Math.round(Math.abs(x) * 100 + 1e-6) / 100;
}

function miles_(n, dec) {
  dec = dec === undefined ? 2 : dec;
  const neg = n < 0;
  const fijo = Math.abs(r2_(n)).toFixed(dec);
  const partes = fijo.split('.');
  const ent = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + ent + (dec ? ',' + partes[1] : '');
}

function plata_(n) {
  return '$ ' + miles_(n, 2);
}

function formatoCantidad_(n) {
  return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : miles_(n, 2);
}

function formatoPorcentaje_(p) {
  const v = r2_(p * 100);
  return (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : miles_(v, 2)) + '%';
}

function limpiarNombreArchivo_(s) {
  return String(s).replace(/[\\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const UNIDADES_ = ['', 'Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve', 'Diez',
  'Once', 'Doce', 'Trece', 'Catorce', 'Quince', 'Dieciséis', 'Diecisiete', 'Dieciocho', 'Diecinueve',
  'Veinte', 'Veintiuno', 'Veintidós', 'Veintitrés', 'Veinticuatro', 'Veinticinco', 'Veintiséis',
  'Veintisiete', 'Veintiocho', 'Veintinueve'];
const DECENAS_ = ['', '', '', 'Treinta', 'Cuarenta', 'Cincuenta', 'Sesenta', 'Setenta', 'Ochenta', 'Noventa'];
const CENTENAS_ = ['', 'Ciento', 'Doscientos', 'Trescientos', 'Cuatrocientos', 'Quinientos', 'Seiscientos',
  'Setecientos', 'Ochocientos', 'Novecientos'];

function menorMil_(n) {
  if (n === 100) return 'Cien';
  const c = Math.floor(n / 100);
  const r = n % 100;
  let t = '';
  if (r) t = r < 30 ? UNIDADES_[r] : DECENAS_[Math.floor(r / 10)] + (r % 10 ? ' y ' + UNIDADES_[r % 10] : '');
  return [CENTENAS_[c], t].filter(Boolean).join(' ');
}

function apocopar_(s) {
  return s.replace(/Veintiuno$/, 'Veintiún').replace(/Uno$/, 'Un');
}

function letrasEntero_(n) {
  if (n === 0) return 'Cero';
  const millones = Math.floor(n / 1000000);
  const miles = Math.floor((n % 1000000) / 1000);
  const resto = n % 1000;
  const partes = [];
  if (millones) partes.push(millones === 1 ? 'Un Millón' : apocopar_(letrasEntero_(millones)) + ' Millones');
  if (miles) partes.push(miles === 1 ? 'Mil' : apocopar_(menorMil_(miles)) + ' Mil');
  if (resto) partes.push(menorMil_(resto));
  return partes.join(' ');
}

function numeroALetras_(n) {
  const abs = Math.abs(r2_(n));
  const entero = Math.floor(abs + 1e-9);
  const cent = Math.round((abs - entero) * 100);
  let t = 'Son Pesos ' + letrasEntero_(entero);
  if (cent > 0) t += ' con ' + ('0' + cent).slice(-2) + '/100';
  return t;
}

function esc_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ═════════════════════════════════════════════════════════════════════════
// Hoja Liquidación
// ═════════════════════════════════════════════════════════════════════════

function escribirLiquidacion_(res) {
  const ss = libro_();
  const sh = ss.getSheetByName(HOJA.LIQ) || ss.insertSheet(HOJA.LIQ);
  sh.clear();
  const tablas = tablaLiquidacion_(res);
  const filas = tablas.filas;
  const ancho = tablas.encabezado.length;
  sh.getRange(1, 1, 1, ancho).setValues([tablas.encabezado])
    .setFontWeight('bold').setBackground('#d9d9d9').setWrap(true).setVerticalAlignment('middle');
  if (filas.length) {
    sh.getRange(2, 1, filas.length, ancho).setValues(filas);
    sh.getRange(2, 3, filas.length, ancho - 2).setNumberFormat('#,##0.00');
    sh.getRange(filas.length + 1, 1, 1, ancho).setFontWeight('bold').setBackground('#f2f2f2');
  }
  sh.setFrozenRows(1);
  sh.setFrozenColumns(2);
  sh.setColumnWidth(2, 220);
  sh.setRowHeight(1, 48);
  sh.getRange(filas.length + 3, 1).setValue('Período: ' + res.periodo + ' — calculado el ' +
    Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'dd/MM/yyyy HH:mm'));
}

function tablaLiquidacion_(res) {
  const cols = res.conceptosUsados;
  const encabezado = ['Legajo', 'Apellido y nombre']
    .concat(cols.map(function (c) { return c.codigo + ' ' + c.descripcion; }))
    .concat(['Remunerativo', 'No remunerativo', 'Descuentos', 'Neto', 'Contribuciones', 'Costo total']);
  const filas = res.recibos.map(function (r) {
    const porClave = {};
    r.lineas.forEach(function (l) { porClave[l.clave] = l.monto; });
    const t = r.totales;
    return [r.empleado.legajo, r.empleado.nombre]
      .concat(cols.map(function (c) { return porClave[c.clave] || 0; }))
      .concat([t.rem, t.noRem, t.desc, t.neto, t.contrib, t.costo]);
  });
  const total = ['', 'TOTAL'];
  for (let c = 2; c < encabezado.length; c++) {
    let s = 0;
    filas.forEach(function (f) { s += f[c]; });
    total.push(r2_(s));
  }
  if (filas.length) filas.push(total);
  return { encabezado: encabezado, filas: filas };
}

// ═════════════════════════════════════════════════════════════════════════
// Recibo (HTML que el diálogo convierte en PDF)
// ═════════════════════════════════════════════════════════════════════════

function htmlRecibos_(res) {
  const paginas = res.recibos.map(function (r) { return reciboHtml_(r, res); }).join('\n');
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><base target="_blank">' +
    '<style>' + CSS_RECIBO_ + CSS_DIALOGO_ + '</style></head><body>' +
    '<div class="barra-sup"><span id="estado">Preparando los recibos…</span>' +
    '<span class="botones"><a id="abrir" class="btn" style="display:none" target="_blank">Abrir el PDF</a>' +
    '<button id="descargar" class="btn sec" style="display:none">Descargar</button></span></div>' +
    '<div id="paginas">' + paginas + '</div>' +
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>' +
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>' +
    '<script>var NOMBRE_PDF = ' + JSON.stringify(res.nombreArchivo).replace(/</g, '\\u003c') + ';' +
    JS_DIALOGO_ + '</script></body></html>';
}

function filaConcepto_(l) {
  return '<tr><td class="c"><span class="cod">' + esc_(l.codigo) + '</span>' + esc_(l.descripcion) + '</td>' +
    '<td class="n">' + esc_(l.unidad) + '</td>' +
    '<td class="n">' + (l.base === null ? '' : plata_(l.base)) + '</td>' +
    '<td class="n">' + plata_(l.monto) + '</td></tr>';
}

function filaTitulo_(t, clase) {
  return '<tr class="' + (clase || 'sub') + '"><td class="t">' + esc_(t) + '</td><td></td><td></td><td></td></tr>';
}

function filasConSubtitulos_(lineas) {
  return lineas.map(function (l) {
    return (l.subtitulo ? filaTitulo_(l.subtitulo) : '') + filaConcepto_(l);
  }).join('');
}

const COLS_CONCEPTO_ = '<colgroup><col style="width:44%"><col style="width:14%"><col style="width:15%"><col style="width:27%"></colgroup>' +
  '<tr class="h"><td>CONCEPTO</td><td>UNIDAD</td><td>BASE</td><td>MONTO</td></tr>';

function reciboHtml_(r, res) {
  const E = res.empresa;
  const e = r.empleado;
  const t = r.totales;
  const porTipo = function (tipo) { return r.lineas.filter(function (l) { return l.tipo === tipo; }); };
  const contrib = porTipo('CONTRIB');
  const rem = porTipo('REM');
  const noRem = porTipo('NOREM');
  const desc = porTipo('DESC');

  const fila = function (celdas, clase) {
    return '<tr class="' + clase + '">' + celdas.map(function (c) { return '<td>' + esc_(c) + '</td>'; }).join('') + '</tr>';
  };
  const tablaDatos = function (anchos, titulos, valores) {
    return '<table class="datos"><colgroup>' + anchos.map(function (a) { return '<col style="width:' + a + '%">'; }).join('') +
      '</colgroup>' + fila(titulos, 'l') + fila(valores, 'v') + '</table>';
  };

  let h = '<div class="pagina">';
  h += '<div class="empresa"><div class="rs">' + esc_(E.razonSocial) + '</div><div>C.U.I.T.: ' + esc_(E.cuit) +
    '</div><div>' + esc_(E.domicilio) + '</div></div>';
  h += tablaDatos([4, 6, 6, 41, 9, 11, 12, 11],
    ['Q', 'MES', 'AÑO', 'APELLIDO Y NOMBRE', 'N° LEGAJO', 'REM. ASIGNADA', 'SUELDO BRUTO', 'C.U.I.L.'],
    ['', E.mes, E.anio, e.nombre, e.legajo, miles_(e.remAsignada), miles_(t.bruto), e.cuil]);
  h += tablaDatos([11, 12, 9, 29, 12, 15, 12],
    ['FECHA INGRESO', 'FECHA RECONOCIDA', 'ANTIGÜEDAD', 'CALIFICACIÓN PROFESIONAL', 'F. PAGO APORTES', 'PERIODO', 'BANCO'],
    [e.ingreso, e.reconocida, e.antiguedad, e.calificacion, formatoFecha_(E.depFecha), E.depPeriodo, E.depBanco]);
  h += tablaDatos([30, 30, 40], ['CATEGORÍA LABORAL', 'SECCIÓN', 'MODALIDAD DE CONTRATACIÓN'],
    [e.categoria, e.seccion, e.modalidad]);
  h += tablaDatos([30, 30, 40], ['OBRA SOCIAL', 'LUGAR Y FECHA DE PAGO', 'PERÍODO DE PAGO'],
    [e.obraSocial, [E.lugarPago, formatoFecha_(E.fechaPago)].filter(Boolean).join(', '), res.periodo]);

  h += barra_('COSTO TOTAL EMPLEADOR', plata_(t.costo));
  h += '<table class="conc contrib">' + COLS_CONCEPTO_ + filasConSubtitulos_(contrib) + '</table>';
  h += barra_('SUB TOTAL CONTRIBUCIONES EMPLEADOR', plata_(t.contrib));
  h += barra_('SUELDO BRUTO', plata_(t.bruto));

  let hab = '';
  if (rem.length) hab += filaTitulo_('REMUNERATIVO', 'sec') + filasConSubtitulos_(rem);
  if (noRem.length) hab += filaTitulo_('NO REMUNERATIVO', 'sec') + filasConSubtitulos_(noRem);
  if (desc.length) hab += filaTitulo_('DESCUENTOS', 'sec') + filasConSubtitulos_(desc);
  h += '<div class="haberes"><table class="conc">' + COLS_CONCEPTO_ + hab +
    '<tr class="relleno"><td></td><td></td><td></td><td></td></tr></table></div>';

  h += '<table class="compo"><tr><td class="b">COMPOSICIÓN SALARIAL:</td>' +
    '<td><b>Remunerativo:</b> ' + plata_(t.rem) + '</td>' +
    '<td><b>No Remunerativo:</b> ' + plata_(t.noRem) + '</td>' +
    '<td><b>Descuentos:</b> ' + plata_(t.desc) + '</td></tr></table>';
  h += '<div class="barra neto"><span class="t">SUELDO NETO</span><span class="m">' + plata_(t.neto) + '</span></div>';
  h += '<div class="letras">IMPORTE EN LETRAS: ' + esc_(numeroALetras_(t.neto)) + '</div>';

  h += detalleCosto_(r);

  const obs = [E.observaciones, r.observaciones].filter(Boolean).join('\n');
  h += '<table class="firmas"><colgroup><col style="width:33%"><col style="width:34%"><col style="width:33%"></colgroup><tr>' +
    '<td class="obs"><div class="b">OBSERVACIONES</div><div class="obs-t">' + esc_(obs).replace(/\n/g, '<br>') + '</div></td>' +
    '<td class="firma"><div class="linea"></div><div class="pie-firma">FIRMA DEL EMPLEADO</div>' +
    '<div class="recibi">Recibí el importe neto de esta liquidación en pago de mi remuneración correspondiente al ' +
    'período indicado de la misma conforme a la ley vigente</div></td>' +
    '<td class="firma"><div class="linea"></div><div class="pie-firma">FIRMA DEL EMPLEADOR</div><div class="recibi"></div></td>' +
    '</tr></table>';
  h += '</div>';
  return h;
}

function barra_(titulo, monto) {
  return '<div class="barra"><span class="t">' + esc_(titulo) + '</span><span class="m">' + esc_(monto) + '</span></div>';
}

function detalleCosto_(r) {
  const comp = r.composicion;
  const t = r.totales;
  const rub = {};
  RUBROS.forEach(function (x) { rub[x.clave] = x; });
  const grupo = function (clave) {
    const x = rub[clave];
    const c = comp[clave];
    let s = '<div class="grupo"><div class="gt"><span>' + esc_(x.titulo) + '</span><b>' + plata_(c.empleador + c.trabajador) + '</b></div>' +
      '<div class="gl"><span>Empleador</span><span>' + plata_(c.empleador) + '</span></div>';
    if (x.trabajador) s += '<div class="gl"><span>Trabajador</span><span>' + plata_(c.trabajador) + '</span></div>';
    return s + '</div>';
  };
  const columnas = [['SINDICAL', 'SEGURIDAD_SOCIAL', 'OBRA_SOCIAL'], ['INSSJP', 'ART', 'SVCO'], ['CAMARAS', 'OTROS', 'FAL']];
  let izq = '<div class="det-tit">Detalle de la composición salarial</div><div class="det-cols">';
  columnas.forEach(function (col) { izq += '<div class="det-col">' + col.map(grupo).join('') + '</div>'; });
  izq += '</div><div class="nota">Nota: Seguridad social del empleador incluye SIPA, Fondo Nacional de Empleo y Asignaciones Familiares</div>';

  const porciones = [{ nombre: 'Sueldo Neto', valor: t.neto, color: '#4f81bd' }];
  ['SEGURIDAD_SOCIAL', 'OBRA_SOCIAL', 'INSSJP', 'SINDICAL', 'ART', 'SVCO', 'CAMARAS', 'OTROS', 'FAL'].forEach(function (k) {
    porciones.push({ nombre: rub[k].leyenda, valor: r2_(comp[k].empleador + comp[k].trabajador), color: rub[k].color });
  });
  let ley = '';
  porciones.forEach(function (p) {
    const pct = t.costo > 0 && p.valor > 0 ? ' ' + miles_(p.valor / t.costo * 100, 2) + '%' : '';
    ley += '<div class="li"><i style="background:' + p.color + '"></i>' + esc_(p.nombre) + pct + '</div>';
  });
  const datos = porciones.filter(function (p) { return p.valor > 0; })
    .map(function (p) { return { v: p.valor, c: p.color }; });
  const der = '<div class="det-tit">Costo total empleador</div><div class="torta-caja"><div class="leyenda">' + ley + '</div>' +
    '<canvas class="torta" width="300" height="300" data-torta="' + esc_(JSON.stringify(datos)) + '"></canvas></div>';

  return '<table class="detalle"><colgroup><col style="width:62%"><col style="width:38%"></colgroup><tr>' +
    '<td>' + izq + '</td><td>' + der + '</td></tr></table>';
}

const CSS_RECIBO_ = [
  '*{box-sizing:border-box}',
  '.pagina{width:794px;height:1123px;padding:20px 18px;margin:0 auto 14px;background:#fff;color:#000;',
  'font-family:Arial,Helvetica,sans-serif;font-size:9px;line-height:1.25;display:flex;flex-direction:column}',
  '.pagina table{border-collapse:collapse;width:100%;table-layout:fixed}',
  '.empresa{border:1px solid #000;border-bottom:none;padding:3px 5px;font-size:9.5px}',
  '.empresa div{padding:2px 0}.empresa .rs{font-weight:bold}',
  '.datos td{border:1px solid #000;text-align:center;padding:1px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.datos tr.l td{background:#d9d9d9;font-size:8px}',
  '.datos tr.v td{font-size:10px;height:15px}',
  '.barra{display:flex;align-items:center;background:#d9d9d9;border:1px solid #000;border-top:none;font-weight:bold;font-size:10px;padding:3px 5px}',
  '.barra .t{flex:1;text-align:center;padding-left:22%}.barra .m{min-width:22%;text-align:right}',
  '.barra.neto{background:#c8c8c8;font-size:13px;padding:4px 5px}',
  '.conc{border:1px solid #000;border-top:none}',
  '.conc td{border-left:1px solid #000;border-right:1px solid #000;padding:0 4px;height:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.conc tr.h td{background:#d9d9d9;border-bottom:1px solid #000;text-align:center;font-size:9.5px;height:13px}',
  '.conc td.n{text-align:right}',
  '.conc .cod{display:inline-block;width:30px}',
  '.conc tr.sub td.t,.conc tr.sec td.t{text-align:center}',
  '.conc tr.sec td{background:#eeeeee}',
  '.haberes{flex:1;display:flex;min-height:0}',
  '.haberes table{height:100%}',
  '.haberes tr.relleno td{height:auto}',
  '.compo{border:1px solid #000;border-top:none;background:#d9d9d9}',
  '.compo td{padding:4px 5px;font-size:9.5px;text-align:center}.compo td.b{font-weight:bold;text-align:left}',
  '.letras{padding:4px 5px 10px;font-size:9.5px}',
  '.detalle{border:1px solid #000}',
  '.detalle>tbody>tr>td,.detalle>tr>td{vertical-align:top;padding:6px 6px 4px;border-right:1px solid #000}',
  '.det-tit{text-align:center;font-weight:bold;font-size:9.5px;margin-bottom:10px}',
  '.det-cols{display:flex;gap:10px}.det-col{flex:1}',
  '.grupo{margin-bottom:9px;font-size:7.5px}',
  '.grupo .gt{display:flex;justify-content:space-between;align-items:flex-start;font-size:8px;font-weight:bold;gap:4px}.grupo .gt b{white-space:nowrap}',
  '.grupo .gl{display:flex;justify-content:space-between;padding-left:2px}',
  '.nota{font-size:7.5px;margin-top:2px}',
  '.torta-caja{display:flex;align-items:center;gap:6px}',
  '.leyenda{flex:1;font-size:8px}.leyenda .li{margin:2px 0;white-space:nowrap}',
  '.leyenda i{display:inline-block;width:7px;height:7px;margin-right:5px;vertical-align:-1px}',
  'canvas.torta{width:118px;height:118px;margin-right:6px}',
  '.firmas{border:1px solid #000;border-top:none;margin-top:8px;border-top:1px solid #000}',
  '.firmas td{border-right:1px solid #000;vertical-align:top;height:118px;padding:3px 5px}',
  '.firmas .b{font-weight:bold;font-size:9.5px}.obs-t{font-size:10px;padding:2px 8px}',
  '.firma{text-align:center;position:relative}',
  '.firma .linea{border-top:1px solid #000;margin:62px 22px 4px}',
  '.pie-firma{font-size:6.5px}',
  '.recibi{font-size:7px;margin:9px 14px 0}',
].join('');

const CSS_DIALOGO_ = [
  'body{margin:0;background:#e6e6e6;font-family:Arial,Helvetica,sans-serif}',
  '.barra-sup{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #ccc;padding:10px 14px;',
  'display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px}',
  '#paginas{padding:14px 0}',
  '.btn{background:#1a73e8;color:#fff;border:0;border-radius:4px;padding:8px 14px;font-size:14px;cursor:pointer;text-decoration:none;margin-left:6px}',
  '.btn.sec{background:#fff;color:#1a73e8;border:1px solid #1a73e8}',
  '.err{color:#c5221f}',
].join('');

const JS_DIALOGO_ = [
  'function estado(t, clase){var e=document.getElementById("estado");e.textContent=t;e.className=clase||"";}',
  'function dibujarTortas(){',
  '  document.querySelectorAll("canvas.torta").forEach(function(cv){',
  '    var datos=JSON.parse(cv.getAttribute("data-torta")||"[]");var tot=0;datos.forEach(function(d){tot+=d.v;});',
  '    var g=cv.getContext("2d");var cx=cv.width/2,cy=cv.height/2,rad=cv.width/2-6;var a=-Math.PI/2;',
  '    g.fillStyle="#fff";g.fillRect(0,0,cv.width,cv.height);',
  '    if(!tot)return;',
  '    datos.forEach(function(d){var b=a+d.v/tot*2*Math.PI;g.beginPath();g.moveTo(cx,cy);g.arc(cx,cy,rad,a,b);g.closePath();',
  '      g.fillStyle=d.c;g.fill();g.strokeStyle="#fff";g.lineWidth=2;g.stroke();a=b;});',
  '  });',
  '}',
  'async function armarPdf(){',
  '  if(!window.jspdf||!window.html2canvas){estado("No se pudieron cargar las herramientas para armar el PDF. Revisá la conexión a internet y volvé a intentar.","err");return;}',
  '  var pdf=new window.jspdf.jsPDF({unit:"mm",format:"a4",compress:true});',
  '  var pags=document.querySelectorAll(".pagina");',
  '  for(var i=0;i<pags.length;i++){',
  '    estado("Armando el recibo "+(i+1)+" de "+pags.length+"…");',
  '    var cv=await html2canvas(pags[i],{scale:2,backgroundColor:"#ffffff",logging:false});',
  '    if(i)pdf.addPage();',
  '    pdf.addImage(cv.toDataURL("image/jpeg",0.8),"JPEG",0,0,210,297,undefined,"FAST");',
  '  }',
  '  window.PDF_LISTO=pdf;',
  '  var bd=document.getElementById("descargar");bd.style.display="";bd.onclick=function(){pdf.save(NOMBRE_PDF);};',
  '  return pdf.output("datauristring").split(",")[1];',
  '}',
  'async function iniciar(){',
  '  dibujarTortas();',
  '  try{',
  '    if(document.fonts&&document.fonts.ready)await document.fonts.ready;',
  '    var b64=await armarPdf();if(!b64)return;',
  '    if(!(window.google&&google.script&&google.script.run)){estado("PDF listo (vista de prueba).");return;}',
  '    estado("Guardando el PDF en tu Drive…");',
  '    google.script.run.withSuccessHandler(function(r){',
  '      estado("Listo: "+NOMBRE_PDF+" quedó en la carpeta “"+r.carpeta+"” de tu Drive.");',
  '      var a=document.getElementById("abrir");a.href=r.url;a.style.display="";',
  '    }).withFailureHandler(function(e){',
  '      estado("No se pudo guardar en Drive ("+(e&&e.message||e)+"). Podés descargarlo con el botón.","err");',
  '    }).guardarPdf(b64,NOMBRE_PDF);',
  '  }catch(e){estado("No se pudo armar el PDF: "+(e&&e.message||e),"err");}',
  '}',
  'window.addEventListener("load",iniciar);',
].join('\n');

// ═════════════════════════════════════════════════════════════════════════
// Preparar planilla (crea las hojas que falten, con ejemplos)
// ═════════════════════════════════════════════════════════════════════════

function prepararPlanilla() {
  const ss = libro_();
  const creadas = [];
  const hoy = new Date();
  const mes = hoy.getMonth() + 1;
  const anio = hoy.getFullYear();
  const mesAnt = mes === 1 ? 12 : mes - 1;
  const anioAnt = mes === 1 ? anio - 1 : anio;

  crearHoja_(ss, HOJA.EMPRESA, ['Campo', 'Valor'], [
    ['Razón social', 'EMPRESA DE EJEMPLO S.A.S.'],
    ['CUIT', '30-00000000-0'],
    ['Domicilio', 'CALLE DE EJEMPLO 123 - CÓRDOBA'],
    ['Lugar de pago', 'CÓRDOBA'],
    ['Mes a liquidar', mes],
    ['Año', anio],
    ['Tipo de liquidación', 'Mensual'],
    ['Fecha de pago', new Date(anio, mes, 4)],
    ['Último depósito: fecha', new Date(anio, mes - 1, 12)],
    ['Último depósito: período', MESES[mesAnt - 1] + ' ' + anioAnt],
    ['Último depósito: banco', 'BANCO MACRO'],
    ['Observaciones', 'SE ENTREGARON VALES DE ALIMENTOS SEGÚN CCT 389/04'],
    ['Redondear neto al peso', 'SI'],
    ['Carpeta de Drive', 'Recibos de sueldo'],
  ], function (sh) {
    sh.setColumnWidth(1, 200);
    sh.setColumnWidth(2, 380);
    sh.getRange('B9:B10').setNumberFormat('dd/mm/yyyy');
    sh.getRange('B11').setNumberFormat('@');
    validacion_(sh.getRange('B8'), ['Mensual', 'SAC']);
    validacion_(sh.getRange('B14'), ['SI', 'NO']);
    sh.getRange('A8').setNote(NOTA_TIPO_LIQ_);
  }, creadas);

  crearHoja_(ss, HOJA.PARAM, ['Nombre', 'Valor', 'Para qué sirve'], [
    ['JORNADA', 48, 'Horas semanales de la jornada completa. Con las horas de cada empleado se prorratean el básico, la detracción y la obra social.'],
    ['DIAS_MES', 30, 'Días del mes para sacar el valor día.'],
    ['DETRACCION', 7003.68, 'Detracción de la base de contribuciones (art. 22 Ley 27.541) para jornada completa.'],
    ['ART_FIJO', 2010, 'Suma fija mensual de la ART por empleado.'],
    ['SCVO', 424.62, 'Seguro de vida colectivo obligatorio por empleado.'],
  ], function (sh) {
    sh.setColumnWidth(1, 140);
    sh.setColumnWidth(3, 620);
    sh.getRange('B2:B').setNumberFormat('#,##0.00');
  }, creadas);

  crearHoja_(ss, HOJA.ESCALAS, ['Categoría laboral', 'Calificación profesional', 'Básico jornada completa'], [
    ['CAT3-CE2-ZINT', 'CATEGORÍA 3', 1240704],
    ['CAT5-CE2-ZINT', 'CATEGORÍA 5', 1343264],
    ['CAT6-CE2-ZINT', 'CATEGORÍA 6', 1444562],
  ], function (sh) {
    sh.setColumnWidths(1, 3, 190);
    sh.getRange('C2:C').setNumberFormat('#,##0.00');
    sh.getRange('A1').setNote('Valores mensuales de jornada completa (48 hs). Son de ejemplo: actualizalos con la escala vigente.');
  }, creadas);

  crearHoja_(ss, HOJA.ANTIG, ['Desde años', 'Porcentaje'], [
    [1, 0.01], [3, 0.02], [5, 0.04], [7, 0.05], [9, 0.06], [11, 0.07], [13, 0.08], [15, 0.10], [17, 0.12], [19, 0.14],
  ], function (sh) {
    sh.getRange('B2:B').setNumberFormat('0.00%');
    sh.getRange('A1').setNote('Años cumplidos al último día del mes liquidado (desde la fecha reconocida, o la de ingreso si no hay).');
  }, creadas);

  crearHoja_(ss, HOJA.EMPLEADOS, ['Legajo', 'Apellido y nombre', 'CUIL', 'Fecha de ingreso', 'Fecha reconocida',
    'Categoría laboral', 'Sección', 'Modalidad de contratación', 'Horas semanales', 'Obra social', 'Grupo', 'Sueldo pactado', 'Activo'], [
    [1, 'EMPLEADO DE EJEMPLO UNO', '20-00000000-1', new Date(2022, 2, 1), '', 'CAT3-CE2-ZINT', 'SALÓN',
      'A tiempo parcial: Indeterminado /permanente', 24, 'OSUTHGRA', 'CONVENIO', '', 'SI'],
    [2, 'EMPLEADA DE EJEMPLO DOS', '27-00000000-2', new Date(2019, 10, 21), '', 'CAT6-CE2-ZINT', 'COCINA',
      'A tiempo parcial: Indeterminado /permanente', 24, 'OSUTHGRA', 'CONVENIO', '', 'SI'],
  ], function (sh) {
    sh.setColumnWidth(2, 240);
    sh.setColumnWidth(8, 260);
    sh.getRange('D2:E').setNumberFormat('dd/mm/yyyy');
    sh.getRange('L2:L').setNumberFormat('#,##0.00');
    validacion_(sh.getRange('M2:M'), ['SI', 'NO']);
    sh.getRange('H1').setNote('Si empieza con el código de la modalidad (ej. "710 - RÉGIMEN DE INCENTIVO PARA LA FORMALIZACIÓN ' +
      'LABORAL - LEY 27.802"), las fórmulas lo usan: MODALIDAD = 710 y RIFL = 1 (contribuciones 5010 a 5040 reducidas).');
    sh.getRange('K1').setNote('CONVENIO para los del CCT. Otro grupo (por ejemplo SOCIO) para los que se liquidan distinto: ' +
      'en Conceptos, la columna "Aplica a" dice a qué grupos corresponde cada concepto.');
    sh.getRange('L1').setNote('Solo para quienes no cobran por escala (por ejemplo, el socio administrador).');
  }, creadas);

  crearHoja_(ss, HOJA.CONCEPTOS, ['Código', 'Descripción', 'Tipo', 'Aplica a', 'Cantidad', 'Porcentaje', 'Base',
    'Unidad', 'Mostrar unidad y base', 'Rubro del costo', 'Activo', 'Liquidación'], conceptosEjemplo_().map(function (f) {
    return f.concat([liquidacionPorDefecto_(f[0], f[2])]);
  }), function (sh) {
    sh.setColumnWidth(2, 300);
    sh.setColumnWidth(5, 260);
    sh.setColumnWidth(6, 200);
    sh.setColumnWidth(7, 320);
    validacion_(sh.getRange('C2:C'), TIPOS);
    validacion_(sh.getRange('I2:I'), ['SI', 'NO']);
    validacion_(sh.getRange('J2:J'), RUBROS.map(function (x) { return x.nombre; }));
    validacion_(sh.getRange('K2:K'), ['SI', 'NO']);
    validacion_(sh.getRange('L2:L'), LIQUIDACIONES);
    sh.getRange('A1').setNote('Las fórmulas se explican en la hoja Ayuda.');
    sh.getRange('L1').setNote(NOTA_LIQUIDACION_);
  }, creadas, [1, 5, 6, 7]);

  crearHoja_(ss, HOJA.NOVEDADES, ['Legajo', 'Apellido y nombre', 'Feriados trabajados', 'Días de licencia', 'Ausencias',
    'Pierde presentismo', 'Vacaciones a descontar', 'Días ART', 'Valor día ART', 'Mejor remuneración', 'Observaciones'], [
    [1, 'EMPLEADO DE EJEMPLO UNO', 2, '', '', '', '', '', '', '', ''],
    [2, 'EMPLEADA DE EJEMPLO DOS', '', '', '', '', '', '', '', '', ''],
  ], function (sh) {
    sh.setColumnWidth(2, 240);
    sh.setColumnWidth(11, 300);
    sh.getRange('J2:J').setNumberFormat('#,##0.00');
    sh.getRange('J1').setNote(NOTA_MEJOR_REM_);
    sh.setFrozenColumns(2);
    validacion_(sh.getRange('F2:F'), ['SI', 'NO']);
    sh.getRange('A1').setNote('Cada columna (menos legajo, nombre y observaciones) es una variable para las fórmulas: ' +
      'el título en mayúsculas, sin tildes y con _ en vez de espacios. Ej.: "Feriados trabajados" → FERIADOS_TRABAJADOS. ' +
      'Podés agregar columnas nuevas.');
  }, creadas);

  crearHoja_(ss, HOJA.LIQ, ['Usá Recibos → Calcular liquidación'], [], null, creadas);
  crearAyuda_(ss, creadas);

  const vacia = ss.getSheets().filter(function (s) {
    return ['Hoja 1', 'Hoja1', 'Sheet1'].indexOf(s.getName()) >= 0 && s.getLastRow() === 0;
  });
  if (vacia.length && ss.getSheets().length > 1) ss.deleteSheet(vacia[0]);

  const ui = SpreadsheetApp.getUi();
  ui.alert('Preparar planilla', creadas.length
    ? 'Creé estas hojas con datos de ejemplo: ' + creadas.join(', ') + '.\n\nCargá los datos de la empresa, la escala y los empleados, y reemplazá los ejemplos.'
    : 'Ya estaban todas las hojas. No toqué nada.', ui.ButtonSet.OK);
}

function crearHoja_(ss, nombre, encabezado, filas, formato, creadas, columnasTexto) {
  if (ss.getSheetByName(nombre)) return;
  const sh = ss.insertSheet(nombre);
  if (columnasTexto) {
    columnasTexto.forEach(function (c) { sh.getRange(1, c, 1000, 1).setNumberFormat('@'); });
  }
  sh.getRange(1, 1, 1, encabezado.length).setValues([encabezado])
    .setFontWeight('bold').setBackground('#d9d9d9').setWrap(true).setVerticalAlignment('middle');
  if (filas.length) sh.getRange(2, 1, filas.length, encabezado.length).setValues(filas);
  sh.setFrozenRows(1);
  if (formato) formato(sh);
  creadas.push(nombre);
}

function validacion_(rango, valores) {
  rango.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(valores, true).setAllowInvalid(false).build());
}

function conceptosEjemplo_() {
  const SUELDO = '[2010] + [2008]';
  const SIPA = SIPA_NUEVA_;
  // Adicional de obra social por jornada parcial (contribución): lo que correspondería sobre la jornada completa
  // menos lo ya calculado. Así lo calcula el sistema que usaba la empresa (da igual al centavo).
  const difOs = function (pct, codigo) { return 'REDONDEAR(REM * JORNADA / HORAS * ' + pct + '; 2) - [' + codigo + ']'; };
  // Código, Descripción, Tipo, Aplica a, Cantidad, Porcentaje, Base, Unidad, Mostrar, Rubro, Activo
  return [
    ['2010', 'SUELDO', 'Remunerativo', 'CONVENIO', 'DIAS_MES - DIAS_ANTES_INGRESO - DIAS_DE_LICENCIA - DIAS_ART - AUSENCIAS', '', 'VALOR_DIA', 'D', 'SI', '', 'SI'],
    ['2008', 'LICENCIA POR NACIMIENTO', 'Remunerativo', 'CONVENIO', 'DIAS_DE_LICENCIA', '', 'VALOR_DIA', 'D', 'SI', '', 'SI'],
    ['2020', 'ANTIGUEDAD', 'Remunerativo', 'CONVENIO', '', 'ANTIGUEDAD', SUELDO, '', 'SI', '', 'SI'],
    ['2050', 'PRESENTISMO', 'Remunerativo', 'CONVENIO', '', 'SI(PIERDE_PRESENTISMO; 0; 10%)', SUELDO, '', 'SI', '', 'SI'],
    ['2060', 'ADICIONAL POR COMPLEMENTO', 'Remunerativo', 'CONVENIO', '', '12%', SUELDO, '', 'SI', '', 'SI'],
    ['2073', 'FERIADO TRABAJADO', 'Remunerativo', 'CONVENIO', 'FERIADOS_TRABAJADOS', '', '([2010] + [2008] + [2020] + [2050] + [2060]) / 25', 'D', 'SI', '', 'SI'],
    ['2322', 'PRESTACION DINERARIA LEY 24557 - EMPLEADOR', 'Remunerativo', 'CONVENIO', 'DIAS_ART', '', 'VALOR_DIA_ART', '', 'SI', '', 'SI'],
    ['2451', 'DESCUENTO POR VACACIONES', 'Remunerativo', 'CONVENIO', '-VACACIONES_A_DESCONTAR', '', '([2010] + [2050] + [2060]) / 30', '', 'SI', '', 'SI'],
    ['0601', 'SUELDO', 'Remunerativo', 'SOCIO', '', '', 'SUELDO_PACTADO', '', 'NO', '', 'SI'],
  ].concat(conceptosSac_(), [
    ['4010', 'JUBILACION', 'Descuento', 'CONVENIO', '', '11%', 'REM', '', 'SI', 'Seguridad social', 'SI'],
    ['4020', 'LEY 19032', 'Descuento', 'CONVENIO', '', '3%', 'REM', '', 'SI', 'INSSJP', 'SI'],
    ['4050', 'OBRA SOCIAL', 'Descuento', 'CONVENIO', '', '3%', 'REM', '', 'SI', 'Obra social', 'SI'],
    ['4180', 'OBRA SOCIAL - DIFERENCIAL JORNADA PARCIAL', 'Descuento', 'CONVENIO', '', '3%', 'REM * (JORNADA / HORAS - 1)', '', 'NO', 'Obra social', 'SI'],
    ['4266', 'SEGURO DE VIDA', 'Descuento', 'CONVENIO', '', '1%', 'REM', '', 'SI', 'Costo sindical', 'SI'],
    ['4326', 'CUOTA SINDICAL UTHGRA', 'Descuento', 'CONVENIO', '', '2,5%', 'REM', '', 'SI', 'Costo sindical', 'SI'],
    ['5010', 'CONTRIBUCION JUBILACION', 'Contribución', 'CONVENIO', '', 'SI(RIFL; 1,31%; 9,27%)', SIPA, '', 'SI', 'Seguridad social', 'SI'],
    ['5020', 'CONTRIBUCION LEY 19032', 'Contribución', 'CONVENIO', '', 'SI(RIFL; 3%; 1,37%)', SIPA, '', 'SI', 'INSSJP', 'SI'],
    ['5030', 'CONTRIB ASIGN FAMILIARES', 'Contribución', 'CONVENIO', '', 'SI(RIFL; 0,57%; 4,05%)', SIPA, '', 'SI', 'Seguridad social', 'SI'],
    ['5040', 'CONTRIBUCION FONDO DE EMPLEO', 'Contribución', 'CONVENIO', '', 'SI(RIFL; 0,12%; 0,81%)', SIPA, '', 'SI', 'Seguridad social', 'SI'],
    ['5050', 'CONTRIBUCION OBRA SOCIAL', 'Contribución', 'CONVENIO', '', '5,10%', 'REM', '', 'SI', 'Obra social', 'SI'],
    concepto5070_(),
    ['5150', 'CONTRIBUCION ANSSAL', 'Contribución', 'CONVENIO', '', '0,90%', 'REM', '', 'SI', 'Seguridad social', 'SI'],
    ['5170', 'CONTRIBUCION ADICIONAL OS 1/2 JORNADA', 'Contribución', 'CONVENIO', '', '', difOs('5,10%', '5050'), '', 'NO', 'Obra social', 'SI'],
    ['5175', 'CONTRIBUCION ADICIONAL ANSSAL 1/2 JORNADA', 'Contribución', 'CONVENIO', '', '', difOs('0,90%', '5150'), '', 'NO', 'Seguridad social', 'SI'],
    ['5250', 'CONTRIBUCION PORCENTUAL ART', 'Contribución', 'TODOS', '', '3,63%', 'REM', '', 'SI', 'ART', 'SI'],
    ['5350', 'CONTRIBUCION SUMA FIJA ART', 'Contribución', 'TODOS', '', '', 'ART_FIJO', '', 'NO', 'ART', 'SI'],
    ['5400', 'CONTRIB SEGURO DE VIDA OBLIG', 'Contribución', 'TODOS', '', '', 'SCVO', '', 'NO', 'SVCO', 'SI'],
    ['', 'COSTO DERIVADO DE CCT', 'Subtítulo', '', '', '', '', '', '', '', 'SI'],
    ['5445', 'CONTRIBUCION UTHGRA FEHGRA', 'Contribución', 'CONVENIO', '', '2%', 'REM', '', 'SI', 'Costo sindical', 'SI'],
    ['5446', 'CONTRIBUCION UTHGRA SEGURO DE VIDA Y SEPELIO', 'Contribución', 'CONVENIO', '', '1%', 'REM', '', 'SI', 'Costo sindical', 'SI'],
  ]);
}

// Base de contribuciones SIPA. En el SAC la detracción va al 50%.
const SIPA_VIEJA_ = 'MAX(REM - DETRACCION * HORAS / JORNADA; 0)';
const SIPA_NUEVA_ = 'MAX(REM - DETRACCION * HORAS / JORNADA * SI(SAC; 50%; 1); 0)';

// SAC: la mitad de la mejor remuneración; proporcional por días si no trabajó todo el semestre.
function conceptosSac_() {
  return [
    ['2520', 'SAC {SEMESTRE} SEMESTRE', 'Remunerativo', 'CONVENIO', '', '',
      'SI(DIAS_SAC >= DIAS_SEMESTRE; MEJOR_REMUNERACION / 2; 0)', '', 'NO', '', 'SI'],
    ['2525', 'SAC {SEMESTRE} SEMESTRE PROP', 'Remunerativo', 'CONVENIO', 'SI(DIAS_SAC < DIAS_SEMESTRE; DIAS_SAC; 0)', '',
      'MEJOR_REMUNERACION / 2 / DIAS_SEMESTRE', 'D', 'SI', '', 'SI'],
  ];
}

// Fondo de Asistencia Laboral (2,5%): sale de las contribuciones SIPA, que bajaron de 18% a 15,5%.
function concepto5070_() {
  return ['5070', 'CONTRIBUCION FAL', 'Contribución', 'CONVENIO', '', '2,5%', SIPA_NUEVA_, '', 'SI', 'Fondo de Asistencia Laboral', 'SI'];
}

// En qué liquidación va cada concepto de ejemplo: los haberes y las sumas fijas, solo en la mensual;
// el SAC, solo en el SAC; los aportes y contribuciones, en las dos.
function liquidacionPorDefecto_(codigo, tipo) {
  const c = claveCodigo_(codigo);
  if (c === '2520' || c === '2525') return 'SAC';
  if (c === '5350' || c === '5400') return 'Mensual';
  const t = tipoConcepto_(tipo);
  if (t === 'SUB') return '';
  if (t === 'REM' || t === 'NOREM') return 'Mensual';
  return 'Todas';
}

const NOTA_TIPO_LIQ_ = 'Mensual: el sueldo del mes. SAC: el aguinaldo (con el mes 6 es la 1ra cuota y con el 12 la 2da). ' +
  'Cada concepto dice en qué liquidación va en la columna Liquidación de la hoja Conceptos.';
const NOTA_LIQUIDACION_ = 'Mensual, SAC o Todas (vacío = Todas). Dice si el concepto va en el recibo de sueldo, ' +
  'en el del aguinaldo o en los dos.';
const NOTA_MEJOR_REM_ = 'Solo para el SAC, y solo si querés poner a mano la mejor remuneración del semestre. ' +
  'Vacío = el remunerativo de un mes completo con la escala del mes que se liquida.';

/**
 * Menú "Actualizar planilla (SAC y FAL)": adapta una planilla armada con una versión anterior.
 * Agrega lo que falta y cambia los porcentajes de 5010 a 5040. No toca Empleados, Novedades ni Escalas.
 */
function actualizarPlanilla() {
  const ss = libro_();
  const ui = SpreadsheetApp.getUi();
  const shCon = ss.getSheetByName(HOJA.CONCEPTOS);
  const shEmp = ss.getSheetByName(HOJA.EMPRESA);
  if (!shCon || !shEmp) {
    ui.alert('Actualizar planilla', 'Faltan las hojas Empresa o Conceptos. Usá primero Recibos → Preparar planilla.', ui.ButtonSet.OK);
    return;
  }
  const r = ui.alert('Actualizar planilla',
    'Voy a hacer estos cambios para el SAC y el FAL:\n\n' +
    '• Empresa: agrego la fila "Tipo de liquidación" (Mensual o SAC).\n' +
    '• Conceptos: agrego la columna "Liquidación", los conceptos 2520 y 2525 (SAC) y el 5070 (FAL 2,5%).\n' +
    '• Conceptos: cambio los porcentajes de 5010 (10,77% → 9,27%), 5020 (1,59% → 1,37%), 5030 (4,70% → 4,05%) ' +
    'y 5040 (0,94% → 0,81%), y en la base de esas contribuciones la detracción pasa a ir al 50% en el SAC.\n' +
    '• Rehago la hoja Ayuda.\n\n' +
    'No toco Empleados, Novedades, Escalas ni Parámetros. Si algo ya está, no lo repito.\n\n¿Sigo?',
    ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;

  const hechos = [];
  const avisos = [];

  // 1. Empresa: Tipo de liquidación, después de Año
  const empVals = shEmp.getDataRange().getValues();
  const campos = empVals.map(function (f) { return normalizarNombre_(f[0]); });
  if (campos.indexOf('TIPO_DE_LIQUIDACION') < 0) {
    let fila = campos.indexOf('ANO') + 1;
    if (fila < 1) fila = empVals.length;
    shEmp.insertRowAfter(fila);
    shEmp.getRange(fila + 1, 1, 1, 2).setValues([['Tipo de liquidación', 'Mensual']]);
    validacion_(shEmp.getRange(fila + 1, 2), ['Mensual', 'SAC']);
    shEmp.getRange(fila + 1, 1).setNote(NOTA_TIPO_LIQ_);
    hechos.push('Empresa: agregué "Tipo de liquidación" (fila ' + (fila + 1) + '), con Mensual.');
  }

  // 2. Conceptos
  const tabla = function () {
    const v = shCon.getDataRange().getValues();
    const h = v[0].map(normalizarNombre_);
    const col = function (n) { return h.indexOf(n); };
    return { v: v, h: h, col: col };
  };
  let t = tabla();
  const faltan = ['CODIGO', 'TIPO', 'PORCENTAJE', 'BASE'].filter(function (n) { return t.col(n) < 0; });
  if (faltan.length) {
    ui.alert('Actualizar planilla', 'En Conceptos no encuentro las columnas: ' + faltan.join(', ') + '. No cambié los conceptos.', ui.ButtonSet.OK);
    return;
  }

  // 2a. Columna Liquidación
  if (t.col('LIQUIDACION') < 0) {
    const c = t.h.length + 1;
    shCon.getRange(1, c).setValue('Liquidación').setFontWeight('bold').setBackground('#d9d9d9').setWrap(true).setVerticalAlignment('middle');
    shCon.getRange(1, c).setNote(NOTA_LIQUIDACION_);
    if (t.v.length > 1) {
      shCon.getRange(2, c, t.v.length - 1, 1).setValues(t.v.slice(1).map(function (f) {
        return [f.every(function (x) { return x === '' || x === null; }) ? '' : liquidacionPorDefecto_(f[t.col('CODIGO')], f[t.col('TIPO')])];
      }));
    }
    hechos.push('Conceptos: agregué la columna "Liquidación" (los haberes en Mensual, los aportes y contribuciones en Todas, ' +
      'la ART fija y el seguro de vida en Mensual).');
    t = tabla();
  }

  // Arma una fila en el orden de las columnas de la hoja
  const filaHoja = function (datos) {
    const k = ['CODIGO', 'DESCRIPCION', 'TIPO', 'APLICA_A', 'CANTIDAD', 'PORCENTAJE', 'BASE', 'UNIDAD',
      'MOSTRAR_UNIDAD_Y_BASE', 'RUBRO_DEL_COSTO', 'ACTIVO'];
    const o = {};
    k.forEach(function (n, i) { o[n] = datos[i]; });
    o.LIQUIDACION = liquidacionPorDefecto_(datos[0], datos[2]);
    return t.h.map(function (n) { return o[n] !== undefined ? o[n] : ''; });
  };
  const filaDe = function (codigo) {
    for (let i = 1; i < t.v.length; i++) if (claveCodigo_(t.v[i][t.col('CODIGO')]) === codigo) return i + 1;
    return 0;
  };
  const insertarDespues = function (fila, datos) {
    const tx = [t.col('CODIGO'), t.col('CANTIDAD'), t.col('PORCENTAJE'), t.col('BASE')];
    // Si abajo hay una fila vacía (por ejemplo, de un intento anterior que se cortó), se usa esa.
    const abajo = t.v[fila];
    const vacia = abajo && abajo.every(function (x) { return x === '' || x === null; });
    if (!vacia) shCon.insertRowAfter(fila);
    tx.forEach(function (c) { if (c >= 0) shCon.getRange(fila + 1, c + 1).setNumberFormat('@'); });
    shCon.getRange(fila + 1, 1, 1, t.h.length).setValues([filaHoja(datos)]);
    t = tabla();
  };

  // Listas desplegables al día ANTES de agregar filas: una fila nueva copia la lista de la de arriba,
  // y con la lista vieja no se podría escribir el rubro "Fondo de Asistencia Laboral".
  const listas = function () {
    const ultima = Math.max(shCon.getLastRow(), 2);
    if (t.col('LIQUIDACION') >= 0) validacion_(shCon.getRange(2, t.col('LIQUIDACION') + 1, ultima - 1, 1), LIQUIDACIONES);
    if (t.col('RUBRO_DEL_COSTO') >= 0) {
      validacion_(shCon.getRange(2, t.col('RUBRO_DEL_COSTO') + 1, ultima - 1, 1), RUBROS.map(function (x) { return x.nombre; }));
    }
  };
  listas();

  // 2b. Porcentajes de 5010 a 5040
  const cambios = { '5010': [10.77, 9.27], '5020': [1.59, 1.37], '5030': [4.7, 4.05], '5040': [0.94, 0.81] };
  const pctTexto = function (n) { return String(n).replace('.', ',') + '%'; };
  Object.keys(cambios).forEach(function (cod) {
    const fila = filaDe(cod);
    if (!fila) return;
    const viejo = cambios[cod][0], nuevo = cambios[cod][1];
    const celda = shCon.getRange(fila, t.col('PORCENTAJE') + 1);
    const v = t.v[fila - 1][t.col('PORCENTAJE')];
    if (typeof v === 'number') {
      if (Math.abs(v - viejo / 100) < 1e-9 || Math.abs(v - viejo) < 1e-9) {
        celda.setValue(Math.abs(v - viejo) < 1e-9 ? nuevo : nuevo / 100);
        hechos.push(cod + ': ' + pctTexto(viejo) + ' → ' + pctTexto(nuevo) + '.');
      } else if (!(Math.abs(v - nuevo / 100) < 1e-9 || Math.abs(v - nuevo) < 1e-9)) {
        avisos.push(cod + ': el porcentaje no es el que esperaba (' + v + '). Revisalo a mano: tiene que ser ' + pctTexto(nuevo) + '.');
      }
      return;
    }
    const txt = String(v);
    const variantes = [pctTexto(viejo), String(viejo) + '%', pctTexto(viejo).replace('%', '0%'), String(viejo) + '0%']
      .filter(function (x, i, a) { return a.indexOf(x) === i; });
    // Busca el número viejo sin que sea parte de otro (ej. no tocar 110,77%)
    let nuevoTxt = txt;
    variantes.forEach(function (x) {
      const re = new RegExp('(^|[^0-9.,])' + x.replace(/[.,%]/g, '\\$&') + '(?![0-9])', 'g');
      nuevoTxt = nuevoTxt.replace(re, function (m, pre) { return pre + pctTexto(nuevo); });
    });
    if (nuevoTxt !== txt) {
      celda.setValue(nuevoTxt);
      hechos.push(cod + ': ' + txt + ' → ' + nuevoTxt + '.');
    } else if (txt.replace(/\s/g, '').indexOf(pctTexto(nuevo)) < 0) {
      avisos.push(cod + ': no encontré ' + pctTexto(viejo) + ' en el porcentaje ("' + txt + '"). Revisalo a mano: tiene que ser ' + pctTexto(nuevo) + '.');
    }
  });

  // 2c. Base SIPA: la detracción al 50% en el SAC
  const sinEsp = function (x) { return normalizarFormula_(x); };
  let basesCambiadas = 0;
  for (let i = 1; i < t.v.length; i++) {
    if (sinEsp(t.v[i][t.col('BASE')]) === sinEsp(SIPA_VIEJA_)) {
      shCon.getRange(i + 1, t.col('BASE') + 1).setValue(SIPA_NUEVA_);
      basesCambiadas++;
    }
  }
  if (basesCambiadas) hechos.push('Base de las contribuciones SIPA: la detracción va al 50% en el SAC (' + basesCambiadas + ' conceptos).');
  t = tabla();
  ['5010', '5020', '5030', '5040'].forEach(function (cod) {
    const fila = filaDe(cod);
    if (fila && sinEsp(t.v[fila - 1][t.col('BASE')]) !== sinEsp(SIPA_NUEVA_)) {
      avisos.push(cod + ': la base no es la de siempre, no la cambié. Para el SAC la detracción va al 50%: "' + SIPA_NUEVA_ + '".');
    }
  });

  // 2d. 5070 FAL, después del 5050 (o del 5040)
  if (!filaDe('5070')) {
    const despues = filaDe('5050') || filaDe('5040') || t.v.length;
    insertarDespues(despues, concepto5070_());
    hechos.push('Agregué el 5070 CONTRIBUCION FAL (2,5%), rubro Fondo de Asistencia Laboral.');
  }

  // Si el 5070 quedó sin rubro (un intento anterior que se cortó), se lo pone.
  const f5070 = filaDe('5070');
  if (f5070 && t.col('RUBRO_DEL_COSTO') >= 0 && !String(t.v[f5070 - 1][t.col('RUBRO_DEL_COSTO')]).trim()) {
    shCon.getRange(f5070, t.col('RUBRO_DEL_COSTO') + 1).setValue('Fondo de Asistencia Laboral');
    t = tabla();
  }

  // 2e. 2520 y 2525 (SAC), antes del primer descuento
  const sac = conceptosSac_().filter(function (f) { return !filaDe(f[0]); });
  if (sac.length) {
    let antes = 0;
    for (let i = 1; i < t.v.length && !antes; i++) if (tipoConcepto_(t.v[i][t.col('TIPO')]) === 'DESC') antes = i + 1;
    let fila = (antes || t.v.length + 1) - 1;
    sac.forEach(function (f) { insertarDespues(fila, f); fila++; });
    hechos.push('Agregué ' + sac.map(function (f) { return f[0]; }).join(' y ') + ' (SAC).');
  }

  // 2f. Listas desplegables (también en las filas nuevas)
  listas();

  // 3. Ayuda
  const ayuda = ss.getSheetByName(HOJA.AYUDA);
  if (ayuda) ayuda.clear();
  escribirAyuda_(ayuda || ss.insertSheet(HOJA.AYUDA));
  hechos.push('Rehice la hoja Ayuda.');

  ui.alert('Actualizar planilla', 'Listo.\n\n' + hechos.map(function (x) { return '• ' + x; }).join('\n') +
    (avisos.length ? '\n\nOJO, revisá esto:\n' + avisos.map(function (x) { return '• ' + x; }).join('\n') : '') +
    '\n\nPara el aguinaldo: en Empresa poné Tipo de liquidación = SAC y Mes = 12 (o 6).', ui.ButtonSet.OK);
}

/** Fórmula sin espacios y en mayúsculas, para comparar. */
function normalizarFormula_(x) {
  return String(x === null || x === undefined ? '' : x).replace(/\s/g, '').toUpperCase();
}

function crearAyuda_(ss, creadas) {
  if (ss.getSheetByName(HOJA.AYUDA)) return;
  escribirAyuda_(ss.insertSheet(HOJA.AYUDA));
  creadas.push(HOJA.AYUDA);
}

function escribirAyuda_(sh) {
  // Las líneas que empiezan con # son títulos.
  const L = [
    '# CÓMO SE USA CADA MES',
    '1. En Empresa: cambiá el mes, la fecha de pago y los datos del último depósito de aportes.',
    '2. En Novedades: cargá feriados, licencias, ausencias, etc. Lo que queda vacío vale 0.',
    '3. Recibos → Calcular liquidación, y revisá la hoja Liquidación.',
    '4. Recibos → Generar recibos en PDF. El PDF queda en la carpeta de Drive que dice Empresa.',
    '5. Para el mes siguiente: Recibos → Limpiar novedades.',
    '',
    '# AGUINALDO (SAC)',
    'En Empresa poné Tipo de liquidación = SAC y Mes = 6 (1ra cuota) o 12 (2da cuota). Después, Calcular y Generar como siempre.',
    'Entran los conceptos que en la columna Liquidación dicen SAC o Todas. Los que dicen Mensual quedan afuera (y valen 0 si una fórmula los nombra).',
    'El SAC es la mitad de la mejor remuneración. Si el empleado no trabajó todo el semestre, es proporcional a los días (2525).',
    'Mejor remuneración: el remunerativo de un mes completo con la escala del mes que se liquida, sin novedades.',
    'Si querés poner otra a mano, agregá en Novedades la columna "Mejor remuneración" y cargala (vacío = la calculada).',
    'En el SAC la detracción de la base de contribuciones va al 50%. Vuelta a Mensual para el sueldo del mes.',
    '',
    '# CÓMO SE CALCULA UN CONCEPTO',
    'Monto = Base × Cantidad × Porcentaje (las columnas vacías no se usan). Si el monto da 0, no aparece en el recibo.',
    'La Unidad del recibo muestra la Cantidad (con la letra de la columna Unidad, ej. "D") o, si no hay cantidad, el Porcentaje.',
    'Aplica a: CONVENIO, SOCIO, etc. (grupos de la hoja Empleados, separados por coma). Vacío o TODOS = a todos.',
    'Liquidación: Mensual, SAC o Todas (vacío = Todas).',
    'Tipo Subtítulo: pone un título (como "COSTO DERIVADO DE CCT") arriba del concepto que sigue.',
    'En la Descripción, {SEMESTRE} se cambia por PRIMER o SEGUNDO según el mes.',
    'No empieces las fórmulas con "=": se escriben como texto.',
    '',
    '# QUÉ SE PUEDE ESCRIBIR EN CANTIDAD, PORCENTAJE Y BASE',
    'Números: 30   12,5   10%   10,77%  (sin separador de miles)',
    'Otro concepto, entre corchetes: [2010]  (vale su monto)',
    'Cuentas: + - * / y paréntesis.  Ej.: ([2010] + [2020] + [2050] + [2060]) / 25',
    'Funciones (separar con punto y coma): SI(condición; si sí; si no)   MIN(a; b)   MAX(a; b)   REDONDEAR(x; 2)   ABS(x)',
    'Comparaciones: <  >  <=  >=  =  <>   Ej.: SI(HORAS < JORNADA; 3%; 0)',
    '',
    '# VARIABLES',
    'REM: total remunerativo · NO_REM: total no remunerativo (con redondeo) · DESCUENTOS · BRUTO · NETO',
    'HORAS: horas semanales del empleado · BASICO: básico de jornada completa de su categoría (hoja Escalas)',
    'BASICO_JORNADA: BASICO × HORAS / JORNADA · VALOR_DIA: BASICO_JORNADA / DIAS_MES · SUELDO_PACTADO: de la hoja Empleados',
    'ANTIGUEDAD: porcentaje según la hoja Antigüedad · ANIOS: años cumplidos al fin del mes',
    'DIAS_ANTES_INGRESO: si ingresó en el mes liquidado, los días anteriores al ingreso (ingreso el 13 → 12)',
    'MODALIDAD: el número con que empieza la Modalidad de contratación (ej. 710) · RIFL: 1 si la modalidad es 710 (Ley 27.802), si no 0',
    'MES y ANIO: los de la hoja Empresa · SAC: 1 si se liquida el aguinaldo, 0 si es el sueldo del mes',
    'DIAS_SEMESTRE: días del semestre (181 o 182 el primero, 184 el segundo) · DIAS_SAC: días del semestre desde el ingreso',
    'MEJOR_REMUNERACION: la de Novedades si está cargada; si no, REM_MENSUAL (remunerativo de un mes completo, escala del mes)',
    'Cada columna que agregues a Empleados: SI = 1, NO o vacío = 0, o el número que tenga.',
    'Todos los nombres de la hoja Parámetros (JORNADA, DIAS_MES, DETRACCION, ART_FIJO, SCVO, y los que agregues).',
    'Cada columna de Novedades: el título en mayúsculas, sin tildes y con _ (ej. "Días ART" → DIAS_ART). En Pierde presentismo, SI = 1.',
  ];
  sh.getRange(1, 1, L.length, 1).setValues(L.map(function (x) { return [x.replace(/^# /, '')]; }));
  sh.setColumnWidth(1, 900);
  L.forEach(function (x, i) {
    if (x.charAt(0) === '#') sh.getRange(i + 1, 1).setFontWeight('bold').setBackground('#d9d9d9');
  });
}
