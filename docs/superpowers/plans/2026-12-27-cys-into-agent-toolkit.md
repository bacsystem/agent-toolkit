# Mover `cys` a `agent-toolkit` — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `agent-toolkit` contiene y publica el plugin `cys` (sin `cys:ship`), con su CI, en la versión 0.7.0.

**Architecture:** `git subtree add --squash` trae `parallel-plan-executor@main` a `plugins/cys/`; después commits normales quitan lo que no se muda, borran `cys:ship`, añaden el marketplace en la raíz, la CI de Node y la documentación. Nada del motor cambia.

**Tech Stack:** git subtree, bash (pruebas), Node ≥ 20 (`node --test`), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-27-cys-into-agent-toolkit-design.md`

## Global Constraints

- Commits en inglés; README, CHANGELOG y VERSIONES en español.
- Versión 0.7.0 en `CHANGELOG.md`, `VERSIONES.md`, `plugins/cys/.claude-plugin/plugin.json` y `plugins/cys/package.json`. `marketplace.json` sin `version`.
- `plugins/cys/workflows/parallel-plan-executor.js` es generado: tras tocar `src/` o la plantilla, `npm run build`. En este plan no se toca.
- El nombre `parallel-plan-executor` (meta del Workflow) no cambia. La URL `bacsystem/parallel-plan-executor` solo queda en `plugins/cys/CHANGELOG.md` y en la nota de migración.
- Trabajo en un worktree aparte del scratchpad; nunca cambiar de rama en la copia principal.

## Review Focus

- Un marketplace cuya entrada `cys` apunte a una carpeta sin `plugin.json` → `test-cys-plugin.sh` (Task 5) comprueba que `plugins/cys/.claude-plugin/plugin.json` existe y se llama `cys`.
- Versión distinta entre los cuatro archivos → `test-versiones.sh` (Task 6).
- `cys:guide` que siga mandando a `cys:ship` → `skills.test.js` (Task 3).
- `.gitignore` con `.claude/` ignoraría `plugins/cys/.claude-plugin`? No: el patrón es `.claude/`, no `.claude-plugin/`. Lo comprueba `git check-ignore` en Task 2.
- Un Workflow generado desincronizado tras la mudanza → `cys.yml` corre `npm run build` + `git diff --exit-code` (Task 5).

---

### Task 1: Worktree y subtree

**Files:** Create `plugins/cys/**` (contenido de `parallel-plan-executor@main`, squash).

- [ ] `git worktree add <scratchpad>/wt-cys -b feat/cys-plugin main` desde la copia principal.
- [ ] En el worktree: `git subtree add --prefix=plugins/cys https://github.com/bacsystem/parallel-plan-executor.git main --squash`. Mensaje del squash: dejar el que genera git (incluye la URL).
- [ ] Verificar: `node --test` dentro de `plugins/cys` pasa; `git -C plugins/cys` no existe (es parte del repo).

### Task 2: Quitar lo que no se muda y mover `docs/cys`

**Files:** Delete `plugins/cys/{README.es.md,CONTRIBUTING.md,LICENSE,.gitattributes,.gitignore,gemini-extension.json,.cursor-plugin/,.github/,.claude/,CLAUDE.md}`. Move `plugins/cys/docs` → `docs/cys`.

- [ ] `git rm -r` de los archivos listados; `git mv plugins/cys/docs docs/cys`.
- [ ] `tests/skills.test.js` tiene un caso de `.cursor-plugin` (línea ~183) y `examples.test.js`/otros pueden leer `docs/`: `grep -n "cursor-plugin\|'docs'\|docs/" plugins/cys/tests/*.js`; borrar el caso de Cursor y ajustar rutas de `docs` a `../../docs/cys` si alguno lo lee. Comprobar que ningún `README.md`/`SKILL.md`/`commands/*.md` de `plugins/cys` enlaza `docs/…` relativo; si lo hace, reescribir a `../../docs/cys/…`.
- [ ] `git check-ignore -v plugins/cys/.claude-plugin/plugin.json` no imprime nada (exit 1).
- [ ] `cd plugins/cys && node --test` verde. Commit: `chore(cys): drop files superseded by agent-toolkit and move docs`.

### Task 3: Quitar `cys:ship`

**Files:** Delete `plugins/cys/skills/ship/`. Modify `plugins/cys/skills/guide/SKILL.md`, `plugins/cys/tests/skills.test.js`, `plugins/cys/README.md`, `plugins/cys/.claude-plugin/plugin.json` (description).

- [ ] En `skills.test.js`: `expected` pasa a `['check','design','guide','plan']`; el caso «guide y ship documentan que se superponen» pasa a llamarse «guide manda la etapa 5 a git-flow y documenta el solape con openPr» y asevera `guide.includes('git-flow')`, `guide.includes('openPr: true')` y `!guide.includes('cys:ship')`. Correr → falla (ship existe aún).
- [ ] `git rm -r plugins/cys/skills/ship`. En `guide/SKILL.md`: fila 5 → `| 5. Ship | \`git-flow\` (agent-toolkit) | working tree → Conventional Commit, SemVer bump, PR |`; el párrafo «Stage 5 overlaps…» reescrito con `git-flow` en lugar de `cys:ship` (misma regla: con `openPr: true` el Handoff ya abre el PR; invocar `git-flow` solo si no); la `description` del frontmatter sigue diciendo «design → plan → run → check → ship». Regla «reviewed change → ship» queda.
- [ ] `plugin.json` description: «Development methodology skills with parallel plan execution: design, plan, run, check. Shipping is done by agent-toolkit's git-flow skill.» README de cys: sección de ship → una línea que manda a `git-flow`; quitar la sección de instalación de Cursor y Gemini y poner la nota «no disponible desde agent-toolkit por ahora; la v0.6.24 del repo archivado sí la tiene».
- [ ] `node --test` verde. Commit: `feat(cys)!: drop cys:ship in favor of git-flow` con footer `BREAKING CHANGE: cys:ship was removed; use the git-flow skill from agent-toolkit.`

### Task 4: Marketplace en la raíz y manifiestos

**Files:** Create `.claude-plugin/marketplace.json`. Modify `plugins/cys/.claude-plugin/plugin.json` (repository, version), `plugins/cys/package.json` (name, version), `plugins/cys/commands/{flow,run-plan}.md` (comentario sobre `CLAUDE_PLUGIN_ROOT`). Delete `plugins/cys/.claude-plugin/marketplace.json`.

- [ ] `skills.test.js` caso «marketplace.json se autohospeda…»: pasa a leer `path.join(root,'..','..','.claude-plugin','marketplace.json')`, exige `name === 'bacsystem'`, una entrada `name === 'cys'` con `source === './plugins/cys'` y sin campo `version`. Correr → falla.
- [ ] Crear `.claude-plugin/marketplace.json`:
  ```json
  { "name": "bacsystem", "owner": { "name": "bacsystem" },
    "plugins": [ { "name": "cys", "source": "./plugins/cys",
      "description": "Development methodology skills with parallel plan execution: design, plan, run, check." } ] }
  ```
- [ ] `plugin.json`: `repository` → `https://github.com/bacsystem/agent-toolkit`, `version` → `0.7.0`. `package.json`: `name` → `cys`, `version` → `0.7.0`. Comentario de `flow.md`/`run-plan.md`: «resolves to the installed cys plugin's directory — `plugins/cys` of the agent-toolkit repo».
- [ ] `node --test` verde. Commit: `feat: publish the cys plugin from agent-toolkit's own marketplace`.

### Task 5: CI y prueba del plugin

**Files:** Create `.github/workflows/cys.yml`, `scripts/tests/test-cys-plugin.sh`.

- [ ] `test-cys-plugin.sh` (bash, sin red): desde la raíz del repo comprueba (1) `.claude-plugin/marketplace.json` es JSON válido con la entrada `cys` → `./plugins/cys` (con `python3 -c` o `node -e`); (2) `plugins/cys/.claude-plugin/plugin.json` existe con `name == cys`; (3) existen `plugins/cys/bin/parse-plan.js`, `plugins/cys/workflows/parallel-plan-executor.js`, `plugins/cys/commands/flow.md`, `plugins/cys/commands/run-plan.md`; (4) no existe `plugins/cys/skills/ship`; (5) `grep -rl "cys:ship" plugins/cys --exclude=CHANGELOG.md` vacío; (6) `grep -rl "bacsystem/parallel-plan-executor" . --exclude-dir=docs --exclude-dir=.git --exclude=CHANGELOG.md` vacío. Sale 0 con `OK: plugin cys`.
- [ ] Correr: verde. Mutación: renombrar temporalmente `plugins/cys/commands/flow.md` → rojo; restaurar.
- [ ] `cys.yml`: `on: pull_request` y `push: branches [main]` con `paths: ['plugins/cys/**', 'scripts/tests/test-cys-plugin.sh', '.claude-plugin/**', '.github/workflows/cys.yml']`; job Ubuntu, `setup-node@v4` node 20, `working-directory: plugins/cys`: `npm test`, luego `npm run build && git diff --exit-code workflows/parallel-plan-executor.js`; y un paso en la raíz `bash scripts/tests/test-cys-plugin.sh`.
- [ ] Commit: `ci: test the cys plugin and its generated workflow`.

### Task 6: Versión única

**Files:** Modify `scripts/tests/test-versiones.sh`, `CHANGELOG.md`, `VERSIONES.md`, `plugins/cys/CHANGELOG.md`.

- [ ] `test-versiones.sh`: tras las comprobaciones actuales, `primera=$(echo "$changelog" | head -1 | cut -d' ' -f1)`; leer `version` de `plugins/cys/.claude-plugin/plugin.json` y `plugins/cys/package.json` con `python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])'`; si alguna difiere → `FALLA: la versión de <archivo> (X) no es la del CHANGELOG (Y)`, exit 1. Correr → rojo (0.5.1 vs 0.7.0).
- [ ] `CHANGELOG.md`: `## [0.7.0] - 2026-12-27` con «### Cambiado»: el plugin `cys` vive en `plugins/cys/` y se instala desde el marketplace de este repo (`/plugin marketplace add bacsystem/agent-toolkit`, `/plugin install cys@bacsystem`); **Hay que cambiar el marketplace** (o esperar la redirección del repo viejo y `/plugin update cys`); la versión del repo salta de 0.5.1 a 0.7.0 para no quedar por debajo de `cys` 0.6.24. «### Eliminado»: `cys:ship` (usa `git-flow`); la extensión de Gemini y el plugin de Cursor de `cys` no se publican desde aquí por ahora. Fila en `VERSIONES.md`.
- [ ] `plugins/cys/CHANGELOG.md`: nota arriba «Histórico de `cys` hasta la 0.6.24 en `bacsystem/parallel-plan-executor`. Desde la 0.7.0 los cambios van en el `CHANGELOG.md` de la raíz de agent-toolkit.»
- [ ] `test-versiones.sh` verde; mutación: cambiar `package.json` a 0.7.1 → rojo; restaurar. Commit: `chore: release 0.7.0 with a single version across the repo`.

### Task 7: Documentación del repo

**Files:** Modify `README.md`, `CLAUDE.md`, `agents/README.md`? (no), `.github/workflows/scripts.yml` (paths: añadir `plugins/cys/package.json`, `plugins/cys/.claude-plugin/plugin.json`, porque `test-versiones.sh` los lee).

- [ ] README raíz: en *Instalación* un apartado «Plugin `cys`» con los dos comandos y la migración; sección nueva «## cys» (antes de *Estructura*) con la tabla de 5 etapas (5 = `git-flow`) y enlace a `plugins/cys/README.md`; en *Estructura* las carpetas `plugins/cys/` y `docs/cys/`.
- [ ] CLAUDE.md: *Estructura* suma `plugins/cys/` (plugin cys; `workflows/*.js` generado con `npm run build`, nunca a mano; `bin/`+`src/` preparación local probada con `node --test`) y `docs/cys/` histórico junto a `docs/superpowers/`; *Reglas* suma «Versión única: CHANGELOG, VERSIONES, `plugins/cys/.claude-plugin/plugin.json` y `plugins/cys/package.json`; `test-versiones.sh` lo comprueba» y «`cys:ship` no existe: la etapa de envío es `git-flow`»; *Pruebas* suma `bash scripts/tests/test-cys-plugin.sh` y `npm --prefix plugins/cys test`.
- [ ] Correr todas las suites de CLAUDE.md en paralelo + las dos nuevas. Commit: `docs: describe the cys plugin in the README and CLAUDE.md`.

### Task 8: PR

- [ ] `git merge-tree` limpio contra `origin/main`; push; PR con `git-flow` (cuerpo: resumen, migración, verificación con conteos, BREAKING CHANGE). Pedir confirmación antes del push/PR y antes de publicar el informe de `/pr-review`.
- [ ] Después del merge y la release `v0.7.0`: PR en el repo viejo (README + `marketplace.json` con `git-subdir`), archivar, y actualizar el Mac (`/plugin marketplace remove bacsystem`, `add bacsystem/agent-toolkit`, `install cys@bacsystem`). Cada acción se pide al dueño.
