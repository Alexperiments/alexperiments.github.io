# Project pages

Every project uses [the same page template](templates/project.html) and [shared stylesheet](assets/site.css). The template supplies the Back to Projects link, background, title, optional date, and cover above the article. The project metadata also supplies the homepage card.

## Add a project

Create a folder such as `projects/my-project/` with a cover image, an `article.html` fragment, and a `project.json` file.

```json
{
  "title": "My project",
  "description": "A short summary for the homepage card and page metadata.",
  "cover": {
    "src": "./cover.webp",
    "alt": "Describe what the image shows.",
    "width": 1200,
    "height": 675
  }
}
```

Use the cover image’s actual pixel dimensions. Start `article.html` with the first paragraph. Use `h2` for sections, and keep page styling in the shared stylesheet.

```html
<p class="project-intro">The opening paragraph goes here.</p>
<section>
  <h2>What I built</h2>
  <p>Describe the project here.</p>
</section>
```

Add `"date": "2026-12-17"` to show a publication date. Other optional fields are `cover.caption` for credit or a caption in HTML, `card_description` for a separate homepage summary, and `module` for a relative JavaScript module path when the article has interactive content. Asset paths in the metadata and article are relative to the project folder.

Run `python3 build_projects.py` from the site root with Python 3.9 or newer. It generates each project’s `index.html` and updates the homepage grid, ordered by folder name. Include the generated HTML when publishing. Run `python3 build_projects.py --check` to catch missing or stale output, including manual edits to a generated project page.

To preview locally, run `python3 -m http.server 8000` from the site root and open `http://localhost:8000/`.
