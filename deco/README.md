# Deco Igna's — ventas, gastos y stock

App para que Igna B e Igna P carguen desde el celular las ventas, los gastos y
el stock de Deco Igna's, y vean el resultado del mes. Es un solo archivo,
`index.html`, sin instalación ni servidor.

**Dirección de la app:** https://ignaberga.github.io/Proyectos-Igna/deco/

## Dónde viven los datos

En una **planilla de Google** que es la base de datos compartida. Los dos
celulares leen y escriben ahí, así ven lo mismo. Cada celular guarda además
una copia para abrir al instante y seguir cargando sin señal: lo que se carga
sin señal queda como pendiente (cartel amarillo "N cambios sin enviar") y se
manda solo cuando vuelve la conexión.

La conexión es la dirección de la aplicación web de Apps Script (la que
termina en `/exec`). **Esa dirección es la llave de los datos y nunca va en
este repositorio**: se comparte solo por mensaje directo.

## 1. Crear la planilla (una sola vez)

1. Entrá a [sheets.new](https://sheets.new) con tu cuenta de Google. Se crea
   una planilla nueva: ponele de nombre **Deco Igna's - datos**.
2. Menú **Extensiones → Apps Script**. Se abre otra pestaña.
3. Borrá todo lo que hay en `Code.gs` y pegá el contenido completo de
   [`apps-script/Code.gs`](apps-script/Code.gs). Tocá el disquete para guardar.
4. Arriba a la derecha: **Implementar → Nueva implementación**.
   - En el engranaje de "Seleccionar tipo", elegí **Aplicación web**.
   - **Ejecutar como:** Yo.
   - **Quién tiene acceso:** Cualquier usuario.
   - Tocá **Implementar** y autorizá los permisos que pide Google (si dice
     "Google no verificó esta app", tocá "Configuración avanzada" → "Ir a…").
5. Copiá la **URL de la aplicación web** (termina en `/exec`) y pasásela a
   Claude por el chat. Claude te devuelve los dos links de instalación.

La primera vez que la app se conecta, la planilla crea sola las hojas
Ventas, Gastos, Stock, Productos y Config, con la Mesa de luz y las listas
iniciales.

En la planilla podés mirar, filtrar y hacer tablas dinámicas. No cambies los
títulos de las columnas ni las columnas ID y Rev. Si querés agregar columnas
propias (fórmulas, notas), ponelas a la derecha de las que ya están.

## 2. Instalar en cada celular (una sola vez)

1. Cada uno recibe por WhatsApp **su** link de instalación. Tiene esta forma:

   `https://ignaberga.github.io/Proyectos-Igna/deco/#vincular=<dirección /exec>&quien=IgnaB`

   (al final `IgnaB` o `IgnaP`, sin espacio). Lleva adentro la llave de la
   planilla: solo por mensaje directo.
2. Abrí ese link y, **desde esa misma página**, agregala a la pantalla de inicio:
   - **iPhone:** en Safari, Compartir → Agregar a inicio. Si se abrió dentro
     de WhatsApp, primero tocá el ícono de Safari para abrirlo ahí.
   - **Android:** en Chrome, menú de tres puntos → Agregar a pantalla principal.
3. Listo: el ícono queda conectado a la planilla y sabe de quién es el
   celular. No hay que pegar nada nunca más.

## Actualizar el Apps Script (si Claude lo cambia)

Pegar el `Code.gs` nuevo, guardar e ir a **Implementar → Gestionar
implementaciones → lápiz → Versión: Nueva versión → Implementar**. Nunca
"Nueva implementación": eso cambia el link y habría que reinstalar en los dos
celulares.

Si la app muestra el cartel **"Falta actualizar el Apps Script de la
planilla"**, es que hay un `Code.gs` nuevo para pegar. Mientras tanto todo
sigue andando y no se pierde nada.

## Actualizar la app

La app se actualiza sola: la versión nueva llega a los celulares la próxima
vez que la abren (puede tardar unos diez minutos). **Actualizar la app no
borra datos.**
