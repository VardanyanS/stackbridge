import type { GoalPreset, PrerequisiteRequirement, SkillCatalog, Specialization } from './types.js';

/**
 * Application-defined learning prerequisites.
 * Kept strictly separate from skills.json parent_id taxonomy grouping and never derived from STACK_TIERS.md.
 */
export const APPLICATION_PREREQUISITES: Readonly<Record<string, readonly PrerequisiteRequirement[]>> = {
  '14': [{ skillId: '92', minLevel: 2 }], // PostgreSQL <- SQL
  '5': [{ skillId: '92', minLevel: 2 }], // MySQL <- SQL
  '26': [{ skillId: '7', minLevel: 2 }], // TypeScript <- JavaScript
  '33': [{ skillId: '7', minLevel: 2 }], // Node.js <- JavaScript
  '49': [
    { skillId: '33', minLevel: 2 },
    { skillId: '221', minLevel: 1 }
  ], // Express.js <- Node.js, API
  '9': [
    { skillId: '7', minLevel: 2 },
    { skillId: '21', minLevel: 2 },
    { skillId: '22', minLevel: 2 }
  ], // React.js <- JavaScript, HTML, CSS
  '113': [
    { skillId: '9', minLevel: 2 },
    { skillId: '33', minLevel: 2 }
  ], // Next.js <- React.js, Node.js
  '1574': [
    { skillId: '75', minLevel: 2 },
    { skillId: '221', minLevel: 2 }
  ], // AI Engineering <- Python, API
  '612': [
    { skillId: '75', minLevel: 2 },
    { skillId: '558', minLevel: 1 }
  ], // LangChain <- Python, OpenAI API
  '1319': [
    { skillId: '559', minLevel: 2 },
    { skillId: '221', minLevel: 2 }
  ], // RAG <- Prompt Engineering, API
  'ext:llm-evaluation': [{ skillId: '559', minLevel: 2 }],
  '173': [{ skillId: '75', minLevel: 2 }], // Pandas <- Python
  '167': [{ skillId: '75', minLevel: 2 }], // NumPy <- Python
  '385': [
    { skillId: '75', minLevel: 2 },
    { skillId: '167', minLevel: 2 }
  ], // Machine Learning <- Python, NumPy
  'ext:model-evaluation': [{ skillId: '385', minLevel: 2 }],
  '179': [
    { skillId: '75', minLevel: 2 },
    { skillId: '92', minLevel: 2 }
  ], // Data Engineering <- Python, SQL
  'ext:etl-orchestration': [
    { skillId: '179', minLevel: 2 },
    { skillId: '92', minLevel: 2 }
  ],
  '88': [
    { skillId: '13', minLevel: 2 },
    { skillId: '204', minLevel: 2 }
  ], // Kubernetes <- Docker, Linux
  '152': [
    { skillId: '17', minLevel: 2 },
    { skillId: '204', minLevel: 1 }
  ], // Terraform <- AWS, Linux
  '377': [{ skillId: '221', minLevel: 1 }] // REST API <- API
};

export const GOAL_PRESETS: readonly GoalPreset[] = [
  {
    id: 'ml-engineer-role',
    title: 'Machine Learning Engineer (Role)',
    specialization: 'ml_engineering',
    goalType: 'role',
    summary: 'Core Python data stack, supervised modeling, SQL querying, containerization, and model evaluation.',
    competencies: [
      { skillId: '75', targetLevel: 3, rationale: 'Primary implementation language for ML workflows and pipelines.' },
      { skillId: '167', targetLevel: 3, rationale: 'Vectorized numerical computation underlying ML algorithms.' },
      { skillId: '173', targetLevel: 3, rationale: 'Feature preparation and tabular dataset inspection.' },
      { skillId: '385', targetLevel: 3, rationale: 'Core model training, regularization, and feature selection.' },
      { skillId: 'ext:model-evaluation', targetLevel: 2, rationale: 'Validate generalization and catch leakage before deployment.' },
      { skillId: '92', targetLevel: 2, rationale: 'Extract and join training datasets from relational stores.' },
      { skillId: '13', targetLevel: 2, rationale: 'Package reproducible training and inference environments.' },
      { skillId: '233', targetLevel: 2, rationale: 'Version control for code and experiment configs.' }
    ]
  },
  {
    id: 'ai-engineer-role',
    title: 'AI Systems Engineer (Role)',
    specialization: 'ai_engineering',
    goalType: 'role',
    summary: 'Production LLM integration, prompt engineering, RAG pipelines, orchestration, and structured evals.',
    competencies: [
      { skillId: '75', targetLevel: 3, rationale: 'Standard ecosystem for AI orchestration and evaluation scripts.' },
      { skillId: '1574', targetLevel: 3, rationale: 'End-to-end architecture for reliable LLM-backed features.' },
      { skillId: '559', targetLevel: 3, rationale: 'Structured prompting, schema adherence, and failure-mode control.' },
      { skillId: '1319', targetLevel: 3, rationale: 'Retrieval-augmented generation for grounded domain answers.' },
      { skillId: '558', targetLevel: 2, rationale: 'API-level tool calling, retries, and structured outputs.' },
      { skillId: '612', targetLevel: 2, rationale: 'Composable retrieval and chain abstractions where appropriate.' },
      { skillId: '377', targetLevel: 2, rationale: 'Expose and consume AI capabilities cleanly over HTTP.' },
      { skillId: 'ext:llm-evaluation', targetLevel: 2, rationale: 'Verify output schemas, latency budgets, and fallback behavior.' }
    ]
  },
  {
    id: 'ai-rag-project',
    title: 'Ship a Grounded RAG Service (Project)',
    specialization: 'ai_engineering',
    goalType: 'project',
    summary: 'Focused project milestone for building and evaluating a retrieval-backed assistant service.',
    competencies: [
      { skillId: '559', targetLevel: 3, rationale: 'Constrain citations and structured responses in project prompts.' },
      { skillId: '1319', targetLevel: 3, rationale: 'Core chunking, indexing, and retrieval ranking for the project.' },
      { skillId: '558', targetLevel: 2, rationale: 'Provider integration with timeout and error fallback.' },
      { skillId: '377', targetLevel: 2, rationale: 'Serve query and feedback endpoints cleanly.' },
      { skillId: 'ext:llm-evaluation', targetLevel: 2, rationale: 'Regression suite to measure retrieval and fallback accuracy.' }
    ]
  },
  {
    id: 'frontend-engineer-role',
    title: 'Frontend Engineer (Role)',
    specialization: 'frontend',
    goalType: 'role',
    summary: 'Typed UI engineering with semantic HTML, modern CSS, React, E2E testing, and accessibility.',
    competencies: [
      { skillId: '21', targetLevel: 3, rationale: 'Semantic document structure and accessible form controls.' },
      { skillId: '22', targetLevel: 3, rationale: 'Responsive layouts, design systems, and maintainable styling.' },
      { skillId: '7', targetLevel: 3, rationale: 'Browser execution model, async flows, and DOM events.' },
      { skillId: '26', targetLevel: 3, rationale: 'Type-safe component contracts and API payloads.' },
      { skillId: '9', targetLevel: 3, rationale: 'Component state, rendering patterns, and UI composition.' },
      { skillId: '521', targetLevel: 2, rationale: 'Automated end-to-end verification in real browsers.' },
      { skillId: 'ext:web-accessibility', targetLevel: 2, rationale: 'Ensure keyboard navigation and screen-reader usability.' },
      { skillId: '233', targetLevel: 2, rationale: 'Collaborative branching and clean PR reviews.' }
    ]
  },
  {
    id: 'backend-engineer-role',
    title: 'Backend Engineer (Role)',
    specialization: 'backend',
    goalType: 'role',
    summary: 'Type-safe API services, relational schema design, authentication, containerization, and testing.',
    competencies: [
      { skillId: '33', targetLevel: 3, rationale: 'Event-driven server runtime and stream/async I/O patterns.' },
      { skillId: '26', targetLevel: 3, rationale: 'Strict server-side domain modeling and boundary safety.' },
      { skillId: '49', targetLevel: 3, rationale: 'Middleware pipelines, routing, and structured HTTP errors.' },
      { skillId: '14', targetLevel: 3, rationale: 'Relational modeling, indexing, and transactional queries.' },
      { skillId: '377', targetLevel: 3, rationale: 'Predictable resource contracts, status codes, and validation.' },
      { skillId: '1203', targetLevel: 2, rationale: 'Stateless token verification and session security boundaries.' },
      { skillId: '13', targetLevel: 2, rationale: 'Consistent local and CI service packaging.' },
      { skillId: '233', targetLevel: 2, rationale: 'Traceable commit history and code review.' }
    ]
  },
  {
    id: 'backend-ts-new-stack',
    title: 'Transition to TypeScript (Node.js) Backend (New Stack)',
    specialization: 'backend',
    goalType: 'new_stack',
    summary: 'Cross-stack transition path for developers adopting Node.js, strict TypeScript, Express, and SQLite.',
    competencies: [
      { skillId: '26', targetLevel: 3, rationale: 'Adopt strict TypeScript compiler checks and Zod boundaries.' },
      { skillId: '33', targetLevel: 3, rationale: 'Learn Node.js runtime APIs, modules, and async patterns.' },
      { skillId: '49', targetLevel: 2, rationale: 'Structure modular HTTP routes and middleware.' },
      { skillId: '277', targetLevel: 2, rationale: 'Embedded SQLite persistence and transaction management.' },
      { skillId: '377', targetLevel: 2, rationale: 'Design clean HTTP contracts in the new stack.' }
    ]
  },
  {
    id: 'fullstack-engineer-role',
    title: 'Full-Stack Engineer (Role)',
    specialization: 'fullstack',
    goalType: 'role',
    summary: 'End-to-end delivery spanning React UI, typed Node.js/Express APIs, PostgreSQL, and Docker.',
    competencies: [
      { skillId: '26', targetLevel: 3, rationale: 'Share strict types across frontend and backend layers.' },
      { skillId: '9', targetLevel: 3, rationale: 'Build interactive client views and state workflows.' },
      { skillId: '33', targetLevel: 3, rationale: 'Run backend APIs and server-side business logic.' },
      { skillId: '49', targetLevel: 2, rationale: 'Expose REST endpoints and server middleware.' },
      { skillId: '14', targetLevel: 2, rationale: 'Persist relational application entities reliably.' },
      { skillId: '377', targetLevel: 2, rationale: 'Connect UI and server with validated API contracts.' },
      { skillId: '13', targetLevel: 2, rationale: 'Run full-stack environments reproducibly.' },
      { skillId: '233', targetLevel: 2, rationale: 'Coordinate changes cleanly across layers.' }
    ]
  },
  {
    id: 'data-engineer-role',
    title: 'Data Engineer (Role)',
    specialization: 'data_engineering',
    goalType: 'role',
    summary: 'Reliable ingestion pipelines, SQL/PostgreSQL modeling, Python transforms, and workflow orchestration.',
    competencies: [
      { skillId: '75', targetLevel: 3, rationale: 'Write maintainable ingestion, validation, and transform jobs.' },
      { skillId: '92', targetLevel: 3, rationale: 'Author analytical queries, window functions, and schemas.' },
      { skillId: '14', targetLevel: 3, rationale: 'Manage relational warehouses, indexes, and constraints.' },
      { skillId: '179', targetLevel: 3, rationale: 'Design batch/streaming data architecture and quality checks.' },
      { skillId: '173', targetLevel: 2, rationale: 'Inspect and clean tabular datasets efficiently.' },
      { skillId: 'ext:etl-orchestration', targetLevel: 2, rationale: 'Schedule idempotent DAGs with alerting and retries.' },
      { skillId: '13', targetLevel: 2, rationale: 'Containerize pipeline workers reproducibly.' },
      { skillId: '233', targetLevel: 2, rationale: 'Version SQL migrations and pipeline definitions.' }
    ]
  },
  {
    id: 'devops-engineer-role',
    title: 'DevOps / Platform Engineer (Role)',
    specialization: 'devops',
    goalType: 'role',
    summary: 'Linux/Bash automation, Docker/Kubernetes, Terraform IaC, CI/CD pipelines, cloud, and observability.',
    competencies: [
      { skillId: '204', targetLevel: 3, rationale: 'Core OS troubleshooting, permissions, networking, and processes.' },
      { skillId: '97', targetLevel: 3, rationale: 'Automate operational tasks and CI helper scripts safely.' },
      { skillId: '13', targetLevel: 3, rationale: 'Build minimal, secure container images.' },
      { skillId: '88', targetLevel: 3, rationale: 'Orchestrate workloads, health probes, and rollouts.' },
      { skillId: '152', targetLevel: 3, rationale: 'Manage declarative infrastructure as code.' },
      { skillId: '1183', targetLevel: 3, rationale: 'Automate build, test, security scan, and deployment gates.' },
      { skillId: '17', targetLevel: 2, rationale: 'Operate cloud compute, IAM, and managed storage services.' },
      { skillId: '134', targetLevel: 2, rationale: 'Monitor dashboards, SLIs, and incident alerts.' }
    ]
  }
];

export function validatePresetsCatalog(catalog: SkillCatalog): void {
  for (const preset of GOAL_PRESETS) {
    for (const comp of preset.competencies) {
      if (!catalog.byId.has(comp.skillId)) {
        throw new Error(`Preset "${preset.id}" references unknown skill ID "${comp.skillId}"`);
      }
    }
  }
}

export function getPresetById(presetId: string | null | undefined): GoalPreset | undefined {
  if (!presetId) {
    return undefined;
  }
  return GOAL_PRESETS.find((preset) => preset.id === presetId);
}

export function getPresetsForSpecialization(specialization: Specialization): GoalPreset[] {
  if (specialization === 'custom') {
    return [...GOAL_PRESETS];
  }
  return GOAL_PRESETS.filter((preset) => preset.specialization === specialization);
}
