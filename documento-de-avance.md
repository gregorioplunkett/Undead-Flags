# Documento de avance — Undead Flags

Historial paso a paso de lo implementado en el proyecto, decisiones técnicas y archivos creados o modificados en cada etapa.

---

## Paso 1 — Setup base, motor pixel-art e integración inicial de sprites

**Estado:** Completado

### Objetivo
Dejar armada la estructura base del juego en navegador con un bucle de juego estable, renderizado pixel-art nítido, interfaz superpuesta para tipear y carga funcional de los sprites del soldado y el zombie.

### Qué se hizo y por qué

1. **Inicialización del proyecto (Vite + TypeScript)**
   - Se configuró un proyecto liviano con **Vite** y **TypeScript en modo estricto** (`strict: true`).
   - Archivos creados: `package.json`, `tsconfig.json`, `vite.config.ts`.
   - Comandos disponibles: `npm run dev` (servidor local en `http://localhost:5173`) y `npm run build` (chequeo de tipos + build de producción).

2. **Bucle de juego (`src/engine/GameLoop.ts`)**
   - Implementa un loop sobre `requestAnimationFrame` que separa actualización lógica (`onUpdate(dt)`) de dibujado (`onRender()`).
   - Calcula *delta-time* (`dt`) en segundos y lo acota a un máximo de `0.05 s` para evitar saltos bruscos si el usuario cambia de pestaña y vuelve.
   - Mide los FPS reales y los reporta al HUD cada 0.5 segundos.

3. **Canvas pixel-perfect (`src/engine/PixelCanvas.ts`)**
   - Define una resolución lógica fija de **640×360 (16:9)** con `imageSmoothingEnabled = false`.
   - En CSS (`src/style.css`) se aplica `image-rendering: pixelated` para que el canvas escale al tamaño de la ventana sin difuminar el pixel-art.

4. **Cargador y limpieza automática de sprites (`src/engine/SpriteAtlas.ts`)**
   - Se descomprimieron los sprite sheets del usuario en `public/sprites/soldier/` y `public/sprites/zombie/` (cada uno con su `spritesheet.png` y `spritesheet.json`).
   - **Normalización de nombres**: usa `.normalize('NFC').toLowerCase()` para leer sin problemas claves con caracteres especiales (como `Soldado daño`).
   - **Remoción de fondo por *flood-fill***: al cargar cada frame en un canvas oculto, toma el color de fondo sólido desde los bordes exteriores y vuelve transparentes solo los píxeles conectados al exterior. Así elimina el recuadro gris sin borrar detalles internos claros (ojos, dientes o fogonazo).
   - **Alineación al suelo**: calcula `bottomOffset` (distancia desde el píxel opaco más bajo hasta el borde inferior del frame) para que los pies del soldado y del zombie apoyen siempre sobre el mismo plano horizontal.

5. **Escena inicial y prueba de interacción (`src/engine/Game.ts`)**
   - Renderiza el fondo pixel-art en capas (cielo nocturno en bandas, estrellas, luna, silueta de ciudad y calle horizontal).
   - Dibuja al soldado a la izquierda (`soldado predeterminado`) y al zombie a la derecha (`zombie comun`) con leve movimiento de respiración y sombra en el suelo.
   - Incluye un disparador temporal de prueba (`triggerTestAction()`): al escribir algo y apretar **Enter**, el soldado cambia a `soldado disparando`, aparece una bala trazadora y el zombie reacciona con `zombie balazo` y retroceso.

6. **Capa de interfaz superpuesta (`index.html`, `src/style.css`, `src/main.ts`)**
   - **HUD superior**: barra de HP del soldado, oleada (`WAVE`), racha (`STREAK`), puntaje (`SCORE`) y contador de `FPS`.
   - **Panel de bandera y escritura**: marco reservado para mostrar la bandera nítida (sin pixelar), campo `<input>` real del navegador (cómodo y responsivo para tipear rápido) y línea de feedback.
   - Al hacer clic en cualquier parte del escenario, el foco vuelve automáticamente al campo de texto.

7. **Configuración de repositorio**
   - Se agregó `.gitignore`, se inicializó Git en la rama `main`, se conectó el remoto `origin` (`Undead-Flags.git`) y se creó `README.md`.

### Verificación
- `npm run build` (`tsc --noEmit && vite build`) ejecutado sin errores de TypeScript ni de empaquetado.

---

## Paso 2 — Banderas del mundo en inglés y motor de evaluación por ortografía

**Estado:** Completado

### Objetivo
Incorporar los países del mundo en inglés con sus banderas nítidas (sin pixelar), calcular daño según precisión y velocidad (acierto exacto / error de ortografía / fallo) y cambiar la bandera automáticamente en cada intento.

### Qué se hizo y por qué

1. **Banderas SVG locales (`flag-icons`)**
   - Se instaló `flag-icons` como dependencia local para renderizar todas las banderas en SVG 4:3 nítido sin depender de CDNs externos ni perder calidad al escalar.
   - Se ajustó `.flag-frame` en `src/style.css` a proporción exacta `4:3` (`128×96`) con `image-rendering: auto` para contrastar con el canvas pixel-art.

2. **Dataset de 197 países en inglés (`src/flags/countries.ts`)**
   - Incluye los estados soberanos y territorios ampliamente reconocidos (197 banderas con código ISO 3166-1 alpha-2 validado 1 a 1 contra los SVG de `flag-icons`).
   - Cada país incluye su nombre canónico en inglés y alias comunes aceptados (ej. `USA` / `US` / `United States of America`, `UK` / `Britain`, `UAE`, `DR Congo` / `DRC`, `Czech Republic`, `Ivory Coast`, `Turkiye`, `Holland`, `Vatican`, etc.).

3. **Motor de evaluación por ortografía (`src/flags/flagEvaluator.ts`)**
   - **Normalización**: ignora mayúsculas, tildes/diacríticos, signos de puntuación y convierte `&` en `and`.
   - **Acierto exacto (`exact`)**: daño base completo (`40`) + bonus por velocidad (hasta `+20` si respondés en ≤ 2 s) + bonus por racha (`+3` por combo, tope en `10x`). Suma racha y puntaje.
   - **Detección de confusión entre países**: antes de perdonar un error de ortografía, verifica si lo escrito coincide exactamente con el nombre de *otro* país (por ejemplo escribir `Iraq` cuando la bandera es `Iran`, o `Nigeria` por `Niger`). En ese caso cuenta como **fallo (`miss`)**, no como typo.
   - **Error de ortografía (`typo`)**: usa distancia de Levenshtein escalada por el largo del nombre (1 letra para nombres de 4–6 caracteres, 2 para 7–11, 3 para 12+, sin fuzzy-match en siglas de 2–3 letras como `US`/`UK`). Hace daño reducido (`20`), sin bonus de velocidad ni aumento de racha.
   - **Fallo (`miss`)**: `0` de daño, resetea la racha a `0x` y muestra qué país era.

4. **Mazo sin repeticiones (`src/flags/FlagDeck.ts`)**
   - Implementa una *shuffle-bag* (Fisher-Yates) para que las 197 banderas roten sin repetirse hasta completar el mazo, evitando además repetir la última bandera al mezclar de nuevo.

5. **Integración visual y cambio automático (`src/main.ts`, `src/engine/Game.ts`, `src/style.css`)**
   - Al enviar cualquier respuesta (acierto, typo o fallo), la bandera cambia automáticamente por la siguiente.
   - El canvas muestra el disparo del soldado y números flotantes de daño (`-60`, `-20 TYPO`, `MISS`) sobre el zombie, y el input/feedback refleja el resultado con color (verde / amarillo / rojo) y *shake* en caso de fallo.

### Verificación
- Validación automática de las 197 claves ISO contra `node_modules/flag-icons/flags/4x3/*.svg`: **197 únicas, 0 faltantes**.
- Pruebas unitarias rápidas del evaluador (acierto exacto, alias, typo leve, confusión entre países como `Iran`/`Iraq`, y fallo).
- `npm run build` (`tsc --noEmit && vite build`) sin errores.

---

## Paso 3 — Combate horizontal y sistema de oleadas progresivas

**Estado:** Completado

### Objetivo
Dar vida al combate completo en el plano horizontal: zombies avanzando por oleadas crecientes, barras de vida, los 4 estados visuales de ambos personajes, daño al soldado, condición de Game Over y persistencia del mejor puntaje.

### Qué se hizo y por qué

1. **Entidad Zombie y 3 arquetipos (`src/engine/Zombie.ts`)**
   - Cada zombie avanza desde la derecha (`x = 672`) hasta la línea de ataque del soldado (`x = 166`) y al llegar golpea periódicamente con cooldown.
   - Tres variantes diferenciadas por velocidad, HP, tamaño y color de barra de vida:
     - `normal`: equilibrado (`80 HP`, velocidad media, barra verde).
     - `fast`: rápido y frágil (`45 HP`, más chico, barra amarilla).
     - `tank`: lento y resistente (`170 HP`, más grande, barra violeta).
   - Utiliza los 4 estados del sprite sheet del zombie: `zombie comun` (caminar), `zombie balazo` (retroceso e impacto), `zombie ataca` (golpe al soldado) y `zombie muerto` (caída con desvanecimiento).

2. **Gestor de oleadas progresivas (`src/engine/WaveManager.ts`)**
   - Genera colas de zombies por oleada (`3 + oleada × 2`), acorta gradualmente el intervalo entre apariciones y escala suavemente HP y velocidad en cada oleada.
   - Oleada 1 introduce walkers y un runner final; Oleada 2 mezcla walkers y runners; desde la Oleada 3 aparecen tanks.
   - Al limpiar una oleada muestra un banner de transición, cura `+15 HP` al soldado (hasta el máximo de `100`) y lanza la siguiente oleada.

3. **Combate completo y estados del soldado (`src/engine/Game.ts`)**
   - Cada respuesta correcta o con typo dispara al **zombie vivo más cercano** (marcado con una flecha amarilla pulsante sobre su barra de vida), dibuja la trazadora desde el rifle hasta ese zombie, aplica daño + *knockback* y suma bonus de puntaje al matarlo.
   - Utiliza los 4 estados del sprite sheet del soldado: `soldado predeterminado`, `soldado disparando`, `soldado daño` (con *screen shake* leve) y `soldado muerto`.
   - Sincroniza HP, oleada, bajas y estado de Game Over con el HUD en tiempo real.

4. **Game Over, reinicio y récord local (`index.html`, `src/style.css`, `src/main.ts`)**
   - La barra de vida del HUD cambia de color según el porcentaje (verde → amarillo → rojo).
   - Al llegar a `0 HP`, se bloquea el campo de texto y aparece el panel de **Game Over** con oleada alcanzada, zombies eliminados, puntaje final, mejor puntaje (`localStorage`) y botón **PLAY AGAIN** para reiniciar la partida limpia.

### Verificación
- `npm run build` (`tsc --noEmit && vite build`) ejecutado sin errores de tipos ni de empaquetado.

---

## Paso 4 — Efectos de combate, partículas pixel-art y pulido visual

**Estado:** Completado

### Objetivo
Elevar la sensación arcade del combate con partículas pixel-art, escenario atmosférico más vivo, retroceso de arma, alertas de racha/velocidad y una barra en vivo del bono de velocidad.

### Qué se hizo y por qué

1. **Sistema de partículas pixel-art (`src/engine/ParticleSystem.ts`)**
   - Emisor liviano de partículas cuadradas con gravedad y rebote en el suelo (`groundY`):
     - **Disparo**: casquillo dorado eyectado hacia atrás que rebota en la calle, chispas de fogonazo y pequeña nube de humo.
     - **Impacto y muerte de zombie**: salpicaduras pixel-art (más intensas en aciertos exactos y bajas).
     - **Daño al soldado**: chispas/rasguños rojos cuando un zombie conecta un golpe.
     - **Oleada limpia**: chispas doradas y celestes de celebración.

2. **Escenario atmosférico y *juice* de combate (`src/engine/Game.ts`)**
   - Estrellas que parpadean, halo de luna, nubes lentas desplazándose, ventanas amarillas encendidas en los edificios del fondo y una **barricada de bolsas de arena** marcando visualmente la línea de defensa.
   - Retroceso físico (*recoil*) del soldado al disparar y *screen shake* escalado según el evento (crítico rápido, baja de zombie o daño recibido).
   - Viñeta roja en los bordes del canvas al recibir daño y pulso rojo continuo cuando el soldado cae por debajo de `25% HP`.
   - Carteles flotantes diferenciados: `-66 FAST!` en celeste cuando respondés en ≤ 2 s, y anuncios de hitos de racha (`3x STREAK!`, `5x STREAK!`, `10x STREAK!`) sobre el soldado.

3. **Medidor visual de bono por velocidad (`index.html`, `src/style.css`, `src/main.ts`)**
   - Barra delgada debajo de la bandera que muestra en tiempo real la ventana de bonus (`FAST BONUS +20` → `QUICK BONUS +12` → `SPEED BONUS +6` → `BASE DAMAGE`) sin penalizar si se termina el tiempo.

### Verificación
- `npm run build` (`tsc --noEmit && vite build`) ejecutado sin errores de tipos ni de empaquetado.

---

## Paso 5 — Pantalla de inicio, pausa, estadísticas completas y sonido retro 8-bit

**Estado:** Completado

### Objetivo
Cerrar el ciclo completo de juego (inicio → partida → pausa → Game Over) con estadísticas detalladas y audio retro 8-bit liviano sin dependencias externas.

### Qué se hizo y por qué

1. **Sintetizador de sonido retro 8-bit (`src/engine/SoundFX.ts`)**
   - Construido sobre **Web Audio API** (cero archivos MP3/WAV externos): genera disparo con ruido blanco y golpe cuadrado, ping agudo en aciertos `FAST!`, disparo suave en `typo`, zumbido grave en `miss`, baja de zombie, golpe al soldado, fanfarria ascendente al limpiar oleada y secuencia descendente en Game Over.
   - Botón `SFX: ON/OFF` en el HUD con preferencia persistida en `localStorage` (`undead-flags-muted`).

2. **Estados de partida y pausa (`src/engine/Game.ts`, `src/main.ts`)**
   - Se incorporaron los 4 modos del juego: `title`, `playing`, `paused` y `gameover`.
   - En `title`, el escenario nocturno con nubes, estrellas y el soldado animado corren de fondo detrás de la pantalla de inicio.
   - En `paused` (`Esc` o botón `PAUSE`), se congelan tanto el combate como el temporizador del bono de velocidad para que pausar no altere el bonus al retomar.

3. **Pantalla de inicio, pausa y Game Over detallado (`index.html`, `src/style.css`, `src/main.ts`)**
   - **Pantalla de inicio**: título **UNDEAD FLAGS**, resumen visual de las 3 reglas (`EXACT`, `TYPO`, `MISS`), récord histórico y arranque con clic o tecla `Enter`.
   - **Pausa**: modal con botones `RESUME` y `RESTART`.
   - **Game Over enriquecido**: muestra oleada alcanzada, zombies derrotados, puntaje, mejor puntaje, **precisión (%)**, **racha máxima** y la **bandera activa que estaba en pantalla al caer** (miniatura SVG + nombre del país).

### Ajustes de interfaz pixel-art posteriores al Paso 5
- **Tipografía**: stack `'Quokka', 'Pixelify Sans', 'Press Start 2P'` (con Google Fonts cargado en `index.html`).
- **Inicio flotante**: se removió la tarjeta del inicio; el título **UNDEAD FLAGS** ahora flota grande con animación de rebote directo sobre el escenario nocturno junto a un botón grande de **Play** (`▶`) pixel-art.
- **UI 100% pixel-art**: HUD, tarjetas de Pausa/Game Over, panel de escritura, inputs y botones estilizados con bordes rectos, biseles 3D pixelados y sombras escalonadas (sin esquinas redondeadas).
- **Controles refinados**: se eliminó el contador de FPS del HUD, el botón de SFX pasó a ser un *toggle switch* deslizable con ícono de parlante, los controles de Play/Pause usan íconos SVG pixel-art (`❚❚` / `▶`) y el menú de pausa suma un botón pixel-art de **Home** para volver al inicio.
- **Fondo post-apocalíptico / zona de guerra** (`src/engine/Game.ts`): cielo ceniciento con resplandor de fuego en el horizonte, cenizas y brasas flotando, skyline de edificios en ruinas con techos destrozados y antenas rotas, **un edificio central prendido fuego con llamas pixel-art animadas** (en el techo y ventanas, columna de humo y chispas ascendentes), asfalto agrietado con escombros y alambre de púas en la barricada.
- **Favicon del sitio**: se generó `public/favicon.png` (64×64 transparente recortado de la cabeza del zombie en `public/sprites/zombie/spritesheet.png`) y se enlazó en `index.html`.

### Verificación
- `npm run build` (`tsc --noEmit && vite build`) ejecutado sin errores de tipos ni de empaquetado.

---

## Resumen

Los 5 pasos planificados de **Undead Flags v1** están completos y compilando limpio.
