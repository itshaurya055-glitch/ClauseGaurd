# OpenClause

> **Open every clause before you sign.**

OpenClause helps tenants review Indian residential rental agreements before signing. Upload a text PDF (up to 3 MB) or paste clause text to flag potentially risky clauses across six core tenancy categories, spot key topics not found in the text read, ask grounded questions about your clauses, and export a PDF report or polite negotiation email draft.

> **Disclaimer:** OpenClause provides **information only — not legal advice**. AI-generated explanations refer to **unverified draft references** and may contain errors. Always verify wording and applicable state tenancy law before signing.

---

## Features

- **Clause-by-clause risk review:** Fine-tuned quantized DistilBERT (`model.onnx`, ~64 MB) paired with deterministic keyword safety checks across **Deposit**, **Lock-in**, **Notice period**, **Rent increase**, **Maintenance**, and **Termination** (plus `Other`).
- **Conservative confidence guard:** Any clause with confidence below `0.95` or a disagreement between the model (`check`) and keyword rules (`high`) is escalated to **Needs review**.
- **Critic-verified explanations (optional LLM):** LangGraph pipeline (`explain` → `critic` with 1 retry → fixed-tip fallback) bounded by a request-wide monotonic deadline so requests stay well within the Lambda timeout.
- **Sample agreement demo (no login, no LLM):** `POST /demo` runs the real local classifier on 24 fixed clauses from a sample rental agreement without requiring sign-in or calling an external LLM.
- **Topic coverage check:** Highlights important tenancy topics (*deposit amount*, *refund timeline*, *notice period*, *lock-in*, *rent increase*, *repairs*, *termination*) that were **not found in the text we read**.
- **Ask your agreement (logged-in users):** LangGraph Q&A agent (`retrieve` → `answer` → `validate`) that answers strictly from the uploaded clauses, verifies every cited clause number server-side, skips the LLM when nothing matches, enforces per-user rate limits, and treats document text and questions strictly as untrusted data.
- **Additional heuristic rule checks:** Separate keyword checks for **late fees**, **owner entry**, and **guest restrictions**, explicitly labeled as **not model-tested**.
- **Reports & negotiation draft:** Client-side multi-page **PDF report export** (`jspdf`), pagination (10 clauses/page, high-risk first), and an editable **negotiation email draft** with Copy and `mailto:` support.
- **Authentication & support:** AWS Cognito accounts with `HttpOnly; Secure; SameSite=Lax` session cookies, plus an authenticated AWS SES support form whose recipient address stays strictly server-side.

---

## Architecture

```text
Browser (React 19 + Tailwind CSS v4 + jsPDF, single-file Vite bundle)
   │
   ▼  HTTPS (Payload v2.0, single origin)
AWS Lambda Function URL (Python 3.12 container, 2048 MB RAM, 90s timeout)
   ├── GET /          → compiled dist/index.html
   ├── POST /auth/*   → src/auth.py (AWS Cognito proxy, HttpOnly cookies)
   ├── POST /demo     → 24 fixed sample clauses (no auth, no LLM)
   ├── POST /         → PDF/text parse → ONNX v2 + rules + coverage + extra rules → optional LangGraph explainer
   ├── POST /ask      → src/qa_agent.py (LangGraph grounded Q&A, auth + rate-limited)
   └── POST /support  → src/support.py (AWS SES, auth + rate-limited)
```

---

## Model Overview & Benchmarks

The active classifier in `model/` is a dynamically quantized **`distilbert-base-uncased`** fine-tuned on 975 balanced synthetic clauses (13 classes, 75 rows each; `train=828`, `val=147`; best epoch 8 val macro F1 `0.8783`). It runs locally on CPU via `onnxruntime` and `tokenizers` — no PyTorch in the production image.

| Evaluation Set | System | Coverage | Kept Accuracy | Macro F1 | Key Safety Metric |
|----------------|--------|----------|---------------|----------|-------------------|
| Holdout v2 (147 rows, 69 high) | Rules only | 100.0% | 43.5% | 0.418 | 43/69 missed high-risk |
| Holdout v2 (147 rows, 69 high) | **v2 + hybrid (`thr=0.95`)** | **70.7%** | **93.3%** | **0.931** | **1/69 missed high-risk** |
| Real residential (`candidate.csv`, 118 rows) | **v2 + hybrid (`thr=0.95`)** | **43.2%** | **88.2%** | **0.784** | **1 false high alarm** |
| Commercial pilot (`pilot_commercial.csv`, 92 rows) | **v2 + hybrid (`thr=0.95`)** | **65.2%** | **95.0%** | **0.911** | **0 false high alarms** |

Full training logs and threshold sweeps are in [`training/v2_report.txt`](training/v2_report.txt). Detailed system documentation is in [`PROJECT_DOCS.md`](PROJECT_DOCS.md).

---

## Project Structure

```text
.
├── Dockerfile              # Multi-stage build: Node 22 (Vite) + AWS Lambda Python 3.12
├── template.yaml           # AWS SAM / CloudFormation template (Cognito, Lambda, IAM, SES)
├── requirements.txt        # Minimal runtime deps (pypdf, onnxruntime, tokenizers, numpy, langgraph)
├── src/
│   ├── app.py              # Lambda handler, routing, parallel deadline-bounded orchestration
│   ├── agents.py           # LangGraph explain → critic → fallback pipeline + CallBudget
│   ├── model.py            # ONNX Runtime inference wrapper + softmax + threshold loader
│   ├── rules.py            # Deterministic 6-category keyword safety rules & fixed tips
│   ├── coverage.py         # Topic coverage checker ("not found in the text we read")
│   ├── extra_rules.py      # Basic rule checks: late fees, owner entry, guest restrictions (not model-tested)
│   ├── qa_agent.py         # LangGraph grounded Q&A agent with citation verification & rate limit
│   ├── auth.py             # Hardened AWS Cognito proxy (HttpOnly cookies, CSRF, anti-enumeration)
│   ├── support.py          # Rate-limited AWS SES support form handler
│   ├── demo_agreement.py   # 24 fixed sample clauses for the zero-LLM demo
│   └── reference.json      # Unverified draft references for explainer/critic grounding
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js      # Builds single-file dist/index.html via vite-plugin-singlefile
│   └── src/
│       ├── App.jsx             # 4-step editorial UI (Intro, Upload, Checking, Results)
│       ├── AuthModal.jsx       # Login, signup, OTP verification, forgot/reset password
│       ├── AskAgreementCard.jsx# Grounded Q&A panel with privacy notice & clause citations
│       ├── ContactModal.jsx    # Authenticated support modal
│       ├── OpenClauseIcon.jsx  # SVG brand mark
│       └── pdfReport.js        # Multi-page PDF export using jsPDF
├── model/                  # Active quantized ONNX model, tokenizer, labels, threshold (0.95)
├── training/               # Training scripts, balanced synthetic CSVs, and evaluation report
├── data/                   # Cleaned residential/pilot evaluation CSVs
└── tests/                  # 54 unit tests (auth, core/deadline/rules, coverage, qa_agent, extra_rules, support)
```

---

## Security & Privacy Notes

- **Session handling:** Cognito access and refresh tokens are stored strictly in `HttpOnly; Secure; SameSite=Lax; Path=/` cookies — never in `localStorage`.
- **Server-side checks:** `POST /`, `POST /ask`, and `POST /support` all verify the session cookie server-side via `auth.require_session()`.
- **CSRF & anti-enumeration:** Checks `Sec-Fetch-Site` and `Origin` on state-changing `POST` requests; returns generic auth errors on login and password reset.
- **Prompt-injection hardening:** `Ask your agreement` wraps clauses and questions in XML delimiters, strips breakout tags, treats both strictly as untrusted data, and verifies cited clause numbers server-side.
- **External LLM API notice:** When AI explanations or Q&A are enabled, clause text is sent to the configured OpenAI-compatible endpoint (`LLM_BASE_URL` / `LLM_MODEL`). Redact personal details before uploading.
- **Secrets:** Never commit `.env`. Pass `LlmApiKey` and `SupportEmail` via AWS SAM `NoEcho` parameters.

---

## Local Build & Tests (Docker)

Prerequisites: **Docker Desktop** running.

```bash
# Build the multi-stage production image
docker build -t kirayacheck:latest .

# Run all 54 unit tests inside the container
docker run --rm --entrypoint python -v "${PWD}/tests:/tests:ro" kirayacheck:latest -m unittest discover -s /tests -v
```

*(In PowerShell, replace `${PWD}` with `${PWD}` as written or the absolute path to `tests/`.)*

---

## Deploy to AWS

Prerequisites: AWS account, AWS CLI (`aws configure`), AWS SAM CLI, and Docker running.

```bash
sam build
sam deploy --guided
```

Useful parameters in `template.yaml`:
- `LlmApiKey` (`NoEcho`, optional — leave blank to use fixed tips only)
- `LlmBaseUrl` (OpenAI-compatible endpoint URL)
- `LlmModel` (model identifier)
- `LlmDisableThinking` (`0` or `1`, for reasoning models supporting `enable_thinking=false`)
- `LlmTimeout` (per-call timeout in seconds, default `25`)
- `LlmExplainScope` (`all` or `high_only`)
- `SupportEmail` (`NoEcho`, verified AWS SES recipient address for the support form)
- `SupportFromEmail` (optional verified SES sender address; defaults to `SupportEmail`)

> **Cost & cleanup note:** The Lambda Function URL is public (`AuthType: NONE` with server-side auth on protected routes). Configure an AWS Budgets alert and run `sam delete` when you no longer need the stack.

---

## License

This project is licensed under the [MIT License](LICENSE).
