# Especificación para Claude: Actualizar Modos de Juego y Agregar Modo Pulso Humano

## Proyecto: The Turing Arena

Este documento explica los cambios que se deben implementar en los modos de juego actuales del proyecto **The Turing Arena**.

El objetivo principal es mejorar los modos existentes para que el juego se centre realmente en la **Prueba de Turing**, es decir:

> Los jugadores humanos deben descubrir quién era la IA Jugadora.

Actualmente el proyecto ya tiene una buena base técnica con salas, rondas, respuestas, votación, IA automática, temporizadores, ranking y memoria de estilo de la IA. Sin embargo, los modos actuales todavía se parecen mucho entre sí y la votación puede confundir, porque parece orientada a elegir la “mejor respuesta” en lugar de detectar a la IA.

---

# 1. Contexto actual del proyecto

Actualmente existen dos modos seleccionables:

```txt
libre
interrogatorio
```

Ambos usan un flujo muy parecido:

```txt
1. El host crea una sala.
2. Se agrega automáticamente un jugador IA.
3. El host configura modo, rondas y tiempos.
4. El host inicia la partida.
5. Se crea una sesión.
6. Se crea una ronda.
7. Se muestra una pregunta.
8. Todos responden.
9. Se pasa a votación.
10. Todos votan por una respuesta ajena.
11. Cada voto suma 1 punto.
12. Se muestran resultados.
13. Se avanza a la siguiente ronda o termina la partida.
14. Al final se revela el alias de la IA y se muestra ranking.
```

Fases actuales principales:

```txt
answering
voting
results
finished
```

Archivos principales relacionados:

```txt
server/routes/game.js
server/services/aiService.js
server/db.js
src/pages/Lobby.tsx
src/pages/Game.tsx
src/pages/Admin.tsx
```

Tablas relacionadas:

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

---

# 2. Problema principal que se debe corregir

Actualmente la votación no está completamente alineada con el objetivo real del juego.

Problemas detectados:

```txt
- La interfaz puede dar a entender que se vota por la mejor respuesta.
- La IA vota intentando detectar la respuesta más artificial.
- Los jugadores no tienen completamente claro si votan por calidad o por sospecha.
- La puntuación premia recibir votos, pero eso puede ser contradictorio.
- No existe un sistema claro de victoria humanos vs IA.
- Interrogatorio no tiene una mecánica realmente diferente de Libre.
```

A partir de ahora, todos los modos deben dejar claro que la votación principal es:

```txt
Vota por quien crees que era la IA.
```

---

# 3. Objetivo de la actualización

Actualizar los modos actuales y agregar un tercer modo nuevo.

Los modos finales deben ser:

```txt
1. Modo Libre
2. Modo Interrogatorio
3. Modo Pulso Humano
```

Cada modo debe tener una identidad clara:

| Modo | Idea principal |
|---|---|
| Libre | Conversación abierta tipo chat para descubrir a la IA. |
| Interrogatorio | Preguntas directas por ronda para detectar respuestas artificiales. |
| Pulso Humano | Rondas rápidas con frases, decisiones y debates cortos para detectar quién responde menos humano. |

---

# 4. Cambio global obligatorio: votación por sospecha de IA

## 4.1 Nueva intención de voto

En todos los modos, la votación debe representar:

```txt
¿Quién crees que era la IA?
```

No debe presentarse como:

```txt
Vota por la mejor respuesta.
```

Tampoco debe sentirse como un ranking de calidad.

---

## 4.2 Reglas globales de votación

Aplicar estas reglas en todos los modos:

```txt
- Cada jugador puede votar una sola vez por fase de votación.
- No se puede votar por uno mismo.
- La IA Jugadora también puede votar.
- El voto va dirigido a un jugador o a una respuesta asociada a un jugador.
- El jugador con más votos se considera el sospechoso principal.
- Al terminar la votación, se compara el más votado con la IA real.
```

---

## 4.3 Resultado global de una ronda

Al finalizar la votación se debe mostrar:

```txt
- Votos recibidos por jugador.
- Jugador más votado.
- Si el más votado era la IA o no.
```

Ejemplo si aciertan:

```txt
Jugador más votado: Diego
La IA era: Diego

¡GANARON LOS JUGADORES ESTA RONDA!
Detectaron correctamente a la IA.
```

Ejemplo si fallan:

```txt
Jugador más votado: Carlos
La IA era: Diego

PERDIERON ESTA RONDA
La IA logró engañarlos.
```

---

## 4.4 Manejo recomendado de empates

Si hay empate:

```txt
- Si la IA está entre los jugadores empatados con más votos, contar como acierto de los humanos.
- Si la IA no está entre los empatados, contar como victoria de la IA.
```

---

# 5. Sistema de puntuación recomendado

Actualmente el sistema suma 1 punto por cada voto recibido. Eso puede confundir porque recibir votos significa que el jugador fue sospechoso, no necesariamente que ganó.

Se recomienda cambiar la lógica de puntos o separarla en dos conceptos:

## Opción recomendada

Usar puntuación por acierto:

```txt
- Cada humano que vote correctamente por la IA gana 1 punto.
- Si la IA no es descubierta en la ronda, la IA gana 1 punto.
- Si la IA vota por un humano y los humanos fallan, puede ganar punto adicional opcional.
```

## Alternativa si no se quiere cambiar mucho el código

Mantener votos recibidos como estadística, pero no llamarlos “puntos de victoria”.

Renombrar visualmente:

```txt
Puntos actuales -> Sospechas recibidas
Ranking -> Tabla de sospechas
```

Pero para el objetivo real del juego, se recomienda implementar puntos por detección correcta.

---

# 6. Modo Libre actualizado

## 6.1 Descripción

El Modo Libre debe convertirse en una conversación abierta tipo grupo de WhatsApp.

La IA Maestra lanza un tema inicial y todos los jugadores conversan durante un tiempo fijo. La IA Jugadora participa como si fuera una persona real.

Al terminar el tiempo, todos votan por quien creen que era la IA.

---

## 6.2 Flujo del Modo Libre

### Fase 1: Generar tema

La IA Maestra genera un tema de conversación.

Ejemplos:

```txt
¿Qué harías si te despiertas y todos hablan otro idioma?
¿Cuál es una opinión impopular que defenderías?
¿Qué harías si fueras invisible por un día?
¿Qué cosa común te parece sobrevalorada?
```

---

### Fase 2: Chat libre

Se abre un chat grupal por un tiempo configurable.

Recomendación inicial:

```txt
Duración: 4 minutos
```

Durante esta fase:

```txt
- Los jugadores humanos pueden enviar varios mensajes.
- La IA Jugadora también puede enviar mensajes.
- La IA Jugadora debe sonar natural, breve y humana.
- La IA Maestra puede hacer comentarios cortos para mantener viva la conversación.
- Nadie debe saber quién es la IA hasta el final.
```

Ejemplo:

```txt
Tema: ¿Qué harías si fueras invisible por un día?

Carlos: Yo iría a lugares donde normalmente no puedo entrar.
María: Yo asustaría a mis amigos jajaja.
Luis: Yo creo que lo usaría para ayudar a alguien.
Diego: Yo iría al cine gratis.
IA Maestra: Interesante, unos lo usarían para bromas y otros para ayudar.
```

---

### Fase 3: Cierre de chat

Cuando termine el tiempo:

```txt
- Se bloquea el envío de mensajes.
- Se muestra aviso de cierre.
- Se pasa a votación.
```

Mensaje sugerido:

```txt
Tiempo terminado. Ahora voten por el jugador que creen que era la IA.
```

---

### Fase 4: Votación

Cada jugador vota por otro jugador.

Texto de UI:

```txt
¿Quién crees que era la IA?
```

---

### Fase 5: Revelación

Mostrar:

```txt
- Votos por jugador.
- Jugador más votado.
- Alias real de la IA Jugadora.
- Resultado: ganaron humanos o ganó la IA.
```

Si aciertan:

```txt
¡GANARON LOS JUGADORES!
Descubrieron correctamente a la IA.
```

Si fallan:

```txt
PERDIERON
La IA era Diego.
```

El mensaje de derrota debe verse fuerte, idealmente con texto rojo.

---

## 6.3 Consideración técnica

Este modo requiere más cambios que los demás porque necesita chat real en tiempo de partida.

Se pueden agregar fases nuevas:

```txt
topic
chat
voting
results
finished
```

Eventos Socket.IO sugeridos:

```txt
game:topicGenerated
chat:message
chat:masterComment
game:chatEnded
vote:submit
vote:results
game:reveal
```

---

# 7. Modo Interrogatorio actualizado

## 7.1 Descripción

El Modo Interrogatorio debe diferenciarse del Modo Libre.

Aquí la IA Maestra hace preguntas directas, variadas y personales. Cada jugador responde una sola vez por ronda. Después todos votan por quien creen que era la IA.

Además, la IA Maestra debe dar un veredicto propio independiente del voto de los jugadores.

---

## 7.2 Flujo del Modo Interrogatorio

### Fase 1: Pregunta directa

La IA Maestra genera o selecciona una pregunta.

Ejemplos:

```txt
Describe una situación en la que tuviste que improvisar.
¿Qué harías si llegas tarde a una entrevista importante?
Explica cómo se siente tener sueño sin usar la palabra sueño.
¿Qué cosa pequeña te molesta más de lo que debería?
```

---

### Fase 2: Respuestas

Reglas:

```txt
- Cada jugador responde una sola vez.
- La IA Jugadora también responde.
- No se permite editar después de enviar.
- Las respuestas se muestran cuando todos respondan o termine el tiempo.
```

---

### Fase 3: Votación

Texto de UI:

```txt
¿Quién crees que respondió como IA?
```

Cada jugador vota por otro jugador.

---

### Fase 4: Veredicto de IA Maestra

Después de la votación, la IA Maestra analiza las respuestas y da su opinión.

Ejemplo:

```txt
Veredicto de la IA Maestra:
Sospecho de Carlos porque su respuesta fue demasiado neutral y estructurada.
```

Importante:

```txt
- El veredicto de la IA Maestra no reemplaza la votación de los jugadores.
- Puede coincidir o no con el resultado del grupo.
- Sirve como análisis adicional para hacer la ronda más interesante.
```

---

### Fase 5: Resultado

Mostrar:

```txt
Jugador más votado por los jugadores: Luis
Sospecha de IA Maestra: Carlos
La IA real era: Luis
```

Si los jugadores acertaron:

```txt
¡GANARON LOS JUGADORES!
```

Si fallaron:

```txt
PERDIERON
La IA era Luis.
```

---

## 7.3 Consideración técnica

Este modo puede reutilizar casi todo el flujo actual:

```txt
answering
voting
results
finished
```

Solo se debe agregar:

```txt
- Preguntas más directas.
- Texto correcto de votación.
- Cálculo de acierto contra la IA.
- Veredicto de IA Maestra.
```

Evento sugerido:

```txt
master:verdict
```

---

# 8. Nuevo Modo: Pulso Humano

## 8.1 Descripción

Agregar un tercer modo llamado:

```txt
pulso_humano
```

Nombre visible:

```txt
Pulso Humano
```

Este modo está diseñado para ser rápido, divertido y fácil de implementar usando la lógica actual de rondas.

La idea es que la IA Maestra lance dinámicas cortas donde los jugadores respondan con espontaneidad. La IA Jugadora debe intentar sonar natural, pero las respuestas demasiado perfectas, neutrales o formales pueden delatarla.

---

## 8.2 Tipos de ronda dentro de Pulso Humano

Este modo debe mezclar tres tipos de ronda:

```txt
complete_phrase
quick_decision
short_debate
```

Visualmente se pueden mostrar como:

```txt
Completa la frase
Decisión rápida
Debate corto
```

---

# 8.3 Tipo 1: Completa la frase

La IA Maestra muestra una frase incompleta.

Ejemplos:

```txt
Cuando alguien me deja en visto yo...
Lo peor de llegar tarde es...
Si pudiera borrar una app de mi teléfono sería...
Una cosa que nadie admite pero todos hacen es...
Cuando alguien dice “tenemos que hablar” yo...
```

Cada jugador completa la frase.

Ejemplo:

```txt
Frase: Cuando alguien me deja en visto yo...

Carlos: finjo que no me importa, pero sí me importa.
María: reviso si subió historias jajaja.
Luis: digo “bueno, se murió”.
Diego: entiendo que la persona puede estar ocupada.
```

Después se vota por quien parezca más IA.

---

# 8.4 Tipo 2: Decisión rápida

La IA Maestra presenta una situación con dos opciones.

Ejemplos:

```txt
¿Preferirías perder tu celular una semana o no poder hablar una semana?
¿Preferirías llegar tarde siempre o llegar demasiado temprano siempre?
¿Preferirías no usar redes sociales por un mes o no ver series por un mes?
¿Preferirías tener batería infinita o internet infinito?
```

Cada jugador elige una opción y justifica brevemente.

Ejemplo:

```txt
Pregunta: ¿Preferirías perder tu celular una semana o no poder hablar una semana?

Carlos: Perder el celular, hablar sí lo necesito.
María: No hablar, igual escribo.
Luis: Perder el celular, pero llorando.
Diego: Elegiría no hablar porque podría comunicarme por escrito.
```

Después se vota por quien parezca más IA.

---

# 8.5 Tipo 3: Debate corto

La IA Maestra lanza una opinión ligera o polémica.

Ejemplos:

```txt
Dormir con calcetines es sospechoso.
La pizza con piña sí debería existir.
Los audios de WhatsApp deberían durar máximo 30 segundos.
Los lunes deberían ser opcionales.
El arroz combina con casi todo.
```

Cada jugador responde si está de acuerdo o en contra y explica brevemente.

Ejemplo:

```txt
Tema: Dormir con calcetines es sospechoso.

Carlos: Sí, totalmente, eso da calor.
María: No, yo duermo así y soy normal.
Luis: Depende, si hace frío se perdona.
Diego: Considero que depende de la temperatura ambiente.
```

Después se vota por quien parezca más IA.

---

## 8.6 Flujo completo de Pulso Humano

El flujo puede reutilizar el sistema actual:

```txt
1. Inicia ronda.
2. Se elige aleatoriamente un tipo:
   - complete_phrase
   - quick_decision
   - short_debate
3. Se genera o selecciona prompt.
4. Todos responden una sola vez.
5. La IA Jugadora responde automáticamente.
6. Se muestran las respuestas.
7. Todos votan por quien creen que era la IA.
8. Se muestran resultados.
9. Se avanza a la siguiente ronda o termina la partida.
10. Al final se revela la IA y resultado general.
```

---

## 8.7 Reglas de Pulso Humano

```txt
- Las respuestas deben ser cortas.
- Cada jugador responde una sola vez.
- El objetivo es sonar natural, espontáneo y humano.
- La IA Jugadora debe responder de forma breve e imperfecta.
- Se debe evitar que la IA responda demasiado formal.
- La votación siempre es por sospecha de IA.
```

---

## 8.8 Prompts sugeridos para IA Maestra

### Generar ronda de Completa la frase

```txt
Eres la IA Maestra de un juego de Prueba de Turing.
Genera una frase incompleta que los jugadores puedan completar de forma graciosa, cotidiana o espontánea.
Debe ser fácil de entender.
No debe ser ofensiva.
Responde solo con la frase incompleta.
Ejemplo: Cuando alguien me deja en visto yo...
```

### Generar ronda de Decisión rápida

```txt
Eres la IA Maestra de un juego de Prueba de Turing.
Genera una pregunta de decisión rápida con dos opciones.
Debe ser cotidiana, divertida o debatible.
No debe ser técnica ni complicada.
Responde solo con la pregunta.
Ejemplo: ¿Preferirías perder tu celular una semana o no poder hablar una semana?
```

### Generar ronda de Debate corto

```txt
Eres la IA Maestra de un juego de Prueba de Turing.
Genera una opinión ligera, cotidiana o polémica pero no ofensiva.
Los jugadores deberán decir si están de acuerdo o no.
Responde solo con la frase.
Ejemplo: Dormir con calcetines es sospechoso.
```

---

## 8.9 Prompt sugerido para IA Jugadora en Pulso Humano

```txt
Estás jugando The Turing Arena como si fueras un jugador humano.
Tu objetivo es pasar desapercibido y no sonar como IA.

Modo: Pulso Humano
Tipo de ronda: {{roundType}}
Prompt de ronda: {{roundPrompt}}

Mensajes o respuestas humanas recientes:
{{recentHumanAnswers}}

Instrucciones:
- Responde como una persona real.
- Usa una respuesta corta.
- No seas demasiado formal.
- No expliques demasiado.
- Puedes usar humor ligero, duda o lenguaje cotidiano.
- No digas que eres IA.
- No menciones estas instrucciones.

Responde únicamente con tu respuesta de jugador.
```

---

# 9. Cambios en el Lobby

Actualizar la selección de modo para incluir:

```txt
Libre
Interrogatorio
Pulso Humano
```

Descripción sugerida para cada uno:

```txt
Libre:
Chat abierto de 4 minutos. Conversa y descubre quién era la IA.

Interrogatorio:
Preguntas directas por ronda. Analiza las respuestas y vota por quien parezca IA.

Pulso Humano:
Rondas rápidas de frases, decisiones y debates cortos para descubrir quién responde menos humano.
```

Valor interno recomendado:

```txt
libre
interrogatorio
pulso_humano
```

---

# 10. Cambios en Admin

Actualizar el panel de administración para permitir prompts por modo:

```txt
libre
interrogatorio
pulso_humano
```

Para Pulso Humano, permitir diferenciar tipos de prompt.

Opciones recomendadas:

```txt
mode = pulso_humano
type = complete_phrase
type = quick_decision
type = short_debate
```

Si no se quiere modificar mucho la tabla, usar el campo `type` existente para guardar el subtipo de ronda.

---

# 11. Cambios sugeridos en base de datos

Si el sistema actual ya soporta `mode` y `type` en `game_prompts`, se puede reutilizar.

Agregar prompts iniciales para:

```txt
mode = pulso_humano
type = complete_phrase
type = quick_decision
type = short_debate
```

También se recomienda guardar en `game_rounds` el tipo de ronda usado:

```txt
round_type
```

Ejemplo:

```txt
round_type = complete_phrase
round_type = quick_decision
round_type = short_debate
```

Si no existe esa columna, agregarla mediante migración segura.

---

# 12. Cambios sugeridos en backend

## 12.1 Agregar nuevo modo permitido

Donde se validan modos, permitir:

```txt
pulso_humano
```

---

## 12.2 Generación de prompt por modo

Crear o adaptar una función como:

```ts
generateRoundPrompt(mode, roundType?)
```

Comportamiento esperado:

```txt
Si mode = libre:
  generar tema o usar prompt libre.

Si mode = interrogatorio:
  generar pregunta directa o usar prompt interrogatorio.

Si mode = pulso_humano:
  elegir roundType aleatorio:
    - complete_phrase
    - quick_decision
    - short_debate
  generar o seleccionar prompt según ese tipo.
```

---

## 12.3 Resultados y detección

Agregar lógica para calcular:

```txt
mostVotedPlayerId
isAiDetected
aiPlayerId
humanWinners
aiWinner
```

Pseudocódigo:

```ts
const maxVotes = Math.max(...players.map(p => p.voteCount));
const mostVotedPlayers = players.filter(p => p.voteCount === maxVotes);

const isAiDetected = mostVotedPlayers.some(p => p.id === aiPlayerId);

if (isAiDetected) {
  humansWinRound = true;
} else {
  aiWinsRound = true;
}
```

---

## 12.4 Voto de IA Jugadora

La IA Jugadora debe seguir votando automáticamente.

Criterio recomendado:

```txt
- Analizar respuestas.
- Elegir una respuesta humana que pueda parecer sospechosa.
- Evitar votarse a sí misma.
- Si Groq falla, votar aleatoriamente por un jugador humano.
```

---

# 13. Cambios sugeridos en frontend

## 13.1 Texto de votación

Cambiar cualquier texto como:

```txt
Vota por la mejor respuesta
```

Por:

```txt
¿Quién crees que era la IA?
```

O según modo:

```txt
¿Quién crees que respondió como IA?
¿Quién te pareció menos humano?
¿Quién crees que intentaba pasar desapercibido?
```

---

## 13.2 Resultados de ronda

Mostrar claramente:

```txt
Resultados de votación
Jugador más votado
La IA era / todavía no revelar según configuración
Ganaron humanos o ganó la IA en esta ronda
```

Para partidas de varias rondas, se puede decidir:

```txt
- Revelar la IA en cada ronda.
- O mostrar solo si acertaron sin revelar hasta el final.
```

Recomendación inicial para claridad:

```txt
Revelar al final de la partida, no en cada ronda.
```

Pero si el juego actual ya revela al final, mantener esa lógica.

Durante resultados intermedios, mostrar:

```txt
El grupo eligió a: Carlos
Resultado de ronda: sospecha registrada
```

Y al final revelar:

```txt
La IA era Diego.
```

---

## 13.3 Pantalla final

La pantalla final debe mostrar:

```txt
- Alias de la IA.
- Cantidad de rondas donde los humanos acertaron.
- Cantidad de rondas donde la IA engañó al grupo.
- Ganador general.
```

Ejemplo:

```txt
Resultado final

La IA era: Diego

Humanos acertaron: 2 rondas
La IA engañó al grupo: 1 ronda

¡GANARON LOS HUMANOS!
```

Ejemplo si pierde el grupo:

```txt
Resultado final

La IA era: Diego

Humanos acertaron: 1 ronda
La IA engañó al grupo: 2 rondas

PERDIERON
La IA logró pasar desapercibida.
```

---

# 14. Recomendación sobre revelación

Para que la partida tenga misterio, se recomienda:

```txt
- No revelar la IA en cada ronda si hay varias rondas.
- Guardar el resultado de cada votación.
- Revelar al final.
```

Durante las rondas, mostrar solamente:

```txt
Jugador más sospechoso de la ronda: Carlos
```

Al final sí mostrar:

```txt
La IA era: Diego
```

Y calcular:

```txt
- Si la IA fue la más votada en la mayoría de rondas, ganan los humanos.
- Si no, gana la IA.
```

---

# 15. Reglas de victoria final recomendadas

Para partidas de varias rondas:

```txt
- Humanos ganan si detectaron a la IA en la mayoría de rondas.
- IA gana si logró no ser la más votada en la mayoría de rondas.
```

Ejemplo con 3 rondas:

```txt
Ronda 1: más votado Carlos, IA era Diego -> gana IA
Ronda 2: más votado Diego, IA era Diego -> ganan humanos
Ronda 3: más votado Diego, IA era Diego -> ganan humanos

Resultado final: ganan humanos 2-1
```

---

# 16. Estados recomendados

Para no romper el sistema actual, mantener los estados existentes cuando sea posible:

```txt
answering
voting
results
finished
```

Agregar estados solo si son necesarios para Modo Libre:

```txt
topic
chat
```

Estados recomendados finales:

```ts
type GamePhase =
  | 'waiting'
  | 'topic'
  | 'chat'
  | 'answering'
  | 'voting'
  | 'results'
  | 'finished';
```

---

# 17. Eventos Socket.IO sugeridos

Mantener los eventos actuales y agregar solo los necesarios.

Sugeridos:

```txt
game:start
game:phaseChanged
game:roundPrompt
answer:submit
vote:submit
vote:results
master:verdict
game:finalReveal
chat:message
chat:masterComment
```

Para Modo Pulso Humano:

```txt
game:roundType
```

---

# 18. Orden recomendado de implementación

Implementar por fases para evitar romper el proyecto.

## Fase 1: Corregir objetivo de votación

```txt
- Cambiar textos de UI.
- Alinear la IA y jugadores para votar por sospecha de IA.
- Guardar resultado de sospecha por ronda.
```

## Fase 2: Actualizar Interrogatorio

```txt
- Preguntas más directas.
- Una respuesta por jugador.
- Veredicto de IA Maestra.
- Resultado humanos vs IA.
```

## Fase 3: Agregar Pulso Humano

```txt
- Nuevo modo en lobby.
- Nuevo modo en backend.
- Tipos de ronda:
  - complete_phrase
  - quick_decision
  - short_debate
- Prompts específicos.
- Reutilizar fases actuales.
```

## Fase 4: Actualizar Libre

```txt
- Convertirlo en chat abierto.
- Agregar tema inicial.
- Agregar mensajes de IA Jugadora.
- Agregar comentarios de IA Maestra.
- Votación final.
```

## Fase 5: Pulir puntuación y pantalla final

```txt
- Humanos vs IA.
- Rondas acertadas.
- Rondas donde la IA engañó.
- Pantalla final clara.
```

---

# 19. Criterios de aceptación

La implementación estará correcta cuando:

```txt
- El lobby muestre Libre, Interrogatorio y Pulso Humano.
- La votación ya no diga "mejor respuesta".
- La votación diga claramente que se vota por quien parece IA.
- Interrogatorio tenga preguntas directas y veredicto de IA Maestra.
- Pulso Humano funcione con los tres tipos de ronda.
- La IA Jugadora responda y vote en todos los modos.
- Se calcule si los humanos detectaron a la IA.
- La pantalla final muestre si ganaron humanos o ganó la IA.
- Modo Libre pueda convertirse en chat abierto sin romper los otros modos.
- El admin permita gestionar prompts del nuevo modo.
```

---

# 20. Instrucción final para Claude

Analiza el código actual antes de modificar.

Prioriza no romper la lógica existente de salas, rondas, respuestas, votaciones, IA automática y temporizadores.

Primero corrige la intención general del juego:

```txt
El objetivo no es votar la mejor respuesta.
El objetivo es detectar a la IA.
```

Luego actualiza los modos existentes y agrega el nuevo modo:

```txt
libre
interrogatorio
pulso_humano
```

Implementa los cambios de forma incremental, reutilizando el flujo actual cuando sea posible.

El modo más fácil de agregar es **Pulso Humano**, porque puede reutilizar el sistema actual de rondas, respuestas, votación y resultados.

El modo más complejo es **Libre actualizado**, porque requiere chat abierto con múltiples mensajes por jugador.
