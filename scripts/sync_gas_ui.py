"""
Synchronizes `web/index.html`, `web/styles.css`, and `web/app.js` into
Google Apps Script HtmlService partials:
  - gas/Index.html
  - gas/Styles.html
  - gas/AppJs.html
"""

from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
WEB = BASE / "web"
GAS = BASE / "gas"


def sync() -> None:
    html = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "styles.css").read_text(encoding="utf-8")
    js = (WEB / "app.js").read_text(encoding="utf-8")

    gas_html = html.replace(
        '<link rel="stylesheet" href="styles.css" />',
        "<?!= include('Styles'); ?>",
    ).replace(
        '<script src="app.js"></script>',
        "<?!= include('AppJs'); ?>",
    )

    (GAS / "Index.html").write_text(gas_html, encoding="utf-8")
    (GAS / "Styles.html").write_text(f"<style>\n{css}\n</style>\n", encoding="utf-8")
    (GAS / "AppJs.html").write_text(f"<script>\n{js}\n</script>\n", encoding="utf-8")
    print("Synced web/* -> gas/{Index.html, Styles.html, AppJs.html}")


if __name__ == "__main__":
    sync()
