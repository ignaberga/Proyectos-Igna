# Recibos de sueldo

Planilla de Google que liquida los sueldos y arma los recibos en **un solo PDF**
(un recibo por página), que queda guardado en una carpeta de tu Drive.

Todo el programa está en un solo archivo: [`Codigo.gs`](Codigo.gs).

## Instalación (una sola vez)

1. Creá una planilla nueva en Google Sheets y ponele nombre (por ejemplo
   "Sueldos Empresa X").
2. Menú **Extensiones → Apps Script**.
3. Borrá lo que aparece escrito y pegá **todo** el contenido de `Codigo.gs`
   (en GitHub, abrí el archivo y tocá el botón de copiar).
4. Guardá (ícono del disquete) y cerrá esa pestaña.
5. Recargá la planilla. A los pocos segundos aparece el menú **Recibos**.
6. **Recibos → Preparar planilla.** La primera vez Google pide permiso:
   elegí tu cuenta → *Configuración avanzada* → *Ir a … (no seguro)* →
   *Permitir*. Aparece así porque el programa es tuyo y Google no lo revisó.
   Pide acceso a Drive para poder guardar los PDF.
7. Se crean las hojas con datos **de ejemplo**: reemplazalos por los reales.

> El menú Recibos funciona desde la computadora. En la aplicación de Sheets
> del celular no aparece.

## Las hojas

| Hoja | Qué tiene | Cuándo se toca |
|---|---|---|
| **Empresa** | Razón social, CUIT, domicilio, mes a liquidar, tipo de liquidación (Mensual o SAC), fecha de pago, último depósito de aportes, observaciones | Todos los meses (mes, fecha de pago y depósito) |
| **Parámetros** | Jornada completa (48 hs), detracción, ART fija, seguro de vida obligatorio | Cuando cambian |
| **Escalas** | Básico de **jornada completa** por categoría | Con cada paritaria |
| **Antigüedad** | Escala de años → porcentaje (CCT 389/04) | Casi nunca |
| **Empleados** | Legajo, CUIL, ingreso, categoría, horas semanales, grupo, etc. | Altas y bajas |
| **Conceptos** | Cómo se calcula cada concepto del recibo, y si va en el sueldo, en el aguinaldo o en los dos (columna Liquidación) | Cuando haga falta un concepto nuevo |
| **Novedades** | Feriados, licencias, ausencias, vacaciones, ART del mes; mejor remuneración para el SAC (opcional) | Todos los meses |
| **Liquidación** | El resultado, para controlar (y totales para el F.931) | La arma el programa |
| **Ayuda** | Cómo se escriben las fórmulas | — |

## Cada mes

1. **Empresa:** cambiá el mes, la fecha de pago y los datos del último depósito.
2. **Novedades:** cargá lo que pasó en el mes. Lo que queda vacío vale 0.
3. **Recibos → Calcular liquidación** y revisá la hoja Liquidación.
4. **Recibos → Generar recibos en PDF.** Se abre una ventana que arma el PDF
   y lo guarda en la carpeta de Drive que dice la hoja Empresa. Si ya había
   uno del mismo mes, el anterior va a la papelera de Drive.
5. Para empezar el mes siguiente: **Recibos → Limpiar novedades**.

## Aguinaldo (SAC)

1. **Empresa:** Tipo de liquidación = **SAC**, Mes = 6 (1ra cuota) o 12
   (2da cuota), y la fecha de pago.
2. **Novedades:** en la columna **Mejor remuneración** poné la mejor
   remuneración del semestre de cada empleado. Si la dejás vacía, se usa el
   remunerativo de un mes completo con la escala del mes que se liquida (sin
   feriados ni otras novedades).
3. **Calcular liquidación** y **Generar recibos en PDF** como siempre. El
   período sale "SAC 2da CUOTA 2026" y el PDF se llama así.
4. Volvé el Tipo de liquidación a **Mensual** para el sueldo del mes.

- Semestre completo: 2520 SAC = mejor remuneración / 2.
- Si entró en el semestre: 2525 SAC PROP = días desde el ingreso ×
  (mejor remuneración / 2 / días del semestre). Ingreso 01/11 → 61 días de 184.
- En el SAC la detracción de la base de contribuciones va al 50% y no van la
  ART fija (5350) ni el seguro de vida obligatorio (5400).
- Quien no tiene ningún concepto en el SAC (por ejemplo, el socio) no lleva
  recibo.

## Cómo calcula

- Sueldo = valor día × días. El valor día sale de la escala de jornada
  completa prorrateada por las **horas semanales** de cada empleado
  (por ejemplo 24 de 48).
- Diferencial de obra social por jornada parcial: 3% del remunerativo ×
  (48 / horas − 1). La contribución adicional (5,10% y 0,90%) se calcula sobre
  la jornada completa menos la contribución común.
- Detracción de la base de contribuciones: `DETRACCION × horas / 48` (al 50%
  en el SAC).
- Contribuciones SIPA desde diciembre 2026: 9,27% / 1,37% / 4,05% / 0,81%
  (5010 a 5040) más el **Fondo de Asistencia Laboral** 2,5% (5070), que tiene
  su propio rubro en el detalle del costo. Suman el mismo 18% de antes.
- Ingreso dentro del mes: el sueldo se paga por los días desde el ingreso
  (ingreso el 13 → 18 días de 30), y presentismo, complemento y antigüedad
  acompañan. Sale solo de la fecha de ingreso (variable `DIAS_ANTES_INGRESO`).
- Régimen de Incentivo para la Formalización Laboral (Ley 27.802): se detecta
  solo si la **Modalidad de contratación** empieza con `710` (o dice "Formalización
  Laboral"). En ese caso, las contribuciones 5010 a 5040 van al
  1,31% / 3% / 0,57% / 0,12% en vez de 9,27% / 1,37% / 4,05% / 0,81%, y
  el FAL 2,5% se paga aparte igual.
- Cualquier columna que se agregue a Empleados se puede usar en las fórmulas
  (SI = 1, NO o vacío = 0).
- El neto se redondea al peso con el concepto 9999 REDONDEO (no remunerativo).

Con estas reglas se reprodujeron al centavo los 21 recibos de noviembre 2026
de la empresa que se usó de modelo, y los netos de otra empresa con un
empleado en el RIFL. El SAC 2da cuota 2026 de una tercera empresa (con FAL y
un empleado que entró el 01/11) también dio igual al centavo.

## Actualizar el programa

Si hay una versión nueva de `Codigo.gs`, se pega de nuevo en Apps Script
reemplazando todo. Las hojas y los datos cargados no se tocan.

Una planilla armada antes del SAC se pone al día con **Recibos → Actualizar
planilla (SAC y FAL)**: pide confirmación, agrega la fila "Tipo de
liquidación", la columna "Liquidación" de Conceptos, los conceptos 2520, 2525
y 5070, cambia los porcentajes de 5010 a 5040 y rehace la hoja Ayuda. No toca
Empleados, Novedades, Escalas ni Parámetros, y si se usa dos veces no repite
nada. Para cargar la mejor remuneración a mano, agregá en Novedades una
columna con el título **Mejor remuneración**.
