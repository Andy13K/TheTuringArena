# The Turing Arena

Juego multijugador local inspirado en la Prueba de Turing. Los jugadores humanos intentan detectar quien es la IA entre ellos respondiendo, observando y votando por la respuesta mas sospechosa.

## Stack

| Capa | Tecnologia |
|---|---|
| Frontend | React 19 + TypeScript + Vite 7 |
| Backend | Node.js + Express 5 + Socket.IO 4 |
| Base de datos | SQLite con better-sqlite3 |
| Auth | JWT + bcryptjs |
| IA | Groq API desde backend |

## Instalar

```bash
npm install
```

## Ejecutar en desarrollo

```bash
npm run dev
```

Esto inicia:

- Backend: `http://localhost:3000`
- Frontend Vite: `http://localhost:5173`

Admin por defecto:

- Usuario: `admin`
- Password: `turingarena2024`

## Jugar desde celulares en la misma red

1. Conecta la PC servidor y los celulares al mismo WiFi.
2. Ejecuta `npm run dev`.
3. Busca la IP local que imprime el servidor, por ejemplo `192.168.1.10`.
4. En los celulares abre `http://192.168.1.10:5173`.
5. Si no carga, permite Node.js en el firewall de Windows para redes privadas.

Para una configuracion explicita, copia `.env.example` a `.env` y cambia:

```env
CLIENT_ORIGIN=http://192.168.1.10:5173
VITE_API_URL=http://192.168.1.10:3000
VITE_SOCKET_URL=http://192.168.1.10:3000
SERVER_HOST=0.0.0.0
PORT=3000
```

## Modos de juego actuales

| Modo | Estado | Descripcion |
|---|---|---|
| Libre | Funcional | Tema central con chat abierto de 2 a 5 minutos. Al final se vota por el jugador que parece IA. |
| Interrogatorio | Funcional | Preguntas directas. Incluye veredicto de IA Maestra en resultados. |
| Pulso Humano | Funcional | Rondas rapidas de decisiones con opciones, frases populares e historias incompletas. |

## Puntuacion actual

- En Modo Libre hay una sola conversacion; despues de votar se revela la IA.
- Cada humano que vota correctamente por la IA gana 1 punto.
- Si la IA no es detectada en la ronda, la IA gana 1 punto.
- Los resultados intermedios muestran el sospechoso principal, pero la IA real se revela al final.
- El ganador final se decide por rondas: humanos vs IA.

## Flujo de partida

1. Un jugador entra con nombre anonimo.
2. Crea una sala o se une con codigo.
3. El creador queda como anfitrion.
4. El anfitrion elige modo, rondas y tiempos.
5. Al iniciar, todos pasan a la pantalla de juego.
6. Cada ronda tiene fase de respuesta, votacion y resultados.
7. Al final se revela la IA y el resultado general.
8. Los jugadores vuelven a la sala para jugar otra vez.

## Comandos utiles

```bash
npm run dev
npm run dev:client
npm run dev:server
npm run build
npm start
```

## Archivos clave

```txt
server/
  index.js
  db.js
  routes/auth.js
  routes/game.js
  routes/admin.js
  services/aiService.js

src/
  App.tsx
  context/AuthContext.tsx
  pages/Landing.tsx
  pages/Lobby.tsx
  pages/Game.tsx
  pages/Admin.tsx

data/
  turing_arena.db
```

## Notas

- Las API keys de Groq se guardan desde el panel Admin.
- El frontend nunca debe llamar directamente a Groq.
- La arquitectura principal se mantiene: React, Node, SQLite, JWT y Socket.IO.
