#!/usr/bin/env python3
"""Development-only, reproducible allowlisted source ZIP. No repository metadata."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--format', choices=('source', 'skill'), default='source')
args = parser.parse_args()
out = Path(args.out).resolve()
entries = [ROOT / name for name in ('README.md', 'LICENSE', 'CONTRIBUTING.md', 'SECURITY.md', 'AGENTS.md')]
skill = ROOT / 'atlas-skill'
for folder in ('lib', 'scripts', 'template', 'reference', 'schema', 'examples', 'test'):
    entries.extend(p for p in (skill / folder).rglob('*') if p.is_file() and p.suffix in ('.cjs', '.cts', '.ts', '.html', '.md', '.json', '.py'))
entries.extend(skill / n for n in ('SKILL.md', 'README.md', 'AGENTS.md', 'THIRD_PARTY.md', 'ACCEPTANCE.md'))
if args.format == 'skill':
    entries = [p for p in entries if p.is_relative_to(skill) and 'test' not in p.relative_to(skill).parts and p.name != 'AGENTS.md' and p.name != 'pack.py']
    entries.append(ROOT / 'LICENSE')
if out in entries:
    raise SystemExit('输出不能覆盖源码')
out.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(out, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for p in sorted(entries):
        if p.is_symlink() or any(x in ('.git', 'node_modules', '__pycache__', '.env') for x in p.parts):
            raise SystemExit('不允许的交付文件')
        relative = (p.relative_to(skill).as_posix() if p.is_relative_to(skill) else p.name) if args.format == 'skill' else p.relative_to(ROOT).as_posix()
        info = ZipInfo('atlas/' + relative, (2026, 1, 1, 0, 0, 0))
        info.compress_type = ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        archive.writestr(info, p.read_bytes())
print(f'已打包 {len(entries)} 个文件：{out}')
