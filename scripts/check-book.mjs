import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const book = path.join(dist, 'book');
const base = '/lng-justin-model/';

const requiredPages = [
  ['index.html', ['LNG and its markets', 'Using the app', 'How it works']],
  ['fundamentals/what-is-lng.html', ['boil-off']],
  ['fundamentals/pricing.html', ['netback']],
  ['fundamentals/optionality.html', ['real option']],
  ['manual/position.html', ['Route-locked voyages']],
  ['manual/scenarios.html', ['Branch from this checkpoint']],
  ['technical/architecture.html', ['The advisory boundary']],
  ['technical/valuation.html', ['Black']],
  ['reference/model.html', ['A market and a value']],
  ['reference/commercial-model.html', ['Contract kinds and the trading-house book']],
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

function decode(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
}

function isExternal(value) {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//');
}

function insideDist(file) {
  return file === dist || file.startsWith(`${dist}${path.sep}`);
}

async function resolveTarget(pageFile, rawTarget) {
  const withoutQuery = rawTarget.split('?')[0];
  const [targetPath, fragment = ''] = withoutQuery.split('#');
  if (!targetPath) return { file: pageFile, fragment };
  let decoded;
  try {
    decoded = decodeURIComponent(decode(targetPath));
  } catch {
    return { error: `invalid encoding in ${rawTarget}` };
  }
  if (decoded.startsWith(base)) {
    return { file: path.join(dist, decoded.slice(base.length)), fragment };
  }
  if (decoded.startsWith('/')) {
    return { error: `root-relative link escapes the published base: ${rawTarget}` };
  }
  const url = new URL(decoded, pathToFileURL(pageFile));
  return { file: fileURLToPath(url), fragment };
}

async function targetFile(file) {
  if (!insideDist(file)) return { error: 'target is outside the site' };
  try {
    const info = await stat(file);
    if (info.isDirectory()) {
      const index = path.join(file, 'index.html');
      await stat(index);
      return { file: index };
    }
    return { file };
  } catch {
    return { error: 'target does not exist' };
  }
}

const idCache = new Map();
async function idsFor(file) {
  if (idCache.has(file)) return idCache.get(file);
  const html = await readFile(file, 'utf8');
  const ids = new Set();
  for (const match of html.matchAll(/\bid=["']([^"']+)["']/g)) {
    ids.add(decode(match[1]));
  }
  idCache.set(file, ids);
  return ids;
}

const problems = [];

for (const [relative, markers] of requiredPages) {
  const file = path.join(book, relative);
  try {
    const html = await readFile(file, 'utf8');
    for (const marker of markers) {
      if (!html.includes(marker)) problems.push(`${relative}: missing expected text "${marker}"`);
    }
    if (html.includes('{{#')) problems.push(`${relative}: an mdBook directive was not expanded`);
  } catch {
    problems.push(`${relative}: required page was not generated`);
  }
}

const htmlFiles = (await walk(book)).filter(
  (file) => file.endsWith('.html') && path.basename(file) !== '404.html',
);
const cssFiles = (await walk(book)).filter((file) => file.endsWith('.css'));

for (const page of [...htmlFiles, ...cssFiles]) {
  const relativePage = path.relative(book, page);
  const text = await readFile(page, 'utf8');
  const isCss = page.endsWith('.css');

  if (!isCss) {
    for (const match of text.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      const target = decode(match[1]);
      if (!target || target.startsWith('#') || target.startsWith('data:')) continue;
      if (isExternal(target)) continue;
      const resolved = await resolveTarget(page, target);
      if (resolved.error) {
        problems.push(`${relativePage}: ${resolved.error}`);
        continue;
      }
      const checked = await targetFile(resolved.file);
      if (checked.error) {
        problems.push(`${relativePage}: link ${target} -> ${checked.error}`);
        continue;
      }
      if (resolved.fragment && checked.file.endsWith('.html')) {
        const ids = await idsFor(checked.file);
        let fragment;
        try {
          fragment = decodeURIComponent(resolved.fragment);
        } catch {
          fragment = resolved.fragment;
        }
        if (!ids.has(fragment)) {
          problems.push(`${relativePage}: fragment ${target} does not exist`);
        }
      }
    }

    for (const match of text.matchAll(
      /<(?:script|img|iframe|source|video|audio|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/g,
    )) {
      const target = decode(match[1]);
      if (target.startsWith('data:')) continue;
      if (isExternal(target)) {
        problems.push(`${relativePage}: external asset ${target}`);
        continue;
      }
      if (target.startsWith('#')) continue;
      const resolved = await resolveTarget(page, target);
      if (resolved.error) {
        problems.push(`${relativePage}: ${resolved.error}`);
        continue;
      }
      const checked = await targetFile(resolved.file);
      if (checked.error) problems.push(`${relativePage}: asset ${target} -> ${checked.error}`);
    }
  }

  if (isCss) {
    for (const match of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      const target = match[1].trim();
      if (!target || target.startsWith('data:') || target.startsWith('#')) continue;
      if (isExternal(target)) {
        problems.push(`${relativePage}: external CSS asset ${target}`);
        continue;
      }
      const resolved = await resolveTarget(page, target);
      if (resolved.error) {
        problems.push(`${relativePage}: ${resolved.error}`);
        continue;
      }
      const checked = await targetFile(resolved.file);
      if (checked.error) problems.push(`${relativePage}: CSS asset ${target} -> ${checked.error}`);
    }
  }
}

if (problems.length) {
  console.error(`Book check failed with ${problems.length} problem(s):`);
  for (const problem of [...new Set(problems)].slice(0, 40)) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(
  `Book check passed: ${htmlFiles.length} pages, ${cssFiles.length} stylesheets, ` +
    `${requiredPages.length} required pages, no broken local links or external assets.`,
);
