import {
  buildTimedPath,
  haversineKm,
} from './paths.js';
import { evaluateCanalAccess } from './canals.js';

const KNOTS_TO_KM_PER_HOUR = 1.852;

function canalLengthKm(canal) {
  let total = 0;
  for (let i = 1; i < canal.centerline.length; i += 1) {
    total += haversineKm(canal.centerline[i - 1], canal.centerline[i]);
  }
  return total;
}

export function buildNavigationGraph(routeData, canalsData) {
  const adjacency = new Map();
  const edges = [];
  const ensureNode = (id) => {
    if (!adjacency.has(id)) adjacency.set(id, []);
  };
  for (const nodeId of Object.keys(routeData.nodes)) ensureNode(nodeId);

  function addEdge(edge) {
    ensureNode(edge.from);
    ensureNode(edge.to);
    const id = edge.id;
    const stored = { ...edge, id };
    edges.push(stored);
    adjacency.get(edge.from).push({ edge: stored, reversed: false });
    adjacency.get(edge.to).push({ edge: stored, reversed: true });
  }

  for (const [legId, leg] of Object.entries(routeData.legs)) {
    addEdge({
      id: `sea:${legId}`,
      from: leg.from,
      to: leg.to,
      coordinates: leg.coordinates,
      lengthKm: leg.lengthKm,
      kind: 'sea',
      canalId: null,
    });
  }
  for (const canal of Object.values(canalsData.canals)) {
    addEdge({
      id: `canal:${canal.id}`,
      from: canal.gates[0],
      to: canal.gates[1],
      coordinates: canal.centerline,
      lengthKm: canalLengthKm(canal),
      kind: 'canal',
      canalId: canal.id,
    });
  }
  return { adjacency, edges };
}

function edgeHours(traversal, speedKnots, allowedCanals, canalHoursById) {
  const { edge } = traversal;
  if (edge.kind === 'canal') {
    if (!allowedCanals.has(edge.canalId)) return Infinity;
    const hours = canalHoursById[edge.canalId];
    return Number.isFinite(hours) ? hours : Infinity;
  }
  return edge.lengthKm / (speedKnots * KNOTS_TO_KM_PER_HOUR);
}

function shortestPath(graph, from, to, speedKnots, allowedCanals, canalHoursById) {
  if (!graph.adjacency.has(from) || !graph.adjacency.has(to)) return null;
  const distance = new Map([[from, 0]]);
  const previous = new Map();
  const queue = [{ node: from, cost: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift();
    if (current.node === to) break;
    if (current.cost > (distance.get(current.node) ?? Infinity)) continue;
    for (const traversal of graph.adjacency.get(current.node) ?? []) {
      const nextNode = traversal.reversed ? traversal.edge.from : traversal.edge.to;
      const hours = edgeHours(traversal, speedKnots, allowedCanals, canalHoursById);
      if (!Number.isFinite(hours)) continue;
      const nextCost = current.cost + hours;
      if (nextCost < (distance.get(nextNode) ?? Infinity)) {
        distance.set(nextNode, nextCost);
        previous.set(nextNode, { from: current.node, traversal });
        queue.push({ node: nextNode, cost: nextCost });
      }
    }
  }
  if (!distance.has(to)) return null;
  const traversals = [];
  let cursor = to;
  while (cursor !== from) {
    const step = previous.get(cursor);
    if (!step) return null;
    traversals.push(step.traversal);
    cursor = step.from;
  }
  traversals.reverse();
  return traversals.map((traversal) => ({
    ...traversal.edge,
    reversed: traversal.reversed,
  }));
}

function signatureOf(edges) {
  return edges.map((edge) => `${edge.id}:${edge.reversed ? 1 : 0}`).join('|');
}

function usedCanalIds(edges) {
  const ids = [];
  for (const edge of edges) {
    if (edge.kind === 'canal' && !ids.includes(edge.canalId)) ids.push(edge.canalId);
  }
  return ids;
}

function canalHoursFromAccess(access, fallbackCanals) {
  const hours = {};
  for (const canal of access.canals) {
    hours[canal.canalId] =
      canal.transitHours ??
      fallbackCanals[canal.canalId]?.ruleSnapshots?.[0]?.lanes?.[0]?.transitHours ??
      null;
  }
  return hours;
}

function accessById(access) {
  return new Map(access.canals.map((canal) => [canal.canalId, canal]));
}

function deniedCandidates(candidates, chosen, access) {
  const byId = accessById(access);
  const denied = [];
  for (const candidate of candidates) {
    if (candidate.eligible) continue;
    if (candidate.hours >= chosen.hours) continue;
    if (!candidate.usedCanals.length) continue;
    const reasons = candidate.usedCanals
      .map((canalId) => byId.get(canalId))
      .filter((canal) => canal && !canal.eligible)
      .map((canal) => ({
        canalId: canal.canalId,
        name: canal.name,
        laneName: canal.primaryFailure?.laneName ?? null,
        failures: canal.primaryFailure?.checks ?? [],
      }));
    if (reasons.length) denied.push({ hours: candidate.hours, reasons });
  }
  denied.sort((a, b) => a.hours - b.hours);
  return denied;
}

export function createRouter(routeData, canalsData) {
  const graph = buildNavigationGraph(routeData, canalsData);
  const canalIds = Object.keys(canalsData.canals);

  function planSegment({ from, to, vessel, condition, dateMs, speedKnots, access, canalHoursById }) {
    const candidates = [];
    const seen = new Set();
    const byId = accessById(access);
    for (let mask = 0; mask < 1 << canalIds.length; mask += 1) {
      const allowed = new Set();
      for (let i = 0; i < canalIds.length; i += 1) {
        if (mask & (1 << i)) allowed.add(canalIds[i]);
      }
      const edgeList = shortestPath(
        graph,
        from,
        to,
        speedKnots,
        allowed,
        canalHoursById,
      );
      if (!edgeList) continue;
      const signature = signatureOf(edgeList);
      if (seen.has(signature)) continue;
      seen.add(signature);
      const used = usedCanalIds(edgeList);
      const eligible = used.every((canalId) => byId.get(canalId)?.eligible);
      const path = buildTimedPath(edgeList, speedKnots, canalHoursById);
      candidates.push({
        edges: edgeList,
        signature,
        usedCanals: used,
        eligible,
        hours: path.totalHours,
        path,
      });
    }
    if (!candidates.length) {
      throw new Error(`No sea route from ${from} to ${to}`);
    }
    const eligible = candidates
      .filter((candidate) => candidate.eligible)
      .sort((a, b) => a.hours - b.hours || a.signature.localeCompare(b.signature));
    if (!eligible.length) {
      throw new Error(`No eligible route from ${from} to ${to}`);
    }
    const chosen = eligible[0];
    return {
      ...chosen.path,
      canals: chosen.usedCanals.map((canalId) => {
        const canal = byId.get(canalId);
        return {
          canalId,
          name: canal.name,
          laneId: canal.selectedLaneId,
          laneName: canal.selectedLaneName,
          transitHours: canalHoursById[canalId],
        };
      }),
      denied: deniedCandidates(candidates, chosen, access),
    };
  }

  function plan({ from, to, via = null, vessel, condition, dateMs, speedKnots }) {
    const access = evaluateCanalAccess(canalsData, vessel, condition, dateMs);
    const canalHoursById = canalHoursFromAccess(access, canalsData.canals);
    if (via) {
      const first = planSegment({
        from,
        to: via,
        vessel,
        condition,
        dateMs,
        speedKnots,
        access,
        canalHoursById,
      });
      const second = planSegment({
        from: via,
        to,
        vessel,
        condition,
        dateMs,
        speedKnots,
        access,
        canalHoursById,
      });
      const edges = [...first.edges, ...second.edges];
      const path = buildTimedPath(edges, speedKnots, canalHoursById);
      return {
        ...path,
        canals: [...first.canals, ...second.canals],
        denied: [...first.denied, ...second.denied],
        viaNode: via,
        viaAtKm: first.totalKm,
        viaAtHours: first.totalHours,
        access,
      };
    }
    const result = planSegment({
      from,
      to,
      vessel,
      condition,
      dateMs,
      speedKnots,
      access,
      canalHoursById,
    });
    return { ...result, viaNode: null, viaAtKm: null, viaAtHours: null, access };
  }

  return { plan, graph, canalsData };
}
