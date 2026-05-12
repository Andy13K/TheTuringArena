# Modos de juego actuales - The Turing Arena

Este documento describe como funcionan actualmente los modos `libre` e `interrogatorio` en el proyecto. No describe el diseño ideal, sino el comportamiento real implementado en el codigo al momento de esta revision.

## Resumen rapido

Actualmente existen dos modos seleccionables:

- `libre`
- `interrogatorio`

Ambos usan casi el mismo flujo de partida:

1. El host crea una sala.
2. La sala se crea en estado `waiting`.
3. Se agrega automaticamente un jugador IA a la sala.
4. El host puede cambiar modo, rondas, tiempo de respuesta, tiempo de votacion y maximo de jugadores.
5. El host inicia la partida.
6. Se crea un `game_session`.
7. Se crea una primera ronda en `game_rounds`.
8. Se muestra una pregunta.
9. Todos responden.
10. Se pasa a votacion.
11. Todos votan por una respuesta ajena.
12. Cada voto suma 1 punto a la respuesta votada.
13. Se muestran resultados de ronda.
14. Se avanza a la siguiente ronda o termina la partida.
15. Al final se revela el alias de la IA y luego se muestra el ranking.

## Configuracion actual de sala

Valores por defecto en backend:

```txt
rondas: 3
tiempo de respuesta: 60 segundos
tiempo de votacion: 30 segundos
minimo de jugadores: 2
maximo de jugadores: 8
```

El minimo de jugadores incluye a la IA automatica. Por eso una sala con host + IA ya puede iniciar.

El host puede cambiar:

- Numero de rondas: 1 a 10
- Tiempo de respuesta: 30, 45, 60, 90 o 120 segundos
- Tiempo de votacion: 15, 30, 45 o 60 segundos
- Maximo de jugadores: 2 a 8
- Modo: `libre` o `interrogatorio`

## Modo Libre

### Como selecciona preguntas

El modo `libre` intenta generar una pregunta dinamica usando Groq mediante `generateLibrePrompt`.

Si hay API key de Groq:

- Genera una pregunta nueva.
- La guarda en `game_prompts` con:
  - `mode = libre`
  - `type = ia_generado`
  - `title = Pregunta generada`
  - `content = pregunta completa`
  - `duration_seconds = 60`

Si Groq falla o no hay API key:

- Usa un prompt activo de la tabla `game_prompts` donde `mode = libre`.
- Lo elige aleatoriamente.

### Flujo del jugador

En cada ronda:

1. Se muestra la pregunta completa.
2. El jugador escribe una respuesta de hasta 500 caracteres.
3. Solo puede enviar una respuesta por ronda.
4. Cuando todos responden o acaba el tiempo, pasa a votacion.
5. Se muestran las respuestas mezcladas.
6. El jugador vota por una respuesta que no sea la suya.
7. Cada voto da 1 punto al autor de esa respuesta.

### Rol de la IA

La IA responde como un jugador mas.

Actualmente:

- Tiene alias como cualquier jugador.
- Responde automaticamente en un punto aleatorio entre 45% y 85% del tiempo de respuesta.
- Usa el prompt de IA Jugadora guardado en `config.prompt_player`.
- Usa un perfil secreto generado al iniciar partida si Groq esta disponible.
- Usa memoria de estilo de jugadores humanos para sonar mas parecida al grupo.
- Si Groq falla, usa una respuesta fallback adaptada a la longitud promedio del grupo.

## Modo Interrogatorio

### Diferencia real frente a Modo Libre

Actualmente `interrogatorio` no tiene una mecanica especial diferente.

La diferencia principal es la fuente de prompts:

- Usa prompts donde `mode = interrogatorio`.
- No genera preguntas dinamicas con Groq como hace `libre`.
- El flujo de respuesta, votacion, puntos y resultados es igual al modo libre.

### Prompts actuales

Los prompts iniciales del modo `interrogatorio` son preguntas mas personales o sospechosas, por ejemplo:

- Primer dia en un trabajo, escuela o lugar nuevo.
- Que hace autentica a una persona.
- Algo que daba miedo y se logro superar.
- Que se extrana de la infancia.
- Una decision dificil.

### Lo que NO hace todavia

Aunque el nombre sea `interrogatorio`, actualmente no hay:

- Preguntas directas de una IA Maestra durante la ronda.
- Analisis final de la IA Maestra para descubrir al impostor.
- Voto especifico de "quien creo que es IA".
- Puntuacion especial por detectar a la IA.
- Ocultamiento avanzado de identidad mas alla del alias.
- Rondas de preguntas y respuestas dirigidas a jugadores concretos.

En la practica, hoy es una variante tematica del modo libre.

## Votacion actual

La votacion funciona igual para ambos modos.

Reglas actuales:

- Solo se puede votar durante la fase `voting`.
- Cada jugador puede votar una vez por ronda.
- No se permite votar por la propia respuesta.
- El voto se guarda en la tabla `votes`.
- Cada voto suma 1 punto al autor de la respuesta votada.
- La IA tambien vota automaticamente.

La IA vota:

- Analizando con Groq cual respuesta suena mas artificial, si hay API key.
- Aleatoriamente si Groq falla o no hay API key.

Importante: el texto de la interfaz dice "vota por la mejor respuesta", pero la IA vota intentando detectar la respuesta mas artificial. Esa diferencia puede confundir el objetivo del juego.

## Puntuacion actual

La puntuacion es simple:

```txt
1 voto recibido = 1 punto
```

No hay diferencia por modo.

No existe todavia:

- Bonificacion por detectar a la IA.
- Penalizacion por votar mal.
- Puntos para la IA si engana a los jugadores.
- Puntos para humanos si identifican correctamente a la IA.
- Sistema separado de "mejor respuesta" vs "sospechoso de ser IA".

## Fases actuales

La partida usa estas fases principales:

```txt
answering
voting
results
finished
```

### `answering`

- Se muestra la pregunta.
- Los jugadores escriben respuesta.
- La IA responde automaticamente.
- Si todos responden, avanza antes de que termine el temporizador.
- Si no todos responden, avanza cuando termina el tiempo.

### `voting`

- Se cargan las respuestas de la ronda.
- Los jugadores votan por una respuesta ajena.
- La IA vota automaticamente.
- Si todos votan, avanza antes de que termine el temporizador.
- Si no todos votan, avanza cuando termina el tiempo.

### `results`

- Se cuentan votos.
- Se suman puntos.
- Se muestran respuestas ordenadas por votos.
- Se muestra puntuacion acumulada.
- Despues de unos segundos avanza a la siguiente ronda o finaliza.

### `finished`

- Se marca la sesion como terminada.
- La sala vuelve a estado `waiting`.
- Se revela el alias de la IA.
- Se muestra el ranking final.
- El frontend regresa a la sala/lobby despues de un contador.

## IA y aprendizaje actual

La IA ahora aprende de dos maneras:

### Aprendizaje durante la partida

Al terminar cada ronda:

- Lee respuestas humanas de esa ronda.
- Genera un resumen local del estilo:
  - promedio de palabras
  - si escriben corto o medio
  - uso de minusculas
  - uso de tildes
  - puntuacion final
  - risas o jerga como `jaja`, `jeje`, `xd`
  - palabras recurrentes
  - ejemplos recientes
- Guarda esa informacion en `config.ai_style_memory`.
- Si Groq esta disponible, refina esa memoria con un analisis mas inteligente.

### Aprendizaje al final de la partida

Al finalizar la partida:

- Lee todas las respuestas humanas de la sesion.
- Actualiza la memoria general de estilo.
- Esa memoria se usa en futuras partidas.

### Como usa la memoria al responder

Cuando la IA debe responder:

- Lee `prompt_player`.
- Lee su perfil secreto si existe.
- Lee `ai_style_memory`.
- Lee hasta 12 respuestas humanas recientes de la sesion.
- Construye un prompt de sistema con esas capas.
- Pide a Groq una respuesta corta, humana, imperfecta y adaptada al grupo.

## Salas y host

Cuando se crea una sala:

- El creador es `host`.
- Se agrega una IA automaticamente.
- El host puede iniciar partida, cambiar modo y cambiar configuracion.

Cuando el host sale:

- Se transfiere el host al jugador humano mas antiguo que quede en la sala.
- Si no queda ningun humano, la sala se marca como `finished`.

## Administracion actual

El panel admin permite:

- Ver estadisticas.
- Gestionar usuarios.
- Configurar API keys de Groq.
- Editar prompt de IA Maestra.
- Editar prompt de IA Jugadora.
- Crear, editar, activar/desactivar y eliminar prompts de juego.
- Filtrar prompts por modo.
- Ver y cerrar salas activas.

## Puntos importantes para corregir o decidir

Estos son los puntos mas importantes si vas a ajustar los modos:

1. `interrogatorio` todavia no es un modo mecanicamente distinto.
2. La votacion visual dice "mejor respuesta", pero el juego tambien quiere detectar IA.
3. La IA se agrega siempre automaticamente al crear sala.
4. El minimo de jugadores cuenta a la IA.
5. La puntuacion solo premia recibir votos, no detectar correctamente.
6. No hay voto explicito de "creo que esta respuesta es de la IA".
7. No hay sistema de victoria para humanos vs IA.
8. No hay rol real de IA Maestra dentro del flujo de ronda.
9. La duracion por prompt existe en DB, pero la sala usa `answer_duration` global.
10. El modo libre puede generar prompts dinamicos, pero interrogatorio solo usa prompts guardados.

## Archivos principales relacionados

```txt
server/routes/game.js
server/services/aiService.js
server/db.js
src/pages/Lobby.tsx
src/pages/Game.tsx
src/pages/Admin.tsx
```

## Tablas relacionadas

```txt
rooms
room_players
game_sessions
game_rounds
game_prompts
player_answers
votes
player_scores
config
```

