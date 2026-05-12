# The Turing Arena — Contexto del proyecto

Proyecto de juego multijugador local inspirado en la Prueba de Turing.
Jugadores humanos intentan detectar quién es la IA entre ellos.

---

## Arquitectura (NO cambiar)

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + TypeScript + Vite 7 |
| Backend | Node.js + Express 5 + Socket.IO 4 |
| Base de datos | SQLite con better-sqlite3 |
| Auth | JWT + bcryptjs |
| IA | Groq API (backend Python/FastAPI como complemento) |

---

## Comandos

```bash
npm run dev          # Inicia frontend (5173) + backend (3000) juntos
npm run dev:client   # Solo Vite
npm run dev:server   # Solo Node
npm run build        # Compila frontend a dist/
```

Admin por defecto: `admin / turingarena2024`

---

## Estructura de archivos clave

```
server/
  index.js          — Express + Socket.IO
  db.js             — SQLite, migraciones, seeds
  middleware/auth.js — JWT verify, signToken
  routes/
    auth.js         — /api/auth (login, register, anonymous, me)
    game.js         — /api/game (rooms, join, start, mode, leave)
    admin.js        — /api/admin (users, keys, prompts, stats)

src/
  App.tsx                    — Router, ProtectedPlayer, ProtectedAdmin
  context/AuthContext.tsx    — JWT + isAnonymous support
  pages/
    Landing.tsx / .css       — Entrada anónima (nombre → jugar)
    Lobby.tsx / .css         — Crear/unirse sala, host controls
    Game.tsx                 — Placeholder (FASE 5)
    Login.tsx / .css         — Login/registro tradicional
    Admin.tsx / .css         — Panel administrador

data/turing_arena.db         — Base de datos SQLite local
```

---

## Base de datos — tablas actuales

```sql
users           — id, username, email, password_hash, role, is_anonymous, display_name
config          — groq_api_key_1/2/3, active_key_index, prompt_master, prompt_player
rooms           — id (código 6 chars), host_id, mode, status, created_at
room_players    — room_id, user_id, alias, is_ai, joined_at, role
```

---

## Estado de implementación por fases

| Fase | Estado | Descripción |
|---|---|---|
| FASE 1 | ✅ Completa | Entrada anónima: nombre → JWT → lobby |
| FASE 2 | ✅ Completa | Lobby para anónimos, roles host/player, cambio de modo |
| FASE 3 | ⬜ Pendiente | Sala de espera en tiempo real, host controls, config de sala |
| FASE 4 | ⬜ Pendiente | Tablas game_sessions/rounds/answers/votes/scores, iniciar partida real |
| FASE 5 | ⬜ Pendiente | Pantalla de juego, prompt, respuestas, temporizador |
| FASE 6 | ⬜ Pendiente | Votaciones, resultados por ronda, ranking final |
| FASE 7 | ⬜ Pendiente | Regreso a sala, reiniciar partida, cambiar modo post-partida |
| FASE 8 | ⬜ Pendiente | Admin mejorado: prompts por modo, duraciones, config avanzada |
| FASE 9 | ⬜ Pendiente | Integración Groq real: IA Maestra e IA Jugadora |
| FASE 10 | ⬜ Pendiente | Responsive, red local, README, .env.example |

---

## Decisiones técnicas importantes

- **Jugadores anónimos**: usuarios reales en `users` con `is_anonymous=1` y `display_name`. JWT lleva nombre limpio.
- **Nombres anónimos**: username interno es `Nombre_XXXX` (único), `display_name` y JWT llevan el nombre visible.
- **`authMiddleware`**: solo verifica JWT, NO hace lookup en DB. `req.user = payload`.
- **Socket rooms**: cliente emite `room:join`. Rutas REST emiten `room:player_joined`, `room:player_left`, `room:updated`, `game:started`.
- **Roles en sala**: `rooms.host_id` determina el host. `room_players.role` = 'host' | 'player'.
- **`getRoomWithPlayers`**: usa `COALESCE(u.display_name, u.username)` para nombres correctos.

---

## Reglas

1. No rehacer desde cero — solo extender lo existente.
2. No cambiar arquitectura — React + Node + SQLite + JWT se mantienen.
3. No romper login, admin, lobby ni auth existentes.
4. No exponer API keys en frontend.
5. Implementar por fases en orden.
6. Migraciones SQLite con `CREATE TABLE IF NOT EXISTS` o try/catch en ALTER TABLE.
7. Mobile first — todas las pantallas responsivas.
8. Llamadas a Groq solo desde Node, nunca desde el frontend.
9. Ver `PROMPT_CLAUDE_CODE.md` para el detalle completo de cada fase.
