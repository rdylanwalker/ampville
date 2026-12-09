// Minimal DOM morph: update an element's children to match new HTML while keeping
// every node that did not change. Replacing innerHTML on every frame destroys the
// button under the mouse between mousedown and mouseup, so the click never fires.

export function morphInner(el: Element, html: string) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  morphChildren(el, tpl.content);
}

function morphChildren(cur: Node, next: Node) {
  const a = Array.from(cur.childNodes);
  const b = Array.from(next.childNodes);
  for (let i = 0; i < b.length; i++) {
    const nb = b[i];
    const na = a[i];
    if (!na) { cur.appendChild(nb.cloneNode(true)); continue; }
    if (!sameKind(na, nb)) { cur.replaceChild(nb.cloneNode(true), na); continue; }
    if (na.nodeType === Node.TEXT_NODE || na.nodeType === Node.COMMENT_NODE) {
      if (na.nodeValue !== nb.nodeValue) na.nodeValue = nb.nodeValue;
      continue;
    }
    morphAttrs(na as Element, nb as Element);
    morphChildren(na, nb);
  }
  for (let i = a.length - 1; i >= b.length; i--) cur.removeChild(a[i]);
}

function sameKind(a: Node, b: Node) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== Node.ELEMENT_NODE) return true;
  const ea = a as Element;
  const eb = b as Element;
  // A canvas showing a different part, or an element with a different id, is a different thing.
  return ea.tagName === eb.tagName && ea.id === eb.id && ea.getAttribute('data-thumb') === eb.getAttribute('data-thumb');
}

function morphAttrs(a: Element, b: Element) {
  // data-drawn is bookkeeping added after rendering (thumbnail already painted): keep it.
  for (const { name } of Array.from(a.attributes)) if (!b.hasAttribute(name) && name !== 'data-drawn') a.removeAttribute(name);
  for (const { name, value } of Array.from(b.attributes)) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  // Keep form state in sync, except in a field the player is typing in.
  if (a instanceof HTMLInputElement && b instanceof HTMLInputElement && document.activeElement !== a) {
    if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
    else if (a.value !== (b.getAttribute('value') ?? '')) a.value = b.getAttribute('value') ?? '';
  }
  if (a instanceof HTMLSelectElement && document.activeElement !== a) {
    const sel = (b as HTMLSelectElement).querySelector('option[selected]') as HTMLOptionElement | null;
    if (sel && a.value !== sel.value) a.value = sel.value;
  }
}
