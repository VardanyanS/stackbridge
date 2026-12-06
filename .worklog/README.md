# Work log

Record the decisions that shaped your solution, and why you made them. Pick real choices you had to weigh, not every small step. Judges and reviewers read this alongside your code, demo and agent files.

Keep it short: a few lines per field is enough. Don't put your name or other personal details in this file.

## Linking decisions to your git history

Every decision must be traceable in your commits. Follow these three rules:

1. **Give each decision an ID**: `D1`, `D2`, `D3`, and so on, in the order you make them.
2. **Log it when you make it.** Add the entry to this file in the same commit as the first code that carries the decision out, or in an earlier commit. Don't write the log at the end.
3. **Tag every commit that carries the decision out** with a trailer on the last line of the commit message:

   ```
   Add retry wrapper for outbound HTTP calls

   Decision: D4
   ```

   A commit that carries out more than one decision gets one trailer line per decision.

Don't squash, rebase or force-push your history, because that removes the link between this log and your code.

Check your links before you submit:

```
git log --grep="Decision: D4" --oneline
git log --oneline -- .worklog/README.md
```

The first command should list the commits for that decision. The second should show this file growing over the five days, not appearing in one commit at the end.

## About your build

| | |
|---|---|
| Stack you built in | TypeScript (Node.js 24) |
| Interface (API, CLI, UI, other) | Web UI + HTTP routes (Express 5, EJS, HTML/CSS, minimal client-side JS) |
| Coding agent(s) and model(s) | Antigravity (FORGE & SENTINEL; Gemini; Antigravity Free initially, Google AI Pro after free quota exhaustion) |
| LLM used in the agent feature | OpenRouter (`openrouter/free` — $0.00 runtime cost, separate from coding-agent subscription) |
| Extensions built, if any | None yet |

## Decisions

### D1. Establish dual-agent workflow, starter archive, and session hygiene

- **When:** day 2
- **Area:** agent setup
- **Context:** Needed repeatable agent guardrails, secret/PII exclusions, sanitized evidence rules, and a way to preserve the official starter README while evolving project run documentation.
- **Options considered:** Single-agent workflow modifying root `README.md` ad hoc; dual-agent setup (`FORGE` + `SENTINEL`) archiving the official brief at `docs/challenge/README.md` with explicit `.gitignore` boundaries.
- **Choice:** Dual-agent setup (`AGENTS.md`, `.agents/FORGE.md`, `.agents/SENTINEL.md`), verbatim starter copy at `docs/challenge/README.md`, evolvable root `README.md`, and `.worklog/sessions/sanitized/` for public session evidence.
- **Why:** Independent review catches scope creep and PII leaks early; archiving the starter brief keeps official rules untouched while letting root `README.md` document local setup honestly. Trade-off: small M0 documentation overhead.
- **Agent's role:** FORGE drafted initial config; SENTINEL flagged README contradictions, taxonomy ambiguity, and evidence-path gaps; FORGE applied the M0 corrections and tightened `.gitignore` precedence in M1.
- **Commits:** `0528161`, `d224100`
- **Looking back:** Good structure; tightened `.gitignore` pattern order after SENTINEL review.

### D2. Modular monolith on TypeScript (Node.js 24), Express, EJS, Zod, and Vitest

- **When:** day 2
- **Area:** architecture
- **Context:** Needed an idiomatic TypeScript (Node.js) architecture within the Close distance tier to deliver all five capabilities cleanly on screen without frontend toolchain overhead.
- **Options considered:** CLI-only tool; separate SPA + API server; server-rendered modular monolith with Express, EJS, HTML/CSS, minimal client-side JS, Zod, Vitest, and GitHub Actions CI.
- **Choice:** Modular monolith using strict TypeScript, Node.js 24, Express 5, EJS templates, HTML/CSS, minimal client-side JS, Zod validation, Vitest tests, and GitHub Actions CI.
- **Why:** Server-rendered EJS provides a clear demo UI from a single build and server process while keeping core domain modules independently testable in Vitest. Trade-off: simpler client interactivity than a full SPA.
- **Agent's role:** Project owner selected the stack and architecture; FORGE scaffolded the Express/EJS/Zod/Vitest app and CI workflow in M1.
- **Commits:** `0528161`, `d224100`, `c92c633`, `f3326ab`, `c6ed145`
- **Looking back:** Clean fit; keeping Views and Domain cleanly separated made testing fast.

### D3. Shared learning engine with deterministic baseline and validated AI fallback

- **When:** day 2
- **Area:** architecture
- **Context:** Must serve seven specializations (`ML`, `AI`, `frontend`, `backend`, `full-stack`, `data engineering`, `DevOps`) via one engine without conflating `skills.json` taxonomy, prerequisites, and `STACK_TIERS.md`, and without failing when an LLM call fails.
- **Options considered:** Per-specialization rule sets or LLM-only path generation; one shared engine separating taxonomy, competencies, prerequisites, and stack tiers, with deterministic baseline paths and schema-validated AI adaptation fallback.
- **Choice:** One shared learning engine computing deterministic gap analysis and baseline learning paths across all specializations, paired with validated AI adaptation in M6 that degrades gracefully to the baseline. `STACK_TIERS.md` is excluded from learning prerequisites.
- **Why:** Prevents duplicated track logic, keeps core flows reliable offline or on LLM error, and preserves `skills.json` as canonical taxonomy. Trade-off: application must maintain its own competency and prerequisite mappings.
- **Agent's role:** SENTINEL highlighted taxonomy/prerequisite risks; FORGE implemented `src/domain/presets.ts` and `src/domain/gap-engine.ts` uniformly across all specializations.
- **Commits:** `0528161`, `d224100`, `c92c633`, `f3326ab`, `c6ed145`
- **Looking back:** Single gap algorithm handled all 7 presets + custom goals with zero specialization branching.

### D4. Local SQLite persistence under `data/local/`

- **When:** day 2
- **Area:** data
- **Context:** Needed durable local state for user profiles, gaps, learning paths, and progress checks without external DB dependencies or committing runtime data.
- **Options considered:** In-memory state; flat JSON files; embedded SQLite database under `data/local/` excluded from Git.
- **Choice:** SQLite persistence under `data/local/`, excluded via `.gitignore` along with SQLite sidecar files.
- **Why:** Embedded transactional storage avoids external setup while cleanly supporting progress updates and path re-planning. Trade-off: requires driver selection in M1 (resolved in D5).
- **Agent's role:** Project owner specified SQLite under `data/local/`; FORGE implemented `src/db/sqlite.ts` and enforced `.gitignore` exclusions.
- **Commits:** `0528161`, `d224100`, `c92c633`, `f3326ab`
- **Looking back:** Works reliably across restarts.

### D5. Use Node.js 24 built-in `node:sqlite` (`DatabaseSync`) for persistence

- **When:** day 2
- **Area:** data
- **Context:** Needed an embedded SQLite driver for Node.js 24 on Windows and Linux CI without native C++ build-toolchain failures.
- **Options considered:** `better-sqlite3` (C++ addon); `sqlite3` (async addon); Node.js 24 built-in `node:sqlite` (`DatabaseSync`).
- **Choice:** Built-in `node:sqlite` (`DatabaseSync`) with explicit transactions and WAL mode for file-backed DBs.
- **Why:** Zero extra dependencies and zero `node-gyp` issues while keeping queries synchronous and typed. Trade-off: emits Node's `ExperimentalWarning` unless `--no-warnings=ExperimentalWarning` is passed in `dev`/`start`.
- **Agent's role:** FORGE verified `node:sqlite` on Node 24.14.1, implemented `src/db/sqlite.ts`, and verified restart persistence in Vitest.
- **Commits:** `d224100`, `c92c633`, `f3326ab`
- **Looking back:** Fast and zero install friction.

### D6. Session-scoped profiles with private recovery codes

- **When:** day 2
- **Area:** security
- **Context:** Needed persistent profile recovery across refreshes and server restarts while preventing accidental cross-user access without enterprise auth.
- **Options considered:** Unscoped profile selector by ID; password-based user accounts; `HttpOnly` random session cookie (`sb_session`) paired with a random 64-bit recovery code.
- **Choice:** Random 48-hex-char `sb_session` `HttpOnly; SameSite=Lax` cookie scoping all queries, plus a generated `SB-XXXX-XXXX-XXXX-XXXX` recovery code that rotates the recovered profile to a fresh session token without colliding with active sessions.
- **Why:** Prevents ID enumeration and cross-user leakage without login boilerplate. Trade-off: clearing cookies without noting the recovery code starts a fresh session.
- **Agent's role:** FORGE implemented cookie scoping and recovery in `src/services/profile-service.ts` and `src/web/routes/pages.ts`; SENTINEL caught a recovery collision when an active session recovered another profile, and FORGE added transactional token rotation.
- **Commits:** `d224100`
- **Looking back:** Minimal and demo-friendly.

### D7. Preserve integer `skills.json` IDs and tag extensions with `ext:`

- **When:** day 2
- **Area:** data
- **Context:** Curated presets across ML, AI, Frontend, and Data Engineering needed 4 competencies not present in `skills.json` without fabricating official numeric IDs.
- **Options considered:** Assign synthetic high integers (e.g., `9000+`); omit missing concepts; preserve `skills.json` integer IDs as `official` and namespace the 4 app-defined skills with `ext:` (`officialId: null`).
- **Choice:** Strict Zod + cycle/parent validation of `skills.json` plus 4 explicit `ext:` `application_extension` skills (`ext:model-evaluation`, `ext:llm-evaluation`, `ext:web-accessibility`, `ext:etl-orchestration`).
- **Why:** Keeps official taxonomy integrity unambiguous while supporting realistic cross-domain presets. Trade-off: catalog keys are strings (`"75"` vs `"ext:..."`) at the boundary.
- **Agent's role:** FORGE implemented `src/domain/taxonomy.ts` and `tests/taxonomy.test.ts` validating official taxonomy integrity and extension separation.
- **Commits:** `d224100`
- **Looking back:** Clean separation between official data and app extensions.

### D8. Topological learning-path ordering with curated and fallback templates

- **When:** day 3
- **Area:** architecture
- **Context:** Needed one shared deterministic path generator ordering missing/insufficient targets and transitive prerequisites without LLM dependency or duplicate steps.
- **Options considered:** Severity-sorted flat gap list; LLM-generated path order; Kahn's topological sort over `APPLICATION_PREREQUISITES` with deterministic tie-breakers and curated/fallback task templates.
- **Choice:** Topological sort in `src/domain/path-engine.ts` (3-color cycle/reference validation, `unblocksCount` + name tie-breaking) paired with compact templates in `src/domain/task-templates.ts`.
- **Why:** Guarantees prerequisite-first ordering and reproducible paths across all specializations while omitting external URLs when no curated official doc exists. Trade-off: equal-priority parallel steps sort deterministically by name.
- **Agent's role:** FORGE implemented `path-engine.ts`, `task-templates.ts`, and 6 unit tests covering cycles, transitive prerequisites, and cross-specialization paths.
- **Commits:** `c92c633`, `c6ed145`
- **Looking back:** Cleanly separates learning order from `skills.json` taxonomy and `STACK_TIERS.md`.

### D9. Composite completion identity and revision-checked progress persistence

- **When:** day 3
- **Area:** data
- **Context:** Needed persistent learner-reported progress that survives reorders or title edits, retains history on removed or materially changed requirements (including condition changes at the same `stepKey`), and rejects blocked or stale updates.
- **Options considered:** Wipe completions on replan; key completions by `(profile_id, step_key)` alone; key `learning_step_completions` by `(profile_id, step_key, requirement_hash)` with transactional schema migration and `expectedRevision` checks.
- **Choice:** Persist `learning_paths` (`revision`, `last_change_json`) and `learning_step_completions` with `PRIMARY KEY (profile_id, step_key, requirement_hash)`, transactional migration in `src/db/sqlite.ts`, and identity-scoped mutations in `LearningPathService`.
- **Why:** Prevents new completions at the same `stepKey` from overwriting prior completion history while preserving equivalent progress across reorders and retaining historical records on reopen/removal. Trade-off: step forms carry `expectedRevision`.
- **Agent's role:** FORGE implemented `LearningPathService` and `/path` routes/view; SENTINEL caught the `(profile_id, step_key)` overwrite defect (B2-F01), and FORGE upgraded the primary key, migration, and identity-scoped queries.
- **Commits:** `c92c633`, `f3326ab`, `c6ed145`
- **Looking back:** Prevents subtle overwrite, stale-form, and orphaned-completion bugs.

### D10. OpenRouter free-only provider adapter with zero-cost safeguards

- **When:** day 3
- **Area:** architecture / security
- **Context:** Needed an LLM runtime for M6 with $0.00 API cost and no paid fallback routing or exposed credentials.
- **Options considered:** Paid OpenAI/Gemini APIs; local model weights; OpenRouter `openrouter/free` adapter over native `fetch` with strict model pinning.
- **Choice:** `OpenRouterAdapter` in `src/ai/openrouter-adapter.ts` pinned to `https://openrouter.ai/api/v1/chat/completions` and `openrouter/free`, reading `OPENROUTER_API_KEY` from env, enforcing `max_tokens: 4096`, `reasoning.effort: 'low'`, `require_parameters: true`, strict JSON schema, timeout cancellation, no auto-retries, and safe non-sensitive diagnostics (duration, model, finish reason, usage, failure category).
- **Why:** Guarantees zero runtime spend, keeps the app functional when unconfigured, and enables diagnosing free-pool truncation/rate limits without logging secrets or prompts. Trade-off: free-pool latency/rate-limit variability handled via graceful fallback.
- **Agent's role:** Project owner verified live `openrouter/free` behavior; FORGE built `OpenRouterAdapter` with dependency injection and mocked failure tests.
- **Commits:** `f3326ab`
- **Looking back:** Clean isolation between runtime zero-cost adapter and paid coding-agent subscription.

### D11. Validated AI proposal preview/apply with deterministic failure recovery

- **When:** day 3
- **Area:** architecture / data
- **Context:** Live testing on `openrouter/free` showed full-path generation (`stepAdaptations` for every step) truncated (`finish_reason: "length"`), while AI adaptation must still tailor paths safely without breaking prerequisites or weakening requirements.
- **Options considered:** Full-path generation across all steps; chat-only advice; compact sparse diff contract (`priorityOrder` + up to 4 concise `stepEdits`) with server-side deterministic reconstruction and `ai_proposals` preview/apply.
- **Choice:** Sparse Zod schema (`AiSparseProposalSchema`, max 4 `stepEdits`, short bounded strings, optional `priorityOrder`) reconstructed on the server and protected in `ai_proposals` by `proposalDigest`, `baseRevision`, and a SHA-256 `progress_fingerprint` over step keys, hashes, and completion states (`409` on staleness).
- **Why:** Cuts output tokens sharply so free models finish cleanly, preserves unchanged fields/completion conditions by default, and blocks stale proposals even when step completions change without incrementing `revision`. Trade-off: caps per-proposal step edits at 4.
- **Agent's role:** Owner caught live truncation on `openrouter/free` and SENTINEL caught completion-staleness; FORGE implemented sparse diff reconstruction and progress-fingerprint verification with regression tests.
- **Commits:** `f3326ab`
- **Looking back:** Sparse diffs fit `openrouter/free` budgets while keeping deterministic core 100% intact.

### D12. Blueprint Slate UX, roadmap visibility, and curated educational content

- **When:** day 4 (M7)
- **Area:** product UX / curriculum content
- **Context:** Accepted M1–M6 baseline (`f3326ab`) passed all capability checks but started at `/profile`, displayed raw recovery codes, showed `100%` on empty targets, lacked stage/unlock roadmap cues and AI Before/After comparison, and covered 23 curated skills.
- **Options considered:** Heavy frontend JS framework with client-side charts; static SSR Blueprint/Editorial Slate UI refinements with progressive native DOM/CSS controls and expanded server-rendered domain content.
- **Choice:** Added SSR Blueprint/Slate landing page (`/`), presentation-masked recovery code (`SB-••••-••••-••••-XXXX`) with Reveal/Copy, synthetic quick-fill demos, `0%` / `No targets` empty-target fix, topological `stage` depth + `Requires`/`Unlocks` chips, curated exercises for 39 skills (`CURATED_SKILL_COUNT`), and side-by-side AI `Before`/`After` diffs.
- **Why:** Improves demo clarity, screen-sharing safety, accessibility, and curriculum depth across all specializations without new dependencies or altering M1–M6 persistence/security invariants. Trade-off: changing curated completion strings creates new `requirementHash` values, intentionally preserving older completions in history.
- **Agent's role:** FORGE proposed and implemented M7 UI/content refinements; independently accepted by SENTINEL (43/43 tests passed).
- **Commits:** `c6ed145`

## Anything else

- All M1–M7 features run cleanly offline (`$0.00` runtime spend; openrouter/free tested live by owner on `f3326ab`, mocked in Vitest); coding assistance used the owner's Google AI Pro subscription.
