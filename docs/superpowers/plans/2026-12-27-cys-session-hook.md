# Hook de arranque de `cys` — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cada sesión de Claude Code con `cys` instalado arranca con un resumen corto: regla de entrada, etapas y estado del proyecto.

**Architecture:** `plugins/cys/hooks/hooks.json` registra un `SessionStart` que corre `hooks/session-start.js` (Node, ESM, sin dependencias) con el proyecto como cwd. El script exporta `briefing(cwd)` (texto) y `main()` (JSON para Claude Code). Probado con `node --test` en carpetas temporales.

**Tech Stack:** Node ≥ 20, hooks de plugin de Claude Code.

**Spec:** `docs/superpowers/specs/2026-12-27-cys-session-hook-design.md`

## Global Constraints
- Salida siempre exit 0; ante error, `{}`.
- Menos de 40 líneas de texto. Sin `git`, sin red, sin escribir.
- Versión 0.7.3 en CHANGELOG, VERSIONES, `plugin.json`, `package.json`.

## Review Focus
- `state.json` corrupto o sin `tasks` → sin línea de ejecución interrumpida, sin excepción (test).
- `pending.md` con secciones en otro orden o sin alguna → conteo por sección presente (test).
- Spec y plan con el mismo tema pero fecha distinta → se emparejan por tema, no por fecha (test).
- `cwd` sin permisos de lectura → `{}` y exit 0 (test con ruta inexistente).
- Texto con comillas o saltos → JSON válido (`JSON.stringify`, test parsea la salida).

### Task 1: script y pruebas
**Files:** Create `plugins/cys/hooks/session-start.js`, `plugins/cys/tests/session-start.test.js`.
- [ ] Tests: carpeta vacía; `state.json` con 2 done/1 in_progress/1 pending; `pending.md` 2 bugs, 0 gaps, 1 tarea; todo `[x]`; spec sin plan; spec con plan; `state.json` corrupto; cwd inexistente; `main()` JSON válido; < 40 líneas. Correr → rojo.
- [ ] `briefing(cwd): string`, `main(cwd = process.cwd())` imprime `JSON.stringify({hookSpecificOutput:{hookEventName:'SessionStart', additionalContext}})`. `STAGES` exportado (array de 5 `{stage, skill, out}`). Correr → verde.

### Task 2: registro, candados y plugin test
**Files:** Create `plugins/cys/hooks/hooks.json`. Modify `plugins/cys/tests/skills.test.js`, `scripts/tests/test-cys-plugin.sh`.
- [ ] `skills.test.js`: `hooks.json` parsea, `SessionStart[0].matcher === 'startup|clear|compact'`, el comando nombra `hooks/session-start.js` y el archivo existe; cada `STAGES[i].skill` aparece en la tabla de `guide/SKILL.md`.
- [ ] `test-cys-plugin.sh`: existen `plugins/cys/hooks/hooks.json` y `hooks/session-start.js`; `node plugins/cys/hooks/session-start.js` en una carpeta temporal vacía imprime JSON con `SessionStart`.

### Task 3: docs y versión
**Files:** Modify `plugins/cys/skills/guide/SKILL.md`, `plugins/cys/README.md`, `README.md`, `CLAUDE.md`, `CHANGELOG.md`, `VERSIONES.md`, `plugin.json`, `package.json`.
- [ ] Todas las suites verdes; PR.
