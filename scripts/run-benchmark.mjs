#!/usr/bin/env node
/*
 * ClaimMesh larger benchmark — 24 varied SYNTHETIC motor-claim cases.
 *
 * What this measures (honestly):
 *  - Deterministic extraction (the product's own V3Core.intakeCandidates)
 *    against generator ground truth for registration / amount / date facts.
 *  - A documented rule layer (distinct registrations, place-of-accident
 *    string mismatch, estimate-vs-claimed gap > 2%, missing-document
 *    keyword scan) against generator ground-truth conflict labels.
 *  - Provenance coverage: share of extracted candidates carrying a source
 *    line + line number.
 *
 * What this does NOT measure:
 *  - No OCR, no LLM, no hosted Irys call. Input is clean generated text in
 *    the same five-document shape as the demo claim file.
 *  - Synthetic cases written by the same team that wrote the extractor, so
 *    scores are an upper bound, not live-file accuracy. Deliberate traps
 *    (spaced registration, "lakh" amount format, DL/registration-certificate
 *    abbreviations, location synonyms) are included so failures are visible.
 *
 * Usage: node scripts/run-benchmark.mjs
 * Output: irys-proof/benchmark.json
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const V3 = require("../js/v3-core.js");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/* Deterministic seeded RNG (mulberry32) so the benchmark is reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261224);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const inr = (n) => "Rs " + Math.round(n).toLocaleString("en-IN");

const NAMES = ["Aarav Deshmukh", "Priya Nair", "Rohan Mehta", "Sneha Kulkarni", "Vikram Rao",
  "Ananya Iyer", "Kabir Shah", "Meera Joshi", "Arjun Patil", "Divya Menon"];
const CARS = ["Hyundai Creta SX(O) Petrol", "Maruti Baleno Zeta", "Tata Nexon Creative",
  "Mahindra XUV700 AX7", "Honda City VX", "Kia Seltos GTX", "Toyota Innova Crysta"];
const PLACES = ["Hinjewadi Phase 2, Pune", "Baner Road, Pune", "MG Road, Bengaluru",
  "Andheri West, Mumbai", "Kothrud, Pune", "Whitefield, Bengaluru", "Powai, Mumbai"];
const DOCS = [
  { id: "licence", label: "copy of driving licence", alt: "DL copy of the driver" },
  { id: "rc", label: "copy of RC book", alt: "registration certificate copy" },
  { id: "cheque", label: "cancelled cheque for NEFT", alt: "cancelled cheque for NEFT" },
];

function makeReg() {
  const letters = "ABCDEFGHJKLMNPRSTUVWXYZ";
  const L = () => letters[Math.floor(rand() * letters.length)];
  return pick(["MH12", "MH14", "KA05", "MH02", "KA03", "MH43"]) + L() + L() +
    String(1000 + Math.floor(rand() * 9000));
}
function transposeReg(reg) {
  // Swap two adjacent digits in the numeric tail (classic FIR typo).
  const tail = reg.slice(-4).split("");
  [tail[1], tail[2]] = [tail[2], tail[1]];
  if (tail.join("") === reg.slice(-4)) tail[3] = String((Number(tail[3]) + 1) % 10);
  return reg.slice(0, -4) + tail.join("");
}
const spaced = (reg) => `${reg.slice(0, 2)} ${reg.slice(2, 4)} ${reg.slice(4, 6)} ${reg.slice(6)}`;

function generateCase(i) {
  const name = pick(NAMES), car = pick(CARS), place = pick(PLACES);
  const reg = makeReg();
  const claimId = `CLM-2026-${5500 + i * 7}`;
  const idv = 600000 + Math.floor(rand() * 900000);
  const claimed = 80000 + Math.floor(rand() * 220000);

  // Pattern assignment across 24 cases (deterministic by index, varied mixes).
  const regConflict = i % 12 < 7;            // 14 of 24
  const spacedFirReg = regConflict && (i === 3 || i === 15); // trap: extractor misses
  const locConflict = i % 2 === 0;           // 12 of 24
  const locSynonym = !locConflict && (i === 5 || i === 17);  // trap: false positive
  const amountMode = i % 6 < 3 ? "gap" : i % 6 === 3 ? "rounding" : "under"; // gap 12, rounding 4, under 8
  const lakhClaimed = amountMode === "gap" && (i === 2 || i === 14); // trap: extractor misses
  const missingCount = i % 4;                // 0..3 missing documents
  const altDocWording = missingCount > 0 && (i === 6 || i === 18 || i === 22); // trap: abbreviations

  const firReg = regConflict ? transposeReg(reg) : reg;
  const firPlace = locConflict
    ? pick(PLACES.filter((p) => p !== place))
    : locSynonym ? place.replace("Phase 2", "Ph-2").replace("Road", "Rd") : place;
  const estimate = amountMode === "gap" ? claimed * (1.08 + rand() * 0.25)
    : amountMode === "rounding" ? claimed * (1.002 + rand() * 0.008)
    : claimed * (0.82 + rand() * 0.14);
  const missing = DOCS.slice(0, missingCount);
  const accidentDay = 3 + Math.floor(rand() * 22);
  const accidentDate = `${accidentDay} Dec 2026`;
  const reportDate = `${accidentDay + 1} Dec 2026`; // next-day FIR report: NOT a conflict

  const claimedText = lakhClaimed
    ? `INR ${(claimed / 100000).toFixed(2)} lakh`
    : inr(claimed);
  const missingText = missing.length
    ? "Before approval we still need: " + missing.map((d, k) =>
        `(${k + 1}) ${altDocWording ? d.alt : d.label}`).join(", ") + "."
    : "All required documents have been received; approval can proceed.";

  const text = [
    `ClaimMesh synthetic motor claim file ${claimId}`,
    `--- Motor Policy Schedule ---`,
    `Policy No: SRG/MOT/2026/${880000 + i}`,
    `Insured: ${name}`,
    `Vehicle: ${car}`,
    `Registration No: ${reg}`,
    `Policy period: 01 Apr 2026 to 31 Mar 2027`,
    `Insured Declared Value (IDV): ${inr(idv)}`,
    `--- Motor Claim Intimation Form ---`,
    `Claim No: ${claimId}`,
    `Claimant: ${name}`,
    `Vehicle Registration: ${reg}`,
    `Date of accident: ${accidentDate}`,
    `Place of accident: ${place}`,
    `Estimated claim amount: ${claimedText}`,
    `--- FIR Extract ---`,
    `Date of incident reported: ${reportDate}`,
    `Vehicle involved: ${car.split(" ")[0]}, Registration ${spacedFirReg ? spaced(firReg) : firReg}`,
    `Place of incident: ${firPlace}`,
    `--- Repair Estimate ---`,
    `Vehicle: ${reg}`,
    `Total estimate: ${inr(estimate)}`,
    `--- Email - Surveyor document request ---`,
    `We have received your claim for the accident of ${accidentDate} involving vehicle ${reg}.`,
    missingText,
  ].join("\n");

  // Ground-truth fact multiset the extractor should find (field -> values).
  // Dates: policy start, policy end, accident, FIR report, surveyor accident date.
  const truthFacts = [
    ...Array(4).fill(`vehicle_reg:${reg}`),
    `vehicle_reg:${firReg}`,
    `amount:${inr(idv)}`, `amount:${inr(claimed)}`, `amount:${inr(estimate)}`,
    "date:01 Apr 2026", "date:31 Mar 2027",
    `date:${accidentDate}`, `date:${reportDate}`, `date:${accidentDate}`,
  ];
  const truthConflicts = {
    registration: regConflict,
    location: locConflict,
    amountGap: amountMode === "gap",
    missingDocs: missing.map((d) => d.id),
  };
  return { id: claimId, text, reg, firReg, place, firPlace, claimed, estimate, truthFacts, truthConflicts };
}

/* Documented deterministic rule layer over extracted candidates + raw lines. */
function detect(c) {
  const { candidates } = V3.intakeCandidates(c.text);
  const regs = [...new Set(candidates.filter((x) => x.field === "vehicle_reg").map((x) => x.value))];
  const lines = c.text.split("\n");
  const placeOf = (label) => {
    const line = lines.find((l) => l.startsWith(label));
    return line ? line.slice(label.length).trim() : null;
  };
  const claimPlace = placeOf("Place of accident:");
  const firPlace = placeOf("Place of incident:");
  const amountAfter = (label) => {
    const line = lines.find((l) => l.startsWith(label));
    if (!line) return null;
    const m = line.match(/(?:Rs\.?|₹)\s*([\d,]+)/i);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  const claimed = amountAfter("Estimated claim amount:");
  const estimate = amountAfter("Total estimate:");
  const docKeywords = { licence: /licence|license/i, rc: /rc book/i, cheque: /cheque/i };
  const missingLine = lines.find((l) => l.startsWith("Before approval")) || "";
  return {
    candidates,
    conflicts: {
      registration: regs.length > 1,
      location: !!claimPlace && !!firPlace && claimPlace !== firPlace,
      amountGap: claimed != null && estimate != null && estimate > claimed * 1.02,
      missingDocs: Object.keys(docKeywords).filter((id) => docKeywords[id].test(missingLine)),
    },
  };
}

const cases = Array.from({ length: 24 }, (_, i) => generateCase(i));
let factTP = 0, factFP = 0, factFN = 0, provTotal = 0, provWith = 0;
const conflictStats = {};
for (const k of ["registration", "location", "amountGap", "missingDocs"])
  conflictStats[k] = { tp: 0, fp: 0, fn: 0, tn: 0 };
const perCase = [];

for (const c of cases) {
  const { candidates, conflicts } = detect(c);
  const extracted = candidates
    .filter((x) => ["vehicle_reg", "amount", "date"].includes(x.field))
    .map((x) => `${x.field}:${x.value}`);
  const truth = [...c.truthFacts];
  for (const e of extracted) {
    const idx = truth.indexOf(e);
    if (idx >= 0) { factTP++; truth.splice(idx, 1); } else factFP++;
  }
  factFN += truth.length;
  provTotal += candidates.length;
  provWith += candidates.filter((x) => x.line && x.lineNumber).length;

  const row = { id: c.id, truth: c.truthConflicts, detected: conflicts };
  for (const k of ["registration", "location", "amountGap"]) {
    const t = c.truthConflicts[k], d = conflicts[k];
    conflictStats[k][t && d ? "tp" : !t && d ? "fp" : t && !d ? "fn" : "tn"]++;
  }
  for (const doc of ["licence", "rc", "cheque"]) {
    const t = c.truthConflicts.missingDocs.includes(doc);
    const d = conflicts.missingDocs.includes(doc);
    conflictStats.missingDocs[t && d ? "tp" : !t && d ? "fp" : t && !d ? "fn" : "tn"]++;
  }
  perCase.push(row);
}

const pr = (tp, fp, fn) => ({
  precision: +(tp / (tp + fp || 1)).toFixed(3),
  recall: +(tp / (tp + fn || 1)).toFixed(3),
});
const conflictTotals = Object.values(conflictStats).reduce(
  (a, s) => ({ tp: a.tp + s.tp, fp: a.fp + s.fp, fn: a.fn + s.fn, tn: a.tn + s.tn }),
  { tp: 0, fp: 0, fn: 0, tn: 0 });

const result = {
  generatedAt: new Date().toISOString(),
  label: "24 varied SYNTHETIC motor-claim cases; deterministic extraction + documented rule layer vs generator ground truth. No OCR/LLM/hosted Irys call. Synthetic cases authored by the same team as the extractor: treat as an upper bound, not live-file accuracy.",
  method: {
    cases: 24,
    seed: 20261224,
    documentsPerCase: 5,
    extractor: "js/v3-core.js intakeCandidates (registration/amount/date regex candidates with line provenance)",
    ruleLayer: "distinct registrations => registration conflict; place-of-accident vs place-of-incident string mismatch => location conflict; estimate > claimed x 1.02 => amount gap; keyword scan of surveyor missing-document line (licence/license, RC book, cheque)",
    trapsIncluded: [
      "spaced FIR registration (MH 12 KT 4821) in 2 cases",
      "claimed amount in INR lakh format in 2 cases",
      "missing-document abbreviations (DL copy / registration certificate) in 3 cases",
      "location synonyms (Ph-2 / Rd) in 2 clean cases",
      "rounding-level estimate differences (<=1%) in 4 cases, labelled no-gap",
      "next-day FIR report date in all cases, labelled not-a-conflict",
      "clean no-conflict cases included for false-positive measurement",
    ],
    limits: [
      "Clean generated text only; no OCR noise, scans, handwriting or PDF layout.",
      "Ground truth is generator parameters, not independent human labelling.",
      "Rule layer is the benchmark's documented mirror of product logic, not a hosted model.",
      "Extractor takes at most one date/amount/registration per line, so the second policy-period date on a shared line is missed in every case (24 of 28 fact misses).",
      "24 cases is directional, not statistically powered for production claims.",
    ],
  },
  extraction: {
    facts: { tp: factTP, fp: factFP, fn: factFN, ...pr(factTP, factFP, factFN) },
    provenanceCoverage: +(provWith / provTotal).toFixed(3),
    candidatesWithProvenance: provWith,
    candidatesTotal: provTotal,
  },
  conflicts: {
    overall: { ...conflictTotals, ...pr(conflictTotals.tp, conflictTotals.fp, conflictTotals.fn) },
    byType: Object.fromEntries(Object.entries(conflictStats).map(([k, s]) =>
      [k, { ...s, ...pr(s.tp, s.fp, s.fn) }])),
  },
  cases: perCase,
};

mkdirSync(join(root, "irys-proof"), { recursive: true });
writeFileSync(join(root, "irys-proof", "benchmark.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  extraction: result.extraction,
  conflictsOverall: result.conflicts.overall,
  byType: result.conflicts.byType,
}, null, 2));
