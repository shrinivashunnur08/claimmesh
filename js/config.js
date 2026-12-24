/*
 * ClaimMesh workspace configuration and dynamic-state derivations.
 * Pure UMD module shared by the browser app and Node tests.
 * Defaults seed one editable workspace; they are not presented as live
 * insurer data or connected-provider results.
 */
(function (global) {
  "use strict";

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function num(value, fallback, min, max) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    if (min != null) n = Math.max(min, n);
    if (max != null) n = Math.min(max, n);
    return n;
  }
  function text(value, fallback, max) {
    var s = String(value == null ? "" : value).trim();
    return (s || fallback).slice(0, max || 160);
  }
  function slug(value, fallback) {
    var s = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return s || fallback;
  }

  var DEFAULT_CONFIG = {
    version: 1,
    workspaceName: "Motor Claims Workspace",
    organisationName: "Claims Operations",
    currency: "INR",
    locale: "en-IN",
    claim: { id: "CLM-2026-5519", type: "Motor own-damage", vehicle: "MH12KT4821" },
    parties: [
      { id: "customer", label: "Customer", organisation: "Claimant", role: "Documents and confirmations" },
      { id: "garage", label: "Garage", organisation: "Repair network", role: "Estimate, repair status and photos" },
      { id: "surveyor", label: "Surveyor", organisation: "Independent assessment", role: "Inspection and approval cap" },
      { id: "insurer", label: "Insurer / TPA", organisation: "Claims Operations", role: "Coverage, decision and payment" }
    ],
    sla: {
      surveyorAllotmentHours: 24,
      surveyReportHours: 72,
      decisionHours: 168,
      paymentHours: 336,
      atRiskWindowPercent: 25,
      minimumAtRiskHours: 6
    },
    approvals: {
      autoApproveBelow: 10000,
      managerApprovalAbove: 150000,
      evidenceConfidenceThreshold: 0.85,
      requireHumanConflictApproval: true
    },
    settlement: {
      depreciationPercent: 0,
      excess: 1000,
      salvage: 3500,
      rangeLowFactor: 0.92,
      useApprovedLedgerAsBase: true
    },
    documents: [
      { id: "intimation", label: "Claim intimation", owner: "customer", required: true, blocks: ["surveyor"] },
      { id: "policy", label: "Policy schedule", owner: "insurer", required: true, blocks: [] },
      { id: "fir", label: "FIR extract", owner: "customer", required: true, blocks: ["surveyor", "insurer"] },
      { id: "estimate", label: "Itemised garage estimate", owner: "garage", required: true, blocks: [] },
      { id: "photos", label: "Damage photos (originals)", owner: "garage", required: true, blocks: ["surveyor"] },
      { id: "licence-rc", label: "Driving licence + RC", owner: "customer", required: true, blocks: ["insurer"] },
      { id: "cheque", label: "Cancelled cheque", owner: "customer", required: true, blocks: ["insurer"] },
      { id: "survey", label: "Surveyor assessment", owner: "surveyor", required: true, blocks: ["insurer", "garage"] }
    ],
    sync: {
      conflictPolicy: "preserve-and-human-approve",
      autoMergeNonConflicting: true,
      queueWhenDisconnected: true
    },
    notifications: { language: "en", channel: "draft" },
    agents: [
      { id: "intake", label: "Intake agent", role: "Validate evidence records and provenance", inputs: ["documents", "evidence_items"], outputs: ["typed_entries", "signals"], tools: ["bb_add_document", "bb_add_entries"], blackboardKeys: ["documents", "entries"], confidenceThreshold: 0.85, retryLimit: 2, humanApproval: false, enabled: true },
      { id: "evidence", label: "Evidence agent", role: "Track completeness, blockers and contradictions", inputs: ["entries", "document_statuses"], outputs: ["blockers", "next_actions"], tools: ["bb_search", "bb_convergence"], blackboardKeys: ["entries", "signals", "convergence"], confidenceThreshold: 0.85, retryLimit: 2, humanApproval: false, enabled: true },
      { id: "conflict", label: "Conflict agent", role: "Preserve differing values and prepare arbitration", inputs: ["conflicts", "authority_policy"], outputs: ["arbitration_proposal"], tools: ["bb_get_state", "bb_add_signal"], blackboardKeys: ["conflicts", "signals"], confidenceThreshold: 0.85, retryLimit: 2, humanApproval: true, enabled: true },
      { id: "approval", label: "Approval agent", role: "Check estimate lines against approval thresholds", inputs: ["ledger_lines", "approval_thresholds"], outputs: ["approval_route", "ledger_totals"], tools: ["bb_search", "bb_snapshot"], blackboardKeys: ["entries", "synthesis"], confidenceThreshold: 0.9, retryLimit: 2, humanApproval: true, enabled: true },
      { id: "settlement", label: "Settlement agent", role: "Recalculate range, guardrails and readiness inputs", inputs: ["approved_ledger", "settlement_assumptions"], outputs: ["settlement_range", "guardrails"], tools: ["bb_get_state", "bb_synthesis"], blackboardKeys: ["synthesis", "convergence"], confidenceThreshold: 0.85, retryLimit: 2, humanApproval: false, enabled: true },
      { id: "audit-comms", label: "Audit & comms agent", role: "Append trace and prepare next-action drafts", inputs: ["agent_trace", "next_actions"], outputs: ["audit_summary", "message_draft"], tools: ["bb_snapshot", "bb_export"], blackboardKeys: ["synthesis", "signals"], confidenceThreshold: 0.9, retryLimit: 3, humanApproval: true, enabled: true }
    ],
    portfolio: {
      slaWeight: 1,
      blockerWeight: 9,
      amountDivisor: 25000,
      actTodayHours: 12,
      watchHours: 40
    }
  };

  function normalizeParty(party, fallback) {
    party = party || {};
    return {
      id: fallback.id,
      label: text(party.label, fallback.label, 60),
      organisation: text(party.organisation, fallback.organisation, 90),
      role: text(party.role, fallback.role, 120)
    };
  }

  function normalizeConfig(input) {
    var raw = input && typeof input === "object" ? input : {};
    var d = clone(DEFAULT_CONFIG);
    var parties = Array.isArray(raw.parties) ? raw.parties : [];
    var partyById = {};
    parties.forEach(function (p) { if (p && p.id) partyById[p.id] = p; });

    var docs = Array.isArray(raw.documents) && raw.documents.length ? raw.documents : d.documents;
    var seen = {};
    var documents = docs.slice(0, 30).map(function (doc, i) {
      doc = doc || {};
      var id = slug(doc.id || doc.label, "document-" + (i + 1));
      while (seen[id]) id += "-" + (i + 1);
      seen[id] = true;
      var owner = ["customer", "garage", "surveyor", "insurer"].indexOf(doc.owner) >= 0 ? doc.owner : "customer";
      var blocks = Array.isArray(doc.blocks) ? doc.blocks.filter(function (x) {
        return ["customer", "garage", "surveyor", "insurer"].indexOf(x) >= 0;
      }) : [];
      return {
        id: id,
        label: text(doc.label, "Required document " + (i + 1), 100),
        owner: owner,
        required: doc.required !== false,
        blocks: blocks
      };
    });

    return {
      version: 1,
      workspaceName: text(raw.workspaceName, d.workspaceName, 90),
      organisationName: text(raw.organisationName, d.organisationName, 90),
      currency: text(raw.currency, d.currency, 3).toUpperCase(),
      locale: text(raw.locale, d.locale, 20),
      claim: {
        id: text(raw.claim && raw.claim.id, d.claim.id, 60),
        type: text(raw.claim && raw.claim.type, d.claim.type, 80),
        vehicle: text(raw.claim && raw.claim.vehicle, d.claim.vehicle, 40)
      },
      parties: d.parties.map(function (fallback) {
        return normalizeParty(partyById[fallback.id], fallback);
      }),
      sla: {
        surveyorAllotmentHours: num(raw.sla && raw.sla.surveyorAllotmentHours, d.sla.surveyorAllotmentHours, 1, 720),
        surveyReportHours: num(raw.sla && raw.sla.surveyReportHours, d.sla.surveyReportHours, 1, 1440),
        decisionHours: num(raw.sla && raw.sla.decisionHours, d.sla.decisionHours, 1, 2160),
        paymentHours: num(raw.sla && raw.sla.paymentHours, d.sla.paymentHours, 1, 4320),
        atRiskWindowPercent: num(raw.sla && raw.sla.atRiskWindowPercent, d.sla.atRiskWindowPercent, 1, 90),
        minimumAtRiskHours: num(raw.sla && raw.sla.minimumAtRiskHours, d.sla.minimumAtRiskHours, 0, 168)
      },
      approvals: {
        autoApproveBelow: num(raw.approvals && raw.approvals.autoApproveBelow, d.approvals.autoApproveBelow, 0, 10000000),
        managerApprovalAbove: num(raw.approvals && raw.approvals.managerApprovalAbove, d.approvals.managerApprovalAbove, 0, 100000000),
        evidenceConfidenceThreshold: num(raw.approvals && raw.approvals.evidenceConfidenceThreshold, d.approvals.evidenceConfidenceThreshold, 0, 1),
        requireHumanConflictApproval: !raw.approvals || raw.approvals.requireHumanConflictApproval !== false
      },
      settlement: {
        depreciationPercent: num(raw.settlement && raw.settlement.depreciationPercent, d.settlement.depreciationPercent, 0, 90),
        excess: num(raw.settlement && raw.settlement.excess, d.settlement.excess, 0, 1000000),
        salvage: num(raw.settlement && raw.settlement.salvage, d.settlement.salvage, 0, 1000000),
        rangeLowFactor: num(raw.settlement && raw.settlement.rangeLowFactor, d.settlement.rangeLowFactor, 0.5, 1),
        useApprovedLedgerAsBase: !raw.settlement || raw.settlement.useApprovedLedgerAsBase !== false
      },
      documents: documents,
      sync: {
        conflictPolicy: ["preserve-and-human-approve", "preserve-and-propose", "authority-proposal"].indexOf(raw.sync && raw.sync.conflictPolicy) >= 0
          ? raw.sync.conflictPolicy : d.sync.conflictPolicy,
        autoMergeNonConflicting: !raw.sync || raw.sync.autoMergeNonConflicting !== false,
        queueWhenDisconnected: !raw.sync || raw.sync.queueWhenDisconnected !== false
      },
      notifications: {
        language: raw.notifications && raw.notifications.language === "hi" ? "hi" : "en",
        channel: text(raw.notifications && raw.notifications.channel, "draft", 30)
      },
      agents: d.agents.map(function (fallback) {
        var rawAgent = (Array.isArray(raw.agents) ? raw.agents : []).filter(function (a) {
          return a && a.id === fallback.id;
        })[0] || {};
        function list(value, fallbackList) {
          var items = Array.isArray(value) ? value : String(value || "").split(",");
          items = items.map(function (x) { return String(x).trim(); }).filter(Boolean).slice(0, 12);
          return items.length ? items : fallbackList.slice();
        }
        return {
          id: fallback.id,
          label: text(rawAgent.label, fallback.label, 80),
          role: text(rawAgent.role, fallback.role, 180),
          inputs: list(rawAgent.inputs, fallback.inputs),
          outputs: list(rawAgent.outputs, fallback.outputs),
          tools: list(rawAgent.tools, fallback.tools),
          blackboardKeys: list(rawAgent.blackboardKeys, fallback.blackboardKeys),
          confidenceThreshold: num(rawAgent.confidenceThreshold, fallback.confidenceThreshold, 0, 1),
          retryLimit: Math.round(num(rawAgent.retryLimit, fallback.retryLimit, 0, 10)),
          humanApproval: rawAgent.humanApproval == null ? fallback.humanApproval : !!rawAgent.humanApproval,
          enabled: rawAgent.enabled == null ? fallback.enabled : !!rawAgent.enabled
        };
      }),
      portfolio: {
        slaWeight: num(raw.portfolio && raw.portfolio.slaWeight, d.portfolio.slaWeight, 0, 10),
        blockerWeight: num(raw.portfolio && raw.portfolio.blockerWeight, d.portfolio.blockerWeight, 0, 100),
        amountDivisor: num(raw.portfolio && raw.portfolio.amountDivisor, d.portfolio.amountDivisor, 1, 10000000),
        actTodayHours: num(raw.portfolio && raw.portfolio.actTodayHours, d.portfolio.actTodayHours, 0, 720),
        watchHours: num(raw.portfolio && raw.portfolio.watchHours, d.portfolio.watchHours, 0, 1440)
      }
    };
  }

  function serializeConfig(config) {
    return JSON.stringify(normalizeConfig(config), null, 2);
  }
  function deserializeConfig(json) {
    try {
      var parsed = typeof json === "string" ? JSON.parse(json) : json;
      if (!parsed || typeof parsed !== "object") return { ok: false, reason: "Configuration must be a JSON object" };
      return { ok: true, config: normalizeConfig(parsed) };
    } catch (e) {
      return { ok: false, reason: "Invalid configuration JSON: " + e.message };
    }
  }

  function formatMoney(amount, config) {
    var cfg = normalizeConfig(config);
    var value = Math.round(Number(amount) || 0);
    try {
      return new Intl.NumberFormat(cfg.locale, {
        style: "currency", currency: cfg.currency, maximumFractionDigits: 0
      }).format(value);
    } catch (e) {
      return cfg.currency + " " + value.toLocaleString(cfg.locale);
    }
  }

  function seedDynamicState() {
    return {
      version: 1,
      ledgerLines: [
        { id: "L1", part: "Front bumper assembly", garage: 38500, approved: 38500, status: "approved", reason: "Accident-related; photo and estimate match.", clause: "Own Damage — accidental external means" },
        { id: "L2", part: "Headlamp unit (RH)", garage: 46200, approved: 46200, status: "approved", reason: "Broken mounting verified in survey photos.", clause: "Own Damage — accidental external means" },
        { id: "L3", part: "Bonnet panel + paint", garage: 51800, approved: 43600, status: "reduced", reason: "Paint scope reduced to damaged section; prior scratch excluded.", clause: "Pre-existing damage exclusion" },
        { id: "L4", part: "Radiator + condenser", garage: 39700, approved: 39700, status: "approved", reason: "Leak traced to impact zone.", clause: "Own Damage — accidental external means" },
        { id: "L5", part: "Front suspension arm", garage: 28400, approved: 0, status: "rejected", reason: "Impact evidence required before approval.", clause: "Evidence required before approval" },
        { id: "L6", part: "Labour + consumables", garage: 9700, approved: 9700, status: "approved", reason: "Within configured labour schedule.", clause: "Reasonable repair charges" }
      ],
      documentStatuses: {
        intimation: "received", policy: "received", fir: "conflict", estimate: "received",
        photos: "verify", "licence-rc": "missing", cheque: "missing", survey: "pending"
      },
      partyUpdates: [],
      evidenceItems: [],
      agentTasks: [],
      agentTrace: [],
      portfolioClaims: [
        { id: "CLM-2026-5519", vehicle: "MH12KT4821", stage: "Survey + documents", amount: 214300, slaHoursLeft: 38, blockers: 4, party: "Customer / Surveyor", primary: true },
        { id: "CLM-2026-5524", vehicle: "MH14GN9032", stage: "Estimate approval", amount: 86400, slaHoursLeft: 9, blockers: 2, party: "Insurer / TPA", primary: false },
        { id: "CLM-2026-5531", vehicle: "MH12QW7710", stage: "Delivery order", amount: 142750, slaHoursLeft: 4, blockers: 1, party: "Insurer / TPA", primary: false },
        { id: "CLM-2026-5540", vehicle: "MH43AX1188", stage: "FIR verification", amount: 318900, slaHoursLeft: 61, blockers: 3, party: "Customer", primary: false },
        { id: "CLM-2026-5546", vehicle: "MH01CV6620", stage: "Settlement", amount: 57900, slaHoursLeft: 20, blockers: 1, party: "Customer", primary: false }
      ]
    };
  }

  function normalizeDynamicState(input) {
    var seed = seedDynamicState();
    var raw = input && typeof input === "object" ? input : {};
    var lines = Array.isArray(raw.ledgerLines) && raw.ledgerLines.length ? raw.ledgerLines : seed.ledgerLines;
    return {
      version: 1,
      ledgerLines: lines.slice(0, 100).map(function (line, i) {
        line = line || {};
        var garage = num(line.garage, 0, 0, 100000000);
        var approved = num(line.approved, 0, 0, garage);
        var status = ["approved", "reduced", "rejected", "pending"].indexOf(line.status) >= 0 ? line.status : "pending";
        if (status === "approved") approved = garage;
        if (status === "rejected") approved = 0;
        if (status === "reduced" && approved >= garage) approved = Math.max(0, garage - 1);
        return {
          id: text(line.id, "L" + (i + 1), 30),
          part: text(line.part, "Estimate line " + (i + 1), 120),
          garage: garage, approved: approved, status: status,
          reason: text(line.reason, "Decision recorded in workspace.", 240),
          clause: text(line.clause, "Policy terms to confirm", 160)
        };
      }),
      documentStatuses: raw.documentStatuses && typeof raw.documentStatuses === "object"
        ? clone(raw.documentStatuses) : clone(seed.documentStatuses),
      partyUpdates: Array.isArray(raw.partyUpdates) ? clone(raw.partyUpdates).slice(-100) : [],
      evidenceItems: Array.isArray(raw.evidenceItems) ? clone(raw.evidenceItems).slice(-100) : [],
      agentTasks: Array.isArray(raw.agentTasks) ? clone(raw.agentTasks).slice(-100) : [],
      agentTrace: Array.isArray(raw.agentTrace) ? clone(raw.agentTrace).slice(-200) : [],
      portfolioClaims: Array.isArray(raw.portfolioClaims) && raw.portfolioClaims.length
        ? clone(raw.portfolioClaims).slice(0, 100) : clone(seed.portfolioClaims)
    };
  }
  function serializeDynamicState(state) { return JSON.stringify(normalizeDynamicState(state)); }
  function deserializeDynamicState(json) {
    try {
      var parsed = typeof json === "string" ? JSON.parse(json) : json;
      return parsed && typeof parsed === "object" ? normalizeDynamicState(parsed) : seedDynamicState();
    } catch (e) { return seedDynamicState(); }
  }

  function deriveLedger(lines, config) {
    var cfg = normalizeConfig(config);
    var normalized = normalizeDynamicState({ ledgerLines: lines }).ledgerLines;
    var garageTotal = normalized.reduce(function (s, l) { return s + l.garage; }, 0);
    var approvedTotal = normalized.reduce(function (s, l) { return s + l.approved; }, 0);
    var reducedTotal = normalized.reduce(function (s, l) {
      return s + (l.status === "reduced" ? l.garage - l.approved : 0);
    }, 0);
    var rejectedTotal = normalized.reduce(function (s, l) {
      return s + (l.status === "rejected" ? l.garage : 0);
    }, 0);
    var pendingTotal = normalized.reduce(function (s, l) {
      return s + (l.status === "pending" ? l.garage - l.approved : 0);
    }, 0);
    return {
      lines: normalized, garageTotal: garageTotal, approvedTotal: approvedTotal,
      reducedTotal: reducedTotal, rejectedTotal: rejectedTotal, pendingTotal: pendingTotal,
      reconciles: garageTotal === approvedTotal + reducedTotal + rejectedTotal + pendingTotal,
      approvalRoute: approvedTotal > cfg.approvals.managerApprovalAbove
        ? "Manager approval required"
        : approvedTotal <= cfg.approvals.autoApproveBelow ? "Within auto-approval threshold" : "Standard approval",
      explanation: "Garage estimate " + formatMoney(garageTotal, cfg) + " = approved " +
        formatMoney(approvedTotal, cfg) + " + reduced " + formatMoney(reducedTotal, cfg) +
        " + rejected " + formatMoney(rejectedTotal, cfg) + " + pending " + formatMoney(pendingTotal, cfg) + "."
    };
  }

  function deriveChecklist(config, dynamicState, settlementInputs) {
    var cfg = normalizeConfig(config);
    var state = normalizeDynamicState(dynamicState);
    var inputs = settlementInputs || {};
    var items = cfg.documents.map(function (doc) {
      var status = state.documentStatuses[doc.id] || "missing";
      if ((doc.id === "licence-rc" || doc.id === "cheque") && inputs.documentsReceived) status = "received";
      if (doc.id === "survey" && inputs.surveyorApproved) status = "received";
      return {
        id: doc.id, label: doc.label, owner: doc.owner, required: doc.required,
        status: status, blocks: doc.blocks.slice(),
        detail: doc.id === "fir" && status === "conflict"
          ? "Registration and accident-date values differ across source documents." : ""
      };
    });
    var required = items.filter(function (i) { return i.required; });
    var received = required.filter(function (i) { return i.status === "received"; }).length;
    var blockers = required.filter(function (i) { return i.status !== "received"; });
    return {
      items: items,
      percent: required.length ? Math.round((received / required.length) * 100) : 100,
      blockers: blockers,
      whoBlocksWhom: blockers.map(function (b) {
        return { owner: b.owner, item: b.label, status: b.status, blocks: b.blocks.slice() };
      })
    };
  }

  function deriveSettlement(args) {
    args = args || {};
    var cfg = normalizeConfig(args.config);
    var ledger = deriveLedger(args.ledgerLines, cfg);
    var inputs = args.inputs || {};
    var supplementary = num(inputs.supplementary, 0, 0, 100000000);
    var supplementaryApproved = !!inputs.supplementaryApproved;
    var estimateBase = cfg.settlement.useApprovedLedgerAsBase ? ledger.approvedTotal : ledger.garageTotal;
    var gross = estimateBase + (supplementaryApproved && !args.supplementaryInLedger ? supplementary : 0);
    var depreciationPercent = inputs.depreciationPct == null
      ? cfg.settlement.depreciationPercent : num(inputs.depreciationPct, cfg.settlement.depreciationPercent, 0, 90);
    var excess = inputs.deductible == null ? cfg.settlement.excess : num(inputs.deductible, cfg.settlement.excess, 0, 1000000);
    var salvage = inputs.salvage == null ? cfg.settlement.salvage : num(inputs.salvage, cfg.settlement.salvage, 0, 1000000);
    var depreciation = Math.round(gross * depreciationPercent / 100);
    var net = Math.max(0, gross - depreciation - excess - salvage);
    var cap = inputs.surveyorApprovedCap == null ? null : num(inputs.surveyorApprovedCap, net, 0, 100000000);
    var high = cap == null ? net : Math.min(net, cap);
    var low = Math.round(high * cfg.settlement.rangeLowFactor);
    var checklist = args.checklist || deriveChecklist(cfg, args.dynamicState, inputs);
    var blockers = checklist.blockers.map(function (b) { return b.label + " (" + b.status + ")"; });
    if (!inputs.correctedRegistration) blockers.push("Registration correction pending");
    if (!inputs.correctedDate) blockers.push("Accident-date reconciliation pending");
    if (supplementary > 0 && !supplementaryApproved) blockers.push("Supplementary estimate awaiting approval");
    if (args.openConflicts) blockers.push(args.openConflicts + " sync conflict(s) awaiting decision");
    blockers = blockers.filter(function (b, i) { return blockers.indexOf(b) === i; });
    return {
      ledger: ledger, gross: gross, depreciation: depreciation,
      depreciationPercent: depreciationPercent, deductible: excess, excess: excess,
      salvage: salvage, netBeforeCap: net, surveyorApprovedCap: cap,
      rangeLow: low, rangeHigh: high,
      rangeLabel: formatMoney(low, cfg) + " – " + formatMoney(high, cfg),
      blockers: blockers,
      dischargeVoucherAllowed: blockers.length === 0,
      guardrail: blockers.length
        ? "Discharge voucher held until: " + blockers.join("; ") + "."
        : "Configured guardrails are clear. Human approval is still required before payment.",
      nextStep: blockers.length ? "Resolve: " + blockers[0] : "Record insurer decision and issue discharge voucher",
      disclaimer: "Workspace estimate from configured assumptions and current approvals. Final amount follows policy terms and human decision."
    };
  }

  function deriveSla(config, elapsedHours, completedMilestones) {
    var cfg = normalizeConfig(config);
    var elapsed = num(elapsedHours, 0, 0, 10000);
    var done = completedMilestones || {};
    var milestones = [
      { id: "surveyor-allotment", label: "Surveyor allotment", dueHours: cfg.sla.surveyorAllotmentHours, owner: "insurer" },
      { id: "survey-report", label: "Survey report submitted", dueHours: cfg.sla.surveyReportHours, owner: "surveyor" },
      { id: "decision", label: "Insurer decision communicated", dueHours: cfg.sla.decisionHours, owner: "insurer" },
      { id: "payment", label: "Payment / discharge after acceptance", dueHours: cfg.sla.paymentHours, owner: "insurer" }
    ];
    return milestones.map(function (m) {
      var remaining = m.dueHours - elapsed;
      var atRiskWindow = Math.max(cfg.sla.minimumAtRiskHours, m.dueHours * cfg.sla.atRiskWindowPercent / 100);
      var status = done[m.id] ? "done" : remaining < 0 ? "breached" : remaining <= atRiskWindow ? "at-risk" : "on-track";
      return {
        id: m.id, label: m.label, owner: m.owner, dueHours: m.dueHours,
        remainingHours: Number(remaining.toFixed(1)), status: status,
        penaltyRisk: status === "breached" ? "past configured target — escalate"
          : status === "at-risk" ? "inside configured warning window" : "none"
      };
    });
  }

  function deriveReadiness(args) {
    args = args || {};
    var checklist = args.checklist || { percent: 0, blockers: [] };
    var tasks = args.tasks || [];
    var taskPercent = tasks.length
      ? tasks.filter(function (t) { return t.status === "done"; }).length / tasks.length * 100 : 0;
    var conflictPercent = args.openConflicts ? 0 : 100;
    var ledger = args.ledger || { garageTotal: 0, approvedTotal: 0 };
    var approvalPercent = ledger.garageTotal ? ledger.approvedTotal / ledger.garageTotal * 100 : 0;
    var readiness = Math.round(
      checklist.percent * 0.35 + taskPercent * 0.25 +
      conflictPercent * 0.15 + approvalPercent * 0.25
    );
    var nextActions = [];
    (checklist.blockers || []).forEach(function (b) {
      nextActions.push({ owner: b.owner, title: "Resolve " + b.label, reason: "Status: " + b.status });
    });
    tasks.filter(function (t) { return t.status !== "done"; }).slice(0, 3).forEach(function (t) {
      nextActions.push({ owner: t.owner, title: t.title, reason: "Open workflow task" });
    });
    if (args.openConflicts) {
      nextActions.unshift({ owner: "insurer", title: "Decide open sync conflict", reason: "Evidence values differ" });
    }
    return {
      readiness: Math.max(0, Math.min(100, readiness)),
      components: {
        documents: Math.round(checklist.percent), tasks: Math.round(taskPercent),
        conflicts: conflictPercent, approvals: Math.round(approvalPercent)
      },
      nextActions: nextActions.slice(0, 6)
    };
  }

  function portfolioTriage(claims, config, primaryClaim) {
    var cfg = normalizeConfig(config);
    var rows = clone(Array.isArray(claims) && claims.length ? claims : seedDynamicState().portfolioClaims);
    if (primaryClaim) {
      var found = false;
      rows = rows.map(function (row) {
        if (row.primary || row.id === cfg.claim.id) {
          found = true;
          return Object.assign({}, row, primaryClaim, { id: cfg.claim.id, vehicle: cfg.claim.vehicle, primary: true });
        }
        return row;
      });
      if (!found) rows.unshift(Object.assign({ primary: true }, primaryClaim, { id: cfg.claim.id, vehicle: cfg.claim.vehicle }));
    }
    return rows.map(function (claim) {
      var slaHoursLeft = num(claim.slaHoursLeft, 72, -720, 720);
      var blockers = num(claim.blockers, 0, 0, 100);
      var amount = num(claim.amount, 0, 0, 100000000);
      claim.amount = amount; claim.slaHoursLeft = slaHoursLeft; claim.blockers = blockers;
      claim.urgency = Math.round(
        Math.max(0, 72 - Math.min(slaHoursLeft, 72)) * cfg.portfolio.slaWeight +
        blockers * cfg.portfolio.blockerWeight + amount / cfg.portfolio.amountDivisor
      );
      claim.risk = slaHoursLeft <= cfg.portfolio.actTodayHours ? "act today"
        : slaHoursLeft <= cfg.portfolio.watchHours ? "watch" : "on track";
      return claim;
    }).sort(function (a, b) { return b.urgency - a.urgency; });
  }

  function nextId(items, prefix) {
    var max = 0;
    (items || []).forEach(function (item) {
      var match = String(item.id || "").match(/(\d+)$/);
      if (match) max = Math.max(max, Number(match[1]));
    });
    return prefix + (max + 1);
  }

  function addPartyUpdate(state, input) {
    var next = normalizeDynamicState(state);
    input = input || {};
    var update = {
      id: nextId(next.partyUpdates, "U"),
      party: ["customer", "garage", "surveyor", "insurer"].indexOf(input.party) >= 0 ? input.party : "customer",
      field: text(input.field, "repair_status", 60),
      value: text(input.value, "Update recorded", 240),
      summary: text(input.summary, input.value || "Party update recorded", 320),
      createdAt: new Date().toISOString()
    };
    next.partyUpdates.push(update);
    return { state: next, update: update };
  }

  function addEvidenceItem(state, input) {
    var next = normalizeDynamicState(state);
    input = input || {};
    var item = {
      id: nextId(next.evidenceItems, "E"),
      title: text(input.title, "Evidence item", 140),
      party: ["customer", "garage", "surveyor", "insurer"].indexOf(input.party) >= 0 ? input.party : "customer",
      field: text(input.field, "evidence_note", 60),
      value: text(input.value, "Evidence recorded", 240),
      sourceLine: text(input.sourceLine, input.value || "Evidence recorded", 400),
      confidence: num(input.confidence, 0.9, 0, 1),
      createdAt: new Date().toISOString()
    };
    next.evidenceItems.push(item);
    return { state: next, item: item };
  }

  function addEstimateLine(state, input) {
    var next = normalizeDynamicState(state);
    input = input || {};
    var garage = num(input.garage, 0, 0, 100000000);
    var status = ["approved", "reduced", "rejected", "pending"].indexOf(input.status) >= 0 ? input.status : "pending";
    var approved = status === "approved" ? garage : status === "rejected" ? 0 : num(input.approved, 0, 0, garage);
    var line = {
      id: nextId(next.ledgerLines, "L"),
      part: text(input.part, "Additional estimate line", 120),
      garage: garage, approved: approved, status: status,
      reason: text(input.reason, "Awaiting assessment.", 240),
      clause: text(input.clause, "Policy terms to confirm", 160)
    };
    next.ledgerLines.push(line);
    return { state: next, line: line };
  }

  function decideApproval(state, input) {
    var next = normalizeDynamicState(state);
    input = input || {};
    var line = next.ledgerLines.filter(function (l) { return l.id === input.lineId; })[0];
    if (!line) return { ok: false, reason: "Estimate line not found", state: next };
    var status = ["approved", "reduced", "rejected", "pending"].indexOf(input.status) >= 0 ? input.status : line.status;
    line.status = status;
    line.approved = status === "approved" ? line.garage
      : status === "rejected" ? 0
      : num(input.approved, line.approved, 0, line.garage);
    if (status === "reduced" && line.approved >= line.garage) line.approved = Math.max(0, line.garage - 1);
    line.reason = text(input.reason, line.reason, 240);
    line.clause = text(input.clause, line.clause, 160);
    return { ok: true, state: next, line: clone(line) };
  }

  function setDocumentStatus(state, documentId, status) {
    var next = normalizeDynamicState(state);
    if (["received", "missing", "pending", "verify", "conflict"].indexOf(status) < 0) {
      return { ok: false, reason: "Unsupported document status", state: next };
    }
    next.documentStatuses[documentId] = status;
    return { ok: true, state: next, documentId: documentId, status: status };
  }


  /* ---------------- configurable local agent orchestration ---------------- */
  function agentById(config, agentId) {
    return normalizeConfig(config).agents.filter(function (a) { return a.id === agentId; })[0] || null;
  }
  function traceAgent(state, task, from, to, message) {
    var entry = {
      id: nextId(state.agentTrace, "TR"),
      taskId: task.id, agentId: task.agentId,
      from: from, to: to, message: message,
      at: new Date().toISOString()
    };
    state.agentTrace.push(entry);
    state.agentTrace = state.agentTrace.slice(-200);
    return entry;
  }
  function createAgentTasks(config, context, reason) {
    var cfg = normalizeConfig(config);
    context = context || {};
    var now = new Date().toISOString();
    var runId = "run-" + Date.now().toString(36);
    var definitions = [
      { agentId: "intake", title: "Validate new evidence and document status", dependsOn: [],
        confidence: context.evidenceConfidence == null ? 0.93 : num(context.evidenceConfidence, 0.93, 0, 1),
        output: "Evidence entries checked for provenance" },
      { agentId: "evidence", title: "Refresh completeness, blockers and provenance signals", dependsOn: ["intake"],
        confidence: 0.95, output: (context.blockers || 0) + " blocker(s) carried into next actions" },
      { agentId: "conflict", title: "Review differing values and prepare arbitration proposal", dependsOn: ["evidence"],
        confidence: context.openConflicts ? 0.91 : 0.97,
        output: context.openConflicts ? context.openConflicts + " conflict(s) preserved for decision" : "No open conflict requires arbitration" },
      { agentId: "approval", title: "Check estimate lines against approval thresholds", dependsOn: ["evidence"],
        confidence: 0.96, output: "Approval route: " + (context.approvalRoute || "standard approval") },
      { agentId: "settlement", title: "Recalculate settlement range and guardrails", dependsOn: ["approval"],
        confidence: 0.94, output: "Settlement range: " + (context.settlementRange || "not calculated") },
      { agentId: "audit-comms", title: "Append trace, prepare next-action draft and audit summary", dependsOn: ["conflict", "settlement"],
        confidence: 0.98, output: "Trace and draft prepared; nothing sent automatically" }
    ];
    return definitions.map(function (definition, index) {
      var agent = agentById(cfg, definition.agentId);
      return {
        id: runId + "-" + definition.agentId,
        runId: runId, agentId: definition.agentId,
        title: definition.title, status: "queued",
        dependsOn: definition.dependsOn.map(function (id) { return runId + "-" + id; }),
        attempts: 0, retryLimit: agent ? agent.retryLimit : 2,
        confidence: definition.confidence,
        confidenceThreshold: agent ? agent.confidenceThreshold : cfg.approvals.evidenceConfidenceThreshold,
        humanApproval: agent ? agent.humanApproval : false,
        enabled: agent ? agent.enabled : true,
        reason: text(reason, "Workspace state changed", 160),
        output: definition.output,
        createdAt: now, updatedAt: now, sequence: index + 1
      };
    });
  }
  function enqueueAgentTasks(state, config, context, reason) {
    var next = normalizeDynamicState(state);
    var tasks = createAgentTasks(config, context, reason);
    next.agentTasks = next.agentTasks.filter(function (t) {
      return t.status === "completed" || t.status === "waiting_approval";
    }).concat(tasks).slice(-100);
    tasks.forEach(function (task) {
      traceAgent(next, task, "none", "queued", "Queued: " + task.title + " (" + task.reason + ")");
    });
    return { state: next, tasks: tasks };
  }
  function transitionAgentTask(state, taskId, action, config, context) {
    var next = normalizeDynamicState(state);
    var cfg = normalizeConfig(config);
    context = context || {};
    var task = next.agentTasks.filter(function (t) { return t.id === taskId; })[0];
    if (!task) return { ok: false, reason: "Agent task not found", state: next };
    var agent = agentById(cfg, task.agentId);
    if (agent) {
      task.enabled = agent.enabled;
      task.retryLimit = agent.retryLimit;
      task.confidenceThreshold = agent.confidenceThreshold;
      task.humanApproval = agent.humanApproval;
    }
    var from = task.status;
    function finish(ok, message) {
      task.updatedAt = new Date().toISOString();
      traceAgent(next, task, from, task.status, message);
      return { ok: ok, state: next, task: clone(task), message: message };
    }
    if (action === "approve") {
      if (task.status !== "waiting_approval") return { ok: false, reason: "Task is not waiting for approval", state: next, task: clone(task) };
      task.status = "completed";
      return finish(true, "Human approved gate; task completed. " + task.output);
    }
    if (action === "retry") {
      if (task.status !== "failed") return { ok: false, reason: "Only failed tasks can retry", state: next, task: clone(task) };
      if (task.attempts > task.retryLimit) return { ok: false, reason: "Retry limit reached", state: next, task: clone(task) };
      task.status = "queued";
      if (context.confidence != null) task.confidence = num(context.confidence, task.confidence, 0, 1);
      return finish(true, "Retry queued after failure review.");
    }
    if (action !== "run") return { ok: false, reason: "Unsupported agent action", state: next, task: clone(task) };
    if (task.status !== "queued") return { ok: false, reason: "Only queued tasks can run", state: next, task: clone(task) };
    var blockedBy = task.dependsOn.filter(function (id) {
      var dep = next.agentTasks.filter(function (t) { return t.id === id; })[0];
      return !dep || dep.status !== "completed";
    });
    if (blockedBy.length) return { ok: false, reason: "Waiting for dependencies: " + blockedBy.join(", "), state: next, task: clone(task) };
    task.attempts += 1;
    task.status = "running";
    traceAgent(next, task, from, "running", "Deterministic local handler started; no external model call.");
    if (!task.enabled) {
      task.status = "failed";
      return finish(false, "Agent disabled in workspace configuration.");
    }
    if (context.forceFailure) {
      task.status = "failed";
      return finish(false, text(context.forceFailure, "Handler reported a recoverable failure.", 240));
    }
    if (task.confidence < task.confidenceThreshold) {
      task.status = "failed";
      return finish(false, "Confidence " + task.confidence.toFixed(2) +
        " is below configured threshold " + task.confidenceThreshold.toFixed(2) + ".");
    }
    if (task.humanApproval) {
      task.status = "waiting_approval";
      return finish(true, "Human-approval gate reached. " + task.output);
    }
    task.status = "completed";
    return finish(true, "Completed. " + task.output);
  }
  function runReadyAgentTasks(state, config, context) {
    var current = normalizeDynamicState(state);
    var results = [];
    var guard = 0;
    while (guard < 30) {
      guard += 1;
      var ready = current.agentTasks.filter(function (task) {
        return task.status === "queued" && task.dependsOn.every(function (id) {
          var dep = current.agentTasks.filter(function (t) { return t.id === id; })[0];
          return dep && dep.status === "completed";
        });
      })[0];
      if (!ready) break;
      var result = transitionAgentTask(current, ready.id, "run", config, context);
      current = result.state;
      results.push(result);
      if (!result.ok) break;
    }
    return { state: current, results: results };
  }
  function deriveAgentOps(state, config) {
    var normalized = normalizeDynamicState(state);
    var cfg = normalizeConfig(config);
    var counts = { queued: 0, running: 0, waiting_approval: 0, completed: 0, failed: 0 };
    normalized.agentTasks.forEach(function (t) { if (counts[t.status] != null) counts[t.status] += 1; });
    return {
      agents: cfg.agents.map(function (agent) {
        var tasks = normalized.agentTasks.filter(function (t) { return t.agentId === agent.id; });
        var latest = tasks[tasks.length - 1] || null;
        return Object.assign({}, agent, {
          status: !agent.enabled ? "disabled" : latest ? latest.status : "idle",
          taskCount: tasks.length
        });
      }),
      tasks: normalized.agentTasks.slice().sort(function (a, b) {
        return String(b.createdAt).localeCompare(String(a.createdAt)) || a.sequence - b.sequence;
      }),
      trace: normalized.agentTrace.slice().reverse(),
      counts: counts,
      architecture: {
        blackboard: "Typed entries, signals, documents, convergence and synthesis with provenance",
        mcp: "bb_* tool mapping exported as configuration/artefact; no hosted MCP server is called",
        a2a: "Agent cards describe role, inputs, outputs, tools, thresholds and gates for future A2A-style handoff"
      }
    };
  }


  var api = {
    DEFAULT_CONFIG: clone(DEFAULT_CONFIG),
    normalizeConfig: normalizeConfig,
    serializeConfig: serializeConfig,
    deserializeConfig: deserializeConfig,
    formatMoney: formatMoney,
    seedDynamicState: seedDynamicState,
    normalizeDynamicState: normalizeDynamicState,
    serializeDynamicState: serializeDynamicState,
    deserializeDynamicState: deserializeDynamicState,
    deriveLedger: deriveLedger,
    deriveChecklist: deriveChecklist,
    deriveSettlement: deriveSettlement,
    deriveSla: deriveSla,
    deriveReadiness: deriveReadiness,
    portfolioTriage: portfolioTriage,
    addPartyUpdate: addPartyUpdate,
    addEvidenceItem: addEvidenceItem,
    addEstimateLine: addEstimateLine,
    decideApproval: decideApproval,
    setDocumentStatus: setDocumentStatus,
    agentById: agentById,
    createAgentTasks: createAgentTasks,
    enqueueAgentTasks: enqueueAgentTasks,
    transitionAgentTask: transitionAgentTask,
    runReadyAgentTasks: runReadyAgentTasks,
    deriveAgentOps: deriveAgentOps
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.ClaimMeshConfig = api;
})(typeof window !== "undefined" ? window : globalThis);
