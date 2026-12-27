"""从仓库根目录运行 python3 scripts/release.py。只生成本地文件，不联网或发布。"""
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
PREFIX = 'learning-assistant/'
manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
version = manifest['version']
if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
    raise ValueError('版本号格式错误')
stem = 'learning-assistant-v' + version

# 安装包仅含运行所需文件。避免把个人配置、日志或临时工作文件打包。
runtime = {
    'manifest.json', manifest['background']['service_worker'],
    'background/coordinator.js', 'background/records.js',
    manifest['action']['default_popup'], manifest['options_ui']['page'],
    'popup/popup.css', 'popup/popup.js', 'icons/icon-64.png',
    *manifest['icons'].values(), *manifest['action']['default_icon'].values()
}
for script in manifest['content_scripts']:
    runtime.update(script['js'])
source = runtime | {
    'README.md', 'PRIVACY.md', 'CHANGELOG.md', 'RELEASE.md', 'TESTING.md',
    '.github/workflows/check.yml', '.gitignore', 'scripts/release.py',
    'docs/records-preview.html', 'docs/v0.8.0.md',
    'docs/guide.md', 'docs/development.md',
    'docs/images/plan-and-records.png', 'docs/images/video-and-reading.png',
    'tests/browser.mjs', 'tests/webkit.swift', 'tests/sample.webm',
    'tests/records-ui.js', 'tests/popup-ui.js'
}
source.update(p.relative_to(ROOT).as_posix() for p in (ROOT / 'tests').glob('*.test.mjs'))
for directory in ('background', 'content', 'icons', 'popup', 'utils', 'ui'):
    for path in (ROOT / directory).rglob('*'):
        if path.suffix in {'.js', '.css', '.html', '.png'} and path.relative_to(ROOT).as_posix() not in runtime:
            raise ValueError('请核对运行文件清单 ' + path.name)


def make_archive(suffix, names):
    path = DIST / (stem + suffix + '.zip')
    with ZipFile(path, 'w') as archive:
        for name in sorted(names):
            file = ROOT / name
            if not file.is_file() or file.is_symlink() or ROOT not in file.resolve().parents or '..' in Path(name).parts or Path(name).is_absolute():
                raise ValueError('文件不存在或路径不安全 ' + name)
            info = ZipInfo(PREFIX + name, (2026, 12, 27, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, file.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(path) as archive:
        if archive.testzip() or archive.namelist() != [PREFIX + n for n in sorted(names)]:
            raise ValueError('压缩包目录校验失败')
        for name in names:
            if archive.read(PREFIX + name) != (ROOT / name).read_bytes():
                raise ValueError('文件不一致 ' + name)
    print(path.name, len(names), '个文件校验通过')
    return hashlib.sha256(path.read_bytes()).hexdigest() + '  ' + path.name + '\n'


if __name__ == '__main__':
    DIST.mkdir(exist_ok=True)
    sums = make_archive('-install', runtime) + make_archive('', source)
    (DIST / (stem + '-SHA256SUMS.txt')).write_bytes(sums.encode('ascii'))
