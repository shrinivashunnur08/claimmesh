/*
 * ClaimMesh browser workspace.
 * Dependency-light vanilla JS over the local config, claim, mesh and v3
 * cores. Workspace records persist in this browser; no insurer, OCR, LLM
 * or hosted Irys service is connected in this build.
 */
(function () {
  "use strict";

  var Config = window.ClaimMeshConfig;
  var Claim = window.ClaimCore;
  var Mesh = window.MeshCore;
  var V3 = window.V3Core;
  var STORAGE_KEY = "claimmesh-v3-state";
  var CONFIG_KEY = "claimmesh-config-v1";
  var DYNAMIC_KEY = "claimmesh-dynamic-v1";

  function loadJson(key) {
    try { var raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }
  var config = Config.normalizeConfig(loadJson(CONFIG_KEY) || Config.DEFAULT_CONFIG);
  var dynamicState = Config.deserializeDynamicState(loadJson(DYNAMIC_KEY) || Config.seedDynamicState());

  /* ---------------- state ---------------- */
  var twin = Mesh.createTwin(config);
  var role = "insurer";
  var lang = config.notifications.language || "en";
  var simHours = 26;
  var selectedFactId = null;
  var selectedDocId = "fir";
  var guidedStep = 0;
  var guidedActive = false;
  var queuedDone = false;
  var mergedDone = false;
  var replaySeq = twin.audit.length;
  var intakeResult = null;
  var qaItems = [];
  var evalResult = null;
  var lastWoken = {};

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function inr(n) { return Config.formatMoney(n, config); }
  function money(n) { return inr(n); }
  function partyConfig(id) {
    return config.parties.filter(function (x) { return x.id === id; })[0] ||
      { id: id, label: id, organisation: "", role: "" };
  }
  function checklist() {
    return Config.deriveChecklist(config, dynamicState, twin.settlementInputs);
  }
  function ledger() { return Config.deriveLedger(dynamicState.ledgerLines, config); }
  function supplementaryInLedger() {
    return dynamicState.ledgerLines.some(function (l) { return l.id === "L7"; });
  }
  function settlementDerived() {
    return Config.deriveSettlement({
      config: config, ledgerLines: dynamicState.ledgerLines,
      inputs: twin.settlementInputs, dynamicState: dynamicState,
      checklist: checklist(), openConflicts: openConflicts().length,
      supplementaryInLedger: supplementaryInLedger()
    });
  }
  function readinessDerived() {
    return Config.deriveReadiness({
      checklist: checklist(), tasks: twin.tasks,
      openConflicts: openConflicts().length, ledger: ledger()
    });
  }
  function persistConfig() {
    try { window.localStorage.setItem(CONFIG_KEY, Config.serializeConfig(config)); } catch (e) {}
  }
  function persistDynamic() {
    try { window.localStorage.setItem(DYNAMIC_KEY, Config.serializeDynamicState(dynamicState)); } catch (e) {}
  }
  function applyConfigToTwin() {
    config = Config.normalizeConfig(config);
    twin.config = config;
    twin.dynamicState = dynamicState;
    twin.claimNo = config.claim.id;
    twin.slaConfig = Mesh.defaultSlaConfig(config);
    twin.settlementInputs.depreciationPct = config.settlement.depreciationPercent;
    twin.settlementInputs.deductible = config.settlement.excess;
    twin.settlementInputs.salvage = config.settlement.salvage;
    twin.settlementInputs.estimate = ledger().garageTotal;
    lang = config.notifications.language || lang;
    Mesh.PARTIES.forEach(function (party) {
      var pc = partyConfig(party.id);
      party.name = pc.label;
      party.role = pc.organisation + " — " + pc.role;
    });
    Object.keys(V3.ROLES).forEach(function (id) {
      if (V3.ROLES[id]) V3.ROLES[id].label = partyConfig(id).label;
    });
    if (el("workspaceLabel")) el("workspaceLabel").textContent = config.workspaceName;
    if (el("claimIdLabel")) el("claimIdLabel").textContent = config.claim.id;
  }
  function humanize(s) { return String(s || "").replace(/_/g, " "); }
  function trunc(s, n) {
    s = String(s == null ? "" : s);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  function partyName(id) { return partyConfig(id).label || id; }
  function factById(id) {
    return twin.facts.filter(function (f) { return f.id === id; })[0] || null;
  }
  function openConflicts() {
    return twin.conflicts.filter(function (c) { return c.status === "open"; });
  }
  function queuedTotal() {
    return Mesh.PARTIES.reduce(function (s, p) { return s + twin.queues[p.id].length; }, 0);
  }
  function simNowMs() {
    return twin.slaConfig.intimationMs + simHours * 3600 * 1000;
  }
  function refocus(selector) {
    var node = document.querySelector(selector);
    if (node) node.focus();
  }
  function scrollToId(id) {
    var node = el(id);
    if (node && node.scrollIntoView) {
      window.setTimeout(function () {
        try { node.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* older browser */ }
      }, 60);
    }
  }

  /* Run an action and remember which agents it woke, for highlighting. */
  function captureWoke(fn) {
    var before = twin.stream.length;
    var result = fn();
    lastWoken = {};
    twin.stream.slice(before).forEach(function (entry) { lastWoken[entry.agentId] = true; });
    replaySeq = twin.audit.length;
    return result;
  }
  function seedWoken() {
    lastWoken = {};
    twin.stream.forEach(function (entry) { lastWoken[entry.agentId] = true; });
  }

  /* ---------------- persistence (safe, local only) ---------------- */
  function saveState() {
    persistConfig(); persistDynamic();
    try {
      window.localStorage.setItem(STORAGE_KEY, V3.serializeState({
        role: role,
        lang: lang,
        guidedStep: guidedStep,
        settlementInputs: twin.settlementInputs,
        completedTasks: twin.tasks.filter(function (t) { return t.status === "done"; })
          .map(function (t) { return t.id; })
      }));
    } catch (e) { /* storage unavailable: workspace still works in-memory */ }
  }
  function clearState() {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }
  function restoreState() {
    var saved = null;
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) saved = V3.deserializeState(raw);
    } catch (e) { saved = null; }
    if (!saved) return;
    if (saved.role && V3.ROLES[saved.role]) role = saved.role;
    if (saved.lang === "hi" || saved.lang === "en") lang = saved.lang;
    if (saved.settlementInputs && typeof saved.settlementInputs === "object") {
      Object.keys(Mesh.defaultSettlementInputs()).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(saved.settlementInputs, key)) {
          twin.settlementInputs[key] = saved.settlementInputs[key];
        }
      });
    }
    if (Array.isArray(saved.completedTasks)) {
      saved.completedTasks.forEach(function (id) {
        var task = twin.tasks.filter(function (t) { return t.id === id; })[0];
        if (task) task.status = "done"; /* silent restore: no new audit events */
      });
    }
  }

  function defaultSelectedFact() {
    var links = Mesh.factLinks(twin).filter(function (l) { return l.relation === "contradicts"; });
    var fact = links.length ? factById(links[0].to) : twin.facts[0];
    selectedFactId = fact ? fact.id : null;
    selectedDocId = fact ? fact.sourceDocId : twin.docs[0].id;
  }

  /* ---------------- command centre / roles / portfolio ---------------- */
  function slaRiskLabel() {
    var order = { breached: 3, "at-risk": 2, "on-track": 1, done: 0 };
    var completed = {};
    twin.tasks.forEach(function (t) { if (t.slaMilestone && t.status === "done") completed[t.slaMilestone] = true; });
    var worst = Config.deriveSla(config, simHours, completed).reduce(function (acc, m) {
      return order[m.status] > order[acc] ? m.status : acc;
    }, "done");
    return { breached: "Breached", "at-risk": "At risk", "on-track": "On track", done: "Complete" }[worst];
  }

  function renderCommand() {
    var readiness = readinessDerived().readiness;
    var settlement = settlementDerived();
    el("readinessValue").textContent = readiness + "%";
    el("readinessBar").style.width = readiness + "%";
    el("blockerValue").textContent = String(settlement.blockers.length);
    el("slaRiskValue").textContent = slaRiskLabel();
    el("settlementValue").textContent = settlement.rangeLabel;
    el("factValue").textContent = String(twin.facts.length);

    var online = Mesh.PARTIES.filter(function (p) { return twin.nodes[p.id].online; }).length;
    var queued = queuedTotal();
    el("syncStatus").textContent = online === Mesh.PARTIES.length
      ? (queued ? "All online · " + queued + " queued" : "All parties online")
      : online + " of " + Mesh.PARTIES.length + " online" + (queued ? " · " + queued + " queued" : "");
    el("packetLayer").style.opacity = online === 0 ? "0.15" : String(0.35 + 0.65 * (online / Mesh.PARTIES.length));

    Array.prototype.forEach.call(document.querySelectorAll("[data-party-node]"), function (node) {
      var id = node.getAttribute("data-party-node");
      var isOnline = twin.nodes[id] && twin.nodes[id].online;
      var count = twin.queues[id] ? twin.queues[id].length : 0;
      node.classList.toggle("offline", !isOnline);
      var state = node.querySelector(".node-state");
      if (state) state.textContent = (isOnline ? "connected" : "queuing") + (count ? " · " + count + " queued" : "");
    });
  }

  function renderRole() {
    el("roleSwitch").innerHTML = Object.keys(V3.ROLES).map(function (id) {
      var r = V3.ROLES[id];
      return '<button type="button" role="tab" data-role="' + esc(id) + '" aria-selected="' +
        (id === role) + '" class="' + (id === role ? "active" : "") + '">' + esc(r.label) + "</button>";
    }).join("");
    var r = V3.rolePermissions(role);
    var actions = readinessDerived().nextActions;
    var next = actions.filter(function (a) { return a.owner === role; })[0] || actions[0];
    el("roleCard").innerHTML =
      "<strong>" + esc(partyConfig(role).label) + " view.</strong> " + esc(r.sees) +
      "<br /><strong>Next action:</strong> " + esc(next ? next.title + " — " + next.reason : r.nextAction) +
      "<ul><li>Can: " + esc(r.can.map(humanize).join(", ")) + "</li>" +
      "<li>Cannot: " + esc(r.cannot.map(humanize).join(", ")) + "</li></ul>";
  }

  function renderPortfolio() {
    var primary = {
      stage: config.claim.type, amount: ledger().garageTotal,
      slaHoursLeft: Math.max(0, config.sla.decisionHours - simHours),
      blockers: settlementDerived().blockers.length,
      party: readinessDerived().nextActions[0] ? partyName(readinessDerived().nextActions[0].owner) : partyName("insurer")
    };
    el("portfolioStrip").innerHTML = Config.portfolioTriage(dynamicState.portfolioClaims, config, primary).map(function (c) {
      return '<article class="portfolio-card' + (c.primary ? " hero-claim" : "") + '">' +
        "<small>" + esc(c.id) + (c.primary ? " · open claim" : "") + "</small>" +
        "<strong>" + esc(inr(c.amount)) + "</strong>" +
        "<span>" + esc(c.vehicle) + " · " + esc(c.stage) + "</span>" +
        "<span>Owner: " + esc(c.party) + " · " + c.blockers + " blocker(s) · SLA " + c.slaHoursLeft + "h left</span>" +
        '<span class="risk">' + esc(c.risk) + " · urgency " + c.urgency + "</span></article>";
    }).join("");
  }

  /* ---------------- sync: parties + conflict court ---------------- */
  function renderParties() {
    el("partyGrid").innerHTML = Mesh.PARTIES.map(function (p) {
      var node = twin.nodes[p.id];
      var queue = twin.queues[p.id];
      var queueHtml = queue.length
        ? queue.map(function (ev) { return "<div>" + esc(ev.summary) + "</div>"; }).join("")
        : "<div>No queued updates.</div>";
      return '<article class="party' + (node.online ? "" : " offline") + '">' +
        "<h3>" + esc(partyConfig(p.id).label) + "</h3><p>" + esc(partyConfig(p.id).organisation + " — " + partyConfig(p.id).role) + "</p>" +
        '<p class="state">' + (node.online ? "Connected" : "Queuing updates") + " · " + queue.length + " queued</p>" +
        '<div class="queue">' + queueHtml + "</div>" +
        '<div class="inline-actions">' +
        '<button type="button" class="button small" data-action="toggle-party" data-party="' + esc(p.id) +
          '" aria-pressed="' + (!node.online) + '">' + (node.online ? "Pause connection" : "Reconnect") + "</button>" +
        '<button type="button" class="button small" data-action="sync-party" data-party="' + esc(p.id) + '"' +
          (queue.length ? "" : " disabled") + ">Sync queue</button>" +
        "</div></article>";
    }).join("");
  }

  function renderConflicts() {
    var open = openConflicts().length;
    el("conflictMeta").textContent = open
      ? open + " open · human approval required"
      : (twin.conflicts.length ? "All conflicts decided · evidence preserved" : "No open conflicts");
    if (!twin.conflicts.length) {
      el("conflictView").innerHTML = "<p class=\"muted\">No sync conflicts yet. Record party updates or queue the guided updates, then sync: " +
        "differing values are preserved side by side here instead of overwriting each other.</p>";
      return;
    }
    el("conflictView").innerHTML = twin.conflicts.map(function (c) {
      var candidates = c.candidates.map(function (cand) {
        return "<li><strong>" + esc(cand.value) + "</strong> — " + esc(cand.source) +
          " (authority " + cand.authority + "/5)</li>";
      }).join("");
      var actions = c.status === "open"
        ? '<div class="conflict-actions">' +
          '<button type="button" class="button small primary" data-action="approve-conflict" data-conflict="' + esc(c.id) + '">Approve proposal</button>' +
          '<button type="button" class="button small" data-action="reject-conflict" data-conflict="' + esc(c.id) + '">Reject proposal</button></div>'
        : '<p class="small-note">Decided by a human. Every candidate value above remains on record.</p>';
      return '<article class="conflict"><h3>' + esc(c.title) + ' <span class="pill ' + esc(c.status) + '">' +
        esc(c.status) + "</span></h3><ul>" + candidates + "</ul>" +
        '<p class="proposal"><strong>Arbiter proposal:</strong> ' + esc(c.proposal.value) + "<br />" +
        esc(c.proposal.rationale) + "</p>" + actions + "</article>";
    }).join("");
  }

  /* ---------------- agents + event stream ---------------- */
  function renderAgents() {
    el("agentGrid").innerHTML = Mesh.AGENTS.map(function (a) {
      var st = twin.agentState[a.id];
      var pct = Math.min(100, Math.round((st.tokensUsed / (a.budgetTokens * 4)) * 100));
      return '<article class="agent' + (lastWoken[a.id] ? " woke" : "") + '">' +
        "<h3>" + esc(a.name) + "</h3><p>" + esc(a.job) + "</p>" +
        "<p>Subscribes: " + a.subscribes.map(function (s) { return "<code>" + esc(s) + "</code>"; }).join(" ") + "</p>" +
        "<p>Reads: " + esc(a.reads.join(", ")) + "<br />Writes: " + esc(a.writes.join(", ")) + "</p>" +
        "<p>" + (lastWoken[a.id] ? "<strong>Woke on latest event.</strong> " : "") +
        "Runs: " + st.runs + " · tokens used: " + st.tokensUsed + " / " + a.budgetTokens + " per wake" +
        (st.lastWake ? " · last wake: " + esc(st.lastWake) : "") + "</p>" +
        '<div class="budget" aria-hidden="true"><i style="width:' + pct + '%"></i></div></article>';
    }).join("");

    el("streamMeta").textContent = Mesh.AGENTS.length + " agents · " + twin.stream.length + " events";
    el("streamView").innerHTML = twin.stream.slice().reverse().slice(0, 40).map(function (s) {
      var blocked = s.agentId === "verifier" && s.event === "conclusion.blocked";
      return '<div class="stream-item' + (blocked ? " blocked" : "") + '"><b>' + esc(s.agent) +
        "</b> · <code>" + esc(s.event) + "</code> — " + esc(s.why) +
        "<span>Reads: " + esc(s.reads.join(", ")) + " · writes: " + esc(s.writes.join(", ")) +
        " · confidence " + Math.round(s.confidence * 100) + "% · " + s.tokensUsed + "/" + s.budgetTokens + " tokens</span></div>";
    }).join("");
  }

  /* ---------------- evidence graph / provenance / issues / fraud ---------------- */
  function graphPositions() {
    var pos = {};
    twin.facts.forEach(function (f, i) {
      pos[f.id] = { x: 86 + (i % 5) * 148, y: 70 + Math.floor(i / 5) * 118 };
    });
    return pos;
  }

  function renderGraph() {
    var pos = graphPositions();
    var links = Mesh.factLinks(twin);
    var conflictIds = {};
    links.forEach(function (l) {
      if (l.relation === "contradicts") { conflictIds[l.from] = true; conflictIds[l.to] = true; }
    });
    var edges = links.map(function (l) {
      var a = pos[l.from], b = pos[l.to];
      return '<line class="graph-edge ' + esc(l.relation) + '" x1="' + a.x + '" y1="' + a.y +
        '" x2="' + b.x + '" y2="' + b.y + '"><title>' + esc(l.key) + ": " + esc(l.relation) + "</title></line>";
    }).join("");
    var nodes = twin.facts.map(function (f) {
      var p = pos[f.id];
      var cls = "graph-node" + (conflictIds[f.id] ? " conflict" : "") +
        (f.id === selectedFactId ? " selected" : "");
      var label = f.label + ": " + f.value + ", from " + f.sourceDocTitle +
        ", confidence " + Math.round(f.confidence * 100) + " percent";
      return '<g class="' + cls + '" data-fact="' + esc(f.id) + '" tabindex="0" role="button" aria-label="' +
        esc(label) + '" aria-pressed="' + (f.id === selectedFactId) + '" transform="translate(' + p.x + " " + p.y + ')">' +
        "<title>" + esc(label) + '</title><circle r="43"></circle>' +
        '<text class="graph-label" y="-8">' + esc(trunc(f.label, 15)) + "</text>" +
        '<text class="graph-value" y="9">' + esc(trunc(f.value, 15)) + "</text>" +
        '<text class="graph-id" y="25">' + esc(f.id) + "</text></g>";
    }).join("");
    el("evidenceGraph").innerHTML = edges + nodes;
  }

  function renderFactDetail() {
    var fact = factById(selectedFactId);
    el("factMeta").textContent = fact ? fact.id + " · " + Math.round(fact.confidence * 100) + "% confidence" : "";
    if (!fact) {
      el("factDetail").innerHTML = '<p class="muted">Select a fact node in the evidence graph.</p>';
    } else {
      var related = Mesh.factLinks(twin).filter(function (l) {
        return l.from === fact.id || l.to === fact.id;
      }).map(function (l) {
        var other = factById(l.from === fact.id ? l.to : l.from);
        return "<li>" + esc(l.relation) + " " + esc(other ? other.id + " (" + other.value + ")" : "") + "</li>";
      }).join("");
      el("factDetail").innerHTML = '<div class="fact-detail"><h3>' + esc(fact.label) + ": " + esc(fact.value) + "</h3>" +
        "<p>Extracted by <strong>" + esc(fact.agent) + "</strong> from " + esc(fact.sourceDocTitle) +
        " · confidence " + Math.round(fact.confidence * 100) + "%</p>" +
        "<blockquote>" + esc(fact.sourceLine) + "</blockquote>" +
        (related ? "<p>Graph links:</p><ul>" + related + "</ul>" : "<p>No same-field links for this fact.</p>") +
        "</div>";
    }

    el("issuesView").innerHTML = twin.issues.map(function (issue) {
      var evidence = (issue.evidence || []).map(function (e) {
        return "<li><strong>" + esc(e.value) + "</strong> — " + esc(e.source) + ": " + esc(e.line) + "</li>";
      }).join("");
      return '<article class="issue"><span class="sev ' + esc(issue.severity) + '">' + esc(issue.severity) +
        "</span><h4>" + esc(issue.title) + "</h4><p>" + esc(issue.detail) + "</p>" +
        (evidence ? "<ul>" + evidence + "</ul>" : "") + "</article>";
    }).join("");

    var fraud = Mesh.fraudSignals(twin);
    el("fraudView").innerHTML =
      '<div class="fraud-score"><strong>' + fraud.score + '</strong><div class="fraud-bar" aria-hidden="true">' +
      '<i style="width:' + fraud.score + '%"></i></div></div>' +
      "<p>Band: <strong>" + esc(fraud.band) + "</strong>. " + esc(fraud.disclaimer) + "</p>" +
      fraud.signals.map(function (s) {
        return '<div class="signal"><b>' + esc(s.name) + " (+" + s.weight + ")</b><br />" + esc(s.detail) + "</div>";
      }).join("");
  }

  /* ---------------- completeness + WhatsApp draft ---------------- */
  function draftItem() {
    var data = checklist();
    return data.blockers.filter(function (b) { return b.status === "missing"; })[0] ||
      data.blockers[0] || null;
  }
  function currentDraft() {
    var item = draftItem();
    if (!item) {
      return lang === "hi"
        ? "Namaste, claim " + config.claim.id + " ke sabhi required documents mil gaye hain. (Draft — not sent)"
        : "Hello, all required documents for claim " + config.claim.id + " have been received. (Draft — not sent)";
    }
    return V3.whatsappDraft(item, lang, config.claim.id);
  }

  function renderCompleteness() {
    var data = checklist();
    el("langEnBtn").classList.toggle("active", lang === "en");
    el("langHiBtn").classList.toggle("active", lang === "hi");
    el("langEnBtn").setAttribute("aria-pressed", String(lang === "en"));
    el("langHiBtn").setAttribute("aria-pressed", String(lang === "hi"));
    el("completenessView").innerHTML =
      '<p class="muted">Required-document completeness: <strong>' + data.percent + "%</strong> · " +
      data.blockers.length + " item(s) still blocking someone. Change a status to recalculate.</p>" +
      data.items.map(function (item) {
        return '<div class="complete-row"><strong>' + esc(item.label) + "</strong>" +
          "<span>Owner: " + esc(partyName(item.owner)) + "</span>" +
          '<label class="status-control"><span class="sr-only">Status for ' + esc(item.label) + '</span>' +
          '<select data-doc-status="' + esc(item.id) + '">' +
          ["received","missing","pending","verify","conflict"].map(function (st) {
            return '<option value="' + st + '"' + (st === item.status ? " selected" : "") + ">" + st + "</option>";
          }).join("") + "</select></label>" +
          "<span>" + (item.blocks.length
            ? "Blocks: " + esc(item.blocks.map(partyName).join(", "))
            : "Blocks nobody") +
          (item.detail ? "<br />" + esc(item.detail) : "") + "</span></div>";
      }).join("");
    el("whatsappDraft").textContent = currentDraft();
  }

  /* ---------------- item-wise ledger ---------------- */
  function renderLedger() {
    var approved = !!twin.settlementInputs.supplementaryApproved;
    el("supplementaryToggle").checked = approved;
    var data = ledger();
    el("ledgerTitle").textContent = money(data.approvedTotal) + " approved of " + money(data.garageTotal) + " estimated.";
    el("ledgerView").innerHTML = data.lines.map(function (line) {
      return '<div class="ledger-row"><div><strong>' + esc(line.part) + "</strong>" +
        "<span>" + esc(line.reason) + "</span><span>Clause: " + esc(line.clause) + "</span></div>" +
        '<div><span>Garage</span><span class="money">' + esc(money(line.garage)) + "</span></div>" +
        '<div><span>Approved</span><span class="money">' + esc(money(line.approved)) + "</span></div>" +
        '<div><span class="ledger-status ' + esc(line.status) + '">' + esc(line.status) + "</span>" +
        "<span>Difference " + esc(money(line.garage - line.approved)) + "</span></div></div>";
    }).join("");
    el("ledgerTotal").textContent = data.explanation + " " + data.approvalRoute + "." +
      (data.reconciles ? " Totals reconcile." : " Warning: totals do not reconcile.");
  }

  /* ---------------- operations: SLA / tasks / settlement ---------------- */
  function renderSla() {
    twin.simNowMs = simNowMs();
    el("simTimeSlider").value = String(simHours);
    el("simTimeOut").textContent = simHours + "h since intimation";
    var completedMilestones = {};
    twin.tasks.forEach(function (t) { if (t.slaMilestone && t.status === "done") completedMilestones[t.slaMilestone] = true; });
    el("slaView").innerHTML = Config.deriveSla(config, simHours, completedMilestones).map(function (m) {
      var remaining = m.remainingHours >= 0
        ? m.remainingHours + "h remaining"
        : Math.abs(m.remainingHours) + "h past due";
      return '<div class="sla-item"><strong><span>' + esc(m.label) + '</span>' +
        '<span class="sla-status ' + esc(m.status) + '">' + esc(humanize(m.status)) + "</span></strong>" +
        "<span>Owner: " + esc(partyName(m.owner)) + " · due at " + m.dueHours + "h · " + remaining +
        " · target status: " + esc(m.penaltyRisk) + "</span></div>";
    }).join("");
    el("slaNote").textContent = "Targets and warning window come from Workspace configuration. Confirm regulatory timelines separately before operational use.";
  }

  function renderTasks() {
    var done = twin.tasks.filter(function (t) { return t.status === "done"; }).length;
    el("tasksMeta").textContent = done + " of " + twin.tasks.length + " done";
    el("taskView").innerHTML = twin.tasks.map(function (task) {
      var state = Mesh.taskState(twin, task);
      var deps = task.dependsOn.length
        ? task.dependsOn.map(function (id) {
            var dep = twin.tasks.filter(function (t) { return t.id === id; })[0];
            return dep ? dep.title : id;
          }).join("; ")
        : "none";
      var button = state === "done"
        ? '<button type="button" class="button small" disabled>Done</button>'
        : '<button type="button" class="button small" data-action="complete-task" data-task="' + esc(task.id) + '"' +
          (state === "blocked" ? " disabled" : "") + ">" +
          (state === "blocked" ? "Blocked by dependencies" : "Mark complete") + "</button>";
      return '<article class="task ' + esc(state) + '"><span class="owner">' + esc(partyName(task.owner)) +
        " · " + esc(task.priority) + " · " + esc(state) + (task.humanGate ? " · human gate" : "") + "</span>" +
        "<h3>" + esc(task.title) + "</h3><p>Depends on: " + esc(deps) + "</p>" +
        '<p class="draft">' + esc(task.draft
          .replace(/CLM-2026-5519/g, config.claim.id)
          .replace(/SafeRoad claims/g, config.organisationName)
          .replace(/Shree Auto Works, Wakad/g, partyConfig("garage").organisation)) + "</p>" + button + "</article>";
    }).join("");
  }

  var SETTLEMENT_TOGGLES = [
    { key: "correctedRegistration", label: "FIR registration corrected" },
    { key: "correctedDate", label: "Accident date reconciled" },
    { key: "documentsReceived", label: "Licence / RC / cheque received" },
    { key: "surveyorApproved", label: "Surveyor approved" },
    { key: "supplementaryApproved", label: "Supplementary approved" }
  ];

  function renderSettlement() {
    var inp = twin.settlementInputs;
    inp.estimate = ledger().garageTotal;
    var s = settlementDerived();
    var cap = inp.surveyorApprovedCap != null ? inr(inp.surveyorApprovedCap) : "not set";
    el("settlementView").innerHTML =
      '<div class="settle-range">' + esc(s.rangeLabel) + "</div>" +
      "<p>Approved-ledger base " + esc(inr(s.gross)) + " (garage estimate " + esc(inr(inp.estimate)) +
      (inp.supplementary ? " + supplementary " + esc(inr(inp.supplementary)) +
        (inp.supplementaryApproved ? ", approved" : ", not yet approved") : "") + ")" +
      "<br />Depreciation " + esc(inr(s.depreciation)) + " · deductible " + esc(inr(s.deductible)) +
      " · salvage " + esc(inr(s.salvage)) + "<br />Net before cap " + esc(inr(s.netBeforeCap)) +
      " · surveyor cap " + esc(cap) + " · workspace readiness " + readinessDerived().readiness + "%</p>" +
      '<div class="guardrail' + (s.dischargeVoucherAllowed ? " clear" : "") + '">' + esc(s.guardrail) +
      "<br />Next step: " + esc(s.nextStep) + "</div>" +
      '<p class="small-note">' + esc(s.disclaimer) + "</p>";

    el("settlementToggles").innerHTML = SETTLEMENT_TOGGLES.map(function (t) {
      return '<label class="toggle"><input type="checkbox" data-settle="' + esc(t.key) + '"' +
        (inp[t.key] ? " checked" : "") + " /> " + esc(t.label) + "</label>";
    }).join("");

    el("depSlider").value = String(inp.depreciationPct);
    el("depOut").textContent = inp.depreciationPct + "%";
    el("dedSlider").value = String(inp.deductible);
    el("dedOut").textContent = inr(inp.deductible);
    el("salSlider").value = String(inp.salvage);
    el("salOut").textContent = inr(inp.salvage);
  }

  /* ---------------- Irys blackboard / custody / intake ---------------- */
  function renderBlackboard() {
    var artefact = V3.exportBlackboard(twin);
    var bb = artefact.blackboard;
    el("blackboardMeta").textContent = bb.id + " · local compatible artefact";
    el("blackboardSummary").innerHTML =
      '<div class="blackboard-summary">' +
      "<div><strong>" + bb.entries.length + "</strong><span>typed entries with provenance</span></div>" +
      "<div><strong>" + bb.signals.length + "</strong><span>open signals</span></div>" +
      "<div><strong>" + bb.documents.length + "</strong><span>source documents</span></div>" +
      "<div><strong>" + openConflicts().length + "</strong><span>open sync conflicts</span></div></div>" +
      "<p><strong>Synthesis:</strong> " + esc(bb.synthesis.headline) + " " + esc(bb.task) + "</p>" +
      "<p><strong>Convergence:</strong> " + (bb.convergence.ready ? "ready" : "not ready") +
      (bb.convergence.blockers.length ? " — blockers: " + esc(bb.convergence.blockers.join("; ")) : "") +
      " · provenance coverage " + Math.round(bb.convergence.provenanceCoverage * 100) + "%</p>" +
      '<p class="small-note">' + esc(artefact.honesty) + " " + esc(artefact.continuation) + "</p>";
    el("toolMap").innerHTML = Object.keys(artefact.toolMap).map(function (key) {
      return "<span><b>" + esc(key) + "</b> → <code>" + esc(artefact.toolMap[key]) + "</code></span>";
    }).join("");
  }

  function renderCustody() {
    var auth = V3.authenticitySignals(twin);
    el("custodyView").innerHTML = auth.documents.map(function (doc) {
      return '<article class="custody"><h3>' + esc(doc.title) + "</h3>" +
        "<p>Source: " + esc(partyName(doc.sourceParty)) + " · " + esc(doc.receivedAt) +
        " · version " + doc.version + "</p>" +
        "<p>Hash: <code>" + esc(doc.hash) + "</code><br />Metadata: " + esc(doc.metadata) +
        "<br />Duplicate signal: " + esc(doc.duplicateSignal) +
        "<br />AI-edit risk signal: " + esc(doc.aiEditRisk) + "</p>" +
        (doc.flags.length ? "<p>Flags: " + esc(doc.flags.join(", ")) + "</p>" : "") +
        "<ul>" + doc.history.map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") + "</ul></article>";
    }).join("");
  }

  function renderIntake() {
    if (!intakeResult) {
      el("intakeView").innerHTML = '<p class="muted">Candidate facts will appear here with line-level provenance. ' +
        "Nothing enters the twin until a human confirms it.</p>";
      return;
    }
    var rows = intakeResult.candidates.length
      ? intakeResult.candidates.map(function (c, i) {
          return '<div class="candidate"><strong>' + esc(humanize(c.field)) + ": " + esc(c.value) + "</strong>" +
            "<span>Line " + c.lineNumber + ": " + esc(c.line) + " · confidence " +
            Math.round(c.confidence * 100) + "% · " + esc(c.confirmed ? "confirmed by human" : c.status) + "</span>" +
            '<button type="button" class="button small" data-action="confirm-intake" data-index="' + i + '"' +
            (c.confirmed ? " disabled" : "") + ">" + (c.confirmed ? "Confirmed" : "Confirm into twin") + "</button></div>";
        }).join("")
      : '<p class="muted">No candidate facts found in that text.</p>';
    el("intakeView").innerHTML = '<p class="small-note">' + esc(intakeResult.label) + "</p>" + rows;
  }

  /* ---------------- audit / evaluation / business / docs / Q&A ---------------- */
  function renderAudit() {
    var max = twin.audit.length;
    replaySeq = Math.max(1, Math.min(replaySeq || max, max));
    var slider = el("replaySlider");
    slider.max = String(max);
    slider.value = String(replaySeq);
    el("replayOut").textContent = replaySeq + " of " + max;

    var replay = Mesh.replayTo(twin, replaySeq);
    var snap = replay.snapshot || {};
    el("replayView").innerHTML =
      "<strong>Replay to event " + replay.uptoSeq + "</strong> · " + replay.eventsApplied + " events applied · chain " +
      (replay.chain.ok ? "verified" : "BROKEN at seq " + replay.chain.atSeq) +
      "<br />Snapshot: readiness " + (snap.readiness == null ? "—" : snap.readiness + "%") +
      " · open conflicts " + (snap.openConflicts == null ? "—" : snap.openConflicts) +
      " · queued " + (snap.queued == null ? "—" : snap.queued) +
      " · tasks " + (snap.tasksDone == null ? "—" : snap.tasksDone + "/" + snap.tasksTotal) +
      (replay.lastEvent
        ? "<br />Last event: <code>" + esc(replay.lastEvent.type) + "</code> by " +
          esc(replay.lastEvent.actor) + " — " + esc(replay.lastEvent.summary)
        : "");

    el("auditView").innerHTML = twin.audit.slice().reverse().map(function (e) {
      return '<div class="audit-item"><strong>#' + e.seq + " " + esc(e.type) + "</strong> · " + esc(e.actor) +
        "<br />" + esc(e.summary) +
        "<code>hash " + esc(e.hash) + " · prev " + esc(e.prevHash) + "</code></div>";
    }).join("");

    var pack = V3.escalationPack(twin);
    el("chronologyView").textContent =
      pack.claimId + " — " + pack.generatedFor + "\n" + pack.disclaimer + "\n\nPending:\n" +
      (pack.pending.length ? pack.pending.map(function (p) { return "- " + p; }).join("\n") : "- none") +
      "\n\nChronology:\n" +
      pack.events.map(function (e) {
        return "#" + e.seq + " [" + e.type + "] " + e.actor + ": " + e.summary + " (hash " + e.hash + ")";
      }).join("\n") +
      "\n\nAudit head: " + (pack.auditHead || "none");
  }

  function renderEval() {
    if (!evalResult) {
      el("evalView").innerHTML = '<p class="muted">Run evaluation cases, stress checks, convergence verification and read-once context measurement.</p>';
      return;
    }
    var m = evalResult.mesh, adv = evalResult.adversarial, hero = evalResult.hero;
    function box(value, label) {
      return '<div class="eval-box"><strong>' + esc(value) + "</strong><span>" + esc(label) + "</span></div>";
    }
    el("evalView").innerHTML =
      '<div class="eval-grid">' +
      box(m.precision, "Evaluation precision (" + m.cases + " cases, TP " + m.truePositives + ", FP " + m.falsePositives + ")") +
      box(m.recall, "Evaluation recall (FN " + m.falseNegatives + ")") +
      box(adv.precision.toFixed(3) + " / " + adv.recall.toFixed(3),
        "Stress-case precision / recall (TP " + adv.tp + ", FP " + adv.fp + ", FN " + adv.fn + ", TN " + adv.tn + ")") +
      box(m.convergence.converged ? "Converged" : "Diverged",
        "Sync convergence across " + m.convergence.replicas + " merge orders · hash " + m.convergence.canonicalHash) +
      box(Math.round(m.provenanceCoverage * 100) + "%", "Provenance coverage of blackboard facts") +
      box(m.tokenReductionPercent + "%",
        "Read-once context reduction (measured: " + m.blackboardTokens + " vs " + m.baselineTokens + " tokens)") +
      box(hero.merged + " merged", "Workflow queued events merged, " + hero.conflictsQueued + " conflict(s) queued") +
      box(hero.ok ? "Workflow check passed" : "Workflow check needs attention",
        "Conflict approved: " + hero.conflictApproved + " · evidence preserved: " + hero.evidencePreserved +
        " · ledger reconciles: " + hero.ledgerReconciles + " · audit verified: " + hero.auditVerified) +
      box(inr(hero.settlementRange[0]) + " – " + inr(hero.settlementRange[1]),
        "Workflow settlement range · readiness " + hero.readinessBefore + "% → " + hero.readinessAfter + "%") +
      "</div>" +
      '<p class="small-note">' + esc(m.method) + "</p>" +
      '<p class="small-note">' + esc(adv.label) + "</p>" +
      "<p>Stress cases: " + adv.cases.map(function (c) {
        return esc(c.id + " " + c.kind + " (expected " + c.expected + ", detected " + c.detected + ")");
      }).join("; ") + "</p>";
  }

  function renderBusiness() {
    var b = V3.BUSINESS_V3;
    el("businessWedge").textContent = b.wedge + " " + Mesh.BUSINESS.whyNotWrapper;
    function card(title, body) {
      return '<article class="business-card"><h3>' + esc(title) + "</h3>" + body + "</article>";
    }
    function list(items) {
      return "<ul>" + items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>";
    }
    el("businessView").innerHTML =
      card("Buyer", "<p>" + esc(b.buyer) + "</p><p>" + esc(Mesh.BUSINESS.buyer) + "</p>") +
      card("Workflow", "<p>" + esc(Mesh.BUSINESS.workflow) + "</p>") +
      card("ROI levers", list(b.roi.concat(Mesh.BUSINESS.roiLevers))) +
      card("Pricing hypothesis", "<p>" + esc(b.pricing) + "</p><p>" + esc(Mesh.BUSINESS.pricingHypothesis) + "</p>") +
      card("Validation plan", list(b.validation)) +
      card("Go to market", list(b.gtm)) +
      card("Integrations", list(Mesh.BUSINESS.integrations)) +
      card("Risks", list(b.risks.concat(Mesh.BUSINESS.risks)));
  }

  function renderDocs() {
    var covered = twin.facts.filter(function (f) {
      return f.sourceDocTitle && f.sourceLine && f.agent && f.confidence > 0;
    }).length;
    el("evidenceMeta").textContent = twin.docs.length + " documents · " + twin.facts.length +
      " facts · provenance on " + covered + "/" + twin.facts.length + " facts. Highlighted lines fed the blackboard.";
    el("docList").innerHTML = twin.docs.map(function (d) {
      return '<button type="button" role="tab" class="doc-tab' + (d.id === selectedDocId ? " active" : "") +
        '" data-doc="' + esc(d.id) + '" aria-selected="' + (d.id === selectedDocId) + '">' +
        esc(d.type) + "</button>";
    }).join("");
    var doc = twin.docs.filter(function (d) { return d.id === selectedDocId; })[0] || twin.docs[0];
    var sourceLines = {};
    twin.facts.forEach(function (f) {
      if (f.sourceDocId === doc.id) sourceLines[f.sourceLine] = true;
    });
    el("docView").innerHTML = '<div class="doc-title">' + esc(doc.title) + "</div>" +
      doc.lines.map(function (line) {
        return sourceLines[line] ? "<mark>" + esc(line) + "</mark>" : esc(line);
      }).join("\n");
  }

  var QA_PRESETS = [
    "Why is this claim stuck?",
    "What is the vehicle number?",
    "How much is the estimate?",
    "What documents are missing?",
    "Any contradictions?",
    "Is the policy valid?",
    "What is the supplementary status?",
    "What is the settlement range?"
  ];

  function renderQa() {
    el("qaPresets").innerHTML = QA_PRESETS.map(function (q) {
      return '<button type="button" class="qa-preset" data-question="' + esc(q) + '">' + esc(q) + "</button>";
    }).join("");
    el("qaLog").innerHTML = qaItems.map(function (item) {
      var citations = item.citations.length
        ? '<ul class="citations">' + item.citations.map(function (c) {
            return "<li>" + esc(c.factId) + " · " + esc(c.value) + " — " + esc(c.source) + ": " +
              esc(c.line) + " (" + Math.round(c.confidence * 100) + "%)</li>";
          }).join("") + "</ul>"
        : '<p class="small-note">No fact citations for this answer.</p>';
      return '<article class="qa-item"><p class="q">' + esc(item.question) + '</p><p class="a">' +
        esc(item.answer) + "</p>" + citations + "</article>";
    }).join("");
  }

  /* ---------------- workspace configuration + dynamic records ---------------- */
  function documentsToText() {
    return config.documents.map(function (d) {
      return [d.id, d.label, d.owner, d.blocks.join(",")].join(" | ");
    }).join("\n");
  }
  function documentsFromText(textValue) {
    return String(textValue || "").split(/\n+/).map(function (line) { return line.trim(); })
      .filter(Boolean).map(function (line) {
        var parts = line.split("|").map(function (x) { return x.trim(); });
        return {
          id: parts[0], label: parts[1] || parts[0], owner: parts[2] || "customer",
          required: true,
          blocks: (parts[3] || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean)
        };
      });
  }
  function renderConfigForm() {
    el("cfgWorkspaceName").value = config.workspaceName;
    el("cfgOrganisationName").value = config.organisationName;
    el("cfgCurrency").value = config.currency;
    el("cfgLocale").value = config.locale;
    el("cfgClaimId").value = config.claim.id;
    el("cfgClaimType").value = config.claim.type;
    el("cfgVehicle").value = config.claim.vehicle;
    el("cfgLanguage").value = config.notifications.language;
    el("cfgParties").innerHTML = config.parties.map(function (party) {
      return '<div class="party-config"><strong>' + esc(party.id) + "</strong>" +
        '<label>Label<input data-party-field="label" data-party-id="' + esc(party.id) + '" value="' + esc(party.label) + '" /></label>' +
        '<label>Organisation<input data-party-field="organisation" data-party-id="' + esc(party.id) + '" value="' + esc(party.organisation) + '" /></label>' +
        '<label>Responsibility<input data-party-field="role" data-party-id="' + esc(party.id) + '" value="' + esc(party.role) + '" /></label></div>';
    }).join("");
    el("cfgSlaAllotment").value = config.sla.surveyorAllotmentHours;
    el("cfgSlaSurvey").value = config.sla.surveyReportHours;
    el("cfgSlaDecision").value = config.sla.decisionHours;
    el("cfgSlaPayment").value = config.sla.paymentHours;
    el("cfgSlaWarning").value = config.sla.atRiskWindowPercent;
    el("cfgAutoApprove").value = config.approvals.autoApproveBelow;
    el("cfgManagerApproval").value = config.approvals.managerApprovalAbove;
    el("cfgConfidence").value = config.approvals.evidenceConfidenceThreshold;
    el("cfgDepreciation").value = config.settlement.depreciationPercent;
    el("cfgExcess").value = config.settlement.excess;
    el("cfgSalvage").value = config.settlement.salvage;
    el("cfgRangeLow").value = config.settlement.rangeLowFactor;
    el("cfgConflictPolicy").value = config.sync.conflictPolicy;
    el("cfgDocuments").value = documentsToText();
  }
  function readConfigForm() {
    var parties = config.parties.map(function (party) {
      var copy = { id: party.id, label: party.label, organisation: party.organisation, role: party.role };
      Array.prototype.forEach.call(document.querySelectorAll('[data-party-id="' + party.id + '"]'), function (input) {
        copy[input.getAttribute("data-party-field")] = input.value;
      });
      return copy;
    });
    return Config.normalizeConfig({
      workspaceName: el("cfgWorkspaceName").value,
      organisationName: el("cfgOrganisationName").value,
      currency: el("cfgCurrency").value,
      locale: el("cfgLocale").value,
      claim: { id: el("cfgClaimId").value, type: el("cfgClaimType").value, vehicle: el("cfgVehicle").value },
      parties: parties,
      sla: {
        surveyorAllotmentHours: el("cfgSlaAllotment").value,
        surveyReportHours: el("cfgSlaSurvey").value,
        decisionHours: el("cfgSlaDecision").value,
        paymentHours: el("cfgSlaPayment").value,
        atRiskWindowPercent: el("cfgSlaWarning").value,
        minimumAtRiskHours: config.sla.minimumAtRiskHours
      },
      approvals: {
        autoApproveBelow: el("cfgAutoApprove").value,
        managerApprovalAbove: el("cfgManagerApproval").value,
        evidenceConfidenceThreshold: el("cfgConfidence").value,
        requireHumanConflictApproval: config.approvals.requireHumanConflictApproval
      },
      settlement: {
        depreciationPercent: el("cfgDepreciation").value,
        excess: el("cfgExcess").value,
        salvage: el("cfgSalvage").value,
        rangeLowFactor: el("cfgRangeLow").value,
        useApprovedLedgerAsBase: config.settlement.useApprovedLedgerAsBase
      },
      documents: documentsFromText(el("cfgDocuments").value),
      sync: {
        conflictPolicy: el("cfgConflictPolicy").value,
        autoMergeNonConflicting: config.sync.autoMergeNonConflicting,
        queueWhenDisconnected: config.sync.queueWhenDisconnected
      },
      notifications: { language: el("cfgLanguage").value, channel: config.notifications.channel },
      portfolio: config.portfolio,
      agents: config.agents
    });
  }
  function applyConfiguration(nextConfig, message) {
    config = Config.normalizeConfig(nextConfig);
    applyConfigToTwin();
    captureWoke(function () {
      Mesh.appendAudit(twin, "workspace.configured", "insurer",
        "Workspace configuration applied for " + config.claim.id + " (" + config.workspaceName + ").");
    });
    persistConfig();
    enqueueAgentRun("Workspace configuration changed", true);
    renderConfigForm();
    renderAll();
    el("configStatus").textContent = message || "Configuration applied and saved locally.";
  }
  function renderDynamicOptions() {
    var partyOptions = config.parties.map(function (party) {
      return '<option value="' + esc(party.id) + '">' + esc(party.label) + "</option>";
    }).join("");
    ["updateParty", "evidenceParty"].forEach(function (id) {
      var node = el(id);
      if (!node) return;
      var current = node.value;
      node.innerHTML = partyOptions;
      if (current) node.value = current;
    });
    var approval = el("approvalLine");
    if (approval) {
      var selected = approval.value;
      approval.innerHTML = dynamicState.ledgerLines.map(function (line) {
        return '<option value="' + esc(line.id) + '">' + esc(line.id + " · " + line.part + " · " + money(line.garage)) + "</option>";
      }).join("");
      if (selected) approval.value = selected;
      syncApprovalAmount();
    }
  }
  function syncApprovalAmount() {
    var line = dynamicState.ledgerLines.filter(function (l) {
      return l.id === el("approvalLine").value;
    })[0];
    if (!line) return;
    el("approvalStatus").value = line.status;
    el("approvalAmount").value = line.approved;
    el("approvalReason").value = line.reason;
    el("approvalClause").value = line.clause;
  }
  function addEvidenceToTwin(item) {
    var docId = "evidence-" + item.id.toLowerCase();
    var doc = {
      id: docId, type: "Workspace evidence", title: item.title,
      sourceParty: item.party, receivedAt: new Date(item.createdAt).toLocaleString(config.locale),
      metadata: "entered in workspace; source line retained", aiEditRisk: "verify source",
      lines: [item.sourceLine, item.field + ": " + item.value]
    };
    twin.docs.push(doc);
    var fact = {
      id: "F" + (twin.facts.length + 1), key: item.field, label: humanize(item.field),
      value: item.value, numeric: null, sourceDocId: docId, sourceDocTitle: item.title,
      sourceLine: item.sourceLine, agent: "Workspace intake", confidence: item.confidence
    };
    twin.facts.push(fact);
    twin.board = Claim.buildBlackboard(twin.facts);
    twin.issues = Claim.detectIssues(twin.board, twin.docs);
    selectedFactId = fact.id;
    selectedDocId = docId;
    return fact;
  }
  function setSupplementaryApproved(approved) {
    twin.settlementInputs.supplementaryApproved = !!approved;
    if (approved) {
      var result = Config.decideApproval(dynamicState, {
        lineId: "L5", status: "approved",
        reason: "Supplementary inspection supplied impact evidence.",
        clause: "Own Damage — accidental external means"
      });
      if (result.ok) dynamicState = result.state;
      if (!supplementaryInLedger()) {
        dynamicState = Config.addEstimateLine(dynamicState, {
          part: "Inner panel — supplementary", garage: twin.settlementInputs.supplementary || 18500,
          status: "approved", approved: twin.settlementInputs.supplementary || 18500,
          reason: "Supplementary estimate approved after conflict review.",
          clause: "Own Damage — accidental external means"
        }).state;
        // Keep the guided supplementary line addressable as L7.
        dynamicState.ledgerLines[dynamicState.ledgerLines.length - 1].id = "L7";
      }
    } else {
      dynamicState.ledgerLines = dynamicState.ledgerLines.filter(function (l) { return l.id !== "L7"; });
      var rejected = Config.decideApproval(dynamicState, {
        lineId: "L5", status: "rejected",
        reason: "Impact evidence required before approval.",
        clause: "Evidence required before approval"
      });
      if (rejected.ok) dynamicState = rejected.state;
    }
    twin.dynamicState = dynamicState;
    persistDynamic();
  }

  function agentContext() {
    var settlement = settlementDerived();
    return {
      blockers: settlement.blockers.length,
      openConflicts: openConflicts().length,
      approvalRoute: ledger().approvalRoute,
      settlementRange: settlement.rangeLabel,
      evidenceConfidence: twin.facts.length
        ? twin.facts.reduce(function (s, f) { return s + f.confidence; }, 0) / twin.facts.length
        : 0
    };
  }
  function enqueueAgentRun(reason, runReady) {
    var queued = Config.enqueueAgentTasks(dynamicState, config, agentContext(), reason);
    dynamicState = queued.state;
    if (runReady) {
      dynamicState = Config.runReadyAgentTasks(dynamicState, config, agentContext()).state;
    }
    twin.dynamicState = dynamicState;
    persistDynamic();
    return queued.tasks;
  }
  function renderAgentOps() {
    var ops = Config.deriveAgentOps(dynamicState, config);
    el("agentRegistry").innerHTML = '<div class="agent-registry">' + ops.agents.map(function (agent) {
      return '<article class="agent-card"><span class="status-pill">' + esc(humanize(agent.status)) + "</span>" +
        "<h4>" + esc(agent.label) + "</h4><p>" + esc(agent.role) + "</p>" +
        "<p>Inputs: <code>" + esc(agent.inputs.join(", ")) + "</code><br />Outputs: <code>" +
        esc(agent.outputs.join(", ")) + "</code><br />Tools: <code>" + esc(agent.tools.join(", ")) +
        "</code><br />Blackboard: <code>" + esc(agent.blackboardKeys.join(", ")) + "</code></p>" +
        '<div class="agent-controls">' +
        '<label>Confidence threshold<input type="number" min="0" max="1" step="0.01" value="' +
          agent.confidenceThreshold + '" data-agent-field="confidenceThreshold" data-agent-id="' + esc(agent.id) + '" /></label>' +
        '<label>Retry limit<input type="number" min="0" max="10" step="1" value="' +
          agent.retryLimit + '" data-agent-field="retryLimit" data-agent-id="' + esc(agent.id) + '" /></label>' +
        '<label class="agent-check"><input type="checkbox" data-agent-field="enabled" data-agent-id="' +
          esc(agent.id) + '"' + (agent.enabled ? " checked" : "") + " /> Enabled</label>" +
        '<label class="agent-check"><input type="checkbox" data-agent-field="humanApproval" data-agent-id="' +
          esc(agent.id) + '"' + (agent.humanApproval ? " checked" : "") + " /> Human gate</label>" +
        "</div></article>";
    }).join("") + "</div>";
    el("agentQueueMeta").textContent = ops.counts.queued + " queued · " +
      ops.counts.waiting_approval + " waiting · " + ops.counts.failed + " failed · " +
      ops.counts.completed + " completed";
    el("agentQueue").innerHTML = ops.tasks.length ? ops.tasks.slice(0, 18).map(function (task) {
      var action = "";
      if (task.status === "queued") {
        action = '<button type="button" class="button small" data-agent-action="run" data-task-id="' + esc(task.id) + '">Run</button>';
      } else if (task.status === "waiting_approval") {
        action = '<button type="button" class="button small primary" data-agent-action="approve" data-task-id="' + esc(task.id) + '">Approve gate</button>';
      } else if (task.status === "failed") {
        action = '<button type="button" class="button small" data-agent-action="retry" data-task-id="' + esc(task.id) + '">Retry</button>';
      }
      return '<div class="agent-task"><span class="status-pill">' + esc(humanize(task.status)) + "</span> " +
        "<strong>" + esc(task.title) + "</strong><p>" + esc(task.agentId) + " · attempts " + task.attempts +
        "/" + (task.retryLimit + 1) + " · confidence " + Math.round(task.confidence * 100) +
        "% / threshold " + Math.round(task.confidenceThreshold * 100) + "%" +
        (task.humanApproval ? " · human gate" : "") + "<br />" + esc(task.output) +
        "<br />Updated " + esc(new Date(task.updatedAt).toLocaleString(config.locale)) + "</p>" +
        (action ? '<div class="inline-actions">' + action + "</div>" : "") + "</div>";
    }).join("") : '<p class="muted">No agent tasks queued yet.</p>';
    el("agentTrace").innerHTML = ops.trace.length ? ops.trace.slice(0, 18).map(function (entry) {
      return '<div class="agent-trace"><strong>' + esc(entry.agentId) + "</strong> · " +
        esc(humanize(entry.from)) + " → " + esc(humanize(entry.to)) +
        "<p>" + esc(entry.message) + "<br />" +
        esc(new Date(entry.at).toLocaleString(config.locale)) + "</p></div>";
    }).join("") : '<p class="muted">Trace entries will appear when tasks are queued.</p>';
    el("agentArchitecture").textContent = ops.architecture.blackboard + ". " +
      ops.architecture.mcp + ". " + ops.architecture.a2a + ".";
  }

  function renderAll() {
    renderCommand();
    renderRole();
    renderPortfolio();
    renderParties();
    renderConflicts();
    renderAgents();
    renderAgentOps();
    renderGraph();
    renderFactDetail();
    renderCompleteness();
    renderLedger();
    renderSla();
    renderTasks();
    renderSettlement();
    renderBlackboard();
    renderCustody();
    renderIntake();
    renderAudit();
    renderEval();
    renderBusiness();
    renderDocs();
    renderQa();
    renderDynamicOptions();
  }

  /* ---------------- hero workflow actions ---------------- */
  function queueOfflineUpdates() {
    if (queuedDone || mergedDone) return { already: true, queued: queuedTotal() };
    return captureWoke(function () {
      ["garage", "surveyor", "customer"].forEach(function (p) {
        if (twin.nodes[p].online) Mesh.setOnline(twin, p, false);
      });
      var supplementaryAmount = 18500;
      var supplementaryTotal = ledger().garageTotal + supplementaryAmount;
      Mesh.recordLocalEvent(twin, "garage", {
        type: "estimate.supplementary", field: "estimate_amount", value: money(supplementaryTotal),
        summary: "Supplementary estimate: inner panel damage, +" + money(supplementaryAmount) +
          " (total " + money(supplementaryTotal) + "), photos attached."
      });
      twin.settlementInputs.supplementary = 18500;
      Mesh.recordLocalEvent(twin, "garage", {
        type: "repair.status", field: "repair_status", value: "Tailgate removed; inner panel damage found",
        summary: "Repair status: tailgate removed, inner panel damage found."
      });
      Mesh.recordLocalEvent(twin, "surveyor", {
        type: "survey.approved_amount", field: "approved_amount", value: money(198000),
        summary: "Surveyor approval cap " + money(198000) + " pending documents and date reconciliation."
      });
      twin.settlementInputs.surveyorApprovedCap = 198000;
      Mesh.recordLocalEvent(twin, "customer", {
        type: "documents.uploaded", field: "documents_received", value: "Licence + RC uploaded; cheque pending",
        summary: "Customer uploaded driving licence and RC book; cancelled cheque still pending."
      });
      queuedDone = true;
      return { already: false, queued: queuedTotal() };
    });
  }

  function syncAllQueues() {
    return captureWoke(function () {
      Mesh.PARTIES.forEach(function (p) {
        if (!twin.nodes[p.id].online) Mesh.setOnline(twin, p.id, true);
      });
      var report = Mesh.syncAll(twin);
      if (report.merged > 0) mergedDone = true;
      return report;
    });
  }

  function resolveConflictAction(conflictId, approve) {
    var conflict = captureWoke(function () {
      return Mesh.resolveConflict(twin, conflictId, approve);
    });
    if (conflict && conflict.field === "estimate_amount") setSupplementaryApproved(!!approve);
    saveState();
    renderAll();
    return conflict;
  }

  function completeTaskAction(taskId) {
    var result = captureWoke(function () { return Mesh.completeTask(twin, taskId); });
    if (result.ok) saveState();
    renderAll();
    return result;
  }

  function setGuided(title, caption, progress) {
    el("guidedTitle").textContent = title;
    el("guidedCaption").textContent = caption;
    if (progress != null) el("guidedProgress").textContent = progress;
  }

  function resetTwin() {
    dynamicState = Config.seedDynamicState();
    twin = Mesh.createTwin(config);
    applyConfigToTwin();
    role = "insurer";
    lang = config.notifications.language || "en";
    simHours = 26;
    guidedStep = 0;
    guidedActive = false;
    queuedDone = false;
    mergedDone = false;
    intakeResult = null;
    qaItems = [];
    evalResult = null;
    replaySeq = twin.audit.length;
    defaultSelectedFact();
    seedWoken();
    clearState(); persistDynamic();
    el("blackboardImport").value = "";
    el("blackboardStatus").textContent = "";
    el("shaStatus").textContent = "";
    el("copyDraftStatus").textContent = "";
    el("qaInput").value = "";
    el("intakeText").value =
      "Vehicle Registration: MH12KT4821\nAccident date: 14 Dec 2026\n" +
      "Garage estimate: " + money(ledger().garageTotal) + "\nDriving licence and RC book uploaded";
    el("guidedNextBtn").disabled = true;
    el("guidedNextBtn").textContent = "Next step";
    setGuided("Ready when you are.",
      "Start the walkthrough. ClaimMesh will queue party updates, merge them, surface the conflict, " +
      "ask for human approval, then replay the audit trail.", "Step 0 of 7");
    renderAll();
  }

  /* ---------------- guided walkthrough ---------------- */
  function guidedNext() {
    if (!guidedActive || guidedStep >= 7) return;
    guidedStep += 1;
    var title = "", caption = "", target = "sync";

    if (guidedStep === 1) {
      var queued = queueOfflineUpdates();
      title = "Step 1 · Party updates queued";
      caption = "Garage, surveyor and customer updates are queued from their workspaces. " + queued.queued +
        " updates are queued locally with hybrid logical clocks: garage supplementary estimate and repair status, " +
        "surveyor cap of " + money(198000) + ", and customer documents. Nothing is lost; nothing is merged yet.";
      renderAll();
    } else if (guidedStep === 2) {
      var report = syncAllQueues();
      title = "Step 2 · Reconnect and merge";
      caption = "Everyone reconnects and " + report.merged + " queued events merge into the claim twin. " +
        report.conflicts.length + " conflict(s) are queued for arbitration instead of overwriting evidence. " +
        "Agents subscribed to sync.merged woke up; watch the highlighted agent cards.";
      renderAll();
    } else if (guidedStep === 3) {
      var conflict = openConflicts()[0];
      var firFact = twin.facts.filter(function (f) {
        return f.key === "vehicle_reg" && f.value === "MH12KT4281";
      })[0];
      if (firFact) { selectedFactId = firFact.id; selectedDocId = firFact.sourceDocId; }
      title = "Step 3 · Conflict and evidence, preserved";
      caption = conflict
        ? "The updated garage total and the original estimate now sit side by side in the conflict court. " +
          "The arbiter proposes " + conflict.proposal.value + " by authority, but a human must approve. " +
          "The evidence graph also keeps the FIR registration contradiction visible."
        : "No open conflict remains; the evidence graph still shows every contradiction with its source line.";
      target = "evidence";
      renderAll();
    } else if (guidedStep === 4) {
      var open = openConflicts()[0];
      var decided = open ? resolveConflictAction(open.id, true) : null;
      title = "Step 4 · Human approval";
      caption = decided
        ? "A human approved the arbiter proposal (" + decided.proposal.value + "). Supplementary approval is now " +
          twin.settlementInputs.supplementaryApproved + ", the ledger suspension line can be approved, " +
          "and every losing candidate value remains on record."
        : "There was no open conflict to approve; supplementary approval is " +
          twin.settlementInputs.supplementaryApproved + ".";
      renderAll();
    } else if (guidedStep === 5) {
      completeTaskAction("t-docs");
      completeTaskAction("t-date");
      setSupplementaryApproved(true);
      saveState();
      var settlement = settlementDerived();
      var ledgerData = ledger();
      title = "Step 5 · Operations catch up";
      caption = "Documents and accident-date tasks are complete. The item-wise ledger now approves " +
        inr(ledgerData.approvedTotal) + " of " + inr(ledgerData.garageTotal) + " with reasons per line, and the settlement " +
        "range is " + settlement.rangeLabel + " (surveyor cap applied). Remaining blockers: " +
        (settlement.blockers.join("; ") || "none") + ".";
      target = "ledger";
      renderAll();
    } else if (guidedStep === 6) {
      replaySeq = twin.audit.length;
      var chain = Mesh.verifyChain(twin.audit);
      title = "Step 6 · Replay the audit trail";
      caption = "The hash chain verifies across " + twin.audit.length + " events (head " +
        (chain.head || "none") + "). Drag the replay slider to see readiness, conflicts and tasks as they stood " +
        "after any event. A SHA-256 check of the audit head runs below.";
      target = "auditTitle";
      renderAll();
      verifySha();
    } else {
      var finalChain = Mesh.verifyChain(twin.audit);
      title = "Step 7 · One synced truth";
      caption = "Four queued party updates merged, one conflict preserved and human-approved, supplementary approved: " +
        twin.settlementInputs.supplementaryApproved + ", readiness " + readinessDerived().readiness +
        "%, audit verified: " + finalChain.ok + ". Customer, garage, surveyor and insurer now argue from the " +
        "same evidence instead of four versions of the file. Reset to run it again.";
      target = "command";
      renderAll();
    }

    setGuided(title, caption, "Step " + guidedStep + " of 7");
    el("guidedNextBtn").disabled = guidedStep >= 7;
    el("guidedNextBtn").textContent = guidedStep >= 7 ? "Walkthrough complete" : "Next step";
    scrollToId(target);
  }

  /* ---------------- copy / download / hash helpers ---------------- */
  function copyText(text, statusEl, doneMessage, fallbackEl) {
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "absolute";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(area);
      if (!ok && fallbackEl) {
        if ("value" in fallbackEl) {
          fallbackEl.value = text;
          fallbackEl.focus();
          fallbackEl.select();
        } else {
          var range = document.createRange();
          range.selectNodeContents(fallbackEl);
          var selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
      statusEl.textContent = ok ? doneMessage
        : "Clipboard blocked here — the text is selected for manual copy (Ctrl/Cmd+C).";
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        statusEl.textContent = doneMessage;
      }, fallback);
    } else {
      fallback();
    }
  }

  function downloadJson(filename, data) {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function verifySha() {
    var chain = Mesh.verifyChain(twin.audit);
    var head = twin.audit.length ? twin.audit[twin.audit.length - 1] : null;
    el("shaStatus").textContent = "Verifying audit head…";
    return V3.sha256Hex(JSON.stringify(head || {})).then(function (result) {
      el("shaStatus").textContent = result.algorithm + " of latest audit entry: " + result.hash +
        " · local hash chain " + (chain.ok ? "verified across " + chain.entries + " entries" : "BROKEN at seq " + chain.atSeq) + ".";
      return result;
    });
  }

  function selectFact(factId) {
    var fact = factById(factId);
    if (!fact) return;
    selectedFactId = fact.id;
    selectedDocId = fact.sourceDocId;
    renderGraph();
    renderFactDetail();
    renderDocs();
  }

  function answerWithCitations(question) {
    var q = String(question || "").toLowerCase();
    function citesFor(key) {
      return (twin.board[key] ? twin.board[key].entries : []).map(function (e) {
        return { factId: e.id, value: e.value, source: e.sourceDocTitle, line: e.sourceLine, confidence: e.confidence };
      });
    }
    if (/stuck|blocked|blocker|why/.test(q)) {
      var settlement = settlementDerived();
      var completeness = checklist();
      return {
        answer: "Readiness is " + readinessDerived().readiness + "%. Settlement blockers: " +
          (settlement.blockers.join("; ") || "none") + ". Required-document items still open: " +
          completeness.blockers.map(function (b) {
            return b.label + " (" + b.status + ", owner " + partyName(b.owner) + ")";
          }).join("; ") + ". Open sync conflicts: " + openConflicts().length + ".",
        citations: citesFor("requested_docs").concat(citesFor("estimate_amount"))
      };
    }
    if (/supplementary/.test(q)) {
      return {
        answer: "Supplementary estimate is " + inr(twin.settlementInputs.supplementary || 0) +
          " and supplementaryApproved is " + !!twin.settlementInputs.supplementaryApproved +
          ". Current garage estimate total is " + money(ledger().garageTotal) + ".",
        citations: citesFor("estimate_amount")
      };
    }
    if (/settlement|payout|range|discharge/.test(q)) {
      var s = settlementDerived();
      return {
        answer: "Settlement estimate range is " + s.rangeLabel + ". " + s.guardrail +
          " Next step: " + s.nextStep + ". " + s.disclaimer,
        citations: citesFor("estimate_amount").concat(citesFor("claim_amount"))
      };
    }
    if (/conflict|approve|arbiter/.test(q)) {
      return {
        answer: twin.conflicts.length
          ? twin.conflicts.map(function (c) {
              return c.title + " — proposal " + c.proposal.value + ", status " + c.status;
            }).join("; ") + ". All candidate evidence is preserved."
          : "No sync conflicts have been queued yet. Record and sync party updates to create one.",
        citations: citesFor("estimate_amount")
      };
    }
    return Claim.answerQuestion(question, twin.board, twin.issues);
  }

  function askQuestion(question) {
    var q = String(question || "").trim();
    if (!q) return;
    var result = answerWithCitations(q);
    qaItems.unshift({ question: q, answer: result.answer, citations: result.citations || [] });
    qaItems = qaItems.slice(0, 12);
    renderQa();
  }

  /* ---------------- wiring ---------------- */
  function wire() {
    el("resetBtn").addEventListener("click", function () {
      resetTwin();
      scrollToId("command");
    });

    el("guidedBtn").addEventListener("click", function () {
      resetTwin();
      guidedActive = true;
      guidedStep = 0;
      el("guidedNextBtn").disabled = false;
      el("guidedNextBtn").textContent = "Start step 1";
      setGuided("Walkthrough reset and ready.",
        "Seven steps, about 75 seconds: queue party updates, merge, inspect the conflict and evidence, " +
        "approve as a human, update operations, replay the audit, then close. Press Start step 1.",
        "Step 0 of 7");
      scrollToId("guidedBox");
    });
    el("guidedNextBtn").addEventListener("click", guidedNext);

    el("scenarioBtn").addEventListener("click", function () {
      if (mergedDone || (queuedDone && queuedTotal() === 0)) resetTwin();
      queueOfflineUpdates();
      var report = syncAllQueues();
      guidedActive = false;
      el("guidedNextBtn").disabled = true;
      setGuided("Party updates synced.",
        "Queued 4 party updates and merged " + report.merged + " on reconnect. " +
        report.conflicts.length + " conflict(s) are waiting in the conflict court for human approval; " +
        "no evidence was overwritten.", "Scenario");
      renderAll();
      scrollToId("sync");
    });

    el("queueDemoBtn").addEventListener("click", function () {
      var result = queueOfflineUpdates();
      guidedActive = false;
      el("guidedNextBtn").disabled = true;
      setGuided(result.already ? "Party updates already queued or merged." : "Party updates queued.",
        result.already
          ? "Reset the workspace to queue the four party updates again."
          : result.queued + " updates are queued across garage, surveyor and customer. " +
            "Press Sync all queues to reconnect and merge them.", "Queue");
      renderAll();
      scrollToId("sync");
    });

    el("syncAllBtn").addEventListener("click", function () {
      var report = syncAllQueues();
      guidedActive = false;
      el("guidedNextBtn").disabled = true;
      setGuided("Sync complete.",
        "Reconnected every party and merged " + report.merged + " queued event(s). " +
        report.conflicts.length + " new conflict(s) were preserved for arbitration.", "Sync");
      renderAll();
      scrollToId("sync");
    });

    el("gateBtn").addEventListener("click", function () {
      var cited = twin.facts.filter(function (f) { return f.confidence >= config.approvals.evidenceConfidenceThreshold; })[0];
      var verdicts = captureWoke(function () {
        var blocked = Mesh.provenanceGate(twin, {
          text: "Fraud is proven and the claim must be rejected outright.",
          citations: []
        });
        var allowed = Mesh.provenanceGate(twin, {
          text: "Vehicle registration " + (cited ? cited.value : "") + " is on the policy schedule.",
          citations: cited ? [cited.id] : []
        });
        if (allowed.allowed) {
          twin.stream.push({
            agent: "Verifier / Provenance Gate", agentId: "verifier", event: "conclusion.allowed",
            why: "Cited conclusion accepted with citation " + cited.id,
            reads: ["conclusion + citations"], writes: ["allowed conclusion with provenance"],
            confidence: 1, tokensUsed: 40, budgetTokens: 200, atSeq: twin.seq
          });
          Mesh.appendAudit(twin, "conclusion.allowed", "verifier",
            "Provenance gate allowed a cited conclusion (" + cited.id + "); an uncited conclusion was blocked.");
        }
        return { blocked: blocked, allowed: allowed };
      });
      guidedActive = false;
      el("guidedNextBtn").disabled = true;
      setGuided("Provenance gate test.",
        "Uncited conclusion blocked: " + (!verdicts.blocked.allowed) + " (" +
        verdicts.blocked.reasons.join("; ") + "). Cited conclusion allowed: " + verdicts.allowed.allowed +
        " (citation " + (cited ? cited.id : "none") + "). Unsupported agent conclusions never enter the twin.",
        "Gate test");
      renderAll();
      scrollToId("guidedBox");
    });

    el("roleSwitch").addEventListener("click", function (event) {
      var button = event.target.closest("[data-role]");
      if (!button) return;
      role = button.getAttribute("data-role");
      saveState();
      renderRole();
      refocus('[data-role="' + role + '"]');
    });
    el("roleSwitch").addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      var ids = Object.keys(V3.ROLES);
      var next = (ids.indexOf(role) + (event.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length;
      role = ids[next];
      saveState();
      renderRole();
      refocus('[data-role="' + role + '"]');
      event.preventDefault();
    });

    el("partyGrid").addEventListener("click", function (event) {
      var button = event.target.closest("[data-action]");
      if (!button || button.disabled) return;
      var partyId = button.getAttribute("data-party");
      if (button.getAttribute("data-action") === "toggle-party") {
        captureWoke(function () { Mesh.setOnline(twin, partyId, !twin.nodes[partyId].online); });
        renderAll();
        refocus('[data-action="toggle-party"][data-party="' + partyId + '"]');
      } else if (button.getAttribute("data-action") === "sync-party") {
        var report = captureWoke(function () {
          if (!twin.nodes[partyId].online) Mesh.setOnline(twin, partyId, true);
          return Mesh.syncNode(twin, partyId);
        });
        if (report.merged > 0 && queuedTotal() === 0 && queuedDone) mergedDone = true;
        renderAll();
        refocus('[data-action="toggle-party"][data-party="' + partyId + '"]');
      }
    });

    el("conflictView").addEventListener("click", function (event) {
      var button = event.target.closest("[data-action]");
      if (!button) return;
      var action = button.getAttribute("data-action");
      if (action === "approve-conflict" || action === "reject-conflict") {
        resolveConflictAction(button.getAttribute("data-conflict"), action === "approve-conflict");
        refocus("#syncAllBtn");
      }
    });

    el("evidenceGraph").addEventListener("click", function (event) {
      var node = event.target.closest("[data-fact]");
      if (node) selectFact(node.getAttribute("data-fact"));
    });
    el("evidenceGraph").addEventListener("keydown", function (event) {
      var node = event.target.closest("[data-fact]");
      if (!node || (event.key !== "Enter" && event.key !== " ")) return;
      selectFact(node.getAttribute("data-fact"));
      refocus('[data-fact="' + selectedFactId + '"]');
      event.preventDefault();
    });

    el("langEnBtn").addEventListener("click", function () {
      lang = "en"; saveState(); renderCompleteness(); refocus("#langEnBtn");
    });
    el("langHiBtn").addEventListener("click", function () {
      lang = "hi"; saveState(); renderCompleteness(); refocus("#langHiBtn");
    });
    el("copyDraftBtn").addEventListener("click", function () {
      copyText(currentDraft(), el("copyDraftStatus"), "Draft copied. It has not been sent.", el("whatsappDraft"));
    });

    el("supplementaryToggle").addEventListener("change", function (event) {
      setSupplementaryApproved(!!event.target.checked);
      saveState();
      renderAll();
      refocus("#supplementaryToggle");
    });

    el("simTimeSlider").addEventListener("input", function (event) {
      simHours = Number(event.target.value) || 0;
      renderCommand();
      renderSla();
    });

    el("taskView").addEventListener("click", function (event) {
      var button = event.target.closest('[data-action="complete-task"]');
      if (!button || button.disabled) return;
      completeTaskAction(button.getAttribute("data-task"));
      refocus("#tasksMeta");
    });

    el("settlementToggles").addEventListener("change", function (event) {
      var key = event.target.getAttribute("data-settle");
      if (!key) return;
      if (key === "supplementaryApproved") setSupplementaryApproved(!!event.target.checked);
      else twin.settlementInputs[key] = !!event.target.checked;
      saveState();
      renderAll();
      refocus('[data-settle="' + key + '"]');
    });
    el("depSlider").addEventListener("input", function (event) {
      twin.settlementInputs.depreciationPct = Number(event.target.value) || 0; config.settlement.depreciationPercent = twin.settlementInputs.depreciationPct;
      saveState(); renderCommand(); renderSettlement();
    });
    el("dedSlider").addEventListener("input", function (event) {
      twin.settlementInputs.deductible = Number(event.target.value) || 0; config.settlement.excess = twin.settlementInputs.deductible;
      saveState(); renderCommand(); renderSettlement();
    });
    el("salSlider").addEventListener("input", function (event) {
      twin.settlementInputs.salvage = Number(event.target.value) || 0; config.settlement.salvage = twin.settlementInputs.salvage;
      saveState(); renderCommand(); renderSettlement();
    });

    el("downloadBlackboardBtn").addEventListener("click", function () {
      downloadJson("claimmesh-" + config.claim.id.toLowerCase() + ".blackboard.json", V3.exportBlackboard(twin));
      el("blackboardStatus").textContent = "Blackboard artefact downloaded (local compatible JSON; no hosted Irys call).";
    });
    el("copyBlackboardBtn").addEventListener("click", function () {
      copyText(JSON.stringify(V3.exportBlackboard(twin), null, 2), el("blackboardStatus"),
        "Blackboard artefact copied to clipboard.", el("blackboardImport"));
    });
    el("importSampleBtn").addEventListener("click", function () {
      var artefact = V3.exportBlackboard(twin);
      el("blackboardImport").value = JSON.stringify(artefact, null, 2);
      try {
        var result = V3.importBlackboard(el("blackboardImport").value);
        el("blackboardStatus").textContent = result.ok
          ? "Sample imported and validated: " + result.id + " · " + result.documents + " documents · " +
            result.entries + " entries · " + result.signals + " signals. " + result.continuation
          : "Sample import rejected: " + result.reason;
      } catch (e) {
        el("blackboardStatus").textContent = "Sample import failed: " + e.message;
      }
    });
    el("importBlackboardBtn").addEventListener("click", function () {
      var text = el("blackboardImport").value.trim();
      if (!text) {
        el("blackboardStatus").textContent = "Paste a blackboard artefact first, or import the sample.";
        return;
      }
      try {
        var result = V3.importBlackboard(text);
        el("blackboardStatus").textContent = result.ok
          ? "Import validated: " + result.id + " · " + result.documents + " documents · " + result.entries +
            " entries · " + result.signals + " signals · convergence ready: " +
            !!(result.convergence && result.convergence.ready) + ". Another agent can continue from this state."
          : "Import rejected: " + result.reason;
      } catch (e) {
        el("blackboardStatus").textContent = "Import failed: invalid JSON (" + e.message + ").";
      }
    });

    var intakeFile = el("intakeFile");
    function setIntakeText(text, label) {
      el("intakeText").value = text;
      intakeResult = V3.intakeCandidates(text);
      intakeResult.label = label + " " + intakeResult.label;
      intakeResult.candidates.forEach(function (c) { c.confirmed = false; });
      renderIntake();
    }
    function loadScript(src) { return new Promise(function (res, rej) { var s=document.createElement("script"); s.src=src; s.onload=res; s.onerror=rej; document.head.appendChild(s); }); }
    async function extractPdf(file) {
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      var pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      var pages = [];
      for (var i=1;i<=pdf.numPages;i++){ var page=await pdf.getPage(i); var tc=await page.getTextContent(); pages.push(tc.items.map(function(x){return x.str;}).join("\n")); }
      return pages.join("\n\n");
    }
    async function extractImage(file) {
      await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
      var result = await window.Tesseract.recognize(file, "eng");
      return result.data.text;
    }
    if (intakeFile) intakeFile.addEventListener("change", async function () {
      var file = intakeFile.files && intakeFile.files[0]; if (!file) return;
      el("intakeView").innerHTML = '<p class="small-note">Extracting evidence from ' + esc(file.name) + '...</p>';
      try {
        var text, label;
        if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") { text = await extractPdf(file); label = "PDF text extracted in browser."; }
        else if (/^image\//.test(file.type)) { text = await extractImage(file); label = "Image OCR completed in browser (Tesseract)."; }
        else { text = await file.text(); label = "Text evidence loaded."; }
        if (!text.trim()) throw new Error("No readable text found. Scanned PDFs need image OCR upload.");
        setIntakeText(text, label);
      } catch (err) {
        el("intakeView").innerHTML = '<p class="small-note">Extraction failed: ' + esc(err.message || err) + ' Paste evidence text instead.</p>';
      }
    });
    el("intakeBtn").addEventListener("click", function () {
      intakeResult = V3.intakeCandidates(el("intakeText").value);
      intakeResult.candidates.forEach(function (c) { c.confirmed = false; });
      renderIntake();
    });
    el("intakeView").addEventListener("click", function (event) {
      var button = event.target.closest('[data-action="confirm-intake"]');
      if (!button || button.disabled || !intakeResult) return;
      var candidate = intakeResult.candidates[Number(button.getAttribute("data-index"))];
      if (!candidate || candidate.confirmed) return;
      candidate.confirmed = true;
      var evidenceResult = Config.addEvidenceItem(dynamicState, {
        title: "Confirmed intake — " + humanize(candidate.field), party: "insurer",
        field: candidate.field, value: candidate.value, sourceLine: candidate.line,
        confidence: candidate.confidence
      });
      dynamicState = evidenceResult.state; twin.dynamicState = dynamicState; persistDynamic();
      addEvidenceToTwin(evidenceResult.item);
      captureWoke(function () {
        Mesh.appendAudit(twin, "intake.confirmed", "insurer",
          "Human confirmed intake candidate " + candidate.field + " = " + candidate.value +
          " from line " + candidate.lineNumber + ": " + candidate.line);
        Mesh.wakeAgents(twin, "fact.written", "human-confirmed intake candidate " + candidate.field);
      });
      renderAll();
      refocus("#intakeBtn");
    });

    el("replaySlider").addEventListener("input", function (event) {
      replaySeq = Number(event.target.value) || 1;
      renderAudit();
    });
    el("downloadAuditBtn").addEventListener("click", function () {
      downloadJson("claimmesh-" + config.claim.id.toLowerCase() + "-audit-pack.json", V3.auditPack(twin));
      el("shaStatus").textContent = "Audit pack downloaded with verification status and escalation chronology.";
    });
    el("printAuditBtn").addEventListener("click", function () {
      var details = document.querySelector(".chronology");
      if (details) details.open = true;
      document.body.classList.add("printing-chronology");
      window.print();
      window.setTimeout(function () { document.body.classList.remove("printing-chronology"); }, 600);
    });
    el("shaBtn").addEventListener("click", verifySha);

    el("evalBtn").addEventListener("click", function () {
      evalResult = {
        mesh: Mesh.runEvaluation(twin),
        adversarial: V3.adversarialEval(),
        hero: V3.verifyHeroWorkflow()
      };
      renderEval();
      refocus("#evalBtn");
    });

    el("docList").addEventListener("click", function (event) {
      var button = event.target.closest("[data-doc]");
      if (!button) return;
      selectedDocId = button.getAttribute("data-doc");
      renderDocs();
      refocus('[data-doc="' + selectedDocId + '"]');
    });
    el("docList").addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      var ids = twin.docs.map(function (d) { return d.id; });
      var next = (ids.indexOf(selectedDocId) + (event.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length;
      selectedDocId = ids[next];
      renderDocs();
      refocus('[data-doc="' + selectedDocId + '"]');
      event.preventDefault();
    });


    el("enqueueAgentsBtn").addEventListener("click", function () {
      enqueueAgentRun("Manual agent run queued", false);
      el("agentOpsStatus").textContent = "Agent run queued from current workspace state.";
      saveState(); renderAll();
    });
    el("runAgentsBtn").addEventListener("click", function () {
      var result = Config.runReadyAgentTasks(dynamicState, config, agentContext());
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      el("agentOpsStatus").textContent = result.results.length
        ? "Ran " + result.results.length + " ready task(s); gates and dependencies remain visible in the queue."
        : "No queued task has all dependencies completed.";
      captureWoke(function () {
        Mesh.appendAudit(twin, "agents.ran", "insurer",
          "Agent queue advanced: " + result.results.length + " ready task(s) processed.");
      });
      saveState(); renderAll();
    });
    el("agentRegistry").addEventListener("change", function (event) {
      var input = event.target.closest("[data-agent-field]");
      if (!input) return;
      var agent = config.agents.filter(function (a) { return a.id === input.getAttribute("data-agent-id"); })[0];
      if (!agent) return;
      var field = input.getAttribute("data-agent-field");
      agent[field] = input.type === "checkbox" ? input.checked : Number(input.value);
      config = Config.normalizeConfig(config);
      applyConfigToTwin(); persistConfig();
      enqueueAgentRun("Agent configuration changed: " + agent.id, true);
      el("agentOpsStatus").textContent = agent.label + " configuration saved and queue recalculated.";
      saveState(); renderAll();
    });
    el("agentQueue").addEventListener("click", function (event) {
      var button = event.target.closest("[data-agent-action]");
      if (!button) return;
      var action = button.getAttribute("data-agent-action");
      var result = Config.transitionAgentTask(
        dynamicState, button.getAttribute("data-task-id"), action, config, agentContext());
      dynamicState = result.state;
      if (result.ok && action === "approve") {
        dynamicState = Config.runReadyAgentTasks(dynamicState, config, agentContext()).state;
      }
      twin.dynamicState = dynamicState; persistDynamic();
      el("agentOpsStatus").textContent = result.message || result.reason || "Agent task updated.";
      captureWoke(function () {
        Mesh.appendAudit(twin, "agent.task." + action, "insurer",
          (result.task ? result.task.title : "Agent task") + ": " +
          (result.message || result.reason || action));
      });
      saveState(); renderAll();
    });

    el("completenessView").addEventListener("change", function (event) {
      var select = event.target.closest("[data-doc-status]");
      if (!select) return;
      var result = Config.setDocumentStatus(dynamicState, select.getAttribute("data-doc-status"), select.value);
      if (!result.ok) return;
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      captureWoke(function () {
        Mesh.appendAudit(twin, "document.status", "insurer",
          "Document " + result.documentId + " marked " + result.status + ".");
        Mesh.wakeAgents(twin, "document.added", result.documentId + " status " + result.status);
      });
      enqueueAgentRun("Document status changed", true);
      saveState(); renderAll();
    });

    el("configForm").addEventListener("submit", function (event) {
      event.preventDefault();
      applyConfiguration(readConfigForm(), "Configuration applied, recalculated and saved locally.");
      scrollToId("command");
    });
    el("exportConfigBtn").addEventListener("click", function () {
      downloadJson("claimmesh-workspace-config.json", Config.normalizeConfig(readConfigForm()));
      el("configStatus").textContent = "Configuration JSON downloaded.";
    });
    el("resetConfigBtn").addEventListener("click", function () {
      applyConfiguration(Config.DEFAULT_CONFIG, "Default configuration restored and saved locally.");
    });
    el("importConfigBtn").addEventListener("click", function () {
      var result = Config.deserializeConfig(el("configImport").value);
      if (!result.ok) {
        el("configStatus").textContent = result.reason;
        return;
      }
      applyConfiguration(result.config, "Configuration imported, recalculated and saved locally.");
    });

    el("partyUpdateForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var result = Config.addPartyUpdate(dynamicState, {
        party: el("updateParty").value, field: el("updateField").value,
        value: el("updateValue").value, summary: el("updateSummary").value
      });
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      var recorded = captureWoke(function () {
        return Mesh.recordLocalEvent(twin, result.update.party, {
          type: "party.update", field: result.update.field,
          value: result.update.value, summary: result.update.summary
        });
      });
      enqueueAgentRun("Party update recorded", true);
      el("dynamicStatus").textContent = recorded.queued
        ? "Party update queued for sync and written to the workspace record."
        : "Party update recorded, merged and written to the audit trail.";
      el("updateValue").value = ""; el("updateSummary").value = "";
      saveState(); renderAll();
    });

    el("evidenceForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var result = Config.addEvidenceItem(dynamicState, {
        title: el("evidenceItemTitle").value, party: el("evidenceParty").value,
        field: el("evidenceField").value, value: el("evidenceValue").value,
        sourceLine: el("evidenceSource").value, confidence: el("evidenceConfidence").value
      });
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      var fact = addEvidenceToTwin(result.item);
      captureWoke(function () {
        Mesh.appendAudit(twin, "evidence.added", result.item.party,
          "Evidence added: " + result.item.title + " (" + fact.id + ", " +
          Math.round(result.item.confidence * 100) + "% confidence).");
        Mesh.wakeAgents(twin, "document.added", result.item.title);
      });
      enqueueAgentRun("Evidence item added", true);
      el("dynamicStatus").textContent = "Evidence added to the graph with source-line provenance.";
      saveState(); renderAll(); scrollToId("evidence");
    });

    el("estimateLineForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var result = Config.addEstimateLine(dynamicState, {
        part: el("linePart").value, garage: el("lineGarage").value,
        status: el("lineStatus").value, approved: el("lineApproved").value,
        reason: el("lineReason").value, clause: el("lineClause").value
      });
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      captureWoke(function () {
        Mesh.appendAudit(twin, "estimate.line_added", "garage",
          "Estimate line added: " + result.line.part + " at " + money(result.line.garage) + ".");
        Mesh.wakeAgents(twin, "sync.merged", "estimate line " + result.line.id);
      });
      enqueueAgentRun("Estimate line added", true);
      el("dynamicStatus").textContent = "Estimate line added; ledger, settlement and portfolio recalculated.";
      saveState(); renderAll(); scrollToId("ledger");
    });

    el("approvalLine").addEventListener("change", syncApprovalAmount);
    el("approvalForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var result = Config.decideApproval(dynamicState, {
        lineId: el("approvalLine").value, status: el("approvalStatus").value,
        approved: el("approvalAmount").value, reason: el("approvalReason").value,
        clause: el("approvalClause").value
      });
      if (!result.ok) {
        el("dynamicStatus").textContent = result.reason;
        return;
      }
      dynamicState = result.state; twin.dynamicState = dynamicState; persistDynamic();
      captureWoke(function () {
        Mesh.appendAudit(twin, "approval.decided", "surveyor",
          "Approval decision for " + result.line.part + ": " + result.line.status +
          " at " + money(result.line.approved) + ".");
        Mesh.wakeAgents(twin, "task.completed", "approval " + result.line.id);
      });
      enqueueAgentRun("Approval decision recorded", true);
      el("dynamicStatus").textContent = "Approval decision recorded; ledger and settlement recalculated.";
      saveState(); renderAll(); scrollToId("ledger");
    });

    el("qaPresets").addEventListener("click", function (event) {
      var button = event.target.closest("[data-question]");
      if (button) askQuestion(button.getAttribute("data-question"));
    });
    el("qaForm").addEventListener("submit", function (event) {
      event.preventDefault();
      askQuestion(el("qaInput").value);
      el("qaInput").value = "";
      refocus("#qaInput");
    });
  }

  /* ---------------- init ---------------- */
  applyConfigToTwin();
  restoreState();
  applyConfigToTwin();
  // Re-apply saved settlement sliders after config defaults.
  var savedInputs = loadJson(STORAGE_KEY);
  if (savedInputs && savedInputs.settlementInputs) {
    ["depreciationPct","deductible","salvage","supplementary","surveyorApprovedCap",
     "correctedRegistration","correctedDate","documentsReceived","surveyorApproved","supplementaryApproved"]
      .forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(savedInputs.settlementInputs, key)) {
          twin.settlementInputs[key] = savedInputs.settlementInputs[key];
        }
      });
  }
  dynamicState.evidenceItems.forEach(function (item) {
    if (!twin.docs.some(function (d) { return d.id === "evidence-" + item.id.toLowerCase(); })) addEvidenceToTwin(item);
  });
  defaultSelectedFact();
  seedWoken();
  replaySeq = twin.audit.length;
  if (!dynamicState.agentTasks.length) enqueueAgentRun("Workspace opened", true);
  wire();
  renderConfigForm();
  renderAll();
})();
