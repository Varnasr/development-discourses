"""Every page opens with the ImpactMojo bar, and every copied file is there.

A page without the bar, or one naming a file that did not come across, renders
without an error.
"""
import glob
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ["index.html", "resource.html"] + sorted(
    os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "resource", "*.html")))


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


def test_every_page_opens_with_the_bar():
    assert len(PAGES) > 2
    for name in PAGES:
        html = read(name)
        assert re.search(r'<div class="im-bar-slot" data-im-bar data-theme-key="imx_theme"', html), name
        assert "imx_theme" in html.split("</head>")[0], name


def test_every_script_stylesheet_and_icon_a_page_names_is_there():
    seen = set()
    for name in PAGES:
        for tag in re.findall(r"<(?:script|link)\b[^>]*>", read(name)):
            for ref in re.findall(r'(?:src|href)="(?!https?:|data:)([^"?#]+)', tag):
                base = ROOT if ref.startswith("/") else os.path.join(ROOT, os.path.dirname(name))
                seen.add(os.path.normpath(os.path.join(base, ref.lstrip("/"))))
    missing = sorted(os.path.relpath(p, ROOT) for p in seen if not os.path.exists(p))
    assert not missing
    names = {os.path.relpath(p, ROOT) for p in seen}
    assert {"site-chrome/site-chrome.js", "site-chrome/site-chrome.css", "site-chrome/favicon.png"} <= names


def test_every_font_and_cached_file_is_there():
    for sheet in ("site-chrome/site-chrome.css", "css/style.css"):
        for ref in re.findall(r"""url\(['"]?(?!data:|https?:)([^'")]+)""", read(sheet)):
            assert os.path.isfile(os.path.normpath(os.path.join(ROOT, os.path.dirname(sheet), ref))), ref
    shell = re.search(r"\[(.*?)\]", read("service-worker.js"), re.S)[1]
    files = [f for f in re.findall(r"""['"]\.?/?([^'"]+\.\w+)['"]""", shell) if "://" not in f]
    assert files
    for f in files:
        assert os.path.isfile(os.path.join(ROOT, f)), f
