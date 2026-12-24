<div align="center">

# ClaimMesh

### The multi-party evidence trust layer for motor claims

**One claim. Four parties. One synced truth.**

Customer, garage, surveyor and insurer work from the same claim record:
source-linked evidence, preserved disagreement, item-wise approvals,
service targets, settlement estimates and a replayable audit trail.

[![Live workspace](https://img.shields.io/badge/live-workspace-1a1a2e?style=flat-square)](https://claimmesh-six.vercel.app)
[![Tests](https://img.shields.io/badge/tests-146%20passing-2e7d32?style=flat-square)](#evaluation)
[![Licence](https://img.shields.io/badge/licence-MIT-8a6d3b?style=flat-square)](LICENSE)
[![Build](https://img.shields.io/badge/build-none%20required-555555?style=flat-square)](#getting-started)

[Live workspace](https://claimmesh-six.vercel.app) ·
[Overview](#overview) ·
[Workflow](#guided-workflow) ·
[Agents](#multi-agent-orchestration) ·
[Architecture](#architecture) ·
[Evaluation](#evaluation) ·
[Limitations](#limitations) ·
[FAQ](#judge-faq)

</div>

---

## Overview

Motor claims rarely stall for lack of effort. They stall because four
parties hold four versions of the same claim: documents arrive at different
times, estimates and approvals diverge, service targets are tracked
elsewhere, and the customer receives a single unexplained number.

ClaimMesh is a configurable evidence workspace that overlays existing
insurer systems rather than replacing them. Party updates synchronise into
one typed claim record. Every material fact carries provenance — document,
exact source line, extracting agent and confidence. When values differ,
ClaimMesh preserves the candidates and routes the decision to a human
instead of silently overwriting evidence. Checklist, blockers, next
actions, approval ledger, settlement estimate, service-target status and
portfolio ranking are derived from current configuration and records, so a
single change recalculates every dependent view.

> **Status.** This repository is a working, dependency-light browser
> workspace with deterministic local agents and editable seed records. No
> external OCR provider, large language model, hosted Irys service or
> insurer system is connected in this build. See
> [Limitations](#limitations) for the precise boundary.

![ClaimMesh overview — command centre with claim readiness, party updates and operations](readme-assets/claimmesh-overview.png)

*Figure 1 — Command centre: settlement readiness, party updates, blockers
and derived operations in one workspace.*

## The problem

| Friction | What happens today | ClaimMesh response |
| --- | --- | --- |
| Fragmented evidence | Policy, FIR, estimate, photos and survey sit in separate inboxes | One evidence graph; every fact cites its source line |
| Version disputes | Garage estimate, surveyor cap and insurer approval diverge silently | Conflicts are preserved as candidates for human decision |
| Document chasing | Nobody can see who blocks whom | First-24-hours completeness cockpit with owners and blocked parties |
| Unexplained reductions | Customer receives one reduced total | Item-wise ledger: approved, reduced or rejected, with reason and clause reference |
| Service-target pressure | SLA risk is tracked apart from the claim | SLA clock, next actions and settlement move together |
| Audit reconstruction | Decisions are rebuilt from email threads | Hash-chained audit replay and escalation chronology |

## Product principles

1. **Provenance before conclusion.** No material fact enters the claim
   record without a document, source line, agent and confidence.
2. **Disagreement is data.** Conflicting values are preserved and decided,
   never averaged away or overwritten.
3. **Humans decide.** Agents prepare, check and propose; approval,
   conflict and communication gates wait for a person.
4. **Configuration over hardcoding.** Parties, thresholds, service
   targets, checklist and settlement assumptions are workspace rules.
5. **Honest boundaries.** Local simulation, seed records and hypotheses
   are labelled as such; nothing external is claimed as connected.

## Guided workflow

The workspace includes a guided walkthrough of the hero workflow:

1. **Party updates queue.** Customer, garage, surveyor and insurer record
   updates from their own views.
2. **Updates merge.** Non-conflicting updates synchronise into the shared
   claim record using sync clocks and the configured conflict policy.
3. **A conflict surfaces.** A supplementary estimate and the surveyor cap
   differ; both candidates remain on record.
4. **Evidence is inspected.** The evidence graph shows supporting and
   contradicting facts with line-level provenance.
5. **A human approves.** The conflict proposal is decided at an explicit
   gate; the losing candidate is retained, not deleted.
6. **Operations recalculate.** Item-wise ledger, settlement estimate,
   service targets, tasks and readiness update from the same record.
7. **Audit replays.** The hash-chained trail shows who knew what, and
   when, and can be exported as an escalation pack.

![ClaimMesh workspace — sync queue, conflict handling and live records](readme-assets/claimmesh-workspace.png)

*Figure 2 — Party updates, sync queue and live records. Configuration and
record changes recalculate dependent views immediately.*

## Feature matrix

| Capability | Description |
| --- | --- |
| Role views | Customer, garage, surveyor and insurer perspectives with distinct visibility, permissions and next actions |
| Evidence graph | Supports/contradicts relationships with a provenance drawer per fact |
| Completeness cockpit | Required documents, owners, blockers and first-24-hours status |
| Item-wise ledger | Approved, reduced and rejected estimate lines with reasons, clause references and exact reconciliation |
| Agent operations | Six configurable agents, task queue, dependencies, retries, human gates and trace |
| Workspace configuration | Parties, currency, service targets, thresholds, checklist, settlement assumptions; JSON import/export/reset |
| Live records | Party updates, evidence items, estimate lines, approval decisions and document-status edits |
| Blackboard artefact | Irys-style `.blackboard` JSON export/import with `bb_*` tool mapping |
| Chain of custody | Source party, version, hash, metadata and authenticity triage per document |
| Portfolio triage | Claims ranked by service-target pressure, blockers and amount at stake |
| Audit and escalation | SHA-256 hash-chained replay, audit-pack export and chronology |
| Intake confirmation | Pasted evidence becomes candidate facts; nothing enters the record without human confirmation |
| Local persistence | Configuration and records persist in the browser; responsive layout, keyboard focus and reduced-motion support |

![ClaimMesh evidence graph — source-linked facts, contradictions and provenance](readme-assets/claimmesh-evidence.png)

*Figure 3 — Evidence graph: conclusions can show their source, and
contradictions remain visible.*

## Multi-agent orchestration

Six deterministic local agents operate over typed blackboard state. Each is
configurable by role, inputs, outputs, tools, blackboard keys, confidence
threshold, retry limit, human-approval gate and enabled state. MCP `bb_*`
and A2A-style agent-card mappings describe the interface shape; no hosted
MCP, A2A, model or Irys service is called in this build.

| Agent | Responsibility | Inputs → outputs | Human gate |
| --- | --- | --- | --- |
| Intake | Validate evidence records and provenance | documents, evidence items → typed entries, signals | No |
| Evidence | Track completeness, blockers and contradictions | entries, document statuses → blockers, next actions | No |
| Conflict | Preserve differing values; prepare arbitration | conflicts, authority policy → arbitration proposal | **Yes** |
| Approval | Check estimate lines against thresholds | ledger lines, thresholds → approval route, ledger totals | **Yes** |
| Settlement | Recalculate range, guardrails and readiness | approved ledger, assumptions → settlement range | No |
| Audit & comms | Append trace; prepare next-action drafts | agent trace, next actions → audit summary, message draft | **Yes** |

Task lifecycle, with dependencies, bounded retries and a persisted trace:

```text
queued ──▶ running ──▶ completed
              │
              ├──▶ waiting_approval ──▶ completed   (human gate)
              │
              └──▶ failed ──▶ queued                (bounded retry)
```

```javascript
// Illustrative lifecycle, mirroring the queue semantics in js/config.js
// and js/mesh-core.js. Handlers are deterministic and local.
for (const task of queue.readyTasks()) {          // dependencies satisfied
  task.state = "running";
  const result = agents[task.agentId].run(blackboard);
  if (result.confidence < agent.confidenceThreshold) {
    task.state = "failed";                        // visible, retryable
  } else if (agent.humanApproval) {
    task.state = "waiting_approval";              // a person decides
  } else {
    task.state = "completed";
  }
  trace.append(task.id, task.state, result.summary);
}
```

## Architecture

```mermaid
flowchart LR
  P[Party workspaces] --> S[Sync and conflict policy]
  S --> B[Typed blackboard state]
  B --> A[Agent registry and task queue]
  A --> D[Derived operations]
  D --> U[Audit replay and export]
  B --> E[Evidence graph]
  A --> T[Trace and human gates]
```

**Data model.** `WorkspaceConfig`, `Party`, `Document`, `EvidenceFact`,
`LedgerLine`, `AgentTask`, `TraceEntry` and `AuditEvent`. Configuration
and dynamic records persist separately; readiness, blockers, service
targets, settlement and portfolio ranking are derived views.

**Failure handling.** Disabled agents fail visibly, low-confidence
evidence stops at the configured threshold, dependencies block downstream
tasks, retries are bounded, and approval, conflict and communication
gates wait for a human. Downloads, clipboard, print, keyboard focus,
mobile layout and reduced-motion behaviour have browser fallbacks.

**Integration adapters (roadmap, not connected).** OCR/document intake,
model extraction behind the provenance gate, hosted Irys/MCP blackboard,
insurer claims-core APIs, garage/surveyor clients and messaging.

## Getting started

No build step or package installation is required.

```bash
git clone https://github.com/shrinivashunnur08/claimmesh.git
cd claimmesh
python3 -m http.server 8765
# open http://localhost:8765
```

Opening `index.html` directly also works, subject to browser storage and
download behaviour. The hosted workspace is available at
[claimmesh-six.vercel.app](https://claimmesh-six.vercel.app).

### Verify

```bash
node tests/run-tests.js
for f in js/*.js; do node --check "$f"; done
```

Latest local result: **146 passed, 0 failed**.

## Configuration

Workspace rules are editable in the browser and portable as JSON. The
shape below follows `js/config.js`; omitted fields fall back to defaults,
and imported values are normalised and range-checked.

```json
{
  "version": 1,
  "workspaceName": "Motor Claims Workspace",
  "organisationName": "Claims Operations",
  "currency": "INR",
  "locale": "en-IN",
  "claim": {
    "id": "CLM-2026-5519",
    "type": "Motor own-damage",
    "vehicle": "MH12KT4821"
  },
  "sla": {
    "surveyorAllotmentHours": 24,
    "surveyReportHours": 72,
    "decisionHours": 168,
    "paymentHours": 336
  },
  "approvals": {
    "autoApproveBelow": 10000,
    "managerApprovalAbove": 150000,
    "evidenceConfidenceThreshold": 0.85,
    "requireHumanConflictApproval": true
  },
  "settlement": {
    "depreciationPercent": 0,
    "excess": 1000,
    "salvage": 3500,
    "rangeLowFactor": 0.92,
    "useApprovedLedgerAsBase": true
  },
  "documents": [
    { "id": "fir", "label": "FIR extract", "owner": "customer",
      "required": true, "blocks": ["surveyor", "insurer"] },
    { "id": "estimate", "label": "Itemised garage estimate",
      "owner": "garage", "required": true, "blocks": [] }
  ],
  "sync": {
    "conflictPolicy": "preserve-and-human-approve",
    "autoMergeNonConflicting": true,
    "queueWhenDisconnected": true
  }
}
```

Parties, required-document checklist, agent registry and portfolio
weighting follow the same pattern; see `DEFAULT_CONFIG` in
[`js/config.js`](js/config.js).

## Blackboard artefact

ClaimMesh exports an Irys-style `.blackboard` JSON artefact so another
agent can continue from shared state without rereading every document.
This is a locally generated compatible artefact and tool mapping — not a
claim of hosted Irys integration. Import rejects entries whose provenance
is missing.

```json
{
  "format": "claimmesh-irys-blackboard-compatible",
  "version": 1,
  "honesty": "Compatible artefact/mapping for the Irys Stateful Swarms blackboard pattern. This file was generated locally; no hosted Irys service or MCP server was called.",
  "blackboard": {
    "id": "claimmesh-clm-2026-5519",
    "task": "Sync customer, garage, surveyor and insurer around one evidence-backed motor-claim truth.",
    "iteration": 1,
    "documents": [
      { "id": "fir", "title": "FIR extract", "kind": "workspace-document", "text": "…" }
    ],
    "entries": [
      {
        "id": "F7",
        "type": "observation",
        "key": "accident_date",
        "label": "Accident date",
        "value": "…",
        "confidence": 0.92,
        "agent": "intake",
        "provenance": {
          "documentId": "fir",
          "documentTitle": "FIR extract",
          "line": "…"
        }
      }
    ],
    "signals": [],
    "conflicts": [],
    "convergence": { "ready": false, "blockers": [], "provenanceCoverage": 1 },
    "synthesis": {
      "headline": "One claim. Four parties. One synced truth.",
      "mustInclude": ["F7"],
      "disputes": [],
      "gaps": []
    }
  },
  "toolMap": {
    "create": "bb_create",
    "addDocument": "bb_add_document",
    "addEntries": "bb_add_entries",
    "addSignal": "bb_add_signal",
    "getState": "bb_get_state",
    "search": "bb_search",
    "convergence": "bb_convergence",
    "synthesis": "bb_synthesis",
    "export": "bb_export"
  }
}
```

## Repository structure

```text
index.html            Workspace UI, settings and live-record forms
css/styles.css        Ink / ivory / champagne design system
js/config.js          Configuration, dynamic state, derived calculations
js/claim-core.js      Seed documents, extraction, blackboard, Q&A
js/mesh-core.js       Sync clocks, conflicts, agents, tasks, audit
js/v3-core.js         Roles, custody, blackboard artefact, benchmarks
js/app.js             Browser rendering, persistence, interactions
tests/run-tests.js    Node verification harness (146 checks)
readme-assets/        README screenshots
readme-assets/        README screenshots (submission uploads prepared locally)
RESEARCH_REPORT.md    Challenge 01 research and benchmark report
SUBMISSION.md         Hack2Skill submission pack
DEPLOY.md             Deployment runbook
```

## Evaluation

All figures below are local measurements on seed/synthetic data, rerun by
`node tests/run-tests.js`. They are not live-provider results.

| Check | Result |
| --- | --- |
| Automated test suite | **146 passed, 0 failed** |
| Hero workflow | 4 queued party updates merged, 1 conflict preserved and human-approved, ledger reconciled, audit chain verified |
| Seeded contradiction cases (40) | Precision **1.000**, recall **0.984**, provenance coverage **100%**, merge convergence verified |
| Adversarial traps (10, hand-labelled) | Precision **0.833**, recall **0.833**, including false-positive and false-negative examples |
| Read-once context estimate | **70.5% fewer estimated tokens** over 8 follow-ups — 1,073 vs 3,640 (local estimate, ~4 characters per token) |

The token advantage grows with more follow-up questions and larger
document sets; with a single question the blackboard has no advantage.
That is the honest shape of the trade-off.

Observed Irys comparison (24 Dec 2026, 11:59–12:01 IST): the synthetic claim file was uploaded once and eight follow-ups were answered in the same chat with no re-upload. All checked facts were correct and no hallucinations were observed: Irys detected the registration conflict (MH12KT4821 vs FIR MH12KT4281), the Hinjewadi/Wakad location mismatch, the ₹2,14,300 estimate versus ₹1,86,500 claimed (₹27,800 difference), missing licence/RC/cancelled cheque, correct policy period/IDV and itemised estimate lines. Reasoning times were 1–7 seconds. Citations were section-level (Sources counts 1, 2, 2, 1, 2, 1, 4, 6), not line-level, and the Sources panel inconsistently showed 0 citations. This validates read-once continuation on one synthetic file. Real Irys Blackboard MCP integration was added and executed on 24 Dec 2026 via `node scripts/run-irys-blackboard.mjs` (`@iqidis/blackboard-mcp`, 14 bb_* tools): bb_create, bb_add_document, bb_add_entries (6 typed entries), bb_mark_read, bb_convergence (93%, synthesis correctly blocked by disputed registration entry), bb_synthesis and bb_export; proof in `irys-proof/blackboard-proof.json` and `irys-proof/blackboard.html`, persistent state in `.blackboard/`.

## Business hypothesis

**Buyer.** Motor claims operations at general insurers and third-party
administrators (TPAs).

**Wedge.** An overlay evidence and decision workspace for multi-party
claims, adopted without replacing the claims core. Garage and surveyor
participation creates the network effect: each additional party reduces
document chasing and version disputes for the others.

**Pricing hypothesis.** A per-claim platform fee for synced claims, with
enterprise pricing for portfolio, audit and integration controls. This
requires buyer validation; no pricing, ROI or traction result is claimed.

**Pilot plan.** One insurer/TPA team, two to three garages and two
surveyors, on consented anonymised or live pilot files for four to six
weeks. Success metrics: turnaround time, touches per claim,
document-chase count, contradiction correction time, estimate-dispute
rate, service-target breaches and user time saved.

**First ten customers.** Regional TPA and garage-network operators and
mid-size motor claims teams where multi-party coordination pain is
visible, expanding through surveyor and garage referrals into insurer
operations.

## Security and privacy

This browser build stores workspace data locally. The production design
requires authenticated party identity, role-based access control by field
and action, consent and retention controls, encrypted transport and
storage, signed audit events, server-held provider credentials and
governed export access. Authenticity and fraud signals are triage aids
requiring human verification, not findings. Service targets, settlement
assumptions and approval thresholds are configurable workspace rules, not
regulatory advice or payout promises.

## Limitations

- The seed claim file and portfolio rows are editable workspace records,
  not live insurer data.
- No insurer core, OCR provider, large language model or hosted Irys
  service is connected in this build. The `.blackboard` file is a locally
  generated compatible artefact/mapping, not a claim of hosted Irys
  integration.
- Extraction for the seed documents is deterministic. New evidence can be
  entered and confirmed in the workspace; production OCR/extraction still
  needs provider integration and evaluation on consented files.
- Sync, identity and permissions are modelled in one browser workspace.
  Production use needs authenticated multi-device transport, RBAC,
  consent, retention controls and signed events.
- Buyer, pricing and ROI remain hypotheses. No traction is claimed.
- The Irys comparison above is one synthetic file in one chat; it is not
  evidence of production accuracy or hosted integration inside ClaimMesh.

## Roadmap

1. Larger Irys comparison across multiple claim files and document formats,
   with line-level citation checks.
2. Authenticated multi-device sync with server persistence and RBAC
   enforcement.
3. OCR/document-intake and model-extraction adapters behind the existing
   provenance gate, evaluated on consented files.
4. Insurer claims-core, garage and surveyor client integrations.
5. Pilot with one insurer/TPA team against the metrics above.

## Judge FAQ

**Why not an existing claims platform?**
Those remain systems of record. ClaimMesh focuses on shared evidence,
disagreement and decisions across parties, as an overlay.

**Why agents?**
They make intake, evidence, conflict, approval, settlement and audit work
observable, configurable and gated. In this build they are deterministic
local handlers, not external model calls.

**Why a blackboard?**
Typed persistent state with provenance lets work continue from shared
memory instead of rereading documents. The exported artefact is
compatible/mapped; the browser export is a compatible artefact, while the included MCP script performs the real Irys Blackboard integration.

**Why trust it?**
Conclusions cite source lines, conflicts are preserved, thresholds and
gates are visible, and audit replay shows who decided what.

**What is real, and what is local?**
Configuration, records, recalculation, queue, graph, ledger, audit and
exports run in the browser. Seed records and benchmark cases are
labelled; external providers are not connected.

**How does it scale, and how is privacy handled?**
The model separates configuration, records, tasks, trace and audit.
Production requires authenticated sync, server persistence, RBAC,
encryption, consent/retention controls and observability.

## AI-tool disclosure

AI tools used: Muse, for product design, code, tests, documentation and
submission-asset preparation. Final submission text names the tools
actually used. The hosted Irys comparison reported above was run and
observed on 24 Dec 2026; ClaimMesh integrates the real Irys Blackboard MCP via the included script; the static browser build itself calls no hosted service.

## Licence

MIT — see [`LICENSE`](LICENSE).

## Author

**Shrinivas Hunnur** — [github.com/shrinivashunnur08](https://github.com/shrinivashunnur08)

<div align="center">

*One claim. Four parties. One synced truth.*

</div>


## Upgrade proof (24 Dec 2026)
 24-case synthetic benchmark (scripts/run-benchmark.mjs, seeded, honestly labelled): extraction precision 1.000, recall 0.910, provenance 1.000; conflict detection precision 0.985, recall 0.865. Browser intake now extracts PDF text (pdf.js) and image OCR (Tesseract.js) with human confirmation. 56-second captioned demo video and 8-page premium research deck prepared.
