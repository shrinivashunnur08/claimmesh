/*
 * ClaimMemory verification harness. Run: node tests/run-tests.js
 * Exits non-zero on any failure. No network, no secrets, no paid APIs.
 */
"use strict";
const Core = require("../js/claim-core.js");

let passed = 0;
let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log("  PASS  " + name);
  } else {
    failed += 1;
    console.log("  FAIL  " + name + (detail ? " — " + detail : ""));
  }
}

const docs = Core.DOCUMENTS;
const facts = Core.extractFacts(docs);
const board = Core.buildBlackboard(facts);
const issues = Core.detectIssues(board, docs);

console.log("ClaimMemory verification\n------------------------");

check("5 synthetic documents present", docs.length === 5, "got " + docs.length);
check("facts extracted from every document",
  docs.every((d) => facts.some((f) => f.sourceDocId === d.id)));
check("every fact has provenance (source doc, line, agent, confidence)",
  facts.every((f) => f.sourceDocTitle && f.sourceLine && f.agent &&
    f.confidence > 0 && f.confidence <= 1));
check("at least 15 facts on the blackboard", facts.length >= 15, "got " + facts.length);

const regValues = [...new Set(board.vehicle_reg.entries.map((e) => e.value))];
check("vehicle registration conflict captured (MH12KT4821 vs MH12KT4281)",
  regValues.includes("MH12KT4821") && regValues.includes("MH12KT4281"),
  regValues.join(","));

const dateValues = [...new Set(board.accident_date.entries.map((e) => e.value))];
check("accident date conflict captured (14 vs 15 Dec 2026)",
  dateValues.includes("14 Dec 2026") && dateValues.includes("15 Dec 2026"),
  dateValues.join(","));

check("claim amount extracted as Rs 1,86,500",
  board.claim_amount.entries[0].numeric === 186500);
check("estimate total extracted as Rs 2,14,300",
  board.estimate_amount.entries[0].numeric === 214300);
check("IDV extracted as Rs 9,40,000",
  board.policy_idv.entries[0].numeric === 940000);

const titles = issues.map((i) => i.title);
check("registration mismatch issue raised", titles.some((t) => /registration mismatch/i.test(t)));
check("accident date mismatch issue raised", titles.some((t) => /date mismatch/i.test(t)));
check("amount gap issue raised", titles.some((t) => /estimate gap/i.test(t)));
check("missing documents issue raised", titles.some((t) => /missing documents/i.test(t)));
check("policy-validity check passes", issues.some((i) => i.severity === "ok"));

const a1 = Core.answerQuestion("What is the vehicle number?", board, issues);
check("Q&A: vehicle answer names both conflicting numbers",
  a1.answer.includes("MH12KT4821") && a1.answer.includes("MH12KT4281"));
check("Q&A: vehicle answer carries citations", a1.citations.length >= 3);

const a2 = Core.answerQuestion("How much is the estimate?", board, issues);
check("Q&A: amount answer includes claim, estimate and gap",
  a2.answer.includes("1,86,500") && a2.answer.includes("2,14,300") && a2.answer.includes("27,800"));

const a3 = Core.answerQuestion("What documents are missing?", board, issues);
check("Q&A: missing-docs answer lists licence, RC and cheque",
  /licence/i.test(a3.answer) && /RC/.test(a3.answer) && /cheque/i.test(a3.answer));

const a4 = Core.answerQuestion("Tell me a joke", board, issues);
check("Q&A: out-of-scope question declines honestly", /only answer from/i.test(a4.answer));

const bench = Core.runBenchmark(docs, facts, board, issues);
check("benchmark: corpus token estimate is positive", bench.corpusTokensEstimate > 0);
check("benchmark: blackboard uses fewer tokens than re-read baseline over 8 follow-ups",
  bench.blackboard.inputTokensEstimate < bench.baselineReread.inputTokensEstimate,
  bench.blackboard.inputTokensEstimate + " vs " + bench.baselineReread.inputTokensEstimate);
check("benchmark: reduction percentage computed", bench.tokenReductionPercent > 0);
check("benchmark: method scope label present",
  /connected-provider performance is measured separately/.test(bench.method));
check("benchmark: latencies measured and non-negative",
  bench.blackboard.avgLatencyMsPerQuery >= 0 && bench.baselineReread.avgLatencyMsPerQuery >= 0);

/* ================================================================== */
/* ClaimMesh v2 tests                                                  */
/* ================================================================== */
const Mesh = require("../js/mesh-core.js");
console.log("\nClaimMesh v2 verification\n------------------------");

// --- clocks ---
const h1 = Mesh.hlcTick({ wall: 100, counter: 0, node: "a" }, "a", 50);
check("HLC: wall never goes backwards, counter increments", h1.wall === 100 && h1.counter === 1);
const h2 = Mesh.hlcTick(h1, "a", 200);
check("HLC: newer wall resets counter", h2.wall === 200 && h2.counter === 0);
check("HLC compare orders by wall/counter/node",
  Mesh.hlcCompare({ wall: 1, counter: 9, node: "z" }, { wall: 2, counter: 0, node: "a" }) < 0);
check("vector clock merge takes element-wise max",
  JSON.stringify(Mesh.vcMerge({ a: 1, b: 3 }, { a: 2, c: 1 })) === JSON.stringify({ a: 2, b: 3, c: 1 }));
check("vector clock concurrency detection",
  Mesh.vcConcurrent({ a: 1 }, { b: 1 }) === true && Mesh.vcConcurrent({ a: 1 }, { a: 2 }) === false);

// --- twin + agents + provenance gate ---
let twin = Mesh.createTwin();
check("twin: 9 agents registered", Mesh.AGENTS.length === 9);
check("twin: agents woke on intimation/facts/contradictions", twin.stream.length >= 5,
  "stream=" + twin.stream.length);
check("twin: every stream entry has budget + tokens",
  twin.stream.every((s) => s.budgetTokens > 0 && s.tokensUsed <= s.budgetTokens));
const blocked = Mesh.provenanceGate(twin, { text: "Fraud confirmed", citations: [] });
check("provenance gate blocks uncited conclusion", blocked.allowed === false);
const blockedFake = Mesh.provenanceGate(twin, { text: "x", citations: ["F999"] });
check("provenance gate blocks nonexistent citation", blockedFake.allowed === false);
const allowed = Mesh.provenanceGate(twin, { text: "Reg conflict", citations: [twin.facts[2].id] });
check("provenance gate allows cited conclusion", allowed.allowed === true);

// --- offline queue + merge + conflict preservation ---
twin = Mesh.createTwin();
Mesh.setOnline(twin, "garage", false);
const queued = Mesh.recordLocalEvent(twin, "garage", {
  type: "estimate.supplementary", field: "estimate_amount", value: "Rs 2,32,800",
  summary: "Supplementary estimate total Rs 2,32,800",
});
check("offline event is queued, not applied", queued.queued === true && twin.queues.garage.length === 1);
check("queued event carries HLC + vector clock",
  !!queued.event.hlc && queued.event.vc.garage === 1);
Mesh.setOnline(twin, "garage", true);
const merge = Mesh.syncNode(twin, "garage");
check("sync merges queued event", merge.merged === 1 && twin.queues.garage.length === 0);
check("merge queues authority-aware conflict", merge.conflicts.length === 1 &&
  twin.conflicts[0].status === "open");
check("conflict preserves BOTH values (no silent overwrite)",
  twin.conflicts[0].candidates.some((c) => c.value === "Rs 2,14,300") &&
  twin.conflicts[0].candidates.some((c) => c.value === "Rs 2,32,800"));
check("arbiter proposal picks highest-authority value (garage estimate)",
  twin.conflicts[0].proposal.value === "Rs 2,32,800");
const resolved = Mesh.resolveConflict(twin, twin.conflicts[0].id, true);
check("human approval resolves conflict, evidence retained",
  resolved.status === "approved" && resolved.candidates.length === 2);
check("downstream agents woke on sync.merged",
  twin.stream.some((s) => s.event === "sync.merged"));

// --- scripted scenario ---
twin = Mesh.createTwin();
const scen = Mesh.runOfflineScenario(twin);
check("scenario merges 4 offline events", scen.report.merged === 4, "merged=" + scen.report.merged);
check("scenario queues at least 1 conflict", scen.report.conflicts.length >= 1);
check("scenario sets supplementary + surveyor cap",
  twin.settlementInputs.supplementary === 18500 && twin.settlementInputs.surveyorApprovedCap === 198000);

// --- hash chain + replay + tamper detection ---
const chain = Mesh.verifyChain(twin.audit);
check("audit hash chain verifies", chain.ok === true && chain.entries === twin.audit.length);
const replay = Mesh.replayTo(twin, 3);
check("replay returns snapshot at event 3",
  replay.eventsApplied === 3 && replay.snapshot && typeof replay.snapshot.readiness === "number");
const tampered = JSON.parse(JSON.stringify(twin.audit));
tampered[2].summary = "tampered summary";
check("tampered audit entry breaks chain verification", Mesh.verifyChain(tampered).ok === false);

// --- SLA clock ---
twin = Mesh.createTwin();
let sla = Mesh.computeSla(twin, twin.slaConfig.intimationMs + 26 * 3600000);
check("SLA: allotment done, survey on-track at +26h",
  sla[0].status === "done" && sla[1].status === "on-track");
sla = Mesh.computeSla(twin, twin.slaConfig.intimationMs + 80 * 3600000);
check("SLA: survey report breached at +80h with penalty-risk label",
  sla[1].status === "breached" && /penalty/.test(sla[1].penaltyRisk));
check("SLA config carries configurable-timeline label", /configurable per insurer workflow/.test(twin.slaConfig.note));

// --- settlement ---
let s = Mesh.computeSettlement({});
check("settlement: default net = estimate - deductible - salvage",
  s.netBeforeCap === 214300 - 1000 - 3500, "net=" + s.netBeforeCap);
check("settlement: discharge blocked with open guardrails",
  s.dischargeVoucherAllowed === false && s.blockers.length === 4);
s = Mesh.computeSettlement({ correctedRegistration: true, correctedDate: true,
  documentsReceived: true, surveyorApproved: true });
check("settlement: all guardrails clear -> discharge allowed, readiness 100",
  s.dischargeVoucherAllowed === true && s.readiness === 100);
s = Mesh.computeSettlement({ supplementary: 18500, supplementaryApproved: true });
check("settlement: approved supplementary raises gross", s.gross === 214300 + 18500);
s = Mesh.computeSettlement({ supplementary: 18500, supplementaryApproved: false });
check("settlement: unapproved supplementary excluded + blocker raised",
  s.gross === 214300 && s.blockers.some((b) => /Supplementary/.test(b)));
s = Mesh.computeSettlement({ depreciationPct: 10 });
check("settlement: depreciation applied", s.depreciation === 21430);
s = Mesh.computeSettlement({ surveyorApprovedCap: 198000 });
check("settlement: surveyor cap bounds range high", s.rangeHigh === 198000 && s.rangeLow < s.rangeHigh);
check("settlement carries estimate disclaimer", /approval planning/.test(s.disclaimer));

// --- task graph ---
twin = Mesh.createTwin();
check("tasks: survey blocked by dependencies", Mesh.taskState(twin, twin.tasks[4]) === "blocked");
check("tasks: completing blocked task refused", Mesh.completeTask(twin, "t-survey").ok === false);
const readinessBefore = Mesh.computeReadiness(twin);
check("tasks: completing documents task succeeds", Mesh.completeTask(twin, "t-docs").ok === true);
check("tasks: completion syncs settlement input", twin.settlementInputs.documentsReceived === true);
Mesh.completeTask(twin, "t-date");
check("tasks: survey unlocks after dependencies", Mesh.taskState(twin,
  twin.tasks.filter((t) => t.id === "t-survey")[0]) === "ready");
check("tasks: readiness rises after completions", Mesh.computeReadiness(twin) > readinessBefore);
check("tasks: every task has owner + draft message",
  twin.tasks.every((t) => t.owner && /draft, not sent/.test(t.draft)));

// --- fraud signals ---
const fraud = Mesh.fraudSignals(Mesh.createTwin());
check("fraud signals: score in range with disclaimer",
  fraud.score > 0 && fraud.score <= 100 && /Not a fraud finding/.test(fraud.disclaimer));

// --- fact links ---
const links = Mesh.factLinks(Mesh.createTwin());
check("fact links include supports and contradicts",
  links.some((l) => l.relation === "supports") && links.some((l) => l.relation === "contradicts"));

// --- evaluation harness ---
const ev = Mesh.runEvaluation(Mesh.createTwin());
check("eval: 40 seeded cases", ev.cases === 40);
check("eval: precision >= 0.95 on seeded set", ev.precision >= 0.95, "p=" + ev.precision);
check("eval: recall >= 0.9 on seeded set", ev.recall >= 0.9, "r=" + ev.recall);
check("eval: sync replicas converge", ev.convergence.converged === true);
check("eval: provenance coverage 100%", ev.provenanceCoverage === 1);
check("eval: token reduction positive, honestly labelled",
  ev.tokenReductionPercent > 0 && /measured separately once configured/.test(ev.method));

/* ================================================================== */
/* ClaimMesh v3 tests                                                  */
/* ================================================================== */
const V3 = require("../js/v3-core.js");
console.log("\nClaimMesh v3 verification\n------------------------");

// --- hero workflow end-to-end ---
const hero = V3.verifyHeroWorkflow();
check("v3 hero: offline queue merges 4 events", hero.merged === 4, "merged=" + hero.merged);
check("v3 hero: conflict queued and human-approved", hero.conflictsQueued >= 1 && hero.conflictApproved === true);
check("v3 hero: evidence preserved after approval", hero.evidencePreserved === true);
check("v3 hero: supplementary + surveyor cap synced", hero.supplementary === 18500 && hero.surveyorCap === 198000);
check("v3 hero: ledger reconciles and audit verifies", hero.ledgerReconciles === true && hero.auditVerified === true);
check("v3 hero: replay covers full audit", hero.replayEvents >= 10);
check("v3 hero: overall workflow ok", hero.ok === true);

// --- roles / permissions ---
check("roles: customer can upload but cannot set surveyor cap",
  V3.canRole("customer", "upload_documents") === true && V3.canRole("customer", "set_surveyor_cap") === false);
check("roles: garage cannot approve own estimate", V3.canRole("garage", "approve_own_estimate") === false);
check("roles: insurer cannot overwrite evidence", V3.canRole("insurer", "overwrite_evidence") === false);
check("roles: unknown role rejected", V3.rolePermissions("admin") === null);

// --- completeness + drafts ---
const comp = V3.completeness(Mesh.createTwin());
check("completeness: blockers and who-blocks-whom present",
  comp.blockers.length >= 3 && comp.whoBlocksWhom.length === comp.blockers.length);
check("completeness: percent between 0 and 100", comp.percent > 0 && comp.percent < 100);
check("whatsapp draft labelled not sent (EN + HI)",
  /not sent/.test(V3.whatsappDraft(comp.blockers[0], "en")) && /not sent/.test(V3.whatsappDraft(comp.blockers[0], "hi")));

// --- item-wise ledger ---
const ledger = V3.approvalLedger(false);
check("ledger: garage total matches estimate Rs 2,14,300", ledger.garageTotal === 214300);
check("ledger: approved + reduced + rejected reconciles", ledger.reconciles === true);
check("ledger: every line has reason + clause", ledger.lines.every((l) => l.reason && l.clause));
const ledgerApproved = V3.approvalLedger(true);
check("ledger: supplementary evidence approves rejected line",
  ledgerApproved.approvedTotal > ledger.approvedTotal && ledgerApproved.rejectedTotal === 0 && ledgerApproved.reconciles === true);
check("ledger: supplementary total matches synced Rs 2,32,800 estimate",
  ledgerApproved.garageTotal === 232800 && ledgerApproved.approvedTotal === 224600);

// --- authenticity / custody ---
const auth = V3.authenticitySignals(Mesh.createTwin());
check("custody: chain complete for 5 documents", auth.chainComplete === true && auth.documents.length === 5);
check("custody: human-verification label present", /human verification/.test(auth.label));
check("custody: FIR flagged for verification", auth.mediumOrHigher >= 1);

// --- portfolio ---
const portfolio = V3.portfolioTriage();
check("portfolio: 5 synthetic claims ranked by urgency",
  portfolio.length === 5 && portfolio[0].urgency >= portfolio[portfolio.length - 1].urgency);
check("portfolio: hero claim present", portfolio.some((c) => c.hero && c.id === "CLM-2026-5519"));

// --- escalation ---
const escPack = V3.escalationPack(Mesh.createTwin());
check("escalation: chronology has events + pending + disclaimer",
  escPack.events.length >= 1 && escPack.pending.length >= 1 && /not legal advice/.test(escPack.disclaimer));

// --- Irys-style blackboard artefact ---
const bbTwin = Mesh.createTwin();
const artefact = V3.exportBlackboard(bbTwin);
check("blackboard: format + honesty label", artefact.format === "claimmesh-irys-blackboard-compatible" && /no hosted Irys/.test(artefact.honesty));
check("blackboard: typed entries carry provenance", artefact.blackboard.entries.length === 19 &&
  artefact.blackboard.entries.every((e) => e.provenance && e.provenance.line));
check("blackboard: signals/convergence/synthesis present",
  artefact.blackboard.signals.length >= 1 && !!artefact.blackboard.convergence && !!artefact.blackboard.synthesis);
check("blackboard: bb_* tool map present", artefact.toolMap.create === "bb_create" && artefact.toolMap.convergence === "bb_convergence");
const imported = V3.importBlackboard(JSON.stringify(artefact));
check("blackboard: export/import round-trip validates", imported.ok === true && imported.entries === 19);
check("blackboard: invalid artefact rejected", V3.importBlackboard({ format: "nope" }).ok === false);
check("blackboard: provenance-stripped artefact rejected", (() => {
  const bad = JSON.parse(JSON.stringify(artefact));
  delete bad.blackboard.entries[0].provenance;
  return V3.importBlackboard(bad).ok === false;
})());

// --- intake simulation ---
const intake = V3.intakeCandidates("Vehicle Registration: MH12KT4821\nAccident date: 14 Dec 2026\nGarage estimate: Rs 2,14,300");
check("intake: candidate facts extracted with line provenance",
  intake.candidates.length >= 3 && intake.candidates.every((c) => c.line && c.lineNumber >= 1));
check("intake: candidates require human confirmation",
  intake.candidates.every((c) => /human confirmation/.test(c.status)));

// --- adversarial evaluation ---
const adv = V3.adversarialEval();
check("adversarial eval: traps produce honest FP/FN", adv.fp === 1 && adv.fn === 1);
check("adversarial eval: precision/recall computed", adv.precision > 0.8 && adv.recall > 0.8);
check("adversarial eval: pilot-accuracy label", /measured during pilot/.test(adv.label));

// --- persistence-safe serialization ---
const saved = V3.serializeState({ role: "garage", lang: "hi", guidedStep: 3, settlementInputs: { deductible: 1000 }, completedTasks: ["t-docs"] });
const restored = V3.deserializeState(saved);
check("persistence: serialize/deserialize round-trip", restored.role === "garage" && restored.lang === "hi" && restored.completedTasks[0] === "t-docs");
check("persistence: corrupt state rejected safely", V3.deserializeState("{nope") === null && V3.deserializeState('{"version":2}') === null);

// --- audit pack + hashing fallback ---
const pack = V3.auditPack(Mesh.createTwin());
check("audit pack: verification + escalation included", pack.verification.ok === true && !!pack.escalation);
check("audit hash fallback labelled", /^fallback-cyrb53:/.test(V3.fallbackHash("claimmesh")));
check("business v3: wedge + validation + no fake traction",
  /trust layer/.test(V3.BUSINESS_V3.wedge) && V3.BUSINESS_V3.validation.length >= 4);


/* ================================================================== */
/* Workspace configuration + dynamic records                           */
/* ================================================================== */
const Workspace = require("../js/config.js");
console.log("\nWorkspace configuration verification\n------------------------");

const customConfig = Workspace.normalizeConfig({
  workspaceName: "Regional Motor Claims",
  organisationName: "Example Claims Operations",
  currency: "INR", locale: "en-IN",
  claim: { id: "CLM-TEST-42", type: "Motor own-damage", vehicle: "MH12AB1234" },
  parties: [{ id: "garage", label: "Workshop", organisation: "North Workshop", role: "Repairs" }],
  sla: { surveyorAllotmentHours: 12, surveyReportHours: 48, decisionHours: 120, paymentHours: 240, atRiskWindowPercent: 50 },
  approvals: { autoApproveBelow: 5000, managerApprovalAbove: 100000, evidenceConfidenceThreshold: 0.9 },
  settlement: { depreciationPercent: 10, excess: 2000, salvage: 1000, rangeLowFactor: 0.9 },
  documents: [
    { id: "estimate", label: "Estimate", owner: "garage", blocks: ["surveyor"] },
    { id: "survey", label: "Survey", owner: "surveyor", blocks: ["insurer"] }
  ],
  notifications: { language: "hi" }
});
check("config: custom workspace/claim/party retained",
  customConfig.workspaceName === "Regional Motor Claims" &&
  customConfig.claim.id === "CLM-TEST-42" &&
  customConfig.parties.find((p) => p.id === "garage").label === "Workshop");
check("config: serialize/deserialize round-trip",
  Workspace.deserializeConfig(Workspace.serializeConfig(customConfig)).config.sla.decisionHours === 120);
check("config: invalid JSON rejected without throwing",
  Workspace.deserializeConfig("{nope").ok === false);
check("config: values clamped to safe ranges",
  Workspace.normalizeConfig({ approvals: { evidenceConfidenceThreshold: 4 }, settlement: { rangeLowFactor: 2 } })
    .approvals.evidenceConfidenceThreshold === 1);

let dynamic = Workspace.seedDynamicState();
const dynamicLedger = Workspace.deriveLedger(dynamic.ledgerLines, customConfig);
check("dynamic ledger: totals derive from editable lines",
  dynamicLedger.garageTotal === 214300 && dynamicLedger.approvedTotal === 177700 && dynamicLedger.reconciles);
const addedLine = Workspace.addEstimateLine(dynamic, {
  part: "Wheel alignment", garage: 4500, status: "pending", reason: "Awaiting survey", clause: "Repair charges"
});
dynamic = addedLine.state;
check("dynamic line: addition recalculates garage total",
  Workspace.deriveLedger(dynamic.ledgerLines, customConfig).garageTotal === 218800);
const decided = Workspace.decideApproval(dynamic, {
  lineId: addedLine.line.id, status: "reduced", approved: 3000, reason: "Schedule rate applied", clause: "Repair charges"
});
dynamic = decided.state;
check("dynamic approval: decision recalculates approved total",
  decided.ok && Workspace.deriveLedger(dynamic.ledgerLines, customConfig).approvedTotal === 180700);

const customChecklist = Workspace.deriveChecklist(customConfig, dynamic, {});
check("dynamic checklist: configured documents drive blockers",
  customChecklist.items.length === 2 && customChecklist.blockers.length === 1);
dynamic = Workspace.setDocumentStatus(dynamic, "survey", "received").state;
check("dynamic checklist: status edit clears blocker",
  Workspace.deriveChecklist(customConfig, dynamic, {}).percent === 100);

const customSettlement = Workspace.deriveSettlement({
  config: customConfig, ledgerLines: dynamic.ledgerLines, dynamicState: dynamic,
  inputs: { correctedRegistration: true, correctedDate: true }
});
check("dynamic settlement: config depreciation/excess/salvage/range applied",
  customSettlement.depreciation === 18070 && customSettlement.excess === 2000 &&
  customSettlement.rangeLow === Math.round(customSettlement.rangeHigh * 0.9));
const customSla = Workspace.deriveSla(customConfig, 30, {});
check("dynamic SLA: configured targets and warning window applied",
  customSla[0].status === "breached" && customSla[1].status === "at-risk" && customSla[1].dueHours === 48);
const readiness = Workspace.deriveReadiness({
  checklist: Workspace.deriveChecklist(customConfig, dynamic, {}),
  tasks: [{ status: "done", owner: "insurer", title: "Done" }, { status: "open", owner: "garage", title: "Repair" }],
  openConflicts: 0, ledger: Workspace.deriveLedger(dynamic.ledgerLines, customConfig)
});
check("dynamic readiness: components and next actions derived",
  readiness.readiness > 50 && readiness.nextActions.some((a) => a.title === "Repair"));
const ranked = Workspace.portfolioTriage(dynamic.portfolioClaims, customConfig, {
  stage: "Decision", amount: 218800, slaHoursLeft: 2, blockers: 3, party: "Workshop"
});
check("dynamic portfolio: primary claim uses configured ID and live values",
  ranked.some((c) => c.primary && c.id === "CLM-TEST-42" && c.amount === 218800));

const partyUpdate = Workspace.addPartyUpdate(dynamic, {
  party: "garage", field: "repair_status", value: "Repair started", summary: "Parts received"
});
check("dynamic party update: recorded with party/field/value",
  partyUpdate.update.party === "garage" && partyUpdate.state.partyUpdates.length === 1);
const evidence = Workspace.addEvidenceItem(partyUpdate.state, {
  title: "Inspection note", party: "surveyor", field: "damage_note",
  value: "Impact verified", sourceLine: "Impact mark verified on inner panel", confidence: 0.94
});
check("dynamic evidence: provenance fields retained",
  evidence.item.sourceLine.includes("inner panel") && evidence.item.confidence === 0.94);
check("dynamic state: serialize/deserialize round-trip",
  Workspace.deserializeDynamicState(Workspace.serializeDynamicState(evidence.state)).evidenceItems.length === 1);


// --- configurable agent orchestration ---
let agentState = Workspace.enqueueAgentTasks(
  Workspace.seedDynamicState(), Workspace.DEFAULT_CONFIG,
  { blockers: 2, openConflicts: 1, approvalRoute: "Manager approval required", settlementRange: "INR 1-2" },
  "test run"
).state;
check("agents: registry has six configurable agents with tools/gates",
  Workspace.DEFAULT_CONFIG.agents.length === 6 &&
  Workspace.DEFAULT_CONFIG.agents.every((a) => a.inputs.length && a.outputs.length && a.tools.length && a.blackboardKeys.length));
check("agents: enqueue creates dependent queued tasks + trace",
  agentState.agentTasks.length === 6 && agentState.agentTasks.every((t) => t.status === "queued") &&
  agentState.agentTrace.length === 6);
let agentRun = Workspace.runReadyAgentTasks(agentState, Workspace.DEFAULT_CONFIG, {});
agentState = agentRun.state;
check("agents: ready tasks run and human gates wait",
  agentState.agentTasks.filter((t) => t.status === "completed").length === 2 &&
  agentState.agentTasks.filter((t) => t.status === "waiting_approval").length === 2);
const conflictTask = agentState.agentTasks.find((t) => t.agentId === "conflict");
const approvedAgent = Workspace.transitionAgentTask(agentState, conflictTask.id, "approve", Workspace.DEFAULT_CONFIG, {});
check("agents: human approval completes gated task with trace",
  approvedAgent.ok && approvedAgent.task.status === "completed" &&
  approvedAgent.state.agentTrace.some((t) => t.taskId === conflictTask.id && t.to === "completed"));

const disabledConfig = Workspace.normalizeConfig({
  agents: [{ id: "intake", enabled: false }]
});
let disabledState = Workspace.enqueueAgentTasks(Workspace.seedDynamicState(), disabledConfig, {}, "disabled test").state;
const disabledRun = Workspace.transitionAgentTask(
  disabledState, disabledState.agentTasks[0].id, "run", disabledConfig, {});
check("agents: disabled agent fails visibly instead of running",
  disabledRun.ok === false && disabledRun.task.status === "failed" && /disabled/.test(disabledRun.message));

const strictConfig = Workspace.normalizeConfig({
  agents: [{ id: "intake", confidenceThreshold: 0.99, retryLimit: 1 }]
});
let strictState = Workspace.enqueueAgentTasks(
  Workspace.seedDynamicState(), strictConfig, { evidenceConfidence: 0.8 }, "threshold test").state;
let strictRun = Workspace.transitionAgentTask(strictState, strictState.agentTasks[0].id, "run", strictConfig, {});
check("agents: confidence below threshold fails task",
  strictRun.ok === false && /below configured threshold/.test(strictRun.message));
let retried = Workspace.transitionAgentTask(strictRun.state, strictRun.task.id, "retry", strictConfig, { confidence: 0.995 });
check("agents: failed task can retry within limit",
  retried.ok && retried.task.status === "queued" && retried.task.confidence === 0.995);
let retryRun = Workspace.transitionAgentTask(retried.state, retried.task.id, "run", strictConfig, {});
check("agents: retry can complete after confidence correction",
  retryRun.ok && retryRun.task.status === "completed" && retryRun.task.attempts === 2);
check("agents: config import/export preserves agent settings",
  Workspace.deserializeConfig(Workspace.serializeConfig(strictConfig)).config.agents[0].confidenceThreshold === 0.99);
check("agents: dynamic persistence preserves queue and trace",
  Workspace.deserializeDynamicState(Workspace.serializeDynamicState(retryRun.state)).agentTrace.length >= 4);
check("agents: architecture mapping is honest about hosted services",
  /no hosted MCP server is called/.test(Workspace.deriveAgentOps(retryRun.state, strictConfig).architecture.mcp));

const appSource = require("fs").readFileSync(__dirname + "/../js/app.js", "utf8");
check("guided walkthrough: no ledger shadowing crash", !/var ledger = ledger\(\);/.test(appSource) && /var ledgerData = ledger\(\);/.test(appSource));
check("guided walkthrough: all seven steps present", [1,2,3,4,5,6].every(n => appSource.includes("guidedStep === " + n)) && appSource.includes("Step 7"));

console.log("\nV3 hero workflow snapshot:");
console.log(JSON.stringify(hero, null, 2));
console.log("\nAdversarial evaluation snapshot:");
console.log(JSON.stringify({ tp: adv.tp, fp: adv.fp, fn: adv.fn, tn: adv.tn, precision: adv.precision, recall: adv.recall }, null, 2));

console.log("\nEvaluation snapshot (seeded synthetic):");
console.log(JSON.stringify(ev, null, 2));

console.log("------------------------");
console.log(passed + " passed, " + failed + " failed");
console.log("\nBenchmark snapshot (local simulation, synthetic corpus):");
console.log(JSON.stringify(bench, null, 2));

process.exit(failed === 0 ? 0 : 1);
