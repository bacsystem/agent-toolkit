// El sandbox del Workflow prohíbe Date.now()/new Date() (determinismo del resume), así
// que los tiempos de pared vienen de los propios agentes (corren `date +%H:%M:%S`); acá
// solo se hace aritmética de strings sobre valores HH:MM:SS que pueden venir malformados
// — un agente es texto libre, no un reloj. Componentes de 1 o 2 dígitos, con rangos
// validados: "10:75:00" no es una hora, es basura que antes se convertía en duración.
const TIME_RE = /^(\d{1,2}):(\d{1,2}):(\d{1,2})$/;
const SECONDS_PER_DAY = 24 * 3600;

function parseHHMMSS(t) {
  const match = TIME_RE.exec(t ?? '');
  if (!match) return null;
  const [h, m, s] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

export function hhmmssToSeconds(t) {
  return parseHHMMSS(t);
}

export function spanSeconds(startedAt, finishedAt) {
  const start = parseHHMMSS(startedAt);
  const end = parseHHMMSS(finishedAt);
  if (start === null || end === null) return null;
  return end < start ? end - start + SECONDS_PER_DAY : end - start; // an earlier end crossed midnight
}

export function formatSeconds(secs) {
  return `${Math.floor(secs / 60)}m${String(secs % 60).padStart(2, '0')}s`;
}

export function formatDuration(startedAt, finishedAt) {
  const secs = spanSeconds(startedAt, finishedAt);
  return secs === null ? 'duration unknown' : formatSeconds(secs);
}

// The times have no date, so the spans are arcs on a 24-hour circle and the largest
// uncovered stretch is taken as the time outside the run. That makes the result a lower
// bound: a pause longer than the real gap, or a run of more than a day, cannot be seen.
export function wallClockWindow(spans) {
  const arcs = spans
    .map(({ startedAt, finishedAt }) => ({
      start: parseHHMMSS(startedAt),
      length: spanSeconds(startedAt, finishedAt),
    }))
    .filter(({ length }) => length !== null)
    .sort((a, b) => a.start - b.start);
  if (arcs.length === 0) return null;

  // Start from the coverage of the previous lap: an arc across midnight also covers the morning.
  let coveredUntil = -Infinity;
  for (const { start, length } of arcs) {
    coveredUntil = Math.max(coveredUntil, start + length - SECONDS_PER_DAY);
  }
  let largestGap = 0;
  for (const { start, length } of arcs) {
    largestGap = Math.max(largestGap, start - coveredUntil);
    coveredUntil = Math.max(coveredUntil, start + length);
  }
  return SECONDS_PER_DAY - largestGap;
}
