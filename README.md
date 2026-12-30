# Portfolio site

Every page is generated from shared HTML templates in [templates/](templates/) and styled by [portfolio.css](portfolio.css).

## Add or update a project

1. Put the project metadata in `projects/<slug>/project.json` and the article body HTML in `projects/<slug>/article.html`:

```json
{
  "title": "My project",
  "card_title": "My<br>project",
  "card_subtitle": "Short homepage subtitle",
  "lead": "One-sentence lead shown under the article title.",
  "date": "2026-12-14"
}
```

2. Add `<slug>` to the `"projects"` array in [site.json](site.json) in the order you want cards to appear.
3. Run `python3 build.py` from the repository root to generate `index.html` and `<slug>.html`.
4. Run `python3 build.py --check` to verify generated HTML is up to date.

To preview locally, run `python3 -m http.server 8000` from the repository root and open `http://localhost:8000/`.

## Social previews

Use a 1200 × 630 PNG at `assets/social/<slug>.png` for each project, showing its title and lead. The homepage uses `assets/social/index.png`. Update `SITE_URL` in `build.py` if the public domain changes.
