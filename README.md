# Job Search Agent

**An LLM-powered job search assistant that finds, filters and ranks job offers against your profile — and never applies without your approval.**

[![tests](https://github.com/matii1942/job-search-agent/actions/workflows/tests.yml/badge.svg)](https://github.com/matii1942/job-search-agent/actions/workflows/tests.yml)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![LLM](https://img.shields.io/badge/LLM-Claude-orange)
![License](https://img.shields.io/badge/license-MIT-green)

🇪🇸 [Leer en castellano](README.es.md)

---

## The problem

Job hunting means checking a dozen sites every day, reading hundreds of postings that don't fit, and missing the ones that do. In public healthcare it's worse: hospital hiring calls in Buenos Aires open for **2–3 days**, are published on scattered government pages, and require **in-person** registration. If you don't check every day, you miss them.

## What it does

Every day, on a schedule, each agent:

1. **Collects** offers from public job APIs, RSS feeds, government pages and your job-alert emails.
2. **Filters them for free** with deterministic rules (location, residency, seniority, stack, required degree, closed deadlines).
3. **Scores the rest with an LLM** (Claude) against your profile: a 0–100 score, reasons, missing requirements and red flags.
4. **Builds an HTML report**, ranked, with deadlines highlighted (⏰ *closes in 2 days*) and how to apply.
5. **Helps you apply**: writes a tailored cover letter and, for offers that accept email, sends it with your CV attached — **only after you confirm with `s`**.

It ships with two agents that share the same core:

| | **Software** (`programacion/`) | **Nursing** (`enfermeria/`) |
|---|---|---|
| Sources | Greenhouse, Lever, Ashby (public APIs), GetOnBoard, We Work Remotely, RemoteOK, email alerts | Buenos Aires City hospital hiring calls (37 pages, monitored daily), Province page, email alerts |
| Free filters | Location / residency / US-only, seniority, off-profile stack, sales roles | Not nursing, assistant roles, degree required (*Licenciatura excluyente*), outside AMBA, **registration already closed** |
| LLM scoring focus | Stack fit, seniority, remote policy, salary floor, market | Clinical area (ICU), commute zone, contract type, deadline |

**Email alerts supported:** LinkedIn, Indeed, Bumeran, ZonaJobs, Computrabajo, Torre.

## Design decisions

- **Human in the loop.** The agent recommends; you decide. Nothing is sent without explicit confirmation. Mass auto-applying hurts candidates and annoys recruiters.
- **Respect each site's terms.** No scraping of LinkedIn or logged-in pages. Sites without a public API are read through the job-alert emails *you* subscribed to (read-only IMAP).
- **Rules before tokens.** Cheap regex filters discard most offers before any LLM call. In one real run: **2,087 offers → 166 after rules → 26 recommended**. A run with no new offers costs nothing.
- **Recruiter caps.** Staffing agencies are detected (curated list + keywords + LLM flag). The report shows at most N offers per agency/company in a 30-day window, so you don't spray the same recruiter.
- **Repost detection.** Fuzzy matching on company + normalized title warns you if you already applied to the same role.
- **Profile-driven prompts.** All personal criteria live in `perfil.json`; the code has no personal data. Swap the profile and it works for someone else.
- **Fail-safe LLM usage.** Structured JSON output, handling of reasoning blocks, a per-run cap (`--max-llm`) and an early stop if the first calls fail.
- **Your data stays local.** Profile, CVs, database, letters and keys never leave your machine and are git-ignored.

## Architecture

```mermaid
flowchart LR
    subgraph Sources
      A[Public job APIs<br/>Greenhouse · Lever · Ashby]
      B[RSS / JSON<br/>WWR · RemoteOK · GetOnBoard]
      C[Gov. hospital pages<br/>GCBA hiring calls]
      D[Gmail job alerts<br/>LinkedIn · Indeed · Bumeran…]
    end
    A & B & C & D --> E[Normalize + dedupe]
    E --> F{Rule-based<br/>pre-filter}
    F -- discarded --> DB[(SQLite)]
    F -- candidates --> G[LLM scoring<br/>Claude + profile]
    G --> DB
    DB --> H[HTML report<br/>caps · deadlines · repost warnings]
    H --> I[You choose]
    I --> J[Cover letter<br/>email with CV · confirm 's']
```

| File | Role |
|---|---|
| `agente.py` | CLI, sources, pre-filter, LLM scoring, SQLite, HTML report, application tracking |
| `alertas_mail.py` | Reads job-alert emails over IMAP and extracts offers (per-portal link patterns) |
| `postular_mail.py` | Cover letter generation and SMTP sending with confirmation |
| `concursos.py` | *(nursing)* Crawls the City's hospital pages, groups each hiring call, extracts deadlines, resolution number and PDFs |
| `perfil.example.json` | Example profile — copy to `perfil.json` |
| `empresas.json` / `consultoras.json` | Sources, and staffing agencies + caps |

## Quick start

```bash
git clone https://github.com/matii1942/job-search-agent.git
cd job-search-agent
pip install -r requirements.txt

cd programacion                     # or: cd enfermeria
cp perfil.example.json perfil.json  # then edit it with your data
python agente.py --sin-llm          # free dry run: search + rules only
```

To enable LLM scoring, set an [Anthropic API key](https://console.anthropic.com):

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # Windows: setx ANTHROPIC_API_KEY sk-ant-...
python agente.py                          # full run → opens reporte.html
```

To read job alerts and send applications by email, create a Gmail **app password** (2-Step Verification required) and set `GMAIL_USER` and `GMAIL_APP_PASSWORD`.

## Commands

| Command | What it does |
|---|---|
| `python agente.py` | Daily run: search, filter, score new offers, update the report |
| `--sin-llm` | Search and filter only (free) |
| `--debug-mail` | Show per-source details (emails read, pages crawled) |
| `--max-llm 150` | Score up to N offers in this run (default 40) |
| `--repuntuar` | Re-apply rules and re-score everything after changing your profile |
| `--carta 12` | Write a cover letter for offer #12 (saved in `cartas/`) |
| `--mail` | List recommended offers that accept email applications |
| `--enviar 12` | Write the letter and email it with your CV — asks for confirmation |
| `--postule 12 15` / `--ya-postule "Acme"` | Mark offers as applied |
| `--registrar "Acme" "React Dev"` | Log an application made outside the agent |
| `--postulaciones` | List your applications |

## Scheduling (Windows)

`scripts/correr-agentes.bat` runs both agents and opens both reports. A second, backup task runs it in the afternoon only if the morning run didn't happen:

```bat
schtasks /create /tn "Job agents 9am"  /tr "C:\path\to\job-search-agent\scripts\correr-agentes.bat" /sc daily /st 09:00
schtasks /create /tn "Job agents 3pm"  /tr "C:\path\to\job-search-agent\scripts\correr-agentes.bat si-no-corrio" /sc daily /st 15:00
```

## Tests

```bash
pip install -r requirements-dev.txt
cd programacion && python -m pytest -q
cd ../enfermeria && python -m pytest -q
```

Tests run offline (no network, no API key): the LLM, IMAP and HTTP are mocked with fixtures that mirror the real pages and emails. CI runs them on every push.

## Limitations

- Tuned for job seekers based in **Argentina** (residency rules, AMBA zones, Spanish/English postings). Adapting to another country means editing the profile and a few regexes.
- Email-alert offers come with partial descriptions (title, company, location); the score flags them so you open the full posting.
- Government pages change format occasionally; `--debug-mail` shows per-page counts so a parsing break is easy to spot.
- The Province of Buenos Aires page is often slow and may time out; the run continues with the other sources.
- The LLM can be wrong. Treat scores as a ranking aid, not a verdict.

## Roadmap

- Desktop app (React + TypeScript UI, packaged with Tauri): upload your CV, pick a field, paste your key.
- Automatic profile generation from the CV.
- More public-sector sources (municipal hospitals, Province of Buenos Aires).

## About

Built by **Matías Ariel Acosta** — Full Stack Developer (TypeScript · React · Node · Python) and former ICU nurse — to run my own job search in both fields. Developed with AI pair-programming (Claude); design decisions, testing and real-world tuning are mine.

[LinkedIn](https://linkedin.com/in/matias-ariel-acosta) · [Portfolio](https://portafolio-stnm.onrender.com) · [GitHub](https://github.com/matii1942)

MIT License.
