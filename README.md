# StackBridge

**Build learning paths in an unfamiliar stack** — solo entry for the **Proxify Agentic Engineering Hackathon 2026**.

## Objective

StackBridge provides a **shared learning engine** for technology professionals across **ML, AI, frontend, backend, full-stack, data engineering, and DevOps** specializations (plus custom goals). Starting from a learner's self-reported skills and target goal (role, project, or new stack), it computes deterministic skill gaps, supports persistent target editing, and prepares the foundation for learning paths, progress tracking, and validated AI adaptation.

## Selected Stack & Architecture

- **Implementation stack:** Strict TypeScript on **Node.js 24** (selected from the project owner's **Close** distance tier: `TypeScript (Node.js)`, `PHP`)
- **Architecture:** Modular monolith
- **Web & validation:** Express 5, EJS, HTML, CSS, minimal client-side JavaScript, Zod
- **Persistence:** Node.js 24 built-in `node:sqlite` (`DatabaseSync`) storing runtime data under `data/local/` (excluded from Git)
- **Testing & CI:** Vitest, GitHub Actions (`.github/workflows/ci.yml`)
- **LLM integration:** Not yet integrated (deferred to M6; deterministic engine handles baseline gap analysis)

## Local Setup & Run Commands

**Prerequisites:** Node.js `>=24.0.0` and npm.

```bash
# 1. Install dependencies
npm install

# 2. Run type checking and automated tests
npm run typecheck
npm test

# 3. Run in development mode (auto-reloads on changes)
npm run dev

# 4. Build and run the production bundle
npm run build
npm start
```

- Default application URL: `http://localhost:3000`
- Optional environment variables:
  - `PORT` (default: `3000`)
  - `DB_PATH` (default: `data/local/stackbridge.db`)
  - `SKILLS_PATH` (default: `skills.json`)

## Implemented Capabilities (Build 1: M1–M3)

1. **Developer Profile & Goal Configuration (`/profile`):**
   - Create, edit, and recover synthetic developer profiles persisted in SQLite (`data/local/`).
   - Session-scoped via an `HttpOnly` `sb_session` cookie plus a private recovery code (`SB-XXXX-XXXX-XXXX-XXXX`) to prevent accidental cross-user access while surviving refreshes and server restarts.
   - Explicitly marks learner skill levels (`1`–`4`) as **self-reported**.
2. **Official Skill Taxonomy & Gap Analysis (`/gap`):**
   - Loads and validates [skills.json](skills.json) unchanged (uniqueness, valid `parent_id` references, acyclicity) and pairs it with 4 explicitly tagged `ext:` application extensions without inventing official IDs.
   - Configuration-driven goal presets across all supported specializations (`ml_engineering`, `ai_engineering`, `frontend`, `backend`, `fullstack`, `data_engineering`, `devops`) plus custom goals.
   - One shared deterministic gap-analysis engine classifying target competencies into **Missing**, **Needs Improvement**, and **Satisfied**, with searchable target skill addition, target level updates, removal, and explanations.

## Skill Model Boundaries

StackBridge strictly separates four concepts:

1. **Official skill identities and taxonomy:** [skills.json](skills.json) (`id`, `name`, `parent_id`) is the canonical skill catalog and grouping taxonomy.
2. **Application-defined target competencies:** Target skill profiles for roles, projects, and specializations mapped onto `skills.json` IDs and explicit `ext:` extensions.
3. **Application-defined learning prerequisites:** Directed prerequisite edges maintained in application code (`src/domain/presets.ts`), distinct from `skills.json` `parent_id` grouping.
4. **Hackathon implementation-stack eligibility:** [STACK_TIERS.md](STACK_TIERS.md) governs competition stack tiers (`Close`, `Medium`, `Far`) only and is never used as a learning prerequisite graph.

## Competition Context & Governance

- Official challenge brief (preserved verbatim): [docs/challenge/README.md](docs/challenge/README.md)
- Official skill taxonomy: [skills.json](skills.json)
- Official stack tiers table: [STACK_TIERS.md](STACK_TIERS.md)
- Engineering decision log: [.worklog/README.md](.worklog/README.md)
- Agent governance: [AGENTS.md](AGENTS.md), [.agents/FORGE.md](.agents/FORGE.md), [.agents/SENTINEL.md](.agents/SENTINEL.md)

## Implementation Status

- **Completed:** M0 (governance & starter archive), M1 (application foundation & CI), M2 (persistent session-scoped profiles), M3 (validated taxonomy, presets, & shared deterministic gap analysis).
- **Not yet implemented:** M4–M5 (learning path generation & progress tracking) and M6 (validated LLM-assisted adaptation + fallback).
