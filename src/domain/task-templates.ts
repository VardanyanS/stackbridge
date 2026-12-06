import type { LearningResource, ProficiencyLevel, SkillNode } from './types.js';
import { getProficiencyLabel } from './types.js';

export interface SkillTaskTemplate {
  objectivePrefix: string;
  practicalTask: string;
  completionCondition: string;
  estimatedHoursByDelta: readonly [string, string, string, string];
  resource: LearningResource | null;
}

/**
 * Compact configuration-driven task templates with reviewed official documentation links.
 * Effort strings are approximate planning guides, not validated learning-time measurements.
 */
const CURATED_TEMPLATES: Readonly<Record<string, SkillTaskTemplate>> = {
  '75': {
    objectivePrefix: 'Write structured, typed Python modules and automated checks',
    practicalTask: 'Build a CLI or data-processing module in Python using virtual environments, type hints, and pytest.',
    completionCondition: 'Deliver a working Python package with passing pytest unit tests and clean dependency manifest.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–10 hrs (approx.)', '10–14 hrs (approx.)'],
    resource: { title: 'Python Official Tutorial', url: 'https://docs.python.org/3/tutorial/', source: 'official_docs' }
  },
  '7': {
    objectivePrefix: 'Master core JavaScript execution, async control flow, and ES modules',
    practicalTask: 'Implement an async data-fetching and transformation script handling errors, Promises, and array transforms.',
    completionCondition: 'Pass automated checks covering async/await error handling and pure data transformations.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–10 hrs (approx.)', '10–14 hrs (approx.)'],
    resource: {
      title: 'MDN JavaScript Guide',
      url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide',
      source: 'official_docs'
    }
  },
  '26': {
    objectivePrefix: 'Apply strict TypeScript types, narrowing, and schema-safe boundaries',
    practicalTask: 'Refactor a JavaScript module to strict TypeScript (`strict: true`) with discriminated unions and typed interfaces.',
    completionCondition: 'Compile cleanly with `tsc --noEmit` under strict mode without `any` escape hatches.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)'],
    resource: {
      title: 'TypeScript Handbook',
      url: 'https://www.typescriptlang.org/docs/handbook/intro.html',
      source: 'official_docs'
    }
  },
  '33': {
    objectivePrefix: 'Build non-blocking Node.js services with native modules and process safety',
    practicalTask: 'Create a Node.js HTTP or file-processing service handling streams, environment config, and graceful shutdown.',
    completionCondition: 'Demonstrate clean startup, signal handling, and passing integration tests on Node.js.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–13 hrs (approx.)'],
    resource: {
      title: 'Node.js Official Learn Guide',
      url: 'https://nodejs.org/en/learn/getting-started/introduction-to-nodejs',
      source: 'official_docs'
    }
  },
  '49': {
    objectivePrefix: 'Structure Express.js routing, validation middleware, and error handlers',
    practicalTask: 'Build an Express router with typed request validation, centralized error handling, and HTTP status tests.',
    completionCondition: 'Verify valid and invalid requests return expected status codes and payloads.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: {
      title: 'Express.js Documentation',
      url: 'https://expressjs.com/en/starter/installing.html',
      source: 'official_docs'
    }
  },
  '21': {
    objectivePrefix: 'Author semantic HTML5 documents and accessible form structures',
    practicalTask: 'Build a multi-section form page using semantic landmarks, explicit `<label>` bindings, and native validation.',
    completionCondition: 'Verify keyboard-only form completion and valid semantic structure.',
    estimatedHoursByDelta: ['1–2 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–8 hrs (approx.)'],
    resource: {
      title: 'MDN HTML Reference',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTML',
      source: 'official_docs'
    }
  },
  '22': {
    objectivePrefix: 'Implement responsive CSS Grid/Flexbox layouts and accessible contrast',
    practicalTask: 'Style a responsive dashboard and form workflow across desktop and mobile viewports using CSS custom properties.',
    completionCondition: 'Confirm zero horizontal overflow at 375px and 1280px viewports with visible focus rings.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)'],
    resource: {
      title: 'MDN CSS Documentation',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS',
      source: 'official_docs'
    }
  },
  '9': {
    objectivePrefix: 'Build composable React.js components with predictable state and hooks',
    practicalTask: 'Create a stateful filterable list/form component in React with derived state and component unit tests.',
    completionCondition: 'Demonstrate interactive filtering, state updates, and passing component tests.',
    estimatedHoursByDelta: ['3–4 hrs (approx.)', '4–7 hrs (approx.)', '7–10 hrs (approx.)', '10–15 hrs (approx.)'],
    resource: { title: 'React Official Docs', url: 'https://react.dev/learn', source: 'official_docs' }
  },
  '92': {
    objectivePrefix: 'Write relational SQL schemas, joins, aggregations, and constraints',
    practicalTask: 'Design normalized tables with foreign keys and write multi-table JOIN + GROUP BY analytical queries.',
    completionCondition: 'Execute schema creation and queries returning verified counts and integrity constraints.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)'],
    resource: {
      title: 'PostgreSQL SQL Tutorial',
      url: 'https://www.postgresql.org/docs/current/tutorial-sql.html',
      source: 'official_docs'
    }
  },
  '14': {
    objectivePrefix: 'Operate PostgreSQL schemas, indexes, and transactional queries',
    practicalTask: 'Model application entities in PostgreSQL with migrations, indexes, and `EXPLAIN ANALYZE` query inspection.',
    completionCondition: 'Demonstrate transactional writes and indexed query plans on sample data.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–13 hrs (approx.)'],
    resource: {
      title: 'PostgreSQL Documentation',
      url: 'https://www.postgresql.org/docs/current/',
      source: 'official_docs'
    }
  },
  '277': {
    objectivePrefix: 'Use embedded SQLite transactions, foreign keys, and WAL persistence',
    practicalTask: 'Implement an embedded SQLite repository with schema initialization, prepared statements, and restart recovery tests.',
    completionCondition: 'Verify persisted state survives DB close and reopen without data loss.',
    estimatedHoursByDelta: ['1–3 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–8 hrs (approx.)'],
    resource: { title: 'SQLite Documentation', url: 'https://sqlite.org/docs.html', source: 'official_docs' }
  },
  '13': {
    objectivePrefix: 'Containerize applications reproducibly using Dockerfiles and Compose',
    practicalTask: 'Write a multi-stage Dockerfile and healthcheck configuration for a local service.',
    completionCondition: 'Build and run the container locally and confirm `/health` responds cleanly.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–11 hrs (approx.)'],
    resource: { title: 'Docker Get Started', url: 'https://docs.docker.com/get-started/', source: 'official_docs' }
  },
  '88': {
    objectivePrefix: 'Deploy and troubleshoot Kubernetes workloads, services, and probes',
    practicalTask: 'Author Deployment, Service, and readiness/liveness manifests and verify rollout behavior on a local cluster.',
    completionCondition: 'Confirm pods pass readiness probes and survive a rolling update without dropped traffic.',
    estimatedHoursByDelta: ['3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)', '12–16 hrs (approx.)'],
    resource: {
      title: 'Kubernetes Tutorials',
      url: 'https://kubernetes.io/docs/tutorials/kubernetes-basics/',
      source: 'official_docs'
    }
  },
  '152': {
    objectivePrefix: 'Provision declarative cloud infrastructure with Terraform state management',
    practicalTask: 'Write modular Terraform configuration with variables, outputs, and remote/local plan inspection.',
    completionCondition: 'Run `terraform validate` and `terraform plan` cleanly with zero drift.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–13 hrs (approx.)'],
    resource: {
      title: 'HashiCorp Terraform Docs',
      url: 'https://developer.hashicorp.com/terraform/docs',
      source: 'official_docs'
    }
  },
  '233': {
    objectivePrefix: 'Maintain clean Git history, branching, and traceable commits',
    practicalTask: 'Practice feature branching, interactive status inspection, conflict resolution, and structured commit trailers.',
    completionCondition: 'Complete a clean merge/PR workflow with verified commit history.',
    estimatedHoursByDelta: ['1–2 hrs (approx.)', '2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)'],
    resource: { title: 'Git Reference Documentation', url: 'https://git-scm.com/doc', source: 'official_docs' }
  },
  '1183': {
    objectivePrefix: 'Automate build, typecheck, and test gates using GitHub Actions',
    practicalTask: 'Configure a workflow YAML running dependency install, lint/typecheck, test suite, and build on push.',
    completionCondition: 'Observe a green CI workflow run triggered by a commit.',
    estimatedHoursByDelta: ['1–2 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–8 hrs (approx.)'],
    resource: {
      title: 'GitHub Actions Docs',
      url: 'https://docs.github.com/en/actions',
      source: 'official_docs'
    }
  },
  '17': {
    objectivePrefix: 'Configure core AWS compute, IAM least privilege, and storage primitives',
    practicalTask: 'Map a service architecture onto IAM roles, object storage, and compute targets using least-privilege policies.',
    completionCondition: 'Document and validate a scoped IAM policy and deployment blueprint.',
    estimatedHoursByDelta: ['3–4 hrs (approx.)', '4–7 hrs (approx.)', '7–11 hrs (approx.)', '11–15 hrs (approx.)'],
    resource: { title: 'AWS Documentation', url: 'https://docs.aws.amazon.com/', source: 'official_docs' }
  },
  '134': {
    objectivePrefix: 'Build Grafana dashboards and actionable SLI/SLO alert rules',
    practicalTask: 'Create a dashboard tracking request latency, error rate, and saturation with threshold alerts.',
    completionCondition: 'Verify dashboard panels render metrics and alert conditions trigger on synthetic spikes.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: {
      title: 'Grafana Documentation',
      url: 'https://grafana.com/docs/grafana/latest/',
      source: 'official_docs'
    }
  },
  '167': {
    objectivePrefix: 'Perform vectorized array operations and broadcasting in NumPy',
    practicalTask: 'Replace nested Python loops with vectorized NumPy matrix and statistical operations on synthetic arrays.',
    completionCondition: 'Verify numerical equivalence and benchmark speedup against loop baselines.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: {
      title: 'NumPy Beginner Guide',
      url: 'https://numpy.org/doc/stable/user/absolute_beginners.html',
      source: 'official_docs'
    }
  },
  '173': {
    objectivePrefix: 'Clean, join, and aggregate tabular datasets using Pandas',
    practicalTask: 'Load synthetic CSV/JSON datasets, handle missing values, group aggregations, and export clean features.',
    completionCondition: 'Produce reproducible summary metrics and schema-checked output frames.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–11 hrs (approx.)'],
    resource: {
      title: 'Pandas Getting Started',
      url: 'https://pandas.pydata.org/docs/getting_started/intro_tutorials/index.html',
      source: 'official_docs'
    }
  },
  '521': {
    objectivePrefix: 'Write reliable end-to-end browser tests with Playwright',
    practicalTask: 'Author Playwright specs testing form validation, navigation, and persistence across page reloads.',
    completionCondition: 'Execute headless Playwright suite cleanly with zero flaky selectors.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: { title: 'Playwright Documentation', url: 'https://playwright.dev/docs/intro', source: 'official_docs' }
  },
  '558': {
    objectivePrefix: 'Integrate LLM APIs with structured outputs, timeouts, and error handling',
    practicalTask: 'Implement an API client wrapper with request timeouts, schema validation, and deterministic fallback.',
    completionCondition: 'Prove both valid response parsing and graceful fallback under simulated provider failure.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: {
      title: 'OpenAI API Overview',
      url: 'https://platform.openai.com/docs/overview',
      source: 'official_docs'
    }
  },
  '612': {
    objectivePrefix: 'Compose retrieval and structured prompt workflows using LangChain',
    practicalTask: 'Build a small retrieval-and-output-parser chain with deterministic test doubles.',
    completionCondition: 'Verify chain output conforms to target schema across valid and empty retrieval cases.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–11 hrs (approx.)'],
    resource: {
      title: 'LangChain Documentation',
      url: 'https://python.langchain.com/docs/introduction/',
      source: 'official_docs'
    }
  },
  '559': {
    objectivePrefix: 'Design structured prompts with explicit constraints, schemas, and edge-case tests',
    practicalTask: 'Create a versioned prompt specification producing strict JSON outputs across 5 representative edge cases.',
    completionCondition: 'Verify all 5 prompt test cases pass schema validation without manual post-editing.',
    estimatedHoursByDelta: ['1–3 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)'],
    resource: null
  },
  '1319': {
    objectivePrefix: 'Build retrieval-augmented generation (RAG) chunking, indexing, and grounding checks',
    practicalTask: 'Implement a document chunker and top-k retriever feeding grounded context snippets into a QA pipeline.',
    completionCondition: 'Demonstrate cited retrieval hits on known queries and an explicit empty-context fallback.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–10 hrs (approx.)', '10–14 hrs (approx.)'],
    resource: null
  },
  '221': {
    objectivePrefix: 'Understand HTTP request/response semantics, status codes, and API contracts',
    practicalTask: 'Document and test an HTTP endpoint contract covering headers, query parameters, and 2xx/4xx status codes.',
    completionCondition: 'Verify automated contract checks pass for valid requests, missing fields, and unknown resources.',
    estimatedHoursByDelta: ['1–2 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–8 hrs (approx.)'],
    resource: {
      title: 'MDN HTTP Overview',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview',
      source: 'official_docs'
    }
  },
  '377': {
    objectivePrefix: 'Design resource-oriented REST APIs with consistent validation and error shapes',
    practicalTask: 'Implement CRUD REST endpoints with Zod input validation, pagination, and deterministic error payloads.',
    completionCondition: 'Pass integration tests covering create, read, update, delete, and 400/404 validation paths.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–11 hrs (approx.)'],
    resource: {
      title: 'MDN HTTP Request Methods',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Methods',
      source: 'official_docs'
    }
  },
  '1574': {
    objectivePrefix: 'Architect production AI features with bounded budgets, validation, and fallbacks',
    practicalTask: 'Wrap an AI workflow with timeout cancellation, schema verification, and deterministic fallback behavior.',
    completionCondition: 'Verify automated tests pass for valid outputs, timeouts, empty responses, and malformed JSON.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–7 hrs (approx.)', '7–11 hrs (approx.)', '11–15 hrs (approx.)'],
    resource: null
  },
  '385': {
    objectivePrefix: 'Train and validate supervised machine learning models with clean data splits',
    practicalTask: 'Build a reproducible training pipeline with train/validation/test splits, baseline comparison, and feature scaling.',
    completionCondition: 'Report held-out validation metrics beating a naive baseline with zero data leakage.',
    estimatedHoursByDelta: ['3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)', '12–18 hrs (approx.)'],
    resource: null
  },
  '179': {
    objectivePrefix: 'Engineer reliable batch/streaming data pipelines with schema and quality checks',
    practicalTask: 'Build an idempotent ingestion and transformation pipeline that validates schemas and quarantines bad records.',
    completionCondition: 'Re-run the pipeline twice on identical input and verify identical outputs with zero duplicate rows.',
    estimatedHoursByDelta: ['3–4 hrs (approx.)', '4–7 hrs (approx.)', '7–10 hrs (approx.)', '10–14 hrs (approx.)'],
    resource: null
  },
  '204': {
    objectivePrefix: 'Navigate Linux filesystems, permissions, processes, and service logs confidently',
    practicalTask: 'Diagnose a failing local service using process inspection, file permissions, environment vars, and log filtering.',
    completionCondition: 'Document exact CLI steps resolving permission, port, and process-state checks cleanly.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–12 hrs (approx.)'],
    resource: null
  },
  '97': {
    objectivePrefix: 'Write defensive Bash automation scripts with strict error handling',
    practicalTask: 'Write a POSIX/Bash automation script using `set -euo pipefail`, argument validation, and clean exit codes.',
    completionCondition: 'Verify script handles missing arguments and failing subcommands without silent continuation.',
    estimatedHoursByDelta: ['1–3 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)'],
    resource: {
      title: 'GNU Bash Manual',
      url: 'https://www.gnu.org/software/bash/manual/bash.html',
      source: 'official_docs'
    }
  },
  '1203': {
    objectivePrefix: 'Verify and scope JSON Web Tokens (JWT) securely without trust-boundary pitfalls',
    practicalTask: 'Implement JWT signing and verification checking algorithm allowlists, expiration (`exp`), and audience (`aud`).',
    completionCondition: 'Pass unit tests rejecting expired, tampered, and `alg: none` tokens.',
    estimatedHoursByDelta: ['1–2 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–8 hrs (approx.)'],
    resource: {
      title: 'RFC 7519 (JSON Web Token)',
      url: 'https://datatracker.ietf.org/doc/html/rfc7519',
      source: 'official_docs'
    }
  },
  '113': {
    objectivePrefix: 'Build server-rendered and typed full-stack routes in Next.js',
    practicalTask: 'Implement a Next.js App Router page with server data loading, form mutation, and typed route handlers.',
    completionCondition: 'Build the production bundle cleanly (`next build`) with zero TypeScript errors.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–13 hrs (approx.)'],
    resource: {
      title: 'Next.js Documentation',
      url: 'https://nextjs.org/docs',
      source: 'official_docs'
    }
  },
  '5': {
    objectivePrefix: 'Model MySQL schemas, indexes, and transactional queries cleanly',
    practicalTask: 'Create a normalized MySQL schema with foreign keys, composite indexes, and transactional updates.',
    completionCondition: 'Verify `EXPLAIN` index usage and transactional rollback behavior on constraint errors.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–12 hrs (approx.)'],
    resource: {
      title: 'MySQL Reference Manual',
      url: 'https://dev.mysql.com/doc/',
      source: 'official_docs'
    }
  },
  'ext:model-evaluation': {
    objectivePrefix: 'Measure model generalization, calibration, and slice performance systematically',
    practicalTask: 'Build an evaluation harness tracking confusion matrices, precision/recall slices, and baseline regression thresholds.',
    completionCondition: 'Produce a reproducible evaluation report flagging any metric regression below baseline.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–8 hrs (approx.)', '8–11 hrs (approx.)'],
    resource: null
  },
  'ext:llm-evaluation': {
    objectivePrefix: 'Test LLM prompts and structured outputs against deterministic regression suites',
    practicalTask: 'Create an eval fixture suite verifying strict JSON schema compliance, timeout handling, and fallback outputs.',
    completionCondition: 'Execute automated eval checks across valid, empty, truncated, and malformed mock responses.',
    estimatedHoursByDelta: ['2–3 hrs (approx.)', '3–5 hrs (approx.)', '5–7 hrs (approx.)', '7–10 hrs (approx.)'],
    resource: null
  },
  'ext:web-accessibility': {
    objectivePrefix: 'Implement keyboard-accessible, screen-reader-friendly WCAG UI patterns',
    practicalTask: 'Audit a multi-form web workflow for semantic landmarks, label associations, focus rings, and contrast ratios.',
    completionCondition: 'Complete every interactive control using keyboard only and verify accessible names/status regions.',
    estimatedHoursByDelta: ['1–3 hrs (approx.)', '2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)'],
    resource: {
      title: 'W3C WCAG Overview',
      url: 'https://www.w3.org/WAI/standards-guidelines/wcag/',
      source: 'official_docs'
    }
  },
  'ext:etl-orchestration': {
    objectivePrefix: 'Orchestrate idempotent data workflows with retries, backfills, and alerting',
    practicalTask: 'Define a multi-step DAG with explicit upstream dependencies, retry policies, and date-partitioned backfills.',
    completionCondition: 'Simulate a mid-pipeline task failure, retry cleanly, and verify zero duplicate target records.',
    estimatedHoursByDelta: ['2–4 hrs (approx.)', '4–6 hrs (approx.)', '6–9 hrs (approx.)', '9–12 hrs (approx.)'],
    resource: null
  }
};

export const CURATED_SKILL_COUNT = Object.keys(CURATED_TEMPLATES).length;

const DEFAULT_EFFORT_BY_DELTA: readonly [string, string, string, string] = [
  '2–3 hrs (approx.)',
  '4–6 hrs (approx.)',
  '6–10 hrs (approx.)',
  '10–14 hrs (approx.)'
];

export interface RenderedStepTemplate {
  title: string;
  learningObjective: string;
  practicalTask: string;
  completionCondition: string;
  estimatedEffort: string;
  resource: LearningResource | null;
}

export function resolveStepTemplate(
  skill: SkillNode,
  currentLevel: number,
  targetLevel: ProficiencyLevel
): RenderedStepTemplate {
  const delta = Math.max(1, Math.min(4, targetLevel - currentLevel));
  const deltaIndex = (delta - 1) as 0 | 1 | 2 | 3;
  const targetLabel = getProficiencyLabel(targetLevel, false);
  const currentLabel = getProficiencyLabel(currentLevel, currentLevel > 0);
  const curated = CURATED_TEMPLATES[skill.id];

  if (curated) {
    return {
      title: `${skill.name} -> ${targetLabel}`,
      learningObjective: `${curated.objectivePrefix} to advance from ${currentLabel} to ${targetLabel}.`,
      practicalTask: curated.practicalTask,
      completionCondition: curated.completionCondition,
      estimatedEffort: curated.estimatedHoursByDelta[deltaIndex],
      resource: curated.resource
    };
  }

  // Documented taxonomy-aware fallback template for skills without a curated entry.
  // Never fabricates external documentation URLs.
  const domainGroup = skill.taxonomyPath[0] ?? skill.name;
  return {
    title: `${skill.name} -> ${targetLabel}`,
    learningObjective: `Develop ${skill.name} capability from ${currentLabel} to ${targetLabel} within ${domainGroup} (${skill.taxonomyPath.join(' > ')}).`,
    practicalTask: `Build a small, verifiable ${skill.name} exercise scoped to ${domainGroup} workflows and aligned with ${targetLabel} practice.`,
    completionCondition: `Complete a reproducible ${skill.name} artifact with automated checks or documented verification confirming ${targetLabel} readiness.`,
    estimatedEffort: DEFAULT_EFFORT_BY_DELTA[deltaIndex],
    resource: null
  };
}
