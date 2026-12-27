# Diseño: mover `cys` a `agent-toolkit` (paso 1 de 2)

Fecha: 2026-12-27. Estado: aprobado por el dueño el 2026-12-27.

## Intención

Hoy el dueño mantiene dos repos públicos que se usan juntos: `agent-toolkit` (skills, agentes y
un hook, instalados con scripts) y `parallel-plan-executor` (el plugin `cys`: design → plan → run
→ check → ship, con su motor de ejecución paralela en Node). Se quiere **un solo repo que
instalar y actualizar**, y que `cys` pueda luego arrancar desde una idea, una historia de usuario
o un issue de GitHub (eso es el paso 2, fuera de este diseño).

Este paso solo **muda** `cys` dentro de `agent-toolkit` sin cambiar cómo funciona, salvo quitar
`cys:ship`, que es una copia vieja de `git-flow`.

## Objetivos

- Quien hoy escribe `/cys:flow`, `/cys:run-plan`, `cys:design`, etc. sigue escribiendo lo mismo.
- Un solo marketplace de plugins (`bacsystem`) apuntando a `agent-toolkit`.
- El motor Node de `cys` llega con su código, sus pruebas y su CI, sin reescrituras.
- Los instaladores por enlaces (`scripts/instalar*.sh|ps1`) siguen funcionando igual para quien
  no usa plugins (Gemini / Antigravity).
- El repo viejo queda archivado con un aviso de a dónde se movió.

## No objetivos

- Cambiar el flujo de `cys` ni sus textos (los tres puntos de entrada son el paso 2).
- Unificar `cys:check` con `pr-review`: `cys:check` revisa cada tarea durante la ejecución
  paralela; `pr-review` es la revisión final del PR. Son pasos distintos y se quedan ambos.
- Convertir los agentes o las demás skills en algo distinto de lo que son.
- Soporte de `cys` como extensión de Gemini o plugin de Cursor desde el nuevo repo (ver
  *Decisiones*, punto 6).

## Antiobjetivos

- Que alguien con `cys@bacsystem` instalado se quede sin el plugin sin saber por qué.
- Que la versión del plugin `cys` baje (hoy 0.6.24): los actualizadores lo verían como
  retroceso.
- Que el `Workflow` generado deje de coincidir con su plantilla sin que la CI lo note.

## Restricciones

- `agent-toolkit` está en `0.x`; cambio incompatible → sube el minor (CLAUDE.md, *Versiones*).
- `main` protegido, PR con `/pr-review`, el dueño mergea.
- Nombres de skills y agentes en inglés; repo público sin datos personales.
- Los nombres de skill en un plugin de Claude Code llevan el nombre del plugin como prefijo
  (`<plugin>:<skill>`). Un plugin descubre sus `skills/`, `commands/`, `agents/` y `workflows/`
  en su propia raíz.
- `commands/flow.md` y `run-plan.md` usan `${CLAUDE_PLUGIN_ROOT}` para encontrar
  `bin/parse-plan.js`: lo que sea raíz del plugin debe contener `bin/`, `src/` y `workflows/`.
- El sandbox del `Workflow` no lee disco: `workflows/parallel-plan-executor.js` se genera con
  `npm run build` desde `workflows-src/` + `src/`. Node ≥ 20, ESM, sin dependencias.

## Enfoques considerados

1. **Un marketplace en `agent-toolkit` con `cys` en una subcarpeta** (elegido). `agent-toolkit`
   publica un `.claude-plugin/marketplace.json` cuya entrada `cys` apunta a `./plugins/cys`.
   `cys` conserva su nombre, sus comandos y su `CLAUDE_PLUGIN_ROOT`. Coste: una carpeta
   `plugins/cys/` con su propio `package.json`, y la CI corre Node solo para esa carpeta.
   Publicar también las skills y agentes de la raíz como plugin `agent-toolkit` queda para otro
   paso: `agents/README.md` se cargaría como un agente y el hook `guarda-git` necesitaría el
   formato `hooks/hooks.json`. Mientras tanto se instalan con los scripts, como hoy.
2. **Un solo plugin `agent-toolkit`** con las skills de `cys` mezcladas en `skills/`. Más simple
   de carpetas, pero todo pasa a llamarse `agent-toolkit:design`, `/agent-toolkit:flow`… Rompe
   lo que la gente ya escribe y lo que dicen los README, specs y planes de `cys`. Descartado.
3. **Dejar `cys` donde está y solo enlazarlo desde `agent-toolkit`.** No cumple "un solo lugar
   para instalar y actualizar". Descartado.

## Decisiones

1. **Estructura del repo después de la mudanza**

   ```
   agent-toolkit/
     .claude-plugin/marketplace.json     # name: bacsystem; un plugin: cys (source ./plugins/cys)
     skills/  agents/  hooks/  scripts/  # como hoy
     plugins/cys/
       .claude-plugin/plugin.json        # name: cys (como hoy, con repository apuntando a agent-toolkit)
       skills/{design,plan,check,guide}  # sin ship
       commands/{flow,run-plan}.md
       bin/ src/ tests/ scripts/ workflows/ workflows-src/ examples/
       package.json                      # name: cys, version = la del repo
       CHANGELOG.md                      # histórico de cys hasta 0.6.24, congelado con una nota arriba
       README.md                         # el README de cys, con la instalación actualizada
     docs/cys/                           # specs, planes, pilotos y diagramas de cys: históricos
   ```

   `plugins/cys/README.es.md` se elimina: el README raíz de `agent-toolkit` ya está en español y
   gana una sección "cys" que resume el flujo y enlaza a `plugins/cys/README.md`.
   `CONTRIBUTING.md`, `LICENSE`, `.gitattributes`, `.gitignore`, `ISSUE_TEMPLATE` y `.github/` de
   `cys` no se mudan: valen los de `agent-toolkit` (la licencia es MIT en ambos).
   `gemini-extension.json` y `.cursor-plugin/` no se mudan (punto 6). `.claude/settings.json`
   tampoco: no es un componente de plugin reconocido y `agent-toolkit` ignora `.claude/` en git.

2. **Cómo se mueve.** Con `git subtree add --prefix=plugins/cys <repo-viejo> main --squash`
   (un commit con el contenido de 0.6.24, con enlace al repo viejo en el mensaje; `develop` del
   repo viejo no tiene nada que `main` no tenga, comprobado el 2026-12-27), y después
   commits normales con los ajustes. Así el historial fino sigue en el repo archivado y el de
   `agent-toolkit` no se llena de 300 commits ajenos. `docs/cys/` sale de `plugins/cys/docs/`
   con `git mv` en el mismo PR.

3. **Quitar `cys:ship`.** Se borra `plugins/cys/skills/ship/`. `cys:guide` pasa a decir que la
   etapa 5 la hace `git-flow` (del plugin `agent-toolkit` o instalada por enlace), y conserva la
   regla de que con `openPr: true` el Handoff ya abre el PR. `tests/skills.test.js` deja de
   esperar `ship` y el caso "guide y ship se superponen" pasa a comprobar que `guide` nombra a
   `git-flow`. El caso "marketplace.json se autohospeda" de ese mismo archivo hoy exige un
   marketplace en la raíz del plugin con un solo plugin y fuente `./`: pasa a leer el
   `marketplace.json` de la raíz del repo y a exigir que la entrada `cys` apunte a
   `./plugins/cys`. README de cys y la descripción de `plugin.json`/`marketplace.json` dicen
   "design, plan, run, check" (ship → `git-flow`).

4. **Versión.** Un solo número para todo el repo: `CHANGELOG.md`, `VERSIONES.md`,
   `plugins/cys/.claude-plugin/plugin.json` y `plugins/cys/package.json`. Las entradas de
   `marketplace.json` no llevan `version` (Claude Code lee la del `plugin.json` y avisa si las
   dos difieren). `agent-toolkit` está hoy en 0.5.1; la mudanza es incompatible para quien usa
   `cys` (cambia el marketplace) → minor. Para que el plugin `cys` no baje de 0.6.24, el repo
   salta a **0.7.0**, no a 0.6.0. `test-versiones.sh` se amplía para comprobar que los cuatro
   archivos coinciden.

5. **Instalación y migración de quien ya usa `cys`.** El README (raíz y de cys) documenta:

   ```
   /plugin marketplace remove bacsystem
   /plugin marketplace add bacsystem/agent-toolkit
   /plugin install cys@bacsystem
   ```

   Quien ya lo tiene instalado y recibe la redirección del repo viejo (punto 9) solo necesita
   `/plugin update cys`. Las skills y agentes se siguen instalando con los scripts; el
   instalador no cambia.

6. **Gemini y Cursor para `cys`.** El manifiesto de extensión de Gemini y el de Cursor solo
   funcionan en la raíz de un repo, y en este Mac no hay ninguna extensión `cys` instalada en
   Gemini. En este paso no se ofrecen: el README de cys lo anota como "no disponible desde
   agent-toolkit por ahora" y queda un issue para decidirlo. Quien lo necesite puede seguir
   instalando la extensión desde el repo archivado (v0.6.24).

7. **CI.** Nuevo workflow `.github/workflows/cys.yml`, con `paths: plugins/cys/**`, que en
   Ubuntu con Node 20 corre `npm test` y comprueba que `npm run build` no cambia
   `workflows/parallel-plan-executor.js`, igual que el `ci.yml` de hoy. `test-versiones.sh` ya
   corre en `scripts.yml`. CLAUDE.md lista `npm --prefix plugins/cys test` entre las pruebas.

8. **CLAUDE.md de `agent-toolkit`.** Suma: la carpeta `plugins/cys/` (qué es, que
   `workflows/*.js` es generado y se regenera con `npm run build`), `docs/cys/` como histórico,
   la regla de versión única en cinco archivos, y que `cys:ship` ya no existe. El `CLAUDE.md`
   de cys no se mueve: lo que sigue siendo cierto (arquitectura en dos mitades, no editar el
   generado) pasa a una sección breve del CLAUDE.md raíz; lo de ramas `develop` se descarta
   porque aquí la base es `main`.

9. **Repo viejo.** Después de mergear y ver la release `v0.7.0`: un último PR en
   `parallel-plan-executor` que (a) añade al principio de su README "Este repo se movió a
   `bacsystem/agent-toolkit`; instala con …" y (b) cambia su `marketplace.json` para que la
   entrada `cys` apunte al repo nuevo
   (`{ "source": "git-subdir", "url": "bacsystem/agent-toolkit", "path": "plugins/cys" }`).
   Con (b), quien ya tiene `cys@bacsystem` recibe 0.7.0 con un `/plugin update` normal, sin
   quitar y volver a añadir el marketplace. Luego el dueño archiva el repo en GitHub (un repo
   archivado se sigue pudiendo leer, así que la redirección sigue funcionando). Las acciones
   sobre el repo viejo (PR, archivar) se piden una a una al dueño.

10. **Mac del dueño.** Tras la release: quitar el marketplace viejo, añadir el nuevo e instalar
    `cys@bacsystem`. Las skills y agentes siguen por enlaces como hoy.

## Qué cambia para quien usa `cys`

| Antes | Después |
|---|---|
| `/plugin marketplace add bacsystem/parallel-plan-executor` | `/plugin marketplace add bacsystem/agent-toolkit` |
| `cys:ship` | `git-flow` |
| Versión 0.6.24 | 0.7.0 (misma que agent-toolkit) |
| Extensión Gemini / plugin Cursor | Solo desde el repo archivado, por ahora |
| Todo lo demás (`/cys:flow`, `/cys:run-plan`, `cys:design/plan/check/guide`) | Igual |

## Lo que queda al constructor

- Orden exacto de los commits dentro del PR y el texto del `--squash`.
- Qué partes del README de cys se recortan al tener el README raíz en español.
- Cómo redacta `cys:guide` la etapa 5 sin romper los demás casos de `skills.test.js`.
- Cómo adapta `test-versiones.sh` (hoy compara CHANGELOG y VERSIONES) a los cinco archivos.

## Verificación del paso

- `npm --prefix plugins/cys test` verde y `npm --prefix plugins/cys run build` sin diff.
- Todas las suites de `agent-toolkit` verdes (CLAUDE.md, *Pruebas*).
- Con el repo clonado en una ruta cualquiera: `/plugin marketplace add <ruta>` e
  `/plugin install cys@bacsystem` dejan `/cys:flow` y `/cys:run-plan` disponibles y
  `${CLAUDE_PLUGIN_ROOT}/bin/parse-plan.js` existe.
- `grep -r "cys:ship" --exclude-dir=docs` solo devuelve el CHANGELOG congelado de cys, y
  `grep -r "bacsystem/parallel-plan-executor" --exclude-dir=docs` solo ese CHANGELOG y la nota
  de migración. El nombre `parallel-plan-executor` a secas se queda: es el `meta.name` del
  Workflow y de su plantilla, y cambiarlo sería cambiar comportamiento.
