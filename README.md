# StackBridge

**Build learning paths in an unfamiliar stack** — solo entry for the **Proxify Agentic Engineering Hackathon 2026**.

## Objective

StackBridge provides a **shared learning engine** for technology professionals across **ML, AI, frontend, backend, full-stack, data engineering, and DevOps** specializations (plus custom goals). Starting from a learner's self-reported skills and target goal (role, project, or new stack), it computes deterministic skill gaps, generates prerequisite-ordered learning paths, tracks learner-reported progress and path revisions, and offers schema-validated AI path adaptation with graceful deterministic fallback.

## Selected Stack & Architecture

- **Implementation stack:** Strict TypeScript on **Node.js 24** (selected from the project owner's **Close** distance tier: `TypeScript (Node.js)`, `PHP`)
- **Architecture:** Modular monolith
- **Web & validation:** Express 5, EJS, HTML, CSS, minimal client-side JavaScript, Zod
- **Persistence:** Node.js 24 built-in `node:sqlite` (`DatabaseSync`) storing runtime data under `data/local/` (excluded from Git)
- **Testing & CI:** Vitest, GitHub Actions (`.github/workflows/ci.yml`)
- **AI Advisor runtime:** OpenRouter (`openrouter/free` exclusively, via native `fetch` with strict JSON schema validation and deterministic fallback)

## Local Setup & Run Commands

**Prerequisites:** Node.js `>=24.0.0` and npm.

```bash
# 1. Install dependencies
npm install

# 2. Run type checking and automated tests (no API key required)
npm run typecheck
npm test

# 3. Run in development mode (without credentials — deterministic mode)
npm run dev

# 4. Build and run the production bundle
npm run build
npm start
```

- Default application URL: `http://localhost:3000` (`/`, `/profile`, `/gap`, `/path`, `/health`, `/api/skills/search`)
- Optional environment variables (see [.env.example](.env.example)):
  - `PORT` (default: `3000`)
  - `DB_PATH` (default: `data/local/stackbridge.db`)
  - `SKILLS_PATH` (default: `skills.json`)
  - `OPENROUTER_API_KEY` (optional; leave unset to run purely deterministically)
  - `OPENROUTER_MODEL` (restricted strictly to `openrouter/free`)
  - `OPENROUTER_TIMEOUT_MS` (default: `20000`, bounded `1000`–`45000`)
  - `OPENROUTER_MAX_TOKENS` (default: `4096`, bounded `512`–`4096`)

### Running Without Credentials vs. With Optional OpenRouter Key

- **Without credentials:** Start with `npm run dev` or `npm start` without setting `OPENROUTER_API_KEY`. All profile, gap-analysis, learning-path, and progress-tracking workflows work normally. Requesting AI adaptation displays a clear notice that `OPENROUTER_API_KEY` is unconfigured and preserves the deterministic path.
- **With optional OpenRouter key:** Copy `.env.example` to `.env` (never commit `.env`), set `OPENROUTER_API_KEY`, and run with environment variables loaded (for example `node --no-warnings=ExperimentalWarning --env-file=.env dist/web/server.js` after `npm run build`).
- **Cost accountability:** Coding-agent assistance during development used the owner's paid **Google AI Pro** subscription, while runtime application AI calls exclusively target OpenRouter's free router (`openrouter/free`) with **`$0.00` observed runtime API expenditure** and zero paid fallback routing.

## Free-Model Restrictions, Privacy & Failure Behavior

- **Free-model restriction:** Runtime AI requests target `https://openrouter.ai/api/v1/chat/completions` exclusively with `model: "openrouter/free"`. Paid models and paid fallback routing are explicitly rejected (`paid_model_rejected`).
- **Privacy limitations:** Requesting AI adaptation sends non-sensitive learning context (specialization, experience years/summary, goal, skill proficiency labels, adaptation preference, and active learning-path steps) to OpenRouter. Session tokens, recovery codes, database IDs, aliases, emails, local paths, and API credentials are never included in provider payloads.
- **Failure behavior:** If OpenRouter is unconfigured, times out, hits rate/credit limits (`401`/`402`/`429`), returns empty/truncated content, or produces malformed/prerequisite-violating JSON, the proposal is rejected in full, the active learning path and learner progress remain untouched, and a friendly non-technical fallback notice is shown (never presenting deterministic fallback text as genuine AI output).

## Implemented Capabilities (M1–M7)

1. **Overview & Guided Onboarding (`/`):** Blueprint/Editorial Slate landing page presenting StackBridge's shared learning engine, curated exercise coverage (`39` curated competencies across `104` total skills), active workspace resume summary (never exposing recovery codes), and 3-step onboarding flow.
2. **Developer Profile & Goal Configuration (`/profile`):** Session-scoped SQLite profiles, presentation-masked private recovery codes with explicit `Reveal` / `Copy` controls, synthetic quick-fill demo profiles, preset competency preview notes, and self-reported proficiency ratings (`1`–`4`).
3. **Official Skill Taxonomy & Gap Analysis (`/gap`):** Strict validation of [skills.json](skills.json) + 4 explicit `ext:` extensions, configuration-driven presets across all specializations, proficiency-weighted segmented readiness bar, honest empty-target status (`No targets`), and live target filter counts.
4. **Deterministic Learning Path & Roadmap Management (`/path`):** Topological prerequisite ordering with stage depth (`Stage 1..N`), live `Requires` / `Unlocks` relationship badges, elevated `Start Here` next-step action card, curated hands-on tasks with verified documentation links (or explicit self-guided labels), learner-reported step completion/reopening, blocked-step & stale-revision checks, and composite-identity history retention.
5. **Validated AI Advisor (`/path`):** Project-first, background-tailored, eligible-step reprioritization, and weekly-time adaptation modes with side-by-side `Before` vs `After` proposal comparison, input preservation on errors, digest/revision/progress-fingerprint verification, transactional apply/dismiss, and graceful deterministic fallback.

## Skill Model Boundaries

StackBridge strictly separates four concepts:

1. **Official skill identities and taxonomy:** [skills.json](skills.json) (`id`, `name`, `parent_id`) is the canonical skill catalog and grouping taxonomy.
2. **Application-defined target competencies:** Target skill profiles mapped onto `skills.json` IDs and explicit `ext:` extensions.
3. **Application-defined learning prerequisites:** Directed prerequisite edges in `src/domain/presets.ts`, distinct from `skills.json` `parent_id` grouping.
4. **Hackathon implementation-stack eligibility:** [STACK_TIERS.md](STACK_TIERS.md) governs competition stack tiers (`Close`, `Medium`, `Far`) only and is never used as a learning prerequisite graph.

## Competition Context & Governance

- Official challenge brief (preserved verbatim): [docs/challenge/README.md](docs/challenge/README.md)
- Official skill taxonomy: [skills.json](skills.json)
- Official stack tiers table: [STACK_TIERS.md](STACK_TIERS.md)
- Engineering decision log: [.worklog/README.md](.worklog/README.md)
- Agent governance: [AGENTS.md](AGENTS.md), [.agents/FORGE.md](.agents/FORGE.md), [.agents/SENTINEL.md](.agents/SENTINEL.md)
