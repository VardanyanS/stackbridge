# StackBridge

**Build learning paths in an unfamiliar stack** — solo entry for the **Proxify Agentic Engineering Hackathon 2026**.

## Objective

StackBridge provides a **shared learning engine** for technology professionals across **ML, AI, frontend, backend, full-stack, data engineering, and DevOps** specializations. Starting from a user's current skills and target goal (role, project, or new stack), it computes skill gaps, builds deterministic baseline learning paths, tracks step-by-step progress and re-planning, and applies schema-validated AI-assisted path adaptation with graceful fallback when an LLM call fails.

## Selected Stack & Architecture

- **Implementation stack:** TypeScript (Node.js 24) — selected from the project owner's **Close** distance tier (`TypeScript (Node.js)`, `PHP`).
- **Architecture:** Modular monolith
- **Web & validation:** Express, EJS, HTML, CSS, minimal client-side JavaScript, Zod
- **Persistence:** SQLite under `data/local/` (excluded from Git)
- **Testing & CI:** Vitest, GitHub Actions (basic CI)
- **LLM integration:** Runtime LLM provider to be finalized in M6; deterministic engine handles baseline analysis and failure fallback

## Skill Model Boundaries

StackBridge separates four distinct concepts:

1. **Official skill identities and taxonomy:** [skills.json](skills.json) (`id`, `name`, `parent_id`) is the canonical skill catalog and grouping taxonomy.
2. **Application-defined target competencies:** Target skill profiles for roles, projects, and specializations mapped by StackBridge onto `skills.json` IDs.
3. **Application-defined learning prerequisites:** Directed learning-order edges maintained by StackBridge where study sequence goes beyond `skills.json` parent grouping.
4. **Hackathon implementation-stack eligibility:** [STACK_TIERS.md](STACK_TIERS.md) defines competition stack-distance tiers (`Close`, `Medium`, `Far`) only and is never used as a learning prerequisite graph.

## Competition Context & Starter Files

- Official challenge brief (preserved verbatim): [docs/challenge/README.md](docs/challenge/README.md)
- Official skill taxonomy: [skills.json](skills.json)
- Official stack tiers table: [STACK_TIERS.md](STACK_TIERS.md)
- Engineering decision log: [.worklog/README.md](.worklog/README.md)
- Agent governance: [AGENTS.md](AGENTS.md), [.agents/FORGE.md](.agents/FORGE.md), [.agents/SENTINEL.md](.agents/SENTINEL.md)

## Implementation Status

**Current stage: M0 (Initialization & Architecture Baseline)**

- Permanent agent configuration, starter archive, ignore rules, and initial decision log are in place.
- Application source code, dependencies, database schema, and runtime scripts are **not yet implemented**.
- Local setup, build, test, and run commands will be added here as M1 scaffolding and executable entrypoints are implemented.
