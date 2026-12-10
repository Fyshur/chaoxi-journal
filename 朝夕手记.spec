# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
import json

root = Path(SPECPATH)
product = json.loads((root / 'product.json').read_text(encoding='utf-8'))
analysis = Analysis(
    [str(root / "journal.py")],
    pathex=[str(root)],
    binaries=[],
    datas=[(str(root / "web"), "web"), (str(root / "product.json"), ".")],
    hiddenimports=["pystray._win32", "qrcode.image.pil"],
    excludes=["tkinter", "_tkinter", "PyQt5", "PyQt6", "PySide6", "gi", "Xlib", "AppKit", "Quartz"],
    noarchive=False,
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz,
    analysis.scripts,
    analysis.binaries,
    analysis.datas,
    [],
    name=product["name"],
    debug=False,
    strip=False,
    upx=False,
    console=False,
    icon=str(root / "web/assets/app.ico"),
    version=str(root / "version_info.txt"),
)
