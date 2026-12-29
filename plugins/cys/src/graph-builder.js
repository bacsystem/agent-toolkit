// Dos tareas con el mismo id colapsarían en una sola entrada del grafo (y de tasksById
// en el workflow) y una de ellas nunca se ejecutaría, sin que nadie lo reporte. Vive acá
// porque este módulo es dueño del Map que colapsa; el parser y validateWorkflowArgs lo
// reutilizan como guard de sus propios puntos de entrada.
export function assertUniqueTaskIds(tasks) {
  const seen = new Set();
  for (const task of tasks) {
    if (seen.has(task.id)) {
      throw new Error(`Duplicate task id ${task.id}`);
    }
    seen.add(task.id);
  }
}

export function buildGraphWithDiagnostics(tasks) {
  assertUniqueTaskIds(tasks);
  const warnings = [];
  const producersOf = new Map(); // symbol -> [taskIds en orden de aparición]
  for (const task of tasks) {
    for (const symbol of task.interfaces.produces) {
      if (!producersOf.has(symbol)) producersOf.set(symbol, []);
      const producers = producersOf.get(symbol);
      if (!producers.includes(task.id)) producers.push(task.id);
    }
  }

  const producedBy = new Map(); // symbol -> taskId (el primer productor gana)
  for (const [symbol, producers] of producersOf) {
    producedBy.set(symbol, producers[0]);
    if (producers.length > 1) {
      // Ambigüedad real del plan (dos tareas dicen crear lo mismo): es warning, no
      // error — no impide ejecutar, pero el usuario debe enterarse en vez de que se
      // resuelva en silencio por orden de aparición.
      warnings.push(
        `Symbol ${symbol} is declared as produced by tasks ${producers.join(', ')} — ` +
        `first producer wins (task ${producers[0]})`
      );
    }
  }

  const deps = new Map(tasks.map((t) => [t.id, new Set()]));
  const fileOwner = new Map(); // filePath -> ÚLTIMO taskId que lo tocó (encadena la serialización)

  for (const task of tasks) {
    for (const symbol of task.interfaces.consumes) {
      const producerId = producedBy.get(symbol);
      if (producerId === undefined) {
        // Igual de silencioso que un typo hasta ahora: la tarea sigue sin esa dependencia
        // y nadie se entera. No es error — un símbolo ya presente en el repo antes del
        // plan es un consumo legítimo sin productor — pero merece el mismo aviso que ya
        // existe para un productor duplicado o un valor vacío.
        warnings.push(
          `Task ${task.id} consumes \`${symbol}\` but no task produces it — ` +
          `likely a typo or a missing producer task; no dependency was created`
        );
        continue;
      }
      if (producerId !== task.id) {
        deps.get(task.id).add(producerId);
      }
    }

    const touchedFiles = [...task.files.create, ...task.files.modify, ...task.files.test];
    for (const file of touchedFiles) {
      const previousOwner = fileOwner.get(file);
      if (previousOwner !== undefined && previousOwner !== task.id) {
        deps.get(task.id).add(previousOwner);
      }
      fileOwner.set(file, task.id); // el último que lo toca pasa a ser el dueño
    }
  }

  const graph = {};
  for (const [taskId, depSet] of deps) {
    graph[taskId] = [...depSet].sort((a, b) => a - b);
  }

  assertAcyclic(graph);
  return { graph, warnings };
}

export function buildGraph(tasks) {
  return buildGraphWithDiagnostics(tasks).graph;
}

export function assertAcyclic(graph) {
  topologicalOrder(graph);
}

// Every task after its dependencies; a cycle throws, with its whole path.
function topologicalOrder(graph) {
  const UNVISITED = 0;
  const VISITING = 1;
  const DONE = 2;
  const state = new Map();
  const order = [];

  for (const startId of Object.keys(graph).map(Number)) {
    if (state.get(startId) === DONE) continue;

    // Pila explícita en vez de recursión: cada frame lleva el id y un cursor sobre sus
    // dependencias, para poder "volver" a la mitad de un nodo sin usar la pila de
    // llamadas de JS — una cadena de miles de tareas encadenadas no debe reventarla.
    const stack = [{ id: startId, depIndex: 0 }];
    state.set(startId, VISITING);

    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const deps = graph[frame.id] ?? [];

      if (frame.depIndex >= deps.length) {
        state.set(frame.id, DONE);
        order.push(frame.id);
        stack.pop();
        continue;
      }

      const dep = deps[frame.depIndex];
      frame.depIndex++;

      const depState = state.get(dep) ?? UNVISITED;
      if (depState === DONE) continue;
      if (depState === VISITING) {
        // The stack already is the path to this task: a copy of it in each frame would
        // take quadratic memory on a long chain.
        const pathToCycle = [...stack.map(({ id }) => id), dep];
        throw new Error(`Cycle detected in plan dependency graph: ${pathToCycle.join(' -> ')}`);
      }

      state.set(dep, VISITING);
      stack.push({ id: dep, depIndex: 0 });
    }
  }
  return order;
}

// The most tasks that can run at once is the largest set with no dependency, direct or
// indirect, between any two. By Dilworth's theorem that is the number of tasks minus a
// maximum matching over the transitive closure. The largest layer is only a lower bound:
// the widest set can cross layers.
export function computeParallelWidth(graph) {
  const reachable = transitiveClosure(graph);
  return reachable.length - maximumMatchingSize(reachable);
}

// One bitset per task, by position in topological order: bit p of reachable[t] is set when
// task t depends on task p, directly or not. Bitsets keep thousands of tasks affordable.
function transitiveClosure(graph) {
  const taskIds = topologicalOrder(graph).filter((id) => Object.hasOwn(graph, id));
  const positionOf = new Map(taskIds.map((id, position) => [id, position]));
  const reachable = [];
  for (const id of taskIds) {
    const bits = new Uint32Array(Math.ceil(taskIds.length / 32));
    for (const dep of graph[id]) {
      const position = positionOf.get(dep);
      if (position === undefined) continue;
      reachable[position].forEach((word, index) => { bits[index] |= word; });
      bits[position >>> 5] |= 1 << (position & 31);
    }
    reachable.push(bits);
  }
  return reachable;
}

function maximumMatchingSize(reachable) {
  const matching = {
    taskOf: new Int32Array(reachable.length).fill(-1), // dependency -> its matched task
    dependencyOf: new Int32Array(reachable.length).fill(-1), // task -> its matched dependency
  };
  let size = 0;
  for (let task = 0; task < reachable.length; task++) {
    if (augmentMatching(reachable, matching, task)) size++;
  }
  return size;
}

// Breadth-first search for an augmenting path from an unmatched task. Each dependency is
// visited once, so `unseen` bounds the work even when the closure has millions of pairs.
function augmentMatching(reachable, { taskOf, dependencyOf }, startTask) {
  const unseen = new Uint32Array(Math.ceil(reachable.length / 32)).fill(0xffffffff);
  const reachedFrom = new Int32Array(reachable.length); // dependency -> task that found it
  const queue = [startTask];

  for (const task of queue) { // the loop also visits what is pushed while it runs
    for (let index = 0; index < unseen.length; index++) {
      let found = reachable[task][index] & unseen[index];
      unseen[index] &= ~found;
      while (found !== 0) {
        const bit = 31 - Math.clz32(found);
        found &= ~(1 << bit);
        const dependency = index * 32 + bit;
        reachedFrom[dependency] = task;
        if (taskOf[dependency] === -1) {
          flipPath({ taskOf, dependencyOf }, reachedFrom, dependency);
          return true;
        }
        queue.push(taskOf[dependency]);
      }
    }
  }
  return false;
}

// Matches each dependency of the path to the task that found it. The path ends at the
// start task, the only one that had no dependency to give up.
function flipPath({ taskOf, dependencyOf }, reachedFrom, freeDependency) {
  let dependency = freeDependency;
  while (dependency !== -1) {
    const task = reachedFrom[dependency];
    const released = dependencyOf[task];
    taskOf[dependency] = task;
    dependencyOf[task] = dependency;
    dependency = released;
  }
}
