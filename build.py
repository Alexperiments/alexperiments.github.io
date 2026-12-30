"""Build index.html and flat project pages from shared templates."""

import argparse
from datetime import date
from html import escape
import json
from pathlib import Path
import re
from string import Template
from textwrap import indent


ROOT = Path(__file__).resolve().parent
TEMPLATES = ROOT / "templates"
PROJECTS = ROOT / "projects"
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
SITE_URL = "https://alexperiments.github.io/"
SITE_TITLE = "Alessandro Diana — Projects"
SITE_DESCRIPTION = "Alessandro Diana’s projects in machine learning, software and open data."
BRAND_TEXT = (
    'Alessandro D<span class="letter"><span class="copy">i</span>'
    '<svg class="glyph f4" aria-hidden="true" viewBox="0 0 266 850" style="width:0.266em">'
    '<g transform="translate(0 850) scale(1 -1)"><path d="M70 0V496H196V0Z"/>'
    '<path fill="var(--accent)" d="M133 554Q99 554 75.5 576.0Q52 598 52 634Q52 670 75.5 692.0Q99 714 133 714Q168 714 191.0 692.0Q214 670 214 634Q214 598 191.0 576.0Q168 554 133 554Z"/></g>'
    "</svg></span>ana"
)


def read_template(name):
    return Template((TEMPLATES / name).read_text(encoding="utf-8"))


def format_date(iso_date):
    day = date.fromisoformat(iso_date)
    return day.isoformat(), f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def ensure_external_links_new_tab(html):
    def patch(match):
        tag = match.group(0)
        if not re.search(r'href="https?://', tag):
            return tag
        if 'target=' not in tag:
            tag = tag[:-1] + ' target="_blank">'
        if 'rel=' not in tag:
            tag = tag[:-1] + ' rel="noopener noreferrer">'
        return tag

    return re.sub(r"<a\b[^>]*>", patch, html)


def load_project(slug):
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        raise ValueError(f"{slug}: use a lowercase URL slug")
    folder = PROJECTS / slug
    metadata = json.loads((folder / "project.json").read_text(encoding="utf-8"))
    content = (folder / "article.html").read_text(encoding="utf-8").strip()
    for field in ("title", "card_subtitle", "lead", "date"):
        if not str(metadata.get(field, "")).strip():
            raise ValueError(f"{slug}: missing required field '{field}'")
    if not content:
        raise ValueError(f"{slug}: article.html is empty")

    iso_date, date_label = format_date(metadata["date"])
    return {
        "slug": slug,
        "href": f"{slug}.html",
        "title": metadata["title"].strip(),
        "card_title": metadata.get("card_title") or escape(metadata["title"].strip()),
        "card_subtitle": metadata["card_subtitle"].strip(),
        "lead": metadata["lead"].strip(),
        "meta_description": metadata.get("meta_description", metadata["lead"]).strip(),
        "iso_date": iso_date,
        "date_label": date_label,
        "module": metadata.get("module"),
        "content": ensure_external_links_new_tab(content),
    }


def preview_metadata(project=None):
    slug = project["slug"] if project else "index"
    image = Path("assets/social") / f"{slug}.png"
    alt = (f'{project["title"]} — {project["lead"]}' if project else
           "Diana Alessandro’s portfolio — Machine learning, software and open data")
    if not (ROOT / image).is_file():
        raise ValueError(f"Missing preview image: {image}")
    return {
        "page_type": "article" if project else "website",
        "page_url": escape(SITE_URL + (project["href"] if project else "")),
        "image_alt": escape(alt),
        "image_url": escape(SITE_URL + image.as_posix()),
    }


def render_site():
    manifest = json.loads((ROOT / "site.json").read_text(encoding="utf-8"))
    slugs = manifest.get("projects", [])
    projects = [load_project(slug) for slug in slugs]

    head_tpl = read_template("head.html")
    header_tpl = read_template("header.html")
    index_tpl = read_template("index.html")
    article_tpl = read_template("article.html")

    home_brand = f'<h1 class="name"><a href="index.html" aria-label="Alessandro Diana — Home" draggable="false">{BRAND_TEXT}</a></h1>'
    detail_brand = f'<a draggable="false" href="index.html" class="name" aria-label="Alessandro Diana — Home">{BRAND_TEXT}</a>'

    home_header = indent(header_tpl.substitute(brand=home_brand).rstrip(), "      ")
    detail_header = indent(header_tpl.substitute(brand=detail_brand).rstrip(), "    ")

    cards = []
    for project in projects:
        cards.append(
            f'        <a href="{escape(project["href"])}" class="card">'
            f'<time class="project-date" datetime="{project["iso_date"]}">{project["date_label"]}</time>'
            f'<h2>{project["card_title"]}</h2>'
            f'<p>{escape(project["card_subtitle"])}</p></a>'
        )
    if len(projects) % 2 == 1:
        cards.append('        <div class="card-empty" aria-hidden="true"></div>')

    output = {}
    output[ROOT / "index.html"] = index_tpl.substitute(
        head=head_tpl.substitute(
            page_title=escape(SITE_TITLE),
            meta_description=escape(SITE_DESCRIPTION),
            extra_head="",
            **preview_metadata(),
        ).rstrip(),
        header=home_header,
        cards="\n".join(cards),
    )

    for idx, project in enumerate(projects):
        extra_head = ""
        if project["module"]:
            extra_head = f'\n    <script type="module" src="{escape(project["module"])}"></script>'

        next_project = ""
        if len(projects) > 1:
            nxt = projects[(idx + 1) % len(projects)]
            next_project = (
                f'      <a href="{escape(nxt["href"])}">Next project '
                f'<strong>{escape(nxt["title"])} →</strong></a>\n'
            )

        output[ROOT / project["href"]] = article_tpl.substitute(
            head=head_tpl.substitute(
                page_title=escape(f'{project["title"]} — Alessandro Diana'),
                meta_description=escape(project["meta_description"]),
                extra_head=extra_head,
                **preview_metadata(project),
            ).rstrip(),
            header=detail_header,
            title=escape(project["title"]),
            date=f'      <time class="project-date" datetime="{project["iso_date"]}">{project["date_label"]}</time>',
            lead=escape(project["lead"]),
            content=project["content"],
            next_project=next_project,
        )

    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if generated HTML is missing or stale")
    args = parser.parse_args()

    try:
        output = render_site()
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")

    stale = []
    for path, html in output.items():
        if path.is_file() and path.read_text(encoding="utf-8") == html:
            continue
        if args.check:
            stale.append(str(path.relative_to(ROOT)))
        else:
            path.write_text(html, encoding="utf-8")

    if stale:
        parser.exit(1, "Run python3 build.py to regenerate " + ", ".join(stale) + "\n")


if __name__ == "__main__":
    main()
