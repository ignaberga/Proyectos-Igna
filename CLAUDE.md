# CLAUDE.md — Proyectos de Ignacio

Repositorio personal de Ignacio. Cada proyecto va en su propia carpeta.

## Cómo trabajar con Ignacio

- Ignacio es contador y **no programa**: Claude hace los cambios y él los
  prueba en el celular. Explicaciones en castellano rioplatense, simple y sin
  jerga técnica.
- Preguntar antes de hacer cambios grandes. Si algo puede perder datos
  cargados, avisarlo primero.
- Probar los cambios en Chromium (Playwright) antes de subirlos, simulando la
  planilla, incluido el caso sin señal.

## `viaje/` — Gastos del viaje (octubre 2026)

App de gastos compartidos para un viaje de Gastón, David e Ignacio. Basada en
la app de La Emilia (repo `ignaberga/LA-EMILIA-SAS`): mismo esquema de un solo
`index.html` sin dependencias, planilla de Google como base de datos vía
Apps Script, cola de pendientes para cargar sin señal y link de instalación
`#vincular=<exec>&quien=<persona>`.

- Personas fijas: `Gastón`, `David`, `Ignacio` (constante `PEOPLE`). En el
  link de instalación `quien` va sin tilde (`Gaston`).
- Cada movimiento: `id, fecha, tipo ("gasto" | "pago"), descripcion,
  categoria, moneda ("ARS" | "BRL" | "USD"), monto, cambio, pago (quién
  pagó), participantes (array), cargo`.
- Un gasto se divide en partes iguales entre `participantes`. Un `pago` es una
  transferencia entre dos: `pago` le paga a `participantes[0]`.
- **Moneda base: pesos (ARS).** Saldos y estado de cuenta en pesos. `cambio` =
  pesos por 1 real o por 1 dólar (en ARS, 1). Es **opcional**: Ignacio lo pone
  después (por ejemplo con el cambio del cierre de la tarjeta). Sin cambio queda
  `cambio: 0` y ese gasto se lleva aparte, con su propio estado de cuenta en su
  moneda, hasta que se lo pongan con el lápiz → Editar. No se precarga ningún
  cambio. El formulario de gasto viene en R$; el de pago, en AR$.
- Categorías configurables desde Config (lista desplegable en el formulario),
  compartidas por la planilla (hoja `Config`, filas `categorias | valor`).
- Acciones al Apps Script: `GET ?action=get_all` → `{version, gastos:[...],
  categorias:[...]}`; `POST add`, `delete`, `config_add` y `config_remove`
  (repetibles sin duplicar). Editar = `delete` + `add` con el mismo ID.
- `get_all` devuelve `version` (hoy 3). Un Apps Script anterior a la 3 tomaba
  los reales como base (cambio siempre 1): con él la app muestra un cartel y
  no deja cargar gastos en reales.
- Claves de `localStorage` con prefijo `viaje_`.

## `recibos/` — Recibos de sueldo (Apps Script en Google Sheets)

Un solo archivo `Codigo.gs` que Ignacio pega en Extensiones → Apps Script de
una planilla. Menú "Recibos": Preparar planilla (crea las hojas que falten con
ejemplos; nunca pisa hojas existentes), Calcular liquidación, Generar recibos
en PDF, Agregar empleados a Novedades, Limpiar novedades (pide confirmación),
Actualizar planilla (SAC y FAL) (pone al día una planilla vieja; pide
confirmación, idempotente, no toca Empleados/Novedades/Escalas/Parámetros).

- Modelo: empresa gastronómica, UTHGRA CCT 389/04. Jornada completa 48 hs;
  todo se prorratea por horas semanales del empleado.
- Las hojas se leen por el **título** de las columnas (normalizado: mayúsculas,
  sin tildes, `_`), no por posición.
- Cada concepto: Monto = Base × Cantidad × Porcentaje, con fórmulas de texto
  (`compilarFormula_`): números con coma, `%`, variables, `[código]`, SI/MIN/
  MAX/REDONDEAR/ABS con `;`. Cada columna de Novedades es una variable, y
  también cada columna extra de Empleados. `MODALIDAD` = número inicial de la
  modalidad de contratación; `RIFL` = 1 si es 710 (Ley 27.802: contribuciones
  5010–5040 reducidas). `DIAS_ANTES_INGRESO` prorratea el sueldo del mes de ingreso.
- SAC: Empresa "Tipo de liquidación" = Mensual | SAC; Conceptos columna
  "Liquidación" = Mensual | SAC | Todas (vacío = Todas). Variables `SAC`,
  `DIAS_SEMESTRE`, `DIAS_SAC`, `MEJOR_REMUNERACION` (Novedades o, si no,
  `REM_MENSUAL` = mes completo teórico con la escala actual). 2520 entero,
  2525 proporcional por días; detracción al 50%; sin 5350/5400.
- FAL (desde dic. 2026): 5010–5040 = 9,27/1,37/4,05/0,81% + 5070 FAL 2,5%
  (rubro propio). RIFL paga FAL aparte. Se probó contra el SAC 2da cuota
  2026 de otra empresa: igual al centavo (con la mejor remuneración cargada).
- El motor (`liquidar_`) no toca la planilla, para poder probarlo en Node.
  Se probó contra los 21 recibos de noviembre 2026 de la empresa modelo: igual
  al centavo. **Esos datos reales (nombres, CUIL) no van al repositorio.**
- PDF: el diálogo muestra los recibos en HTML, los pasa a imagen con
  html2canvas + jsPDF (cdnjs) y manda el PDF a `guardarPdf` para guardarlo en
  Drive. Sandbox sin cdnjs: probar sirviendo las librerías de npm con
  `page.route`.
- Pendiente: vacaciones e historial de meses (para sacar solo la mejor remuneración).

## Reglas firmes

- **La dirección `/exec` del Apps Script nunca va en el repositorio** (ni
  código, ni commits). El repo se publica en GitHub Pages.
- Una respuesta vacía o incompleta de la planilla nunca pisa los datos del
  celular.
- Textos de la app en castellano rioplatense y con tildes.
