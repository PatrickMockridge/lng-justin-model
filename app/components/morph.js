function nodeKey(node) {
  return node.nodeType === 1 ? node.getAttribute('data-key') : null;
}

function sameKind(current, next) {
  if (current.nodeType !== next.nodeType) return false;
  if (current.nodeType !== 1) return true;
  return (
    current.tagName === next.tagName &&
    nodeKey(current) === nodeKey(next)
  );
}

function morphNode(current, next) {
  if (current.nodeType !== 1) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  for (const attribute of [...current.attributes]) {
    if (next.hasAttribute(attribute.name)) continue;
    if (current.tagName === 'DETAILS' && attribute.name === 'open') continue;
    current.removeAttribute(attribute.name);
  }
  for (const attribute of [...next.attributes]) {
    if (
      (current.tagName === 'INPUT' || current.tagName === 'TEXTAREA' || current.tagName === 'SELECT') &&
      attribute.name === 'value'
    ) {
      continue;
    }
    if (current.getAttribute(attribute.name) !== attribute.value) {
      current.setAttribute(attribute.name, attribute.value);
    }
  }
  morphChildren(current, next);
}

function morphChildren(parent, nextParent) {
  const oldNodes = [...parent.childNodes];
  const nextNodes = [...nextParent.childNodes];
  const keyed = new Map();
  for (const node of oldNodes) {
    const key = nodeKey(node);
    if (key != null) keyed.set(key, node);
  }
  const chosen = [];
  for (let index = 0; index < nextNodes.length; index += 1) {
    const next = nextNodes[index];
    const key = nodeKey(next);
    let match = key != null ? keyed.get(key) ?? null : null;
    if (!match && key == null) {
      const candidate = oldNodes[index];
      if (
        candidate &&
        !chosen.includes(candidate) &&
        nodeKey(candidate) == null &&
        sameKind(candidate, next)
      ) {
        match = candidate;
      }
    }
    if (match) {
      morphNode(match, next);
      chosen.push(match);
    } else {
      chosen.push(next.cloneNode(true));
    }
  }

  for (let index = 0; index < chosen.length; index += 1) {
    const node = chosen[index];
    if (parent.childNodes[index] !== node) {
      parent.insertBefore(node, parent.childNodes[index] ?? null);
    }
  }
  const keep = new Set(chosen);
  for (const node of [...parent.childNodes]) {
    if (!keep.has(node)) parent.removeChild(node);
  }
}

export function morphHtml(container, html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  morphChildren(container, template.content);
}
