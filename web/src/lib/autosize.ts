// Svelte action: a textarea grows with its text, so nothing is hidden behind an inner scrollbar.
export function autosize(node: HTMLTextAreaElement, _value?: unknown) {
  const fit = () => {
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  };
  node.style.overflow = 'hidden';
  node.addEventListener('input', fit);
  const ro = new ResizeObserver(() => fit());
  ro.observe(node);
  fit();
  requestAnimationFrame(fit);
  return {
    // Re-fit when the bound value changes from outside (loading, translating).
    update() {
      queueMicrotask(fit);
      requestAnimationFrame(fit);
    },
    destroy() {
      node.removeEventListener('input', fit);
      ro.disconnect();
    },
  };
}
