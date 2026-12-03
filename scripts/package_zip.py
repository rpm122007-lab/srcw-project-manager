"""
Creates a clean GitHub-ready ZIP archive of the complete project folder at:
  C:\\Users\\seeth\\.gemini\\antigravity\\scratch\\srcw-project-portal.zip
Excludes local runtime data (local-data/, *.db, __pycache__/).
"""

import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
OUT_ZIP = BASE_DIR.parent / "srcw-project-portal.zip"
SKIP_PARTS = {"local-data", "__pycache__", ".git"}


def build_zip() -> Path:
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for item in sorted(BASE_DIR.rglob("*")):
            if not item.is_file():
                continue
            rel = item.relative_to(BASE_DIR)
            if any(part in SKIP_PARTS for part in rel.parts) or item.suffix in (".db", ".pyc"):
                continue
            zf.write(item, arcname=f"srcw-project-portal/{rel.as_posix()}")
    print(f"Created {OUT_ZIP} ({OUT_ZIP.stat().st_size} bytes)")
    return OUT_ZIP


if __name__ == "__main__":
    build_zip()
