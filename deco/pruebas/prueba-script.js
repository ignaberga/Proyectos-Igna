// Pruebas del Apps Script contra la planilla falsa.
// Correr con: TZ=America/Argentina/Buenos_Aires node deco/pruebas/prueba-script.js
const { crearPlanilla } = require("./planilla-falsa");
let fallas = 0;
function ok(cond, msg) { if (!cond) fallas++; console.log((cond ? "  ok  " : "  MAL ") + msg); }

const p = crearPlanilla();
let d = p.get();
ok(d.ok === true && d.version === 2, "get_all responde con version 2");
ok(d.productos.length === 1 && d.productos[0].id === "mesa-de-luz" && d.productos[0].componentes.length === 3, "trae la Mesa de luz con 3 componentes");
ok(d.productos[0].unidades === 1, "la Mesa de luz arranca con 1 unidad por tanda");
ok(d.listas.canales.join() === "Instagram,MercadoLibre,WhatsApp,Recomendado,Otro", "canales iniciales");
ok(d.listas.familias_produccion.length === 3 && d.listas.familias_mes.length === 3, "familias iniciales");
ok(d.listas.proveedores.length === 0, "proveedores arranca vacía");

const venta = { id: "1733600000000-aaaa", fecha: "2026-12-07", productoId: "mesa-de-luz", producto: "Mesa de luz", cantidad: 2, precio: 120000.5, total: 240001, costo: 75000, costoTotal: 150000, canal: "Instagram", formaPago: "Efectivo", cargo: "Igna B", nota: "=SUMA(1)", rev: "1733600000000" };
let r = p.post({ action: "batch", ops: [{ op: "add", tipo: "venta", item: venta }, { op: "add", tipo: "venta", item: venta }] });
ok(r.ok === true && r.datos && r.datos.ventas.length === 1, "add dos veces el mismo ID no duplica (y devuelve los datos)");
const v = r.datos.ventas[0];
ok(v.fecha === "2026-12-07" && v.precio === 120000.5 && v.nota === "=SUMA(1)" && v.cargo === "Igna B", "la venta vuelve igual (fecha, decimales, nota con =)");
ok(p.hojas.Ventas.celdas[1][1] instanceof Date, "en la planilla la fecha queda como fecha de verdad");

// Editar = borrar + agregar con el mismo ID: queda una sola fila, en su lugar.
r = p.post({ action: "batch", ops: [{ op: "edit", tipo: "venta", item: Object.assign({}, venta, { cantidad: 3, rev: "2" }) }] });
ok(r.datos.ventas.length === 1 && r.datos.ventas[0].cantidad === 3 && r.datos.ventas[0].rev === "2", "edit reemplaza sin duplicar");

// delete no falla si ya no está
r = p.post({ action: "batch", ops: [{ op: "delete", tipo: "venta", id: venta.id }, { op: "delete", tipo: "venta", id: venta.id }] });
ok(r.ok && r.datos.ventas.length === 0, "delete repetido no falla");

// Muchas filas: forzar que falten filas en la hoja (más de 1000)
const ops = [];
for (let i = 0; i < 1200; i++) ops.push({ op: "add", tipo: "gasto", item: { id: "g" + i, fecha: "2026-12-0" + (1 + (i % 9)), familia: "Publicidad", clase: "Del mes", proveedor: "", monto: 10, formaPago: "", socio: "Igna P", cargo: "Igna P", nota: "", rev: "1" } });
r = p.post({ action: "batch", ops });
ok(r.ok && r.datos.gastos.length === 1200, "1200 gastos en una tanda (agranda la hoja)");
// borrar todos menos uno, en desorden
const del = [];
for (let i = 1199; i >= 1; i -= 1) del.push({ op: "delete", tipo: "gasto", id: "g" + i });
r = p.post({ action: "batch", ops: del });
ok(r.ok && r.datos.gastos.length === 1 && r.datos.gastos[0].id === "g0", "borrar 1199 de una vez deja el que queda");
r = p.post({ action: "batch", ops: [{ op: "delete", tipo: "gasto", id: "g0" }] });
ok(r.ok && r.datos.gastos.length === 0, "borrar el último no rompe la hoja");

// add + edit + delete en la misma tanda
r = p.post({ action: "batch", ops: [
  { op: "add", tipo: "stock", item: { id: "s1", fecha: "2026-12-01", clase: "Producción", productoId: "mesa-de-luz", producto: "Mesa de luz", cantidad: 5, motivo: "", cargo: "Igna B", rev: "1" } },
  { op: "edit", tipo: "stock", item: { id: "s1", fecha: "2026-12-01", clase: "Producción", productoId: "mesa-de-luz", producto: "Mesa de luz", cantidad: 6, motivo: "", cargo: "Igna B", rev: "2" } },
  { op: "add", tipo: "stock", item: { id: "s2", fecha: "2026-12-02", clase: "Ajuste", productoId: "mesa-de-luz", producto: "Mesa de luz", cantidad: -1, motivo: "Rotura", cargo: "Igna P", rev: "1" } },
  { op: "add", tipo: "stock", item: { id: "s3", fecha: "2026-12-02", clase: "Ajuste", productoId: "x", producto: "x", cantidad: 1, motivo: "", cargo: "Igna P", rev: "1" } },
  { op: "delete", tipo: "stock", id: "s3" }
] });
ok(r.ok && r.datos.stock.length === 2 && r.datos.stock[0].cantidad === 6 && r.datos.stock[1].cantidad === -1, "add+edit+delete en la misma tanda");

// Config
r = p.post({ action: "batch", ops: [
  { op: "config_add", lista: "proveedores", valor: "Chapas Sur" },
  { op: "config_add", lista: "proveedores", valor: "Chapas Sur" },
  { op: "config_add", lista: "proveedores", valor: "0123" },
  { op: "config_remove", lista: "canales", valor: "Otro" },
  { op: "config_remove", lista: "canales", valor: "No existe" },
  { op: "config_add", lista: "inventada", valor: "x" }
] });
ok(r.ok && r.datos.listas.proveedores.join() === "Chapas Sur,0123", "config_add no duplica y guarda números como texto");
ok(r.datos.listas.canales.indexOf("Otro") < 0 && r.datos.listas.canales.length === 4, "config_remove");
ok(!("inventada" in r.datos.listas), "lista desconocida se ignora");

// Producto: editar la Mesa de luz
const mesa = Object.assign({}, d.productos[0], { precio: 120000, costo: 75000, componentes: [{ nombre: "Chapa", monto: 300000 }, { nombre: "Mano de obra", monto: 350000 }, { nombre: "Envío", monto: 100000 }], rev: "5", unidades: 10 });
r = p.post({ action: "batch", ops: [{ op: "edit", tipo: "producto", item: mesa }] });
ok(r.datos.productos.length === 1 && r.datos.productos[0].costo === 75000 && r.datos.productos[0].componentes[2].nombre === "Envío", "editar producto (componentes en JSON)");
ok(r.datos.productos[0].unidades === 10 && p.hojas.Productos.comoObjetos()[0]["Unidades por tanda"] === 10, "guarda las unidades por tanda");

// Columna propia de Ignacio a la derecha: no se toca
const hv = p.hojas.Productos;
hv.celdas[0][7] = "Mi columna";
hv.celdas[1][7] = "dato propio";
r = p.post({ action: "batch", ops: [{ op: "edit", tipo: "producto", item: Object.assign({}, mesa, { precio: 130000, rev: "6" }) }] });
ok(hv.celdas[1][7] === "dato propio" && r.datos.productos[0].precio === 130000, "columna propia a la derecha queda intacta");

// Pedidos inválidos
ok(p.post("no es json").ok === false, "pedido ilegible: ok false");
ok(p.post({ action: "resync_all" }).ok === false, "acción desconocida: ok false");
ok(p.post({ action: "batch", ops: [{ op: "add", tipo: "inventado", item: { id: "1" } }, { op: "add", tipo: "venta", item: {} }] }).ok === true, "ops inválidas se ignoran sin trabar la cola");

// Hoja vieja a la que le falta una columna
const p2 = crearPlanilla();
p2.get();
const hg = p2.hojas.Gastos;
hg.celdas[0] = hg.celdas[0].filter(t => t !== "Rev");
r = p2.post({ action: "batch", ops: [{ op: "add", tipo: "gasto", item: { id: "z", fecha: "2026-12-01", familia: "Publicidad", clase: "Del mes", proveedor: "", monto: 5, formaPago: "", socio: "Igna B", cargo: "Igna B", nota: "", rev: "9" } }] });
ok(r.ok && r.datos.gastos[0].rev === "9" && hg.celdas[0].indexOf("Rev") >= 0, "si falta una columna la agrega al final");

// Planilla de la versión 1 (sin "Unidades por tanda") con una columna propia a
// la derecha: al actualizar el Apps Script, la columna nueva se agrega sola
// después de todo y la Mesa de luz queda con 0 (la app lo toma como 1).
const p3 = crearPlanilla();
p3.get();
const hp = p3.hojas.Productos;
const iu = hp.celdas[0].indexOf("Unidades por tanda");
hp.celdas.forEach(f => f.splice(iu, 1));
ok(hp.celdas[0].join() === "ID,Nombre,Precio de venta,Costo por unidad,Componentes,Rev", "(hoja armada como la de la versión 1)");
hp.celdas[0][6] = "Mi columna";
hp.celdas[1][6] = "dato propio";
hp.celdas[1][3] = 75000; // costo cargado con la versión 1
d = p3.get();
ok(hp.celdas[0].join() === "ID,Nombre,Precio de venta,Costo por unidad,Componentes,Rev,Mi columna,Unidades por tanda", "agrega «Unidades por tanda» al final, sin tocar la columna propia");
ok(d.productos.length === 1 && d.productos[0].unidades === 0 && d.productos[0].costo === 75000, "la Mesa de luz vieja sigue igual (unidades vacío = 0)");
r = p3.post({ action: "batch", ops: [{ op: "edit", tipo: "producto", item: Object.assign({}, d.productos[0], { unidades: 10, costo: 7500, rev: "7" }) }] });
ok(r.ok && r.datos.productos[0].unidades === 10 && r.datos.productos[0].costo === 7500 && hp.celdas[1][6] === "dato propio" && hp.celdas[1][7] === 10, "editar guarda las unidades en la columna nueva");

console.log(fallas ? "\n" + fallas + " PRUEBAS FALLARON" : "\nTodas las pruebas del Apps Script pasaron");
process.exit(fallas ? 1 : 0);
