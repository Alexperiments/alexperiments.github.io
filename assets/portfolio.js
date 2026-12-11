const root = document.documentElement;
const hero = document.querySelector('.hero');
const projects = document.querySelector('#projects');
const heading = document.querySelector('#projects-title');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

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
window.addEventListener('scroll', updateScene, {passive: true});
window.addEventListener('resize', updateScene);
window.addEventListener('pageshow', updateScene);
updateScene();
