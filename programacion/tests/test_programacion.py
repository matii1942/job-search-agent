"""Tests del agente de programacion: sin red y sin API key (el LLM se simula)."""
import json
import types
from email.message import EmailMessage

import agente as A
import alertas_mail as M
import postular_mail as P

STACK = "React TypeScript Node.js PostgreSQL Docker AWS."


def of(titulo, ubicacion="Remote", desc=STACK, remoto=True, fuente="greenhouse"):
    return A.oferta(fuente, "acme", 1, titulo, ubicacion, "https://x", desc, remoto=remoto)


# ---------------- prefiltro
def test_pasa_oferta_remota_con_stack():
    assert A.prefiltro(of("Full Stack Developer", "Remote, LATAM"))[0]


def test_descarta_ubicacion_fuera_de_zona():
    ok, motivo = A.prefiltro(of("Software Engineer", "Remote, Canada"))
    assert not ok and "ubicacion" in motivo


def test_descarta_residencia_en_otro_pais():
    assert not A.prefiltro(of("Full Stack Developer", desc=STACK + " Requisito: residir en Chile."))[0]
    assert not A.prefiltro(of("Full Stack Developer", desc=STACK + " Candidates must be based in the US."))[0]


def test_no_descarta_si_tambien_acepta_argentina():
    assert A.prefiltro(of("Full Stack Developer", desc=STACK + " Residir en Chile o Argentina."))[0]


def test_descarta_solo_eeuu():
    assert not A.prefiltro(of("Software Engineer", desc=STACK + " You must be eligible to work in the United States."))[0]
    assert A.prefiltro(of("Software Engineer", desc=STACK + " Company based in the US, hiring globally."))[0]


def test_senior_pasa_pero_lead_y_ventas_no():
    assert A.prefiltro(of("Senior Full Stack Engineer"))[0]
    assert not A.prefiltro(of("Staff Engineer"))[0]
    assert not A.prefiltro(of("Sales Engineer"))[0]


def test_stack_fuera_del_perfil():
    assert not A.prefiltro(of("Software Engineer, iOS"))[0]
    assert not A.prefiltro(of("Full-Stack C#/.NET + React"))[0]


def test_alerta_por_mail_pasa_sin_descripcion_completa():
    assert A.prefiltro(of("Full Stack Developer", desc="", fuente="mail-linkedin"))[0]


# ---------------- consultoras
def test_detecta_consultoras():
    assert A.es_intermediario("BC Tecnología")
    assert A.es_intermediario("Acme Talent Solutions")
    assert A.es_intermediario("Empresa X", {"es_intermediario": True})
    assert not A.es_intermediario("GitLab")


# ---------------- alertas por mail
def _mail(remitente, html):
    m = EmailMessage()
    m["From"], m["Subject"] = remitente, "alerta"
    m.set_content("x")
    m.add_alternative(html, subtype="html")
    return m


def test_lee_alerta_de_linkedin_y_deduplica():
    html = """<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?t=1">Full Stack Developer</a></td></tr>
    <tr><td>Acme</td></tr><tr><td>Buenos Aires (En remoto)</td></tr>
    <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?t=2"><img src="x.png"></a></td></tr></table>"""
    ofs = M.ofertas_de_mail(_mail("LinkedIn <jobalerts-noreply@linkedin.com>", html), A.oferta)
    assert len(ofs) == 1
    assert ofs[0]["url"] == "https://www.linkedin.com/jobs/view/4123456789"
    assert ofs[0]["empresa"] == "Acme"


def test_lee_alertas_de_indeed_y_torre():
    indeed = '<a href="https://ar.indeed.com/rc/clk?jk=0a1b2c3d4e5f6789&from=ja">React Dev</a>'
    torre = '<a href="https://torre.ai/post/JWOqkPGd-javascript-developer?utm=1">JavaScript Developer</a>'
    assert M.ofertas_de_mail(_mail("Indeed <alert@indeed.com>", indeed), A.oferta)[0]["url"].endswith("jk=0a1b2c3d4e5f6789")
    assert M.ofertas_de_mail(_mail("Torre <n@torre.ai>", torre), A.oferta)[0]["url"] == "https://torre.ai/post/JWOqkPGd"


def test_mails_de_contacto_descarta_falsos():
    texto = "Envia tu CV a seleccion@empresa.com o a info@empresa.com. logo@2x.png noreply@empresa.com"
    assert P.mails_de_contacto(texto) == ["seleccion@empresa.com", "info@empresa.com"]


# ---------------- puntaje (LLM simulado)
def test_puntuar_ignora_bloques_de_razonamiento():
    B = types.SimpleNamespace

    class Cliente:
        class messages:
            @staticmethod
            def create(**kw):
                return B(stop_reason="end_turn", content=[
                    B(type="thinking", thinking="..."),
                    B(type="text", text='{"puntaje": 77, "motivos": []}')])

    assert A.puntuar(Cliente(), of("Full Stack Developer"))["puntaje"] == 77


# ---------------- postulaciones y reposteos
def test_aviso_de_postulacion_repetida(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "DB", tmp_path / "ofertas.db")
    con = A.db()
    con.execute("INSERT INTO ofertas (id, empresa, titulo, visto_en) VALUES ('1', 'HedgeApple', "
                "'Back-end Developer (Python/Django)', '2026-12-13')")
    con.commit()
    A.marcar_postuladas(con, [1])
    previas = A.postulaciones_previas(con, "HedgeApple", "Back-end Developer Python Django - Remote")
    assert previas and previas[0][0].startswith("Back-end Developer")
    assert not A.postulaciones_previas(con, "Otra", "Back-end Developer (Python/Django)")
