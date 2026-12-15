function dayMs(value) {
  return Date.parse(`${value}T00:00:00Z`);
}

export function selectRuleSnapshot(canal, dateMs) {
  let selected = null;
  for (const snapshot of canal.ruleSnapshots ?? []) {
    const from = dayMs(snapshot.effectiveFrom);
    const to = snapshot.effectiveTo ? dayMs(snapshot.effectiveTo) : Infinity;
    if (dateMs < from || dateMs >= to) continue;
    if (!selected || dayMs(snapshot.effectiveFrom) > dayMs(selected.effectiveFrom)) {
      selected = snapshot;
    }
  }
  return selected;
}

export function draughtLimitForBeam(table, beamM) {
  const rows = [...table].sort((a, b) => a[0] - b[0]);
  for (const [maxBeamM, maxDraughtM] of rows) {
    if (beamM <= maxBeamM) return maxDraughtM;
  }
  return null;
}

function fail(key, label, actual, limit, unit, detail = null) {
  return { key, label, actual, limit, unit, pass: false, detail };
}

function pass(key, label, actual, limit, unit, detail = null) {
  return { key, label, actual, limit, unit, pass: true, detail };
}

function maxCheck(key, label, actual, limit, unit = 'm') {
  if (actual == null || !Number.isFinite(actual) || limit == null) {
    return fail(key, label, actual ?? null, limit ?? null, unit, 'Value unavailable');
  }
  return actual <= limit
    ? pass(key, label, actual, limit, unit)
    : fail(key, label, actual, limit, unit);
}

function checkVesselType(vessel, accepted) {
  const actual = vessel.vesselType ?? null;
  const acceptedTypes = accepted ?? [];
  const okay = actual != null && acceptedTypes.includes(actual);
  return {
    key: 'vesselType',
    label: 'Vessel type',
    actual,
    limit: acceptedTypes.join(', '),
    unit: '',
    pass: okay,
    detail: okay ? null : 'Vessel type is not accepted for this lane',
  };
}

function checkDraught(limitSpec, vessel, condition) {
  let spec = limitSpec;
  if (limitSpec?.byCondition) {
    spec = limitSpec.byCondition[condition];
    if (!spec) {
      return fail('draught', 'Draught', null, null, 'm', `No ${condition} draught rule`);
    }
  }
  const reference = spec.reference;
  const actual = vessel.dimensions?.draughts?.[reference]?.[condition] ?? null;
  const referenceLabel = reference === 'tropical_fresh_water'
    ? 'tropical fresh water'
    : reference === 'seawater'
      ? 'seawater'
      : reference;
  if (actual == null || !Number.isFinite(actual)) {
    return fail(
      'draught',
      `Draught (${referenceLabel})`,
      null,
      null,
      'm',
      `No ${condition} draught declared for ${referenceLabel}`,
    );
  }
  if (spec.table) {
    const beamM = vessel.dimensions?.beamM;
    if (beamM == null || !Number.isFinite(beamM)) {
      return fail('draught', `Draught (${referenceLabel})`, actual, null, 'm', 'Beam unavailable for table lookup');
    }
    const limit = draughtLimitForBeam(spec.table, beamM);
    if (limit == null) {
      return fail('draught', `Draught (${referenceLabel})`, actual, null, 'm', 'Beam outside draught table');
    }
    return actual <= limit
      ? pass('draught', `Draught (${referenceLabel})`, actual, limit, 'm', `Beam ${beamM} m`)
      : fail('draught', `Draught (${referenceLabel})`, actual, limit, 'm', `Beam ${beamM} m`);
  }
  if (spec.max == null || !Number.isFinite(spec.max)) {
    return fail('draught', `Draught (${referenceLabel})`, actual, null, 'm', 'No numeric limit');
  }
  return actual <= spec.max
    ? pass('draught', `Draught (${referenceLabel})`, actual, spec.max, 'm')
    : fail('draught', `Draught (${referenceLabel})`, actual, spec.max, 'm');
}

function evaluateLane(lane, vessel, condition) {
  const checks = [checkVesselType(vessel, lane.acceptedVesselTypes)];
  const limits = lane.limits ?? {};
  const knownLimits = new Set([
    'lengthOverallM',
    'beamM',
    'airDraughtM',
    'draughtM',
  ]);
  for (const key of Object.keys(limits)) {
    if (!knownLimits.has(key)) {
      checks.push(fail('rule', 'Rule', key, null, '', `Unsupported limit "${key}"`));
    }
  }
  checks.push(
    maxCheck(
      'lengthOverallM',
      'Length overall',
      vessel.dimensions?.lengthOverallM,
      limits.lengthOverallM?.max,
    ),
  );
  checks.push(
    maxCheck('beamM', 'Beam', vessel.dimensions?.beamM, limits.beamM?.max),
  );
  checks.push(
    maxCheck(
      'airDraughtM',
      'Air draught',
      vessel.dimensions?.airDraughtM,
      limits.airDraughtM?.max,
    ),
  );
  if (limits.draughtM) {
    checks.push(checkDraught(limits.draughtM, vessel, condition));
  } else {
    checks.push(fail('draught', 'Draught', null, null, 'm', 'No draught rule'));
  }
  const failures = checks.filter((check) => !check.pass);
  return {
    id: lane.id,
    name: lane.name,
    transitHours: lane.transitHours,
    eligible: failures.length === 0,
    checks,
    failures,
  };
}

export function evaluateCanal(canal, vessel, condition, dateMs) {
  const snapshot = selectRuleSnapshot(canal, dateMs);
  if (!snapshot) {
    return {
      canalId: canal.id,
      name: canal.name,
      eligible: false,
      reason: 'No rule snapshot applies at this simulation date',
      ruleSnapshotId: null,
      ruleAsOf: null,
      condition,
      selectedLaneId: null,
      selectedLaneName: null,
      transitHours: null,
      lanes: [],
      primaryFailure: null,
      documents: [],
      notes: null,
    };
  }
  const lanes = snapshot.lanes.map((lane) => evaluateLane(lane, vessel, condition));
  const eligibleLanes = lanes.filter((lane) => lane.eligible);
  const selected = eligibleLanes.length
    ? eligibleLanes[eligibleLanes.length - 1]
    : null;
  const primary = selected ?? lanes[0] ?? null;
  return {
    canalId: canal.id,
    name: canal.name,
    eligible: Boolean(selected),
    reason: selected ? null : 'One or more dimensions exceed the limits',
    ruleSnapshotId: snapshot.id,
    ruleAsOf: snapshot.asOf,
    effectiveFrom: snapshot.effectiveFrom,
    condition,
    selectedLaneId: selected?.id ?? null,
    selectedLaneName: selected?.name ?? null,
    transitHours: selected?.transitHours ?? lanes[0]?.transitHours ?? null,
    lanes,
    primaryFailure: selected ? null : primary
      ? {
          laneId: primary.id,
          laneName: primary.name,
          checks: primary.failures,
        }
      : null,
    documents: snapshot.documents ?? [],
    notes: snapshot.notes ?? null,
  };
}

export function evaluateCanalAccess(canalsData, vessel, condition, dateMs) {
  const canals = Object.values(canalsData.canals).map((canal) =>
    evaluateCanal(canal, vessel, condition, dateMs),
  );
  return {
    asOf: canalsData.asOf,
    condition,
    canals,
  };
}
