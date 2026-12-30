# Guía práctica de cys

Cómo usar `cys` en el día a día: qué comando escribir, qué te va a preguntar y qué hacer si algo se
corta. La referencia completa está en el [README](README.md).

## Antes de empezar

- El plugin instalado: `/plugin marketplace add bacsystem/agent-toolkit` y
  `/plugin install cys@bacsystem`. Después, abre una sesión nueva.
- Node 20 o más nuevo y `git`. Para empezar desde un issue o abrir el PR, también `gh` con sesión.
- Un repo con al menos un commit y sin cambios sin guardar.

La preparación completa (agentes, archivo de contexto, permisos) está en
[Primeros pasos con cys](../../README.md#primeros-pasos-con-cys).

## Qué escribo

| Tengo | Escribo |
|---|---|
| Una idea | `/cys:flow /ruta/al/repo "exportar los pedidos a CSV"` |
| Un issue de GitHub | `/cys:flow /ruta/al/repo #67` |
| Un plan aprobado | `/cys:run-plan <plan> /ruta/al/repo feature/exportar-pedidos` |
| Una corrida que se cortó | El mismo `/cys:run-plan`, con el mismo plan y la misma rama |
| Un cambio ya hecho que quiero revisar | «revisa este cambio con `cys:check`» |
| Un arreglo de una línea o una pregunta | Nada de `cys`: pídelo directamente |

## Qué pasa, paso a paso

`cys` pregunta las cosas de una en una. Con `/cys:flow` el orden es este:

| Momento | Qué hace `cys` | Qué decides tú |
|---|---|---|
| 1. Inicio | Revisa el repo y te dice la ruta que va a seguir | La rama base, si no hay `develop`, y el nombre de la rama de integración |
| 2. Diseño | Pregunta lo que falta, propone opciones y escribe la especificación | Si la apruebas. Sin tu aprobación no sigue |
| 3. Plan | Divide el trabajo en tareas | Si algo no te convence, pide el cambio aquí: es más barato que después |
| 4. **Modo** | Recomienda ligero o paralelo, con el motivo y el gasto estimado | **Cuál usar** |
| 5. Implementación | Escribe el código con sus pruebas y lo revisa | En paralelo: los agentes, si abre el PR y tu autorización para los merges |
| 6. Cierre | Te dice qué hizo, qué probó y qué quedó abierto | La versión y el PR con `git-flow`. El merge del PR siempre es tuyo |

## ¿Ligero o paralelo?

El modo se elige **después del plan**, porque depende de cuántas tareas salgan y de cuántas puedan
correr a la vez. Si ya sabes cuál quieres, dilo al empezar: `cys` lo anota y te pide confirmarlo en
el paso 4.

| | Ligero | Paralelo |
|---|---|---|
| Elígelo si | El plan tiene menos de 5 tareas, o van una detrás de otra | Hay 5 tareas o más y al menos 2 pueden correr a la vez |
| Quién implementa | Tu sesión, tarea por tarea | Un agente por tarea |
| Tu sesión mientras tanto | Ocupada | Libre: corre en segundo plano |
| Revisión | Una, al final | Una por tarea y otra al final |
| Gasto estimado | Unos 40.000 tokens por tarea | Unos 200.000 tokens por tarea |

Si dudas, usa el ligero. El modo no se puede cambiar con la corrida empezada.

## Un ejemplo

Conversación resumida e ilustrativa; el texto exacto cambia en cada caso.

```text
Tú    /cys:flow /home/ana/tienda "exportar los pedidos a CSV"
cys   Ruta: diseño → plan → modo → implementación. La implementación puede ser ligera (en esta
      sesión) o paralela (un agente por tarea). Lo eliges después del plan, con mi recomendación.
      ¿Desde qué rama parto? Suele ser main.
Tú    main
cys   ¿Cómo llamo a la rama de integración? Sugiero feature/exportar-pedidos.
Tú    esa
cys   ¿El CSV lleva todos los pedidos o solo los del filtro actual?
Tú    los del filtro
      … más preguntas, el diseño y la especificación …
Tú    apruebo la especificación
cys   El plan tiene 3 tareas. Recomiendo el modo ligero: el paralelo compensa desde 5 tareas.
      Gasto estimado: 120.000 tokens en ligero y 600.000 en paralelo. ¿Cuál uso?
Tú    ligero
```

## Mientras corre en paralelo

- Pregunta «¿cómo va el workflow?» o abre `/workflows`.
- Si aparece un permiso para `git merge`, es normal: la corrida espera tu respuesta.
- Para autorizar los merges, nombra las ramas. Un «sí» no basta: «autorizo mergear de `task-1` a
  `task-6` en `feature/exportar-pedidos`».

## Si algo sale mal

| Qué pasó | Qué hago |
|---|---|
| Se cerró la sesión o se cortó | `/cys:run-plan` con el mismo plan, repo y rama. Lo terminado no se repite |
| Una tarea falló | Lee el motivo en `.cys/state.json`, corrige la causa si está fuera del código y reanuda igual |
| Dice que la corrida puede seguir viva | Hubo cambios hace menos de 2 horas. Si sabes que terminó, sigue adelante |
| Dice que ya hay ramas `task-N` | Son de un plan anterior. Te las muestra y decides si borrarlas o renombrarlas |
| Dice que el repo tiene cambios sin guardar | Haz commit o guárdalos aparte, y vuelve a lanzar el comando |

## Dónde queda cada cosa

| Archivo | Qué tiene |
|---|---|
| `docs/cys/specs/` | Las especificaciones |
| `docs/cys/plans/` | Los planes |
| `.cys/pending.md` | Lo que quedó abierto |
| `.cys/light-review.md` | La revisión final, en modo ligero |
| `.cys/final-review.md` | La revisión final, en paralelo |
| `.cys/handoff.md` | El título y el texto sugeridos para el PR, en paralelo |

`docs/cys/` va en el repo. `.cys/` es local: `cys` la agrega al `.gitignore`.

## Tres consejos

1. Empieza con algo pequeño, de 2 o 3 tareas y en modo ligero, para conocer el flujo.
2. Lee la especificación antes de aprobarla: todo lo demás sale de ahí.
3. Si el repo no tiene `CLAUDE.md`, ejecuta antes `project-context`: así `cys` conoce las
   pruebas y las reglas del proyecto.
