// iOS Safari does not shrink the layout when the keyboard opens.
// Size the app to the visual viewport so the input bar stays above the keyboard.
export function trackViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    document.documentElement.style.setProperty('--app-height', `${vv.height}px`);
    if (vv.offsetTop > 0) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}
