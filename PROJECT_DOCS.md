# OpenClause — Complete Step-by-Step Project Documentation

> **Tagline:** *Open every clause before you sign.*  
> *(Note: The AWS CloudFormation stack name remains `kirayacheck` in `ap-south-1` so existing Cognito user accounts and the live Lambda Function URL are never replaced.)*

---

## 1. What Is OpenClause?

**OpenClause** is a full-stack, tenant-first web application that analyzes Indian residential rent agreements (uploaded text PDFs up to 3 MB or pasted clauses) before a tenant signs.

It flags potentially risky clauses across **6 core tenancy risk categories** (`Deposit`, `Lock-in`, `Notice period`, `Rent increase`, `Maintenance`, `Termination`) plus `Other`, highlights important topics **not found in the text we read**, generates plain-English explanations grounded in draft references (with a second AI critic pass), produces a **downloadable multi-page PDF report**, and builds a short, polite **negotiation email draft** ready for editing or opening in an email app.

### Important Disclaimers
- **Information only, not legal advice.**
- AI-generated explanations use **unverified draft references** and should never be treated as binding legal authority.
- When AI explanations are enabled, clause text is sent to an **external LLM API** (users are advised to remove personal names, addresses, phone numbers, and ID numbers first).
- The unauthenticated **Sample Agreement Demo** (`POST /demo`) uses fixed server-side clauses from `demo_rent_agreement.pdf` with **zero LLM calls** and **no login required**.

---

## 2. High-Level Architecture

```mermaid
flowchart LR
  User["User Browser<br/>(React 19 + Tailwind v4)"] -->|HTTPS| FUrl["AWS Lambda Function URL<br/>(Payload v2.0, single origin)"]
  FUrl --> App["Lambda: app.handler<br/>(Python 3.12 container)"]
  App -->|"GET /"| HTML["Bundled dist/index.html<br/>(vite-plugin-singlefile + jsPDF)"]
  App -->|"POST /auth/*"| Auth["src/auth.py<br/>(boto3 cognito-idp)"]
  Auth --> Cognito["AWS Cognito User Pool<br/>(HttpOnly cookies)"]
  App -->|"POST /support"| Support["src/support.py<br/>(boto3 ses, rate-limited)"]
  Support --> SES["AWS SES<br/>(SUPPORT_EMAIL)"]
  App -->|"POST /demo (no auth, no LLM)"| Demo["src/demo_agreement.py<br/>(24 fixed clauses)"]
  App -->|"POST / (auth required)"| Pipeline["ONNX v2 DistilBERT<br/>+ Keyword Safety Rules<br/>+ Coverage Check"]
  Demo --> Pipeline
  Pipeline -->|"High / Eligible Clauses<br/>(deadline-bounded)"| LG["LangGraph Pipeline<br/>explain → critic (1 retry) → fallback"]
  LG --> LLM["External OpenAI-compatible LLM<br/>(NVIDIA NIM)"]
```

---

## 3. Complete File-by-File Guide

### Root & Infrastructure
| File | Purpose |
|------|---------|
| `template.yaml` | AWS SAM / CloudFormation template defining the **Cognito `UserPool`**, **`UserPoolClient`**, **Lambda `App`** (2048 MB RAM, 90s timeout, Function URL), scoped **IAM policy** (`cognito-idp:*` on `UserPool.Arn`, `ses:SendEmail`), environment variables, and stack outputs (`Url`, `UserPoolId`, `UserPoolClientId`). |
| `Dockerfile` | **Multi-stage build:** Stage 1 (`node:22-alpine`) runs `npm ci && npm run build` inside `frontend/`. Stage 2 (`public.ecr.aws/lambda/python:3.12`) installs Python deps, copies `src/`, copies compiled `dist/index.html` into `${LAMBDA_TASK_ROOT}/index.html`, and copies `model/`. |
| `.dockerignore` | Excludes `.git/`, `.aws-sam/`, `frontend/node_modules/`, `frontend/dist/`, `training/`, `data/`, `tests/`, `__pycache__/`, `.env`, `*.md`, and `samconfig.toml` from Docker build context. |
| `requirements.txt` | Minimal runtime Python dependencies: `pypdf`, `onnxruntime`, `tokenizers`, `numpy`, `langgraph` (`boto3` is built into the Lambda Python 3.12 runtime — **no PyTorch or Transformers in production!**). |
| `.env` | Local-only environment config (API keys, model IDs — **never committed or baked into Docker**). |
| `README.md` | Quick-start summary, stack name retention note, and labeling conventions. |
| `PROJECT_DOCS.md` | This comprehensive documentation file. |

### Backend (`src/`)
| File | Purpose |
|------|---------|
| `src/app.py` | Main AWS Lambda handler routing `GET /` (serves compiled React HTML), `/auth/*` (`auth.dispatch`), `POST /support` (`support.handle_support`), `POST /demo` (unauthenticated, zero-LLM 24-clause demo), and `POST /` (authenticated PDF/text analysis). Also handles clause splitting, `ThreadPoolExecutor` parallel LLM explanations, and a **request-wide monotonic deadline guard** (`MAX_REQUEST_LLM_SECONDS=60`, `LAMBDA_DEADLINE_BUFFER_S=10`). |
| `src/agents.py` | **LangGraph state machine**: `classify` (ONNX v2 + hybrid rule disagreement check + confidence threshold guard) → optional `explain` → `critic` (fact-checks draft against `reference.json`, allows 1 retry) → `fallback` (fixed tip). Includes thread-safe `CallBudget` (call cap + monotonic deadline), dynamic per-call socket timeout clamping via `threading.local()`, and strictly non-secret `LLM_ERROR` logging. |
| `src/model.py` | Lightweight **ONNX Runtime** inference wrapper using Hugging Face `tokenizers` directly (no PyTorch). Loads `model/model.onnx`, `model/tokenizer.json`, `model/labels.json`, and `model/threshold.json` (default active threshold: `0.95`). Applies softmax and returns `{ type, risk, confidence }`. |
| `src/rules.py` | Deterministic keyword-rule baseline covering the 6 core tenancy risk types (`RULES` regex pairs) + `FIXED_TIPS` used both as fallback tips and as the **hybrid safety check** (disagreement between `rule_risk="high"` and `model_risk="check"` escalates a clause to `needs_review`). |
| `src/coverage.py` | **Phase 1 topic coverage checker.** Inspects the analyzed agreement text for 7 key topics (`deposit_amount`, `refund_timeline`, `notice_period`, `lock_in`, `rent_increase`, `repairs`, `termination`) and reports absent topics strictly as **`"not found in the text we read"`** (never `"missing"`). |
| `src/reference.json` | Unverified draft reference entries per clause category (used exclusively as the grounding source for the LangGraph `explain` and `critic` nodes). |
| `src/demo_agreement.py` | Exact 24 clauses from `demo_rent_agreement.pdf` used server-side by `POST /demo` so visitors can try real v2 classification without login or LLM calls. Client-supplied text/PDF is completely ignored on `/demo`. |
| `src/auth.py` | Hardened server-side **AWS Cognito** proxy (`boto3 cognito-idp`). Routes: `GET /auth/me`, `POST /auth/signup`, `/auth/confirm`, `/auth/resend`, `/auth/login`, `/auth/logout`, `/auth/forgot`, `/auth/reset`. Tokens are stored **only in `HttpOnly; Secure; SameSite=Lax; Path=/` cookies** (`kc_access`, `kc_refresh`), never in `localStorage`. Includes Lambda Function URL v2 cookie parser, CSRF origin/`Sec-Fetch-Site` check, silent token refresh, `require_session()` guard, and security headers (`nosniff`, `DENY`, `strict-origin-when-cross-origin`, `no-store`). |
| `src/support.py` | Authenticated **AWS SES** support endpoint (`POST /support`). Requires valid Cognito session, uses verified account email strictly as `ReplyToAddresses`, validates subject (3–120 chars) and message (10–2,000 chars), enforces per-user sliding-window rate limit (`SUPPORT_MAX_PER_HOUR=3`), never exposes `SUPPORT_EMAIL` to the client, and fails closed (`503`) if unconfigured. |

### Frontend (`frontend/`)
| File | Purpose |
|------|---------|
| `frontend/package.json` | Dependencies: `react`, `react-dom`, `lucide-react`, `jspdf`; dev dependencies: `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `vite-plugin-singlefile`. |
| `frontend/vite.config.js` | Bundles React + Tailwind + jsPDF into a **single self-contained `dist/index.html`** (`vite-plugin-singlefile`). |
| `frontend/index.html` | Root Vite HTML shell with title `OpenClause — Open every clause before you sign.` and inline SVG favicon. |
| `frontend/src/main.jsx` | React 19 entry point mounting `<App />`. |
| `frontend/src/index.css` | Tailwind CSS v4 import (`@import "tailwindcss";`). |
| `frontend/src/App.jsx` | Main 4-step editorial application: **Intro** (hero, ₹100 specimen visual, How OpenClause Works, bento feature cards, pricing packs), **Upload** (PDF drag-and-drop ≤ 3 MB / paste text / Try sample agreement), **Checking** (laser scanner + context-aware 6-row checklist for Rent, PG & hostel rules, Job offer, Internship, Freelance, Loan, Insurance), and **Results** (4 pastel risk filter tiles, unverified notice, Phase 1 topic coverage card, 10-per-page paginated accordion cards with scroll-to-top, **Download PDF report**, and simplified editable negotiation email draft with `mailto:` + Copy). |
| `frontend/src/AuthModal.jsx` | Real Cognito auth modal supporting **Log in**, **Create account** (with password strength meter matching Cognito's 8+ char/upper/lower/number policy), **Verify email (6-digit OTP + resend)**, **Forgot password**, and **Reset password**. |
| `frontend/src/ContactModal.jsx` | Authenticated support dialog posting to `POST /support` (no `mailto:` or hardcoded recipient address in frontend code; shows real server success/error feedback). |
| `frontend/src/OpenClauseIcon.jsx` | Brand SVG logo mark used in header and footer. |
| `frontend/src/pdfReport.js` | Client-side multi-page PDF generator built with `jspdf`. Exports **all** clauses (sorted high-risk first), summary counts, topics not found in the text we read, explanations, tips, date, page numbers (`Page X of Y`), and legal disclaimer with clean card-height page breaks. |

### Models, Training & Data
| Path | Purpose |
|------|---------|
| `model/` | **Active production model** copied into Docker (`model.onnx` **67.35 MB**, `tokenizer.json` 711 KB, `labels.json`, `threshold.json` at `0.95`). Currently identical to `model_v2/`. |
| `model_v1/` | Archived v1 quantized DistilBERT ONNX artifact (`threshold=0.90`). |
| `model_v2/` | v2 quantized DistilBERT ONNX artifact (`threshold=0.95`). |
| `training/train.py`, `training/train_v2.py` | Training + ONNX export + dynamic INT8 quantization + validation-holdout threshold calibration scripts. |
| `training/synthetic.csv`, `training/synthetic_merged_v2.csv` | Balanced 13-class synthetic training datasets (v2: **975 rows**, **75 per class**). |
| `training/best/`, `training/best_v2/` | Saved PyTorch checkpoints (`model.safetensors`, `config.json`). |
| `training/v2_report.txt` | Complete pre-registered training log, threshold sweep, and comparative evaluation report across holdout and real datasets. |
| `data/candidate.csv` | Real residential template clauses (**118 rows**, all `check`/`none`). |
| `data/pilot_commercial.csv` | Real LAWCA-001 pilot commercial lease clauses (**92 rows**, all `check`/`none`). |
| `data/synthetic_v2.csv`, `data/test_clauses.csv` | Additional synthetic/test clause CSVs. |

### Tests (`tests/`)
| File | Coverage |
|------|----------|
| `tests/test_kirayacheck.py` | **17 tests**: multi-match rule priority, `all` vs `high_only` LLM scope, hybrid rule disagreement → `needs_review`, low-confidence → `needs_review`, critic 1-retry fallback, non-secret error logging, parallel execution & call-budget storm protection, 30-clause truncation, and **request-wide Lambda deadline fallback**. |
| `tests/test_auth.py` | **15 tests**: unconfigured fail-closed `503`, signup validation, anti-enumeration generic login/forgot errors, `UserNotConfirmedException` → `403`, `HttpOnly; Secure; SameSite=Lax` cookie handling, silent token refresh, logout revocation, password reset, CSRF blocking, `POST /` session gate, unauthenticated zero-LLM 24-clause `POST /demo`, and **Lambda Function URL v2.0 cookie round-trip**. |
| `tests/test_support.py` | **6 tests**: login required (`401`), unconfigured `503`, length validation (`400`), verified account email as `Reply-To` (ignores spoofed client email, hides `SUPPORT_EMAIL`), per-user 3/hour rate limit (`429`), and real SES error (`502`). |
| `tests/test_coverage.py` | **4 tests**: exact 7 topics with `"not found in the text we read"` wording (never `"missing"`), partial agreement detection, deposit without amount, and `POST /demo` metadata. |
| **Total** | **42 unit tests** (all passing in Docker). |

---

## 4. Which Model, Why This Model, and How It Works

### Which Model?
- **Classifier:** Fine-tuned **`distilbert-base-uncased`** (`DistilBertForSequenceClassification`, **13 classes**: 6 categories × `{check, high}` + `Other|none`), exported to **ONNX** and dynamically quantized (**67.35 MB** `model.onnx`).
- **Explainer / Critic LLM:** Any OpenAI-compatible chat completions endpoint via `LLM_BASE_URL` and `LLM_MODEL`.
  - Live AWS stack uses **`nvidia/nemotron-3.5-lightning-30b-a3b`** (`LLM_DISABLE_THINKING=1`, `LLM_TIMEOUT=25`) on `https://integrate.api.nvidia.com/v1` — verified critic-approved explanation in **~6.33s**.

### Why `distilbert-base-uncased` + ONNX + Hybrid Rules?
1. **CPU-friendly & fast cold starts on AWS Lambda:** DistilBERT has ~66M parameters (40% smaller and ~60% faster than BERT-base). Exporting to quantized ONNX eliminates PyTorch/Transformers (~1.5+ GB) from the Lambda image and runs pure CPU inference via `onnxruntime` + `tokenizers`.
2. **Low latency & predictable cost:** Every clause is classified locally in milliseconds at zero API cost — LLM calls are only used to explain clauses in plain English, never to classify risk.
3. **Conservative safety guard instead of silent guesses:** High confidence alone isn't blindly trusted; if either `confidence < 0.95` **or** keyword rules flag `high` while the model says `check`, the clause is escalated to **`Needs review`** for human inspection.
4. **Grounded explanations with critic retry:** The LangGraph `critic` checks every AI explanation against `src/reference.json` and rejects unsupported legal claims (1 retry allowed; then falls back to fixed `rules.py` guidance).

### Step-by-Step Request Flow
1. **Parse:** Accept text PDF (decoded with `pypdf`) or pasted text (capped at `50,000` chars).
2. **Split:** Break document into clauses (`MAX_CLAUSES=30`).
3. **Coverage Check (Phase 1):** Scan full text for the 7 core tenancy topics (`src/coverage.py`).
4. **Classify (local, sequential):** For each clause, run ONNX `predict()` **and** `rules.classify()`.
   - If `rule_risk == "high"` and `model_risk == "check"` → escalate to **`needs_review`**.
   - If `confidence < 0.95` → escalate to **`needs_review`**.
5. **Explain + Critic (parallel, authenticated `POST /` only):**
   - Prioritize `high → needs_review → check → none`, capped at `MAX_LLM_CLAUSES=10`, `MAX_LLM_CALLS=20`, `MAX_LLM_WORKERS=5`.
   - Bounded by a monotonic deadline (`min(MAX_REQUEST_LLM_SECONDS=60, remaining_lambda_s - 10)`).
   - Unauthenticated `POST /demo` **skips this step completely** (`allow_llm=False`, `0` LLM calls).
6. **Return JSON:** `{ clauses, meta }` including `topic_coverage`, `topics_not_found`, and safe non-secret counters.

---

## 5. Exact Model Training & Evaluation Numbers (`training/v2_report.txt`)

### Pre-Registered Training Configuration
- **Base model:** `distilbert-base-uncased`
- **Dataset:** `training/synthetic_merged_v2.csv` — **975 rows** across **13 balanced classes** (**75 rows each**)
- **Split:** `train = 828`, `val = 147` (`seed = 42`)
- **Hyperparameters:** `epochs = 10`, `lr = 5e-5`, `batch = 16`, `max_len = 128`, `device = cpu`
- **Best checkpoint:** **Epoch 8** (`PyTorch val macro F1 = 0.8783`)
- **ONNX artifact size:** `model_v2/model.onnx` = **67.35 MB**

### Validation Macro F1 by Epoch (v2)
| Epoch | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | **8 (Best)** | 9 |
|-------|---|---|---|---|---|---|---|---|--------------|---|
| Val F1 | 0.539 | 0.748 | 0.826 | 0.803 | 0.834 | 0.862 | 0.868 | 0.856 | **0.878** | 0.863 |

### Validation-Holdout Threshold Sweep (`147` synthetic rows)
Criterion: **max error-detection F1 subject to coverage ≥ 60%**

| Threshold | Coverage | Flagged | Kept Accuracy | Errors Caught | Flag F1 |
|-----------|----------|---------|---------------|---------------|---------|
| 0.50 | 90.5% | 14 | 0.865 | 10.0% | 0.118 |
| 0.60 | 87.8% | 18 | 0.868 | 15.0% | 0.158 |
| 0.70 | 84.4% | 23 | 0.887 | 30.0% | 0.279 |
| 0.75 | 83.7% | 24 | 0.894 | 35.0% | 0.318 |
| 0.80 | 82.3% | 26 | 0.901 | 40.0% | 0.348 |
| 0.85 | 80.3% | 29 | 0.907 | 45.0% | 0.367 |
| 0.88 | 78.9% | 31 | 0.914 | 50.0% | 0.392 |
| 0.90 | 76.2% | 35 | 0.911 | 50.0% | 0.364 |
| 0.92 | 74.8% | 37 | 0.918 | 55.0% | 0.386 |
| **0.95 (Selected)** | **70.75%** | **43** | **0.9327** | **65.0%** | **0.4127** |

### Comparative Evaluation Results

#### A. Validation Holdout — v2 Synthetic (`147` rows, `69` true high-risk)
| System | Coverage | Accuracy / Kept Acc | Macro F1 | Missed High-Risk | False High Alarms |
|--------|----------|---------------------|----------|------------------|-------------------|
| Rules only | 100.0% | 0.4354 (64/147) | 0.4176 | 43 / 69 | 11 |
| v1 model-only | 100.0% | 0.8299 (122/147) | 0.8262 | 14 / 69 | 5 |
| v1 + hybrid (`thr=0.90`) | 77.6% | 0.9474 (108/114) | 0.9412 | 3 / 69 | 2 (raw: 5) |
| v2 model-only | 100.0% | 0.8639 (127/147) | 0.8639 | 6 / 69 | 8 |
| **v2 + hybrid (`thr=0.95`)** | **70.7%** | **0.9327 (97/104)** | **0.9308** | **1 / 69** | **3 (raw: 8)** |

#### B. Real Set 1 — `data/candidate.csv` (`118` cleaned residential templates, `0` true high-risk)
| System | Coverage | Accuracy / Kept Acc | Macro F1 | Errors Caught | False High Alarms |
|--------|----------|---------------------|----------|---------------|-------------------|
| Rules only | 100.0% | 0.7627 (90/118) | 0.5115 | — | 7 |
| v1 model-only | 100.0% | 0.7203 (85/118) | 0.4690 | — | 4 |
| v1 + hybrid (`thr=0.90`) | 54.2% | 0.7969 (51/64) | 0.6884 | 20/33 (60.6%) | 1 (raw: 4) |
| v2 model-only | 100.0% | 0.7881 (93/118) | 0.4769 | — | 6 |
| **v2 + hybrid (`thr=0.95`)** | **43.2%** | **0.8824 (45/51)** | **0.7842** | **19/25 (76.0%)** | **1 (raw: 6)** |

#### C. Real Set 2 — `data/pilot_commercial.csv` (`92` LAWCA-001 pilot rows, `0` true high-risk)
| System | Coverage | Accuracy / Kept Acc | Macro F1 | Errors Caught | False High Alarms |
|--------|----------|---------------------|----------|---------------|-------------------|
| Rules only | 100.0% | 0.7500 (69/92) | 0.4311 | — | 7 |
| v1 model-only | 100.0% | 0.8043 (74/92) | 0.6537 | — | 1 |
| v1 + hybrid (`thr=0.90`) | 59.8% | 0.9455 (52/55) | 0.8314 | 15/18 (83.3%) | 0 (raw: 1) |
| v2 model-only | 100.0% | 0.7935 (73/92) | 0.7049 | — | 0 |
| **v2 + hybrid (`thr=0.95`)** | **65.2%** | **0.9500 (57/60)** | **0.9107** | **16/19 (84.2%)** | **0 (raw: 0)** |

### Key Takeaway (Why v2 + Hybrid Won)
- Cut unflagged missed high-risk clauses on the holdout set from **43/69** (rules) → **14/69** (v1) → **6/69** (v2 raw) → **1/69** (v2 + hybrid guard).
- Raised kept accuracy on real residential templates (`candidate.csv`) from **79.7%** (v1 hybrid) to **88.2%** (v2 hybrid), and on `pilot_commercial.csv` to **95.0%** with **0 false high-risk alarms**.
- Known limitation: real clauses outside the 6 trained categories (such as *owner entry* and *guest restrictions*) are classified as `Other` (`none`) rather than flagged until dedicated rules (Phase 3) or new training labels are added.

---

## 6. AWS Infrastructure & Live Stack

- **Region:** `ap-south-1` (Mumbai)
- **CloudFormation / SAM Stack:** `kirayacheck` (intentionally retained so existing Cognito users and live URL stay intact)
- **Live URL:** `https://4omvbn2pd5pcf32aqhnssc2nwe0hvlpz.lambda-url.ap-south-1.on.aws/`
- **ECR Repository:** `502869772221.dkr.ecr.ap-south-1.amazonaws.com/kirayacheckac4c1bed/appac863f34repo`
- **Cognito User Pool:** `ap-south-1_9orQwjpCt` (email username, email OTP verification via `VerificationMessageTemplate` branded as OpenClause, password min 8 chars + upper + lower + number)
- **Cognito App Client:** `6i0ukj2504fqtvcle894eltdcs` (`PreventUserExistenceErrors: ENABLED`, `EnableTokenRevocation: true`, 1h access/ID token, 30d refresh token)
- **Support Email (AWS SES):** Recipient stored in `NoEcho` parameter `SupportEmail` (never exposed in frontend code). Must be verified in SES (`ap-south-1`) for delivery to succeed.
- **Lambda Config:** `2048 MB` memory, `90s` timeout, `MAX_CLAUSES=30`, `MAX_LLM_CLAUSES=10`, `MAX_LLM_CALLS=20`, `MAX_LLM_WORKERS=5`, `MAX_REQUEST_LLM_SECONDS=60`, `LAMBDA_DEADLINE_BUFFER_S=10`, `SUPPORT_MAX_PER_HOUR=3`.

---

## 7. Security Design Summary

- **No tokens in `localStorage`:** Cognito Access and Refresh tokens live strictly in `HttpOnly; Secure; SameSite=Lax; Path=/` cookies.
- **Server-side authorization:** `POST /` (user PDFs/text) and `POST /support` both call `auth.require_session(event)` server-side.
- **Anti-enumeration:** Generic errors on login (`"Invalid email or password."`) and forgot-password; Cognito `PreventUserExistenceErrors: ENABLED`.
- **CSRF protection:** Checks `Sec-Fetch-Site` and `Origin` vs `Host` / `requestContext.domainName` on state-changing `POST` requests.
- **No secret/PII leakage:** `LLM_ERROR` logs only `role`, `model`, `error_type`, `http_status`, `latency_ms` — never API keys, headers, tokens, passwords, or clause text.
- **Security headers:** `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, and `cache-control: no-store` on `/auth/*` and `/support`.
- **No `innerHTML` / XSS:** React JSX escapes all dynamic clause text automatically; zero `dangerouslySetInnerHTML`.
- **Support rate limiting & spoofing protection:** Per-user sliding window (`3/hour`) + `Reply-To` forced to the verified Cognito session email.

---

## 8. Step-by-Step Developer & Operations Commands

### 1. Edit Frontend Locally
```powershell
cd c:\Users\ASUS\Desktop\ClauseGaurd\kirayacheck\kirayacheck\frontend
npm install
npm run dev      # local Vite dev server
npm run build    # outputs single-file dist/index.html
```

### 2. Build & Test Everything in Docker (Exact Production Image)
```powershell
cd c:\Users\ASUS\Desktop\ClauseGaurd\kirayacheck\kirayacheck
docker build -t kirayacheck:latest .
docker run --rm --entrypoint python -v "${PWD}/tests:/tests:ro" kirayacheck:latest -m unittest discover -s /tests -v
```

### 3. Build & Deploy to AWS (Preserving Existing Users, URL & Parameters)
```powershell
cd c:\Users\ASUS\Desktop\ClauseGaurd\kirayacheck\kirayacheck
sam build
sam deploy --no-confirm-changeset --no-fail-on-empty-changeset `
  --stack-name kirayacheck `
  --region ap-south-1 `
  --capabilities CAPABILITY_IAM `
  --image-repository 502869772221.dkr.ecr.ap-south-1.amazonaws.com/kirayacheckac4c1bed/appac863f34repo
```

### 4. One-Time AWS SES Verification for Support Emails
```powershell
aws sesv2 create-email-identity --email-identity your-support@email.com --region ap-south-1
```
Click the verification link sent to that inbox before sending messages from the Support form.

### 5. Restore From Backup (If Needed)
A full pre-Phase-1 zip backup (excluding `.env`, `node_modules`, `dist`, `.aws-sam`, `__pycache__`) is saved at:
```
c:\Users\ASUS\Desktop\ClauseGaurd\kirayacheck\backups\openclause-pre-phase1-20261226-001648.zip
```
