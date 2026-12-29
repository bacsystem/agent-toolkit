const TASK_HEADER_RE = /^### Task (\d+): (.+)$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;

// Returns the index of the line that closes the code block opened at `start`: `start`
// itself when that line opens nothing, or null when the block is never closed.
function findFenceEnd(lines, start) {
  const fence = lines[start].match(FENCE_OPEN_RE)?.[1];
  if (!fence) return start;
  const closeRe = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`);
  for (let i = start + 1; i < lines.length; i++) {
    if (closeRe.test(lines[i])) return i;
  }
  return null;
}

// Splits the plan into its real tasks: a header inside a code block is an example, not a
// task. `block` is the original text, header included; `maskedBody` is its body with the
// code blocks emptied, so the sections are not read from an example either.
function splitTasks(planText) {
  const lines = planText.replace(/\r\n/g, '\n').split('\n');
  const maskedLines = [...lines];
  const headers = [];
  const warnings = [];
  for (let i = 0; i < lines.length; i++) {
    const fenceEnd = findFenceEnd(lines, i);
    if (fenceEnd === null) {
      // Hiding everything up to the end of the plan would lose real tasks in silence.
      warnings.push(`line ${i + 1}: code block is never closed; the lines after it are read as normal text`);
      continue;
    }
    if (fenceEnd > i) {
      for (let j = i; j <= fenceEnd; j++) {
        if (TASK_HEADER_RE.test(lines[j])) {
          warnings.push(`line ${j + 1}: "${lines[j]}" is inside a code block and was ignored`);
        }
        maskedLines[j] = '';
      }
      i = fenceEnd;
      continue;
    }
    const header = lines[i].match(TASK_HEADER_RE);
    if (header) headers.push({ id: Number(header[1]), title: header[2].trim(), index: i });
  }
  const tasks = headers.map(({ id, title, index }, position) => {
    const end = headers[position + 1]?.index ?? lines.length;
    return {
      id,
      title,
      line: index + 1,
      block: lines.slice(index, end).join('\n'),
      maskedBody: maskedLines.slice(index + 1, end).join('\n'),
    };
  });
  return { tasks, warnings };
}

function assertUniqueHeaders(tasks) {
  const lineById = new Map();
  for (const { id, line } of tasks) {
    if (lineById.has(id)) {
      throw new Error(
        `Duplicate task id ${id} (lines ${lineById.get(id)} and ${line}) — if one is an example, ` +
        'its code block may be closed too early: use a longer outer fence'
      );
    }
    lineById.set(id, line);
  }
}

export function parsePlanWithDiagnostics(planText) {
  const { tasks: sections, warnings } = splitTasks(planText);
  assertUniqueHeaders(sections);
  const tasks = sections.map(({ id, title, maskedBody }) => ({
    id,
    title,
    files: parseFiles(maskedBody, id, warnings),
    interfaces: parseInterfaces(maskedBody, id, warnings),
  }));
  return { tasks, warnings };
}

export function parsePlan(planText) {
  return parsePlanWithDiagnostics(planText).tasks;
}

// El terminador solo reconoce un header bold que ocupa la línea completa (p. ej.
// **Global Constraints:** o **Non-Goals:**) — una anotación bold con texto detrás
// ("**Watch Out:** no tocar...") no corta la sección; [^*\n] admite dígitos, guiones
// y '&' en el nombre del header.
const SECTION_END = '(?=\\n\\*\\*[A-Z][^*\\n]*:\\*\\*(?:\\n|$)|\\n- \\[ \\]|$)';
const FILES_SECTION_RE = new RegExp(`\\*\\*Files:\\*\\*\\n([\\s\\S]*?)${SECTION_END}`);
const INTERFACES_SECTION_RE = new RegExp(`\\*\\*Interfaces:\\*\\*\\n([\\s\\S]*?)${SECTION_END}`);

// Devuelve null cuando la sección falta por completo (a diferencia de un simple ''),
// para que parseFiles/parseInterfaces puedan distinguir "no hay sección" de "la
// sección está pero vacía" y avisar solo en el primer caso.
function extractOptionalSection(body, sectionRe) {
  const match = body.match(sectionRe);
  return match ? match[1] : null;
}

// Two spellings of one path must be one file: otherwise its tasks are not serialized.
function normalizePath(value) {
  // The root itself (`./`) would be left empty.
  return value.replace(/(^|\/)(?:\.\/)+/g, '$1') || './';
}

function parseFiles(body, taskId, warnings) {
  const section = extractOptionalSection(body, FILES_SECTION_RE);
  if (section === null) {
    // Mismo mecanismo que el fix de **Interfaces:** (0.6.22): un typo en el header
    // (**File:**, **Archivos:**) dejaba la tarea sin archivos declarados en silencio,
    // volviéndola invisible para la serialización por archivos (fileOwner) — dos
    // tareas compartiendo un archivo corrían en paralelo y chocaban en el merge.
    // Warning, no error: una tarea sin archivos puede ser legítima (p. ej. solo docs
    // fuera del repo), aunque en planes de cys:plan la sección siempre existe.
    warnings.push(
      `Task ${taskId}: no **Files:** section found — file-based serialization ` +
      `cannot see this task; if it truly touches no files, that's fine, but a ` +
      `header typo here means overlapping tasks will run in parallel and conflict`
    );
    return { create: [], modify: [], test: [] };
  }
  const files = { create: [], modify: [], test: [] };
  for (const line of section.split('\n')) {
    const m = line.match(/^-\s*(Create|Modify|Test):\s*`([^`]+)`/);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    // Quita solo un sufijo de rangos de líneas (":123", ":123-145" o ":10-20,40-55")
    // al final; un split por ":" truncaba rutas absolutas de Windows ("C:/app.py").
    const filePath = m[2].replace(/:\d+(?:-\d+)?(?:,\s*\d+(?:-\d+)?)*$/, '');
    files[kind].push(normalizePath(filePath));
  }
  return files;
}

// Solo cuenta como símbolo lo que está entre backticks: extraer cualquier identificador
// de la prosa convertía palabras como "the", "task" o "None" en símbolos, creando
// dependencias espurias entre tareas sin relación (y hasta falsos ciclos que rechazaban
// planes válidos). Known limitation: a value that wraps onto a second line is not
// captured (Consumes/Produces are matched line-by-line, see below) — a missed dependency
// here does not silently misorder tasks: the affected task fails loudly (or reports
// BLOCKED) and its transitive dependents are skipped, all surfaced in the final report.
const BACKTICK_SPAN_RE = /`([^`]+)`/g;
const IDENTIFIER_RE = /[A-Za-z_][A-Za-z0-9_.]*/g;

function extractSymbols(line) {
  const symbols = [];
  const droppedShort = [];
  for (const [, rawSpan] of line.matchAll(BACKTICK_SPAN_RE)) {
    // Drop parenthesized call-argument lists first (e.g. the "name" in
    // `createWidget(name)`) so parameter names aren't mistaken for separate
    // produced/consumed symbols.
    const span = rawSpan.replace(/\([^)]*\)/g, '').trim();
    if (/[\\/]/.test(span)) {
      // Una ruta entre backticks es UN símbolo (la ruta completa): fragmentarla
      // convertía "src" en un símbolo compartido por medio plan.
      symbols.push(normalizePath(span));
      continue;
    }
    for (const [identifier] of span.matchAll(IDENTIFIER_RE)) {
      if (identifier.length > 1) symbols.push(identifier);
      else droppedShort.push(identifier);
    }
  }
  return { symbols, droppedShort };
}

// "None"/"N/A"/"nothing" al comienzo del valor significa deliberadamente vacío.
const NO_SYMBOLS_RE = /^(none|n\/a|nothing)\b/i;

function parseInterfaces(body, taskId, warnings) {
  const section = extractOptionalSection(body, INTERFACES_SECTION_RE);
  if (section === null) {
    // La sección entera falta — típicamente un typo en el header (**Interface:**,
    // **Interfaz:**) o una tarea escrita a mano sin ella. Es el caso más destructivo
    // (borra TODAS las dependencias por símbolo de la tarea) y era el único que no
    // avisaba: un valor vacío sí warns, una línea sin backticks sí warns. Puede ser
    // legítimo (tarea sin interfaces) — por eso es warning, no error, igual que el
    // consumidor huérfano. Hallazgo de revisión externa 2026-07-22.
    warnings.push(
      `Task ${taskId}: no **Interfaces:** section found — symbol-based dependencies ` +
      `for this task cannot be inferred; if the task has none, write ` +
      `"- Consumes: None" / "- Produces: None" explicitly`
    );
    return { consumes: [], produces: [] };
  }
  const lines = section.split('\n');
  const interfaces = { consumes: [], produces: [] };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const consumes = line.match(/^-\s*Consumes:\s*(.*)$/);
    const produces = line.match(/^-\s*Produces:\s*(.*)$/);
    const match = consumes ?? produces;
    if (!match) continue;
    const value = match[1].trim();
    if (NO_SYMBOLS_RE.test(value)) continue;
    if (!value) {
      // Un valor vacío que no es "None"/"N/A"/"nothing" explícito casi siempre es un
      // error de formato (p. ej. los símbolos anidados como sub-bullets en vez de en
      // la misma línea) — nunca una omisión intencional. Bug real encontrado escribiendo
      // un plan a mano: esto producía un grafo de dependencias completamente vacío sin
      // un solo warning.
      const kind = consumes ? 'Consumes' : 'Produces';
      const nextLine = lines[i + 1] ?? '';
      const hint = /^\s+-\s/.test(nextLine)
        ? ` — did you mean to write "- ${kind}: \`symbol\`" per line instead of a nested list?`
        : '';
      warnings.push(
        `Task ${taskId}: ${kind} line has no value after the colon and was ignored${hint}: "${line.trim()}"`
      );
      continue;
    }
    const { symbols, droppedShort } = extractSymbols(value);
    if (symbols.length === 0) {
      const kind = consumes ? 'Consumes' : 'Produces';
      if (droppedShort.length > 0) {
        // La causa real: había símbolos entre backticks, pero de 1 carácter — el
        // filtro anti-prosa (length > 1) los descarta a propósito. Decir "no
        // backtick-quoted symbols" mandaba a quien nombró su símbolo `x` a buscar
        // el problema equivocado. Hallazgo de revisión externa 2026-07-22.
        warnings.push(
          `Task ${taskId}: ${kind} single-character symbol(s) ` +
          `${droppedShort.map((s) => `\`${s}\``).join(', ')} were ignored ` +
          `(too likely to be prose) — rename to 2+ characters if it's a real symbol: "${value}"`
        );
      } else {
        // La línea tiene contenido pero ningún backtick: se ignora, pero avisando — una
        // dependencia perdida en silencio es justo lo que este parser debe evitar.
        warnings.push(
          `Task ${taskId}: ${kind} line has no backtick-quoted symbols and was ignored: "${value}"`
        );
      }
      continue;
    }
    (consumes ? interfaces.consumes : interfaces.produces).push(...symbols);
  }
  return interfaces;
}

// Devuelve el bloque completo de una tarea ("### Task N: <título>" + cuerpo hasta el
// próximo header de tarea o EOF), o null si el id no existe. Es la fuente del
// task-brief: el implementador lee SOLO su tarea, nunca el plan entero.
export function extractTaskBlock(planText, taskId) {
  const task = splitTasks(planText).tasks.find(({ id }) => id === taskId);
  if (!task) return null;
  // El separador "---" entre tareas pertenece al plan, no a la tarea.
  return task.block.replace(/\n---\s*$/, '\n');
}
