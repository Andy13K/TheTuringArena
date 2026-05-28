# The Turing Arena - Guia para presentacion

## 1. Idea general del proyecto

**The Turing Arena** es un juego multijugador local inspirado en la **Prueba de Turing**.

La idea principal es simple: varios jugadores humanos entran a una sala y juegan junto a una inteligencia artificial que intenta comportarse como una persona real. Durante la partida, todos responden preguntas, conversan o completan retos, y al final los jugadores votan por quien creen que era la IA.

El objetivo del proyecto es convertir un concepto teorico de inteligencia artificial en una experiencia interactiva, social y facil de entender.

En lugar de explicar la Prueba de Turing solo como teoria, el proyecto permite vivirla como un juego.

## 2. Que problema o concepto demuestra

El proyecto demuestra una pregunta central de la inteligencia artificial:

> Puede una IA comportarse de forma tan natural que los humanos no logren identificarla?

El juego pone a prueba:

- La capacidad de una IA para responder de manera coherente.
- La habilidad de los humanos para detectar patrones artificiales.
- La importancia del contexto en una conversacion.
- La diferencia entre responder correctamente y responder de forma humana.
- Como cambia la percepcion de una IA cuando interactua en tiempo real con varias personas.

## 3. Experiencia del usuario

El flujo para los jugadores es sencillo:

1. El jugador entra a la aplicacion.
2. Escribe su nombre.
3. Puede crear una sala o unirse con un codigo.
4. El anfitrion configura el modo, las rondas y los tiempos.
5. La partida inicia.
6. Cada jugador recibe un alias secreto durante las rondas.
7. Todos responden o conversan segun el modo de juego.
8. Los jugadores votan por quien creen que es la IA.
9. Al final se revela si los humanos detectaron a la IA o si la IA logro pasar como humana.

## 4. Modos de juego

### Modo 1: Interrogatorio

En este modo, la IA Maestra lanza preguntas por rondas.

Cada jugador responde la misma pregunta y luego todos votan por la respuesta que parezca mas sospechosa o menos humana.

Ejemplos de preguntas:

- Cual fue el ultimo lugar al que viajaste?
- Que estas estudiando actualmente?
- Cual es un recuerdo que te marco?
- Que decision sencilla te cuesta tomar?

Este modo se enfoca en detectar coherencia, naturalidad y estilo humano.

### Modo 2: Pulso Humano

Este modo es mas rapido. Busca medir reacciones y respuestas espontaneas.

Incluye:

- Preguntas de eleccion: "Que preferirias, esto o esto?"
- Situaciones rapidas: "Que harias si pasa esto?"
- Frases populares incompletas.
- Historias incompletas que los jugadores deben continuar.

La idea es que la IA tenga que reaccionar como una persona bajo presion.

### Modo 3: Modo Libre

En este modo los jugadores conversan en un chat abierto sobre un tema central.

La IA Jugadora tambien participa en la conversacion e intenta mezclarse con los demas.

Al final, todos votan por el jugador que creen que era la IA.

Este modo es el mas parecido a una conversacion real, porque la IA no solo responde una pregunta, sino que debe analizar lo que los demas escriben.

## 5. Tecnologias utilizadas

| Area | Tecnologia | Para que se usa |
|---|---|---|
| Interfaz | React | Construir las pantallas del juego |
| Lenguaje frontend | TypeScript | Dar mas orden y seguridad al codigo |
| Servidor frontend | Vite | Ejecutar y compilar la aplicacion web |
| Backend | Node.js | Ejecutar la logica del servidor |
| API | Express | Crear rutas para salas, usuarios, partidas y admin |
| Tiempo real | Socket.IO | Sincronizar jugadores, rondas, votos y chat |
| Base de datos | SQLite | Guardar usuarios, salas, rondas, respuestas y votos |
| Driver SQLite | better-sqlite3 | Conectar Node.js con la base de datos |
| Autenticacion | JWT | Identificar a cada jugador de forma segura |
| Passwords admin | bcryptjs | Proteger contrasenas del panel admin |
| Inteligencia artificial | Groq API | Generar preguntas, respuestas y comportamiento de IA |
| Audio | Tone.js | Crear musica y efectos sin depender de archivos externos |
| Estilos | CSS modular por pantalla | Dar identidad visual al juego |

## 6. Arquitectura general

La aplicacion esta dividida en capas. Cada capa tiene una responsabilidad clara.

```mermaid
flowchart TB
    U[Jugadores en navegador o celular] --> F[Frontend React]
    F --> API[Backend Node.js + Express]
    F <--> RT[Socket.IO tiempo real]
    RT <--> API
    API --> DB[(SQLite)]
    API --> IA[Groq API]
    IA --> API
    DB --> API
    API --> F
```

Explicacion sencilla:

- El **frontend** es lo que ven los jugadores.
- El **backend** controla las reglas del juego.
- **Socket.IO** mantiene a todos sincronizados en tiempo real.
- **SQLite** guarda la informacion de partidas, jugadores y votos.
- **Groq** se usa para generar comportamiento inteligente de la IA.

## 7. Frontend: lo que ve el jugador

El frontend esta hecho con **React** y **TypeScript**.

Sus pantallas principales son:

- Pantalla inicial: el jugador escribe su nombre.
- Lobby: permite crear o unirse a una sala.
- Sala de espera: muestra jugadores conectados, codigo de sala y configuracion.
- Juego: muestra preguntas, temporizador, chat, respuestas y votaciones.
- Resultado final: revela si gano la IA o ganaron los humanos.
- Admin: permite configurar aspectos internos como llaves y prompts.

La interfaz tiene una estetica tecnologica, oscura y futurista, pensada para conectar visualmente con el tema de inteligencia artificial.

Tambien se adapto para celulares, porque el juego se puede probar en red local con varios telefonos conectados al mismo WiFi.

## 8. Backend: el motor del juego

El backend esta hecho con **Node.js** y **Express**.

Se encarga de:

- Crear salas.
- Unir jugadores.
- Asignar roles como anfitrion o jugador.
- Controlar el inicio y final de partidas.
- Manejar rondas, tiempos y fases.
- Guardar respuestas.
- Registrar votos.
- Calcular resultados.
- Enviar eventos en tiempo real.
- Comunicarse con la IA.

Una forma simple de entenderlo:

> El frontend muestra el juego, pero el backend decide que esta pasando realmente.

## 9. Comunicacion en tiempo real

Para que todos los jugadores vean lo mismo al mismo tiempo se usa **Socket.IO**.

Esto permite que el servidor envie eventos como:

- Un jugador entro a la sala.
- Un jugador salio.
- La partida empezo.
- Alguien envio una respuesta.
- Alguien voto.
- Cambio la ronda.
- Termino la partida.
- Se revelo la IA.

Sin Socket.IO, cada jugador tendria que refrescar la pagina para ver cambios. Con Socket.IO, la experiencia se siente como un juego en vivo.

```mermaid
sequenceDiagram
    participant J1 as Jugador 1
    participant S as Servidor
    participant J2 as Jugador 2
    participant J3 as Jugador 3

    J1->>S: Envia respuesta
    S->>J2: Notifica que alguien respondio
    S->>J3: Notifica que alguien respondio
    J2->>S: Emite voto
    S->>J1: Actualiza conteo de votos
    S->>J2: Actualiza conteo de votos
    S->>J3: Actualiza conteo de votos
```

## 10. Base de datos

La base de datos se maneja con **SQLite**.

SQLite fue una buena opcion porque:

- Es liviana.
- No necesita instalar un servidor externo.
- Es facil de mover junto con el proyecto.
- Funciona bien para pruebas locales y presentaciones.

Informacion que se guarda:

- Usuarios anonimos y administradores.
- Salas creadas.
- Jugadores dentro de cada sala.
- Partidas iniciadas.
- Rondas.
- Preguntas.
- Respuestas.
- Mensajes del modo libre.
- Votos.
- Resultados finales.
- Configuracion de IA.

```mermaid
erDiagram
    USERS ||--o{ ROOM_PLAYERS : participa
    ROOMS ||--o{ ROOM_PLAYERS : contiene
    ROOMS ||--o{ GAME_SESSIONS : inicia
    GAME_SESSIONS ||--o{ GAME_ROUNDS : tiene
    GAME_ROUNDS ||--o{ PLAYER_ANSWERS : recibe
    GAME_ROUNDS ||--o{ VOTES : registra
    GAME_ROUNDS ||--o{ GAME_MESSAGES : contiene
```

## 11. Autenticacion

El proyecto usa **JWT** para identificar a los jugadores.

Cuando un jugador escribe su nombre, el sistema crea una sesion anonima. No necesita registrarse con correo ni contrasena para jugar.

Esto permite que:

- Cada jugador tenga identidad dentro de la partida.
- El servidor sepa quien respondio.
- El servidor sepa quien voto.
- No se confundan jugadores si hay varios celulares conectados.

Para el panel administrador si existe un login tradicional protegido con contrasena.

## 12. Uso de inteligencia artificial

El proyecto usa IA de dos formas principales:

### IA Maestra

La IA Maestra se encarga de generar o seleccionar preguntas para las rondas.

Su objetivo es que las preguntas tengan sentido, sean variadas y ayuden a diferenciar respuestas humanas de respuestas artificiales.

### IA Jugadora

La IA Jugadora participa como un jugador mas.

Su objetivo es camuflarse entre los humanos.

Para eso debe:

- Leer el contexto de la ronda.
- Analizar respuestas humanas.
- Responder con naturalidad.
- No ser demasiado perfecta.
- No dar respuestas excesivamente largas.
- Adaptarse al estilo de los demas jugadores.

## 13. Por que la IA no esta en el frontend

Las llamadas a Groq se hacen solo desde el backend.

Esto es importante porque:

- Protege las llaves de API.
- Evita exponer configuraciones privadas en el navegador.
- Permite controlar mejor los prompts.
- Permite guardar y analizar informacion de la partida antes de llamar a la IA.

En otras palabras:

> El navegador nunca habla directamente con la IA. El servidor actua como intermediario seguro.

## 14. Flujo de una partida

```mermaid
flowchart LR
    A[Jugador entra con nombre] --> B[Crea o se une a sala]
    B --> C[Sala de espera]
    C --> D[Anfitrion inicia partida]
    D --> E[Preparacion de ronda]
    E --> F[Respuesta o chat]
    F --> G[Votacion]
    G --> H[Resultado de ronda]
    H --> I{Quedan rondas?}
    I -- Si --> E
    I -- No --> J[Revelacion final]
    J --> K[Regreso al lobby]
```

## 15. Fases internas del juego

Cada partida pasa por varias fases:

| Fase | Que ocurre |
|---|---|
| Preparacion | Se muestra un aviso y una barra antes de iniciar |
| Respuesta | Los jugadores responden la pregunta o conversan |
| Votacion | Todos votan por quien creen que es la IA |
| Resultados | Se muestra informacion privada o parcial de la ronda |
| Revelacion final | Se revela si gano la IA o los humanos |
| Regreso al lobby | Los jugadores vuelven a la sala de espera |

## 16. Sistema de alias

Durante las partidas se usan alias secretos.

Esto evita que los jugadores sepan facilmente quien es quien.

La idea es que no se vote por amistad, por costumbre o porque alguien ya sabe como escribe otra persona. En cambio, los jugadores deben analizar las respuestas.

Al final de la partida, se muestran los nombres reales para que todos sepan quien recibio votos.

## 17. Sistema de votacion

El sistema no se enfoca en puntos tradicionales.

Lo mas importante es saber:

- Quien recibio votos.
- Cuantos votos recibio cada jugador.
- Si la IA fue detectada.
- Si los humanos ganaron o perdieron.

Durante la partida, cada jugador puede ver de forma privada si recibio votos. La tabla completa se revela al final.

## 18. Audio y experiencia

El juego incluye musica y efectos de sonido generados desde el frontend con **Tone.js**.

No depende de archivos de audio externos.

El sistema de audio se usa para:

- Clicks de botones.
- Envio de mensajes.
- Inicio de ronda.
- Votaciones.
- Cuenta regresiva.
- Revelacion final.
- Musica de fondo segun la pantalla.

Esto hace que la experiencia se sienta mas parecida a un juego y no solo a un formulario web.

## 19. Diseno visual

La estetica del proyecto es:

- Oscura.
- Tecnologica.
- Inspirada en interfaces de ciencia ficcion.
- Con colores neon controlados.
- Con animaciones suaves.
- Con ondas y fondos dinamicos.

El objetivo visual es reforzar la idea de una arena digital donde humanos e IA compiten.

## 20. Adaptacion a celular y red local

El proyecto esta pensado para que varios jugadores puedan conectarse desde celulares.

Para una prueba en clase:

1. La computadora ejecuta el servidor.
2. Los celulares se conectan al mismo WiFi.
3. Los jugadores abren la IP local de la computadora.
4. Todos entran a la misma sala con un codigo.

Esto permite hacer una demostracion grupal sin publicar el proyecto en internet.

## 21. Panel administrador

El proyecto incluye un panel administrador.

Desde ahi se pueden manejar aspectos internos como:

- Llaves de IA.
- Prompts.
- Configuraciones.
- Informacion del sistema.

Esto separa la experiencia de los jugadores de la configuracion interna del proyecto.

## 22. Retos tecnicos del proyecto

Durante el desarrollo hubo varios retos:

### Sincronizar varios jugadores

Todos deben ver la misma fase al mismo tiempo. Si un jugador esta votando y otro sigue respondiendo, la experiencia se rompe.

Por eso se usan eventos en tiempo real y validaciones en el backend.

### Controlar rondas y temporizadores

El juego tiene tiempos para responder, votar, ver resultados y preparar nuevas rondas.

El backend debe evitar que una ronda avance dos veces o que se creen rondas duplicadas.

### Hacer que la IA parezca humana

Una IA que responde demasiado perfecto se detecta rapido.

Por eso se ajusta para:

- Responder mas corto.
- Analizar contexto.
- No sonar generica.
- No responder siempre de ultima forma evidente.
- Adaptarse al comportamiento del grupo.

### Mantener buena experiencia en celulares

La interfaz debe funcionar en pantallas grandes y pequenas.

Esto implica cuidar botones, textos, menus, tarjetas, temporizadores y controles de audio.

## 23. Aprendizajes principales

El proyecto permite aprender sobre:

- Como construir una aplicacion web completa.
- Como conectar frontend y backend.
- Como manejar comunicacion en tiempo real.
- Como usar una base de datos local.
- Como integrar inteligencia artificial desde el servidor.
- Como disenar una experiencia interactiva.
- Como convertir un concepto teorico de IA en una dinamica jugable.

## 24. Importancia para el curso de inteligencia artificial

The Turing Arena conecta directamente con temas importantes del curso:

- Prueba de Turing.
- Procesamiento de lenguaje natural.
- Generacion de texto.
- Prompts.
- Evaluacion humana de respuestas de IA.
- Comportamiento inteligente en contexto.
- Limitaciones de la IA.
- Interaccion humano-computadora.

El proyecto no solo usa IA, sino que tambien permite cuestionar que significa que una IA "parezca humana".

## 25. Resumen para exposicion

The Turing Arena es un juego web multijugador donde humanos intentan descubrir cual jugador es una IA.

El sistema combina:

- React para la interfaz.
- Node y Express para la logica del servidor.
- Socket.IO para tiempo real.
- SQLite para guardar datos.
- JWT para identificar jugadores.
- Groq para generar comportamiento inteligente.
- Tone.js para audio y dinamismo.

El resultado es una experiencia interactiva que transforma la Prueba de Turing en un juego social, donde la IA no solo responde preguntas, sino que intenta mezclarse con los humanos.

## 26. Posible estructura de diapositivas

Esta seccion no es un prompt. Es una guia de contenido para ordenar la presentacion.

1. **Titulo:** The Turing Arena.
2. **Concepto:** Juego inspirado en la Prueba de Turing.
3. **Objetivo:** Detectar quien es la IA.
4. **Experiencia:** Como entra y juega una persona.
5. **Modos de juego:** Interrogatorio, Pulso Humano y Libre.
6. **Tecnologias:** Frontend, backend, base de datos, IA y audio.
7. **Arquitectura:** Capas principales del sistema.
8. **Flujo de partida:** Desde lobby hasta revelacion final.
9. **Uso de IA:** IA Maestra e IA Jugadora.
10. **Tiempo real:** Como se sincronizan jugadores.
11. **Base de datos:** Que informacion se guarda.
12. **Retos:** Sincronizacion, timers, IA humana y mobile.
13. **Aprendizajes:** Que demuestra el proyecto.
14. **Cierre:** La Prueba de Turing convertida en juego.

