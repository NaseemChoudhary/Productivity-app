const backdrop = () => document.getElementById('modal-backdrop');
const titleEl = () => document.getElementById('modal-title');
const bodyEl = () => document.getElementById('modal-body');

export function openModal(title, htmlContent, onMount) {
  const bd = backdrop();
  const t = titleEl();
  const b = bodyEl();
  if (!bd || !t || !b) return;

  t.textContent = title;
  b.innerHTML = htmlContent;
  bd.classList.add('is-open');
  bd.setAttribute('aria-hidden', 'false');

  if (typeof onMount === 'function') {
    onMount(b, closeModal);
  }
}

export function closeModal() {
  const bd = backdrop();
  const b = bodyEl();
  if (!bd || !b) return;

  bd.classList.remove('is-open');
  bd.setAttribute('aria-hidden', 'true');
  b.innerHTML = '';
}

export function initModalEvents() {
  const bd = backdrop();
  const closeBtn = document.getElementById('modal-close-btn');
  if (!bd) return;

  closeBtn?.addEventListener('click', closeModal);
  bd.addEventListener('click', (e) => {
    if (e.target === bd) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bd.classList.contains('is-open')) {
      closeModal();
    }
  });
}
