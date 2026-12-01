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
| **Empresa** | Razón social, CUIT, domicilio, mes a liquidar, fecha de pago, último depósito de aportes, observaciones | Todos los meses (mes, fecha de pago y depósito) |
| **Parámetros** | Jornada completa (48 hs), detracción, ART fija, seguro de vida obligatorio | Cuando cambian |
| **Escalas** | Básico y remuneración asignada de **jornada completa** por categoría | Con cada paritaria |
| **Antigüedad** | Escala de años → porcentaje (CCT 389/04) | Casi nunca |
| **Empleados** | Legajo, CUIL, ingreso, categoría, horas semanales, grupo, etc. | Altas y bajas |
| **Conceptos** | Cómo se calcula cada concepto del recibo | Cuando haga falta un concepto nuevo |
| **Novedades** | Feriados, licencias, ausencias, vacaciones, ART del mes | Todos los meses |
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

## Cómo calcula

- Sueldo = valor día × días. El valor día sale de la escala de jornada
  completa prorrateada por las **horas semanales** de cada empleado
  (por ejemplo 24 de 48).
- Diferencial de obra social por jornada parcial: 3% del remunerativo ×
  (48 / horas − 1). La contribución adicional (5,10% y 0,90%) se calcula sobre
  la jornada completa menos la contribución común.
- Detracción de la base de contribuciones: `DETRACCION × horas / 48`.
- El neto se redondea al peso con el concepto 9999 REDONDEO (no remunerativo).

Con estas reglas se reprodujeron al centavo los 21 recibos de noviembre 2026
de la empresa que se usó de modelo.

## Actualizar el programa

Si hay una versión nueva de `Codigo.gs`, se pega de nuevo en Apps Script
reemplazando todo. Las hojas y los datos cargados no se tocan.
