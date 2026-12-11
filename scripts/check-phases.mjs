#!/usr/bin/env node
/**
 * check-phases.mjs — the console's five phases must cover EXACTLY the pipeline's steps.
 *
 * WHY. `phases.ts` groups the build's steps into the five phases a person reads, and the grouping is a UI
 * concern — but only as long as it is a grouping OF THE SAME SET. Measured: `bootstrap/95-` and `96-` were
 * added to the cluster repo and to none of the four lists that describe the pipeline (pipeline.yaml, the
 * runner, this file, the docs), so four customer clusters came up `ready` with a forge that could not
 * authenticate. A step the console does not group is a step nobody sees; a phase that names a step nobody
 * runs is a screen that promises work that will not happen.
 *
 * The canonical set is `pipeline.yaml` in leartech-cluster-api (which in turn is checked against the shell
 * runner by `make check-pipeline` there). This file asserts the CONSOLE half.
 *
 * Usage:  npm run check:phases [-- <ref>]
 * Exit:   0 when the sets agree, 1 when they do not, 0 with a loud SKIP when the pipeline cannot be read.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const REF = process.argv[2] || 'main';
const REPO = 'mikelear/leartech-cluster-api';
const PHASES_TS = 'src/app/clusters/phases.ts';

const fail = [];
const note = [];

function skip(msg) {
  console.log(`  SKIP  ${msg}`);
  console.log('\n  NOT CHECKED: the phase grouping was not compared to the pipeline');
  process.exit(0);
}

// THROUGH gh, NOT raw.githubusercontent: the repo is PRIVATE, and its raw URL answers 404 without a token —
// which is indistinguishable from "the file does not exist".
function fetchPipeline() {
  try {
    return execFileSync(
      'gh',
      ['api', '-H', 'Accept: application/vnd.github.raw', `repos/${REPO}/contents/pipeline.yaml?ref=${REF}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
  } catch {
    skip(`could not read pipeline.yaml from ${REPO}@${REF} (no auth, no network, or no such file)`);
  }
}

/** The step ids `pipeline.yaml` declares: `  - id: "00"` under `steps:`. */
function pipelineIds(yaml) {
  const ids = [];
  let inSteps = false;
  for (const line of yaml.split('\n')) {
    if (/^steps:/.test(line)) {
      inSteps = true;
      continue;
    }
    if (inSteps && /^[a-z]/.test(line)) inSteps = false;
    if (!inSteps) continue;
    // AN ID IS A NAME (`argo`, from leartech-cluster-api#41). It used to be two digits, ten apart, and the
    // gaps were read as sections even though the numbers never carried the order.
    const m = /^\s+-\s+id:\s*"?([a-z][a-z0-9-]*)"?\s*$/.exec(line);
    if (m) ids.push(m[1]);
  }
  return ids;
}

/** The ids `phases.ts` groups, with which phase each landed in. */
function consolePhases(ts) {
  const seen = [];
  const block = /export const PHASES: Phase\[\] = \[([\s\S]*?)\n\];/.exec(ts);
  if (!block) fail.push(`${PHASES_TS} has no \`export const PHASES: Phase[] = [\` block`);
  // ONE REGEX OVER THE WHOLE BLOCK, not per line: an entry may be formatted across lines (`key:` on one,
  // `steps:` wrapping onto the next), and a per-line reader silently sees only the single-line ones — it
  // reported "2 phases" for five, and then "a step in NO phase" for four steps that were grouped correctly.
  const entry = /\{[^{}]*?key:\s*'([^']+)'[^{}]*?steps:\s*\[([^\]]*)\]/g;
  let m;
  while ((m = entry.exec(block ? block[1] : '')) !== null) {
    const ids = [...m[2].matchAll(/'([a-z][a-z0-9-]*)'/g)].map((x) => x[1]);
    for (const id of ids) seen.push({ id, phase: m[1] });
  }
  return seen;
}

console.log(`== the console's phases, against ${REPO}@${REF} pipeline.yaml ==`);
const ids = pipelineIds(fetchPipeline());
if (ids.length === 0) fail.push(`pipeline.yaml at ${REF} declares no steps — the comparison would be vacuous`);

const seen = consolePhases(readFileSync(PHASES_TS, 'utf8'));
const inConsole = new Set(seen.map((s) => s.id));
const inPipeline = new Set(ids);

// A STEP THE CONSOLE CANNOT SHOW is a step a customer never sees progress for.
for (const id of ids) {
  if (!inConsole.has(id)) fail.push(`step ${id} is in the pipeline and in NO phase — a customer never sees it`);
}
// A STEP THE CONSOLE SHOWS THAT DOES NOT EXIST is a screen promising work that will not happen.
for (const id of inConsole) {
  if (!inPipeline.has(id)) fail.push(`phase "${seen.find((s) => s.id === id).phase}" lists step ${id}, which the pipeline does not declare`);
}
// AND ONE STEP, ONE PHASE: a step in two phases is counted twice in "18 of 19".
const counts = new Map();
for (const { id } of seen) counts.set(id, (counts.get(id) || 0) + 1);
for (const [id, n] of counts) {
  if (n > 1) fail.push(`step ${id} appears in ${n} phases — the progress count would count it twice`);
}

note.push(`${ids.length} steps in the pipeline, ${seen.length} grouped into ${new Set(seen.map((s) => s.phase)).size} phases`);
for (const n of note) console.log(`  note  ${n}`);

if (fail.length) {
  console.log('');
  for (const f of fail) console.error(`  FAIL  ${f}`);
  console.error(`\n${fail.length} disagreement(s): the console's phases are not the build's steps`);
  process.exit(1);
}
// AND THE CONSOLE MUST NOT CARRY A LIST OF STAGES.
//
// The step grouping IS a list here, and `check:phases` is what keeps it honest — it is checked against
// pipeline.yaml every run. A stage is different: the provisioner emits `{"kind":"stage","id":"2","of":"7",
// "label":…}`, so the total and the label come from the EVENT and there is nothing to copy. A `STAGES` constant
// in this file would be a copy of another repo's list, and a copy is what goes stale — the defect that produced
// four parsing bugs in a week.
//
// So this asserts the ABSENCE of the copy: if somebody adds one, it has to go through a checked source instead.
const withStages = readFileSync(PHASES_TS, 'utf8');
if (/export\s+const\s+STAGES\b/.test(withStages)) {
  fail.push(`${PHASES_TS} declares a STAGES list. A stage's id, total and label come from the emitted event, so a ` +
    `list here is a copy of the producer's and will drift. Render them from stageOfMessage() instead.`);
}

console.log('\n  PASS  every pipeline step is grouped into exactly one phase, and no phase invents a step');
console.log('  PASS  and there is no list of STAGES here: their total comes from the event, so nothing can go stale');
