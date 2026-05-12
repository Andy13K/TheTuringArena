# The Turing Arena

Juego multijugador local inspirado en la Prueba de Turing. Los jugadores humanos intentan detectar quién es la IA entre ellos respondiendo preguntas y votando.

## Tecnologías

| Capa | Stack |
|---|---|
| Frontend | React 19 + TypeScript + Vite 7 |
| Backend | Node.js + Express 5 + Socket.IO 4 |
| Base de datos | SQLite (better-sqlite3) |
| Auth | JWT + bcryptjs |
| IA | Groq API — llama-3.1-8b-instant |

## Requisitos

- Node.js 18 o superior
- npm 9 o superior

## Instalación

```bash
npm install
```

## Ejecutar en desarrollo

```bash
npm run dev
```

Esto inicia el backend en el puerto `3000` y el frontend (Vite) en el `5173`.

Al arrancar verás algo como:

```
  THE TURING ARENA
  Local:     http://localhost:3000
  Red local: http://192.168.1.XX:3000  <-- comparte esta URL
  Admin:     admin / turingarena2024
```

Los demás jugadores en la misma red WiFi pueden conectarse usando la URL de **Red local**.

## Build para producción

```bash
npm run build
npm start
```

El servidor sirve el frontend compilado desde `/dist`. Una sola URL para todo.

## Configuración

Copia `.env.example` a `.env` y edita los valores:

```bash
cp .env.example .env
```

| Variable | Descripción | Default |
|---|---|---|
| `PORT` | Puerto del servidor | `3000` |
| `JWT_SECRET` | Secreto para firmar JWT — **cambia esto en producción** | valor por defecto |

## Panel de administración

Accede en `http://localhost:3000/admin` con:

- Usuario: `admin`
- Contraseña: `turingarena2024`

Desde el panel puedes:

- Gestionar las API keys de Groq (hasta 3 claves con rotación automática)
- Crear y editar prompts de juego por modo (libre / interrogatorio)
- Ver y cerrar salas activas
- Ver estadísticas generales

## Modos de juego

| Modo | Descripción |
|---|---|
| **Libre** | Conversación abierta. Los jugadores se presentan y responden preguntas generales. |
| **Interrogatorio** | Cada ronda tiene una pregunta concreta. Más fácil detectar a la IA. |

## Flujo de una partida

1. Un jugador entra con su nombre (sin registro) → accede al lobby
2. Crea una sala o se une con un código de 6 letras
3. El anfitrión configura rondas, tiempos y puede añadir un jugador IA
4. Al iniciar, cada ronda muestra un prompt → todos responden → todos votan
5. Al finalizar todas las rondas se muestra el ranking final
6. Los jugadores regresan automáticamente a la sala para otra partida

## Estructura de archivos

```
server/
  index.js            — Express + Socket.IO
  db.js               — SQLite, migraciones, seeds
  middleware/auth.js  — JWT verify + signToken
  services/aiService.js — Groq SDK
  routes/
    auth.js           — /api/auth
    game.js           — /api/game
    admin.js          — /api/admin

src/
  App.tsx                   — Router, rutas protegidas
  context/AuthContext.tsx   — JWT + anónimos
  pages/
    Landing.tsx / .css      — Entrada con nombre
    Lobby.tsx / .css        — Sala de espera
    Game.tsx / .css         — Pantalla de juego
    Login.tsx / .css        — Login tradicional
    Admin.tsx / .css        — Panel admin

data/
  turing_arena.db           — Base de datos SQLite
```
