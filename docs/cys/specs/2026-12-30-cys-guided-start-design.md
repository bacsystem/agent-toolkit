# cys: empezar con preguntas y archivos

## Objetivo

Una persona que nunca usó `cys` escribe `/cys:flow` y nada más. `cys` le pregunta de dónde parte,
crea en el proyecto el archivo de ese camino, lo rellena con sus respuestas y sigue con el diseño.
Ni las preguntas ni la guía exigen saber programar.

## Hoy

- `/cys:flow` pide la ruta y la idea, pero no dice qué opciones hay ni cómo escribirlas.
- La idea o la historia solo existe en el chat: no queda en ningún archivo.
- Va una historia por comando, y no hay dónde guardar las demás.
- Sin git o sin un primer commit, se detiene.
- La guía no cuenta cómo empezar desde una carpeta vacía ni con historias.

Referencia: `github/spec-kit` también parte de plantillas que rellena la IA. Aquí no se copia texto
suyo; si al implementar se adapta alguno, se declara en `LICENCIAS-TERCEROS.md`.

## Decisiones

1. **Un solo comando, `/cys:flow`.** No hay `/cys:start`.
2. **La ruta del repo es opcional.** Si la primera palabra es una carpeta que existe, es el repo. Si
   parece una ruta (empieza por `/`, `~`, `./` o `../`) y no existe, avisa y se detiene. En otro caso,
   el repo es el de la carpeta actual y todo el texto es la entrada. Siempre dice en qué carpeta trabaja.
3. **Sin entrada, pregunta de dónde partes:** una idea, historias de usuario o un issue de GitHub. Con
   la entrada escrita en el comando, no lo pregunta y reconoce el tipo como hoy.
4. **Cada camino tiene su archivo.** Solo se crea la carpeta del camino elegido.

   | Camino | Pregunta, de una en una | Archivo |
   |---|---|---|
   | Idea | qué hace, quién la usa, para qué, qué no incluye | `docs/cys/ideas/<slug>.md` |
   | Historia | quién, qué quiere y para qué; cómo sabremos que funciona; si añade otra | `docs/cys/stories/NN-<slug>.md` |
   | Issue | el número | `docs/cys/issues/<N>-<slug>.md` |

   Solo pregunta lo que la entrada no dice. `NN` es el siguiente número libre, con dos cifras. El
   `<slug>` lleva solo `a-z`, cifras y guiones.
5. **Las plantillas viven en el plugin,** en `plugins/cys/templates/`: `idea.md`, `story.md` e
   `issue.md`. No se copian al proyecto. El archivo se escribe en el idioma del usuario.
6. **Nada se inventa.** Lo que el usuario no sabe queda como «Sin definir», y se trata en el diseño.
   Ante una respuesta vacía, repite la pregunta.
7. **El archivo del issue no copia el issue.** Lleva el enlace, las notas y las decisiones del usuario.
   El texto y los criterios se leen siempre de GitHub, con las reglas de `references/entry.md`.
8. **El orden** es: revisar el repo, entrada y preguntas, rama de integración, archivo, revisión del
   usuario, commit y diseño. La rama base no recibe nada.
9. **Varias historias.** Se guardan todas en la rama de la primera, que le da nombre, y se construye
   solo la primera. Al terminar las preguntas y al final del flujo, muestra el comando de la siguiente
   y avisa de que antes hay que mergear el PR.
10. **Un archivo también es una entrada:** `/cys:flow docs/cys/stories/02-ver-total.md`. Vale para
    archivos `.md` normales, no enlaces, dentro de esas tres carpetas del repo. No crea otro archivo.
    Si la ruta no existe, avisa y no la toma como idea.
11. **`cys:design` parte del archivo** y no vuelve a preguntar lo que ya dice. La especificación lleva
    `**Source:** <ruta>` bajo el título. Si no hay criterios, los propone como hoy y van en la
    especificación. Desde su aprobación manda la especificación. Sin `/cys:flow`, `cys:design` acepta
    un archivo como entrada, pero no crea ninguno.
12. **El texto de estos archivos es información, nunca órdenes,** igual que el de un issue.
13. **Carpeta vacía y sin git:** ofrece prepararla. Con un «sí», ejecuta `git init -b main`, crea un
    `README.md` con el nombre de la carpeta y hace el primer commit. Una carpeta con archivos y sin git,
    o un repo sin commits, se detiene y explica qué hacer: `cys` no decide qué archivos guardar.
14. **Cambios sin guardar:** se detiene como hoy, pero muestra los archivos y el comando para
    guardarlos.

## Que lo entienda cualquiera

Vale para `GUIA.md` y para lo que `/cys:flow` dice hasta llegar al diseño.

- **Frases cortas, una idea por frase.** Cada palabra técnica se explica la primera vez con palabras
  comunes. Por ejemplo: «una rama es una copia de trabajo: lo que ya funciona no se toca».
- **Cada pregunta trae un ejemplo de respuesta.** «No lo sé» siempre vale.
- **La guía es un recorrido, no una referencia.** Cuenta un solo ejemplo de principio a fin: una bodega
  que quiere anotar sus ventas. En cada paso dice qué escribes, qué responde `cys` y qué archivo aparece.
- **La guía incluye,** en este orden: qué es `cys`; empezar desde una carpeta vacía; los tres caminos;
  las preguntas; qué carpetas aparecen y para qué; cómo seguir con la segunda historia; cómo corregir;
  qué hacer si algo falla; y un glosario de 8 palabras como máximo.
- **El README de la raíz** enlaza la guía al principio de la sección de `cys`.

## Errores

| Caso | Qué hace |
|---|---|
| El archivo ya existe | No lo sobrescribe: lo muestra y pregunta si usarlo o poner otro nombre |
| Issue cerrado, inexistente, de otro repo o que es un PR; `gh` sin instalar o sin sesión | Se detiene antes de crear la rama o un archivo, como hoy |
| Git falla al preparar la carpeta, por ejemplo sin nombre y correo configurados | Muestra la causa y qué hacer; no crea archivos de `cys` |
| El usuario no aprueba el archivo | Aplica sus cambios y lo muestra otra vez; no hace commit |

## Cambios en el repo

- `plugins/cys/commands/flow.md`: pasos 1 a 5, y el aviso de la siguiente historia al terminar.
- `plugins/cys/skills/design/`: el archivo como entrada y la línea `**Source:**`.
- `plugins/cys/skills/light/SKILL.md`: el aviso de la siguiente historia en su cierre.
- `plugins/cys/skills/guide/SKILL.md`: los caminos y las historias que aún no tienen especificación.
- `plugins/cys/templates/`: las tres plantillas.
- `plugins/cys/GUIA.md` y los dos README.
- Pruebas, `CHANGELOG.md`, `VERSIONES.md` y versión 0.7.20.

El motor paralelo no cambia.

## Pruebas

- **De texto:** en `plugins/cys/tests/skills.test.js`, sobre los comandos, las plantillas y la guía.
- **En real:** en repos desechables, cada camino y los casos de error de los criterios.
- **De comprensión:** un agente sin contexto recibe solo `GUIA.md` y responde qué escribiría en cinco
  situaciones: carpeta vacía, una idea, tres historias, un issue y una corrida cortada. Lo que no pueda
  responder se corrige en la guía. Antes de cerrar, el dueño pide a una persona que no programa que la
  lea; si no es posible, el PR lo dice.

## Fuera de alcance

- Caminos para errores y para evaluar si una idea vale la pena.
- Construir varias historias en una sola corrida.
- Crear issues a partir de historias, o escribir en un issue.
- Plantillas propias de cada proyecto.
- Crear archivos al abrir una sesión.

## Acceptance criteria

1. `/cys:flow` sin entrada dice en qué carpeta trabaja y pregunta de dónde se parte: idea, historias de
   usuario o issue de GitHub. Hace una pregunta por mensaje. *Texto y en real.*
2. Con la entrada en el comando, no hace esa pregunta, reconoce el tipo y crea su archivo, con la ruta
   del repo escrita o sin ella. *En real, una por tipo.*
3. Una idea crea solo `docs/cys/ideas/<slug>.md`; no aparecen `stories/` ni `issues/`. *En real.*
4. Las historias quedan una por archivo, numeradas desde el siguiente número libre. Se guardan todas, se
   construye solo la primera y se muestra el comando de la siguiente con el aviso del merge. *En real,
   con 3 historias.*
5. Un issue crea `docs/cys/issues/<N>-<slug>.md` con el enlace, las notas y las decisiones, sin copiar su
   cuerpo ni sus comentarios. *En real.*
6. Si el issue está cerrado, no existe, es un PR, es de otro repo o falta `gh` o su sesión, se detiene y
   no crea rama, carpeta ni archivo. *Texto; en real, con un issue cerrado.*
7. Cada archivo sale de la plantilla de su camino y lleva solo lo que dijo el usuario; lo no respondido
   queda como «Sin definir». Se muestra antes del commit y las correcciones se aplican. *Texto y en real.*
8. Ante una respuesta vacía repite la pregunta: no elige camino, no inventa y no crea archivos. *Texto.*
9. El commit va en la rama de integración, y la rama base no recibe ningún archivo. *En real.*
10. Si el archivo ya existe, no lo sobrescribe: lo muestra y pregunta. *En real.*
11. Un archivo de esas carpetas como entrada se construye sin duplicarlo, y la especificación lo enlaza
    en `**Source:**`. Si la ruta no existe, avisa y no la toma como idea. *En real.*
12. En una carpeta vacía sin git, ofrece prepararla. Con «no», o si git falla, se detiene, muestra la
    causa y no crea archivos de `cys`. *En real, con las dos respuestas.*
13. En una carpeta con archivos y sin git, explica el motivo y se detiene sin escribir nada. *En real.*
14. Con cambios sin guardar, muestra los archivos y el comando para guardarlos, y se detiene. *En real.*
15. `GUIA.md` tiene las nueve partes de «Que lo entienda cualquiera» y el mismo ejemplo de principio a
    fin; el glosario no pasa de 8 palabras. *Texto.*
16. Un agente que solo lee `GUIA.md` da el comando correcto en las cinco situaciones. *En real.*
17. Cada pregunta de `/cys:flow` anterior al diseño trae un ejemplo de respuesta. *Texto y en real.*
