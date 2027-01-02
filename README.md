# Fitness Tracker · seguimiento corporal

Aplicación web para seguir peso, medidas corporales (cintura, espalda, piernas, brazos) actividad física diaria (pasos, minutos de pesas, horas de karate), horas de sueño y ayunos. Funciona 100 % en el navegador: no tiene backend ni cuentas, no envía datos a ningún servidor y funciona sin conexión.

**Demo:** https://alexevh.github.io/fitness-tracker/

## Funcionalidades

- **Dashboard**: peso actual, cambio desde el inicio, progreso hacia el objetivo, ritmo necesario, tendencia de 4 semanas (regresión lineal), proyección de fecha, comparación con el plan e IMC. Incluye gráficos interactivos de peso (con promedio de 7 días y línea del plan), medidas corporales y actividad, y un resumen semanal con metas.
- **Actividad entre mediciones**: agrupa los periodos entre pesajes (cada medición, ≥ 7 o ≥ 14 días) y suma la actividad de cada periodo. Muestra un gráfico de dispersión, la correlación de Pearson para cada actividad, una comparación por tercios y la cobertura de registro. Siempre aclara que correlación no implica causalidad.
- **Sueño**: horas dormidas la noche anterior, en el registro diario de actividad, con meta por noche, gráfico diario con promedio de 7 días, resumen semanal y correlación con el cambio de peso.
- **Mediciones** y **Actividad**: CRUD completo con validación, detección de fechas duplicadas, edición, borrado con deshacer, filtros por rango y un mapa de calor de pasos. La actividad diaria incluye **series al fallo** de abdominales y flexiones (repeticiones de una serie hasta no poder más, sin meta): la vista muestra el récord de cada una, la última serie, el cambio desde la primera y un gráfico de la evolución, y avisa al guardar un récord nuevo.
- **Ayuno**: cronómetro con anillo de progreso para el ayuno en curso (empezar ahora, "ya empecé antes", corregir inicio, cambiar la meta, terminar o descartar), aviso opcional al cumplir la meta mientras la app esté abierta, estadísticas (promedio, más largo, metas cumplidas, racha), gráfico de horas por día e historial con CRUD. La meta puede ser de 1 h hasta una semana (atajos de 12 h a 7 días o un valor libre). Valida superposiciones, un solo ayuno en curso y una duración máxima de 10 días. Las horas de ayuno también entran en el análisis entre pesajes.
- **Viaje a Mordor**: desafío mensual de caminata sobre un mapa de la Tierra Media dibujado en SVG para esta app (pergamino, cordilleras, bosques, ríos, rosa de los vientos). Cada mes se elige el destino entre todos los lugares del mapa (37), agrupados en diez caminos desde Hobbiton: el camino del Anillo, el Río Grande y la Puerta Negra (Rauros, las Ciénagas, Barad-dûr), Osgiliath, Dol Guldur, Gondor hasta el mar (Pelargir, Dol Amroth), las tierras de Rohan, la Montaña Solitaria, el antiguo Reino del Norte (Fornost, Annúminas), el Bosque Viejo y los Puertos Grises. Cada destino propone una meta según su distancia (`W.STEPS` en `js/walk.js`), con el Monte del Destino en 360.000 pasos como referencia, y se puede ajustar. El recorrido desde Hobbiton equivale a la meta del mes (en pasos o km) y las paradas se reparten en proporción. Avanza con los pasos del registro diario de Actividad (km = pasos ÷ pasos por kilómetro, 1.300 por defecto); también se pueden cargar los pasos del reloj desde la vista, y corregir un día reemplaza sus pasos sin sumarlos dos veces. Muestra la ruta recorrida, la posición actual, lugares visitados y pendientes, una ilustración y un texto por parada, y una celebración al llegar. El mapa se desplaza y amplía con el mouse, el teclado o los dedos. Cada mes guarda el destino, la meta y el factor con que se calculó.
- **Recompensas**: puntos por evaluación semanal (lunes a domingo), canje por recompensas propias y niveles según el peso.
  - *Semana*: las acciones verificables se calculan solas con los registros (pesaje, perímetros, 3 sesiones de pesas, karate a 15 pts por sesión hasta 3, promedio de pasos ≥ meta con al menos 4 días anotados); el plan alimentario y la hidratación se confirman con una casilla. Bonificaciones: bajar ≥ 1 kg (35), ≥ 0,5 kg (20) o mantener el peso (10), comparando el promedio semanal con el de la última semana anterior con pesajes, solo la mayor; cintura −1 cm (30); cada 4 semanas seguidas con pesaje (100). Cada semana se cierra una sola vez y nunca resta puntos.
  - *Catálogo*: ABM de recompensas (nombre, descripción, categoría, costo) agrupadas por categoría, canje con verificación de saldo y deshacer.
  - *Progresión*: 5 niveles con nombre y umbral de peso configurables (por defecto: Gordo mórbido por encima de 99 kg, Gordo ≤ 98,99, Gordito ≤ 89,99, En forma ≤ 84,99 y Flaco ≤ 79,99; los umbrales vacíos se reparten entre el peso inicial y el objetivo). El nivel actual sale del último pesaje y puede retroceder; los niveles alcanzados quedan como hitos con su fecha.
  - *Resumen*: saldo, nivel, peso actual y objetivo, progreso al siguiente nivel, recompensas alcanzables e historial de movimientos.
- **Objetivos**: peso y fecha de inicio, peso y fecha objetivo, altura, y metas de pasos, pesas, karate, sueño y horas de ayuno. Avisa si el ritmo planificado supera el 1 % del peso corporal por semana.
- **Datos**: respaldo JSON, exportación CSV (separador `;`, coma decimal, fechas DD/MM/AAAA), importación JSON/CSV con modo combinar o reemplazar, datos de ejemplo y borrado total.
- Interfaz en español, kg/cm, fechas DD/MM/AAAA, tema claro/oscuro automático, responsive, navegable con teclado (los gráficos se recorren con las flechas) y PWA instalable con service worker.

## Imágenes

Casi todas las paradas del viaje muestran una imagen de dominio público en lugar de la ilustración dibujada: fotocromos de la Photochrom Print Collection (Library of Congress) y pinturas y grabados antiguos, elegidos por su parecido con cada lugar. Están en `css/images/<lugar>.webp` y la lista vive en `WM.PHOTOS` (`js/walkmap.js`); los lugares sin imagen usan su ilustración en SVG.

- **Amon Sûl**: *Dunluce Castle, County Antrim, Ireland* (LCCN 2002717364). Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dunluce_Castle._County_Antrim,_Ireland-LCCN2002717364.tif).
- **Annúminas**: *Hubert Sattler Schloss Chillon crop*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hubert_Sattler_Schloss_Chillon_crop.jpg).
- **Bree**: imagen generada con IA para esta app.
- **Caradhras**: *Monte Rosa, Valais, Alps of, Switzerland-LCCN2001703308*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Monte_Rosa,_Valais,_Alps_of,_Switzerland-LCCN2001703308.jpg).
- **Carroca**: *CH-NB - Lorelei = Lurlei-Fels bei Sankt Goar, Blick Rhein aufwärts - Collection Gugelmann - GS-GUGE-BLEULER-2b-57*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:CH-NB_-_Lorelei_%3D_Lurlei-Fels_bei_Sankt_Goar,_Blick_Rhein_aufw%C3%A4rts_-_Collection_Gugelmann_-_GS-GUGE-BLEULER-2b-57.tif).
- **Casa de Beorn**: *Johan Christian Dahl - Øylo Farm, Valdres*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Johan_Christian_Dahl_-_%C3%98ylo_Farm,_Valdres.jpg).
- **Casa de Tom Bombadil**: *Thomas Fearnley - Cottage in the Wood - NG.M.00501 - National Museum of Art, Architecture and Design*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Thomas_Fearnley_-_Cottage_in_the_Wood_-_NG.M.00501_-_National_Museum_of_Art,_Architecture_and_Design.jpg).
- **Cavada Grande**: *Myles Birket Foster - At the Cottage Door*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Myles_Birket_Foster_-_At_the_Cottage_Door.JPG).
- **Ciénagas de los Muertos**: *Untitled (Pontine Marshes) by Enric Serra Auqué, oil*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Untitled_(Pontine_Marshes)_by_Enric_Serra_Auqu%C3%A9,_oil.jpg).
- **Cirith Ungol**: *Simplon Pass, Gondoschlucht, Valais, Alps of, Switzerland-LCCN2001703319*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Simplon_Pass,_Gondoschlucht,_Valais,_Alps_of,_Switzerland-LCCN2001703319.jpg).
- **Dol Amroth**: *Penzance, St. Michael's Mount, Cornwall, England-LCCN2002696604*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Penzance,_St._Michael%27s_Mount,_Cornwall,_England-LCCN2002696604.jpg).
- **Dol Guldur**: *Heidelberg Castle (SM 6011z)*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Heidelberg_Castle_(SM_6011z).png).
- **Erebor**: *Storm on the Matterhorn - Bierstadt*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Storm_on_the_Matterhorn_-_Bierstadt.jpg).
- **Fangorn**: *The Branches of an Oak Tree MET DP874298*. CC0 (dominio público), vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:The_Branches_of_an_Oak_Tree_MET_DP874298.jpg).
- **Fornost**: *Old Sarum Constable (cropped)*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Old_Sarum_Constable_(cropped).jpg).
- **Hobbiton**: *Allingham Helen A Cottage With Sunflowers At Peaslake*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Allingham_Helen_A_Cottage_With_Sunflowers_At_Peaslake.jpg).
- **La Puerta Negra**: *Trier (Treves), Porta Nigra (Black Gate), Moselle, valley of, Germany-LCCN2002713961*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Trier_(Treves),_Porta_Nigra_(Black_Gate),_Moselle,_valley_of,_Germany-LCCN2002713961.jpg).
- **Los Gamos**: *Harbor, Clovelly, England-LCCN2002696566*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Harbor,_Clovelly,_England-LCCN2002696566.jpg).
- **Lothlórien**: *Forest of Fontainebleau 1858 TMOA*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Forest_of_Fontainebleau_1858_TMOA.jpg).
- **Minas Tirith**: *South front from the dike, Mont St. Michel, France-LCCN2001698477*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:South_front_from_the_dike,_Mont_St._Michel,_France-LCCN2001698477.jpg).
- **Monte del Destino**: *Mount Vesuvius, the crater, Naples, Italy LOC 4711354273*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Mount_Vesuvius,_the_crater,_Naples,_Italy_LOC_4711354273.jpg).
- **Moria**: *Fingal's cave (BM 1863,0214.1502)*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fingal%27s_cave_(BM_1863,0214.1502).jpg).
- **Osgiliath**: *Ruins of the Forum, Rome (unknown date), by Nicolas-Didier Boguet*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Ruins_of_the_Forum,_Rome_(unknown_date),_by_Nicolas-Didier_Boguet.jpg).
- **Paso Alto**: *Simplon Pass, Hotel Bellevue, Valais, Alps of, Switzerland-LCCN2001703324*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Simplon_Pass,_Hotel_Bellevue,_Valais,_Alps_of,_Switzerland-LCCN2001703324.jpg).
- **Puertos Grises**: *Claude Lorrain 007*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Lorrain_007.jpg).
- **Quebradas de los Túmulos**: *John Constable - Stonehenge at Sunset - Google Art Project*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:John_Constable_-_Stonehenge_at_Sunset_-_Google_Art_Project.jpg).
- **Rauros**: *The Falls of the Rhine, by moonlight, Schaffhausen, Switzerland-LCCN2001703214*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:The_Falls_of_the_Rhine,_by_moonlight,_Schaffhausen,_Switzerland-LCCN2001703214.jpg).
- **Rivendel**: *Lauterbrunnen Valley with Staubbach, Bernese Oberland, Switzerland* (LCCN 2001701212). Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lauterbrunnen_Valley_with_Staubbach,_Bernese_Oberland,_Switzerland-LCCN2001701212.jpg).
- **Tharbad**: *St. Benezech (i.e., Saint Bénéxet), bridge, Avignon,Provence, France-LCCN2001698588*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:St._Benezech_(i.e.,_Saint_B%C3%A9n%C3%A9xet),_bridge,_Avignon,Provence,_France-LCCN2001698588.tif).
- **Torres Blancas**: *South Stack Lighthouse, Holyhead, Wales LOC 3752429982*. Dominio público, vía [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:South_Stack_Lighthouse,_Holyhead,_Wales_LOC_3752429982.jpg).

## Personal Hub

Al abrir y después de cada cambio, la app deja en el navegador un resumen para [Personal Hub](https://alexevh.github.io/personal-hub/): qué tipo de registro hubo cada día, nivel, XP y metas semanales de pesas y karate. No incluye peso, medidas ni notas. El código está en `js/hub.js`. Si el hub no existe o falla, la app funciona igual.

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
