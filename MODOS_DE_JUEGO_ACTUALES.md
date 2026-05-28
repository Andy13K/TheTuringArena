# Modos de juego actuales - The Turing Arena

Este documento describe como funcionan actualmente los modos despues de los cambios aplicados.

## Objetivo global

El objetivo ya no es votar por la mejor respuesta.

En todos los modos, la votacion representa una sospecha:

```txt
Quien crees que era la IA?
```

La IA real no se revela en cada ronda. Se guarda el resultado de cada ronda y se revela al final de la partida.

## Flujo base compartido

Los tres modos actuales reutilizan el mismo flujo tecnico:

```txt
1. El host crea o configura una sala.
2. La sala incluye jugadores humanos y una IA Jugadora.
3. El host inicia la partida.
4. Se crea una game_session.
5. Se crea una game_round.
6. Se muestra un prompt de ronda.
7. Cada jugador envia una respuesta.
8. Se pasa a votacion.
9. Cada jugador vota por una respuesta ajena que parezca IA.
10. Se calculan sospechas y puntos de deteccion.
11. Se muestra resultado de ronda sin revelar la IA real.
12. Se avanza a la siguiente ronda o se termina.
13. Al final se revela el alias de la IA y el ganador general.
```

Fases usadas:

```txt
answering
voting
results
finished
```

## Estados de sala

Las salas usan estos estados principales:

```txt
waiting  - Sala creada/lista para configurar jugadores, modo y tiempos.
playing  - Partida activa; no se permite cambiar modo ni entrar como jugador nuevo.
closed   - Sala deshecha, vacia o cerrada por admin; ya no se puede reutilizar el codigo.
```

Cuando una partida termina correctamente, la `game_session` queda como `finished`, pero la sala vuelve a `waiting` para que el host pueda jugar otra vez con el mismo grupo. Cuando el host deshace la sala o ya no queda ningun humano dentro, la sala pasa a `closed`.

## Puntuacion

La puntuacion actual funciona asi:

```txt
- Cada humano que vote correctamente por la IA gana 1 punto.
- Si la IA no queda entre los jugadores mas sospechosos, la IA gana 1 punto.
- Si hay empate y la IA esta entre los mas votados, cuenta como acierto humano.
- El ganador final se decide por rondas ganadas: humanos vs IA.
```

Los resultados de ronda muestran:

```txt
- Sospecha principal.
- Cantidad de sospechas recibidas.
- Respuestas de la ronda.
- Puntos de deteccion acumulados.
```

La pantalla final muestra:

```txt
- Si ganaron los humanos o gano la IA.
- Alias real de la IA.
- Rondas donde los humanos detectaron.
- Rondas donde la IA engano al grupo.
- Ranking de puntos.
```

## Modo Libre

Valor interno:

```txt
libre
```

Estado actual:

```txt
Funcional como chat abierto de conversacion unica.
```

Funcionamiento:

```txt
1. La IA Maestra genera o selecciona un tema abierto.
2. Se abre un chat durante 2 a 5 minutos, configurable por el host.
3. Los humanos pueden enviar varios mensajes cortos.
4. La IA Jugadora recibe un perfil secreto guatemalteco unico para esa partida.
5. La IA Jugadora envia mensajes automaticos durante la conversacion, defendiendo su identidad si la acusan y sospechando de otros si corresponde.
6. Al terminar el tiempo, el chat se convierte en una opcion votable por jugador.
7. Todos votan por el jugador que crean que era la IA.
8. Se revela la IA al final de esa unica conversacion.
```

Nota:

Para mantener compatibilidad con la votacion actual, los ultimos mensajes de cada jugador se compactan en `player_answers` al cerrar el chat. Aunque tecnicamente se vote una entrada, visual y logicamente representa votar por ese jugador.

## Modo Interrogatorio

Valor interno:

```txt
interrogatorio
```

Estado actual:

```txt
Funcional con preguntas directas y veredicto de IA Maestra.
```

Funcionamiento:

```txt
1. Se muestra una pregunta directa.
2. Cada jugador responde una vez.
3. La IA Jugadora responde automaticamente.
4. Todos votan por quien respondio como IA.
5. La IA Maestra genera un veredicto independiente.
6. Se muestra sospecha del grupo y sospecha de IA Maestra.
```

Importante:

El veredicto de IA Maestra es analisis adicional. No reemplaza la votacion humana ni cambia la puntuacion.

## Modo Pulso Humano

Valor interno:

```txt
pulso_humano
```

Estado actual:

```txt
Funcional reutilizando rondas, respuestas, votacion y resultados.
```

Tipos de ronda:

```txt
complete_phrase
quick_decision
story_completion
```

Etiquetas visuales:

```txt
Completa la frase
Elige rapido
Historia incompleta
```

Funcionamiento:

```txt
1. Al iniciar cada ronda se elige un tipo de Pulso Humano.
2. Se genera o selecciona un prompt de ese tipo.
3. Todos responden de forma corta.
4. La IA Jugadora responde intentando sonar natural y espontanea.
5. Todos votan por quien parecio menos humano.
6. Se calcula si la IA fue detectada.
```

Prompts base sembrados:

```txt
complete_phrase: 3 prompts
quick_decision: 3 prompts
story_completion: 3 prompts
```

El panel Admin permite crear, editar, activar o desactivar prompts para `pulso_humano`.

## IA Jugadora

La IA Jugadora:

```txt
- Responde automaticamente en cada ronda.
- Usa memoria de estilo de respuestas humanas recientes.
- En Modo Libre usa un perfil secreto guatemalteco con ciudad/departamento, ocupacion, hobbies, dato personal, opinion y estilo propio.
- En Modo Libre no manda mensajes por rafagas de tiempo: espera participacion humana y responde despues de leer el historial reciente.
- En partidas pequenas de Modo Libre, intenta alternar: responde despues de un humano y espera que participe el otro antes de volver a intervenir.
- En Modo Libre responde corto, casual, menos perfecto, con tildes omitidas de vez en cuando y muletillas naturales si el grupo escribe asi.
- En Modo Libre analiza el historial del chat con alias y puede defenderse o acusar a jugadores con poca participacion o respuestas demasiado perfectas.
- En Pulso Humano responde mas corto y menos formal.
- Vota automaticamente por una respuesta ajena que parezca IA.
- Si Groq no esta configurado, usa respuestas fallback.
```

## Aprendizaje acumulado

El proyecto ya guarda memoria de estilo en `config.ai_style_memory`. Esa memoria se actualiza con respuestas y mensajes humanos de las partidas, incluyendo el chat de Modo Libre. La IA usa esa memoria en partidas futuras para ajustar longitud, puntuacion, tildes, muletillas y nivel de detalle, sin copiar mensajes exactos.

## Alias de jugadores

Los alias ahora se generan combinando muchos prefijos y sufijos, incluyendo referencias neutras y guatemaltecas. Dentro de una sala no se repiten; si se agotan combinaciones, se crea un alias numerico unico de respaldo.

## IA Maestra

La IA Maestra:

```txt
- Genera preguntas dinamicas para Libre.
- Genera dinamicas de Pulso Humano si hay API key.
- Da veredicto independiente en Interrogatorio.
```

## Tablas relacionadas

```txt
game_sessions
game_rounds
game_prompts
player_answers
votes
player_scores
```

Columnas importantes agregadas a `game_rounds`:

```txt
round_type
ai_player_id
most_voted_player_id
ai_detected
human_win
ai_win
result_metadata
```

## Pendiente principal

Lo mas importante que todavia falta es pulir el chat de Modo Libre:

```txt
- Agregar comentarios cortos de IA Maestra durante el chat.
- Mostrar aviso visual cuando la IA Maestra intervenga.
- Mejorar el resumen de mensajes antes de votar.
```
