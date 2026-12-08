// Planilla de Google "de mentira" para probar el Apps Script real
// (apps-script/Code.gs) sin internet. Imita lo que hace la planilla de
// verdad: convierte textos con forma de fecha o de numero (salvo en
// columnas con formato de texto), no deja leer fuera de la hoja, no deja
// borrar todas las filas libres, etc.
//
// Uso: const p = crearPlanilla(); p.doGet({...}); p.doPost({...});

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const CODE = fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8");

function letraACol(l) {
  let n = 0;
  for (const ch of l) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

class Rango {
  constructor(hoja, fila, col, filas, cols) {
    if (fila < 1 || col < 1) throw new Error("Rango invalido");
    if (fila + filas - 1 > hoja.maxRows) throw new Error("Those rows are out of bounds.");
    Object.assign(this, { hoja, fila, col, filas, cols });
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.filas; r++) {
      const fila = this.hoja.celdas[this.fila - 1 + r] || [];
      const row = [];
      for (let c = 0; c < this.cols; c++) {
        const v = fila[this.col - 1 + c];
        row.push(v === undefined ? "" : (v instanceof Date ? new Date(v.getTime()) : v));
      }
      out.push(row);
    }
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) {
    if (vals.length !== this.filas || vals.some(r => r.length !== this.cols)) {
      throw new Error("The number of rows/columns in the data does not match the range");
    }
    for (let r = 0; r < this.filas; r++) {
      const i = this.fila - 1 + r;
      while (this.hoja.celdas.length <= i) this.hoja.celdas.push([]);
      for (let c = 0; c < this.cols; c++) {
        const col = this.col + c;
        this.hoja.celdas[i][col - 1] = this.hoja.convertir(vals[r][c], col, i + 1);
      }
    }
    return this;
  }
  setNumberFormat(f) {
    // Formato de columnas completas ("B:B") o de un rango puntual.
    for (let c = 0; c < this.cols; c++) {
      if (this.columnaEntera) this.hoja.formatos[this.col + c] = f;
      else for (let r = 0; r < this.filas; r++) this.hoja.formatoCelda[(this.fila + r) + ":" + (this.col + c)] = f;
    }
    return this;
  }
  setFontWeight() { return this; }
}

class Hoja {
  constructor(nombre) {
    this.nombre = nombre;
    this.celdas = [];
    this.maxRows = 1000;
    this.formatos = {};
    this.formatoCelda = {};
    this.congeladas = 0;
  }
  getName() { return this.nombre; }
  formatoDe(col, fila) { return this.formatoCelda[fila + ":" + col] || this.formatos[col] || null; }
  convertir(v, col, fila) {
    if (typeof v !== "string") return v;
    if (v.startsWith("'")) return v.slice(1);
    if (this.formatoDe(col, fila) === "@") return v;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split("-").map(Number);
      return new Date(y, m - 1, d);
    }
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  }
  getLastRow() {
    for (let i = this.celdas.length - 1; i >= 0; i--) {
      if ((this.celdas[i] || []).some(v => v !== "" && v !== undefined && v !== null)) return i + 1;
    }
    return 0;
  }
  getLastColumn() {
    let m = 0;
    this.celdas.forEach(f => (f || []).forEach((v, i) => { if (v !== "" && v !== undefined) m = Math.max(m, i + 1); }));
    return m;
  }
  getMaxRows() { return this.maxRows; }
  getDataRange() {
    return new Rango(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  getRange(a, b, c, d) {
    if (typeof a === "string") {
      const m = a.match(/^([A-Z]+):([A-Z]+)$/);
      const c1 = letraACol(m[1]), c2 = letraACol(m[2]);
      const r = new Rango(this, 1, c1, this.maxRows, c2 - c1 + 1);
      r.columnaEntera = true;
      return r;
    }
    return new Rango(this, a, b, c || 1, d || 1);
  }
  appendRow(arr) {
    const fila = this.getLastRow() + 1;
    if (fila > this.maxRows) this.maxRows = fila;
    this.getRange(fila, 1, 1, arr.length).setValues([arr]);
  }
  deleteRows(desde, cant) {
    if (this.maxRows - cant <= this.congeladas) throw new Error("Sorry, it is not possible to delete all non-frozen rows.");
    this.celdas.splice(desde - 1, cant);
    this.maxRows -= cant;
  }
  deleteRow(f) { this.deleteRows(f, 1); }
  insertRowsAfter(despues, cant) { this.maxRows += cant; }
  setFrozenRows(n) { this.congeladas = n; }
  // Para las pruebas: la hoja como lista de objetos por titulo.
  comoObjetos() {
    const vals = this.getDataRange().getValues();
    const tit = vals[0];
    return vals.slice(1).map(r => Object.fromEntries(tit.map((t, i) => [t, r[i]])));
  }
}

function crearPlanilla() {
  const hojas = {};
  const ss = {
    getSheetByName: n => hojas[n] || null,
    insertSheet: n => {
      if (hojas[n]) throw new Error("Ya existe una hoja con ese nombre");
      return (hojas[n] = new Hoja(n));
    },
    getSpreadsheetTimeZone: () => "America/Argentina/Buenos_Aires"
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush: () => {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: s => ({ contenido: s, setMimeType() { return this; }, getContent() { return s; } })
    },
    Utilities: {
      formatDate: (d, tz, f) => {
        if (f !== "yyyy-MM-dd") throw new Error("formato no soportado en la prueba");
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      }
    },
    Session: { getScriptTimeZone: () => "America/Argentina/Buenos_Aires" },
    JSON, Object, String, Number, Array, Math, Date, isNaN, Infinity
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return {
    hojas,
    get(params) { return JSON.parse(ctx.doGet({ parameter: params || { action: "get_all" } }).getContent()); },
    post(body) { return JSON.parse(ctx.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).getContent()); }
  };
}

module.exports = { crearPlanilla };
