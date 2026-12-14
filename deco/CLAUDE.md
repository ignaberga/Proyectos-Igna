# CLAUDE.md — Deco Dign's

## Qué es

Deco Dign's (hasta el 14/12/2026 se llamaba Deco Igna's) es un
emprendimiento nuevo de muebles de decoración. Lo llevan
dos socios que se llaman Ignacio: en la app son **"Igna B"** e **"Igna P"**.
El primer modelo es la **Mesa de luz**.

La app sirve para cargar ventas, gastos y stock desde el celular y ver el
estado de resultados del mes. Está basada en la app de La Emilia
(repo `ignaberga/LA-EMILIA-SAS`), pero no tiene nada propio de La Emilia.

## Cómo trabajar con Ignacio (Igna B)

- Es contador y **no sabe programar**: Claude hace todos los cambios y él los
  prueba en el celular. Explicaciones en castellano rioplatense simple, sin
  jerga técnica.
- **Antes de cambiar código o publicar, explicar qué se va a hacer y esperar
  su OK.** Si hay decisiones, dar opciones (A/B/C) con pros y contras y una
  recomendación.
- Probar cada cambio con Playwright simulando la planilla (con señal, sin
  señal y con la planilla lenta) antes de publicar. Ver "Pruebas".
- Si algo puede hacer perder datos cargados, avisarlo primero y claro.
- Mantener al día este archivo, sobre todo el historial de decisiones.

## Archivos

- `index.html`: toda la app (HTML, CSS y JS) en un solo archivo, sin
  librerías ni build. Se instala como ícono en el celular ("Agregar a
  inicio"). No es app de tienda.
- `icono-180.png`, `icono-192.png`: ícono de la pantalla de inicio (una mesa
  de luz con velador).
- `apps-script/Code.gs`: copia de respaldo del Apps Script de la planilla.
  El que funciona de verdad está pegado en la planilla (Extensiones → Apps
  Script) y lo actualiza Ignacio a mano: pegar, guardar e **Implementar →
  Gestionar implementaciones → lápiz → Nueva versión** (nunca "Nueva
  implementación", que cambia el link). Mantener este archivo igual al de la
  planilla.
- `pruebas/`: planilla falsa que corre el `Code.gs` real y las pruebas.
- `README.md`: pasos para Ignacio (crear la planilla, publicar, instalar).

## Dónde se publica

Carpeta `deco/` del repo `ignaberga/Proyectos-Igna` (público). GitHub Pages
publica la rama `claude/trip-expense-app-w8ahu1` (la principal del repo), así
que la app queda en `https://ignaberga.github.io/Proyectos-Igna/deco/`.
**Esa dirección no se cambia nunca**: para el navegador sería otro sitio y
cada celular perdería su copia y su vínculo. Publicar = llevar los cambios a
esa rama, y solo con el OK de Ignacio.

Todas las apps de `ignaberga.github.io` comparten el mismo lugar de guardado
en el navegador: por eso todas las claves llevan el prefijo `deco_`.

## Cómo funcionan los datos

- La **planilla de Google es la base de datos real**, compartida por los dos
  celulares. Cada celular guarda una copia (`deco_cache_v1`) para abrir al
  instante y funcionar sin señal.
- **Dirección `/exec`**: se guarda en el celular (`deco_planilla_url`) y
  viaja en el **link de instalación**
  `…/Proyectos-Igna/deco/#vincular=<dirección /exec>&quien=IgnaB` (o
  `IgnaP`). Ese link queda grabado en el ícono, así el celular no se
  desvincula nunca. `quien` va **sin espacio** (WhatsApp corta los links con
  espacios); la app acepta `IgnaB`, `Igna%20B`, `Igna+B` o `B`. La persona
  del link solo se toma la primera vez; después manda Config. No agregar un
  manifest con `start_url` ni borrar el `#…` de la dirección.
- Los links de instalación **no se generan dentro de la app**: los arma
  Claude por el chat cuando Ignacio pasa la dirección `/exec`, y nunca se
  guardan en el repo.
- Cada celular recuerda quién lo usa (`deco_persona`: `Igna B` o `Igna P`).
  Si no vino en el link, lo pregunta al abrir.

### Lo que se guarda

| Hoja | Columnas (la app las lee por el título) |
|---|---|
| Ventas | ID, Fecha, Producto, Cantidad, Precio unitario, Total, Costo unitario, Costo total, Canal, Forma de cobro, Cargó, Nota, ProductoID, Rev |
| Gastos | ID, Fecha, Familia, Clase, Proveedor, Monto, Forma de pago, Gastó, Cargó, Nota, Rev |
| Stock | ID, Fecha, Tipo, Producto, Cantidad, Motivo, Cargó, ProductoID, Rev |
| Productos | ID, Nombre, Precio de venta, Costo por unidad, Componentes (JSON), Rev, Unidades por tanda |
| Config | Lista, Valor |

En la app, cada cosa es un objeto con estos campos:

- venta: `id, fecha, productoId, producto, cantidad, precio, total, costo,
  costoTotal, canal, formaPago, cargo, nota, rev`
- gasto: `id, fecha, familia, clase ("Producción" | "Del mes"), proveedor,
  monto, formaPago, socio (quién gastó), cargo, nota, rev`
- stock: `id, fecha, clase ("Producción" | "Ajuste"), productoId, producto,
  cantidad (+ entra / − sale), motivo, cargo, rev`
- producto: `id, nombre, precio, costo, componentes [{nombre, monto}], rev,
  unidades`. `monto` de cada componente es **lo gastado en toda la tanda** y
  `unidades` es cuántas salen de esa tanda; `costo` = suma de los montos ÷
  `unidades` (lo calcula la app al guardar). `unidades` vacío o 0 (productos
  de antes) cuenta como 1.
- listas de Config: `familias_produccion`, `familias_mes`, `proveedores`,
  `canales`, `formas_pago`.

`id` lo genera el celular (`<milisegundos>-<4 letras>`); `rev` cambia en
cada edición y sirve para saber si la planilla ya tiene la última versión.
`producto` en ventas y stock es una copia del nombre: lo que manda es
`productoId`. La Mesa de luz tiene el ID fijo `mesa-de-luz`, igual en la app
y en la planilla.

### Acciones con el Apps Script

- `GET ?action=get_all` → `{ok, version, ventas, gastos, stock, productos,
  listas}`. `version` hoy es **2**; subirla si cambia la forma de los datos.
  La app guarda la versión en su copia (`deco_cache_v1`). Con un Apps Script
  anterior a la 2 (sin "Unidades por tanda") muestra el cartel "Falta
  actualizar el Apps Script de la planilla" y no deja guardar productos con
  más de 1 unidad por tanda (se perderían las unidades); todo lo demás anda.
- `POST {action:"batch", ops:[…]}` → `{ok:true, hechos, datos}`, donde
  `datos` es lo mismo que `get_all` (así no hace falta otra lectura). Cada op:
  `{op:"add"|"edit", tipo, item}`, `{op:"delete", tipo, id}`,
  `{op:"config_add"|"config_remove", lista, valor}`; `tipo` es `venta`,
  `gasto`, `stock` o `producto`.
- Todo se puede repetir sin duplicar: `add` no agrega un ID que ya está,
  `delete` no falla si ya no está, `edit` = borrar la versión vieja y agregar
  la nueva con el mismo ID (en el script reemplaza la fila en su lugar).
- LockService en lecturas y escrituras. Escritura en bloque: primero lo que
  cambia en su lugar, después borra de abajo hacia arriba, al final agrega
  las filas nuevas de una vez. Solo toca las columnas de la app: Ignacio
  puede agregar columnas propias **a la derecha**.
- Las hojas y las listas iniciales se crean solas la primera vez.

### Fluidez (no romper)

1. Abre al instante con la copia del celular y trae la planilla por detrás.
   Nada de pantallas de "cargando" que bloqueen.
2. Guardar, editar y borrar se ven al instante (`hacer()`); el envío va por
   detrás.
3. Cola de pendientes (`deco_pendientes_v1`): se manda en orden, en tandas
   de hasta 50; sale de la cola solo lo que la planilla confirma con
   `{ok:true}`. Reintentos cada 30 s, al volver la señal (`online`) y al
   volver a la app (`visibilitychange`). Cartel "N cambios sin enviar".
4. Al leer la planilla (`aplicarLectura`): se descartan los pendientes que ya
   están (`yaEsta`), se aplican encima los que faltan, una respuesta
   incompleta o totalmente vacía **nunca pisa** lo del celular, y una lectura
   vieja que llega tarde se descarta (`readSeq` y `writeSeq`).
5. Una sola lectura (`get_all`) trae todo: al abrir, al volver a la app y
   cada 5 minutos.
6. Si llegan datos con un formulario abierto, se rearman las listas pero no
   se borra lo que el usuario ya eligió o escribió.
7. Fechas con la hora local del celular (`todayStr()`, nunca
   `toISOString`). Montos y cantidades en campos de texto con teclado
   numérico y formato argentino (`100.006,29`); se guardan como número.

## Cómo se calcula

- **Stock**: no se guarda, se calcula siempre = unidades que llegaron +
  ajustes − ventas. Así editar o borrar una venta lo corrige solo. Se puede
  vender con stock en 0 (queda en rojo como aviso).
- **Costo por unidad** de cada producto = lo gastado en la tanda (suma de
  los componentes: chapa, mano de obra, envío…) ÷ unidades que salen de esa
  tanda. Ejemplo: $750.000 ÷ 10 = $75.000. Con 1 unidad es la suma de los
  componentes, como antes. El formulario muestra el total de la tanda, las
  unidades, el costo y la ganancia por unidad mientras se escribe. La
  tarjeta del producto muestra solo nombre, stock, precio y ganancia por
  unidad; el detalle del costo se abre con "Ver costo" (con más de 1 unidad
  muestra también "Total de la tanda" y "÷ N unidades"). Cargar el costo de
  una tanda **no suma stock**: las unidades que llegan se cargan aparte con
  "Llegaron unidades".
- **Cada venta guarda el costo por unidad del día que se vendió** (decisión
  3A). Si después cambia el costo del producto, los meses pasados no se
  mueven. Al editar una venta, si el costo guardado es distinto del de hoy,
  aparece el botón "Usar el costo de hoy" (sirve para ventas cargadas antes
  de tener el costo).
- **Estado de resultados del mes** (costo de lo vendido, no por caja):
  Ventas − Costo de lo vendido (unidades × costo guardado en cada venta) =
  Resultado bruto − Gastos del mes = Resultado del mes.
- **Gastos de producción o del mes** (decisión 2A): la marca va en la
  familia (listas `familias_produccion` y `familias_mes` en Config). Al
  guardar un gasto, su `clase` se copia de la familia y queda guardada en el
  gasto: si después pasan una familia de un lado al otro, lo ya cargado no
  cambia. Los gastos de producción **no se restan** en el mes (ya están en el
  costo); se muestran aparte, solo como dato.
- "Lo que puso cada socio" = todos los gastos del mes (de producción y del
  mes) según "¿Quién gastó?".
- Inicio muestra el mismo resultado del mes, con Ventas y "Costo y gastos".

## Reglas firmes

- **La dirección `/exec` del Apps Script nunca va en el repositorio** (ni en
  el código, ni en commits, ni en issues). Es la llave de los datos y el repo
  es público. Las pruebas usan una dirección inventada.
- **Un solo `index.html`, simple y sin dependencias externas.**
- **No cambiar la forma en que se guardan los datos** (campos, columnas,
  claves `deco_…`, acciones del Apps Script) sin avisarle a Ignacio: puede
  romper la planilla o dejar datos huérfanos.
- **Actualizar la app nunca debe borrar datos.** No cambiar la dirección web.
- Una respuesta vacía o incompleta de la planilla nunca pisa los datos del
  celular.
- Ninguna sincronización puede borrar datos en forma masiva. Lo que carga uno
  le tiene que aparecer al otro y en la planilla.
- Textos de la app en castellano rioplatense y con tildes. Los valores ya
  guardados (familias, canales, etc.) no se renombran desde el código.
- Cada movimiento tiene un **lápiz** con Editar / Eliminar / Cancelar.
  **Borrar siempre pide "¿Estás seguro…?"** mostrando qué se borra.
- Un producto con ventas o stock cargados no se puede borrar.
- Al editar se conserva quién lo cargó originalmente.
- En iPhone, Safari y el ícono guardan los datos por separado, e iOS puede
  borrar datos de sitios poco usados: la planilla es la que manda.

## Pruebas

Desde la raíz del repo:

```bash
TZ=America/Argentina/Buenos_Aires node deco/pruebas/prueba-script.js
```

```bash
TZ=America/Argentina/Buenos_Aires node deco/pruebas/prueba-app.js /ruta/para/capturas
```

`prueba-script.js` prueba el Apps Script contra la planilla falsa.
`prueba-app.js` abre la app en Chromium con dos "celulares" y prueba: link
de instalación, productos, stock, ventas, gastos, costo congelado, editar y
borrar, sin señal, planilla lenta, lectura vieja que llega tarde, respuestas
rotas o vacías, respuesta de envío perdida (sin duplicar), formulario abierto
mientras llegan datos, filtros, Config, números y fecha local, costo por
tanda y Apps Script sin actualizar. Si se agrega algo, sumarle su prueba.

## Historial de decisiones

- **Diciembre 2026 — primera versión.**
  - Dónde vive: carpeta `deco/` de este repo (opción A). Ignacio preguntó por
    qué el repo es público: se le explicó que GitHub Pages gratis publica
    repos públicos enteros (no hay "carpeta pública en repo privado") y que
    no importa porque en el repo solo está el programa, no los datos ni la
    dirección `/exec`.
  - Gastos de producción o del mes: **2A**, la marca va en la familia.
    Logística se partió en "Logística de producción" (producción) y
    "Logística de entregas" (del mes). Se sumó "Comisiones" (del mes) para
    MercadoLibre / Mercado Pago.
  - Costo de lo vendido: **3A**, cada venta guarda el costo del día.
  - Roturas y muestras (punto 4): **Ignacio todavía no decidió**. Por ahora
    los ajustes de stock solo mueven el stock y no tocan el resultado.
    Opciones charladas: A) restan en el resultado al costo por unidad, en un
    renglón "Roturas y muestras"; B) solo bajan el stock (lo que hay hoy).
  - "¿Quién cobró?" en las ventas: **no** (punto 5). Van a definir una sola
    cuenta donde entra toda la plata.
  - Ventas: un producto por venta, con cantidad. **Sin cliente** (Ignacio dijo
    que no hace falta). Nota opcional.
  - Gastos: familia + proveedor (lista desplegable en orden alfabético, con
    "＋ Agregar proveedor nuevo…" sin ir a Config), monto, fecha, forma de
    pago, "¿Quién gastó?" obligatorio y sin marcar de entrada, nota.
  - Canal de venta obligatorio (lista: Instagram, MercadoLibre, WhatsApp,
    Recomendado, Otro). Formas de pago/cobro iniciales: Efectivo,
    Transferencia, Mercado Pago. Proveedores arrancan vacíos.
  - La Mesa de luz arranca con precio y costo en cero (Ignacio no pasó los
    montos): la tarjeta avisa "Falta cargar precio y costo".
  - Ajuste de stock: "Salen" / "Entran", cantidad y motivo obligatorio (atajos
    Rotura, Muestra, Corrección de conteo).
  - Historial: además de los filtros pedidos (familia, canal, producto, forma
    de pago) se agregó proveedor.
  - 8/12/2026: publicada con el OK de Ignacio (solo la carpeta `deco/`, en
    la rama de GitHub Pages). Ignacio creó la planilla y pasó la dirección
    `/exec`; los links de Igna B e Igna P se armaron por el chat.
- **8/12/2026 — Costo por tanda.** Ignacio pidió cargar lo gastado en toda
  la tanda (chapa, mano de obra, envío) y cuántas unidades salen, y que la
  app calcule el costo por unidad. Opciones: A) columna nueva "Unidades por
  tanda" en la hoja Productos (hay que actualizar el Apps Script, versión 2);
  B) guardar las unidades dentro del JSON de Componentes (sin tocar el
  script, pero escondido en la planilla). **Eligió A.** La columna va al
  final para que en la planilla ya creada se agregue sola a la derecha. Los
  productos de antes quedan con 1 unidad y el mismo costo. Las ventas ya
  cargadas mantienen su costo congelado (3A). No suma stock. Publicado el
  mismo día con el OK de Ignacio, que también avisó que actualizó el Apps
  Script de la planilla a la versión 2.
- **14/12/2026 — El emprendimiento pasa a llamarse "Deco Dign's"** (antes
  "Deco Igna's"; Ignacio lo escribió así). Cambia solo el nombre que se ve:
  arriba de la app, la pestaña del navegador y el nombre que propone el
  celular al agregar el ícono. No cambian la dirección web (`deco/`), los
  links de instalación, las claves `deco_…` ni la planilla. Publicado el
  mismo día con el OK de Ignacio.
  - El nombre debajo del ícono ya instalado lo pone el celular al agregarlo:
    sigue diciendo "Deco Igna's" hasta que lo vuelvan a agregar con su link
    de instalación (antes de borrar el ícono viejo, abrirlo con señal y
    fijarse que no quede ningún "cambio sin enviar").
  - El comentario de arriba de `apps-script/Code.gs` todavía dice "Deco
    Igna's" a propósito, para que siga igual al que está pegado en la
    planilla y no haya que pegarlo de nuevo solo por un comentario.
    Cambiarlo la próxima vez que haya que tocar el Apps Script.

## Ideas para más adelante (no ahora)

- Pedidos con seña.
- Precio sugerido según margen.
- Cuenta corriente entre socios (quién le debe a quién).
- Roturas y muestras en el resultado (ver punto 4 arriba).
- Ventas con varios productos distintos.
- Comparar lo gastado en producción contra el costo cargado de lo producido.
- IVA e impuestos.
- Que la página abra aunque no haya nada de señal (hoy los datos están en el
  celular, pero la página en sí necesita un mínimo de conexión para abrir).
