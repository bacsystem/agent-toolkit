#!/usr/bin/env bash
# El plugin cys que publica este repo está completo: el marketplace de la raíz apunta a
# plugins/cys, el plugin tiene su manifiesto, su motor y sus comandos, y no queda rastro
# de cys:ship ni del repo anterior fuera de los históricos. No usa la red.
set -euo pipefail
cd "$(dirname "$0")/../.."

fallo() { echo "FALLA: $*"; exit 1; }
json() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2], {}, {"d": d}))' "$1" "$2"; }

market=.claude-plugin/marketplace.json
[ -f "$market" ] || fallo "no existe $market"
[ "$(json "$market" 'd["name"]')" = "bacsystem" ] || fallo "$market no se llama bacsystem"
[ "$(json "$market" '[p["source"] for p in d["plugins"] if p["name"]=="cys"]')" = "['./plugins/cys']" ] \
  || fallo "$market no publica cys desde ./plugins/cys"
[ "$(json "$market" '[p for p in d["plugins"] if "version" in p]')" = "[]" ] \
  || fallo "$market lleva version: va solo en plugin.json"

manifest=plugins/cys/.claude-plugin/plugin.json
[ -f "$manifest" ] || fallo "no existe $manifest"
[ "$(json "$manifest" 'd["name"]')" = "cys" ] || fallo "$manifest no se llama cys"

for f in plugins/cys/bin/parse-plan.js plugins/cys/workflows/parallel-plan-executor.js \
         plugins/cys/commands/flow.md plugins/cys/commands/run-plan.md plugins/cys/package.json \
         plugins/cys/agents/merger.md; do
  [ -f "$f" ] || fallo "falta $f"
done
# Los dos comandos asignan los agentes del equipo después de leer el plan y antes de lanzar.
# Se mira solo el texto del paso: una palabra suelta en otra parte del comando no vale.
paso() { awk -v titulo="$2" '/^[0-9]+\. / { dentro = index($0, "**" titulo) > 0 } /^## / { dentro = 0 } dentro' "$1"; }
for f in plugins/cys/commands/flow.md plugins/cys/commands/run-plan.md; do
  orden="$(grep -oE '^[0-9]+\. \*\*(Parse the plan|Assign the team agents|Ask what)' "$f" | sed -E 's/^[0-9]+\. \*\*//' | paste -sd '|' -)"
  [ "$orden" = "Parse the plan|Assign the team agents|Ask what" ] \
    || fallo "$f no asigna los agentes entre leer el plan y preguntar lo que falta"
  # El asignador lee el archivo de contexto y los archivos del repo: antes hay que estar en la rama.
  rama="$(grep -nE '^[0-9]+\. \*\*Create the integration branch' "$f" | cut -d: -f1)"
  asigna="$(grep -nE '^[0-9]+\. \*\*Assign the team agents' "$f" | cut -d: -f1)"
  { [ -n "$rama" ] && [ "$rama" -lt "$asigna" ]; } || fallo "$f asigna los agentes antes de pasar a la rama de integración"
  numeros="$(grep -oE '^[0-9]+\. ' "$f" | tr -d '. ' | paste -sd ' ' -)"
  [ "$numeros" = "$(seq 1 "$(wc -w <<<"$numeros")" | paste -sd ' ' -)" ] || fallo "$f no numera los pasos seguidos: $numeros"
  asignacion="$(paso "$f" "Assign the team agents")"
  for texto in bin/assign-agents.js "Installed agents:" args.agents confirm generic "not installed" project-context; do
    grep -qF -- "$texto" <<<"$asignacion" || fallo "$f no menciona '$texto' en el paso que asigna los agentes"
  done
  # Un nombre de archivo del repo en la línea de comandos sería una inyección de shell.
  ! grep -qF -- '--installed' "$f" || fallo "$f pasa nombres de agentes por la línea de comandos"
  lanzamiento="$(paso "$f" "Launch")"
  grep -qE 'maxConcurrency, agents }' <<<"$lanzamiento" || fallo "$f no pasa agents al lanzar el Workflow"
done
reanudar="$(paso plugins/cys/commands/run-plan.md "Assign the team agents")"
grep -q 'agents.*state\.json\|state\.json.*agents' <<<"$reanudar" \
  || fallo "run-plan.md no reutiliza los agents de state.json al reanudar"
# Cambiar de rama puede hacer desaparecer el plan: se comprueba antes, no cuando los agentes ya corren.
rama_paso="$(paso plugins/cys/commands/run-plan.md "Create the integration branch")"
grep -qF 'cat-file -e' <<<"$rama_paso" || fallo "run-plan.md no comprueba que el plan exista en la rama de integración antes de cambiar"
grep -q 'remaining' <<<"$reanudar" || fallo "run-plan.md no filtra byTask a las tareas que quedan al reanudar"

for s in design plan light check guide; do
  [ -f "plugins/cys/skills/$s/SKILL.md" ] || fallo "falta la skill cys:$s"
done
[ ! -e plugins/cys/skills/ship ] || fallo "plugins/cys/skills/ship sigue existiendo: la etapa de envío es git-flow"

restos="$(grep -rl "cys:ship" plugins/cys --exclude-dir=tests --exclude=CHANGELOG.md --exclude=README.md || true)"
[ -z "$restos" ] || fallo "cys:ship todavía se menciona en: $restos"
viejo="bacsystem/parallel-plan""-executor"   # partido para que esta prueba no se encuentre a sí misma
restos="$(grep -rl "$viejo" . --exclude-dir=docs --exclude-dir=.git --exclude-dir=node_modules \
  --exclude=CHANGELOG.md --exclude=README.md || true)"
[ -z "$restos" ] || fallo "el repo anterior todavía se menciona en: $restos"

# Sin esta regla, un clon en Windows con core.autocrlf=true deja el Workflow con CRLF y
# /cys:run-plan falla en el diálogo de permisos.
grep -qE '^plugins/cys/workflows/\*\.js[[:space:]]+text[[:space:]]+eol=lf' .gitattributes 2>/dev/null \
  || fallo ".gitattributes de la raíz no fija eol=lf para plugins/cys/workflows/*.js"
[ "$(git -c core.autocrlf=true check-attr eol plugins/cys/workflows/parallel-plan-executor.js | awk '{print $NF}')" = "lf" ] \
  || fallo "git no aplica eol=lf a plugins/cys/workflows/parallel-plan-executor.js"
! grep -q $'\r' plugins/cys/workflows/parallel-plan-executor.js || fallo "el Workflow generado tiene CRLF"

# Diagramas: cada fuente Mermaid tiene su SVG generado (mmdc) y los README los enlazan.
for d in flow flujo engine motor; do
  [ -f "plugins/cys/diagrams/$d.mmd" ] || fallo "falta plugins/cys/diagrams/$d.mmd"
  [ -s "plugins/cys/diagrams/$d.svg" ] || fallo "falta plugins/cys/diagrams/$d.svg (genera con: mmdc -i $d.mmd -o $d.svg -b white)"
  grep -q '<svg' "plugins/cys/diagrams/$d.svg" || fallo "plugins/cys/diagrams/$d.svg no es un SVG"
done
grep -q 'diagrams/flow.svg' plugins/cys/README.md || fallo "plugins/cys/README.md no enlaza diagrams/flow.svg"
grep -q 'diagrams/engine.svg' plugins/cys/README.md || fallo "plugins/cys/README.md no enlaza diagrams/engine.svg"
grep -q 'plugins/cys/diagrams/flujo.svg' README.md || fallo "README.md no enlaza plugins/cys/diagrams/flujo.svg"
grep -q 'plugins/cys/diagrams/motor.svg' README.md || fallo "README.md no enlaza plugins/cys/diagrams/motor.svg"
grep -q '^```mermaid' README.md || fallo "README.md no trae el diagrama de cys inline"

# Hook de arranque: registrado y funcional en una carpeta vacía (imprime JSON de SessionStart).
[ -f plugins/cys/hooks/hooks.json ] || fallo "falta plugins/cys/hooks/hooks.json"
[ -f plugins/cys/hooks/session-start.js ] || fallo "falta plugins/cys/hooks/session-start.js"
tmp_hook="$(mktemp -d "${TMPDIR:-/tmp}/cys-hook.XXXXXX")"
salida="$(cd "$tmp_hook" && HOME="$tmp_hook" node "$OLDPWD/plugins/cys/hooks/session-start.js")"
rm -rf "$tmp_hook"
printf '%s' "$salida" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["hookSpecificOutput"]["hookEventName"]=="SessionStart"; assert "cys:guide" in d["hookSpecificOutput"]["additionalContext"]' \
  || fallo "el hook de arranque no imprime el JSON de SessionStart esperado"

echo "OK: plugin cys"
