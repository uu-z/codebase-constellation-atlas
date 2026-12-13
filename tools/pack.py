#!/usr/bin/env python3
"""Development-only, reproducible ZIP of the skill folder for hosts without the skills installer."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'atlas'
parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
out = Path(parser.parse_args().out).resolve()
entries = sorted(p for p in SKILL.rglob('*') if p.is_file())
if out in entries:
    raise SystemExit('output must not overwrite a source file')
out.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(out, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for p in entries:
        if p.is_symlink() or p.suffix not in ('.cjs', '.cts', '.html', '.md', '.json', '') or any(x in ('.git', 'node_modules', '__pycache__', '.env') for x in p.parts):
            raise SystemExit(f'file not allowed in a release: {p.relative_to(ROOT)}')
        info = ZipInfo('atlas/' + p.relative_to(SKILL).as_posix(), (2026, 1, 1, 0, 0, 0))
        info.compress_type = ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        archive.writestr(info, p.read_bytes())
print(f'packed {len(entries)} files: {out}')
