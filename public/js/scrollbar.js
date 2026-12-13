// A phone-style scroll indicator. Native scrollbars are hidden (they take up width on a computer
// and push the text sideways when they appear); this thin bar floats over the content instead,
// shows while scrolling and fades away, like on a phone.

export function startScrollbar(scroller = document.getElementById('screen')) {
  const host = scroller && scroller.parentElement;
  if (!host) return;
  const bar = document.createElement('div');
  bar.className = 'oscroll';
  bar.setAttribute('aria-hidden', 'true');
  host.appendChild(bar);
  let hideTimer = 0;

  function place() {
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    if (scrollHeight <= clientHeight + 1) { bar.classList.remove('on'); return false; }
    const top = scroller.offsetTop;
    const track = clientHeight - 8;
    const h = Math.max(36, track * (clientHeight / scrollHeight));
    const y = (track - h) * (scrollTop / (scrollHeight - clientHeight));
    bar.style.height = `${h}px`;
    bar.style.transform = `translateY(${top + 4 + y}px)`;
    return true;
  }

  scroller.addEventListener('scroll', () => {
    if (!place()) return;
    bar.classList.add('on');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => bar.classList.remove('on'), 900);
  }, { passive: true });
  window.addEventListener('resize', place);
}
