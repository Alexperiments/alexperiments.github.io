(() => {
  const currentScript = document.currentScript;
  const baseDir = currentScript && currentScript.src
    ? currentScript.src.replace(/[^/]*$/, '')
    : 'assets/co-folding/';

  const article = document.querySelector('article');
  if (!article) return;

  for (const schema of article.querySelectorAll('.rf-schema')) {
    const nodes = Array.from(schema.querySelectorAll('.rf-node'));
    const titleEl = schema.querySelector('.rf-inspector-title');
    const descEl = schema.querySelector('.rf-inspector-desc');

    function selectNode(active) {
      for (const node of nodes) {
        const isSelected = node === active;
        node.classList.toggle('selected', isSelected);
        node.setAttribute('aria-pressed', String(isSelected));
      }
      const title = active.getAttribute('data-title');
      const desc = active.getAttribute('data-desc');
      if (titleEl && title) titleEl.textContent = title;
      if (descEl && desc) descEl.textContent = desc;
    }

    for (const node of nodes) {
      node.addEventListener('click', () => selectNode(node));
      node.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectNode(node);
        }
      });
    }
  }

  const viewports = article.querySelectorAll('[data-molecule]');
  if (!viewports.length) return;

  let loaded = false;
  async function loadViewers() {
    if (loaded) return;
    loaded = true;
    try {
      if (!window.__initializeCofoldingViewers) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = baseDir + 'viewers.js?v=4';
          script.onload = resolve;
          script.onerror = () => reject(new Error('Could not load viewers.js'));
          document.head.append(script);
        });
      }
      await window.__initializeCofoldingViewers(article, baseDir);
    } catch (error) {
      for (const viewport of viewports) {
        viewport.classList.add('molecule-unavailable');
        viewport.textContent = 'The interactive structure could not be loaded.';
      }
      console.warn('Molecular figures could not open.', error);
    }
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      loadViewers();
    }, {rootMargin: '200px'});
    for (const viewport of viewports) observer.observe(viewport);
  } else {
    loadViewers();
  }
})();
