const root = document.documentElement;
const hero = document.querySelector('.hero');
const projects = document.querySelector('#projects');
const heading = document.querySelector('#projects-title');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const entry = document.querySelector('.write-up-entry');
const card = entry.querySelector('summary');
const article = entry.querySelector('article');
const figures = article.querySelector('[data-molecule]');
let viewerObserver;

function updateScene() {
  const readingProjects = hero.getBoundingClientRect().bottom < innerHeight * 0.78;
  if (root.classList.contains('projects-open') === readingProjects) return;
  root.classList.toggle('projects-open', readingProjects);
  window.dispatchEvent(new Event('portfolio-visibility-change'));
}

function scrollTo(element, focus) {
  focus.focus({preventScroll: true});
  element.scrollIntoView({behavior: motion.matches ? 'instant' : 'smooth', block: 'start'});
}

document.querySelector('.scroll-arrow').addEventListener('click', () => scrollTo(projects, heading));
document.querySelector('.projects-content > .back-to-top').addEventListener('click', () => {
  scrollTo(hero, document.querySelector('.scroll-arrow'));
});
article.querySelector('.close-write-up').addEventListener('click', () => {
  entry.open = false;
  scrollTo(card, card);
});

entry.addEventListener('toggle', () => {
  if (!entry.open || viewerObserver) return;
  viewerObserver = new IntersectionObserver(async ([figure]) => {
    if (!figure.isIntersecting) return;
    viewerObserver.disconnect();
    try {
      const {initializeViewers} = await import('./co-folding/viewers.js');
      await initializeViewers(article);
    } catch (error) {
      for (const viewport of article.querySelectorAll('[data-molecule]')) {
        viewport.classList.add('molecule-unavailable');
        viewport.textContent = 'The interactive structure could not be loaded.';
      }
      console.warn('Molecular figures could not open.', error);
    }
  }, {rootMargin: '200px'});
  viewerObserver.observe(figures);
});
window.addEventListener('scroll', updateScene, {passive: true});
window.addEventListener('resize', updateScene);
window.addEventListener('pageshow', updateScene);
updateScene();
