// ============================================================
// DECO IGNA'S - Backend de Apps Script
// ============================================================
// Que hace: convierte esta planilla en la base de datos de la app.
// La app lee todo junto (doGet, action=get_all) y manda los cambios
// en tandas (doPost, action=batch). La primera vez crea solas las
// hojas "Ventas", "Gastos", "Stock", "Productos" y "Config", con las
// listas iniciales y el producto "Mesa de luz".
//
// Este archivo es una copia de respaldo: el que funciona de verdad
// es el que esta pegado dentro de la planilla. La direccion /exec
// NUNCA va en el repositorio (es la llave de los datos).
//
// COMO INSTALARLO (una sola vez):
// 1. Crea una planilla de Google nueva (ej. "Deco Igna's - datos").
// 2. Extensiones > Apps Script. Borra lo que haya en Code.gs y pega
//    este archivo completo. Guarda (icono de disquete).
// 3. Implementar > Nueva implementacion > tipo "Aplicacion web".
//      - Ejecutar como: Yo
//      - Quien tiene acceso: Cualquier usuario
//    Autoriza los permisos que pide Google.
// 4. Copia la URL que termina en /exec y pasasela a Claude por el
//    chat para que arme los links de instalacion (nunca en el repo).
//
// COMO ACTUALIZARLO (sin que cambie el link):
//    Pegar, guardar e Implementar > Gestionar implementaciones >
//    icono de lapiz > Version: "Nueva version" > Implementar.
//    (NO "Nueva implementacion": cambia el link y habria que volver
//    a instalar la app en los dos celulares.)
//
// En la planilla:
//  - Las columnas ID y Rev las usa la app: no las cambies a mano.
//  - Si queres agregar columnas propias (formulas, notas), ponelas a
//    la DERECHA de las que ya estan: la app no las toca.
//  - Las hojas se leen por el titulo de cada columna, asi que no
//    cambies los titulos.
// ============================================================

// Sube cuando cambia la forma de los datos. La app avisa si el
// Apps Script de la planilla quedo viejo.
// 2: Productos suma "Unidades por tanda" (el costo de los componentes es
//    lo gastado en la tanda y el costo por unidad = total / unidades).
const VERSION = 2;

const HOJA_CONFIG = "Config";
const LISTAS = ["familias_produccion", "familias_mes", "proveedores", "canales", "formas_pago"];
const LISTAS_INICIALES = {
  familias_produccion: ["Materia prima", "Mano de obra", "Logística de producción"],
  familias_mes: ["Publicidad", "Logística de entregas", "Comisiones"],
  proveedores: [],
  canales: ["Instagram", "MercadoLibre", "WhatsApp", "Recomendado", "Otro"],
  formas_pago: ["Efectivo", "Transferencia", "Mercado Pago"]
};
const PRODUCTO_INICIAL = {
  id: "mesa-de-luz",
  nombre: "Mesa de luz",
  precio: 0,
  costo: 0,
  componentes: [
    { nombre: "Chapa", monto: 0 },
    { nombre: "Mano de obra", monto: 0 },
    { nombre: "Envío", monto: 0 }
  ],
  rev: "0",
  unidades: 1
};

// Cada tabla: hoja y columnas [titulo en la planilla, campo en la app, clase].
// La clase define como se guarda y se lee: texto, fecha, plata, numero, json.
const TABLAS = {
  venta: {
    hoja: "Ventas",
    cols: [
      ["ID", "id", "texto"],
      ["Fecha", "fecha", "fecha"],
      ["Producto", "producto", "texto"],
      ["Cantidad", "cantidad", "numero"],
      ["Precio unitario", "precio", "plata"],
      ["Total", "total", "plata"],
      ["Costo unitario", "costo", "plata"],
      ["Costo total", "costoTotal", "plata"],
      ["Canal", "canal", "texto"],
      ["Forma de cobro", "formaPago", "texto"],
      ["Cargó", "cargo", "texto"],
      ["Nota", "nota", "texto"],
      ["ProductoID", "productoId", "texto"],
      ["Rev", "rev", "texto"]
    ]
  },
  gasto: {
    hoja: "Gastos",
    cols: [
      ["ID", "id", "texto"],
      ["Fecha", "fecha", "fecha"],
      ["Familia", "familia", "texto"],
      ["Clase", "clase", "texto"],
      ["Proveedor", "proveedor", "texto"],
      ["Monto", "monto", "plata"],
      ["Forma de pago", "formaPago", "texto"],
      ["Gastó", "socio", "texto"],
      ["Cargó", "cargo", "texto"],
      ["Nota", "nota", "texto"],
      ["Rev", "rev", "texto"]
    ]
  },
  stock: {
    hoja: "Stock",
    cols: [
      ["ID", "id", "texto"],
      ["Fecha", "fecha", "fecha"],
      ["Tipo", "clase", "texto"],
      ["Producto", "producto", "texto"],
      ["Cantidad", "cantidad", "numero"],
      ["Motivo", "motivo", "texto"],
      ["Cargó", "cargo", "texto"],
      ["ProductoID", "productoId", "texto"],
      ["Rev", "rev", "texto"]
    ]
  },
  producto: {
    hoja: "Productos",
    cols: [
      ["ID", "id", "texto"],
      ["Nombre", "nombre", "texto"],
      ["Precio de venta", "precio", "plata"],
      ["Costo por unidad", "costo", "plata"],
      ["Componentes", "componentes", "json"],
      ["Rev", "rev", "texto"],
      // Va al final: en una hoja de la version 1 se agrega sola a la derecha.
      ["Unidades por tanda", "unidades", "numero"]
    ]
  }
};

// ---------- utilidades ----------

function salida_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function esFecha_(v) {
  return Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v.getTime());
}

function colLetra_(n) {
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function formatoDe_(clase) {
  if (clase === "fecha") return "dd/mm/yyyy";
  if (clase === "plata") return "#,##0.00";
  if (clase === "numero") return "#,##0";
  return "@";
}

// Fecha como texto AAAA-MM-DD, en la zona horaria de la planilla.
function fechaTexto_(v, tz) {
  if (esFecha_(v)) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
  const s = String(v === null || v === undefined ? "" : v).trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
  return s;
}

// Un texto que empieza con "=" la planilla lo tomaria como formula.
function textoSeguro_(s) {
  return /^=/.test(s) ? "'" + s : s;
}

function textoLeido_(v, tz) {
  if (esFecha_(v)) return fechaTexto_(v, tz);
  const s = String(v === null || v === undefined ? "" : v);
  return /^'=/.test(s) ? s.slice(1) : s;
}

// Si hay que borrar o agregar filas, se asegura de que la hoja tenga lugar
// (la planilla no deja borrar todas las filas que no estan congeladas).
function asegurarFilas_(sh, hasta) {
  const max = sh.getMaxRows();
  if (hasta > max) sh.insertRowsAfter(max, hasta - max);
}

function borrarFilas_(sh, filas) {
  if (!filas.length) return;
  filas.sort(function (a, b) { return b - a; });
  // Siempre tiene que quedar al menos una fila libre debajo del titulo.
  if (sh.getMaxRows() - filas.length < 2) sh.insertRowsAfter(sh.getMaxRows(), 1);
  let i = 0;
  while (i < filas.length) {
    const fin = filas[i];
    let ini = fin;
    while (i + 1 < filas.length && filas[i + 1] === ini - 1) { i++; ini = filas[i]; }
    sh.deleteRows(ini, fin - ini + 1);
    i++;
  }
}

// ---------- tablas (Ventas, Gastos, Stock, Productos) ----------

// Pone los titulos (en negrita) y el formato de cada columna desde la
// columna "desde" en adelante.
function agregarTitulos_(sh, cols, desde) {
  sh.getRange(1, desde, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })]);
  cols.forEach(function (c, k) {
    const l = colLetra_(desde + k);
    sh.getRange(l + ":" + l).setNumberFormat(formatoDe_(c[2]));
  });
  sh.getRange(1, 1, 1, desde + cols.length - 1).setFontWeight("bold").setNumberFormat("@");
  sh.setFrozenRows(1);
}

function abrirTabla_(ctx, tipo) {
  if (ctx.tablas[tipo]) return ctx.tablas[tipo];
  const def = TABLAS[tipo];
  const ss = ctx.ss;
  let sh = ss.getSheetByName(def.hoja);
  if (!sh) {
    sh = ss.insertSheet(def.hoja);
    agregarTitulos_(sh, def.cols, 1);
    // El primer modelo ya viene cargado, con precio y costo en cero.
    if (tipo === "producto") {
      const tmp = { def: def, titulos: def.cols.map(function (c) { return c[0]; }), pos: {} };
      def.cols.forEach(function (c, i) { tmp.pos[c[1]] = i; });
      sh.getRange(2, 1, 1, def.cols.length).setValues([filaDe_(tmp, PRODUCTO_INICIAL, null)]);
    }
  }
  const datos = sh.getDataRange().getValues();
  let titulos = (datos[0] || []).map(function (v) { return String(v).trim(); });
  while (titulos.length && titulos[titulos.length - 1] === "") titulos.pop();
  // Columnas que faltan (hoja de una version anterior): se agregan al final.
  const faltan = def.cols.filter(function (c) { return titulos.indexOf(c[0]) < 0; });
  if (faltan.length) {
    agregarTitulos_(sh, faltan, titulos.length + 1);
    titulos = titulos.concat(faltan.map(function (c) { return c[0]; }));
  }
  const pos = {};
  let minCol = Infinity, maxCol = -1;
  def.cols.forEach(function (c) {
    const i = titulos.indexOf(c[0]);
    pos[c[1]] = i;
    if (i < minCol) minCol = i;
    if (i > maxCol) maxCol = i;
  });
  const t = { sh: sh, def: def, titulos: titulos, pos: pos, minCol: minCol, maxCol: maxCol, filas: [] };
  for (let r = 1; r < datos.length; r++) {
    const valores = datos[r].slice();
    while (valores.length < titulos.length) valores.push("");
    if (String(valores[pos.id]).trim() === "") continue;
    t.filas.push({ fila: r + 1, valores: valores, borrada: false, cambiada: false });
  }
  ctx.tablas[tipo] = t;
  return t;
}

function filaDe_(t, item, base) {
  const fila = base ? base.slice() : t.titulos.map(function () { return ""; });
  while (fila.length < t.titulos.length) fila.push("");
  t.def.cols.forEach(function (c) {
    let v = item[c[1]];
    if (c[2] === "plata" || c[2] === "numero") v = Number(v) || 0;
    else if (c[2] === "json") v = JSON.stringify(Array.isArray(v) ? v : []);
    else v = textoSeguro_(v === null || v === undefined ? "" : String(v));
    fila[t.pos[c[1]]] = v;
  });
  return fila;
}

function itemDe_(t, valores, tz) {
  const it = {};
  t.def.cols.forEach(function (c) {
    const v = valores[t.pos[c[1]]];
    if (c[2] === "fecha") it[c[1]] = fechaTexto_(v, tz);
    else if (c[2] === "plata" || c[2] === "numero") it[c[1]] = Number(v) || 0;
    else if (c[2] === "json") {
      let arr = [];
      try { arr = JSON.parse(String(v || "[]")); } catch (e) { arr = []; }
      it[c[1]] = Array.isArray(arr) ? arr : [];
    } else it[c[1]] = textoLeido_(v, tz);
  });
  return it;
}

function buscarFila_(t, id) {
  for (let i = 0; i < t.filas.length; i++) {
    const f = t.filas[i];
    if (!f.borrada && String(f.valores[t.pos.id]) === String(id)) return f;
  }
  return null;
}

function agregarItem_(t, item) {
  t.filas.push({ fila: null, valores: filaDe_(t, item, null), borrada: false, cambiada: true });
}

function borrarItem_(t, id) {
  t.filas.forEach(function (f) {
    if (!f.borrada && String(f.valores[t.pos.id]) === String(id)) f.borrada = true;
  });
}

// Escribe todo junto: primero lo que cambio en su lugar, despues borra de
// abajo hacia arriba y al final agrega las filas nuevas en un solo bloque.
// Solo se tocan las columnas de la app (las propias de Ignacio no).
function guardarTabla_(t) {
  const sh = t.sh;
  const ancho = t.maxCol - t.minCol + 1;
  t.filas.forEach(function (f) {
    if (f.fila && f.cambiada && !f.borrada) {
      sh.getRange(f.fila, t.minCol + 1, 1, ancho).setValues([f.valores.slice(t.minCol, t.maxCol + 1)]);
      f.cambiada = false;
    }
  });
  borrarFilas_(sh, t.filas.filter(function (f) { return f.fila && f.borrada; }).map(function (f) { return f.fila; }));
  const nuevas = t.filas.filter(function (f) { return !f.fila && !f.borrada; });
  if (nuevas.length) {
    const desde = sh.getLastRow() + 1;
    asegurarFilas_(sh, desde + nuevas.length - 1);
    sh.getRange(desde, t.minCol + 1, nuevas.length, ancho)
      .setValues(nuevas.map(function (f) { return f.valores.slice(t.minCol, t.maxCol + 1); }));
  }
}

function leerTabla_(t, tz) {
  return t.filas.filter(function (f) { return !f.borrada; }).map(function (f) { return itemDe_(t, f.valores, tz); });
}

// ---------- Config (listas editables) ----------

function abrirConfig_(ctx) {
  if (ctx.config) return ctx.config;
  const ss = ctx.ss;
  let sh = ss.getSheetByName(HOJA_CONFIG);
  if (!sh) {
    sh = ss.insertSheet(HOJA_CONFIG);
    sh.getRange("A:B").setNumberFormat("@");
    const filas = [["Lista", "Valor"]];
    LISTAS.forEach(function (lista) {
      LISTAS_INICIALES[lista].forEach(function (valor) { filas.push([lista, valor]); });
    });
    sh.getRange(1, 1, filas.length, 2).setValues(filas);
    sh.getRange(1, 1, 1, 2).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  const datos = sh.getDataRange().getValues();
  const c = { sh: sh, filas: [] };
  for (let r = 1; r < datos.length; r++) {
    c.filas.push({ fila: r + 1, lista: String(datos[r][0]).trim(), valor: String(datos[r][1] === undefined ? "" : datos[r][1]).trim(), borrada: false });
  }
  ctx.config = c;
  return c;
}

function configAgregar_(c, lista, valor) {
  if (LISTAS.indexOf(lista) < 0 || !valor) return;
  const existe = c.filas.some(function (f) { return !f.borrada && f.lista === lista && f.valor === valor; });
  if (!existe) c.filas.push({ fila: null, lista: lista, valor: valor, borrada: false });
}

function configQuitar_(c, lista, valor) {
  c.filas.forEach(function (f) {
    if (!f.borrada && f.lista === lista && f.valor === valor) f.borrada = true;
  });
}

function guardarConfig_(c) {
  const sh = c.sh;
  borrarFilas_(sh, c.filas.filter(function (f) { return f.fila && f.borrada; }).map(function (f) { return f.fila; }));
  const nuevas = c.filas.filter(function (f) { return !f.fila && !f.borrada; });
  if (nuevas.length) {
    const desde = sh.getLastRow() + 1;
    asegurarFilas_(sh, desde + nuevas.length - 1);
    sh.getRange(desde, 1, nuevas.length, 2).setValues(nuevas.map(function (f) { return [f.lista, textoSeguro_(f.valor)]; }));
  }
}

function leerListas_(c) {
  const out = {};
  LISTAS.forEach(function (l) { out[l] = []; });
  c.filas.forEach(function (f) {
    if (f.borrada || !out[f.lista]) return;
    const v = /^'=/.test(f.valor) ? f.valor.slice(1) : f.valor;
    if (v !== "" && out[f.lista].indexOf(v) < 0) out[f.lista].push(v);
  });
  return out;
}

// ---------- lectura y escritura ----------

function nuevoCtx_() {
  return { ss: SpreadsheetApp.getActiveSpreadsheet(), tablas: {}, config: null };
}

function leerTodo_(ctx) {
  const tz = ctx.ss.getSpreadsheetTimeZone();
  return {
    ok: true,
    version: VERSION,
    ventas: leerTabla_(abrirTabla_(ctx, "venta"), tz),
    gastos: leerTabla_(abrirTabla_(ctx, "gasto"), tz),
    stock: leerTabla_(abrirTabla_(ctx, "stock"), tz),
    productos: leerTabla_(abrirTabla_(ctx, "producto"), tz),
    listas: leerListas_(abrirConfig_(ctx))
  };
}

// Aplica una tanda de cambios en orden. Todo se puede repetir sin
// duplicar: "add" no agrega un ID que ya esta, "delete" no falla si ya
// no esta, y "edit" (borrar la version vieja y agregar la nueva con el
// mismo ID) reemplaza la fila en su lugar o la agrega si no esta.
function aplicarOps_(ctx, ops) {
  const tocadas = {};
  let configTocada = false;
  ops.forEach(function (op) {
    if (!op) return;
    if (op.op === "add" || op.op === "edit") {
      if (!TABLAS[op.tipo] || !op.item || String(op.item.id || "").trim() === "") return;
      const t = abrirTabla_(ctx, op.tipo);
      tocadas[op.tipo] = t;
      const f = buscarFila_(t, op.item.id);
      if (!f) agregarItem_(t, op.item);
      else if (op.op === "edit") {
        f.valores = filaDe_(t, op.item, f.valores);
        f.cambiada = true;
      }
    } else if (op.op === "delete") {
      if (!TABLAS[op.tipo] || String(op.id || "").trim() === "") return;
      const t = abrirTabla_(ctx, op.tipo);
      tocadas[op.tipo] = t;
      borrarItem_(t, op.id);
    } else if (op.op === "config_add" || op.op === "config_remove") {
      const c = abrirConfig_(ctx);
      configTocada = true;
      const valor = String(op.valor || "").trim();
      if (op.op === "config_add") configAgregar_(c, String(op.lista), valor);
      else configQuitar_(c, String(op.lista), valor);
    }
  });
  Object.keys(tocadas).forEach(function (k) { guardarTabla_(tocadas[k]); });
  if (configTocada) guardarConfig_(ctx.config);
}

// Despues de guardar, las filas cambiaron de lugar: para devolver los
// datos se vuelve a leer todo de la planilla.
function releer_(ctx) {
  return { ss: ctx.ss, tablas: {}, config: null };
}

function tomarCandado_() {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return lock;
  } catch (err) {
    return null;
  }
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || "get_all";
  if (action !== "get_all") return salida_({ ok: false, error: "accion desconocida" });
  // Candado tambien al leer: si un celular esta guardando, se espera a que
  // termine y se lee todo ya guardado.
  const lock = tomarCandado_();
  if (!lock) return salida_({ ok: false, error: "planilla ocupada" });
  try {
    return salida_(leerTodo_(nuevoCtx_()));
  } catch (err) {
    return salida_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return salida_({ ok: false, error: "pedido invalido" });
  }
  if (!body || body.action !== "batch" || !Array.isArray(body.ops)) {
    return salida_({ ok: false, error: "accion desconocida" });
  }
  // Candado: si los dos celulares mandan cambios al mismo tiempo, se
  // procesan de a uno para que no se pisen.
  const lock = tomarCandado_();
  if (!lock) return salida_({ ok: false, error: "planilla ocupada" });
  try {
    const ctx = nuevoCtx_();
    aplicarOps_(ctx, body.ops);
    SpreadsheetApp.flush();
    // Se devuelve todo lo que quedo en la planilla, asi la app no tiene
    // que hacer otra lectura aparte.
    return salida_({ ok: true, hechos: body.ops.length, datos: leerTodo_(releer_(ctx)) });
  } catch (err) {
    return salida_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
