#!/usr/bin/env bash
# Reports which data points of the agent team contract (agents/README.md,
# "Contrato con el proyecto") a project context file does not cover yet.
# Usage: check.sh [context-file]
#   Without an argument it checks the first of CLAUDE.md, AGENTS.md, GEMINI.md
#   found in the current directory.
# Read-only. Output: one line per finding.
#   MISSING <id> <what>          no mention of that point
#   PENDING <file>:<line>: ...   a line still marked PENDIENTE, PENDING or TODO:
#                                (a name like PENDING_JOBS is not a mark)
#   NOTE ...                     optional point, never fails the check
# Exit: 0 every required point is mentioned and nothing is pending
#       1 something is missing or pending
#       2 wrong usage or no context file
# Limit: it looks for words, in Spanish or English. A point it finds may still be
# vague or wrong: read the file. A point that does not apply to the project is
# written down as such ("Migraciones: no aplica"), not left out.
set -euo pipefail

die() { echo "project-context: $*" >&2; exit 2; }

[ $# -le 1 ] || die "usage: check.sh [context-file]"
file="${1:-}"
if [ -z "$file" ]; then
  for f in CLAUDE.md AGENTS.md GEMINI.md; do
    if [ -f "$f" ]; then file="$f"; break; fi
  done
  [ -n "$file" ] || die "no context file here (CLAUDE.md, AGENTS.md or GEMINI.md)"
fi
[ -f "$file" ] || die "not a file: $file"

W='(^|[^[:alnum:]_])'   # start of a word
E='([^[:alnum:]_]|$)'   # end of a word

# id | what | extended regex (case-insensitive)
points='1|product, users and roles|'"$W"'(producto|product|usuarios|usuarias|users)'"$E"'
2|commands: build, tests, lint and their success signal|'"$W"'(build|compila[a-z]*|tests?|pruebas?|lint|typecheck)'"$E"'
3|architecture: modules and dependency rules|'"$W"'(arquitectura|architecture|m[oó]dulos?|modules?|paquetes|packages|capas|layers)'"$E"'
3b|load and deployment: target load, instances, balancer|'"$W"'(carga|load|p95|concurrentes|concurrent|instancias?|instances?|balanceador|balancer)'"$E"'
4|file ownership by role|'"$W"'(propiedad|ownership|owners?|due[nñ][oa]s?)'"$E"'
5|branches and pull requests: base branch, merge method|'"$W"'(ramas?|branch(es)?|merge)'"$E"'
6|migrations: tool, folder, who reserves the numbers|migraci|migration
7|docs and ADRs: where they live|'"$W"'(ADRs?|docs|documentaci[oó]n|documentation)'"$E"'
8|secrets: names of the variables that are never published|secret|credencial|credential|\.env
9|publication: whether the repo is public and what must stay out|p[uú]blic|privad|private'

missing=0; found=0
while IFS='|' read -r id what re; do
  if grep -Eiq -- "$re" "$file"; then
    found=$((found + 1))
  else
    echo "MISSING $id $what"; missing=$((missing + 1))
  fi
done <<EOF
$points
EOF

pending=0
while IFS= read -r line; do
  echo "PENDING $file:$line"; pending=$((pending + 1))
done < <(grep -En -- "${W}((PENDIENTE|PENDING)${E}|TODO:)" "$file" || true)

grep -Eiq -- "${W}(memoria|memory)${E}" "$file" \
  || echo "NOTE 10 project memory is not mentioned (optional)"

echo "project-context: $file: $found/10 points mentioned, $missing missing, $pending pending"
[ "$missing" -eq 0 ] && [ "$pending" -eq 0 ]
