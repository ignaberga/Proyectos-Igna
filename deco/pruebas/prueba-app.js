// Pruebas de la app en Chromium (Playwright) con la planilla simulada.
// La planilla falsa corre el Apps Script real (apps-script/Code.gs).
//
// Correr desde la raíz del repo:
//   TZ=America/Argentina/Buenos_Aires node deco/pruebas/prueba-app.js [carpeta-para-capturas]
//
// La dirección /exec de las pruebas es inventada: la de verdad nunca va acá.

const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { crearPlanilla } = require("./planilla-falsa");

const RAIZ = path.join(__dirname, "..");
const EXEC = "https://script.google.com/macros/s/PRUEBA-INVENTADA/exec";
const CAPTURAS = process.argv[2] || "";

let fallas = 0;
function ok(cond, msg) {
  if (!cond) fallas++;
  console.log((cond ? "  ok  " : "  MAL ") + msg);
}
const dormir = ms => new Promise(r => setTimeout(r, ms));

// ---------- servidor de la app ----------
function servidor() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
      let f = path.join(RAIZ, url.replace(/^\/deco\//, "/"));
      if (url === "/deco/" || url === "/deco") f = path.join(RAIZ, "index.html");
      if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      const tipo = f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".png") ? "image/png" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": tipo });
      res.end(fs.readFileSync(f));
    });
    srv.listen(0, () => resolve(srv));
  });
}

// ---------- planilla simulada y red ----------
const planilla = crearPlanilla();
const red = {
  caida: false,          // sin señal: no llega nada
  demoraGet: 0,          // planilla lenta (ms)
  demoraPost: 0,
  respuesta: "normal",   // "rota" ({}), "vacia" (todo vacío), "v1" (Apps Script sin actualizar) o "normal"
  perderPost: 0,         // cuántas respuestas de envío se pierden (la planilla sí guarda)
  gets: 0,
  posts: 0
};

// Lo que contesta un Apps Script de la versión 1: sin "Unidades por tanda".
function comoV1(d) {
  const c = JSON.parse(JSON.stringify(d));
  c.version = 1;
  c.productos = (c.productos || []).map(p => {
    const sin = Object.assign({}, p);
    Reflect.deleteProperty(sin, "unidades");
    return sin;
  });
  return c;
}

async function conectar(context) {
  await context.route("https://script.google.com/**", async route => {
    const req = route.request();
    if (red.caida) return route.abort("internetdisconnected");
    let resp;
    const esPost = req.method() === "POST";
    if (esPost) {
      red.posts++;
      resp = planilla.post(req.postData() || "");
      if (red.respuesta === "v1" && resp.datos) resp.datos = comoV1(resp.datos);
    } else {
      red.gets++;
      resp = planilla.get({ action: new URL(req.url()).searchParams.get("action") });
      if (red.respuesta === "rota") resp = {};
      if (red.respuesta === "vacia") resp = { ok: true, version: 2, ventas: [], gastos: [], stock: [], productos: [], listas: {} };
      if (red.respuesta === "v1") resp = comoV1(resp);
    }
    // La respuesta se arma en el momento (como la planilla) y llega tarde.
    const demora = esPost ? red.demoraPost : red.demoraGet;
    if (demora) await dormir(demora);
    if (esPost && red.perderPost > 0) {
      red.perderPost--;
      return route.abort("connectionreset");
    }
    try {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(resp)
      });
    } catch (e) { /* la app ya cerró el pedido */ }
  });
}

function hoja(nombre) { return planilla.hojas[nombre] ? planilla.hojas[nombre].comoObjetos() : []; }

async function nuevoCelular(browser, base, link, opciones) {
  const context = await browser.newContext(Object.assign({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: CAPTURAS ? 2 : 1,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    hasTouch: true
  }, opciones || {}));
  await conectar(context);
  const page = await context.newPage();
  page.dialogos = [];
  page.on("dialog", d => { page.dialogos.push(d.message()); d.accept(); });
  page.errores = [];
  page.on("pageerror", e => page.errores.push(String(e)));
  await page.goto(base + "/deco/" + link);
  return { context, page };
}

async function esperarQue(cond, ms) {
  const fin = Date.now() + (ms || 8000);
  while (!cond()) {
    if (Date.now() > fin) throw new Error("Se esperó demasiado");
    await dormir(50);
  }
}
const esperarSync = (page, ms) => page.waitForFunction(() => outbox.length === 0 && !enviando && leyendo === 0, null, { timeout: ms || 8000 });
const texto = (page, sel) => page.$eval(sel, e => e.textContent.trim());
const pestaña = (page, t) => page.click('.tab-btn[data-tab="' + t + '"]');
async function captura(page, nombre) {
  if (!CAPTURAS) return;
  fs.mkdirSync(CAPTURAS, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURAS, nombre + ".png") });
}

(async () => {
  const srv = await servidor();
  const base = "http://localhost:" + srv.address().port;
  const browser = await chromium.launch();

  // ===== 1. Instalar con el link =====
  console.log("\n1. Instalación con el link de Igna B");
  const A = await nuevoCelular(browser, base, "#vincular=" + EXEC + "&quien=IgnaB");
  const pa = A.page;
  await esperarSync(pa);
  ok(!(await pa.$eval("#whoOverlay", e => e.classList.contains("open"))), "no pregunta de quién es el celular (vino en el link)");
  ok((await texto(pa, "#whoChip")) === "Igna B", "arriba dice Igna B");
  ok(await pa.evaluate(() => localStorage.getItem("deco_planilla_url")) === EXEC, "la dirección quedó guardada en el celular");
  ok(!(await pa.$eval("#syncBanner", e => e.classList.contains("show"))), "sin carteles de error");
  ok(hoja("Productos").length === 1 && hoja("Config").length > 5, "la planilla creó sus hojas con la Mesa de luz y las listas");
  await captura(pa, "01-inicio-vacio");

  // ===== 2. Producto: precio y costo =====
  console.log("\n2. Cargar precio y costo de la Mesa de luz");
  await pestaña(pa, "productos");
  ok((await texto(pa, ".prod-card .prod-hint")).includes("Falta cargar precio y costo"), "avisa que falta precio y costo");
  ok(!(await pa.$eval(".costo-detalle", e => e.classList.contains("open"))), "el detalle del costo arranca escondido");
  await pa.click('.prod-card .edit-btn');
  await pa.click("#actEdit");
  ok(await pa.$eval("#pUnidades", e => e.value) === "1", "las unidades por tanda vienen en 1");
  await pa.fill("#pPrecio", "120000");
  const montos = await pa.$$("#compList .cm");
  await montos[0].fill("300000");
  await montos[1].fill("350000");
  await montos[2].fill("100000");
  ok((await texto(pa, "#prodSum")).includes("$750.000"), "con 1 unidad, el costo por unidad es todo lo de la tanda ($750.000)");
  await pa.fill("#pUnidades", "");
  await pa.click("#prodSave");
  ok(await pa.$eval("#prodErr", e => e.style.display === "block" && e.textContent.includes("cuántas unidades")), "sin unidades no deja guardar");
  await pa.click("#pUnidades");
  ok(await pa.$eval("#prodErr", e => e.style.display === "none"), "al tocar el formulario se va el mensaje de error");
  await pa.keyboard.type("10,5");
  ok(await pa.$eval("#pUnidades", e => e.value) === "105", "las unidades son enteras (no aceptan coma)");
  await pa.fill("#pUnidades", "10");
  const resumen = await texto(pa, "#prodSum");
  ok(resumen.includes("$750.000") && resumen.includes("÷ 10 unidades") && resumen.includes("$75.000") && resumen.includes("$45.000"),
    "el formulario calcula: tanda $750.000 ÷ 10 = costo $75.000 y ganancia $45.000");
  await captura(pa, "02-producto-form");
  await pa.click("#prodSave");
  const nums = await pa.$$eval(".prod-card .prod-nums .v", els => els.map(e => e.textContent));
  ok(nums[1] === "$120.000" && nums[2] === "$45.000", "la tarjeta muestra precio $120.000 y ganancia $45.000");
  await pa.click(".ver-costo");
  const detalle = await pa.$eval(".costo-detalle", e => e.classList.contains("open") ? e.textContent : "");
  ok(detalle.includes("Chapa") && detalle.includes("$300.000") && detalle.includes("Total de la tanda") && detalle.includes("$750.000") && detalle.includes("÷ 10 unidades") && detalle.includes("$75.000"),
    "«Ver costo» muestra lo gastado en la tanda, ÷ 10 unidades y el costo por unidad");
  await esperarSync(pa);
  ok(hoja("Productos")[0]["Costo por unidad"] === 75000 && hoja("Productos")[0]["Unidades por tanda"] === 10 && hoja("Productos").length === 1,
    "la planilla tiene el costo y las unidades (sin duplicar el producto)");

  // ===== 3. Llegaron unidades =====
  console.log("\n3. Ingreso de producción");
  await pa.click("#openIngreso");
  ok(await pa.$eval("#fProducto", e => e.value) === "mesa-de-luz", "con un solo producto ya viene elegido");
  await pa.fill("#fCantidad", "5");
  await pa.click("#formSave");
  ok((await pa.$$eval(".prod-card .prod-nums .v", els => els[0].textContent)) === "5", "el stock pasa a 5 al instante");
  await captura(pa, "03-productos");
  await esperarSync(pa);
  ok(hoja("Stock").length === 1 && hoja("Stock")[0].Cantidad === 5 && hoja("Stock")[0].Tipo === "Producción", "la planilla tiene el ingreso");

  // ===== 4. Venta =====
  console.log("\n4. Venta");
  await pestaña(pa, "inicio");
  await pa.click("#openVenta");
  ok(await pa.$eval("#fPrecio", e => e.value) === "120.000", "el precio viene precargado del producto");
  ok(await pa.$eval("#fCantidad", e => e.value) === "1", "la cantidad viene en 1");
  await pa.fill("#fCantidad", "2");
  ok((await texto(pa, "#totalHint")) === "Total: $240.000", "muestra el total de la venta");
  ok((await texto(pa, "#stockHint")).includes("después de esta venta: 3"), "avisa cómo queda el stock");
  await pa.click("#formSave");
  ok((await texto(pa, "#formErr")) === "Elegí el canal de venta.", "sin canal no deja guardar");
  await pa.selectOption("#fCanal", "Instagram");
  await pa.selectOption("#fPago", "Efectivo");
  await captura(pa, "04-venta-form");
  await pa.click("#formSave");
  ok((await texto(pa, "#iniVentas")) === "$240.000" && (await texto(pa, "#iniCostos")) === "$150.000" && (await texto(pa, "#iniResultado")) === "$90.000",
    "Inicio: ventas $240.000, costo $150.000, resultado $90.000");
  await esperarSync(pa);
  const v1 = hoja("Ventas")[0];
  ok(hoja("Ventas").length === 1 && v1["Costo unitario"] === 75000 && v1.Total === 240000 && v1["Cargó"] === "Igna B" && v1.Canal === "Instagram",
    "la planilla tiene la venta con su costo congelado");

  // ===== 5. Gastos =====
  console.log("\n5. Gastos (de producción y del mes) y proveedor nuevo");
  await pa.click("#openGasto");
  await pa.selectOption("#fFamilia", "Materia prima");
  ok((await texto(pa, "#familiaHint")).includes("no se resta"), "Materia prima: avisa que va al costo");
  await pa.selectOption("#fProveedor", "__nuevo__");
  ok(await pa.$eval("#nuevoProvRow", e => e.style.display === "flex"), "aparece para escribir el proveedor nuevo");
  await pa.fill("#nuevoProvInput", "Chapas Sur");
  await pa.click("#nuevoProvBtn");
  ok(await pa.$eval("#fProveedor", e => e.value) === "Chapas Sur", "el proveedor nuevo queda elegido");
  await pa.fill("#fMonto", "100000");
  await pa.click("#formSave");
  ok((await texto(pa, "#formErr")).includes("quién gastó"), "¿Quién gastó? es obligatorio");
  await pa.click('#socioToggle [data-socio="Igna B"]');
  await captura(pa, "05-gasto-form");
  await pa.click("#formSave");
  await pa.click("#openGasto");
  await pa.selectOption("#fFamilia", "Publicidad");
  await pa.fill("#fMonto", "20000");
  await pa.click('#socioToggle [data-socio="Igna P"]');
  await pa.click("#formSave");
  ok((await texto(pa, "#iniResultado")) === "$70.000", "el resultado resta solo Publicidad: $70.000");
  await pestaña(pa, "resultados");
  const er = await texto(pa, "#erCard");
  ok(er.includes("$240.000") && er.includes("-$150.000") && er.includes("$90.000") && er.includes("-$20.000") && er.includes("$70.000"), "estado de resultados completo");
  ok((await texto(pa, "#prodInfo")).includes("$100.000"), "muestra aparte los gastos de producción ($100.000)");
  const socios = await texto(pa, "#socioBars");
  ok(socios.includes("Igna B$100.000") && socios.includes("Igna P$20.000"), "lo que puso cada socio");
  ok((await texto(pa, "#canalBars")).includes("Instagram$240.000"), "ventas por canal");
  await captura(pa, "06-resultados");
  await esperarSync(pa);
  const gs = hoja("Gastos");
  ok(gs.length === 2 && gs[0].Clase === "Producción" && gs[1].Clase === "Del mes" && gs[0].Proveedor === "Chapas Sur" && gs[0]["Gastó"] === "Igna B",
    "la planilla tiene los gastos con su clase y quién gastó");
  ok(hoja("Config").some(r => r.Lista === "proveedores" && r.Valor === "Chapas Sur"), "el proveedor nuevo quedó en la lista de la planilla");

  // ===== 6. Costo congelado (3A) =====
  console.log("\n6. Cambiar el costo no mueve las ventas ya cargadas");
  await pestaña(pa, "productos");
  await pa.click(".prod-card .edit-btn");
  await pa.click("#actEdit");
  ok(await pa.$eval("#pUnidades", e => e.value) === "10", "al editar, las unidades vuelven cargadas");
  await (await pa.$$("#compList .cm"))[0].fill("400000");
  await pa.click("#prodSave");
  await pestaña(pa, "resultados");
  ok((await texto(pa, "#erCard")).includes("-$150.000"), "el costo de lo vendido sigue en $150.000");
  await pestaña(pa, "inicio");
  await pa.click("#recentList .edit-btn[data-tipo='venta']");
  await pa.click("#actEdit");
  ok((await texto(pa, "#costoBox")).includes("$75.000") && (await texto(pa, "#costoBox")).includes("$85.000"), "al editar avisa: costo guardado $75.000, hoy $85.000");
  await pa.click("#formCancel");

  // ===== 7. Editar y borrar ajustan el stock =====
  console.log("\n7. Editar y borrar una venta");
  await pa.click("#recentList .edit-btn[data-tipo='venta']");
  await pa.click("#actEdit");
  await pa.fill("#fCantidad", "3");
  await pa.click("#formSave");
  await pestaña(pa, "productos");
  ok((await pa.$$eval(".prod-card .prod-nums .v", els => els[0].textContent)) === "2", "editar la venta a 3 unidades deja el stock en 2");
  await esperarSync(pa);
  ok(hoja("Ventas").length === 1 && hoja("Ventas")[0].Cantidad === 3 && hoja("Ventas")[0]["Costo unitario"] === 75000, "en la planilla: una sola fila, 3 unidades, mismo costo");
  await pestaña(pa, "inicio");
  await pa.click("#recentList .edit-btn[data-tipo='venta']");
  await pa.click("#actDelete");
  ok(pa.dialogos.some(m => m.startsWith("¿Estás seguro de que querés eliminar esta venta?")), "borrar pregunta «¿Estás seguro…?»");
  await pestaña(pa, "productos");
  ok((await pa.$$eval(".prod-card .prod-nums .v", els => els[0].textContent)) === "5", "al borrar la venta el stock vuelve a 5");
  await esperarSync(pa);
  ok(hoja("Ventas").length === 0, "la venta se borró de la planilla");
  // Producto con movimientos: no se puede borrar
  pa.dialogos = [];
  await pa.click(".prod-card .edit-btn");
  await pa.click("#actDelete");
  ok(pa.dialogos.some(m => m.includes("No se puede eliminar")), "un producto con stock cargado no se puede borrar");

  // ===== 8. Ajuste de stock =====
  console.log("\n8. Ajuste de stock");
  await pa.click("#openAjuste");
  await pa.fill("#fCantidad", "1");
  await pa.click("#formSave");
  ok((await texto(pa, "#formErr")).includes("motivo"), "el ajuste pide motivo");
  await pa.click("#motivoChips button:first-child");
  await pa.click("#formSave");
  ok((await pa.$$eval(".prod-card .prod-nums .v", els => els[0].textContent)) === "4", "una rotura baja el stock a 4");
  await esperarSync(pa);
  ok(hoja("Stock").some(r => r.Tipo === "Ajuste" && r.Cantidad === -1 && r.Motivo === "Rotura"), "la planilla tiene el ajuste (−1, Rotura)");

  // ===== 9. Sin señal =====
  console.log("\n9. Sin señal");
  red.caida = true;
  await pestaña(pa, "inicio");
  await pa.click("#openGasto");
  await pa.selectOption("#fFamilia", "Comisiones");
  await pa.fill("#fMonto", "5000");
  await pa.click('#socioToggle [data-socio="Igna B"]');
  const posts9 = red.posts;
  await pa.click("#formSave");
  ok((await texto(pa, "#recentList")).includes("Comisiones"), "el gasto aparece al instante");
  await dormir(300);
  await pa.waitForFunction(() => !enviando);
  ok((await texto(pa, "#syncBanner")).includes("1 cambio sin enviar"), "cartel «1 cambio sin enviar»");
  await captura(pa, "07-sin-senal");
  await pa.reload();
  await pa.waitForFunction(() => !enviando && leyendo === 0);
  ok((await texto(pa, "#recentList")).includes("Comisiones") && (await texto(pa, "#syncBanner")).includes("1 cambio sin enviar"), "cerrando y abriendo la app sin señal, el gasto y el cartel siguen");
  ok(!hoja("Gastos").some(g => g.Familia === "Comisiones"), "(todavía no llegó a la planilla)");
  red.caida = false;
  await A.context.setOffline(true);
  await A.context.setOffline(false); // vuelve la señal: la app reintenta sola
  await esperarSync(pa);
  ok(!(await pa.$eval("#syncBanner", e => e.classList.contains("show"))), "al volver la señal el cartel desaparece");
  ok(hoja("Gastos").filter(g => g.Familia === "Comisiones").length === 1, "el gasto llegó a la planilla una sola vez");

  // ===== 10. Planilla lenta =====
  console.log("\n10. Planilla lenta");
  red.demoraGet = 2500; red.demoraPost = 2500;
  await pa.click("#openGasto");
  await pa.selectOption("#fFamilia", "Publicidad");
  await pa.fill("#fMonto", "3000");
  await pa.click('#socioToggle [data-socio="Igna P"]');
  const t0 = Date.now();
  await pa.click("#formSave");
  const visible = await pa.$$eval("#recentList .move-item", els => els.some(e => e.textContent.includes("$3.000")));
  ok(visible && Date.now() - t0 < 1500, "se ve al instante aunque la planilla tarde");
  await dormir(300);
  ok((await texto(pa, "#syncBanner")).includes("1 cambio sin enviar") && (await texto(pa, "#subTitle")) === "Actualizando…", "mientras tanto: cartel de pendiente y «Actualizando…»");
  await esperarSync(pa, 10000);
  ok(!(await pa.$eval("#syncBanner", e => e.classList.contains("show"))) && hoja("Gastos").filter(g => g.Monto === 3000).length === 1, "cuando la planilla contesta, queda guardado y sin cartel");

  // ===== 11. Lectura vieja que llega tarde =====
  console.log("\n11. Una lectura vieja que llega tarde no borra lo nuevo");
  red.demoraGet = 3000; red.demoraPost = 100;
  const lectura = pa.evaluate(() => leerPlanilla()); // sale ahora, vuelve en 3 s (sin lo que sigue)
  await dormir(200);
  red.demoraGet = 0;
  await pa.click("#openGasto");
  await pa.selectOption("#fFamilia", "Mano de obra");
  await pa.fill("#fMonto", "7777");
  await pa.click('#socioToggle [data-socio="Igna B"]');
  await pa.click("#formSave");
  await lectura;
  await dormir(300);
  ok(await pa.evaluate(() => DATA.gastos.some(g => g.monto === 7777)) && (await texto(pa, "#recentList")).includes("$7.777"), "el gasto nuevo sigue a la vista después de la lectura vieja");
  red.demoraGet = 0; red.demoraPost = 0;
  await esperarSync(pa);

  // ===== 12. Respuestas rotas o vacías =====
  console.log("\n12. Respuestas rotas o vacías de la planilla");
  const antes = await pa.evaluate(() => JSON.stringify(DATA));
  red.respuesta = "rota";
  await pa.evaluate(() => leerPlanilla());
  ok((await texto(pa, "#syncBanner")).includes("contestó con un error") && await pa.evaluate(() => JSON.stringify(DATA)) === antes, "respuesta incompleta: cartel y no se pisa nada");
  red.respuesta = "vacia";
  await pa.evaluate(() => leerPlanilla());
  ok((await texto(pa, "#syncBanner")).includes("vino vacía") && await pa.evaluate(() => JSON.stringify(DATA)) === antes, "planilla vacía: cartel y no se pisa nada");
  await pa.reload();
  await pa.waitForFunction(() => leyendo === 0);
  ok(await pa.evaluate(() => DATA.gastos.length) === 5, "y la copia del celular sigue entera al volver a abrir");
  red.respuesta = "normal";
  await pa.evaluate(() => leerPlanilla());
  ok(!(await pa.$eval("#syncBanner", e => e.classList.contains("show"))), "cuando la planilla vuelve a andar, se va el cartel");

  // ===== 13. Se pierde la respuesta de un envío =====
  console.log("\n13. Se pierde la respuesta de un envío (la planilla sí guardó)");
  red.perderPost = 1;
  await pa.click("#openVenta");
  await pa.fill("#fCantidad", "1");
  await pa.selectOption("#fCanal", "WhatsApp");
  await pa.click("#formSave");
  await esperarQue(() => red.perderPost === 0);
  await pa.waitForFunction(() => !enviando);
  ok(await pa.evaluate(() => outbox.length) === 1 && hoja("Ventas").length === 1, "queda como pendiente aunque la planilla ya la tenga");
  await pa.evaluate(() => flushOutbox());
  await esperarSync(pa);
  ok(hoja("Ventas").length === 1, "al reintentar no se duplica");
  red.perderPost = 1;
  await pa.click("#recentList .edit-btn[data-tipo='venta']");
  await pa.click("#actEdit");
  await pa.fill("#fCantidad", "2");
  await pa.click("#formSave");
  await esperarQue(() => red.perderPost === 0);
  await pa.waitForFunction(() => !enviando);
  ok(await pa.evaluate(() => outbox.length) === 1, "(la edición quedó pendiente)");
  await pa.evaluate(() => leerPlanilla());
  ok(await pa.evaluate(() => outbox.length) === 0 && hoja("Ventas").length === 1 && hoja("Ventas")[0].Cantidad === 2, "al leer la planilla se descarta el pendiente que ya estaba (edición)");

  // ===== 14. Dos celulares =====
  console.log("\n14. El otro celular (Igna P)");
  const B = await nuevoCelular(browser, base, "#vincular=" + encodeURIComponent(EXEC) + "&quien=Igna%20P");
  const pb = B.page;
  await esperarSync(pb);
  ok((await texto(pb, "#whoChip")) === "Igna P", "el link con «Igna%20P» también sirve");
  ok((await texto(pb, "#iniVentas")) === (await texto(pa, "#iniVentas")) && (await pb.evaluate(() => DATA.gastos.length)) === 5, "ve lo mismo que el celular de Igna B");
  await pb.click("#openGasto");
  await pb.selectOption("#fFamilia", "Logística de producción");
  await pb.fill("#fMonto", "15000");
  await pb.click('#socioToggle [data-socio="Igna P"]');
  await pb.click("#formSave");
  await esperarSync(pb);
  // El otro celular vuelve a la app: relee la planilla.
  await pa.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await esperarSync(pa);
  ok((await texto(pa, "#recentList")).includes("Logística de producción"), "lo que carga Igna P le aparece a Igna B");

  // ===== 15. Formulario abierto mientras llegan datos =====
  console.log("\n15. Llegan datos con un formulario abierto");
  await pa.click("#openVenta");
  await pa.fill("#fCantidad", "4");
  await pa.selectOption("#fCanal", "MercadoLibre");
  await pa.selectOption("#fPago", "Mercado Pago");
  // Mientras tanto, el otro celular agrega un canal.
  await pb.click('.tab-btn[data-tab="config"]');
  await pb.click('[data-target="bodyCanales"]');
  await pb.fill("#newCanal", "Feria");
  await pb.click("#addCanal");
  await esperarSync(pb);
  await pa.evaluate(() => leerPlanilla());
  await pa.waitForFunction(() => leyendo === 0);
  const opciones = await pa.$$eval("#fCanal option", os => os.map(o => o.value));
  ok(opciones.includes("Feria"), "la lista de canales se actualiza con el formulario abierto");
  ok(await pa.$eval("#fCanal", e => e.value) === "MercadoLibre" && await pa.$eval("#fPago", e => e.value) === "Mercado Pago" && await pa.$eval("#fCantidad", e => e.value) === "4",
    "lo elegido no se borra (canal, forma de cobro y cantidad)");
  await pa.click("#formCancel");

  // ===== 16. Historial y filtros =====
  console.log("\n16. Historial con filtros");
  await pestaña(pa, "historial");
  const total = await texto(pa, "#histCount");
  await pa.click('#chipsTipo [data-value="gasto"]');
  ok((await texto(pa, "#histCount")) === "6 movimientos con estos filtros", "filtro Gastos: 6");
  await pa.click('#chipsPersona [data-value="Igna P"]');
  ok((await texto(pa, "#histCount")) === "3 movimientos con estos filtros" && (await texto(pa, "#histGastos")) === "$38.000", "Gastos de Igna P: 3, $38.000");
  await pa.selectOption("#hFamilia", "Publicidad");
  ok((await texto(pa, "#histCount")) === "2 movimientos con estos filtros", "y de Publicidad: 2");
  await captura(pa, "08-historial");
  await pa.click("#clearFilters");
  ok((await texto(pa, "#histCount")) === total, "«Limpiar filtros» vuelve a mostrar todo (" + total + ")");
  await pa.selectOption("#hProducto", "mesa-de-luz");
  ok((await texto(pa, "#histCount")) === "3 movimientos con estos filtros", "filtro por producto: la venta y los 2 de stock de la Mesa de luz");
  await pa.click("#clearFilters");

  // ===== 17. Config =====
  console.log("\n17. Config");
  await pestaña(pa, "config");
  await pa.click('[data-target="bodyFamilias"]');
  await pa.click('.mover[data-valor="Logística de entregas"]');
  await esperarSync(pa);
  const cfg = hoja("Config");
  ok(cfg.some(r => r.Lista === "familias_produccion" && r.Valor === "Logística de entregas") && !cfg.some(r => r.Lista === "familias_mes" && r.Valor === "Logística de entregas"),
    "pasar una familia a producción queda en la planilla");
  await pa.click('.mover[data-valor="Logística de entregas"]');
  await pa.click('[data-target="bodyProveedores"]');
  await pa.fill("#newProveedor", "Aserradero Norte");
  await pa.click("#addProveedor");
  const provs = await pa.$$eval("#proveedoresList .name", els => els.map(e => e.textContent));
  ok(provs.join() === "Aserradero Norte,Chapas Sur", "proveedores en orden alfabético");
  await captura(pa, "09-config");
  await esperarSync(pa);

  // ===== 18. Números y fechas =====
  console.log("\n18. Números con formato argentino y fecha local");
  await pestaña(pa, "inicio");
  await pa.click("#openGasto");
  await pa.click("#fMonto");
  await pa.keyboard.type("100006,29");
  ok(await pa.$eval("#fMonto", e => e.value) === "100.006,29", "100006,29 se ve como 100.006,29");
  await pa.fill("#fMonto", "");
  await pa.keyboard.type("1234.5");
  ok(await pa.$eval("#fMonto", e => e.value) === "1.234,5", "si el teclado solo tiene punto, el punto se toma como coma");
  ok(await pa.evaluate(() => parseNum("100.006,29")) === 100006.29, "se guarda como número");
  await pa.click("#formCancel");
  const C = await nuevoCelular(browser, base, "#vincular=" + EXEC);
  await C.page.clock.setFixedTime(new Date("2026-12-08T02:30:00Z")); // 23:30 del 7 en Argentina
  ok(await C.page.evaluate(() => todayStr()) === "2026-12-07", "a las 23:30 la fecha sigue siendo la del día (hora del celular)");
  ok(await C.page.$eval("#whoOverlay", e => e.classList.contains("open")), "sin «quien» en el link, pregunta de quién es el celular");
  await C.page.click('#whoOverlay [data-who="Igna P"]');
  ok(await C.page.evaluate(() => localStorage.getItem("deco_persona")) === "Igna P", "y lo recuerda");

  // ===== 19. Apps Script sin actualizar =====
  console.log("\n19. Apps Script de la planilla sin actualizar (versión 1)");
  red.respuesta = "v1";
  await pa.evaluate(() => leerPlanilla());
  await pa.waitForFunction(() => leyendo === 0);
  ok((await texto(pa, "#syncBanner")).includes("Falta actualizar el Apps Script"), "avisa que falta actualizar el Apps Script");
  red.demoraGet = 3000;
  await pa.reload();
  ok((await texto(pa, "#syncBanner")).includes("Falta actualizar el Apps Script"), "el aviso sigue al volver a abrir (antes de leer la planilla)");
  red.demoraGet = 0;
  await pa.waitForFunction(() => leyendo === 0, null, { timeout: 8000 });
  await pestaña(pa, "productos");
  await pa.click(".prod-card .edit-btn");
  await pa.click("#actEdit");
  ok(await pa.$eval("#pUnidades", e => e.value) === "1", "sin la columna nueva, las unidades se toman como 1");
  await pa.fill("#pUnidades", "4");
  await pa.click("#prodSave");
  ok(await pa.$eval("#prodErr", e => e.style.display === "block" && e.textContent.includes("actualizar el Apps Script")), "no deja guardar más de 1 unidad por tanda y explica por qué");
  ok(await pa.$eval("#prodOverlay", e => e.classList.contains("open")), "y el formulario queda abierto");
  await pa.click("#prodCancel");
  red.respuesta = "normal";
  await pa.evaluate(() => leerPlanilla());
  await pa.waitForFunction(() => leyendo === 0);
  ok(!(await pa.$eval("#syncBanner", e => e.classList.contains("show"))), "con el Apps Script nuevo se va el aviso");
  ok(await pa.evaluate(() => DATA.productos[0].unidades) === 10, "y vuelven las 10 unidades de la planilla");

  // ===== Cierre =====
  const errores = pa.errores.concat(pb.errores, C.page.errores);
  ok(errores.length === 0, "sin errores de JavaScript" + (errores.length ? ": " + errores.join(" | ") : ""));
  ok(hoja("Ventas").length === 1 && hoja("Gastos").length === 6 && hoja("Stock").length === 2 && hoja("Productos").length === 1, "la planilla final no tiene nada duplicado");
  console.log("\n(planilla: " + red.gets + " lecturas y " + red.posts + " envíos)");

  if (CAPTURAS) {
    // Capturas extra para Ignacio
    await pestaña(pa, "productos");
    await esperarSync(pa);
    await captura(pa, "03-productos");
    await pa.click(".ver-costo");
    await captura(pa, "03b-ver-costo");
    await pestaña(pa, "inicio");
    await captura(pa, "10-inicio");
  }

  await browser.close();
  srv.close();
  console.log(fallas ? "\n" + fallas + " PRUEBAS FALLARON" : "\nTodas las pruebas de la app pasaron");
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
