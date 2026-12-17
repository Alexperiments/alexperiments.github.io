"""Render project pages and homepage cards for the static site."""

import argparse
from datetime import date
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
from string import Template
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
CARD_START = "          <!-- BEGIN GENERATED PROJECT CARDS -->\n"
CARD_END = "          <!-- END GENERATED PROJECT CARDS -->\n"
MONTHS = "January February March April May June July August September October November December".split()


def read_template(name):
    return Template((ROOT / "templates" / name).read_text(encoding="utf-8"))


def local_asset(folder, source):
    path = urlsplit(source)
    if path.scheme or path.netloc or path.path.startswith("/"):
        raise ValueError(f"asset must use a relative path: {source}")
    asset = (folder / path.path).resolve()
    if not asset.is_relative_to(ROOT) or not asset.is_file():
        raise ValueError(f"asset is missing from the site: {source}")
    return asset


def render_project(folder, page_template, card_template, stylesheet_version):
    metadata = json.loads((folder / "project.json").read_text(encoding="utf-8"))
    content = (folder / "article.html").read_text(encoding="utf-8").strip()
    if not content or not metadata["title"].strip() or not metadata["description"].strip():
        raise ValueError("title, description, and article content are required")

    cover = metadata["cover"]
    cover_asset = local_asset(folder, cover["src"])
    if any(type(cover[axis]) is not int or cover[axis] < 1 for axis in ("width", "height")):
        raise ValueError("cover width and height must be positive integers")
    fields = {
        "title": escape(metadata["title"]),
        "cover_width": cover["width"],
        "cover_height": cover["height"],
        "cover_alt": escape(cover["alt"]),
    }

    date_markup = ""
    if published := metadata.get("date"):
        day = date.fromisoformat(published)
        label = f"{day.day} {MONTHS[day.month - 1]} {day.year}"
        date_markup = f'        <p><time datetime="{day.isoformat()}">{label}</time></p>\n'

    caption_markup = ""
    if caption := cover.get("caption"):
        caption_markup = f"        <figcaption>{caption}</figcaption>\n"

    module_markup = ""
    if module := metadata.get("module"):
        local_asset(folder, module)
        module_markup = f'  <script type="module" src="{escape(module)}"></script>\n'

    page = page_template.substitute(
        fields,
        description=escape(metadata["description"]),
        stylesheet_version=stylesheet_version,
        module=module_markup,
        date=date_markup,
        caption=caption_markup,
        cover_src=escape(cover["src"]),
        content=content,
    )
    card = card_template.substitute(
        fields,
        slug=folder.name,
        cover_src=escape("./" + cover_asset.relative_to(ROOT).as_posix()),
        description=escape(metadata.get("card_description", metadata["description"])),
    )
    return page, card


def render_site():
    stylesheet_version = sha256((ROOT / "assets/site.css").read_bytes()).hexdigest()[:12]
    page_template = read_template("project.html")
    card_template = read_template("project-card.html")
    output, cards = {}, []
    for folder in sorted((ROOT / "projects").iterdir()):
        if not folder.is_dir() or folder.name.startswith("."):
            continue
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", folder.name):
            raise ValueError(f"{folder.name}: use a lowercase URL slug")
        try:
            page, card = render_project(folder, page_template, card_template, stylesheet_version)
        except (OSError, KeyError, TypeError, ValueError) as error:
            raise ValueError(f"{folder.name}: {error}") from error
        output[folder / "index.html"] = page
        cards.append(card)

    homepage = ROOT / "index.html"
    html = homepage.read_text(encoding="utf-8")
    if html.count(CARD_START) != 1 or html.count(CARD_END) != 1:
        raise ValueError("the homepage needs one pair of project card markers")
    before, _, generated = html.partition(CARD_START)
    _, end, after = generated.partition(CARD_END)
    if not end:
        raise ValueError("the homepage project card markers are out of order")
    output[homepage] = before + CARD_START + "".join(cards) + CARD_END + after
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if generated HTML is missing or stale")
    args = parser.parse_args()
    try:
        output = render_site()
    except (OSError, ValueError) as error:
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
        parser.exit(1, "Run python3 build_projects.py to regenerate " + ", ".join(stale) + "\n")


if __name__ == "__main__":
    main()
