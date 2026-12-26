# Avance · seguimiento corporal

Aplicación web para seguir peso, medidas corporales (cintura, espalda, piernas, brazos) actividad física diaria (pasos, minutos de pesas, horas de karate), horas de sueño y ayunos. Funciona 100 % en el navegador: no tiene backend ni cuentas, no envía datos a ningún servidor y funciona sin conexión.

**Demo:** https://alexevh.github.io/fitness-tracker/

## Funcionalidades

- **Dashboard**: peso actual, cambio desde el inicio, progreso hacia el objetivo, ritmo necesario, tendencia de 4 semanas (regresión lineal), proyección de fecha, comparación con el plan e IMC. Incluye gráficos interactivos de peso (con promedio de 7 días y línea del plan), medidas corporales y actividad, y un resumen semanal con metas.
- **Actividad entre mediciones**: agrupa los periodos entre pesajes (cada medición, ≥ 7 o ≥ 14 días) y suma la actividad de cada periodo. Muestra un gráfico de dispersión, la correlación de Pearson para cada actividad, una comparación por tercios y la cobertura de registro. Siempre aclara que correlación no implica causalidad.
- **Sueño**: horas dormidas la noche anterior, en el registro diario de actividad, con meta por noche, gráfico diario con promedio de 7 días, resumen semanal y correlación con el cambio de peso.
- **Mediciones** y **Actividad**: CRUD completo con validación, detección de fechas duplicadas, edición, borrado con deshacer, filtros por rango y un mapa de calor de pasos.
- **Ayuno**: cronómetro con anillo de progreso para el ayuno en curso (empezar ahora, "ya empecé antes", corregir inicio, cambiar la meta, terminar o descartar), aviso opcional al cumplir la meta mientras la app esté abierta, estadísticas (promedio, más largo, metas cumplidas, racha), gráfico de horas por día e historial con CRUD. La meta puede ser de 1 h hasta una semana (atajos de 12 h a 7 días o un valor libre). Valida superposiciones, un solo ayuno en curso y una duración máxima de 10 días. Las horas de ayuno también entran en el análisis entre pesajes.
- **Viaje a Mordor**: desafío mensual de caminata sobre un mapa de la Tierra Media dibujado en SVG para esta app (pergamino, cordilleras, bosques, ríos, rosa de los vientos). Cada mes se elige el destino entre todos los lugares del mapa (37), agrupados en diez caminos desde Hobbiton: el camino del Anillo, el Río Grande y la Puerta Negra (Rauros, las Ciénagas, Barad-dûr), Osgiliath, Dol Guldur, Gondor hasta el mar (Pelargir, Dol Amroth), las tierras de Rohan, la Montaña Solitaria, el antiguo Reino del Norte (Fornost, Annúminas), el Bosque Viejo y los Puertos Grises. El recorrido desde Hobbiton equivale a la meta del mes (en km o pasos) y las paradas se reparten en proporción. Avanza con los pasos del registro diario de Actividad (km = pasos ÷ pasos por kilómetro, 1.300 por defecto); también se pueden cargar los pasos del reloj desde la vista, y corregir un día reemplaza sus pasos sin sumarlos dos veces. Muestra la ruta recorrida, la posición actual, lugares visitados y pendientes, una ilustración y un texto por parada, y una celebración al llegar. El mapa se desplaza y amplía con el mouse, el teclado o los dedos. Cada mes guarda el destino, la meta y el factor con que se calculó.
- **Recompensas**: puntos por evaluación semanal (lunes a domingo), canje por recompensas propias y niveles según el peso.
  - *Semana*: las acciones verificables se calculan solas con los registros (pesaje, perímetros, 3 sesiones de pesas, karate a 15 pts por sesión hasta 3, promedio de pasos ≥ meta con al menos 4 días anotados); el plan alimentario y la hidratación se confirman con una casilla. Bonificaciones: bajar ≥ 1 kg (35), ≥ 0,5 kg (20) o mantener el peso (10), comparando el promedio semanal con el de la última semana anterior con pesajes, solo la mayor; cintura −1 cm (30); cada 4 semanas seguidas con pesaje (100). Cada semana se cierra una sola vez y nunca resta puntos.
  - *Catálogo*: ABM de recompensas (nombre, descripción, categoría, costo) agrupadas por categoría, canje con verificación de saldo y deshacer.
  - *Progresión*: 5 niveles con nombre y umbral de peso configurables (por defecto: Gordo mórbido por encima de 99 kg, Gordo ≤ 98,99, Gordito ≤ 89,99, En forma ≤ 84,99 y Flaco ≤ 79,99; los umbrales vacíos se reparten entre el peso inicial y el objetivo). El nivel actual sale del último pesaje y puede retroceder; los niveles alcanzados quedan como hitos con su fecha.
  - *Resumen*: saldo, nivel, peso actual y objetivo, progreso al siguiente nivel, recompensas alcanzables e historial de movimientos.
- **Objetivos**: peso y fecha de inicio, peso y fecha objetivo, altura, y metas de pasos, pesas, karate, sueño y horas de ayuno. Avisa si el ritmo planificado supera el 1 % del peso corporal por semana.
- **Datos**: respaldo JSON, exportación CSV (separador `;`, coma decimal, fechas DD/MM/AAAA), importación JSON/CSV con modo combinar o reemplazar, datos de ejemplo y borrado total.
- Interfaz en español, kg/cm, fechas DD/MM/AAAA, tema claro/oscuro automático, responsive, navegable con teclado (los gráficos se recorren con las flechas) y PWA instalable con service worker.

## Imágenes

Algunas paradas del viaje usan una imagen en lugar de la ilustración dibujada (`WM.PHOTOS` en `js/walkmap.js`, archivos en `css/images/`):

- **Amon Sûl**: *Dunluce Castle, County Antrim, Ireland*, fotocromo de la Photochrom Print Collection (Library of Congress, LCCN 2002717364). Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dunluce_Castle._County_Antrim,_Ireland-LCCN2002717364.tif).
- **Rivendel**: *Lauterbrunnen Valley with Staubbach, Bernese Oberland, Switzerland*, fotocromo de la Photochrom Print Collection (Library of Congress, LCCN 2001701212). Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lauterbrunnen_Valley_with_Staubbach,_Bernese_Oberland,_Switzerland-LCCN2001701212.jpg).
- **Bree**: imagen generada con IA para esta app.
- **Hobbiton**: foto aportada por el autor.

## Uso local

No requiere build. Serví la carpeta con cualquier servidor estático:

```bash
npm start            # npx serve en http://localhost:5173
# o
python -m http.server 5173
```

Abrir `index.html` directamente (`file://`) también funciona, pero sin modo offline, porque el service worker necesita http(s).

## Pruebas

```bash
npm test
```

Prueban la lógica sin interfaz (fechas, números, validación, CRUD, import/export, análisis y recompensas) con `node:test`, sin dependencias.

## Estructura

```
index.html            Estructura de las siete vistas
css/styles.css        Estilos
js/utils.js           Fechas, números en español y estadística
js/rewards.js         Puntuación semanal, saldo de puntos y niveles por peso
js/walk.js            Viaje mensual: progreso, paradas y conversión de pasos a km
js/walkmap.js         Mapa SVG de la Tierra Media e ilustraciones de las paradas
js/store.js           localStorage, validación, CRUD, JSON/CSV, datos de ejemplo
js/analytics.js       Tendencia, objetivo, periodos y correlaciones
js/charts.js          Gráficos SVG interactivos propios
js/app.js             Navegación, formularios y renderizado
sw.js                 Caché offline
```

## Despliegue

Cada push a `main` corre las pruebas y publica el sitio en la rama `gh-pages` (`.github/workflows/deploy.yml`). En **Settings → Pages** del repositorio, la fuente debe ser *Deploy from a branch*, rama `gh-pages`, carpeta `/ (root)`.

Los datos se guardan en el `localStorage` del navegador y del dominio donde se abre la app. Exportá un respaldo JSON de vez en cuando.
