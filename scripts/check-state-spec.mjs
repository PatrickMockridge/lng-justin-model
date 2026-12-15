import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const documentPath = 'docs/fleet-ui-contract.md';
const document = readFileSync(resolve(root, documentPath), 'utf8');

const headingIds = [...document.matchAll(/^### ([A-Z]+-\d+) · /gm)].map((match) => match[1]);
const traceStart = document.indexOf('## Traceability');
if (traceStart < 0) throw new Error(`${documentPath}: no Traceability section`);
const trace = document.slice(traceStart);

const rows = new Map();
for (const line of trace.split('\n')) {
  const match = line.match(/^\|\s*([A-Z]+-\d+)\s*\|/);
  if (!match) continue;
  const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
  if (cells.length !== 3) throw new Error(`${documentPath}: malformed row for ${match[1]}`);
  const locators = cells.slice(1).map((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  if (locators.some((cell) => cell.length === 0)) {
    throw new Error(`${documentPath}: ${match[1]} needs an implementation and a test`);
  }
  if (rows.has(match[1])) throw new Error(`${documentPath}: duplicate row for ${match[1]}`);
  rows.set(match[1], locators);
}

const errors = [];
const headingSet = new Set(headingIds);
if (headingSet.size !== headingIds.length) errors.push('duplicate clause heading');
for (const id of headingSet) if (!rows.has(id)) errors.push(`${id}: no traceability row`);
for (const id of rows.keys()) if (!headingSet.has(id)) errors.push(`${id}: row has no clause heading`);

const cache = new Map();
function contents(path) {
  if (!cache.has(path)) cache.set(path, readFileSync(resolve(root, path), 'utf8'));
  return cache.get(path);
}

for (const [id, [implementations, tests]] of rows) {
  for (const locator of implementations) {
    const [path, symbol] = locator.split('#');
    if (!path || !symbol) {
      errors.push(`${id}: bad implementation locator ${locator}`);
      continue;
    }
    try {
      if (!contents(path).includes(symbol)) errors.push(`${id}: ${symbol} not found in ${path}`);
    } catch {
      errors.push(`${id}: cannot read ${path}`);
    }
  }
  for (const locator of tests) {
    const [path, name] = locator.split('#');
    if (!path || !name) {
      errors.push(`${id}: bad test locator ${locator}`);
      continue;
    }
    try {
      if (!contents(path).includes(name)) errors.push(`${id}: test "${name}" not found in ${path}`);
    } catch {
      errors.push(`${id}: cannot read ${path}`);
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log(`${headingIds.length} fleet UI clauses traced to implementation and tests.`);
