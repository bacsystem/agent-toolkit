# agent-toolkit

[![Version](https://img.shields.io/github/v/tag/bacsystem/agent-toolkit?label=version&sort=semver)](https://github.com/bacsystem/agent-toolkit/tags)
[![License](https://img.shields.io/github/license/bacsystem/agent-toolkit)](./LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/bacsystem/agent-toolkit)](https://github.com/bacsystem/agent-toolkit/commits/main)
[![Conventional Commits](https://img.shields.io/badge/Conventional%20Commits-1.0.0-yellow.svg)](https://www.conventionalcommits.org/)
[![Keep a Changelog](https://img.shields.io/badge/changelog-Keep%20a%20Changelog-orange.svg)](https://keepachangelog.com/)
[![Bash](https://img.shields.io/badge/Bash-3.2%2B-4EAA25?logo=gnubash&logoColor=white)](https://www.gnu.org/software/bash/)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-skills-8A2BE2.svg)](https://claude.com/claude-code)
[![Gemini](https://img.shields.io/badge/Gemini%20%2F%20Antigravity-compatible-4285F4.svg)](https://antigravity.google)

Skills, agentes y hooks reutilizables para **Claude Code** y **Gemini / Antigravity**.

## Instalación

**macOS / Linux:**
```bash
git clone https://github.com/bacsystem/agent-toolkit.git
cd agent-toolkit
./scripts/instalar.sh --all      # o --claude, o --gemini
```

**Windows** (PowerShell):
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\instalar.ps1 -Target all
```

Las skills quedan enlazadas a esta carpeta, así que se actualizan con `git pull`. Vuelve a correr el
instalador cuando haya una skill nueva, y también para actualizar los agentes de Gemini, que son copias.
Abre una sesión nueva después de instalar.

Si vienes de una versión anterior a la 0.4.0, vuelve a correr el instalador: las skills cambiaron de
carpeta y los enlaces viejos quedan rotos.

Si vienes de una versión anterior a la 0.5.0, la skill `publicar-repo` ahora se llama `publish-repo`.
Vuelve a correr el instalador, borra el enlace viejo (`publicar-repo`, en `~/.claude/skills` y
`~/.gemini/skills`) y, si tienes la carpeta `~/.config/publicar-repo`, renómbrala a
`~/.config/publish-repo`. Si esa ya existe, no muevas una dentro de la otra: copia a mano las líneas que
falten en cada archivo y borra la vieja. Mientras la vieja exista, la revisión no da APTO, salvo
que le indiques la lista con `--terminos`.

### Plugin `cys`

`cys` es el flujo de desarrollo del repo (diseño → plan → ejecución paralela → revisión), para Claude
Code. Se instala como plugin, aparte de las skills y agentes:

```
/plugin marketplace add bacsystem/agent-toolkit
/plugin install cys@bacsystem
```

Si lo tenías instalado desde el repo anterior, `parallel-plan-executor` (hasta la 0.6.24), quita ese
marketplace y vuelve a instalar: `/plugin marketplace remove bacsystem` y después los dos comandos
de arriba. Ese repo ya no existe.

## Skills

El detalle de cada una está en su `SKILL.md`.

| Skill | Qué hace | Cómo pedirlo |
|---|---|---|
| [`docs-sync`](./skills/docs-sync/SKILL.md) | Contrasta los docs que afirman un estado con GitHub y el código, y corrige los desvíos | «¿qué falta?», «¿está cerrado X?» |
| [`git-flow`](./skills/git-flow/SKILL.md) | Lleva tus cambios hasta el PR: rama, commit, versión y descripción | «crea el PR», `/git-flow` |
| [`incident-response`](./skills/incident-response/SKILL.md) | Guía un incidente en producción: contiene primero, pide confirmación antes de tocar nada, lleva la línea de tiempo, busca la causa con evidencia y deja un informe sin culpables | «se cayó producción», `/incident-response` |
| [`pr-review`](./skills/pr-review/SKILL.md) | Revisa un PR a fondo y termina en un veredicto; puede publicarlo y corregir los hallazgos | `/pr-review 42 --comment` |
| [`project-context`](./skills/project-context/SKILL.md) | Prepara el archivo de contexto de un proyecto (`CLAUDE.md`) para el equipo de agentes: deduce lo que puede del repo y pregunta el resto | «prepara el proyecto para los agentes» |
| [`publish-repo`](./skills/publish-repo/SKILL.md) | Revisa un repo antes de hacerlo público: secretos, datos privados y todo lo que GitHub expone. Necesita `gitleaks` | «¿puedo hacer público este repo?» |
| [`retro`](./skills/retro/SKILL.md) | Mide un lote de PR ya entregado, detecta los cuellos de botella y propone mejoras | «retrospectiva», `/retro` |
| [`ui-ux-scout`](./skills/ui-ux-scout/SKILL.md) | Crea y mejora componentes de `khipu-design-system` a partir de un estilo de Refero. Solo sirve en ese repo | `/ui-ux-scout <uuid>` |

## Agentes

Un equipo genérico: `tech-lead`, `architect`, `po`, `qa`, `security-reviewer`, `devops`,
`java-dev`, `go-dev` y `nextjs-dev`. Cada uno lee las reglas de tu proyecto en su `CLAUDE.md`, `AGENTS.md` o `GEMINI.md`.
Detalle en [`agents/`](./agents).

## Hooks

[`guarda-git`](./hooks) bloquea `--no-verify` y `git push --force` en Claude Code. Es opcional y se
instala aparte, con `./scripts/instalar-hooks.sh`.

## cys

**¿Primera vez?** Sigue la [guía para empezar](./plugins/cys/GUIA.md): un ejemplo de principio a fin, sin
saber programar. En resumen, abre Claude Code en la carpeta de tu proyecto y escribe `/cys:flow`.

Un flujo completo para construir algo a partir de una idea, una historia de usuario o un issue de
GitHub. Un plan pequeño corre en la misma sesión,
con un solo revisor al final (modo ligero, el de por defecto). En un plan grande, las tareas
independientes corren a la vez, cada una en su worktree, con revisión y merge en orden (modo
paralelo). `cys` recomienda uno, con su gasto estimado, y tú decides. Se usa desde Claude Code con
`/cys:flow`, que te pregunta de dónde partes, o `/cys:flow "<idea>"` y `/cys:flow #67` si ya lo sabes, o `/cys:run-plan` si ya hay un plan aprobado. El detalle está en
[`plugins/cys/README.md`](./plugins/cys/README.md) (parte en inglés).

| Etapa | Skill | Qué produce |
|---|---|---|
| 1. Diseño | `cys:design` | especificación aprobada |
| 2. Plan | `cys:plan` | plan con tareas que el motor puede repartir |
| 3. Ejecución | `cys:light` o `cys:run` (`/cys:run-plan`, `/cys:flow`) | rama de integración implementada y revisada |
| 4. Revisión | `cys:check` | veredictos de cada tarea |
| 5. Envío | `git-flow` (de este repo) | commit, versión y PR |

`cys:guide` es el índice: dice qué skill toca según lo que ya exista.

Al abrir una sesión de Claude Code, el plugin deja al asistente un resumen corto: cuándo usar `cys` (y
cuándo no), las etapas y el estado del proyecto (ejecución interrumpida, pendientes, especificación sin
plan, plan sin ejecutar, proyecto sin archivo de contexto).

```mermaid
flowchart LR
    IDEA(["Idea"])

    subgraph S1["1 · cys:design"]
        direction TB
        D1["Diálogo, una pregunta a la vez"] --> D2[/"Especificación<br/>docs/cys/specs/"/]
    end

    G1{{"Puerta humana<br/>¿apruebas la especificación?"}}

    subgraph S2["2 · cys:plan"]
        direction TB
        P1["Tareas numeradas<br/>Archivos · Consume · Produce"] --> P2[/"Plan<br/>docs/cys/plans/"/]
    end

    subgraph S3["3 · cys:run  (/cys:run-plan)"]
        direction TB
        R1["Grafo de dependencias<br/>a partir del plan"] --> R2["Las tareas independientes<br/>corren en paralelo"] --> R3[/"Rama de integración<br/>+ reportes en .cys/"/]
    end

    subgraph S4["4 · cys:check"]
        direction TB
        C1["Revisión adversarial<br/>PASS/FAIL · APPROVED/NEEDS_FIXES"]
    end

    subgraph S5["5 · git-flow  (agent-toolkit)"]
        direction TB
        F1["CHANGELOG · versión<br/>commit · PR"]
    end

    G2{{"Puerta humana<br/>¿mergeas el PR?"}}
    DONE(["Cambio integrado"])

    IDEA --> S1 --> G1
    G1 -- "no: se revisa" --> S1
    G1 -- "sí" --> S2 --> S3 --> S4 --> S5 --> G2 --> DONE

    classDef gate fill:#8a6d1a,color:#fff,stroke:#8a6d1a
    classDef done fill:#1a6b2a,color:#fff,stroke:#1a6b2a
    classDef art fill:#eef3fb,stroke:#5b7bb4,color:#1b2a44
    class G1,G2 gate
    class DONE done
    class D2,P2,R3 art
```

Fuente: [`plugins/cys/diagrams/flujo.mmd`](./plugins/cys/diagrams/flujo.mmd); en SVG, [`flujo.svg`](./plugins/cys/diagrams/flujo.svg). Lo que pasa dentro de la ejecución, tarea por tarea: [`motor.svg`](./plugins/cys/diagrams/motor.svg).

### Primeros pasos con cys

Para probar `cys` en un proyecto, desde cero, como usuario:

1. **Instala lo necesario.** Node 20 o más nuevo, `git` y `gh` (con sesión iniciada, si quieres que
   abra el PR). El plugin `cys` desde el marketplace (arriba) y las skills de este repo con
   `scripts/instalar.sh --all`: `cys` usa `git-flow` para cerrar y `project-context` para preparar el
   proyecto.
2. **Prepara el repo.** Un repo git con al menos un commit y el árbol limpio. Si la carpeta está vacía, `cys` se
   ofrece a prepararla. Para abrir el PR al
   final, el repo necesita un remoto en GitHub y `gh auth status` en verde. En paralelo, `cys` lo
   comprueba antes de lanzar; en modo ligero no, porque el PR se abre después, con `git-flow`. Si tiene
   rama `develop`, `cys` la usa de base; si no, te preguntará cuál (normalmente `main`). Si el repo
   no tiene `CLAUDE.md`, abre una sesión en él y pide `project-context`: así los agentes conocen el
   stack, los comandos de prueba y las reglas.
3. **Permisos para los merges.** Los agentes hacen `git merge` dentro de tu repo. En modo normal
   Claude Code te preguntará la primera vez: elige "permitir siempre". En modo automático, agrega la
   regla a `.claude/settings.json` del repo antes de empezar (el README de `cys` trae el ejemplo).
4. **Arranca.** En una sesión nueva de Claude Code:

   ```
   /cys:flow
   ```

   Ábrela en la carpeta del repo, o escribe su ruta después del comando. `cys` te pregunta si partes de
   una idea, de historias de usuario o de un issue de GitHub. Si ya lo sabes, escríbelo de una vez:
   `/cys:flow "exportar los pedidos a CSV"` o `/cys:flow #67`.

   `cys` te hará preguntas de una en una: primero sobre tu idea, que guarda en un archivo bajo `docs/cys/`; luego el nombre de la rama de integración (la crea y se
   cambia a ella, así la especificación y el plan quedan en el PR), luego escribe la especificación y
   espera tu aprobación, luego el plan. Después te recomienda un modo y tú eliges. En paralelo, además,
   te pregunta si quieres abrir PR y te pide tu autorización para los merges nombrando las ramas.
5. **Mientras corre en paralelo.** Pregunta "¿cómo va el workflow?" o abre `/workflows`. Cada tarea trabaja en su
   propio worktree bajo `.worktrees/`; los reportes quedan en `.cys/`. Si se corta, vuelve a entrar con
   `/cys:run-plan` y el mismo plan: retoma lo que faltaba.
6. **Al terminar en paralelo.** Con `openPr` activo tendrás un PR abierto contra la rama base; el merge es tuyo.
   Si quedaron hallazgos, estarán en `.cys/pending.md`; la revisión final completa, en
   `.cys/final-review.md`; la salida de las pruebas de cada tarea, en `.cys/task-N-tests.log`. Para
   cerrar con CHANGELOG y versión, usa `git-flow` en la rama del PR.

**Qué agente hace cada tarea (solo en paralelo).** En modo ligero las implementa la propia sesión. En
paralelo, antes de lanzar, `cys` muestra una tabla tarea → agente con el motivo de cada fila, y tú
la confirmas o la corriges («la tarea 5, a `devops`»). Elige en este orden:

1. La sección "Propiedad de archivos por rol" del archivo de contexto: la tarea va al rol dueño de la
   mayoría de sus archivos.
2. El stack: `pom.xml` lleva a `java-dev`, `go.mod` a `go-dev`, `next.config.*` a `nextjs-dev`, y un
   `Dockerfile` o un workflow de CI a `devops`.
3. Si nada aplica, o el agente no está instalado, un implementador genérico.

Para forzar un agente siempre, dale sus carpetas en esa sección del archivo de contexto:

```markdown
## Propiedad de archivos por rol

- java-dev: backend/**
- nextjs-dev: web/**
- devops: .github/workflows/**, Dockerfile
```

Claude Code carga los agentes al abrir la sesión. Tras instalar o editar uno, igual que tras actualizar
el plugin (`/reload-plugins`), abre una sesión nueva antes de lanzar `cys`.

Para la primera prueba conviene una idea pequeña con 4 o 5 tareas independientes (una herramienta de
línea de comandos en Node sin dependencias, por ejemplo), sin base de datos ni servicios externos.

## Estructura

```
agent-toolkit/
├── skills/<nombre>/SKILL.md
├── agents/<nombre>.md
├── hooks/
├── plugins/cys/      # plugin cys: skills, comandos y motor Node
├── scripts/          # instaladores y pruebas
├── .claude-plugin/   # marketplace que publica cys
└── docs/             # diseños y planes (superpowers/ y cys/ son históricos)
```

## Contribuir

Las reglas del repo (idioma, versiones, pruebas y revisión) y los pasos para agregar una skill están
en [CLAUDE.md](./CLAUDE.md). El historial está en [VERSIONES](./VERSIONES.md), y el detalle de cada
cambio en el [CHANGELOG](./CHANGELOG.md).

## Licencia

[MIT](./LICENSE) © Christian Bacilio

Avisos de licencia de terceros: [LICENCIAS-TERCEROS](./LICENCIAS-TERCEROS.md).
