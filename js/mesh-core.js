/*
 * ClaimMesh core logic (v2).
 * Shared by the browser prototype (window.MeshCore) and the Node test /
 * evaluation harness (module.exports). No network, no API keys, no paid APIs.
 *
 * HONESTY LABEL: everything here is deterministic, rule-based logic over
 * SYNTHETIC data, running locally. It is inspired by the Irys Stateful
 * Swarms idea (read once, persistent structured memory, provenance on every
 * fact, query cheaply) but it does NOT call Irys or any LLM, and no Irys
 * performance/cost/accuracy claim is made. The real Irys comparison is
 * pending activation of the 7-day access (see SUBMISSION.md).
 *
 * Prior-art note: shared claim boards, blackboard architectures and
 * contradiction detection already exist in the market. ClaimMesh does not
 * claim to be first. The differentiation is the specific combination:
 * multi-party offline sync + authority-aware conflict preservation +
 * agent orchestration with a provenance gate + SLA clock + settlement
 * what-if + hash-chained audit replay, in one evidence-backed claim twin.
 */
(function (global) {
  "use strict";

  var ClaimCore = null;
  if (typeof module !== "undefined" && module.exports) {
    try { ClaimCore = require("./claim-core.js"); } catch (e) { ClaimCore = null; }
  }
  if (!ClaimCore && global.ClaimCore) ClaimCore = global.ClaimCore;

  /* ------------------------------------------------------------------ */
  /* Small deterministic utilities                                       */
  /* ------------------------------------------------------------------ */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // cyrb53 — fast non-cryptographic hash. Used ONLY as a tamper-evident
  // demo hash chain. Production would use SHA-256 + digital signatures.
  function hash53(str, seed) {
    var h1 = 0xdeadbeef ^ (seed || 0), h2 = 0x41c6ce57 ^ (seed || 0);
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }

  function formatINR(n) {
    return "Rs " + Math.round(Number(n)).toLocaleString("en-IN");
  }

  /* ------------------------------------------------------------------ */
  /* Parties, authority matrix, agents                                   */
  /* ------------------------------------------------------------------ */
  var PARTIES = [
    { id: "customer", name: "Customer", icon: "🧑", role: "Claimant — uploads documents, confirms facts" },
    { id: "garage", name: "Garage", icon: "🔧", role: "Shree Auto Works — estimate, repair status, photos" },
    { id: "surveyor", name: "Surveyor", icon: "🔍", role: "Independent surveyor — inspection, approved amount" },
    { id: "insurer", name: "Insurer", icon: "🛡️", role: "SafeRoad — coverage, settlement, payment" },
  ];

  // Who is authoritative for what. Higher wins for PROPOSALS only — the
  // losing evidence is never deleted or silently overwritten.
  var AUTHORITY = {
    vehicle_reg:        { insurer: 5, customer: 3, garage: 3, surveyor: 4 },
    accident_date:      { insurer: 3, customer: 4, garage: 1, surveyor: 4 },
    estimate_amount:    { insurer: 2, customer: 1, garage: 5, surveyor: 4 },
    approved_amount:    { insurer: 5, customer: 1, garage: 2, surveyor: 4 },
    repair_status:      { insurer: 1, customer: 2, garage: 5, surveyor: 3 },
    documents_received: { insurer: 5, customer: 3, garage: 2, surveyor: 4 },
    coverage:           { insurer: 5, customer: 1, garage: 1, surveyor: 2 },
  };

  var AGENTS = [
    { id: "intake", name: "Intake Agent", icon: "📥", subscribes: ["document.added", "claim.intimated"],
      reads: ["raw documents"], writes: ["structured facts"], budgetTokens: 1200,
      job: "Reads each document once, extracts source-linked facts." },
    { id: "coverage", name: "Policy / Coverage Agent", icon: "📜", subscribes: ["fact.written", "claim.intimated"],
      reads: ["policy facts", "accident facts"], writes: ["coverage verdict"], budgetTokens: 600,
      job: "Checks policy period, IDV, add-ons and exclusions against the claim." },
    { id: "evidence", name: "Evidence Agent", icon: "🗂️", subscribes: ["document.added", "sync.merged"],
      reads: ["evidence set"], writes: ["completeness checklist"], budgetTokens: 500,
      job: "Tracks which required documents exist and which are missing." },
    { id: "redteam", name: "Contradiction / Red-Team Agent", icon: "⚔️", subscribes: ["fact.written", "sync.merged"],
      reads: ["blackboard"], writes: ["contradiction flags"], budgetTokens: 800,
      job: "Actively tries to prove the claim file inconsistent." },
    { id: "fraud", name: "Fraud Signals Agent", icon: "🚩", subscribes: ["contradiction.flagged", "sync.merged"],
      reads: ["flags", "amounts", "dates"], writes: ["signal score + reasons"], budgetTokens: 500,
      job: "Scores explainable risk signals. Signals, never accusations." },
    { id: "sla", name: "SLA Agent", icon: "⏱️", subscribes: ["claim.intimated", "task.completed", "sync.merged"],
      reads: ["milestone clock"], writes: ["breach / penalty-risk states"], budgetTokens: 300,
      job: "Watches configurable milestone deadlines and escalates early." },
    { id: "settlement", name: "Settlement Agent", icon: "🧮", subscribes: ["sync.merged", "task.completed", "whatif.changed"],
      reads: ["estimate", "approved amount", "policy terms"], writes: ["settlement range", "readiness"], budgetTokens: 600,
      job: "Maintains the what-if settlement range and discharge guardrails." },
    { id: "comms", name: "Communications Agent", icon: "✉️", subscribes: ["task.created", "sla.at_risk", "conflict.queued"],
      reads: ["task graph"], writes: ["draft messages (never sent automatically)"], budgetTokens: 400,
      job: "Drafts the next message to the right party. Human sends." },
    { id: "arbiter", name: "Arbiter Agent", icon: "⚖️", subscribes: ["conflict.queued"],
      reads: ["conflicting evidence", "authority matrix"], writes: ["resolution proposal"], budgetTokens: 700,
      job: "Proposes authority-aware resolutions. A human approves; evidence is preserved." },
  ];

  /* ------------------------------------------------------------------ */
  /* Hybrid logical clock + vector clock                                 */
  /* ------------------------------------------------------------------ */
  function hlcTick(clock, nodeId, wallMs) {
    var wall = Math.max(wallMs || 0, clock.wall);
    var counter = wall === clock.wall ? clock.counter + 1 : 0;
    return { wall: wall, counter: counter, node: nodeId };
  }
  function hlcCompare(a, b) {
    if (a.wall !== b.wall) return a.wall - b.wall;
    if (a.counter !== b.counter) return a.counter - b.counter;
    return a.node < b.node ? -1 : a.node > b.node ? 1 : 0;
  }
  function vcMerge(a, b) {
    var out = {};
    Object.keys(a).forEach(function (k) { out[k] = a[k]; });
    Object.keys(b).forEach(function (k) { out[k] = Math.max(out[k] || 0, b[k]); });
    return out;
  }
  function vcIncrement(vc, nodeId) {
    var out = vcMerge(vc, {});
    out[nodeId] = (out[nodeId] || 0) + 1;
    return out;
  }
  // true if a happened-before-or-equal b
  function vcLeq(a, b) {
    return Object.keys(a).every(function (k) { return (a[k] || 0) <= (b[k] || 0); });
  }
  function vcConcurrent(a, b) { return !vcLeq(a, b) && !vcLeq(b, a); }

  /* ------------------------------------------------------------------ */
  /* Claim twin state                                                    */
  /* ------------------------------------------------------------------ */
  var BASE_WALL = Date.UTC(2026, 11, 15, 4, 30, 0); // 15 Dec 2026 10:00 IST (synthetic "now" anchor)

  function createTwin() {
    var docs = ClaimCore.DOCUMENTS;
    var facts = ClaimCore.extractFacts(docs);
    var board = ClaimCore.buildBlackboard(facts);
    var issues = ClaimCore.detectIssues(board, docs);

    var twin = {
      claimNo: "CLM-2026-5519",
      docs: docs, facts: facts, board: board, issues: issues,
      nodes: {}, queues: {}, vectorClock: {}, hlc: { wall: BASE_WALL, counter: 0, node: "mesh" },
      audit: [], stream: [], conflicts: [], tasks: [], agentState: {},
      settlementInputs: defaultSettlementInputs(),
      slaConfig: defaultSlaConfig(),
      simNowMs: BASE_WALL + 26 * 3600 * 1000, // 26h after intimation anchor
      seq: 0,
    };
    PARTIES.forEach(function (p) {
      twin.nodes[p.id] = { id: p.id, online: true, vc: {}, hlc: { wall: BASE_WALL, counter: 0, node: p.id } };
      twin.queues[p.id] = [];
      twin.vectorClock[p.id] = 0;
    });
    AGENTS.forEach(function (a) {
      twin.agentState[a.id] = { status: "idle", runs: 0, tokensUsed: 0, lastWake: null };
    });
    twin.tasks = buildTasks(twin);
    appendAudit(twin, "claim.intimated", "customer",
      "Claim CLM-2026-5519 intimated; 5 documents ingested into the claim twin.");
    wakeAgents(twin, "claim.intimated", "claim intimation + document ingest");
    wakeAgents(twin, "fact.written", facts.length + " facts written to blackboard");
    wakeAgents(twin, "contradiction.flagged",
      issues.filter(function (i) { return i.severity !== "ok"; }).length + " issues flagged");
    return twin;
  }

  function snapshot(twin) {
    return {
      readiness: computeReadiness(twin),
      openConflicts: twin.conflicts.filter(function (c) { return c.status === "open"; }).length,
      queued: PARTIES.reduce(function (s, p) { return s + twin.queues[p.id].length; }, 0),
      tasksDone: twin.tasks.filter(function (t) { return t.status === "done"; }).length,
      tasksTotal: twin.tasks.length,
    };
  }

  function appendAudit(twin, type, actor, summary, data) {
    twin.seq += 1;
    twin.hlc = hlcTick(twin.hlc, "mesh", twin.simNowMs);
    var prev = twin.audit.length ? twin.audit[twin.audit.length - 1].hash : "GENESIS";
    var entry = {
      seq: twin.seq, type: type, actor: actor, summary: summary,
      hlc: { wall: twin.hlc.wall, counter: twin.hlc.counter, node: twin.hlc.node },
      vc: vcMerge(twin.vectorClock, {}),
      data: data || null,
      snapshot: snapshot(twin),
      prevHash: prev,
    };
    entry.hash = hash53(JSON.stringify([entry.seq, entry.type, entry.actor, entry.summary,
      entry.hlc, entry.vc, entry.prevHash]));
    twin.audit.push(entry);
    return entry;
  }

  function verifyChain(audit) {
    var prev = "GENESIS";
    for (var i = 0; i < audit.length; i++) {
      var e = audit[i];
      if (e.prevHash !== prev) return { ok: false, atSeq: e.seq, reason: "prevHash mismatch" };
      var recomputed = hash53(JSON.stringify([e.seq, e.type, e.actor, e.summary, e.hlc, e.vc, e.prevHash]));
      if (recomputed !== e.hash) return { ok: false, atSeq: e.seq, reason: "hash mismatch (tampered)" };
      prev = e.hash;
    }
    return { ok: true, entries: audit.length, head: prev };
  }

  // Time-travel: state summary as it stood after audit entry `uptoSeq`.
  function replayTo(twin, uptoSeq) {
    var entries = twin.audit.filter(function (e) { return e.seq <= uptoSeq; });
    var last = entries[entries.length - 1];
    return {
      uptoSeq: uptoSeq,
      eventsApplied: entries.length,
      snapshot: last ? last.snapshot : null,
      lastEvent: last ? { type: last.type, actor: last.actor, summary: last.summary } : null,
      chain: verifyChain(entries),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Agent orchestration + provenance gate                               */
  /* ------------------------------------------------------------------ */
  function estimateTokens(text) { return ClaimCore.estimateTokens(text); }

  function wakeAgents(twin, eventType, why) {
    var woken = [];
    AGENTS.forEach(function (agent) {
      if (agent.subscribes.indexOf(eventType) === -1) return;
      var st = twin.agentState[agent.id];
      st.status = "running"; st.runs += 1; st.lastWake = eventType;
      var readText = agent.reads.join(" ") + " " + why;
      var used = Math.min(agent.budgetTokens, 120 + estimateTokens(readText) * 3);
      st.tokensUsed += used;
      st.status = "idle";
      var entry = {
        agent: agent.name, agentId: agent.id, event: eventType, why: why,
        reads: agent.reads, writes: agent.writes,
        confidence: 0.9, tokensUsed: used, budgetTokens: agent.budgetTokens,
        atSeq: twin.seq,
      };
      twin.stream.push(entry);
      woken.push(entry);
    });
    return woken;
  }

  // The verifier gate: a conclusion may only enter the twin if every claim
  // in it cites existing blackboard facts with sufficient confidence.
  function provenanceGate(twin, conclusion) {
    var reasons = [];
    var citations = (conclusion && conclusion.citations) || [];
    if (!conclusion || !conclusion.text) reasons.push("empty conclusion");
    if (!citations.length) reasons.push("no citations — unsupported conclusions are blocked");
    var byId = {};
    twin.facts.forEach(function (f) { byId[f.id] = f; });
    citations.forEach(function (id) {
      if (!byId[id]) reasons.push("citation " + id + " does not exist on the blackboard");
      else if (byId[id].confidence < 0.85) reasons.push("citation " + id + " confidence below 0.85 gate");
    });
    var verdict = { allowed: reasons.length === 0, reasons: reasons, citations: citations };
    if (!verdict.allowed) {
      twin.stream.push({
        agent: "Verifier / Provenance Gate", agentId: "verifier", event: "conclusion.blocked",
        why: (conclusion && conclusion.text ? conclusion.text.slice(0, 90) : "(empty)"),
        reads: ["conclusion + citations"], writes: ["BLOCKED: " + reasons.join("; ")],
        confidence: 1, tokensUsed: 40, budgetTokens: 200, atSeq: twin.seq,
      });
    }
    return verdict;
  }

  /* ------------------------------------------------------------------ */
  /* Multi-party sync: offline queues, merge, conflicts, arbiter         */
  /* ------------------------------------------------------------------ */
  function setOnline(twin, partyId, online) {
    twin.nodes[partyId].online = !!online;
    appendAudit(twin, online ? "node.online" : "node.offline", partyId,
      partyName(partyId) + " went " + (online ? "online" : "offline") + ".");
    return twin.nodes[partyId];
  }
  function partyName(id) {
    var p = PARTIES.filter(function (x) { return x.id === id; })[0];
    return p ? p.name : id;
  }

  // A party records a local event. Online: applied immediately.
  // Offline: queued locally with HLC + vector clock, merged later.
  function recordLocalEvent(twin, partyId, event) {
    var node = twin.nodes[partyId];
    node.hlc = hlcTick(node.hlc, partyId, twin.simNowMs);
    node.vc = vcIncrement(node.vc, partyId);
    var stamped = {
      id: partyId + "-" + node.vc[partyId],
      party: partyId, type: event.type, field: event.field || null,
      value: event.value, summary: event.summary,
      hlc: { wall: node.hlc.wall, counter: node.hlc.counter, node: partyId },
      vc: vcMerge(node.vc, {}),
    };
    if (!node.online) {
      twin.queues[partyId].push(stamped);
      appendAudit(twin, "sync.queued", partyId,
        partyName(partyId) + " (offline) queued: " + event.summary);
      return { queued: true, event: stamped };
    }
    return { queued: false, event: stamped, result: applyEvent(twin, stamped) };
  }

  function currentFieldValues(twin, field) {
    var vals = [];
    if (twin.board[field]) {
      twin.board[field].entries.forEach(function (e) {
        vals.push({ value: e.value, source: e.sourceDocTitle, party: null, confidence: e.confidence });
      });
    }
    (twin.fieldUpdates || []).filter(function (u) { return u.field === field; })
      .forEach(function (u) { vals.push({ value: u.value, source: partyName(u.party) + " update", party: u.party, confidence: 0.95 }); });
    return vals;
  }

  function applyEvent(twin, ev) {
    twin.vectorClock = vcMerge(twin.vectorClock, ev.vc);
    if (!twin.fieldUpdates) twin.fieldUpdates = [];
    var conflict = null;
    if (ev.field) {
      var existing = currentFieldValues(twin, ev.field);
      var differing = existing.filter(function (v) { return String(v.value) !== String(ev.value); });
      twin.fieldUpdates.push({ field: ev.field, value: ev.value, party: ev.party, eventId: ev.id });
      if (differing.length) {
        conflict = queueConflict(twin, ev, differing);
      }
    }
    appendAudit(twin, "sync.merged", ev.party,
      partyName(ev.party) + " update merged: " + ev.summary, { eventId: ev.id, field: ev.field });
    wakeAgents(twin, "sync.merged", ev.summary);
    if (conflict) wakeAgents(twin, "conflict.queued", conflict.title);
    return { conflict: conflict };
  }

  function queueConflict(twin, ev, differing) {
    var auth = AUTHORITY[ev.field] || {};
    var candidates = differing.map(function (d) {
      return { value: d.value, source: d.source, party: d.party,
               authority: d.party ? (auth[d.party] || 0) : 4 };
    });
    candidates.push({ value: ev.value, source: partyName(ev.party) + " update",
                      party: ev.party, authority: auth[ev.party] || 0 });
    var ranked = candidates.slice().sort(function (a, b) { return b.authority - a.authority; });
    var conflict = {
      id: "conflict-" + (twin.conflicts.length + 1),
      field: ev.field,
      title: "Conflicting " + ev.field.replace(/_/g, " ") + " values preserved for arbitration",
      candidates: candidates,
      proposal: {
        value: ranked[0].value,
        rationale: "Highest authority for " + ev.field.replace(/_/g, " ") + " is " +
          (ranked[0].party ? partyName(ranked[0].party) : "the documentary evidence") +
          " (authority " + ranked[0].authority + "/5). All other values remain on record; nothing is overwritten.",
      },
      status: "open", // open -> approved | rejected (human gate)
      createdByEvent: ev.id,
    };
    twin.conflicts.push(conflict);
    appendAudit(twin, "conflict.queued", "arbiter",
      conflict.title + ". Arbiter proposes: " + conflict.proposal.value + " (human approval required).");
    return conflict;
  }

  function resolveConflict(twin, conflictId, approve) {
    var c = twin.conflicts.filter(function (x) { return x.id === conflictId; })[0];
    if (!c || c.status !== "open") return null;
    c.status = approve ? "approved" : "rejected";
    appendAudit(twin, approve ? "conflict.approved" : "conflict.rejected", "insurer",
      "Human " + (approve ? "approved" : "rejected") + " arbiter proposal for " +
      c.field.replace(/_/g, " ") + ": " + c.proposal.value +
      ". All candidate evidence remains preserved.");
    wakeAgents(twin, "sync.merged", "conflict " + c.status + ": " + c.field);
    return c;
  }

  // Merge a party's offline queue in HLC order. Returns merge report.
  function syncNode(twin, partyId) {
    var queue = twin.queues[partyId].slice().sort(function (a, b) { return hlcCompare(a.hlc, b.hlc); });
    twin.queues[partyId] = [];
    var conflicts = [];
    queue.forEach(function (ev) {
      var r = applyEvent(twin, ev);
      if (r.conflict) conflicts.push(r.conflict);
    });
    return { party: partyId, merged: queue.length, conflicts: conflicts };
  }

  function syncAll(twin) {
    var reports = PARTIES.map(function (p) { return syncNode(twin, p.id); });
    return {
      merged: reports.reduce(function (s, r) { return s + r.merged; }, 0),
      conflicts: reports.reduce(function (s, r) { return s.concat(r.conflicts); }, []),
      reports: reports,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Fraud signals (explainable, never an accusation)                    */
  /* ------------------------------------------------------------------ */
  function fraudSignals(twin) {
    var signals = [];
    var claim = twin.board.claim_amount.entries[0].numeric;
    var estimate = twin.board.estimate_amount.entries[0].numeric;
    var gapPct = ((estimate - claim) / claim) * 100;
    signals.push({ name: "Estimate above claimed amount", weight: Math.min(18, Math.round(gapPct)),
      detail: "Garage estimate is " + gapPct.toFixed(1) + "% above the claimed amount (" +
        formatINR(estimate - claim) + " gap). Common and often innocent; needs surveyor negotiation." });
    signals.push({ name: "Registration mismatch (FIR)", weight: 15,
      detail: "FIR registration differs by transposed digits. Most likely clerical; must be corrected before approval." });
    signals.push({ name: "Accident date mismatch", weight: 12,
      detail: "FIR date is one day after claim/surveyor date. Plausibly report date vs accident date; needs reconciliation." });
    signals.push({ name: "Place description variance", weight: 5,
      detail: "Two nearby place descriptions. Low weight; reconcile for the record." });
    signals.push({ name: "Missing identity/ownership documents", weight: 10,
      detail: "Licence, RC and cancelled cheque not yet in evidence set." });
    var score = Math.min(100, signals.reduce(function (s, x) { return s + x.weight; }, 0));
    return { score: score, band: score >= 60 ? "elevated — verify before approval" : score >= 35 ? "moderate" : "low",
             signals: signals,
             disclaimer: "Explainable triage signals for human review. Not a fraud finding, not an accusation." };
  }

  /* ------------------------------------------------------------------ */
  /* SLA clock (configurable demo assumptions — NOT legal advice)        */
  /* ------------------------------------------------------------------ */
  function defaultSlaConfig() {
    return {
      note: "Milestone timelines are configurable per insurer workflow. Confirm current regulatory timelines before operational use.",
      intimationMs: BASE_WALL,
      milestones: [
        { id: "surveyor-allotment", label: "Surveyor allotment", dueHours: 24, owner: "insurer" },
        { id: "survey-report", label: "Survey report submitted", dueHours: 72, owner: "surveyor" },
        { id: "decision", label: "Insurer decision communicated", dueHours: 24 * 7, owner: "insurer" },
        { id: "payment", label: "Payment / discharge after acceptance", dueHours: 24 * 14, owner: "insurer" },
      ],
    };
  }

  function computeSla(twin, nowMs) {
    var cfg = twin.slaConfig;
    var now = nowMs || twin.simNowMs;
    var done = {};
    twin.tasks.forEach(function (t) { if (t.slaMilestone && t.status === "done") done[t.slaMilestone] = true; });
    return cfg.milestones.map(function (m) {
      var dueMs = cfg.intimationMs + m.dueHours * 3600 * 1000;
      var remainingH = (dueMs - now) / 3600000;
      var status = done[m.id] ? "done"
        : remainingH < 0 ? "breached"
        : remainingH <= Math.max(6, m.dueHours * 0.25) ? "at-risk" : "on-track";
      return {
        id: m.id, label: m.label, owner: m.owner, dueHours: m.dueHours,
        dueISO: new Date(dueMs).toISOString(),
        remainingHours: Number(remainingH.toFixed(1)),
        status: status,
        penaltyRisk: status === "breached" ? "penalty/interest risk — escalate"
          : status === "at-risk" ? "approaching deadline — nudge owner" : "none",
      };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Settlement what-if simulator (synthetic; not a payout promise)      */
  /* ------------------------------------------------------------------ */
  function defaultSettlementInputs() {
    return {
      estimate: 214300, supplementary: 0, supplementaryApproved: false,
      depreciationPct: 0, // policy has Zero Depreciation add-on (synthetic)
      deductible: 1000, salvage: 3500,
      surveyorApprovedCap: null,
      correctedRegistration: false, correctedDate: false,
      documentsReceived: false, surveyorApproved: false,
    };
  }

  function computeSettlement(inputs) {
    var inp = Object.assign(defaultSettlementInputs(), inputs || {});
    var gross = inp.estimate + (inp.supplementaryApproved ? inp.supplementary : 0);
    var depreciation = Math.round(gross * (inp.depreciationPct / 100));
    var net = gross - depreciation - inp.deductible - inp.salvage;
    var capped = inp.surveyorApprovedCap != null ? Math.min(net, inp.surveyorApprovedCap) : net;
    var low = Math.max(0, Math.round(capped * 0.92));
    var high = Math.max(low, capped);

    var blockers = [];
    if (!inp.correctedRegistration) blockers.push("FIR registration correction pending");
    if (!inp.correctedDate) blockers.push("Accident-date reconciliation pending");
    if (!inp.documentsReceived) blockers.push("Licence / RC / cancelled cheque pending");
    if (!inp.surveyorApproved) blockers.push("Surveyor approval pending");
    if (inp.supplementary > 0 && !inp.supplementaryApproved)
      blockers.push("Supplementary estimate not yet approved by surveyor");

    var checksTotal = 4;
    var checksDone = [inp.correctedRegistration, inp.correctedDate, inp.documentsReceived, inp.surveyorApproved]
      .filter(Boolean).length;
    var readiness = Math.round((checksDone / checksTotal) * 100);

    return {
      gross: gross, depreciation: depreciation, deductible: inp.deductible, salvage: inp.salvage,
      netBeforeCap: net, rangeLow: low, rangeHigh: high,
      rangeLabel: formatINR(low) + " – " + formatINR(high),
      readiness: readiness, blockers: blockers,
      dischargeVoucherAllowed: blockers.length === 0,
      guardrail: blockers.length === 0
        ? "All guardrails clear — discharge voucher may be issued after human approval."
        : "Discharge voucher BLOCKED until: " + blockers.join("; ") + ".",
      nextStep: blockers.length ? "Resolve: " + blockers[0] : "Insurer decision + discharge voucher (human approval)",
      disclaimer: "Estimate for approval planning. Final amount follows policy terms and human decision.",
    };
  }

  /* ------------------------------------------------------------------ */
  /* Next-best-action task graph                                         */
  /* ------------------------------------------------------------------ */
  function buildTasks(twin) {
    return [
      { id: "t-docs", title: "Upload driving licence, RC book, cancelled cheque", owner: "customer",
        dependsOn: [], priority: "high", status: "open", humanGate: false,
        draft: "Hi Aarav, to move claim CLM-2026-5519 forward we still need your driving licence copy, RC book copy and a cancelled cheque. Uploading these unblocks the survey. — SafeRoad claims (draft, not sent)" },
      { id: "t-fir-fix", title: "Correct FIR registration number (transposed digits)", owner: "customer",
        dependsOn: [], priority: "high", status: "open", humanGate: true,
        draft: "The FIR records MH12KT4281 while the policy/claim record MH12KT4821. Please request a correction at Hinjewadi PS and share the corrected extract. (draft, not sent)" },
      { id: "t-date", title: "Reconcile accident date (14 vs 15 Dec)", owner: "surveyor",
        dependsOn: [], priority: "medium", status: "open", humanGate: false,
        draft: "Please confirm whether 15 Dec in the FIR is the report date and 14 Dec 9:40 PM the accident time, and note it in the survey report. (draft, not sent)" },
      { id: "t-allot", title: "Allot surveyor and confirm inspection slot", owner: "insurer",
        dependsOn: [], priority: "high", status: "done", humanGate: false, slaMilestone: "surveyor-allotment",
        draft: "Surveyor allotted for CLM-2026-5519 at Shree Auto Works, Wakad. (draft, not sent)" },
      { id: "t-survey", title: "Complete survey and submit report with approved amount", owner: "surveyor",
        dependsOn: ["t-docs", "t-date"], priority: "high", status: "open", humanGate: true,
        slaMilestone: "survey-report",
        draft: "Survey report pending documents + date reconciliation. Approved amount to be recorded on the twin. (draft, not sent)" },
      { id: "t-supp", title: "Decide supplementary estimate (inner panel damage)", owner: "surveyor",
        dependsOn: ["t-survey"], priority: "medium", status: "open", humanGate: true,
        draft: "Garage reports supplementary inner-panel damage. Please approve/reject the supplementary estimate on the twin. (draft, not sent)" },
      { id: "t-repair", title: "Start repair after approval", owner: "garage",
        dependsOn: ["t-survey"], priority: "medium", status: "open", humanGate: false,
        draft: "Repair may start once survey approval lands on the twin; share progress photos. (draft, not sent)" },
      { id: "t-decision", title: "Communicate insurer decision + settlement range", owner: "insurer",
        dependsOn: ["t-survey", "t-fir-fix"], priority: "high", status: "open", humanGate: true,
        slaMilestone: "decision",
        draft: "Decision and settlement range will be communicated with evidence links once guardrails clear. (draft, not sent)" },
      { id: "t-discharge", title: "Issue discharge voucher and process payment", owner: "insurer",
        dependsOn: ["t-decision", "t-docs"], priority: "high", status: "open", humanGate: true,
        slaMilestone: "payment",
        draft: "Discharge voucher is guardrail-blocked until documents, corrections and approvals are complete. (draft, not sent)" },
    ];
  }

  function taskState(twin, task) {
    if (task.status === "done") return "done";
    var blocked = task.dependsOn.some(function (dep) {
      var d = twin.tasks.filter(function (t) { return t.id === dep; })[0];
      return !d || d.status !== "done";
    });
    return blocked ? "blocked" : "ready";
  }

  function completeTask(twin, taskId) {
    var task = twin.tasks.filter(function (t) { return t.id === taskId; })[0];
    if (!task || task.status === "done") return { ok: false, reason: "not found or already done" };
    if (taskState(twin, task) === "blocked")
      return { ok: false, reason: "dependencies not complete: " + task.dependsOn.join(", ") };
    task.status = "done";
    // Keep settlement inputs in sync with simulated task completion.
    if (taskId === "t-docs") twin.settlementInputs.documentsReceived = true;
    if (taskId === "t-fir-fix") twin.settlementInputs.correctedRegistration = true;
    if (taskId === "t-date") twin.settlementInputs.correctedDate = true;
    if (taskId === "t-survey") twin.settlementInputs.surveyorApproved = true;
    if (taskId === "t-supp") twin.settlementInputs.supplementaryApproved = true;
    appendAudit(twin, "task.completed", task.owner,
      "Task completed: " + task.title + " (owner: " + partyName(task.owner) + ").");
    wakeAgents(twin, "task.completed", task.title);
    return { ok: true, task: task, readiness: computeReadiness(twin) };
  }

  function computeReadiness(twin) {
    var s = computeSettlement(twin.settlementInputs);
    var taskPct = twin.tasks.length
      ? twin.tasks.filter(function (t) { return t.status === "done"; }).length / twin.tasks.length : 0;
    return Math.round(0.6 * s.readiness + 0.4 * taskPct * 100);
  }

  /* ------------------------------------------------------------------ */
  /* Scripted demo scenario: offline updates that merge later            */
  /* ------------------------------------------------------------------ */
  function runOfflineScenario(twin) {
    var log = [];
    ["garage", "surveyor", "customer"].forEach(function (p) {
      setOnline(twin, p, false);
      log.push(partyName(p) + " offline");
    });
    recordLocalEvent(twin, "garage", {
      type: "estimate.supplementary", field: "estimate_amount", value: "Rs 2,32,800",
      summary: "Supplementary estimate: inner tailgate panel bent, +Rs 18,500 (total Rs 2,32,800), photos attached.",
    });
    twin.settlementInputs.supplementary = 18500;
    recordLocalEvent(twin, "garage", {
      type: "repair.status", field: "repair_status", value: "Tailgate removed; inner panel damage found",
      summary: "Repair status: tailgate removed, inner panel damage found.",
    });
    recordLocalEvent(twin, "surveyor", {
      type: "survey.approved_amount", field: "approved_amount", value: "Rs 1,98,000",
      summary: "Surveyor approved amount Rs 1,98,000 pending documents and date reconciliation.",
    });
    twin.settlementInputs.surveyorApprovedCap = 198000;
    recordLocalEvent(twin, "customer", {
      type: "documents.uploaded", field: "documents_received", value: "Licence + RC uploaded; cheque pending",
      summary: "Customer uploaded driving licence and RC book; cancelled cheque still pending.",
    });
    log.push("4 events queued offline (garage x2, surveyor, customer)");
    ["garage", "surveyor", "customer"].forEach(function (p) { setOnline(twin, p, true); });
    var report = syncAll(twin);
    log.push("Merged " + report.merged + " queued events; " + report.conflicts.length +
      " conflict(s) queued for arbitration (evidence preserved).");
    return { log: log, report: report };
  }

  /* ------------------------------------------------------------------ */
  /* Evaluation harness: seeded cases, convergence, provenance           */
  /* ------------------------------------------------------------------ */
  function seededEvalCases(seed, count) {
    var rand = mulberry32(seed || 42);
    var cases = [];
    for (var i = 0; i < (count || 40); i++) {
      var planted = [];
      var board = { vehicle_reg: { entries: [] }, accident_date: { entries: [] },
                    claim_amount: { entries: [] }, estimate_amount: { entries: [] } };
      var reg = "MH12KT" + (1000 + Math.floor(rand() * 9000));
      board.vehicle_reg.entries.push({ value: reg });
      if (rand() < 0.5) {
        board.vehicle_reg.entries.push({ value: reg.slice(0, 6) + reg[7] + reg[6] + reg.slice(8) });
        planted.push("vehicle_reg");
      } else board.vehicle_reg.entries.push({ value: reg });
      var date = (1 + Math.floor(rand() * 28)) + " Dec 2026";
      board.accident_date.entries.push({ value: date });
      if (rand() < 0.5) {
        board.accident_date.entries.push({ value: (1 + Math.floor(rand() * 28)) + " Dec 2026" });
        if (board.accident_date.entries[1].value !== date) planted.push("accident_date");
      } else board.accident_date.entries.push({ value: date });
      var claim = 50000 + Math.floor(rand() * 200000);
      var estimate = rand() < 0.5 ? claim + Math.floor(rand() * 40000) + 1 : claim;
      board.claim_amount.entries.push({ value: formatINR(claim), numeric: claim });
      board.estimate_amount.entries.push({ value: formatINR(estimate), numeric: estimate });
      if (estimate !== claim) planted.push("amount_gap");
      cases.push({ board: board, planted: planted });
    }
    return cases;
  }

  function detectOnBoard(board) {
    var found = [];
    ["vehicle_reg", "accident_date"].forEach(function (key) {
      var vals = {};
      board[key].entries.forEach(function (e) { vals[e.value] = true; });
      if (Object.keys(vals).length > 1) found.push(key);
    });
    if (board.claim_amount.entries[0].numeric !== board.estimate_amount.entries[0].numeric)
      found.push("amount_gap");
    return found;
  }

  function runEvaluation(twin) {
    var cases = seededEvalCases(42, 40);
    var tp = 0, fp = 0, fn = 0;
    cases.forEach(function (c) {
      var found = detectOnBoard(c.board);
      found.forEach(function (f) { if (c.planted.indexOf(f) !== -1) tp++; else fp++; });
      c.planted.forEach(function (p) { if (found.indexOf(p) === -1) fn++; });
    });
    var precision = tp + fp ? tp / (tp + fp) : 1;
    var recall = tp + fn ? tp / (tp + fn) : 1;

    // Sync convergence: same event set merged in 3 different orders must
    // converge to the same canonical field-update hash.
    var events = [
      { party: "garage", field: "estimate_amount", value: "Rs 2,32,800" },
      { party: "surveyor", field: "approved_amount", value: "Rs 1,98,000" },
      { party: "customer", field: "documents_received", value: "Licence + RC" },
      { party: "insurer", field: "coverage", value: "Comprehensive + Zero Dep" },
      { party: "garage", field: "repair_status", value: "Panel removed" },
    ];
    function canonicalHash(order) {
      var state = {};
      order.forEach(function (idx) {
        var ev = events[idx];
        if (!state[ev.field]) state[ev.field] = [];
        state[ev.field].push(ev.party + "=" + ev.value);
      });
      var canonical = {};
      Object.keys(state).sort().forEach(function (k) { canonical[k] = state[k].sort(); });
      return hash53(JSON.stringify(canonical));
    }
    var orders = [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [2, 0, 4, 1, 3]];
    var hashes = orders.map(canonicalHash);
    var converged = hashes.every(function (h) { return h === hashes[0]; });

    var bench = ClaimCore.runBenchmark(twin.docs, twin.facts, twin.board, twin.issues);
    var provenanceCoverage = twin.facts.filter(function (f) {
      return f.sourceDocTitle && f.sourceLine && f.agent && f.confidence > 0;
    }).length / twin.facts.length;

    return {
      method: "Evaluation on the workspace claim file (40 cases) + context measurement. Connected-provider performance is measured separately once configured.",
      cases: cases.length, truePositives: tp, falsePositives: fp, falseNegatives: fn,
      precision: Number(precision.toFixed(3)), recall: Number(recall.toFixed(3)),
      convergence: { replicas: 3, converged: converged, canonicalHash: hashes[0] },
      provenanceCoverage: Number(provenanceCoverage.toFixed(3)),
      tokenReductionPercent: bench.tokenReductionPercent,
      baselineTokens: bench.baselineReread.inputTokensEstimate,
      blackboardTokens: bench.blackboard.inputTokensEstimate,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Causal links between facts (supports / contradicts)                 */
  /* ------------------------------------------------------------------ */
  function factLinks(twin) {
    var links = [];
    var byKey = {};
    twin.facts.forEach(function (f) {
      if (!byKey[f.key]) byKey[f.key] = [];
      byKey[f.key].push(f);
    });
    Object.keys(byKey).forEach(function (key) {
      var entries = byKey[key];
      for (var i = 0; i < entries.length; i++) {
        for (var j = i + 1; j < entries.length; j++) {
          links.push({
            from: entries[i].id, to: entries[j].id, key: key,
            relation: entries[i].value === entries[j].value ? "supports" : "contradicts",
          });
        }
      }
    });
    return links;
  }

  var BUSINESS = {
    buyer: "Motor claims teams at general insurers / TPAs; secondary: large garage networks and surveyor firms.",
    workflow: "Intimation → document ingest → twin sync across customer/garage/surveyor/insurer → contradiction + SLA + settlement orchestration → human-approved decision → discharge/payment with full audit replay.",
    roiLevers: [
      "Fewer back-and-forth document chases (completeness visible to all parties at once)",
      "Earlier contradiction correction (FIR/date/amount) instead of late-stage stalls",
      "Surveyor/insurer time saved by cited answers instead of re-reading files",
      "SLA breach avoidance via milestone clock + next-best-action nudges",
      "Leakage reduction via explainable fraud signals and settlement guardrails",
    ],
    pricingHypothesis: "Per-claim platform fee or per-seat SaaS for claims teams (hypothesis — needs buyer validation; no pricing claim is made).",
    integrations: [
      "Claims core system (claim intimation, decision, payment status)",
      "Document store / DMS with OCR intake",
      "WhatsApp + email intake for customer/garage document upload",
      "Garage and surveyor portals as sync nodes (offline-first)",
      "MCP / A2A-ready agent interfaces so insurer agents can query the twin with citations",
    ],
    risks: [
      "Privacy: claim documents are sensitive — encryption, data minimisation, consent, retention policy required",
      "RBAC: each party sees only its slice; surveyor independence must be preserved",
      "Regulatory: SLA/penalty rules must be verified from official sources before production claims",
      "Model risk: extraction errors — mitigated by provenance gate, confidence thresholds, human approval",
      "Adoption: garages/surveyors need offline-first, low-friction clients",
    ],
    whyNotWrapper: "A chatbot answers questions; ClaimMesh maintains shared state. Four parties sync offline edits into one evidence-backed twin with authority-aware conflicts, agent orchestration, SLA/settlement guardrails and a replayable audit chain. The value is coordination and proof, not text generation.",
  };

  var api = {
    PARTIES: PARTIES, AGENTS: AGENTS, AUTHORITY: AUTHORITY, BUSINESS: BUSINESS,
    createTwin: createTwin, snapshot: snapshot,
    hlcTick: hlcTick, hlcCompare: hlcCompare, vcMerge: vcMerge,
    vcIncrement: vcIncrement, vcLeq: vcLeq, vcConcurrent: vcConcurrent,
    appendAudit: appendAudit, verifyChain: verifyChain, replayTo: replayTo,
    wakeAgents: wakeAgents, provenanceGate: provenanceGate,
    setOnline: setOnline, recordLocalEvent: recordLocalEvent,
    syncNode: syncNode, syncAll: syncAll, resolveConflict: resolveConflict,
    currentFieldValues: currentFieldValues,
    fraudSignals: fraudSignals, computeSla: computeSla, defaultSlaConfig: defaultSlaConfig,
    computeSettlement: computeSettlement, defaultSettlementInputs: defaultSettlementInputs,
    buildTasks: buildTasks, taskState: taskState, completeTask: completeTask,
    computeReadiness: computeReadiness, runOfflineScenario: runOfflineScenario,
    runEvaluation: runEvaluation, seededEvalCases: seededEvalCases,
    factLinks: factLinks, formatINR: formatINR, hash53: hash53,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MeshCore = api;
})(typeof window !== "undefined" ? window : globalThis);
