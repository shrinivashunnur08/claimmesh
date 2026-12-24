# ClaimMesh

**One claim. Four parties. One synced truth.**

ClaimMesh is a configurable evidence workspace for motor claims. Customer,
garage, surveyor and insurer work from the same claim record: source-linked
evidence, party updates, document blockers, item-wise approvals, service
targets, settlement estimates and a replayable audit trail.

- Repository: https://github.com/shrinivashunnur08/claimmesh
- Live workspace: https://claimmesh-six.vercel.app

## What is dynamic

This is not a static presentation page. Workspace rules and records can be
changed in the browser, and dependent views recalculate immediately.

### Workspace configuration

- Workspace and organisation names
- Currency and locale
- Claim ID, claim type and vehicle/asset
- Party labels, organisations and responsibilities
- Service targets and warning window
- Auto-approval and manager-approval thresholds
- Evidence-confidence threshold
- Depreciation, excess/deductible, salvage and settlement range factor
- Required-document checklist, owners and blocked parties
- Conflict policy and notification language
- Local persistence plus configuration JSON import/export/reset

### Live records

- Record a party update; it merges or queues according to connection state
- Add an evidence item with source line and confidence; it enters the
  evidence graph, document list, custody view and audit trail
- Add an estimate line; ledger, settlement and portfolio values recalculate
- Record an approval decision; approved/reduced/rejected/pending totals and
  the settlement estimate update
- Change document status; completeness, blockers, readiness and next actions
  update

Readiness, blockers, next actions, service-target status, ledger totals,
settlement range and portfolio ranking are derived from current
configuration and records rather than fixed display values.

### Agent operations

Six deterministic local agents — intake, evidence, conflict, approval,
settlement and audit/comms — are configurable by role, inputs, outputs,
tools, blackboard keys, confidence threshold, retry limit, human-approval
gate and enabled state. Their task queue moves through queued, running,
waiting-approval, completed and failed states with dependencies, timestamps,
retries and a trace log. Configuration or record changes enqueue a fresh run
from current workspace state.

The blackboard uses typed entries, signals, documents, convergence and
synthesis with provenance. MCP `bb_*` and A2A-style agent-card mappings are
shown as interface/configuration architecture; no hosted MCP, A2A, LLM or
Irys service is called in this build.

## Core workflow

1. Documents are read into source-linked facts.
2. Parties record updates from their own workspaces.
3. Differing values are preserved as conflict candidates.
4. An authority-aware proposal is shown for human decision.
5. Checklist, tasks, ledger, settlement estimate and audit update together.
6. The audit trail can be replayed and exported.

The workspace also includes role views, an evidence graph with provenance,
chain-of-custody signals, portfolio triage, guided walkthrough, document
intake confirmation, escalation chronology and an exportable
`.blackboard` JSON artefact mapped to Irys Stateful Swarms `bb_*` concepts.

## Screenshots

Submission-ready assets are prepared under `submission-assets/`:

- `claimmesh-challenge02-collage.png`
- `claimmesh-walkthrough.mp4`
- `claimmesh-challenge01-research.pdf`

Additional desktop/mobile QA captures are under `qa/`, including the
command centre, workspace configuration, live-record forms, evidence graph,
ledger, blackboard and local benchmark.

## Run locally

```bash
cd ~/workspace/hackathons/irys-claimmemory
python3 -m http.server 8765
# open http://localhost:8765
```

No build step or package installation is required. Opening `index.html`
directly also works, subject to browser storage/download behaviour.

## Verify

```bash
node tests/run-tests.js
for f in js/*.js; do node --check "$f"; done
```

Latest local result: **144 passed, 0 failed**.

Local benchmark results, not live-provider claims:

- Workflow check: 4 queued party updates merged, 1 conflict preserved and
  human-approved, ledger reconciled, audit chain verified.
- Seeded contradiction cases: 40 cases, precision **1.000**, recall
  **0.984**, provenance coverage **100%**, merge convergence verified.
- Stress cases: 10 hand-labelled traps, precision **0.833**, recall
  **0.833**, including false-positive and false-negative examples.
- Read-once context measurement: **70.5% fewer estimated tokens** over
  8 follow-ups (1,073 vs 3,640) in the local measurement.

## Architecture

```text
index.html          Workspace UI, settings and live-record forms
css/styles.css      Premium ink/ivory/champagne design system
js/config.js        Configuration, dynamic state and derived calculations
js/claim-core.js    Seed documents, extraction, blackboard and Q&A
js/mesh-core.js     Sync clocks, conflicts, agents, tasks and audit
js/v3-core.js       Roles, custody, blackboard artefact and benchmark logic
js/app.js           Browser rendering, persistence and interactions
tests/run-tests.js  Node verification harness
submission-assets/  Prepared Hack2Skill upload assets
```

## Honest limitations

- The seed claim file and portfolio rows are editable workspace records, not
  live insurer data.
- No insurer core, OCR provider, LLM or hosted Irys service is connected in
  this build. The `.blackboard` file is a locally generated compatible
  artefact/mapping, not a claim of hosted Irys integration.
- Extraction for the seed documents is deterministic. New evidence can be
  entered and confirmed in the workspace; production OCR/extraction still
  needs provider integration and evaluation on consented files.
- Sync, identity and permissions are modelled in one browser workspace.
  Production use needs authenticated multi-device transport, RBAC, consent,
  retention controls and signed events.
- Service targets, settlement assumptions and approval thresholds are
  configurable workspace rules, not regulatory advice or payout promises.
- Authenticity and fraud signals are triage aids requiring human
  verification, not findings.
- Buyer, pricing and ROI remain hypotheses. No traction is claimed.
- Irys platform comparison: `[TO FILL only after observed access/results]`.

## AI-tool disclosure

AI tools used: Muse for product design, code, tests, documentation and
submission-asset preparation. Final submission text must name the tools
actually used and must not claim a hosted Irys comparison unless it has been
run and observed.

## Licence

MIT — see [`LICENSE`](LICENSE).

## System architecture

```mermaid
flowchart LR
  P[Party workspaces] --> S[Sync + conflict policy]
  S --> B[Typed blackboard state]
  B --> A[Agent registry + task queue]
  A --> D[Derived operations]
  D --> U[Audit replay + export]
  B --> E[Evidence graph]
  A --> T[Trace + human gates]
```

Data model: `WorkspaceConfig`, `Party`, `Document`, `EvidenceFact`,
`LedgerLine`, `AgentTask`, `TraceEntry` and `AuditEvent`. Configuration and
dynamic records are persisted separately; readiness, blockers, service
targets, settlement and portfolio ranking are derived views.

Failure modes are explicit: disabled agents fail visibly, low-confidence
evidence stops at the configured threshold, dependencies block downstream
tasks, retries are bounded, and approval/conflict/comms gates wait for a
human. Downloads, clipboard, print, keyboard focus, mobile layout and
reduced-motion behaviour have fallbacks in the browser UI.

Security/privacy production design: authenticated party identity, RBAC by
field and action, consent and retention controls, encrypted transport and
storage, signed audit events, server-held provider credentials and governed
export access. This browser build stores workspace data locally.

Integration adapters are roadmap items, not connected services: OCR/document
intake, model extraction behind the provenance gate, hosted Irys/MCP
blackboard, insurer claims-core APIs, garage/surveyor clients and messaging.

## Business hypothesis

Buyer: motor claims operations at general insurers and TPAs. Wedge: an
overlay evidence/decision workspace for multi-party claims, adopted without
replacing the claims core. Garage and surveyor participation creates the
network effect because each additional party reduces document chasing and
version disputes for the others.

Pricing hypothesis: per-claim platform fee for synced claims, with enterprise
pricing for portfolio, audit and integration controls. This requires buyer
validation; no pricing or traction result is claimed.

Pilot plan: one insurer/TPA team, 2–3 garages and 2 surveyors on consented
anonymised or live pilot files for 4–6 weeks. Success metrics: turnaround
time, touches per claim, document-chase count, contradiction correction
time, estimate-dispute rate, service-target breaches and user time saved.

First 10 customers: start with regional TPA/garage-network operators and
mid-size motor claims teams where multi-party coordination pain is visible,
then expand through surveyor/garage referrals into insurer operations.

## Judge FAQ

- **Why not existing claims platforms?** They remain systems of record.
  ClaimMesh focuses on shared evidence, disagreement and decisions across
  parties as an overlay.
- **Why agents?** They make intake, evidence, conflict, approval, settlement
  and audit work observable, configurable and gated. Here they are
  deterministic local handlers, not external model calls.
- **Why Irys/blackboard?** Typed persistent state with provenance lets work
  continue from shared memory instead of rereading documents. The exported
  artefact is compatible/mapped; hosted Irys is not claimed as connected.
- **Why trust it?** Conclusions cite source lines, conflicts are preserved,
  thresholds and gates are visible, and audit replay shows who decided what.
- **What is real vs local?** Configuration, records, recalculation, queue,
  graph, ledger, audit and exports run in the browser. Seed records and
  benchmark cases are labelled; external providers are not connected.
- **Scalability/privacy?** The model separates config, records, tasks, trace
  and audit. Production needs authenticated sync, server persistence, RBAC,
  encryption, consent/retention and observability.
