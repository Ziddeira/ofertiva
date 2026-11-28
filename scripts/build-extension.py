"""Gera assets/ofertiva-extensao.zip a partir da pasta extension/ (rode após mudar a extensão)."""
import os
import zipfile

SRC, OUT = 'extension', 'assets/ofertiva-extensao.zip'
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(SRC):
        for name in files:
            path = os.path.join(root, name)
            z.write(path, os.path.join('ofertiva-extensao', os.path.relpath(path, SRC)))
print(OUT, os.path.getsize(OUT), 'bytes')
