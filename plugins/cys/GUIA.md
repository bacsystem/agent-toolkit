# Guía rápida de cys

`cys` te ayuda a construir algo por pasos: **diseño → plan → código → revisión**. Tú apruebas y él
trabaja.

## Empieza aquí

1. Instala el plugin y abre una sesión nueva de Claude Code:

   ```
   /plugin marketplace add bacsystem/agent-toolkit
   /plugin install cys@bacsystem
   ```

2. Guarda tus cambios con un commit. `cys` no empieza si hay cambios sin guardar.
3. Escribe qué quieres:

   ```
   /cys:flow /ruta/al/repo "exportar los pedidos a CSV"
   ```

4. Responde a sus preguntas, de una en una. Es todo lo que necesitas para empezar.

## Qué comando uso

| Quiero… | Comando |
|---|---|
| Construir algo desde cero | `/cys:flow /ruta/al/repo "mi idea"` |
| Resolver un issue de GitHub | `/cys:flow /ruta/al/repo #67` |
| Ejecutar un plan que ya aprobé | `/cys:run-plan <plan> /ruta/al/repo feature/mi-rama` |
| Seguir algo que se cortó | `/cys:run-plan`, con el mismo plan, repo y rama |
| Saber por dónde voy | `/cys:guide ¿qué me falta?` |
| Revisar código ya escrito | `/cys:check revisa los cambios de esta rama` |
| Crear la versión y el PR | `/git-flow` (se instala [aparte](../../README.md#primeros-pasos-con-cys)) |
| Arreglar una línea o preguntar algo | Ninguno: pídelo directamente |

`<plan>` es la ruta de un archivo de `docs/cys/plans/`.

## Qué me va a preguntar

| Paso | Tú decides |
|---|---|
| 1. Inicio | El nombre de la rama de trabajo |
| 2. Diseño | Si apruebas la especificación (qué se va a construir) |
| 3. Plan | Si las tareas te convencen |
| 4. Modo | Ligero o paralelo |
| 5. PR | Si se crea: en paralelo te lo pregunta antes de empezar; en ligero, al final. El merge del PR siempre lo haces tú |

## ¿Ligero o paralelo?

Se elige después del plan, y `cys` te recomienda uno.

| | Ligero | Paralelo |
|---|---|---|
| Úsalo con | Menos de 5 tareas | 5 tareas o más, si algunas pueden ir a la vez |
| Quién trabaja | Tu sesión, tarea por tarea | Varios agentes a la vez |
| Gasto | Menor | Unas 5 veces más por tarea |

**¿Dudas? Elige ligero.** No se puede cambiar a mitad de camino.

**En paralelo te pedirá permiso para unir las ramas.** Un «sí» no basta, tienes que nombrarlas:

> Autorizo mergear de `task-1` a `task-6` en `feature/mi-rama`

## Revisar y corregir el diseño o el plan

No hay un comando especial: pídelo con tus palabras.

| Quiero… | Escribo |
|---|---|
| Revisar el diseño | «Revisa `docs/cys/specs/<archivo>`: dime qué falta o no está claro. No cambies nada» |
| Revisar el plan | «Revisa `docs/cys/plans/<archivo>` contra su especificación. No cambies nada» |
| Corregir un error | «Corrige esto en ese mismo archivo y haz commit: …» |

- **¿El error está en el diseño?** Corrige primero el diseño y después el plan.
- **¿Ya empezó a programar?** Detenlo, corrige el plan sin cambiar los números de las tareas y sigue
  con `/cys:run-plan`. Las tareas terminadas no se repiten: para cambiar una, añade otra al final.

## Algo salió mal

| Pasó esto | Haz esto |
|---|---|
| Se cerró la sesión | `/cys:run-plan`, con el mismo plan, repo y rama. No pierdes lo terminado |
| Una tarea falló | Pregunta «¿por qué falló?», corrige la causa y vuelve a lanzar `/cys:run-plan` |
| «Hay cambios sin guardar» | Haz commit y repite el comando |
| Pide permiso para `git merge` | Es normal en paralelo: acéptalo si quieres que siga |
| Quedaron cosas pendientes | Están en `.cys/pending.md`. `/cys:guide` te las recuerda |

¿Necesitas más detalle? Está en el [README](README.md).
