#Defines how PyInstaller packages the application into a standalone executable.
# -*- mode: python ; coding: utf-8 -*-

import os

project_dir = SPECPATH

ui_dir = os.path.join(project_dir, 'Team Cafe UI')
data_dir = os.path.join(project_dir, 'data')

datas = [
    (ui_dir, 'Team Cafe UI'),
]

# Include data only if it exists in this checkout.
if os.path.isdir(data_dir):
    datas.append((data_dir, 'data'))

a = Analysis(
    ['desktop.py'],
    pathex=[os.path.join(project_dir, 'backend')],
    binaries=[],
    datas=datas,
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='Nibble',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='Nibble',
)
