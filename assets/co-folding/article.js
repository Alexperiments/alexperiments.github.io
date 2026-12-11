const article = document.querySelector('.write-up');
const figures = article.querySelector('[data-molecule]');
const observer = new IntersectionObserver(async ([figure]) => {
  if (!figure.isIntersecting) return;
  observer.disconnect();
  try {
    const {initializeViewers} = await import('./viewers.js?v=da52e28b80b9');
    await initializeViewers(article);
  } catch (error) {
    for (const viewport of article.querySelectorAll('[data-molecule]')) {
      viewport.classList.add('molecule-unavailable');
      viewport.textContent = 'The interactive structure could not be loaded.';
    }
    console.warn('Molecular figures could not open.', error);
  }
}, {rootMargin: '200px'});

observer.observe(figures);
