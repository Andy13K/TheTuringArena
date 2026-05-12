# PROMPT PARA CLAUDE CODE / CODEX

# The Turing Arena - Instrucciones de implementación

Necesito que trabajes sobre mi proyecto actual llamado **The Turing Arena**.

---

## IMPORTANTE

El proyecto **YA EXISTE**.  
No quiero que lo rehagas desde cero.  
No quiero migrarlo a Laravel.  
No quiero cambiar la arquitectura principal si no es estrictamente necesario.

Debes mantener la arquitectura actual:

- Frontend: React + TypeScript + Vite
- Backend principal: Node.js + Express
- Base de datos: SQLite con better-sqlite3
- Tiempo real: Socket.IO
- Autenticación actual: JWT
- Panel admin actual
- Integración de IA con Groq
- Backend Python/FastAPI existente solo si realmente hace falta, pero de preferencia centralizar la lógica principal en Node

El proyecto actualmente ya tiene:

- Landing
- Login/registro
- Admin
- Lobby
- Salas con código
- Roles de usuario
- Socket.IO básico
- Prompts configurables
- API keys de Groq
- Modos de juego existentes: `libre` e `interrogatorio`

Necesito que completes la lógica real del juego y adaptes el flujo para que funcione como una experiencia multijugador local, inspirada en el flujo de Gartic Phone, pero manteniendo la identidad de **The Turing Arena**.

---

# OBJETIVO GENERAL

Quiero que la aplicación permita que cualquier persona pueda entrar rápido como anónimo, escribir un nombre, entrar al lobby, crear una sala o unirse a una sala existente, seleccionar modo de juego, jugar en tiempo real con otros jugadores conectados a la misma red local, responder, opinar, votar, terminar la partida y volver al lobby/sala.

La aplicación correrá en **LOCAL**, por lo que los jugadores se conectarán desde celulares o computadoras usando la IP local del equipo servidor.

Ejemplo:

```txt
http://192.168.1.10:5173
```

o el puerto que corresponda según el proyecto.

---

# 1. ENTRADA PRINCIPAL COMO ANÓNIMO

Actualmente el proyecto tiene login y registro, pero ahora necesito agregar o adaptar un flujo rápido para jugar como anónimo.

Cuando un usuario acceda a la página principal, debe ver una vista clara y rápida con:

- Nombre del juego: The Turing Arena
- Input para escribir nombre o nickname
- Botón principal: “Jugar”, “Play” o “Iniciar”
- Opción secundaria para login/admin si ya existe

No quiero obligar al jugador normal a iniciar sesión.

## Flujo deseado

1. El usuario entra a la página principal.
2. Escribe su nombre.
3. Presiona “Jugar”.
4. Se crea una identidad temporal de jugador anónimo.
5. Se guarda en localStorage, sessionStorage o mecanismo equivalente.
6. Se redirige al lobby.

Cada jugador anónimo debe tener:

- id temporal único
- nombre
- alias visible
- color o avatar opcional
- estado de conexión
- created_at o joined_at

## Importante

No romper la autenticación actual.  
El admin y los usuarios registrados pueden seguir existiendo, pero el flujo principal del juego debe poder funcionar como anónimo.

Si ya existe lógica de users con JWT, adaptar con cuidado para permitir también anonymous players.

---

# 2. LOBBY PRINCIPAL

Después de ingresar como anónimo, el jugador debe llegar al lobby.

En el lobby debe poder:

- Ver los modos de juego disponibles.
- Elegir modo de juego al crear sala.
- Crear una sala.
- Unirse a una sala existente mediante código.
- Ver sus últimas salas o salas disponibles si aplica.
- Ver instrucciones básicas.
- Ver la IP local o dirección para compartir con otros jugadores si es posible.

Los modos actuales del proyecto son:

- `libre`
- `interrogatorio`

No crear modos nuevos innecesariamente.  
Usar estos modos actuales y hacerlos funcionales.

Cuando el jugador crea una sala:

- Se genera un código de sala de 6 caracteres como ya existe.
- El jugador creador se convierte en HOST.
- El host tiene control de la sala.
- El host puede cambiar modo de juego.
- El host puede cambiar configuración.
- El host puede iniciar partida.
- El host puede reiniciar partida al finalizar.
- El host puede volver al lobby/sala y cambiar de modo.

Cuando un jugador se une a una sala:

- Se une como jugador normal.
- No puede iniciar la partida.
- No puede cambiar modo.
- No puede cambiar configuración.
- Solo puede esperar, responder, votar y jugar cuando la partida inicie.

---

# 3. ROLES DENTRO DE LA SALA

Implementar claramente dos roles dentro de `room_players`:

## HOST

- Creador de la sala.
- Puede iniciar partida.
- Puede cambiar modo.
- Puede cambiar configuración.
- Puede finalizar o reiniciar si se implementa.
- Puede ver controles administrativos de la sala.

## PLAYER

- Jugador normal.
- No puede modificar la sala.
- No puede iniciar partida.
- Solo puede participar.

Si el host abandona la sala, implementar una solución estable.

Opción recomendada:

- Transferir host al jugador conectado más antiguo.

Si no hay jugadores:

- Marcar sala como cerrada o abandonada.

---

# 4. SALA DE ESPERA

Cuando se crea o se une a una sala, mostrar una vista de sala de espera.

La sala de espera debe mostrar:

- Código de sala grande y fácil de copiar.
- Lista de jugadores conectados.
- Indicación de quién es el host.
- Modo de juego seleccionado.
- Estado de la sala:
  - `waiting`
  - `playing`
  - `finished`
- Botón de iniciar partida solo visible para el host.
- Selector de modo solo visible para el host.
- Configuraciones solo editables por el host.
- Mensaje para jugadores normales: “Esperando a que el anfitrión inicie la partida”.

Debe actualizarse en tiempo real usando Socket.IO.

Eventos necesarios:

- `room:joined`
- `room:left`
- `room:updated`
- `room:player_joined`
- `room:player_left`
- `room:host_changed`
- `room:settings_updated`

---

# 5. PARTIDAS EN BASE DE DATOS

Necesito que las partidas se gestionen correctamente en base de datos.

Actualmente ya existen `rooms` y `room_players`.  
Agregar las tablas necesarias para manejar partidas reales.

## Tablas sugeridas

### game_sessions

- id
- room_id
- mode
- status
- current_round
- current_phase
- settings_snapshot
- started_at
- ended_at
- created_at
- updated_at

### game_rounds

- id
- game_session_id
- room_id
- prompt_id
- round_number
- phase
- status
- started_at
- ended_at
- duration_seconds
- created_at
- updated_at

### game_prompts

- id
- mode
- title
- content
- type
- duration_seconds
- is_active
- order_index
- metadata
- created_at
- updated_at

### player_answers

- id
- game_session_id
- round_id
- room_id
- player_id
- answer_text
- submitted_at
- is_final
- metadata
- created_at
- updated_at

### votes

- id
- game_session_id
- round_id
- voter_player_id
- target_answer_id
- vote_type
- points
- created_at
- updated_at

### player_scores

- id
- game_session_id
- room_id
- player_id
- score
- metadata
- created_at
- updated_at

### game_messages, si hace falta

- id
- game_session_id
- room_id
- round_id
- player_id
- message
- message_type
- created_at

## Reglas

- No eliminar tablas existentes.
- Usar `CREATE TABLE IF NOT EXISTS`.
- Mantener compatibilidad con SQLite.
- Activar `foreign_keys` si no está activo.
- No romper datos existentes.

---

# 6. INICIO DE PARTIDA

Cuando el host presione “Iniciar partida”:

1. Validar que el jugador sea host.
2. Validar que la sala exista.
3. Validar que la sala esté en estado `waiting`.
4. Validar cantidad mínima de jugadores.
5. Crear un registro en `game_sessions`.
6. Guardar snapshot de configuración.
7. Cambiar `rooms.status` a `playing`.
8. Crear primera ronda en `game_rounds`.
9. Seleccionar el primer prompt según el modo.
10. Cambiar `current_phase` a `answering`.
11. Emitir evento Socket.IO a todos los jugadores de la sala.
12. Todos los jugadores deben pasar automáticamente a la vista de juego.

Evento sugerido:

```txt
game:started
```

Payload sugerido:

```json
{
  "roomCode": "ABC123",
  "gameSessionId": 1,
  "mode": "libre",
  "currentRound": 1,
  "currentPhase": "answering",
  "prompt": {},
  "settings": {}
}
```

---

# 7. FLUJO DE JUEGO

La vista `/game/:code` debe ser la pantalla principal del juego.

Debe mostrar:

- Nombre de la sala o código.
- Modo de juego.
- Ronda actual.
- Fase actual.
- Temporizador.
- Pregunta, prompt o tema.
- Lista de jugadores.
- Estado de cada jugador:
  - esperando
  - escribiendo
  - respondió
  - votó
- Área para escribir respuesta.
- Botón para enviar respuesta.
- Área de votación cuando corresponda.
- Resultados de ronda.
- Ranking final.

## Fases recomendadas

1. `waiting`
2. `answering`
3. `voting`
4. `results`
5. `finished`

## Durante answering

- Todos los jugadores pueden escribir su respuesta.
- Cada jugador puede enviar una respuesta por ronda.
- Permitir edición solo si la configuración lo indica.
- Guardar la respuesta en `player_answers`.
- Emitir evento cuando un jugador responde.
- No mostrar necesariamente el contenido hasta que termine la fase.

## Durante voting

- Mostrar respuestas disponibles.
- Cada jugador puede votar.
- No permitir votar por sí mismo, salvo que admin lo permita.
- No permitir votar dos veces.
- Guardar voto en `votes`.
- Emitir evento cuando un jugador vota.

## Durante results

- Calcular votos.
- Sumar puntos.
- Guardar en `player_scores`.
- Mostrar resultados de ronda.
- Luego pasar a la siguiente ronda o terminar partida.

## Durante finished

- Mostrar ranking final.
- Cambiar `game_session.status` a `finished`.
- Cambiar `room.status` a `waiting`.
- Enviar a todos de vuelta a la sala/lobby.
- El host puede iniciar otra partida.

---

# 8. MODO LIBRE

Implementar el modo libre usando los prompts configurados en admin.

Flujo sugerido:

1. Mostrar un tema, pregunta o situación.
2. Todos los jugadores escriben una opinión o respuesta.
3. Al terminar el tiempo o cuando todos respondan, pasar a votación.
4. Los jugadores votan por la mejor respuesta.
5. Se muestran resultados.
6. Se avanza a la siguiente ronda.
7. Al finalizar todas las rondas, mostrar ranking.

El modo libre debe servir como modo flexible de opinión, creatividad o conversación.

---

# 9. MODO INTERROGATORIO

Implementar el modo interrogatorio respetando la idea de The Turing Arena.

Flujo sugerido:

1. Se presenta una pregunta, situación o tema.
2. Los jugadores responden intentando parecer humanos o detectar IA.
3. Las respuestas se muestran sin revelar identidad si la configuración lo indica.
4. Los jugadores votan por:
   - quién creen que es IA
   - mejor respuesta
   - más sospechoso
   - más humano
5. Se calculan puntos según reglas configuradas.
6. Se avanza a la siguiente ronda.
7. Al final se muestra resumen.

Este modo debe estar preparado para integrar IA Jugadora e IA Maestra con Groq.

---

# 10. INTEGRACIÓN CON IA / GROQ

El proyecto ya tiene prompts de IA Maestra e IA Jugadora y configuración de API keys.

Necesito que la integración real quede preparada o implementada desde el backend.

## Recomendación

Centralizar las llamadas a Groq desde Node.js en un servicio:

```txt
server/services/aiService.js
```

El frontend **NO** debe llamar directamente a Groq.  
Las API keys deben permanecer en backend.

`aiService` debe:

- Leer API key activa desde `config`.
- Leer `prompt_master` desde `config`.
- Leer `prompt_player` desde `config`.
- Generar respuesta de IA Jugadora si el modo lo requiere.
- Generar guía, preguntas o análisis si el modo lo requiere.
- Manejar errores sin romper la partida.
- Permitir fallback si no hay API key configurada.

Si se decide mantener FastAPI:

- Node debe llamar a FastAPI internamente.
- Documentar cómo levantar ambos servidores.
- No duplicar lógica innecesaria.

---

# 11. PROMPTS Y ADMIN

El panel admin actual debe ampliarse.

Actualmente ya permite usuarios, prompts, API keys y estadísticas.  
Necesito mejorarlo para controlar la experiencia del juego.

## A) Gestión de prompts por modo

- Crear prompt
- Editar prompt
- Eliminar o desactivar prompt
- Asignar a modo:
  - `libre`
  - `interrogatorio`
- Definir duración
- Definir orden
- Definir tipo:
  - pregunta
  - debate
  - interrogatorio
  - sospecha
  - creatividad
  - guía
- Activar/desactivar

## B) Configuración de partidas

- Número de rondas
- Duración de respuesta
- Duración de votación
- Mostrar resultados por ronda
- Mostrar ranking final
- Permitir votos
- Permitir votar por uno mismo
- Permitir respuestas anónimas
- Permitir editar respuesta antes de terminar tiempo
- Mínimo de jugadores
- Máximo de jugadores

## C) Configuración de IA

- Prompt IA Maestra
- Prompt IA Jugadora
- Modelo
- Temperatura si aplica
- API keys
- Activar/desactivar IA
- Número de jugadores IA si aplica

## D) Gestión de salas activas

- Ver salas activas
- Ver estado
- Ver jugadores
- Ver modo
- Finalizar partida manualmente
- Cerrar sala
- Reiniciar sala

## E) Estadísticas

- Total de partidas
- Partidas activas
- Respuestas generadas
- Votos registrados
- Modo más usado
- Últimas salas creadas

---

# 12. SOCKET.IO / TIEMPO REAL

Socket.IO ya existe en el proyecto.  
Necesito que lo ordenes y completes para manejar el juego completo.

## ROOM EVENTS

- `room:join`
- `room:leave`
- `room:updated`
- `room:player_joined`
- `room:player_left`
- `room:host_changed`
- `room:settings_updated`

## GAME EVENTS

- `game:started`
- `game:round_started`
- `game:phase_changed`
- `game:answer_submitted`
- `game:all_answers_submitted`
- `game:voting_started`
- `game:vote_submitted`
- `game:all_votes_submitted`
- `game:round_results`
- `game:next_round`
- `game:finished`
- `game:return_to_lobby`

## PLAYER EVENTS

- `player:connected`
- `player:disconnected`
- `player:reconnected`
- `player:typing`
- `player:status_changed`

## Reglas

- Emitir eventos solo a la sala correspondiente.
- No emitir eventos globales innecesarios.
- Todos los jugadores deben mantenerse sincronizados.
- Si un jugador refresca la página, debe poder recuperar estado actual de la partida.
- Si la partida está en curso, debe volver a la pantalla de juego.
- Si la partida terminó, debe volver a sala/lobby.

---

# 13. FUNCIONAMIENTO EN RED LOCAL

La app correrá en local y otros jugadores se conectarán desde celulares.

Necesito que revises y ajustes la configuración para red local.

## Requisitos

- El frontend debe escuchar en `0.0.0.0`.
- El backend debe escuchar en `0.0.0.0`.
- Socket.IO debe aceptar conexiones desde la IP local.
- No usar `localhost` fijo cuando se accede desde celular.
- Usar variables de entorno para API URL y Socket URL.
- Crear o actualizar `.env.example`.

## Variables sugeridas

```env
VITE_API_URL=http://192.168.1.10:3000
VITE_SOCKET_URL=http://192.168.1.10:3000
CLIENT_ORIGIN=http://192.168.1.10:5173
SERVER_HOST=0.0.0.0
SERVER_PORT=3000
```

En desarrollo local desde la misma PC puede funcionar con `localhost`, pero desde celulares debe funcionar con IP local.

Agregar en README instrucciones claras:

1. Cómo obtener la IP local.
2. Cómo iniciar servidor y cliente.
3. Cómo entrar desde celular.
4. Qué puertos abrir en firewall.
5. Cómo configurar `.env`.

---

# 14. RESPONSIVE Y DISEÑO

La mayoría de jugadores entrará desde celular.

Todas las pantallas deben ser responsive.

Pantallas a revisar y mejorar:

- Landing
- Login, si se mantiene
- Lobby
- Crear sala
- Unirse a sala
- Sala de espera
- Juego
- Responder
- Votar
- Resultados
- Ranking final
- Admin

## Reglas de diseño

- Mobile first.
- Botones grandes.
- Inputs cómodos para celular.
- Cards en lugar de tablas grandes.
- No romper textos largos.
- Evitar desbordamientos horizontales.
- Estados visuales claros.
- Diferenciar host de jugador normal.
- Mostrar código de sala de forma visible.
- Pantalla de juego clara y limpia.
- Temporizador visible.
- Feedback cuando se envía respuesta.
- Feedback cuando se vota.
- Loading states.
- Empty states.
- Mensajes de error claros.

Mantener el estilo visual actual del proyecto, pero mejorarlo donde haga falta.

---

# 15. VALIDACIONES

Agregar validaciones en backend y frontend.

## Entrada

- Nombre requerido.
- Nombre máximo 20 o 30 caracteres.
- Limpiar espacios.
- No permitir nombres vacíos.

## Sala

- Código requerido.
- Sala existente.
- Sala no cerrada.
- Sala no llena.
- No unirse duplicado.
- No unirse si la partida ya inició, salvo que se permita espectador.

## Host

- Solo host puede iniciar.
- Solo host puede cambiar modo.
- Solo host puede cambiar configuración.
- Solo host puede finalizar partida manualmente.

## Partida

- No iniciar si ya está jugando.
- No iniciar sin mínimo de jugadores.
- No responder fuera de fase.
- No votar fuera de fase.
- No votar dos veces.
- No votar por respuesta propia si está bloqueado.
- No avanzar ronda si no corresponde.
- No terminar partida dos veces.

## Seguridad

- Sanitizar respuestas.
- Evitar HTML/script en respuestas.
- Validar longitud máxima de respuesta.
- Proteger rutas admin.

---

# 16. ESTRUCTURA RECOMENDADA

Organizar el backend así, si no existe ya:

```txt
server/
  index.js
  db.js
  routes/
    auth.js
    admin.js
    game.js
    anonymous.js
  middleware/
    auth.js
    anonymous.js
  services/
    playerService.js
    roomService.js
    gameSessionService.js
    roundService.js
    answerService.js
    votingService.js
    aiService.js
    adminService.js
  sockets/
    roomSocket.js
    gameSocket.js
  utils/
    codeGenerator.js
    validators.js
    time.js
```

Organizar frontend así, si conviene:

```txt
src/
  pages/
    Landing.tsx
    Lobby.tsx
    Game.tsx
    Admin.tsx
  components/
    RoomCard.tsx
    PlayerList.tsx
    GameTimer.tsx
    AnswerBox.tsx
    VotePanel.tsx
    ResultsPanel.tsx
    HostControls.tsx
  context/
    AuthContext.tsx
    PlayerContext.tsx
    SocketContext.tsx
  services/
    api.ts
    socket.ts
    anonymousPlayer.ts
  types/
    room.ts
    game.ts
    player.ts
```

No es obligatorio usar exactamente esta estructura si el proyecto ya tiene otra, pero sí debes separar responsabilidades y evitar meter toda la lógica en un solo archivo.

---

# 17. FLUJO FINAL ESPERADO

El flujo final debe funcionar así:

1. Jugador entra a la página principal.
2. Escribe su nombre.
3. Presiona Jugar.
4. Entra al lobby.
5. Elige modo libre o interrogatorio.
6. Crea sala.
7. Se convierte en host.
8. Comparte código de sala.
9. Otros jugadores entran desde celular usando la IP local.
10. Escriben su nombre.
11. Entran al lobby.
12. Se unen con código.
13. Aparecen en la sala en tiempo real.
14. El host inicia partida.
15. Todos pasan automáticamente a la pantalla de juego.
16. Se muestra pregunta o prompt.
17. Todos responden.
18. Se pasa a votación.
19. Todos votan.
20. Se muestran resultados.
21. Se avanza de ronda.
22. Al terminar, se muestra ranking final.
23. Todos regresan a la sala/lobby.
24. El host puede cambiar modo o iniciar otra partida.

---

# 18. CRITERIOS DE ACEPTACIÓN

La implementación será correcta cuando:

- Se pueda jugar como anónimo sin login.
- El login/admin actual siga funcionando.
- Se pueda crear sala.
- Se pueda unir a sala por código.
- El creador sea host.
- Solo el host pueda iniciar partida.
- Solo el host pueda cambiar modo/configuración.
- Todos los jugadores vean cambios en tiempo real.
- Al iniciar partida todos pasen a la pantalla de juego.
- Se creen `game_sessions` en base de datos.
- Se creen `game_rounds` en base de datos.
- Se guarden respuestas.
- Se guarden votos.
- Se calculen puntos.
- Se muestre resultado de ronda.
- Se muestre ranking final.
- Al terminar todos vuelvan a sala/lobby.
- El host pueda iniciar otra partida.
- El admin pueda modificar prompts y duraciones.
- La app funcione desde celulares en la misma red local.
- Las vistas sean responsive.
- No se rompa lo que ya existe.

---

# 19. PRIORIDAD DE IMPLEMENTACIÓN

## FASE 1

- Entrada anónima con nombre.
- Guardar jugador anónimo.
- Redirigir al lobby.
- Mantener login/admin actual.

## FASE 2

- Adaptar lobby para anónimos.
- Crear sala como anónimo.
- Unirse a sala como anónimo.
- Roles host/player.

## FASE 3

- Sala de espera en tiempo real.
- Host controls.
- Selector de modo.
- Configuración básica de sala.

## FASE 4

- Tablas de partidas.
- Crear `game_session`.
- Crear `game_round`.
- Iniciar partida.
- Sincronizar a todos con Socket.IO.

## FASE 5

- Pantalla real de juego.
- Mostrar prompt.
- Respuestas por jugador.
- Temporizador.

## FASE 6

- Votaciones.
- Resultados de ronda.
- Puntuaciones.
- Ranking final.

## FASE 7

- Regreso a sala/lobby.
- Reiniciar partida.
- Cambiar modo después de terminar.

## FASE 8

- Mejoras admin.
- Prompts por modo.
- Duraciones.
- Configuración avanzada.

## FASE 9

- Integración Groq.
- IA Maestra.
- IA Jugadora.
- Fallbacks.

## FASE 10

- Responsive completo.
- Red local.
- README.
- `.env.example`.
- Limpieza final.

---

# 20. INSTRUCCIÓN FINAL

Primero analiza el proyecto actual y detecta:

- Archivos existentes.
- Rutas actuales.
- Tablas actuales.
- Componentes actuales.
- Eventos Socket.IO actuales.
- Qué se puede reutilizar.
- Qué falta agregar.

Después implementa por fases.

No elimines funcionalidades existentes.  
No cambies de tecnología.  
No migres a Laravel.  
No rompas login, admin, lobby ni salas actuales.  
No expongas API keys en frontend.  
No uses localhost fijo para celulares.  
Prioriza funcionalidad estable antes que diseño perfecto.  
Documenta cualquier cambio importante.
