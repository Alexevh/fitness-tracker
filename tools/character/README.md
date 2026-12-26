# Personaje RPG: generación de imágenes

Herramientas para generar las imágenes del personaje del módulo RPG. **No forman parte de la app**: se usan solo durante el desarrollo, y la app recibirá únicamente las imágenes resultantes.

## Herramientas y licencias

| Herramienta | Versión | Licencia | Uso |
|---|---|---|---|
| [Blender](https://www.blender.org/) (portable) | 4.5.18 LTS | GPL-3.0 | Render sin interfaz |
| [MPFB 2](https://extensions.blender.org/add-ons/mpfb/) (MakeHuman Plugin for Blender) | 2.0.18 | Código GPL-3.0; recursos base **CC0** | Cuerpo humano paramétrico |
| Paquetes de recursos MakeHuman: `makehuman_system_assets`, `skins01`, `hair01`, `eyebrows01`, `pants01`, `shirts01`, `bodyparts05` | Versión de [asset packs](https://static.makehumancommunity.org/assets/assetpacks.html) | **CC0** (todos verificados en la página de cada paquete) | Pieles, ojos, pelo, cejas, barbas, short |

La [licencia de MakeHuman](https://static.makehumancommunity.org/about/license.html) establece que los recursos base son CC0: no hace falta pagar, incluir avisos ni atribuir, y el uso comercial está permitido. Los paquetes CC-BY (por ejemplo `hair02` y `bodyparts06`) **no se usan** a propósito.

El karategi, el cinturón, el escenario, la iluminación y el estilo ilustrado se generan por código en `gen.py`. Son originales y no usan recursos externos.

## Instalación (una sola vez)

1. Descargar `blender-4.5.18-windows-x64.zip` de https://download.blender.org/release/Blender4.5/, verificar el SHA-256 contra `blender-4.5.18.sha256` y descomprimirlo en `C:/Users/Equipo/tools/blender-4.5`.
2. Crear la carpeta `C:/Users/Equipo/tools/blender-4.5/portable`. Así la configuración queda aislada y no toca otro Blender instalado.
3. Instalar MPFB:
   `blender.exe -b --command extension install-file -r user_default -e add-on-mpfb-v2.0.18.zip`
   La descarga viene de extensions.blender.org, con hash `sha256:c075b3e9…2dad`.
4. Descomprimir los paquetes `*_cc0.zip` en
   `C:/Users/Equipo/tools/blender-4.5/portable/extensions/.user/user_default/mpfb/data/`.

## Regenerar las imágenes de la app

La app usa un juego de imágenes por personaje elegible. Los personajes están definidos en `personajes.py`: hombre (por defecto, sin barba), hombre con barba, mujer y mujer 2. Cada personaje tiene 5 niveles de grasa × 5 de músculo, en pose kamae. El cinturón se renderiza en gris neutro junto con una máscara, y la app lo tiñe del color del cinturón actual (`js/rpgview.js`). Así, los 11 cinturones no multiplican la cantidad de imágenes.

```
cd tools/character
python personajes.py spec > specs/produccion.json
C:/Users/Equipo/tools/blender-4.5/blender.exe -b --python gen.py -- specs/produccion.json <renders>
python personajes.py empaquetar <renders> ../../css/images/rpg
```

`empaquetar` necesita Pillow. Por cada render genera `<personaje>/f<grasa>_m<músculo>.webp`, la imagen, y `….mask.png`, con el cinturón en el canal R y la barra en el canal G. También escribe `personajes.json`. Los 100 renders tardan unos 17 minutos en una RTX 3060.

Para agregar un personaje, sumalo a `PERSONAJES` en `personajes.py` y a `RPG.PRESETS` en `js/rpg.js`, y regenerá solo ese con `--solo <id>`.

Los prototipos de la etapa 2 se regeneran con los specs de `specs/` (`cuerpos.json`, `variedad.json`, `cinturones-poses.json`, `caras.json`):

```
C:/Users/Equipo/tools/blender-4.5/blender.exe -b --python gen.py -- specs/cuerpos.json <salida>
```

## Atribución

Las imágenes de `css/images/rpg/` se generaron con este procedimiento. Los cuerpos, pieles, pelo, cejas y barba son recursos CC0 de MakeHuman, que no exigen atribución pero se mencionan por transparencia. El karategi, el cinturón, el escenario y el estilo son originales.
