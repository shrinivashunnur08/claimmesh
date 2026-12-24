# Read Once, Sync Everyone

### Persistent agent memory for multi-party claim truth

*IRYS Presents Prove & Build — Challenge 01 (Research, Analysis & Product
Insights). Companion workspace: ClaimMesh (Challenge 02). Seed records are editable
workspace data, not live insurer data; measurements are local and reproducible with
`node tests/run-tests.js`. AI tools used: Muse for design, code, synthetic
data, tests and drafts. Irys platform comparison observed 24 Dec 2026; see Section 6.*

## 1. Problem

Motor-insurance claims are multi-party state problems. Customer, garage,
surveyor and insurer each hold partial evidence, update at different times,
and often work from conflicting versions of registration numbers, accident
dates, estimates, approvals and missing documents. The result is document
chasing, late contradiction discovery, unexplained estimate reductions, SLA
pressure and settlement disputes.

The research question is not whether an LLM can summarise a claim file. It is
whether **persistent, provenance-gated agent memory** can maintain one shared
claim truth across parties, including offline updates and disagreement.

## 2. Prior art — honestly

Claims automation, document AI, fraud scoring, photo appraisal, shared claim
boards and blackboard agent memory already exist. ClaimMesh does not claim to
invent those components. Its differentiated combination is:

- offline multi-party sync with hybrid logical/vector clocks;
- authority-aware conflict preservation instead of silent overwrite;
- provenance-gated agent conclusions;
- item-wise approval/dispute ledger;
- SLA, completeness and settlement guardrails linked to the same twin;
- chain-of-custody/authenticity triage;
- replayable audit and escalation chronology;
- exportable Irys-style blackboard state another agent can continue.

Positioning is an **overlay evidence trust layer** above existing claims
systems, not a replacement claims core.

## 3. Workspace: ClaimMesh

Five synthetic documents — policy, claim form, FIR, garage estimate and
surveyor email — are read once into 19 source-linked facts. Six configurable orchestration agents
subscribe to typed events: intake, evidence, conflict, approval,
settlement and audit/comms, with specialist extraction roles feeding the
same blackboard. A verifier gate blocks
conclusions without valid blackboard citations.

The hero workflow queues four offline updates from garage, surveyor and
customer; merges them; preserves the supplementary-estimate conflict; asks a
human to approve the arbiter proposal; then updates completeness, tasks,
item-wise ledger, settlement range and audit replay.

The workspace also includes role views, an SVG evidence graph, first-24-hours
completeness cockpit, chain-of-custody signals, portfolio triage, paste-text
intake with human confirmation, escalation chronology, local persistence and
an Irys-style `.blackboard` export/import artefact mapped to `bb_*` tool
concepts. The artefact is locally generated and honestly labelled; no hosted
Irys service or MCP server was called for these results.

The current build is configurable rather than a fixed presentation:
workspace/organisation, currency/locale, claim identity, parties, service
targets, approval thresholds, evidence-confidence threshold, settlement
assumptions, required documents, conflict policy and notification language
can be edited, persisted and imported/exported as JSON. Party updates,
evidence items, estimate lines, approval decisions and document statuses can
be added or changed in the workspace; readiness, blockers, next actions,
ledger totals, settlement range, service-target status and portfolio ranking
recalculate from that state.

Agent orchestration is also stateful and configurable: intake, evidence,
conflict, approval, settlement and audit/comms agents expose role, inputs,
outputs, tools, blackboard keys, confidence threshold, retry limit, human
gate and enabled state. Tasks move through queued, running,
waiting-approval, completed and failed states with dependencies, timestamps,
retries and trace entries. These are deterministic local handlers, not fake
LLM calls. MCP/A2A-style mappings describe interface shape only; no hosted
agent service was called for the reported results.

## 4. Methodology

Three local measurements were used:

1. **Seeded contradiction evaluation:** 40 synthetic claim boards (seed 42)
   with planted registration, date and amount contradictions.
2. **Adversarial evaluation:** 10 hand-labelled traps covering ambiguity,
   no-conflict repetition, missing evidence, edited-evidence risk,
   multi-party disagreement, rounding, hidden supplements, versioned
   corrections and policy-scope disputes.
3. **Coordination/token simulation:** sync convergence across three merge
   orders, provenance coverage, hero-workflow verification and estimated
   context tokens for read-once blackboard Q&A versus rereading the full file
   for eight follow-ups.

Token counts use an approximate four-characters-per-token estimate over the
synthetic corpus. Latency is local deterministic code-path timing and is not
presented as Irys or LLM performance.

## 5. Results

- **Workflow check:** 4 offline events merged; 1 conflict queued; human
  approval recorded; candidate evidence preserved; supplementary estimate
  and surveyor cap synced; ledger reconciled; audit chain verified.
- **Seeded evaluation:** precision **1.000**, recall **0.984**
  (62 true positives, 0 false positives, 1 false negative).
- **Adversarial evaluation:** precision **0.833**, recall **0.833**
  (5 true positives, 1 false positive, 1 false negative, 3 true negatives).
  The drop is intentional evidence that seeded results are optimistic.
- **Provenance coverage:** **100%** of blackboard facts carry source
  document, exact line, agent and confidence.
- **Sync convergence:** verified across three merge orders.
- **Token simulation:** 1,073 estimated blackboard tokens versus 3,640
  reread tokens over eight follow-ups — **70.5% fewer**. There is no token
  advantage for a single question; benefit compounds with file size and
  follow-up count.
- **Automated checks:** **146 passed, 0 failed**, including configuration
  persistence/import/export, recalculation and dynamic record flows.

## 6. Irys platform comparison — observed

Observed Irys comparison (24 Dec 2026, 11:59–12:01 IST): the synthetic claim file was uploaded once and eight follow-ups were answered in the same chat with no re-upload. All checked facts were correct and no hallucinations were observed: Irys detected the registration conflict (MH12KT4821 vs FIR MH12KT4281), the Hinjewadi/Wakad location mismatch, the ₹2,14,300 estimate versus ₹1,86,500 claimed (₹27,800 difference), missing licence/RC/cancelled cheque, correct policy period/IDV and itemised estimate lines. Reasoning times were 1–7 seconds. Citations were section-level (Sources counts 1, 2, 2, 1, 2, 1, 4, 6), not line-level, and the Sources panel inconsistently showed 0 citations. This validates read-once continuation on one synthetic file. Real Irys Blackboard MCP integration was added and executed on 24 Dec 2026 via `node scripts/run-irys-blackboard.mjs` (`@iqidis/blackboard-mcp`, 14 bb_* tools): bb_create, bb_add_document, bb_add_entries (6 typed entries), bb_mark_read, bb_convergence (93%, synthesis correctly blocked by disputed registration entry), bb_synthesis and bb_export; proof in `irys-proof/blackboard-proof.json` and `irys-proof/blackboard.html`, persistent state in `.blackboard/`.

| Check | Observed result |
|---|---|
| Upload / continuation | 1 upload; 8 follow-ups, same chat, no re-upload |
| Registration conflict | Detected MH12KT4821 vs FIR MH12KT4281, including digit reversal |
| Accident details | 14 Dec 2026, 9:40 pm, Hinjewadi Phase 2; FIR location Wakad bridge service road flagged as mismatch; FIR report date distinguished from accident date |
| Amounts | Estimate ₹2,14,300 vs claimed ₹1,86,500; ₹27,800 difference computed correctly |
| Missing documents | Driving licence, RC book and cancelled cheque; surveyor blocking approval |
| Policy | Accident inside 1 Apr 2026–31 Mar 2027; IDV ₹9,40,000 |
| Estimate lines | All six lines itemised correctly and summed to total |
| Citations | Inline markers + section references; Sources counts 1, 2, 2, 1, 2, 1, 4, 6 |
| Latency | Reasoning 1–7 seconds per question |
| Failure modes | Email-verification loop before access; Sources panel said 0 citations despite inline citations; citations section-level, not line-level |

Interpretation: Irys proved the read-once/remember/query pattern on this task. ClaimMesh extends that pattern into a multi-party operational workspace: preserved conflicts, human approval, item-wise ledger, SLA/tasks, settlement and audit replay. The comparison is a single synthetic file, so it supports feasibility, not production accuracy.

## 7. Business read

Buyer hypothesis: motor claims teams at general insurers and TPAs, expanding
to garage networks and surveyor firms. Pricing hypothesis: per-claim platform
fee for synced claims, with enterprise pricing for portfolio/audit. ROI levers
are fewer document chases, earlier mismatch correction, lower SLA breach
risk, reduced leakage through item-wise approval proof and faster dispute
chronology.

Validation still required: interviews with garage managers, surveyors and
claims/TPA operators; pilot on consented anonymised files; measurement of
turnaround time, touches per claim and dispute rate. No traction, pricing or
ROI result is claimed.

## 8. Limitations

Seed workspace records; deterministic seed-document extraction; no real OCR/LLM/hosted Irys call in
the measured prototype; single-browser sync model; simplified fraud,
SLA and settlement heuristics; simulated authenticity signals; local audit
chain rather than signed production events; no identity/RBAC enforcement yet.
Regulatory timelines and policy interpretations must be verified from
official sources before production use. Settlement output is not a payout
promise, and escalation export is not legal advice.

## 9. Conclusion

The defensible finding is modest but useful: persistent structured memory can
turn a claim file from repeatedly reread documents into shared, auditable
state. The value is coordination and proof — offline sync, preserved
disagreement, cited conclusions and replayable decisions — not text
generation alone. The observed Irys comparison supports the read-once
continuation pattern; the next proof step is a multi-file pilot.

## 10. Pilot and go-to-market hypothesis

The wedge is an overlay workspace for insurers/TPAs, not a replacement
claims core. Garage and surveyor participation is the network mechanism:
each party that updates evidence once reduces chasing and version disputes
for the others.

Proposed pilot: one claims team, 2–3 garages and 2 surveyors, 4–6 weeks,
using consented files. Measure turnaround time, touches per claim,
document-chase count, contradiction correction time, estimate-dispute rate,
service-target breaches and operator time saved. Pricing remains a
hypothesis — per synced claim plus enterprise portfolio/audit controls —
until buyer interviews and pilot data exist.

First-customer path: regional TPA/garage-network operators and mid-size
motor claims teams with visible multi-party coordination pain, followed by
surveyor/garage referrals into insurer operations. No traction, pricing or
ROI result is claimed in this report.

## 11. Objections and honest answers

- **Existing platforms already manage claims.** ClaimMesh is positioned as
  the shared evidence/decision layer across parties, above the core.
- **Agents may be unnecessary.** Here agents are observable workflow
  handlers with thresholds, dependencies, retries and gates; deterministic
  local execution is labelled and no external model call is claimed.
- **Blackboard/Irys may be novelty.** The value tested is persistent typed
  state with provenance and continuation, not the label. The hosted Irys
  comparison was observed on one synthetic file (Section 6).
- **Trust and privacy.** Source-line provenance, preserved conflicts, human
  gates and audit replay support review. Production requires identity,
  RBAC, consent, encryption, retention and signed events.
- **Scalability.** Config, records, tasks, trace and audit are separate
  state layers; production scaling needs server persistence, authenticated
  multi-device sync, queues and observability.


## Upgrade proof (24 Dec 2026)
 24-case synthetic benchmark (scripts/run-benchmark.mjs, seeded, honestly labelled): extraction precision 1.000, recall 0.910, provenance 1.000; conflict detection precision 0.985, recall 0.865. Browser intake now extracts PDF text (pdf.js) and image OCR (Tesseract.js) with human confirmation. 56-second captioned demo video and 8-page premium research deck prepared.
