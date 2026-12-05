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
| Stack you built in | TypeScript (Node.js) |
| Interface (API, CLI, UI, other) | Web UI + HTTP API (Express, EJS, HTML/CSS, minimal JS — planned) |
| Coding agent(s) and model(s) | Antigravity (FORGE & SENTINEL; Gemini) |
| LLM used in the agent feature | TBD (to be finalized in M6) |
| Extensions built, if any | None yet |

## Decisions

### D1. Establish dual-agent workflow, starter archive, and session hygiene

- **When:** day 2
- **Area:** agent setup
- **Context:** Needed repeatable agent guardrails, secret/PII exclusions, sanitized evidence rules, and a way to preserve the official starter README while evolving project run documentation.
- **Options considered:** Single-agent workflow modifying root `README.md` ad hoc; dual-agent setup (`FORGE` + `SENTINEL`) archiving the official brief at `docs/challenge/README.md` with explicit `.gitignore` boundaries.
- **Choice:** Dual-agent setup (`AGENTS.md`, `.agents/FORGE.md`, `.agents/SENTINEL.md`), verbatim starter copy at `docs/challenge/README.md`, evolvable root `README.md`, and `.worklog/sessions/sanitized/` for public session evidence.
- **Why:** Independent review catches scope creep and PII leaks early; archiving the starter brief keeps official rules untouched while letting root `README.md` document local setup honestly. Trade-off: small M0 documentation overhead.
- **Agent's role:** FORGE drafted initial config; SENTINEL flagged README contradictions, taxonomy ambiguity, and evidence-path gaps; FORGE applied the M0 corrections.
- **Commits:** pending initial M0 commit
- **Looking back:** TBD as development progresses.

### D2. Modular monolith on TypeScript (Node.js 24), Express, EJS, Zod, and Vitest

- **When:** day 2
- **Area:** architecture
- **Context:** Needed an idiomatic TypeScript (Node.js) architecture within the Close distance tier to deliver all five capabilities cleanly on screen without frontend toolchain overhead.
- **Options considered:** CLI-only tool; separate SPA + API server; server-rendered modular monolith with Express, EJS, HTML/CSS, minimal client-side JS, Zod, Vitest, and GitHub Actions CI.
- **Choice:** Modular monolith using strict TypeScript, Node.js 24, Express, EJS, HTML/CSS, minimal client-side JS, Zod validation, Vitest tests, and GitHub Actions for basic CI.
- **Why:** Server-rendered EJS provides a clear demo UI from a single build and server process while keeping core domain modules independently testable in Vitest. Trade-off: simpler client interactivity than a full SPA.
- **Agent's role:** Project owner selected the stack and architecture; FORGE codified the boundaries in `AGENTS.md` and `README.md` ahead of M1 scaffolding.
- **Commits:** pending initial M0 commit
- **Looking back:** TBD as development progresses.

### D3. Shared learning engine with deterministic baseline and validated AI fallback

- **When:** day 2
- **Area:** architecture
- **Context:** Must serve seven specializations (`ML`, `AI`, `frontend`, `backend`, `full-stack`, `data engineering`, `DevOps`) via one engine without conflating `skills.json` taxonomy, prerequisites, and `STACK_TIERS.md`, and without failing when an LLM call fails.
- **Options considered:** Per-specialization rule sets or LLM-only path generation; one shared engine separating taxonomy, competencies, prerequisites, and stack tiers, with deterministic baseline paths and schema-validated AI adaptation fallback.
- **Choice:** One shared learning engine computing deterministic gap analysis and baseline learning paths across all seven specializations, paired with validated AI adaptation that degrades gracefully to the deterministic baseline. `STACK_TIERS.md` is excluded from learning prerequisites.
- **Why:** Prevents duplicated track logic, keeps core flows reliable offline or on LLM error, and preserves `skills.json` as canonical taxonomy. Trade-off: application must maintain its own competency and prerequisite mappings.
- **Agent's role:** SENTINEL highlighted the risk of treating `skills.json` `parent_id` or `STACK_TIERS.md` as prerequisites; FORGE documented the four-way boundary in `AGENTS.md` and `README.md`.
- **Commits:** pending initial M0 commit
- **Looking back:** TBD as development progresses.

### D4. Local SQLite persistence under `data/local/`

- **When:** day 2
- **Area:** data
- **Context:** Needed durable local state for user profiles, gaps, learning paths, and progress checks without external DB dependencies or committing runtime data.
- **Options considered:** In-memory state; flat JSON files; embedded SQLite database under `data/local/` excluded from Git.
- **Choice:** SQLite persistence under `data/local/`, excluded via `.gitignore` along with SQLite sidecar files.
- **Why:** Embedded transactional storage avoids external setup while cleanly supporting progress updates and path re-planning. Trade-off: requires selecting a Node.js 24-compatible SQLite driver in M1.
- **Agent's role:** Project owner specified SQLite under `data/local/`; FORGE added directory and sidecar exclusions to `.gitignore`.
- **Commits:** pending initial M0 commit
- **Looking back:** TBD as development progresses.

## Anything else

- M0 establishes governance, starter preservation, and architectural guardrails only; runtime LLM provider selection is deferred to M6.
