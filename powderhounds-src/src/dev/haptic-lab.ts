/** Developer controls request the same patterns as gameplay; they never create simulation events. */
export function hapticLab<T extends string>(
  patterns: readonly (readonly [string, T])[],
  test: (event: T) => void,
  inspect: () => string,
): () => void {
  const panel = document.createElement('details');
  panel.className = 'dev-haptics';
  panel.open = true;
  const title = panel.appendChild(document.createElement('summary'));
  title.textContent = 'Haptic diagnostics';
  const report = panel.appendChild(document.createElement('output'));
  for (const [label, event] of patterns) {
    const b = panel.appendChild(document.createElement('button'));
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => test(event));
  }
  document.body.appendChild(panel);
  return () => {
    if (!panel.open) return;
    const text = inspect();
    if (text !== report.textContent) report.textContent = text;
  };
}
