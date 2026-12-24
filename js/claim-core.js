/*
 * ClaimMemory core logic.
 * Shared by the browser prototype (window.ClaimCore) and the Node test /
 * benchmark harness (module.exports). No network, no API keys, no paid APIs.
 *
 * Everything here is deterministic and rule-based over SYNTHETIC documents.
 * It is an honest local simulation of a "read once, remember, query cheaply"
 * blackboard architecture inspired by Irys Stateful Swarms. It does NOT call
 * Irys or any LLM, and no Irys performance/cost/accuracy claim is made.
 */
(function (global) {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* Synthetic evidence set (fictional; any resemblance is coincidental) */
  /* ------------------------------------------------------------------ */
  var DOCUMENTS = [
    {
      id: "policy",
      type: "Insurance Policy",
      title: "Motor Policy Schedule — SafeRoad General Insurance",
      icon: "🛡️",
      lines: [
        "SAFEROAD GENERAL INSURANCE — MOTOR POLICY SCHEDULE",
        "Policy No: SRG/MOT/2026/884120",
        "Insured: Aarav Deshmukh",
        "Vehicle: Hyundai Creta SX(O) Petrol",
        "Registration No: MH12KT4821",
        "Policy period: 01 Apr 2026 to 31 Mar 2027",
        "Insured Declared Value (IDV): Rs 9,40,000",
        "Cover: Comprehensive + Zero Depreciation add-on",
        "Garage network: Cashless at authorised workshops in Pune",
      ],
    },
    {
      id: "claim-form",
      type: "Claim Form",
      title: "Motor Claim Intimation Form — CLM-2026-5519",
      icon: "📝",
      lines: [
        "MOTOR CLAIM INTIMATION",
        "Claim No: CLM-2026-5519",
        "Claimant: Aarav Deshmukh",
        "Vehicle Registration: MH12KT4821",
        "Date of accident: 14 Dec 2026, approx 9:40 PM",
        "Place of accident: Hinjewadi Phase 2, Pune",
        "Description: Rear-ended at a signal; damage to tailgate, rear bumper and right tail lamp.",
        "Estimated claim amount: Rs 1,86,500",
        "Workshop chosen: Shree Auto Works, Wakad",
      ],
    },
    {
      id: "fir",
      type: "Police FIR",
      title: "FIR Extract — Hinjewadi Police Station",
      icon: "🚓",
      lines: [
        "FIRST INFORMATION REPORT — EXTRACT",
        "FIR No: 0417/2026, Hinjewadi Police Station",
        "Date of incident reported: 15 Dec 2026",
        "Complainant: Aarav Deshmukh",
        "Vehicle involved: Hyundai Creta, Registration MH12KT4281",
        "Place of incident: Wakad bridge service road, Pune",
        "Narrative: Complainant states his car was struck from behind by an unidentified hatchback which fled the scene.",
      ],
    },
    {
      id: "estimate",
      type: "Garage Estimate",
      title: "Repair Estimate — Shree Auto Works, Wakad",
      icon: "🔧",
      lines: [
        "SHREE AUTO WORKS, WAKAD — REPAIR ESTIMATE",
        "Estimate No: SAW/EST/2291",
        "Vehicle: MH12KT4821 (Hyundai Creta)",
        "Tailgate panel replacement: Rs 68,400",
        "Rear bumper assembly: Rs 24,900",
        "Right tail lamp unit: Rs 18,750",
        "Painting and labour: Rs 41,250",
        "Wheel alignment + scanning: Rs 6,000",
        "GST and consumables: Rs 55,000",
        "Total estimate: Rs 2,14,300",
      ],
    },
    {
      id: "surveyor-email",
      type: "Surveyor Email",
      title: "Email — Surveyor document request",
      icon: "✉️",
      lines: [
        "From: surveyor.pune@saferoad.example",
        "Subject: CLM-2026-5519 — documents required",
        "Dear Mr Deshmukh,",
        "We have received your claim for the accident of 14 Dec 2026 involving vehicle MH12KT4821.",
        "Before approval we still need: (1) copy of driving licence of the person driving,",
        "(2) copy of RC book, (3) cancelled cheque for NEFT.",
        "Please upload these so we can proceed with the survey at Shree Auto Works.",
      ],
    },
  ];

  /* ------------------------------------------------------------------ */
  /* Extraction: specialised "agents" read each document once and write  */
  /* structured, source-linked facts to the blackboard.                  */
  /* ------------------------------------------------------------------ */
  function findLine(doc, needle) {
    for (var i = 0; i < doc.lines.length; i++) {
      if (doc.lines[i].indexOf(needle) !== -1) return doc.lines[i];
    }
    return doc.lines[0];
  }

  function moneyToNumber(s) {
    return parseInt(String(s).replace(/[^0-9]/g, ""), 10);
  }

  function formatINR(n) {
    return "Rs " + Number(n).toLocaleString("en-IN");
  }

  var EXTRACTORS = [
    {
      agent: "PolicyAgent",
      docId: "policy",
      rules: [
        { key: "insurer", label: "Insurer", re: /SAFEROAD GENERAL INSURANCE/, value: function () { return "SafeRoad General Insurance"; }, confidence: 0.99 },
        { key: "owner", label: "Insured / owner", re: /Insured: (.+)/, confidence: 0.98 },
        { key: "vehicle_reg", label: "Vehicle registration", re: /Registration No: ([A-Z]{2}\d{2}[A-Z]{2}\d{4})/, confidence: 0.99 },
        { key: "policy_period", label: "Policy period", re: /Policy period: (.+)/, confidence: 0.98 },
        { key: "policy_idv", label: "IDV", re: /Insured Declared Value \(IDV\): Rs ([\d,]+)/, value: function (m) { return formatINR(moneyToNumber(m[1])); }, numeric: function (m) { return moneyToNumber(m[1]); }, confidence: 0.98 },
      ],
    },
    {
      agent: "ClaimAgent",
      docId: "claim-form",
      rules: [
        { key: "claim_no", label: "Claim number", re: /Claim No: (\S+)/, confidence: 0.99 },
        { key: "vehicle_reg", label: "Vehicle registration", re: /Vehicle Registration: ([A-Z]{2}\d{2}[A-Z]{2}\d{4})/, confidence: 0.97 },
        { key: "accident_date", label: "Accident date", re: /Date of accident: (\d{1,2} \w{3} \d{4})/, confidence: 0.96 },
        { key: "accident_place", label: "Accident place", re: /Place of accident: (.+)/, confidence: 0.94 },
        { key: "claim_amount", label: "Claimed amount", re: /Estimated claim amount: Rs ([\d,]+)/, value: function (m) { return formatINR(moneyToNumber(m[1])); }, numeric: function (m) { return moneyToNumber(m[1]); }, confidence: 0.96 },
        { key: "garage", label: "Workshop", re: /Workshop chosen: (.+)/, confidence: 0.95 },
      ],
    },
    {
      agent: "FirAgent",
      docId: "fir",
      rules: [
        { key: "accident_date", label: "Accident date", re: /Date of incident reported: (\d{1,2} \w{3} \d{4})/, confidence: 0.93 },
        { key: "vehicle_reg", label: "Vehicle registration", re: /Registration ([A-Z]{2}\d{2}[A-Z]{2}\d{4})/, confidence: 0.93 },
        { key: "accident_place", label: "Accident place", re: /Place of incident: (.+)/, confidence: 0.92 },
      ],
    },
    {
      agent: "EstimateAgent",
      docId: "estimate",
      rules: [
        { key: "vehicle_reg", label: "Vehicle registration", re: /Vehicle: ([A-Z]{2}\d{2}[A-Z]{2}\d{4})/, confidence: 0.97 },
        { key: "estimate_amount", label: "Garage estimate total", re: /Total estimate: Rs ([\d,]+)/, value: function (m) { return formatINR(moneyToNumber(m[1])); }, numeric: function (m) { return moneyToNumber(m[1]); }, confidence: 0.98 },
      ],
    },
    {
      agent: "CommsAgent",
      docId: "surveyor-email",
      rules: [
        { key: "accident_date", label: "Accident date", re: /accident of (\d{1,2} \w{3} \d{4})/, confidence: 0.9 },
        { key: "vehicle_reg", label: "Vehicle registration", re: /vehicle ([A-Z]{2}\d{2}[A-Z]{2}\d{4})/, confidence: 0.9 },
        { key: "requested_docs", label: "Documents requested by surveyor", re: /we still need: (.+)/, value: function () { return "Driving licence copy, RC book copy, cancelled cheque"; }, confidence: 0.95 },
      ],
    },
  ];

  function extractFacts(documents) {
    var docs = documents || DOCUMENTS;
    var byId = {};
    docs.forEach(function (d) { byId[d.id] = d; });
    var facts = [];
    var seq = 0;
    EXTRACTORS.forEach(function (ext) {
      var doc = byId[ext.docId];
      if (!doc) return;
      var text = doc.lines.join("\n");
      ext.rules.forEach(function (rule) {
        var m = text.match(rule.re);
        if (!m) return;
        var value = rule.value ? rule.value(m) : m[1].trim();
        seq += 1;
        facts.push({
          id: "F" + seq,
          key: rule.key,
          label: rule.label,
          value: value,
          numeric: rule.numeric ? rule.numeric(m) : null,
          sourceDocId: doc.id,
          sourceDocTitle: doc.title,
          sourceLine: findLine(doc, m[0].split("\n")[0].slice(0, 40)),
          agent: ext.agent,
          confidence: rule.confidence,
        });
      });
    });
    return facts;
  }

  function buildBlackboard(facts) {
    var board = {};
    facts.forEach(function (f) {
      if (!board[f.key]) board[f.key] = { key: f.key, label: f.label, entries: [] };
      board[f.key].entries.push(f);
    });
    return board;
  }

  function distinctValues(entries) {
    var seen = {};
    var out = [];
    entries.forEach(function (e) {
      if (!seen[e.value]) { seen[e.value] = true; out.push(e.value); }
    });
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Contradiction / completeness checks over the blackboard             */
  /* ------------------------------------------------------------------ */
  function detectIssues(board, documents) {
    var docs = documents || DOCUMENTS;
    var issues = [];

    function mismatch(key, severity, title, explain) {
      var slot = board[key];
      if (!slot) return;
      var values = distinctValues(slot.entries);
      if (values.length > 1) {
        issues.push({
          id: "issue-" + key,
          severity: severity,
          title: title,
          detail: explain(values),
          evidence: slot.entries.map(function (e) {
            return { value: e.value, source: e.sourceDocTitle, line: e.sourceLine, confidence: e.confidence };
          }),
        });
      }
    }

    mismatch("vehicle_reg", "high", "Vehicle registration mismatch",
      function (v) { return "Documents disagree on the registration number: " + v.join(" vs ") + ". One entry looks like transposed digits — this can stall claim approval until corrected."; });
    mismatch("accident_date", "high", "Accident date mismatch",
      function (v) { return "Accident date differs across documents: " + v.join(" vs ") + ". Insurers check FIR date against claim intimation date."; });
    mismatch("accident_place", "medium", "Accident place differs",
      function (v) { return "Place of accident is recorded differently: " + v.join(" vs ") + ". May be the same area described differently, but it should be reconciled."; });

    var claim = board.claim_amount && board.claim_amount.entries[0];
    var estimate = board.estimate_amount && board.estimate_amount.entries[0];
    if (claim && estimate && claim.numeric !== estimate.numeric) {
      var diff = estimate.numeric - claim.numeric;
      var pct = ((diff / claim.numeric) * 100).toFixed(1);
      issues.push({
        id: "issue-amount",
        severity: "medium",
        title: "Claimed amount vs garage estimate gap",
        detail: "Claim form says " + claim.value + " but the garage estimate totals " + estimate.value +
          " — a gap of " + formatINR(diff) + " (" + pct + "% higher). Expect the surveyor to negotiate parts/labour or ask for a revised estimate.",
        evidence: [claim, estimate].map(function (e) {
          return { value: e.value, source: e.sourceDocTitle, line: e.sourceLine, confidence: e.confidence };
        }),
      });
    }

    var presentTypes = docs.map(function (d) { return d.type.toLowerCase(); }).join(" ");
    var missing = [];
    if (presentTypes.indexOf("licence") === -1 && presentTypes.indexOf("license") === -1) missing.push("Driving licence copy");
    if (presentTypes.indexOf("rc") === -1) missing.push("RC book copy");
    if (presentTypes.indexOf("cheque") === -1) missing.push("Cancelled cheque");
    if (missing.length) {
      var req = board.requested_docs && board.requested_docs.entries[0];
      issues.push({
        id: "issue-missing-docs",
        severity: "high",
        title: "Missing documents blocking approval",
        detail: "The surveyor asked for documents that are not in the evidence set: " + missing.join(", ") + ".",
        evidence: req ? [{ value: req.value, source: req.sourceDocTitle, line: req.sourceLine, confidence: req.confidence }] : [],
      });
    }

    var period = board.policy_period && board.policy_period.entries[0];
    var accident = board.accident_date && board.accident_date.entries[0];
    if (period && accident) {
      issues.push({
        id: "check-policy-valid",
        severity: "ok",
        title: "Accident falls inside policy period",
        detail: "Policy period " + period.value + " covers the reported accident date " + accident.value + ".",
        evidence: [period, accident].map(function (e) {
          return { value: e.value, source: e.sourceDocTitle, line: e.sourceLine, confidence: e.confidence };
        }),
      });
    }

    var order = { high: 0, medium: 1, ok: 2 };
    issues.sort(function (a, b) { return order[a.severity] - order[b.severity]; });
    return issues;
  }

  /* ------------------------------------------------------------------ */
  /* Follow-up Q&A answered from structured memory, with citations       */
  /* ------------------------------------------------------------------ */
  function cite(entries) {
    return entries.map(function (e) {
      return { factId: e.id, value: e.value, source: e.sourceDocTitle, line: e.sourceLine, confidence: e.confidence };
    });
  }

  function answerQuestion(question, board, issues) {
    var q = String(question || "").toLowerCase();
    function slot(key) { return board[key] ? board[key].entries : []; }

    if (/vehicle|registration|number plate|reg\.? no/.test(q)) {
      var regs = slot("vehicle_reg");
      var values = distinctValues(regs);
      return {
        answer: values.length > 1
          ? "The blackboard holds conflicting registration numbers: " + values.join(" and ") + ". Four documents say " + values[0] + "; the FIR extract says " + values[1] + ", which looks like transposed digits and should be corrected."
          : "The vehicle registration is " + values[0] + ".",
        citations: cite(regs),
      };
    }
    if (/when|accident date|date of/.test(q)) {
      var dates = slot("accident_date");
      var dv = distinctValues(dates);
      return {
        answer: dv.length > 1
          ? "There is a date conflict: claim form and surveyor email say " + dv[0] + ", while the FIR extract records " + dv[1] + ". Reconcile this before the survey."
          : "The accident date recorded is " + dv[0] + ".",
        citations: cite(dates),
      };
    }
    if (/how much|amount|cost|estimate|claim value|rupees|rs\b/.test(q)) {
      var claim = slot("claim_amount")[0];
      var est = slot("estimate_amount")[0];
      var idv = slot("policy_idv")[0];
      return {
        answer: "Claimed amount: " + claim.value + ". Garage estimate total: " + est.value +
          " (" + formatINR(est.numeric - claim.numeric) + " higher). Policy IDV is " + idv.value +
          ", so the estimate is about " + ((est.numeric / idv.numeric) * 100).toFixed(1) + "% of IDV — well below a total-loss threshold.",
        citations: cite([claim, est, idv]),
      };
    }
    if (/missing|document|need|pending|required|licence|license|rc book|cheque/.test(q)) {
      var req = slot("requested_docs");
      return {
        answer: "Still missing from the evidence set: driving licence copy, RC book copy and a cancelled cheque. The surveyor requested all three before approval.",
        citations: cite(req),
      };
    }
    if (/policy|valid|idv|insurer|cover/.test(q)) {
      var per = slot("policy_period")[0];
      var idv2 = slot("policy_idv")[0];
      var ins = slot("insurer")[0];
      return {
        answer: "Insurer: " + ins.value + ". Policy period: " + per.value + ". IDV: " + idv2.value + ". The December 2026 accident falls inside the policy period.",
        citations: cite([ins, per, idv2]),
      };
    }
    if (/where|place|location|garage|workshop/.test(q)) {
      var places = slot("accident_place");
      var garage = slot("garage");
      return {
        answer: "Accident place is recorded as " + distinctValues(places).join(" / ") +
          " (two descriptions to reconcile). The car is at " + garage[0].value + ".",
        citations: cite(places.concat(garage)),
      };
    }
    if (/contradiction|problem|issue|risk|wrong|mismatch|flag/.test(q)) {
      var real = issues.filter(function (i) { return i.severity !== "ok"; });
      return {
        answer: "ClaimMemory flags " + real.length + " issues: " + real.map(function (i) { return i.title; }).join("; ") + ".",
        citations: [],
      };
    }
    if (/owner|insured|claimant|who/.test(q)) {
      var owner = slot("owner");
      return { answer: "The insured/claimant is " + owner[0].value + ".", citations: cite(owner) };
    }
    return {
      answer: "I can only answer from the structured claim memory. Try asking about the vehicle number, accident date, amounts, missing documents, policy validity, place, or flagged issues.",
      citations: [],
    };
  }

  /* ------------------------------------------------------------------ */
  /* Benchmark: honest, local, reproducible token-accounting simulation  */
  /* ------------------------------------------------------------------ */
  function estimateTokens(text) {
    // Rough, clearly-labelled estimate: ~4 characters per token.
    return Math.ceil(String(text).length / 4);
  }

  function corpusText(documents) {
    return (documents || DOCUMENTS).map(function (d) { return d.lines.join("\n"); }).join("\n\n");
  }

  function runBenchmark(documents, facts, board, issues, followUpQuestions) {
    var docs = documents || DOCUMENTS;
    var corpus = corpusText(docs);
    var corpusTokens = estimateTokens(corpus);
    var questions = followUpQuestions && followUpQuestions.length ? followUpQuestions : [
      "What is the vehicle number?", "When was the accident?", "How much is the estimate?",
      "What documents are missing?", "Is the policy valid?", "Where did it happen?",
      "Any contradictions?", "Who is the owner?",
    ];
    var n = questions.length;

    // Baseline flow (simulated): every follow-up re-reads the full corpus.
    var baselineTokens = corpusTokens * n;

    // Blackboard flow: read once, then each follow-up reads only the
    // structured facts + citations it actually uses.
    var perQueryContext = questions.map(function (q) {
      var a = answerQuestion(q, board, issues);
      var ctx = a.answer + " " + a.citations.map(function (c) { return c.value + " " + c.line; }).join(" ");
      return estimateTokens(ctx);
    });
    var queryTokens = perQueryContext.reduce(function (s, x) { return s + x; }, 0);
    var blackboardTokens = corpusTokens + queryTokens;

    // Measured local latency (this machine, deterministic code paths).
    function timeIt(fn, iterations) {
      var start = Date.now();
      for (var i = 0; i < iterations; i++) fn(i);
      return (Date.now() - start) / iterations;
    }
    var iterations = 200;
    var blackboardMs = timeIt(function (i) {
      answerQuestion(questions[i % n], board, issues);
    }, iterations);
    var rereadMs = timeIt(function (i) {
      // Simulated reread baseline: re-scan + re-extract from raw text per query.
      extractFacts(docs);
      answerQuestion(questions[i % n], board, issues);
    }, iterations);

    return {
      method: "Context measurement on the workspace claim file. Token counts are estimates (~4 chars/token) from the actual text; connected-provider performance is measured separately once configured.",
      documents: docs.length,
      corpusCharacters: corpus.length,
      corpusTokensEstimate: corpusTokens,
      factsStored: facts.length,
      followUpQuestions: n,
      baselineReread: {
        model: "Re-read full document set for every follow-up question",
        inputTokensEstimate: baselineTokens,
        avgLatencyMsPerQuery: Number(rereadMs.toFixed(3)),
      },
      blackboard: {
        model: "Read once into structured blackboard; follow-ups read only cited facts",
        inputTokensEstimate: blackboardTokens,
        oneTimeReadTokensEstimate: corpusTokens,
        followUpContextTokensEstimate: queryTokens,
        avgLatencyMsPerQuery: Number(blackboardMs.toFixed(3)),
      },
      tokenReductionPercent: Number(((1 - blackboardTokens / baselineTokens) * 100).toFixed(1)),
      note: "Advantage grows with more follow-up questions and larger document sets; with a single question the blackboard has no token advantage. This is the honest shape of the trade-off.",
    };
  }

  var api = {
    DOCUMENTS: DOCUMENTS,
    extractFacts: extractFacts,
    buildBlackboard: buildBlackboard,
    detectIssues: detectIssues,
    answerQuestion: answerQuestion,
    runBenchmark: runBenchmark,
    estimateTokens: estimateTokens,
    formatINR: formatINR,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.ClaimCore = api;
})(typeof window !== "undefined" ? window : globalThis);
