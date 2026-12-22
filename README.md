# Undead Flags

Juego 2D de navegador en pixel-art donde defendés tu posición frente a oleadas de zombies tipeando el nombre de las banderas del mundo en inglés lo más rápido posible.

## Mecánica principal

- Aparece una bandera nítida a la vez junto a un campo de texto.
- **Acierto exacto**: daño completo al zombie más cercano + bonus por velocidad y racha.
- **Error de ortografía**: daño reducido.
- **Fallo**: sin daño y la bandera cambia automáticamente.

## Stack

- **TypeScript + Vite**
- **HTML5 Canvas 2D** (renderizado pixel-perfect) + capa UI en HTML/CSS

## Correr localmente

```bash
npm install
npm run dev
```

Abrir `http://localhost:5173` en el navegador.

## Estado del proyecto

- [x] **Paso 1**: Setup base, bucle de juego pixel-perfect y carga de sprites del soldado y zombie.
- [x] **Paso 2**: Base de países del mundo en inglés, banderas y evaluación por ortografía.
- [x] **Paso 3**: Combate horizontal y sistema de oleadas progresivas.
- [x] **Paso 4**: Efectos de combate, animaciones y feedback visual.
- [x] **Paso 5**: Pantallas de inicio/pausa/Game Over, puntajes, estadísticas y sonido retro 8-bit.
