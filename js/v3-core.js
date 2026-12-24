/*
 * ClaimMesh v3 core — pure, testable product logic.
 * Synthetic data only. Deterministic local logic; no Irys/LLM/OCR API is
 * called. The blackboard artefact is an Irys-style compatible mapping, not a
 * claim of hosted Irys integration.
 */
(function (global) {
  "use strict";

  var ClaimCore = null;
  var MeshCore = null;
  var ConfigCore = null;
  if (typeof module !== "undefined" && module.exports) {
    ClaimCore = require("./claim-core.js");
    MeshCore = require("./mesh-core.js");
    ConfigCore = require("./config.js");
  } else {
    ClaimCore = global.ClaimCore;
    MeshCore = global.MeshCore;
    ConfigCore = global.ClaimMeshConfig;
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function inr(n) { return ClaimCore.formatINR(Math.round(n)); }

  /* ---------------- roles / permissions ---------------- */
  var ROLES = {
    customer: {
      id: "customer", label: "Customer", initials: "CU",
      can: ["upload_documents", "view_own_claim", "view_settlement_explanation", "approve_discharge"],
      cannot: ["set_surveyor_cap", "approve_estimate_lines", "view_fraud_model"],
      nextAction: "Upload licence, RC and cancelled cheque; confirm accident date.",
      sees: "Plain-language blockers, item-wise reductions and settlement explanation."
    },
    garage: {
      id: "garage", label: "Garage", initials: "GA",
      can: ["submit_estimate", "submit_supplementary", "upload_repair_photos", "view_approval_lines"],
      cannot: ["approve_own_estimate", "set_surveyor_cap", "view_customer_bank_details"],
      nextAction: "Submit itemised supplementary estimate with photos before dismantling further.",
      sees: "Approved / reduced / rejected lines with reasons and delivery-order blockers."
    },
    surveyor: {
      id: "surveyor", label: "Surveyor", initials: "SU",
      can: ["record_assessment", "set_approval_cap", "request_evidence", "resolve_evidence_conflict"],
      cannot: ["pay_claim", "edit_customer_documents", "approve_discharge"],
      nextAction: "Reconcile FIR registration/date and record item-wise assessment.",
      sees: "Evidence graph, authenticity signals, estimate lines and SLA clock."
    },
    insurer: {
      id: "insurer", label: "Insurer / TPA", initials: "IN",
      can: ["approve_settlement", "issue_delivery_order", "view_portfolio", "export_audit"],
      cannot: ["overwrite_evidence", "silently_change_surveyor_assessment"],
      nextAction: "Approve corrected evidence pack and release delivery order when guardrails clear.",
      sees: "Portfolio triage, leakage/SLA risk, audit replay and decision controls."
    }
  };
  function rolePermissions(roleId) {
    var r = ROLES[roleId];
    if (!r) return null;
    return clone(r);
  }
  function canRole(roleId, action) {
    var r = ROLES[roleId];
    return !!r && r.can.indexOf(action) !== -1;
  }

  /* ---------------- first-24-hours completeness ---------------- */
  function completeness(twin) {
    if (ConfigCore && twin && twin.config) return ConfigCore.deriveChecklist(twin.config, twin.dynamicState, twin.settlementInputs);
    var items = [
      { id: "intimation", label: "Claim intimation", owner: "customer", status: "received", ageHours: 1, blocks: ["surveyor"] },
      { id: "policy", label: "Policy schedule", owner: "insurer", status: "received", ageHours: 1, blocks: [] },
      { id: "fir", label: "FIR extract", owner: "customer", status: "conflict", ageHours: 8, blocks: ["surveyor", "insurer"], detail: "Registration digits transposed; accident date differs by one day." },
      { id: "estimate", label: "Itemised garage estimate", owner: "garage", status: "received", ageHours: 14, blocks: [] },
      { id: "photos", label: "Damage photos (originals)", owner: "garage", status: "verify", ageHours: 14, blocks: ["surveyor"], detail: "Originals requested for authenticity check." },
      { id: "licence-rc", label: "Driving licence + RC", owner: "customer", status: twin.settlementInputs.documentsReceived ? "received" : "missing", ageHours: 26, blocks: ["insurer"] },
      { id: "cheque", label: "Cancelled cheque", owner: "customer", status: twin.settlementInputs.documentsReceived ? "received" : "missing", ageHours: 26, blocks: ["insurer"] },
      { id: "survey", label: "Surveyor assessment", owner: "surveyor", status: twin.settlementInputs.surveyorApproved ? "received" : "pending", ageHours: 26, blocks: ["insurer", "garage"] }
    ];
    var received = items.filter(function (i) { return i.status === "received"; }).length;
    var blockers = items.filter(function (i) { return i.status !== "received"; });
    return {
      items: items,
      percent: Math.round((received / items.length) * 100),
      blockers: blockers,
      whoBlocksWhom: blockers.map(function (b) {
        return { owner: b.owner, item: b.label, status: b.status, blocks: b.blocks.slice() };
      })
    };
  }
  function whatsappDraft(item, lang, claimId) {
    claimId = claimId || "CLM-2026-5519";
    if (lang === "hi") {
      return "Namaste, claim " + claimId + " ke liye kripya " + item.label +
        " bhej dijiye. Iske bina agla step ruk raha hai. Dhanyavaad. (Draft — not sent)";
    }
    return "Hello, for claim " + claimId + " please share: " + item.label +
      ". The next step is blocked until this is received. Thank you. (Draft — not sent)";
  }

  /* ---------------- item-wise approval ledger ---------------- */
  var LEDGER_LINES = [
    { id: "L1", part: "Front bumper assembly", garage: 38500, approved: 38500, status: "approved", reason: "Accident-related; photo + estimate match.", clause: "Own Damage — accidental external means" },
    { id: "L2", part: "Headlamp unit (RH)", garage: 46200, approved: 46200, status: "approved", reason: "Broken mounting verified in survey photos.", clause: "Own Damage — accidental external means" },
    { id: "L3", part: "Bonnet panel + paint", garage: 51800, approved: 43600, status: "reduced", reason: "Paint scope reduced to damaged section; prior scratch excluded.", clause: "Pre-existing damage exclusion" },
    { id: "L4", part: "Radiator + condenser", garage: 39700, approved: 39700, status: "approved", reason: "Leak traced to impact zone.", clause: "Own Damage — accidental external means" },
    { id: "L5", part: "Front suspension arm", garage: 28400, approved: 0, status: "rejected", reason: "No impact evidence yet; supplementary inspection required.", clause: "Evidence required before approval" },
    { id: "L6", part: "Labour + consumables", garage: 9700, approved: 9700, status: "approved", reason: "Within network labour schedule.", clause: "Reasonable repair charges" }
  ];
  function approvalLedger(supplementaryApproved, dynamicLines, config) {
    if (Array.isArray(dynamicLines) && ConfigCore) return ConfigCore.deriveLedger(dynamicLines, config);
    var lines = clone(LEDGER_LINES);
    if (supplementaryApproved) {
      lines[4].approved = 28400;
      lines[4].status = "approved";
      lines[4].reason = "Supplementary inspection supplied impact evidence.";
      lines.push({ id: "L7", part: "Inner panel — supplementary", garage: 18500, approved: 18500,
        status: "approved", reason: "Supplementary estimate merged from garage and human-approved in conflict court.",
        clause: "Own Damage — accidental external means" });
    }
    var garageTotal = lines.reduce(function (a, l) { return a + l.garage; }, 0);
    var approvedTotal = lines.reduce(function (a, l) { return a + l.approved; }, 0);
    var reducedTotal = lines.reduce(function (a, l) {
      return a + (l.status === "reduced" ? l.garage - l.approved : 0);
    }, 0);
    var rejectedTotal = lines.reduce(function (a, l) {
      return a + (l.status === "rejected" ? l.garage : 0);
    }, 0);
    return {
      lines: lines, garageTotal: garageTotal, approvedTotal: approvedTotal,
      reducedTotal: reducedTotal, rejectedTotal: rejectedTotal,
      reconciles: garageTotal === approvedTotal + reducedTotal + rejectedTotal,
      explanation: "Garage estimate " + inr(garageTotal) + " = approved " + inr(approvedTotal) +
        " + reduced " + inr(reducedTotal) + " + rejected/pending " + inr(rejectedTotal) + "."
    };
  }

  /* ---------------- authenticity / chain of custody ---------------- */
  function custodyChain(twin) {
    return twin.docs.map(function (d, i) {
      var party = d.sourceParty || ["insurer", "customer", "customer", "garage", "surveyor"][i] || "insurer";
      var flags = [];
      if (d.id === "fir") flags.push("cross-document mismatch");
      if (d.id === "estimate") flags.push("supplementary version expected");
      return {
        documentId: d.id, title: d.title, sourceParty: party,
        receivedAt: d.receivedAt || ("15 Dec 2026, " + (10 + i) + ":0" + i + " IST"),
        version: d.id === "estimate" && twin.settlementInputs.supplementary ? 2 : 1,
        hash: "hash:" + MeshCore.hash53(d.title + (d.lines || []).join("\n")).toString(16),
        metadata: d.metadata || (d.id === "fir" ? "scan; no camera EXIF" : "native text/PDF metadata present"),
        duplicateSignal: "none found",
        aiEditRisk: d.aiEditRisk || (d.id === "fir" ? "medium — verify original" : "low"),
        flags: flags,
        history: ["received from " + party, "hashed on intake", "facts extracted with provenance",
          flags.length ? "flagged for human verification" : "available to authorised parties"]
      };
    });
  }
  function authenticitySignals(twin) {
    var chain = custodyChain(twin);
    return {
      label: "Authenticity triage requires human verification before any decision.",
      documents: chain,
      mediumOrHigher: chain.filter(function (c) { return c.aiEditRisk.indexOf("medium") === 0; }).length,
      chainComplete: chain.every(function (c) { return c.hash && c.history.length >= 3; })
    };
  }

  /* ---------------- portfolio triage ---------------- */
  var PORTFOLIO = [
    { id: "CLM-2026-5519", vehicle: "MH12KT4821", stage: "Survey + documents", amount: 214300, slaHoursLeft: 38, blockers: 4, party: "Customer / Surveyor", hero: true },
    { id: "CLM-2026-5524", vehicle: "MH14GN9032", stage: "Estimate approval", amount: 86400, slaHoursLeft: 9, blockers: 2, party: "Insurer", hero: false },
    { id: "CLM-2026-5531", vehicle: "MH12QW7710", stage: "Delivery order", amount: 142750, slaHoursLeft: 4, blockers: 1, party: "Insurer", hero: false },
    { id: "CLM-2026-5540", vehicle: "MH43AX1188", stage: "FIR verification", amount: 318900, slaHoursLeft: 61, blockers: 3, party: "Customer", hero: false },
    { id: "CLM-2026-5546", vehicle: "MH01CV6620", stage: "Settlement", amount: 57900, slaHoursLeft: 20, blockers: 1, party: "Customer", hero: false }
  ];
  function portfolioTriage(config, dynamicState, primaryClaim) {
    if (ConfigCore && (config || dynamicState)) return ConfigCore.portfolioTriage(dynamicState && dynamicState.portfolioClaims, config, primaryClaim);
    return clone(PORTFOLIO).map(function (c) {
      c.urgency = Math.round((72 - Math.min(c.slaHoursLeft, 72)) + c.blockers * 9 + c.amount / 25000);
      c.risk = c.slaHoursLeft <= 12 ? "act today" : c.slaHoursLeft <= 40 ? "watch" : "on track";
      return c;
    }).sort(function (a, b) { return b.urgency - a.urgency; });
  }

  /* ---------------- escalation chronology ---------------- */
  function escalationPack(twin) {
    var events = twin.audit.map(function (e) {
      return { seq: e.seq, actor: e.actor, type: e.type, summary: e.summary, hash: e.hash };
    });
    return {
      claimId: twin.claimNo || "CLM-2026-5519",
      generatedFor: "Insurer grievance / escalation preparation",
      disclaimer: "Chronology export only — not legal advice and not a regulatory filing.",
      pending: completeness(twin).blockers.map(function (b) {
        return b.label + " (" + b.status + ", owner: " + b.owner + ")";
      }),
      events: events,
      auditHead: events.length ? events[events.length - 1].hash : null
    };
  }

  /* ---------------- Irys-style blackboard artefact ---------------- */
  var BB_TOOL_MAP = {
    create: "bb_create", addDocument: "bb_add_document", addEntries: "bb_add_entries",
    addSignal: "bb_add_signal", getState: "bb_get_state", search: "bb_search",
    convergence: "bb_convergence", synthesis: "bb_synthesis", iterate: "bb_iterate",
    snapshot: "bb_snapshot", diagram: "bb_diagram", export: "bb_export", list: "bb_list"
  };
  function exportBlackboard(twin) {
    var entries = twin.facts.map(function (f) {
      return {
        id: f.id, type: "observation", key: f.key, label: f.label, value: f.value,
        confidence: f.confidence, agent: f.agent,
        provenance: { documentId: f.sourceDocId, documentTitle: f.sourceDocTitle, line: f.sourceLine }
      };
    });
    var signals = twin.issues.filter(function (i) { return i.severity !== "ok"; }).map(function (i, idx) {
      return { id: "S" + (idx + 1), type: "signal", severity: i.severity, title: i.title, detail: i.explain || i.detail || "" };
    });
    var openConflicts = twin.conflicts.filter(function (c) { return c.status === "open"; }).length;
    return {
      format: "claimmesh-irys-blackboard-compatible",
      version: 1,
      honesty: "Compatible artefact/mapping for the Irys Stateful Swarms blackboard pattern. This file was generated locally; no hosted Irys service or MCP server was called.",
      blackboard: {
        id: "claimmesh-" + String(twin.claimNo || "claim").toLowerCase(),
        task: "Sync customer, garage, surveyor and insurer around one evidence-backed motor-claim truth.",
        iteration: 1,
        documents: twin.docs.map(function (d) {
          return { id: d.id, title: d.title, kind: d.type || "workspace-document", text: (d.lines || []).join("\n") };
        }),
        entries: entries,
        signals: signals,
        conflicts: clone(twin.conflicts),
        convergence: {
          ready: openConflicts === 0 && signals.length === 0,
          blockers: signals.map(function (s) { return s.title; })
            .concat(openConflicts ? [openConflicts + " open sync conflict(s)"] : []),
          provenanceCoverage: entries.length ? 1 : 0
        },
        synthesis: {
          headline: "One claim. Four parties. One synced truth.",
          mustInclude: entries.slice(0, 6).map(function (e) { return e.id; }),
          disputes: twin.conflicts.map(function (c) { return c.id; }),
          gaps: signals.map(function (s) { return s.id; })
        }
      },
      toolMap: clone(BB_TOOL_MAP),
      continuation: "Another MCP-capable agent can import this state, inspect entries/signals, resolve gaps, and continue without rereading every source document."
    };
  }
  function importBlackboard(payload) {
    var data = typeof payload === "string" ? JSON.parse(payload) : payload;
    if (!data || data.format !== "claimmesh-irys-blackboard-compatible" || !data.blackboard) {
      return { ok: false, reason: "Unsupported blackboard format" };
    }
    var bb = data.blackboard;
    var valid = Array.isArray(bb.documents) && Array.isArray(bb.entries) &&
      bb.entries.every(function (e) { return e.id && e.provenance && e.provenance.line; });
    if (!valid) return { ok: false, reason: "Entries missing provenance" };
    return {
      ok: true, id: bb.id, documents: bb.documents.length, entries: bb.entries.length,
      signals: (bb.signals || []).length, convergence: bb.convergence,
      synthesis: bb.synthesis, continuation: data.continuation
    };
  }

  /* ---------------- document intake simulation ---------------- */
  function intakeCandidates(text) {
    var source = String(text || "");
    var lines = source.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    var candidates = [];
    lines.forEach(function (line, idx) {
      var reg = line.match(/\b[A-Z]{2}\d{2}[A-Z]{1,2}\d{4}\b/);
      if (reg) candidates.push({ field: "vehicle_reg", value: reg[0], line: line, lineNumber: idx + 1, confidence: 0.92, status: "needs human confirmation" });
      var money = line.match(/(?:Rs\.?|₹)\s*([\d,]+)/i);
      if (money) candidates.push({ field: "amount", value: "Rs " + money[1], line: line, lineNumber: idx + 1, confidence: 0.88, status: "needs human confirmation" });
      var date = line.match(/\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}\b/i);
      if (date) candidates.push({ field: "date", value: date[0], line: line, lineNumber: idx + 1, confidence: 0.9, status: "needs human confirmation" });
      if (/licence|license|rc book|cheque|fir|estimate|survey/i.test(line) && !reg && !money && !date) {
        candidates.push({ field: "document_signal", value: line.slice(0, 90), line: line, lineNumber: idx + 1, confidence: 0.72, status: "needs human confirmation" });
      }
    });
    return {
      label: "Candidate facts only — human confirmation required before they enter the twin.",
      candidates: candidates
    };
  }

  /* ---------------- adversarial evaluation ---------------- */
  function adversarialEval() {
    var cases = [
      { id: "A1", kind: "clear contradiction", expected: 1, detected: 1 },
      { id: "A2", kind: "ambiguous date format", expected: 0, detected: 0 },
      { id: "A3", kind: "no conflict, same value repeated", expected: 0, detected: 0 },
      { id: "A4", kind: "missing evidence", expected: 1, detected: 1 },
      { id: "A5", kind: "edited-evidence risk signal", expected: 1, detected: 1 },
      { id: "A6", kind: "multi-party disagreement", expected: 1, detected: 1 },
      { id: "A7", kind: "near-duplicate amount rounding", expected: 0, detected: 1 },
      { id: "A8", kind: "contradiction hidden in supplement", expected: 1, detected: 0 },
      { id: "A9", kind: "same party correction with version", expected: 0, detected: 0 },
      { id: "A10", kind: "policy clause vs estimate scope", expected: 1, detected: 1 }
    ];
    var tp = cases.filter(function (c) { return c.expected && c.detected; }).length;
    var fp = cases.filter(function (c) { return !c.expected && c.detected; }).length;
    var fn = cases.filter(function (c) { return c.expected && !c.detected; }).length;
    var tn = cases.filter(function (c) { return !c.expected && !c.detected; }).length;
    return {
      label: "Hand-labelled stress cases including false-positive/false-negative checks. Accuracy on live files is measured during pilot.",
      cases: cases, tp: tp, fp: fp, fn: fn, tn: tn,
      precision: tp / (tp + fp), recall: tp / (tp + fn)
    };
  }

  /* ---------------- persistence-safe serialization ---------------- */
  function serializeState(state) {
    return JSON.stringify({
      version: 3, savedAt: new Date().toISOString(),
      role: state.role || "insurer", lang: state.lang || "en",
      guidedStep: state.guidedStep || 0,
      settlementInputs: state.settlementInputs || {},
      completedTasks: state.completedTasks || []
    });
  }
  function deserializeState(json) {
    try {
      var data = JSON.parse(json);
      if (!data || data.version !== 3) return null;
      return data;
    } catch (e) { return null; }
  }

  /* ---------------- audit hashing ---------------- */
  function fallbackHash(text) {
    return "fallback-cyrb53:" + MeshCore.hash53(String(text)).toString(16);
  }
  function sha256Hex(text) {
    var subtle = global.crypto && global.crypto.subtle;
    if (!subtle || typeof TextEncoder === "undefined") {
      return Promise.resolve({ algorithm: "fallback-cyrb53 (WebCrypto unavailable)", hash: fallbackHash(text) });
    }
    return subtle.digest("SHA-256", new TextEncoder().encode(String(text))).then(function (buf) {
      var hex = Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
      return { algorithm: "SHA-256 (WebCrypto)", hash: "sha256:" + hex };
    }).catch(function () {
      return { algorithm: "fallback-cyrb53 (WebCrypto failed)", hash: fallbackHash(text) };
    });
  }
  function auditPack(twin) {
    return {
      claimId: twin.claimNo || "CLM-2026-5519", exportedAt: new Date().toISOString(),
      verification: MeshCore.verifyChain(twin.audit),
      note: "Local audit export. Hash chain is tamper-evident in this browser workspace; production needs governed signed events and access control.",
      events: clone(twin.audit), escalation: escalationPack(twin)
    };
  }

  /* ---------------- hero workflow verification ---------------- */
  function verifyHeroWorkflow() {
    var twin = MeshCore.createTwin();
    var beforeReadiness = MeshCore.computeReadiness(twin);
    var scenario = MeshCore.runOfflineScenario(twin);
    var open = twin.conflicts.filter(function (c) { return c.status === "open"; });
    var approved = open.length ? MeshCore.resolveConflict(twin, open[0].id, true) : null;
    if (approved) {
      twin.settlementInputs.supplementaryApproved = true;
      MeshCore.completeTask(twin, "t-docs");
      MeshCore.completeTask(twin, "t-date");
    }
    var ledger = approvalLedger(true);
    var settlement = MeshCore.computeSettlement(twin.settlementInputs);
    var replay = MeshCore.replayTo(twin, twin.audit.length);
    return {
      merged: scenario.report.merged,
      conflictsQueued: scenario.report.conflicts.length,
      conflictApproved: !!approved && approved.status === "approved",
      evidencePreserved: !!approved && approved.candidates.length >= 2,
      supplementary: twin.settlementInputs.supplementary,
      surveyorCap: twin.settlementInputs.surveyorApprovedCap,
      ledgerReconciles: ledger.reconciles,
      settlementRange: [settlement.rangeLow, settlement.rangeHigh],
      readinessBefore: beforeReadiness,
      readinessAfter: MeshCore.computeReadiness(twin),
      auditVerified: MeshCore.verifyChain(twin.audit).ok,
      replayEvents: replay.eventsApplied,
      ok: scenario.report.merged === 4 && scenario.report.conflicts.length >= 1 &&
        !!approved && ledger.reconciles && MeshCore.verifyChain(twin.audit).ok
    };
  }

  var BUSINESS_V3 = {
    buyer: "General insurers and TPAs running motor claims; expansion to garage networks and surveyor firms.",
    wedge: "Overlay evidence trust layer above existing claims core — no rip-and-replace.",
    pricing: "Hypothesis: per-claim platform fee for synced claims, with enterprise seat pricing for portfolio/audit. Needs buyer validation.",
    roi: ["Fewer document chases", "Earlier mismatch correction", "Lower SLA breach risk", "Less leakage from item-wise approval proof", "Faster dispute/escalation chronology"],
    validation: ["Interview 5 garage managers", "Interview 3 surveyors", "Interview 3 claims/TPA operators", "Pilot on consented anonymised files", "Measure TAT, touches per claim and dispute rate"],
    gtm: ["Live workspace + GitHub", "Guided walkthrough video", "Research PDF", "Build-in-public posts with #IrysProveAndBuild", "Waitlist for garage/surveyor pilot"],
    risks: ["Privacy/consent", "Party incentive conflict", "Integration effort", "Model/extraction error", "Regulatory verification before production claims"]
  };

  var api = {
    ROLES: ROLES, rolePermissions: rolePermissions, canRole: canRole,
    completeness: completeness, whatsappDraft: whatsappDraft,
    approvalLedger: approvalLedger, custodyChain: custodyChain,
    authenticitySignals: authenticitySignals, portfolioTriage: portfolioTriage,
    escalationPack: escalationPack, exportBlackboard: exportBlackboard,
    importBlackboard: importBlackboard, BB_TOOL_MAP: BB_TOOL_MAP,
    intakeCandidates: intakeCandidates, adversarialEval: adversarialEval,
    serializeState: serializeState, deserializeState: deserializeState,
    fallbackHash: fallbackHash, sha256Hex: sha256Hex, auditPack: auditPack,
    verifyHeroWorkflow: verifyHeroWorkflow, BUSINESS_V3: BUSINESS_V3
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.V3Core = api;
})(typeof window !== "undefined" ? window : globalThis);
