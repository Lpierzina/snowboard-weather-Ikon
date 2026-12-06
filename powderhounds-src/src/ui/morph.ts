// A small DOM patcher. The HUD rebuilds its markup as a string every frame and
// this applies only the differences, so buttons keep their identity (and their
// focus, hover and in-flight clicks) while numbers tick underneath them.

function sameKind(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== Node.ELEMENT_NODE) return true;
  const ea = a as Element;
  const eb = b as Element;
  return ea.tagName === eb.tagName && ea.getAttribute('data-key') === eb.getAttribute('data-key');
}

function patchAttributes(from: Element, to: Element): void {
  for (const name of from.getAttributeNames()) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const name of to.getAttributeNames()) {
    const value = to.getAttribute(name) as string;
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
  // A range that has been dragged uses a live value independent of its default attribute.
  // Keep the live value in sync when settings are reset without replacing the focused slider.
  if (from instanceof HTMLInputElement && from.type === 'range' && from.hasAttribute('data-pad-range')) {
    const value = to.getAttribute('value');
    if (value !== null && from.value !== value) from.value = value;
  }
}

function patchChildren(parent: Node, next: Node): void {
  const current = Array.from(parent.childNodes);
  const wanted = Array.from(next.childNodes);
  for (let i = 0; i < wanted.length; i++) {
    const want = wanted[i];
    const have = current[i];
    if (!have) {
      parent.appendChild(want);
    } else if (!sameKind(have, want)) {
      parent.replaceChild(want, have);
    } else if (have.nodeType === Node.ELEMENT_NODE) {
      const element = have as Element;
      patchAttributes(element, want as Element);
      if (!element.hasAttribute('data-static')) patchChildren(element, want);
    } else if (have.nodeValue !== want.nodeValue) {
      have.nodeValue = want.nodeValue;
    }
  }
  for (let i = current.length - 1; i >= wanted.length; i--) parent.removeChild(current[i]);
}

const cache = new WeakMap<Element, string>();

export function morph(target: Element, html: string): void {
  if (cache.get(target) === html) return;
  cache.set(target, html);
  const template = document.createElement('template');
  template.innerHTML = html;
  patchChildren(target, template.content);
}

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}
