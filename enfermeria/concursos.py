"""
Monitor de concursos publicos de enfermeria.

- GCBA: recorre la pagina de la Carrera de Profesionales de Enfermeria (CAPE) de la Ciudad,
  entra a la pagina de concursos de cada hospital y arma una "oferta" por cada llamado que mencione enfermeria.
- Paginas extra (Provincia, municipios, hospitales): cualquier parrafo nuevo que mencione enfermeria.

Cada llamado tiene un id estable (numero de disposicion o hash del texto), asi que el agente
avisa solo una vez por llamado aunque la pagina siga igual durante dias.
"""
import hashlib
import re
from urllib.parse import urljoin

import requests

from alertas_mail import _Texto

HEADERS = {"User-Agent": "Mozilla/5.0 (agente personal de busqueda de empleo)"}
ENF = re.compile(r"enfermer", re.I)
LLAMADO = re.compile(r"ll[aá]m(?:ese|ado)|selecci[oó]n|concurso|convoca|cobertura|vacante|cargo", re.I)
CANTIDAD = re.compile(r"\(\s*\d+\s*\)|\bcargos?\b|\bvacantes?\b|\bpuestos?\b", re.I)
FECHA = re.compile(r"\b\d{1,2}/\d{1,2}/\d{4}\b|\b\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de|del|al)\s+\d{4}", re.I)
DISPOSICION = re.compile(r"(?:DI|Disposici[oó]n\s*N?[°º]?)\s*-?\s*(\d{4}-\d+-GCABA-[A-Z]+)", re.I)


def _pagina(url):
    for intento in range(2):
        try:
            r = requests.get(url, headers=HEADERS, timeout=60)
            r.raise_for_status()
            break
        except requests.exceptions.Timeout:
            if intento:
                raise
    p = _Texto()
    p.feed(r.text)
    return p.texto(), p.links


def _lineas_con_offset(texto):
    lineas, pos = [], 0
    for l in texto.split("\n"):
        lineas.append((l.strip(), pos))
        pos += len(l) + 1
    return [(l, p) for l, p in lineas if l]


def extraer_llamados(texto, links, base_url, exige_llamado=True):
    """Devuelve una lista de (id, titulo, descripcion, pdfs) por cada llamado que menciona enfermeria."""
    lineas = _lineas_con_offset(texto)
    crudas = [i for i, (l, _) in enumerate(lineas)
              if ENF.search(l) and (LLAMADO.search(l) or not exige_llamado) and len(l) > 25]
    # titulo + subtitulo del mismo llamado (2 lineas seguidas o casi) = un solo llamado
    marcas = []
    for i in crudas:
        previo = lineas[marcas[-1]][0] if marcas else ""
        if marcas and i - marcas[-1] <= 2 and not CANTIDAD.search(previo):
            continue   # el anterior era un titulo generico (sin cargos): este es su subtitulo
        marcas.append(i)
    salida = []
    for n, i in enumerate(marcas):
        ini = max(0, i - 10, (marcas[n - 1] + 1) if n else 0)
        fin = min(len(lineas), i + 9, marcas[n + 1] if n + 1 < len(marcas) else len(lineas))
        ventana = lineas[ini:fin]
        desc = "\n".join(l for l, _ in ventana)
        # fechas compartidas: a veces el periodo de inscripcion esta arriba o abajo de varios llamados juntos
        if not FECHA.search(desc):
            cerca = [l for l, _ in lineas[max(0, i - 15):min(len(lineas), i + 12)] if FECHA.search(l)]
            if cerca:
                desc += "\nFechas publicadas cerca de este llamado: " + " | ".join(cerca[:4])
        c0, c1 = ventana[0][1], ventana[-1][1] + len(ventana[-1][0]) + 200
        pdfs = [urljoin(base_url, h) for h, _, p in links if h and h.lower().split("?")[0].endswith(".pdf") and c0 <= p <= c1]
        m = DISPOSICION.search(desc)
        clave = m.group(1).upper() if m else hashlib.sha1(re.sub(r"\W+", "", lineas[i][0].lower()).encode()).hexdigest()[:12]
        salida.append((clave, lineas[i][0][:160], desc[:5000], list(dict.fromkeys(pdfs))[:4]))
    return salida


def concursos_gcaba(indice_url, crear_oferta, debug=False):
    texto, links = _pagina(indice_url)
    paginas = {}
    for href, ancla, pos in links:
        if href and re.search(r"/node/\d+", href):
            url = urljoin(indice_url, href)
            previo = [l.strip() for l in texto[:pos].split("\n") if l.strip() and "datos del concurso" not in l.lower()]
            paginas.setdefault(url, previo[-1][:80] if previo else "Hospital GCBA")
    if debug:
        print(f"    indice CAPE: {len(paginas)} hospitales/efectores")
    for url, nombre in paginas.items():
        try:
            t, l = _pagina(url)
        except Exception as e:
            print(f"    {nombre}: ERROR {e}")
            continue
        llamados = extraer_llamados(t, l, url)
        if debug and llamados:
            print(f"    {nombre}: {len(llamados)} llamados de enfermeria")
        for clave, titulo, desc, pdfs in llamados:
            yield crear_oferta("concurso-gcaba", nombre, clave, titulo, f"CABA - {nombre}", url,
                               desc + ("\nDocumentos: " + " ".join(pdfs) if pdfs else ""),
                               remoto=False, extra={"tipo": "concurso publico GCABA", "pdfs": pdfs})


def paginas_extra(paginas, crear_oferta, debug=False):
    for pg in paginas:
        try:
            t, l = _pagina(pg["url"])
        except Exception as e:
            print(f"    {pg['nombre']}: ERROR {e}")
            continue
        llamados = extraer_llamados(t, l, pg["url"], exige_llamado=False)
        if debug:
            print(f"    {pg['nombre']}: {len(llamados)} textos que mencionan enfermeria")
        for clave, titulo, desc, pdfs in llamados:
            yield crear_oferta("pagina", pg["nombre"], clave, titulo, pg.get("ubicacion", ""), pg["url"],
                               desc + ("\nDocumentos: " + " ".join(pdfs) if pdfs else ""),
                               remoto=False, extra={"tipo": "pagina monitoreada", "pdfs": pdfs})
