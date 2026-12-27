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

# 4. Marcas de pendiente → exit 1 con archivo:línea. Van en mayúsculas y con dos puntos.
{ completo; echo 'Carga objetivo: PENDIENTE: preguntar al dueño'; } > "$T/pend.md"
out="$(corre pend.md)"
contiene "pendiente: archivo:línea" "PENDING pend.md:12:" "$out"
contiene "pendiente: exit 1" "exit=1" "$out"
for marca in 'PENDING: load target' 'TODO: definir la carga' 'TODO:definir la carga' '- (PENDIENTE: carga)'; do
  { completo; echo "$marca"; } > "$T/m.md"
  contiene "marca «${marca}»" "PENDING m.md:12:" "$(corre m.md)"
done
no_marca() { # $1 = nombre, $2... = líneas que no son una marca
  local nombre="$1"; shift
  { completo; printf '%s\n' "$@"; } > "$T/n.md"
  contiene "$nombre" "exit=0" "$(corre n.md)"
}
no_marca "«todo:» y «pendiente:» en minúsculas no cuentan" 'Revisamos todo: nada pendiente: listo.'
no_marca "sin dos puntos no es una marca" 'El estado PENDING del pedido es el inicial.' 'Hay un TODO list.' 'PENDIENTE de revisar'
no_marca "un nombre más largo no es una marca" 'Secretos: PENDING_API_TOKEN, PENDING-JOBS: y PENDIENTE_X: no salen.' 'XTODO: y MIPENDING: tampoco.'
no_marca "dentro de un bloque de código no cuenta" '```bash' '# TODO: ejemplo' '```' '~~~' 'PENDING: x' '~~~'
no_marca "con el escape no cuenta" 'La marca es PENDIENTE: <dato> <!-- project-context: ignore -->'
{ completo; printf '%s\n' '```' 'x' '```' 'PENDIENTE: después del bloque'; } > "$T/tras.md"
contiene "después de cerrar el bloque sí cuenta" "PENDING tras.md:15:" "$(corre tras.md)"

# 5. Una palabra parecida no cuenta como el punto
completo | sed '1d' > "$T/prod.md"; echo 'Se despliega a production; hay un subproducto y productos.example' >> "$T/prod.md"
out="$(corre prod.md)"
contiene "«production» y «subproducto» no son «product»" "MISSING 1 " "$out"
completo | sed '5d' > "$T/own.md"; echo 'Ver CODEOWNERSHIPS. El merge lo hace el dueño del repo, el owner.' >> "$T/own.md"
contiene "«el dueño del repo» no es propiedad de archivos" "MISSING 4 " "$(corre own.md)"

# 5b. Cada palabra del vocabulario cubre su punto: se cambia la línea del punto por la frase
vocab() { # $1 = número de línea del punto, $2 = id, $3... = frases
  local n="$1" id="$2" frase; shift 2
  for frase in "$@"; do
    completo | sed "${n}d" > "$T/v.md"; echo "$frase" >> "$T/v.md"
    no_contiene "punto $id con «${frase}»" "MISSING" "$(corre v.md)"
  done
}
vocab 1 1 'Roles: admin, vendedor' 'Usuarias: compradoras' 'Users: buyers'
vocab 2 2 'Stack: Go 1.22' 'Comandos: ver Makefile' 'Run the build' 'Se compila con make' 'Lint: golangci' 'typecheck: tsc'
vocab 3 3 'Estructura: ver abajo' 'Arquitectura hexagonal' 'Two packages' 'Tres capas' 'MÓDULOS: web'
vocab 4 3b 'Despliegue: no aplica' 'p95 de 300 ms' '50 concurrent users' 'Behind a balancer' 'Detrás de un proxy' 'Carga objetivo: 10 rps'
vocab 5 4 'Responsables: ver CODEOWNERS' 'File ownership: web/ is frontend'
vocab 6 5 'Los PR van con squash' 'Pull requests: squash' 'Merge: squash'
vocab 7 6 'Migrations: Flyway'
vocab 8 7 'Documentación: en la wiki' 'See docs/' 'Documentation: wiki'
vocab 9 8 'Copiar .env.example' 'Credentials: never committed' 'Credenciales: fuera del repo'
vocab 10 9 'El repo es público' 'Public repository' 'Private repository'

# 5c. El vocabulario del propio contrato da el archivo por completo
cat > "$T/contrato.md" <<'EOF'
Roles: admin, vendedor
Stack y comandos: `make check` termina en OK
Estructura: web y core
Despliegue: no aplica
Responsables: ver CODEOWNERS
Los PR van a main
Migraciones: no aplica
ADR: no hay
Secretos: ninguno
Publicación: el repo es privado
EOF
contiene "vocabulario del contrato: completo" "10/10 points mentioned, 0 missing" "$(corre contrato.md)"

# 5d. Sin locale UTF-8 reconoce igual las palabras con acento
cat > "$T/acentos.md" <<'EOF'
Usuarios: todos
Pruebas: make
Los módulos son dos
Carga: baja
Propiedad: equipo
Rama main
Migraciones: no aplica
Documentación: wiki
Secretos: ninguno
El repo es público
EOF
out="$( (cd "$T" && LC_ALL=C bash "$script" acentos.md 2>&1); echo "exit=$?")"
contiene "LC_ALL=C: palabras con acento" "10/10 points mentioned, 0 missing" "$out"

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
mkdir "$T/p0" "$T/p1" "$T/p2"
completo > "$T/p0/CLAUDE.md"; echo 'nada' > "$T/p0/AGENTS.md"; echo 'nada' > "$T/p0/GEMINI.md"
out="$( (cd "$T/p0" && bash "$script" 2>&1); echo "exit=$?")"
contiene "sin argumento: toma CLAUDE.md antes que AGENTS.md" "CLAUDE.md: 10/10" "$out"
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
if [ "$(id -u)" -ne 0 ]; then   # root lee cualquier archivo
  completo > "$T/ilegible.md"; chmod 000 "$T/ilegible.md"
  out="$(corre ilegible.md)"; chmod 600 "$T/ilegible.md"
  contiene "archivo ilegible: exit 2" "exit=2" "$out"
  no_contiene "archivo ilegible: no informa puntos" "MISSING" "$out"
fi

# 9. No modifica el archivo
antes="$(cksum < "$T/pend.md")"; corre pend.md >/dev/null
igual "no modifica el archivo" "$antes" "$(cksum < "$T/pend.md")"

if [ "$fallos" -eq 0 ]; then echo "OK: check.sh de project-context pasa todas las pruebas"; else echo "FALLARON $fallos pruebas"; exit 1; fi
