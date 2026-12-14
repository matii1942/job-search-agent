"""Tests del agente de enfermeria: sin red y sin API key."""
import datetime as dt
from email.message import EmailMessage

import agente as A
import alertas_mail as M
import concursos as C


def of(titulo, ubicacion="CABA", desc="", fuente="indeed"):
    return A.oferta(fuente, "inst", 1, titulo, ubicacion, "https://x", desc)


def llamados(html):
    p = C._Texto()
    p.feed(html)
    return C.extraer_llamados(p.texto(), p.links, "https://buenosaires.gob.ar/node/1")


# ---------------- lectura de concursos (estructura real de las paginas del GCBA)
def test_titulo_y_subtitulo_son_un_solo_llamado():
    html = """<h2>Concurso Público y abierto para Enfermería para el Hospital General de Agudos</h2>
    <p>Llámese a Concurso Público y Abierto para la cobertura de un cargo de enfermeria</p>
    <p>PERÍODO DE INSCRIPCIÓN: 09, 10 y 11 de septiembre de 2026 (inclusive).</p>"""
    assert len(llamados(html)) == 1


def test_dos_llamados_seguidos_quedan_separados_y_comparten_fecha():
    html = """<p>Período de inscripción: 28, 29 y 30 de abril de 2026 inclusive.</p>
    <p>Llámese a concurso para dieciseis (16) vacantes de Enfermero Profesional y/o Licenciado en Enfermería, 18 horas</p>
    <p>Descargar</p>
    <p>Llámese a concurso para dieciseis (16) vacantes de Enfermero Profesional y/o Licenciado en Enfermería, 35 horas</p>"""
    ls = llamados(html)
    assert len(ls) == 2
    assert all("abril de 2026" in desc for _, _, desc, _ in ls)


def test_usa_numero_de_disposicion_como_id_y_junta_pdfs():
    html = """<p>Llamado a concurso por Disposición N° 2026-265-GCABA-HGACA</p>
    <p>Llamado a Selección para la cobertura de cuatro (4) cargos de Enfermería (Enfermera/o Profesional y/o Licenciada/o)</p>
    <p><a href="/files/DI-2026-265.pdf">Descargar</a></p>"""
    clave, _, _, pdfs = llamados(html)[0]
    assert clave == "2026-265-GCABA-HGACA"
    assert pdfs == ["https://buenosaires.gob.ar/files/DI-2026-265.pdf"]


# ---------------- fechas
def test_ultima_fecha_en_todos_los_formatos():
    assert A.ultima_fecha("Inscripción: 14 de Diciembre de 2026. Cierre: 16 de Diciembre de 2026") == dt.date(2026, 12, 16)
    assert A.ultima_fecha("PERÍODO: 15/07/2026 hasta el 17/07/2026") == dt.date(2026, 7, 17)
    assert A.ultima_fecha("28, 29 y 30 de abril de 2026 inclusive") == dt.date(2026, 4, 30)
    assert A.ultima_fecha("sin fecha") is None


def test_descarta_concurso_cerrado_y_deja_el_abierto():
    pasado = (dt.date.today() - dt.timedelta(days=10)).strftime("%d/%m/%Y")
    futuro = (dt.date.today() + dt.timedelta(days=2)).strftime("%d/%m/%Y")
    t = "Llamado para Enfermero Profesional y/o Licenciado, 3 cargos"
    assert not A.prefiltro(of(t, desc=f"Inscripción hasta {pasado}", fuente="concurso-gcaba"))[0]
    assert A.prefiltro(of(t, desc=f"Inscripción hasta {futuro}", fuente="concurso-gcaba"))[0]


# ---------------- prefiltro de enfermeria
def test_licenciatura_excluyente():
    assert not A.prefiltro(of("Licenciado/a en Enfermería - Neonatología",
                              desc="Licenciatura en Enfermería con matrícula vigente (excluyente)."))[0]
    assert A.prefiltro(of("Licenciados/as y/o Enfermeros/as Profesionales",
                          desc="Licenciatura en Enfermería excluyente o Enfermero profesional"))[0]


def test_concurso_solo_para_licenciados():
    t = "Llámese a concurso para tres (3) cargos para el puesto de Licenciado/a en Enfermería"
    assert not A.prefiltro(of(t, fuente="concurso-gcaba"))[0]
    assert A.prefiltro(of("Llamado para Enfermero o Licenciado/a en Enfermería, 3 cargos", fuente="concurso-gcaba"))[0]


def test_otros_descartes():
    assert not A.prefiltro(of("Ayudante de Enfermería"))[0]
    assert not A.prefiltro(of("Enfermero/a", ubicacion="Córdoba, Córdoba"))[0]
    assert not A.prefiltro(of("Médico clínico"))[0]
    assert A.prefiltro(of("Enfermero/a para Terapia Intensiva", ubicacion="Lomas de Zamora"))[0]


# ---------------- alertas por mail
def test_lee_alerta_de_indeed():
    m = EmailMessage()
    m["From"], m["Subject"] = "Indeed <alert@indeed.com>", "Enfermero: empleos nuevos"
    m.set_content("x")
    m.add_alternative('<a href="https://ar.indeed.com/pagead/clk?mo=r&vjk=fedcba9876543210">Enfermera - guardia</a>'
                      "<p>Clinica X</p><p>Quilmes</p>", subtype="html")
    o = M.ofertas_de_mail(m, A.oferta)[0]
    assert o["url"] == "https://ar.indeed.com/viewjob?jk=fedcba9876543210"
    assert A.prefiltro(o)[0]
