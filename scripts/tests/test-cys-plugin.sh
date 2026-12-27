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
         plugins/cys/commands/flow.md plugins/cys/commands/run-plan.md plugins/cys/package.json; do
  [ -f "$f" ] || fallo "falta $f"
done
for s in design plan check guide; do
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

echo "OK: plugin cys"
