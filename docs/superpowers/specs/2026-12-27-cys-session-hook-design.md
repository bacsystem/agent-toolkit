# Diseño: hook de arranque de `cys`

Fecha: 2026-12-27. Estado: aprobado por el dueño el 2026-12-27.

## Intención

Hoy `cys` solo actúa si alguien lo invoca o si la descripción de una skill coincide con lo que
se pide. Superpowers, en cambio, "se nota" porque en cada sesión inyecta una regla: antes de
responder, busca una skill. Queremos lo mismo para `cys`, y además que el asistente arranque
sabiendo en qué punto está el proyecto: si hay una ejecución interrumpida, pendientes abiertos,
una especificación sin plan o un plan sin ejecutar.

## Objetivos

- En cada sesión de Claude Code con el plugin `cys` instalado, el asistente recibe un
  **resumen corto** (menos de 40 líneas): la regla de entrada, la tabla de etapas y el estado
  del proyecto actual.
- El estado se lee de lo que ya existe: `.cys/state.json`, `.cys/pending.md`,
  `docs/cys/specs/`, `docs/cys/plans/` y el archivo de contexto del proyecto.
- Cero dependencias nuevas; probado con `node --test` como el resto del motor.
- El resumen deja claro que para cambios pequeños `cys` es sobrecarga: no empuja a usar el
  flujo completo para todo.

## No objetivos

- Reemplazar a `cys:guide`: el hook da el índice en seis líneas y manda a `cys:guide` para el
  detalle. La guía sigue siendo la fuente completa.
- Hooks para Gemini o Cursor. El plugin `cys` se publica solo para Claude Code.
- Detectar el tipo de entrada (idea, historia, issue): eso es el paso 2 y se apoyará en este
  hook para añadir su parte del estado.

## Antiobjetivos

- Que el hook rompa el arranque de una sesión: si algo falla, sale con 0 y sin texto.
- Que tarde: nada de red ni de `git`; solo leer unos archivos pequeños.
- Que inunde el contexto con la guía entera, como hace superpowers.

## Restricciones

- Formato de hooks de plugin de Claude Code: `hooks/hooks.json` con `SessionStart`,
  `matcher: "startup|clear|compact"`, salida JSON `hookSpecificOutput.additionalContext`.
- `cys` ya exige Node ≥ 20, sin dependencias; el motor vive en `plugins/cys`.
- El directorio de trabajo del hook es el proyecto donde se abrió la sesión, no el plugin.

## Enfoques considerados

1. **Script en Node** (elegido). `node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.js"`.
   Funciona igual en macOS, Linux y Windows sin envoltorio, el JSON se arma con
   `JSON.stringify` y se prueba con `node --test` como todo lo demás. Riesgo: si Node no está
   en el PATH al arrancar, el hook no corre; Claude Code lo muestra como aviso y la sesión
   sigue. `cys` ya no funciona sin Node, así que no es una dependencia nueva.
2. **Script en bash con envoltorio `.cmd`**, como superpowers. Sin dependencia de Node en el
   arranque, pero escapar JSON a mano, dos archivos, y probarlo exige bash en la CI de Windows.
   Descartado: más piezas para el mismo resultado.
3. **Texto fijo en `hooks.json`** (`type: "command"` con `echo`). No puede leer el estado del
   proyecto, que es la mitad del valor. Descartado.

## Decisiones

1. **Archivos nuevos en `plugins/cys/`:**
   - `hooks/hooks.json`: un `SessionStart` con `matcher: "startup|clear|compact"` que corre
     `node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.js"`, `async: false`.
   - `hooks/session-start.js`: ESM, sin dependencias. Exporta `briefing(cwd, opciones)` que
     devuelve el texto, y un `main()` que lo imprime como JSON y sale con 0. Cualquier error
     se traga: imprime `{}` y sale con 0.
   - `tests/session-start.test.js`: casos con carpetas temporales.

2. **Contenido del resumen**, en inglés como el resto del plugin, en este orden:
   1. Regla de entrada: «If the request is to build, change or plan something in this repo,
      invoke `cys:guide` before answering, including before clarifying questions; it picks
      the stage. A one-line fix or a question does not need cys.»
   2. Tabla de etapas en seis líneas (design, plan, run, check, ship = `git-flow`), tomada de
      un texto fijo en el script, no de `guide/SKILL.md` (así el hook no depende del formato
      de la guía; `skills.test.js` comprueba que las dos listas de etapas coinciden).
   3. **Estado del proyecto**, solo las líneas que apliquen:
      - `.cys/state.json` existe → «Interrupted cys run: plan `<planPath>`, N tasks done, M
        pending. Resume with /cys:run-plan or clear it; ask the user.»
      - `.cys/pending.md` con casillas `- [ ]` → «Open items in .cys/pending.md: B bugs,
        G gaps, T tasks» (conteo por sección).
      - Última spec en `docs/cys/specs/` sin plan del mismo tema en `docs/cys/plans/`
        (mismo nombre sin `-design`) → «Spec without plan: `<archivo>` → stage 2.»
      - Último plan en `docs/cys/plans/` → «Latest plan: `<archivo>` → /cys:run-plan.»
      - Ningún `CLAUDE.md`, `AGENTS.md` ni `GEMINI.md` en la raíz → «No project context
        file. If the `project-context` skill is installed, offer it first.»
      - Si no aplica nada → «No cys state in this repo.»
   4. Cierre: «Full index and rules: `cys:guide`.»

3. **Lo que no hace:** no corre `git`, no lee más allá de los nombres de archivo y los
   primeros 64 KB de `state.json` y `pending.md`, no escribe nada, no distingue si el
   directorio es un repo git.

4. **Pruebas** (`tests/session-start.test.js`): carpeta vacía → regla + «No cys state»;
   con `state.json` de ejemplo → línea de ejecución interrumpida con los conteos; `pending.md`
   con 2 bugs y 1 tarea → conteos correctos, y con todo marcado `[x]` → sin línea; spec sin
   plan → línea de spec; spec con plan → solo la línea del plan; `state.json` corrupto → no
   revienta y no aparece la línea; `main()` imprime JSON válido con
   `hookSpecificOutput.hookEventName === 'SessionStart'`; el texto tiene menos de 40 líneas.
   En `skills.test.js`: `hooks.json` válido, apunta a un archivo que existe, y las etapas del
   script coinciden con la tabla de `guide/SKILL.md`. `test-cys-plugin.sh` comprueba que
   `hooks/hooks.json` y `hooks/session-start.js` existen.

5. **Documentación:** `cys:guide` menciona el hook en una línea; README de `cys` (sección
   nueva corta «What happens when a session starts») y README raíz (una frase en la sección
   cys); CHANGELOG 0.7.3; CLAUDE.md suma la prueba nueva a la lista.

6. **Comprobación manual** antes del PR: con el plugin instalado desde el worktree
   (`/plugin marketplace add <ruta>`), abrir una sesión en un repo con `.cys/pending.md` y ver
   el resumen. Lo hace el dueño, porque exige una sesión nueva.

## Qué cambia para quien usa `cys`

Nada que tenga que hacer. Tras `/plugin update cys`, cada sesión arranca con el resumen. Claude
Code no permite apagar un solo hook de un plugin: si molesta, se desactiva el plugin `cys` o se
usa `disableAllHooks` en la configuración.

## Lo que queda al constructor

- Redacción exacta del texto en inglés dentro de los límites de arriba.
- Cómo emparejar spec y plan por nombre (prefijo de fecha y tema).
