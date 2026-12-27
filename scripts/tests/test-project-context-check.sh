#!/usr/bin/env bash
# Prueba skills/project-context/scripts/check.sh con archivos de contexto de ejemplo,
# en una carpeta temporal. No usa la red.
# Uso: scripts/tests/test-project-context-check.sh [ruta a check.sh]
set -u
script="${1:-$(cd "$(dirname "$0")/../.." && pwd)/skills/project-context/scripts/check.sh}"
[ -f "$script" ] || { echo "no existe: $script"; exit 1; }
script="$(cd "$(dirname "$script")" && pwd)/$(basename "$script")"   # absoluta: las pruebas cambian de carpeta
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
fallos=0
igual() { # $1 = nombre, $2 = esperado, $3 = obtenido
  if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FALLA: $1 (esperado «$2», obtenido «$3»)"; fallos=$((fallos + 1)); fi
}
contiene() { # $1 = nombre, $2 = texto buscado, $3 = salida
  if grep -qF -- "$2" <<<"$3"; then echo "PASS: $1"; else echo "FALLA: $1 (no aparece «$2» en:"; sed 's/^/    /' <<<"$3"; echo "  )"; fallos=$((fallos + 1)); fi
}
no_contiene() {
  if grep -qF -- "$2" <<<"$3"; then echo "FALLA: $1 (aparece «$2»)"; fallos=$((fallos + 1)); else echo "PASS: $1"; fi
}
corre() { (cd "$T" && bash "$script" "$@" 2>&1); echo "exit=$?"; }

# Un archivo completo: una línea por punto del contrato, en el orden del script.
completo() {
  cat <<'EOF'
Qué es: el producto es una tienda en línea.
Pruebas: `make check` termina en «OK».
Los módulos web y core no dependen entre sí.
Corren 2 instancias.
Propiedad de archivos: web/ es de frontend-dev.
La rama base es main.
Migraciones: no aplica.
Los ADR viven en la carpeta adr/.
Secretos: DB_PASSWORD nunca sale del servidor.
El repo es privado.
Memoria del proyecto: no hay.
EOF
}
ids=(1 2 3 3b 4 5 6 7 8 9)

# 1. Archivo completo → exit 0, sin MISSING ni PENDING
completo > "$T/ok.md"
out="$(corre ok.md)"
contiene "completo: exit 0" "exit=0" "$out"
contiene "completo: cuenta 10/10" "10/10 points mentioned, 0 missing, 0 pending" "$out"
no_contiene "completo: sin MISSING" "MISSING" "$out"
no_contiene "completo: sin NOTE" "NOTE" "$out"

# 2. Sin la línea de un punto, falta ese punto y solo ese
for i in 0 1 2 3 4 5 6 7 8 9; do
  completo | sed "$((i + 1))d" > "$T/falta.md"
  out="$(corre falta.md)"
  contiene "sin el punto ${ids[$i]}: lo nombra" "MISSING ${ids[$i]} " "$out"
  igual "sin el punto ${ids[$i]}: falta solo ese" "1" "$(grep -c '^MISSING' <<<"$out")"
  contiene "sin el punto ${ids[$i]}: exit 1" "exit=1" "$out"
done

# 3. La memoria es opcional: sin ella hay una nota y sigue en exit 0
completo | sed '11d' > "$T/sinmem.md"
out="$(corre sinmem.md)"
contiene "sin memoria: nota" "NOTE 10" "$out"
contiene "sin memoria: exit 0" "exit=0" "$out"

# 4. Una línea pendiente → exit 1 con archivo:línea
{ completo; echo 'Carga objetivo: PENDIENTE, preguntar al dueño'; } > "$T/pend.md"
out="$(corre pend.md)"
contiene "pendiente: archivo:línea" "PENDING pend.md:12:" "$out"
contiene "pendiente: exit 1" "exit=1" "$out"
{ completo; echo 'TODO: definir la carga'; } > "$T/todo.md"
contiene "TODO: cuenta como pendiente" "PENDING todo.md:12:" "$(corre todo.md)"
{ completo; echo 'Revisamos todo: nada pendiente.'; } > "$T/todo2.md"
contiene "«todo:» y «pendiente» en minúsculas no cuentan" "exit=0" "$(corre todo2.md)"

{ completo; echo 'Secretos: PENDING_API_TOKEN y PENDIENTE_X no se publican.'; } > "$T/var.md"
contiene "un nombre de variable que empieza con PENDING no es una marca" "exit=0" "$(corre var.md)"
{ completo; echo 'TODO:definir la carga'; } > "$T/todo3.md"
contiene "TODO: sin espacio también cuenta" "PENDING todo3.md:12:" "$(corre todo3.md)"

# 5. Una palabra parecida no cuenta como el punto
completo | sed '1d' > "$T/prod.md"; echo 'Se despliega a production y a productos.example' >> "$T/prod.md"
contiene "«production» no es «product»" "MISSING 1 " "$(corre prod.md)"
completo | sed '5d' > "$T/own.md"; echo 'Ver el archivo CODEOWNERSHIPS' >> "$T/own.md"
contiene "una palabra más larga no es «ownership»" "MISSING 4 " "$(corre own.md)"

# 6. En inglés también
cat > "$T/en.md" <<'EOF'
The product is a store; users are buyers.
Run `make test`.
Architecture: two packages.
Target load: 50 concurrent users.
File ownership: web/ belongs to frontend-dev.
The base branch is main.
Migrations: Flyway.
ADRs live in docs/adr.
Secrets: DB_PASSWORD is never published.
The repo is private.
EOF
contiene "en inglés: completo" "10/10 points mentioned, 0 missing" "$(corre en.md)"

# 7. Sin argumento: usa el primero de CLAUDE.md, AGENTS.md, GEMINI.md
mkdir "$T/p1" "$T/p2"
completo > "$T/p1/AGENTS.md"; echo 'nada' > "$T/p1/GEMINI.md"
out="$( (cd "$T/p1" && bash "$script" 2>&1); echo "exit=$?")"
contiene "sin argumento: toma AGENTS.md antes que GEMINI.md" "AGENTS.md: 10/10" "$out"
out="$( (cd "$T/p2" && bash "$script" 2>&1); echo "exit=$?")"
contiene "sin archivo de contexto: exit 2" "exit=2" "$out"
contiene "sin archivo de contexto: lo dice" "no context file" "$out"

# 8. Uso incorrecto → exit 2
contiene "archivo inexistente: exit 2" "exit=2" "$(corre no-existe.md)"
contiene "dos argumentos: exit 2" "exit=2" "$(corre ok.md ok.md)"
mkdir "$T/dir.md"
contiene "una carpeta: exit 2" "exit=2" "$(corre dir.md)"

# 9. No modifica el archivo
antes="$(cksum < "$T/pend.md")"; corre pend.md >/dev/null
igual "no modifica el archivo" "$antes" "$(cksum < "$T/pend.md")"

if [ "$fallos" -eq 0 ]; then echo "OK: check.sh de project-context pasa todas las pruebas"; else echo "FALLARON $fallos pruebas"; exit 1; fi
