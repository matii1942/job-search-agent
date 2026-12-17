# Agente de búsqueda de empleo

**[⬇️ Descargar para Windows](https://github.com/matii1942/job-search-agent/releases/latest)**

![Job Search Agent: ofertas recomendadas](docs/capturas/ofertas.png)

**Un asistente de búsqueda de empleo con IA que encuentra, filtra y ordena ofertas según tu perfil, y nunca se postula sin tu aprobación.**

🇬🇧 [Read in English](README.md)

---

## El problema

Buscar trabajo implica revisar una docena de sitios todos los días, leer cientos de avisos que no encajan y perderse los que sí. En salud pública es peor: los concursos de los hospitales de la Ciudad de Buenos Aires abren la inscripción **2 o 3 días**, se publican en páginas dispersas y la inscripción es **presencial**. Si no los revisás todos los días, te los perdés.

## Qué hace

Todos los días, de forma programada, cada agente:

1. **Junta ofertas** de APIs públicas de empleo, feeds RSS, páginas del gobierno y tus mails de alertas.
2. **Filtra gratis** con reglas fijas: ubicación, residencia, seniority, stack, título requerido y fechas de cierre vencidas.
3. **Puntúa el resto con un LLM** (Claude, Gemini, Groq u OpenRouter) contra tu perfil: puntaje de 0 a 100, motivos, requisitos que faltan y alertas.
4. **Arma un reporte HTML** ordenado, con las fechas de cierre resaltadas (⏰ *cierra en 2 días*) y cómo postularse.
5. **Te ayuda a postularte**: escribe una carta personalizada y, si la oferta acepta mail, la manda con tu CV adjunto, **solo después de que confirmes con `s`**.

Incluye dos agentes que comparten el mismo núcleo:

| | **Programación** (`programacion/`) | **Enfermería** (`enfermeria/`) |
|---|---|---|
| Fuentes | Greenhouse, Lever, Ashby (APIs públicas), GetOnBoard, We Work Remotely, RemoteOK, alertas por mail | Concursos de los hospitales de la Ciudad (37 páginas revisadas a diario), página de la Provincia, alertas por mail |
| Filtros gratuitos | Ubicación / residencia / solo EE. UU., seniority, stack fuera del perfil, ventas | No es de enfermería, auxiliar o ayudante, Licenciatura excluyente, fuera de AMBA, **inscripción cerrada** |
| Puntaje con LLM | Encaje de stack, seniority, modalidad remota, salario mínimo, mercado | Área clínica (UTI), zona, tipo de contrato, fecha de cierre |

**Alertas por mail soportadas:** LinkedIn, Indeed, Bumeran, ZonaJobs, Computrabajo y Torre.

## Decisiones de diseño

- **La persona decide.** El agente recomienda y vos elegís. No se envía nada sin confirmación explícita. Las postulaciones masivas automáticas perjudican al candidato y molestan a los reclutadores.
- **Respeto por los términos de cada sitio.** No hay scraping de LinkedIn ni de páginas que requieren login. Los sitios sin API pública se leen a través de las alertas por mail a las que vos te suscribiste (IMAP en modo lectura).
- **Reglas antes que tokens.** Los filtros gratuitos descartan la mayoría de las ofertas antes de llamar al LLM. En una corrida real: **2.087 ofertas → 166 después de las reglas → 26 recomendadas**. Una corrida sin ofertas nuevas no cuesta nada.
- **Tope por consultora.** Detecta consultoras de selección (lista + palabras clave + marca del LLM) y muestra como máximo N ofertas por consultora o empresa cada 30 días, para no saturar al mismo reclutador.
- **Detección de reposteos.** Compara empresa y título normalizado, y te avisa si ya te postulaste al mismo puesto.
- **Prompts guiados por el perfil.** Todos los criterios personales están en `perfil.json`, y el código no tiene datos personales. Cambiando el perfil, le sirve a otra persona.
- **Uso seguro del LLM.** Salida en JSON estructurado, manejo de bloques de razonamiento, tope por corrida (`--max-llm`) y corte automático si fallan las primeras llamadas.
- **Tus datos quedan en tu compu.** El perfil, los CV, la base, las cartas y las claves nunca salen de tu máquina y están en `.gitignore`.

## App de escritorio (`app/`)

| Postulaciones | Descartadas |
|---|---|
| ![Postulaciones](docs/capturas/postulaciones.png) | ![Descartadas](docs/capturas/descartadas.png) |

Una app para Windows con ventana propia, hecha con **Electron + React (JavaScript)** y un motor en **Node.js** que hace lo mismo que los agentes de Python. Está pensada para que la pueda usar cualquier persona, sin terminal:

- **Configuración guiada:** cargás tu CV (PDF), la IA lo lee y sugiere puestos, y arma tu perfil.
- **4 proveedores de IA a elección:** Claude, o Gemini, Groq y OpenRouter, que tienen planes gratis. Cada uno tiene su guía paso a paso.
- **Ofertas:** lista con puntaje y detalle (por qué te conviene, qué te falta, cómo postularse, fecha de cierre), carta editable y envío por Gmail **solo después de confirmar**.
- **Postulaciones:** estado de cada una (enviada, sin respuesta, respondieron, entrevista), aviso de seguimiento a los 7 días y mensaje de seguimiento escrito por la IA.
- **14 carreras:** programación, salud (enfermería, medicina, técnicos radiólogos, kinesiología y más), análisis de datos y de sistemas, criminalística (con concursos del Ministerio Público), marketing, RR. HH., contabilidad, ventas, administración, diseño, logística, docencia, o la que escribas.
- **Interfaz en castellano e inglés.**
- **Ajustes:** varias búsquedas a la vez, búsqueda automática con el Programador de tareas de Windows (con horario de respaldo), tope por consultora y puntaje mínimo.
- **Claves cifradas** con el almacén de credenciales de Windows (DPAPI, vía `safeStorage` de Electron). Los datos quedan en `%APPDATA%\Job Search Agent`.
- **Importa tu historial** de los agentes de Python (perfil, base de ofertas, CVs y cartas).

```bash
cd app
npm install
npm test        # 48 tests del motor, sin internet ni API key
npm start       # compila la interfaz y abre la app
npm run dist    # instalador de Windows (también lo arma GitHub Actions: workflow "instalador")
```

## Cómo empezar (agentes de línea de comandos)

```bash
git clone https://github.com/matii1942/job-search-agent.git
cd job-search-agent
pip install -r requirements.txt

cd programacion                     # o: cd enfermeria
cp perfil.example.json perfil.json  # y completalo con tus datos
python agente.py --sin-llm          # prueba gratis: solo búsqueda y reglas
```

Para puntuar con el LLM, cargá una [API key de Anthropic](https://console.anthropic.com):

```bash
setx ANTHROPIC_API_KEY sk-ant-...   # Windows (en Mac/Linux: export ANTHROPIC_API_KEY=...)
python agente.py                    # corrida completa → abre reporte.html
```

Para leer alertas y mandar postulaciones por mail, creá una **contraseña de aplicación** de Gmail (requiere verificación en 2 pasos) y cargá `GMAIL_USER` y `GMAIL_APP_PASSWORD`.

## Comandos

| Comando | Qué hace |
|---|---|
| `python agente.py` | Corrida diaria: busca, filtra, puntúa lo nuevo y actualiza el reporte |
| `--sin-llm` | Solo busca y filtra (gratis) |
| `--debug-mail` | Muestra el detalle de cada fuente (mails leídos, páginas revisadas) |
| `--max-llm 150` | Puntúa hasta N ofertas en esta corrida (por defecto, 40) |
| `--repuntuar` | Vuelve a aplicar las reglas y a puntuar todo después de cambiar el perfil |
| `--carta 12` | Escribe la carta para la oferta #12 (queda en `cartas/`) |
| `--mail` | Lista las ofertas recomendadas que aceptan postulación por mail |
| `--enviar 12` | Escribe la carta y la manda por mail con el CV, pidiendo confirmación |
| `--postule 12 15` / `--ya-postule "Acme"` | Marca ofertas como postuladas |
| `--registrar "Acme" "React Dev"` | Registra una postulación hecha por fuera del agente |
| `--postulaciones` | Lista tus postulaciones |

## Ejecución automática (Windows)

`scripts/correr-agentes.bat` corre los dos agentes y abre los dos reportes. Una segunda tarea de respaldo lo corre a la tarde solo si a la mañana no corrió:

```bat
schtasks /create /tn "Agentes 9hs"  /tr "C:\ruta\job-search-agent\scripts\correr-agentes.bat" /sc daily /st 09:00
schtasks /create /tn "Agentes 15hs" /tr "C:\ruta\job-search-agent\scripts\correr-agentes.bat si-no-corrio" /sc daily /st 15:00
```

## Tests

```bash
pip install -r requirements-dev.txt
cd programacion && python -m pytest -q
cd ../enfermeria && python -m pytest -q
```

Los tests corren sin internet y sin API key: el LLM, IMAP y HTTP se simulan con datos armados igual que las páginas y los mails reales. GitHub Actions los corre en cada push.

## Limitaciones

- Está ajustado para quien busca trabajo desde **Argentina** (reglas de residencia, zonas de AMBA, avisos en castellano e inglés). Para otro país hay que adaptar el perfil y algunas reglas.
- Las ofertas que llegan por alertas de mail traen una descripción parcial; el puntaje lo marca para que abras el aviso completo.
- Las páginas del gobierno a veces cambian de formato. `--debug-mail` muestra cuántos llamados encontró en cada página, así que se nota rápido si algo deja de leerse.
- La página de la Provincia de Buenos Aires suele ser lenta y a veces no responde; la corrida sigue con las demás fuentes.
- El LLM puede equivocarse: el puntaje sirve para ordenar, no es un veredicto.

## Próximos pasos

- Más fuentes propias por carrera (por ejemplo, actos públicos docentes y más organismos con concursos).
- Más fuentes del sector público (hospitales municipales, Provincia de Buenos Aires).

## Sobre el proyecto

Lo hice yo, **Matías Ariel Acosta** (Full Stack Developer: TypeScript, React, Node, Python; antes, enfermero en terapia intensiva), para llevar adelante mi propia búsqueda de trabajo en los dos rubros. Lo desarrollé programando junto con una IA (Claude); las decisiones de diseño, las pruebas y los ajustes con datos reales son míos.

[LinkedIn](https://linkedin.com/in/matias-ariel-acosta) · [Portfolio](https://portafolio-stnm.onrender.com) · [GitHub](https://github.com/matii1942)

Licencia MIT.
