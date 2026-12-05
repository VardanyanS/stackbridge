# StackBridge — Project Instructions

Solo entry for the **Proxify Agentic Engineering Hackathon 2026** ("Go beyond your stack").

## Stack & Architecture Baseline

- **Implementation stack:** Strict TypeScript on **Node.js 24** (selected from the project owner's assigned **Close** tier: `TypeScript (Node.js)`, `PHP`).
- **Architecture:** Modular monolith — Express, EJS, HTML, CSS, minimal client-side JavaScript, Zod validation, SQLite persistence under `data/local/`, Vitest testing, and GitHub Actions for basic CI.
- **Target domain:** Serve technology professionals across **ML, AI, frontend, backend, full-stack, data engineering, and DevOps** specializations through **one shared learning engine**.
- **LLM policy:** Deterministic gap analysis and baseline learning paths first; validated AI-assisted path adaptation with graceful degradation on LLM failure. Runtime LLM provider will be finalized in **M6**.

## Five Core Capabilities (Required)

1. **Skill profile:** Store skills, levels, experience, and goal (role, project, or new stack).
2. **Gap analysis:** List skills missing for the goal starting from `skills.json`; support adding and removing skills.
3. **Learning path:** Generate and display a path to acquire the missing skills.
4. **Progress check:** Track step completion, what comes next, and how the path updates when goals or skills change.
5. **Agent feature:** Demonstrate validated AI-assisted path adaptation and graceful fallback when an LLM call fails.

## Skill Taxonomy & Domain Boundaries

Maintain a strict distinction across these four concepts:

1. **Official skill identities and taxonomy:** `skills.json` (`id`, `name`, `parent_id`) is the authoritative skill catalog and parent taxonomy. Preserve it unchanged.
2. **Application-defined target competencies:** Target competencies per role, project, or specialization defined in application data/code referencing `skills.json` IDs.
3. **Application-defined learning prerequisites:** Directed prerequisite edges defined by the application; `skills.json` `parent_id` alone is taxonomy grouping, not a full study order.
4. **Hackathon implementation-stack eligibility:** `STACK_TIERS.md` governs competition stack eligibility (`Close`, `Medium`, `Far`) only. **Never use `STACK_TIERS.md` as a learning prerequisite graph.**

## Competition Rules & Engineering Constraints

- **Preserve official challenge artifacts:** Keep `docs/challenge/README.md`, `skills.json`, and `STACK_TIERS.md` completely unchanged.
- **Evolve project documentation honestly:** Update root `README.md` as the project grows (only document commands and behavior that actually exist) and update `.worklog/README.md` incrementally throughout development.
- **No secrets or PII:** Never commit API keys, tokens, `.env` values, client code/data, personal names, emails, machine-specific paths, or account IDs anywhere in code, tests, `.worklog/README.md`, stored app data, or session logs.
- **Decision traceability:** Record finalized choices sequentially (`D1`, `D2`, ...) in `.worklog/README.md` in the same commit as (or before) implementing code, never fabricate commit hashes or record unmade decisions as finalized, keep `.worklog/README.md` under 200 lines, and append `Decision: D<n>` trailers to the last line(s) of matching commit messages.
- **Git history integrity:** Never squash, rebase, or force-push commits.
- **Persistence hygiene:** Store local SQLite runtime databases and sidecar files (`*.db`, `*.sqlite*`, `-wal`, `-shm`, `-journal`) strictly under `data/local/`, excluded from Git.
- **Code quality:** Write small, single-purpose TypeScript modules with strict types, Zod boundary validation, no duplicated per-specialization logic, and Vitest coverage for core flows and LLM failure fallbacks.

## Agent Roles

- **FORGE** (`.agents/FORGE.md`) — implementation, testing, and documentation.
- **SENTINEL** (`.agents/SENTINEL.md`) — independent code review, security/privacy audit, and verification.

## Session Evidence Hygiene

- Public sanitized session evidence lives exclusively at `.worklog/sessions/sanitized/` and must remain trackable by Git.
- Keep raw session transcripts outside the repository (and ensure raw transcript patterns remain ignored by `.gitignore`); never export or publish raw transcripts.
- Any Antigravity-specific raw transcript path (provisionally `<appDataDir>/brain/<conversation-id>/.system_generated/logs/`) must be treated as provisional until verified against the installed tool/extension.
- Sanitize all exported evidence (strip secrets, absolute local paths, usernames, emails, and account/session IDs) and require SENTINEL verification before committing.
