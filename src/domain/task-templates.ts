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
  }
};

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

  // Documented deterministic fallback template for skills without a curated entry.
  // Never fabricates external documentation URLs.
  return {
    title: `${skill.name} -> ${targetLabel}`,
    learningObjective: `Develop ${skill.name} capability from ${currentLabel} to ${targetLabel} (${skill.taxonomyPath.join(' > ')}).`,
    practicalTask: `Design and implement a focused practice exercise applying ${skill.name} to a realistic task aligned with ${targetLabel} expectations.`,
    completionCondition: `Complete a reproducible ${skill.name} deliverable with verification notes or automated checks confirming ${targetLabel} readiness.`,
    estimatedEffort: DEFAULT_EFFORT_BY_DELTA[deltaIndex],
    resource: null
  };
}
