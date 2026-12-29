"""Extrai a tabela FPF (pypdf 6.14.2). Saída UTF-8 para revisão antes de atualizar a fonte versionada."""
import hashlib
import re
import sys
from pathlib import Path

from pypdf import PdfReader

# Logotipos conferidos visualmente na publicação 33717. Nunca inferir pelo nome do clube.
CHANNELS = {
    "1ce01a290bb5d79f279d24914c9537cc41c2bb0eef7036371d1ef54cef02d8fa": "P",
    "e69d9b131af68abbb25df8fc0268c77ea9a4321222fa3e727ed64c61dd4cdcf3": "C",
    "2c6fb20e44175de85fef2581bb3a8667d9c16a540de599a828071ca764500c85": "R",
}


def clean(text):
    return text.replace("  ", "_").replace(" ", "").replace("_", " ").strip()


def channels(page):
    form, = page["/Resources"]["/XObject"].values()
    form = form.get_object()
    objects = form["/Resources"]["/XObject"]
    result = []
    for name in re.findall(rb"(/X\d+) Do", form.get_data()):
        obj = objects[name.decode()]
        if obj["/Subtype"] == "/Image" and obj["/Width"] != obj["/Height"] and obj["/Width"] != 1800:
            result.append(CHANNELS[hashlib.sha256(obj.get_data()).hexdigest()])
    if len(result) != 24:
        raise ValueError("Revisar a coluna de transmissão.")
    return result


def extract(path):
    pdf = PdfReader(path)
    if len(pdf.pages) != 11 or "COPINHA SIL 2027" not in clean(pdf.pages[0].extract_text()):
        raise ValueError("Edição ou diagramação não reconhecida.")
    rows = []
    for index, page in enumerate(pdf.pages[2:10]):
        logos = channels(page)
        raw = [clean(s) for s in page.extract_text().splitlines()]
        free_tv = {raw[i - 4] for i, value in enumerate(raw) if value == "TV" and raw[i + 1] == "ABERTA"}
        lines = [s for s in raw if s not in ("TV", "ABERTA")]
        body = iter(lines[1:-5])
        for offset, stadium in enumerate(lines[-5:-1]):
            group = index * 4 + offset + 1
            header = next(body)
            if not header.startswith(f"GRUPO {group:02}"):
                raise ValueError(header)
            city = header[8:].strip() or next(body)
            rows.append(f"# {group}|{city}|{stadium}")
            for slot in range(6):
                number, date, _, match = [next(body) for _ in range(4)]
                home, away = match[5:].split("×")
                clubs = [team[:-2].strip() + " " + team[-2:] for team in (home, away)]
                logo = logos[offset * 6 + slot]
                if number in free_tv:
                    if logo != "R":
                        raise ValueError("Conferir indicação de TV aberta.")
                    logo = "A"
                rows.append("|".join([number, date, match[:5], *clubs, logo]))
        if next(body, None) is not None:
            raise ValueError("Linhas excedentes na tabela.")
    return "\n".join(rows)


if __name__ == "__main__":
    source = Path(sys.argv[1])
    result = extract(source)
    if any(char in result for char in ("$", chr(96), "\\")):
        raise ValueError("Caracteres não reconhecidos.")
    print("export const PDF_SHA256 = '" + hashlib.sha256(source.read_bytes()).hexdigest() + "';")
    print("export const PDF_TABLE = " + chr(96) + "\n" + result + "\n" + chr(96) + ";")
