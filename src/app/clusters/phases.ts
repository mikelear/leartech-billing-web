/**
 * The cluster journey's MODEL — the part worth testing without a browser.
 *
 * WHY THIS FILE EXISTS AT ALL. A provisioning screen has one job beyond showing progress: answering "is this
 * stuck?". That question is answered by TIME, not by a percentage — and time is the one thing a UI computes for
 * itself, so it is the one thing that must be provable rather than eyeballed in a browser.
 *
 * Everything here is pure: given a cluster row and the current instant, what should the screen say. The
 * components render this and nothing else, so a rule about staleness cannot live in a template where it cannot
 * be tested.
 */

/** A cluster as leartech-cluster-api returns it (internal/store.Cluster). */
export interface Cluster {
  id: string;
  tenantId: string;
  customer: string;
  clusterName: string;
  project: string;
  number: string;
  region: string;
  zone: string;
  domain: string;
  staticIp: string;
  kubernetes?: string;
  tier?: string;
  status: ClusterStatus;
  message?: string;
  orderId?: string;
  /** The owner's address the cluster's first PlatformAdmin is seeded with. */
  adminEmail?: string;
  /** The add-on codes this cluster carries, e.g. `blockchain` (cluster-api's `store.Cluster.Features`). */
  features?: string[];
  createdAt: string;
  updatedAt: string;
}

export type ClusterStatus = 'requested' | 'provisioning' | 'ready' | 'failed';

/** One phase of the build: a name a customer can hold in their head, and the pipeline steps behind it. */
export interface Phase {
  key: string;
  name: string;
  /** The pipeline step ids, in order — `pipeline.yaml` is the source, and this is the grouping of it. */
  steps: string[];
  /**
   * What the phase costs, in minutes, as measured on real builds. Shown BEFORE the build starts (the
   * setup screen) because a wait with a shape is a wait a person will tolerate, and shown nowhere
   * afterwards: a running build reports what it did, not what it estimated.
   */
  minutes: number;
}

/**
 * THE PIPELINE'S STEPS, GROUPED INTO FIVE. The grouping is a UI concern (a JSON stream of twenty-two rows is a
 * wall), so it lives here rather than in the producer — but the STEP IDS come straight from `pipeline.yaml` in
 * leartech-cluster-api, and `PHASE_STEPS` is asserted to be exactly that list, so a step added there fails a test
 * here instead of vanishing from the screen.
 */
// A STEP IS A NAME. The ids below are the pipeline's own (`pipeline.yaml` in leartech-cluster-api), and they
// used to be `00`…`90` ten apart — which read as sections and never carried the order (60 and 65 run after
// 70). A name is what a person greps in a row, a log and a PR, and `npm run check:phases` asserts this list is
// exactly the pipeline's steps.
export const PHASES: Phase[] = [
  { key: 'foundations', name: 'Preparing the foundations', steps: ['crds', 'namespaces'], minutes: 6 },
  { key: 'platform', name: 'Bringing up the platform',
    steps: ['argo', 'eso-webhook', 'seed-secrets', 'identities', 'verify-identities', 'blockchain-pool'], minutes: 12 },
  { key: 'databases', name: 'Creating your databases',
    steps: ['worlds', 'databases', 'derive-secrets', 'cnpg-roles'], minutes: 7 },
  { key: 'services', name: 'Starting your services',
    steps: ['chain-bootstrap', 'hook-jobs', 'first-user', 'plan-first-user', 'test-data', 'gateway-clean', 'restart-workloads',
            'customer-forge-gitops', 'register-forge', 'forge-templates'], minutes: 13 },
  { key: 'prove', name: 'Proving it all works',
    steps: ['verify-oidc', 'verify-login', 'confidence'], minutes: 5 },
];

/**
 * THE STEP A FEATURE GATES. `pipeline.yaml` in leartech-cluster-api carries `feature: blockchain` on
 * `blockchain-pool` (leartech-cluster-api#60), and the cluster template's runner skips a gated step for a cluster
 * that was not sold the add-on — no run, no event, no row.
 *
 * step id -> catalogue code. `npm run check:phases` reads `feature:` from every step of pipeline.yaml and
 * requires this map to be the same set, so a gated step the console does not know about fails the check rather
 * than being counted for ever.
 */
export const FEATURE_STEPS: Record<string, string> = {
  'blockchain-pool': 'blockchain',
  'chain-bootstrap': 'blockchain',
};

/**
 * WHAT AN ADD-ON ADDS TO THE WAIT, in minutes. NOT MEASURED: no customer cluster has been built with a chain
 * node pool yet, so this is the step's own 600s timeout budget halved rather than a stopwatch reading. The one
 * number in this file that is an estimate, and it should be replaced by a measurement from the first chain build.
 */
export const FEATURE_MINUTES: Record<string, number> = { blockchain: 5 };

/** The whole build, as the setup screen promises it — for a cluster with no add-ons. */
export const TOTAL_MINUTES: number = PHASES.reduce((all, p) => all + p.minutes, 0);

/** Whether a step runs for a cluster carrying these add-ons. An ungated step runs for every cluster. */
function stepRuns(stepId: string, features: string[]): boolean {
  const needs = FEATURE_STEPS[stepId];
  return !needs || features.indexOf(needs) >= 0;
}

/**
 * THE PHASES FOR ONE CLUSTER. The five groups, with the gated steps this cluster was not sold removed and the
 * minutes those steps would have cost added when it was — so the "about N minutes" and the "N of M" the screens
 * promise are the build this cluster is actually getting.
 *
 * The five GROUPS stay five: only their steps move. A phase index is read against `PHASES` elsewhere
 * (`phaseOfStep`), so a cluster with an add-on has no sixth phase to shift the rest.
 */
export function phasesFor(features: string[] = []): Phase[] {
  const carried = (features || []).map((f) => f.trim().toLowerCase()).filter((f) => f.length > 0);
  // THE ADD-ON'S MINUTES ARE THE ADD-ON'S, NOT ITS STEPS'. An add-on can gate more than one step
  // (blockchain gates `blockchain-pool` AND `chain-bootstrap`); FEATURE_MINUTES is "what an add-on
  // adds to the wait", keyed by the add-on, so it is charged ONCE — against the phase of that
  // add-on's first gated step — or the promise would grow by five minutes for every step a new
  // add-on happens to need.
  const priced = new Set<string>();
  return PHASES.map((p) => {
    const gated = p.steps.filter((s) => FEATURE_STEPS[s] && stepRuns(s, carried));
    let minutes = 0;
    for (const s of gated) {
      const code = FEATURE_STEPS[s];
      if (priced.has(code)) {
        continue;
      }
      priced.add(code);
      minutes += FEATURE_MINUTES[code] || 0;
    }
    return { ...p, steps: p.steps.filter((s) => stepRuns(s, carried)), minutes: p.minutes + minutes };
  });
}

/** Every step id one cluster actually runs, in build order. */
export function stepsFor(features: string[] = []): string[] {
  return phasesFor(features).reduce<string[]>((all, p) => all.concat(p.steps), []);
}

/** The whole build in minutes for a cluster carrying these add-ons. */
export function totalMinutesFor(features: string[] = []): number {
  return phasesFor(features).reduce((all, p) => all + p.minutes, 0);
}

/**
 * clusterNameFor and domainFor are the two derivations the customer is SHOWN rather than asked for.
 * The project id, its number and the reserved address are the build's output — a customer cannot know
 * them — and the address follows from the name, so a field for it only invited an error.
 */
export function clusterNameFor(customer: string): string {
  return customer ? 'sp-' + customer + '-gke' : 'sp-…-gke';
}

/**
 * domainFor is the address the cluster answers on: <customer>.<baseDomain>.
 *
 * THE BASE DOMAIN IS A CLUSTER FACT, NOT A CONSTANT HERE. It arrives in the runtime config
 * (api.conf.json `baseDomain`, rendered by this chart; its one declaration for the estate is
 * BASE_DOMAIN in the provisioner's env, which is what Terraform creates the DNS zone for). It is
 * a REQUIRED argument for that reason: a default in this file would be a second spelling of the
 * estate's suffix, and the screen and the build agreeing only by coincidence is exactly what
 * this replaces.
 *
 * Empty when either part is missing — the caller then shows nothing rather than inventing an
 * address, and the create call omits `domain` so cluster-api derives it from the same place.
 */
export function domainFor(customer: string, baseDomain: string): string {
  return customer && baseDomain ? customer + '.' + baseDomain : '';
}

/** Every step id, in build order. The pipeline's order, not alphabetical: a customer reads it downwards. */
export const PHASE_STEPS: string[] = PHASES.reduce<string[]>((all, p) => all.concat(p.steps), []);

/** Which phase a step belongs to, or -1 when the id is unknown (a step added upstream and not grouped yet). */
export function phaseOfStep(stepId: string): number {
  return PHASES.findIndex((p) => p.steps.indexOf(stepId) >= 0);
}

/**
 * stepIdFromMessage pulls a pipeline step NAME out of the free-text `message` the provisioner writes, when there is
 * one. Deliberately conservative: an unrecognised message yields null and the screen falls back to the phase,
 * rather than guessing a step and appearing to know something it does not.
 */
export function stepIdFromMessage(message: string | undefined): string | null {
  if (!message) {
    return null;
  }
  // A STEP IS A NAME (`step argo: bringing up the platform`), so the reader takes the word after `step` and
  // checks it against the pipeline's own ids. A name it does not know yields null, which is the honest
  // answer: the screen then falls back to the phase rather than guessing a position.
  // `\bstep` matches at the start of the string as well as after a space, so no `^|` alternative is needed —
  // and the `^|` form was a real bug: with it, `^` matched FIRST and the group captured the word "step".
  const m = /\bstep\s+([a-z][a-z0-9-]*)\b/i.exec(message);
  const id = m ? m[1].toLowerCase() : null;
  return id && PHASE_STEPS.indexOf(id) >= 0 ? id : null;
}

/**
 * progressFor is how far the build has got: the phase index the row's status implies, plus (during
 * `provisioning`) the STEP when the producer named one.
 *
 * `requested` is progress 0 with no step: a row in that state has nothing built at all, and showing it as "phase 1
 * in progress" would claim work that has not started.
 */
export interface Progress {
  /** 0..PHASES.length — the number of phases settled. `PHASES.length` means all of them. */
  settledPhases: number;
  /** The phase running now, or -1 when nothing is running (requested, ready, failed). */
  currentPhase: number;
  /** Steps settled across the whole build, and the total. */
  stepsDone: number;
  stepsTotal: number;
}

export function progressFor(c: Pick<Cluster, 'status' | 'message' | 'features'>): Progress {
  // THE STEPS THIS CLUSTER RUNS, not every step the pipeline declares: a gated step runs only for a cluster
  // sold its add-on, so counting it here would leave a build that is finished sitting at "21 of 22" for ever.
  const steps = stepsFor(c.features || []);
  const stepsTotal = steps.length;
  switch (c.status) {
    case 'requested':
      return { settledPhases: 0, currentPhase: -1, stepsDone: 0, stepsTotal };
    case 'ready':
      return { settledPhases: PHASES.length, currentPhase: -1, stepsDone: stepsTotal, stepsTotal };
    case 'failed': {
      // A failure is somewhere specific when the producer named the step — and that is the whole value of the
      // message. Without one, it failed "during" nothing the screen can point at, so no phase is claimed as done.
      const id = stepIdFromMessage(c.message);
      const phase = id ? phaseOfStep(id) : 0;
      const done = id ? steps.indexOf(id) : 0;
      return { settledPhases: phase, currentPhase: -1, stepsDone: done, stepsTotal };
    }
    case 'provisioning':
    default: {
      // While running, the furthest thing known is the step the message named. Absent one, the first unsettled
      // phase is "now" — which is right for a build that has just started and is honest for one whose message we
      // cannot read.
      const id = stepIdFromMessage(c.message);
      if (id) {
        const idx = steps.indexOf(id);
        return {
          settledPhases: phaseOfStep(id),
          currentPhase: phaseOfStep(id),
          stepsDone: idx,
          stepsTotal,
        };
      }
      return { settledPhases: 0, currentPhase: 0, stepsDone: 0, stepsTotal };
    }
  }
}

/**
 * THE TICKER'S STATE — the answer to "is anything happening?".
 *
 * Two clocks, and they are different:
 *   - the LOCAL clock ticks every second whatever the server is doing, so the page never looks frozen;
 *   - the SERVER timestamp (`updatedAt`) says whether the BUILD is moving.
 *
 * The second is what makes this honest. A page that only animates is a lie when the build has died; a page that
 * only shows a server timestamp looks dead between steps, which happen minutes apart. So both are shown, and when
 * the server timestamp goes quiet for too long the ticker says so in those words rather than pretending.
 *
 * `staleAfterMs` is 180s: the longest legitimate gap measured on a real cluster is `20-argo.sh` at ~4m20s, and
 * that step updates once when it finishes — so 180s is deliberately longer than "a slow step" and shorter than
 * "somebody should look".
 */
export const STALE_AFTER_MS = 180_000;

export interface Ticker {
  /** The line to show: the producer's own sentence, or a status-derived fallback. */
  label: string;
  /** Milliseconds since the server last wrote this row. */
  sinceMs: number;
  /** True when the build has gone quiet for longer than STALE_AFTER_MS while claiming to be running. */
  stale: boolean;
  /** A short, honest sentence for the stale case; empty otherwise. */
  staleNote: string;
}

export function tickerFor(c: Pick<Cluster, 'status' | 'message' | 'updatedAt'>, nowMs: number): Ticker {
  // AN UNPARSEABLE TIMESTAMP IS "WE DO NOT KNOW", which reads as 0 rather than as NaN or as a vast number of
  // seconds. A clock that shows NaN is worse than one that shows nothing: it looks like the build broke it.
  const parsed = Date.parse(c.updatedAt);
  const sinceMs = Number.isFinite(parsed) ? Math.max(0, nowMs - parsed) : 0;
  const running = c.status === 'provisioning' || c.status === 'requested';
  const stale = running && sinceMs > STALE_AFTER_MS;
  return {
    label: (c.message && c.message.trim()) || defaultLabel(c.status),
    sinceMs,
    stale,
    staleNote: stale
      ? 'No update for ' + humanise(sinceMs) + ' — still running. Long steps (Argo at ~4 minutes) are normal.'
      : '',
  };
}

function defaultLabel(status: ClusterStatus): string {
  switch (status) {
    case 'requested':
      return 'Queued — nothing has been built yet.';
    case 'provisioning':
      return 'Building.';
    case 'ready':
      return 'Your cluster is ready.';
    case 'failed':
      return 'The build stopped. The reason is below.';
    default:
      return 'Unknown state.';
  }
}

/** humanise turns a duration into the shortest thing a person reads without converting: `14s`, `3m 20s`, `2h`. */
export function humanise(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) {
    return s + 's';
  }
  const m = Math.floor(s / 60);
  if (m < 60) {
    const rem = s % 60;
    return rem === 0 ? m + 'm' : m + 'm ' + rem + 's';
  }
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}

/** Whether the journey should keep polling: a settled cluster is polled once more and then left alone. */
export function isSettled(status: ClusterStatus): boolean {
  return status === 'ready' || status === 'failed';
}

/**
 * WHOSE PROBLEM A STOPPED BUILD IS, and what a person can do about it — the second thing a failed screen has to
 * say, after the reason. A page that says "needs attention" while every step reads "waiting" tells a customer
 * their hour produced nothing, which for the known failures is not true.
 */
export type Fault = 'us' | 'you' | 'unknown';

export interface Failure {
  /** The sentence that LEADS the screen: plain words, no log line, no status word. */
  headline: string;
  /** What happened, in one or two sentences a person can act on. */
  why: string;
  fault: Fault;
  /** "Our fault." / "Needs you." / "We are looking." — the framing the headline implies. */
  faultNote: string;
  /** The pipeline step the build stopped at, when the row names one. */
  stepId: string | null;
  /** True when the container was STOPPED (killed), which is not a failing check. */
  killed: boolean;
  /** The machine facts, small: "OOMKilled · exit 137 · 2Gi limit". Empty when unknown. */
  meta: string;
  /** The row's own line, when the screen cannot classify it — better than swallowing the producer's words. */
  detail: string;
  /** What the screen offers: re-run the step, fix something, or wait. */
  action: 'rerun' | 'fix' | 'wait';
}

/**
 * failureFor reads the row's one line and returns the failure as a person needs it. Pure, so every shape this
 * console has actually produced is a test rather than a screenshot.
 *
 * THE SHAPES, all taken from real runs: a container killed for memory (customer8's step 90); a build that could
 * not be created; a request that never reached the service for want of a token; something a previous attempt
 * left behind in DNS or a project; and the honest unknown, where the row named no step at all.
 */
export function failureFor(c: Pick<Cluster, 'status' | 'message'>): Failure | null {
  if (c.status !== 'failed') {
    return null;
  }
  const msg = c.message || '';
  const stepId = stepIdFromMessage(msg);

  if (/killed for memory|oomkilled/i.test(msg)) {
    const exit = /exit\s+(\d+)/i.exec(msg);
    const limit = /(-?\d+(?:\.\d+)?\s?(?:Gi|Mi|G|M))\s+limit/i.exec(msg);
    const meta = ['OOMKilled'];
    if (exit) {
      meta.push('exit ' + exit[1]);
    }
    if (limit) {
      meta.push(limit[1] + ' limit');
    }
    return {
      killed: true,
      stepId,
      detail: '',
      meta: meta.join(' · '),
      fault: 'us',
      action: 'rerun',
      faultNote: 'Our fault, and nothing is needed from you.',
      headline: 'The last step was killed for memory — your cluster is built and running',
      why:
        'Everything up to your repo and Argo finished. The step that proves the platform works was stopped ' +
        'before it could finish, so there is no failing check to show. Your cluster was not touched by it.',
    };
  }

  if (/could not start the build/i.test(msg)) {
    return {
      killed: false,
      stepId,
      detail: '',
      meta: '',
      fault: 'us',
      action: 'rerun',
      faultNote: 'Our fault.',
      headline: 'The build could not be started',
      why:
        'The service could not create the build, so nothing was created and nothing was charged. Starting ' +
        'again is safe.',
    };
  }

  if (/token|unauthoriz|forbidden|\b401\b|\b403\b/i.test(msg)) {
    return {
      killed: false,
      stepId,
      detail: '',
      meta: '',
      fault: 'us',
      action: 'rerun',
      faultNote: 'Our fault — nothing you did caused this.',
      headline: 'The build was refused before it started',
      why:
        'The request never reached the build service, so there is no build to show. Signing in again and ' +
        'retrying is safe.',
    };
  }

  if (/already exists|already in use|in your dns|quota exceeded/i.test(msg)) {
    return {
      killed: false,
      stepId,
      detail: '',
      meta: '',
      fault: 'you',
      action: 'fix',
      faultNote: 'Needs you.',
      headline: 'Something a previous attempt left behind has to be removed first',
      why:
        'A name, a project or a quota from an earlier attempt is still in the way. The line above names it; ' +
        'once it is gone the build can run from where it stopped.',
    };
  }

  // A STEP IS A REASON. The row wrote `step hook-jobs — FAIL a cluster step failed — run-all.sh says which and
  // how to resume`, and the console had the step in hand but fell through to "the row did not name a reason",
  // which reads as "we do not know" when what we know is precisely WHERE. A step that failed stopped the build
  // by design (the runner does not continue past a FAIL), so this is ours to rerun, from that step.
  if (stepId) {
    return {
      killed: false,
      stepId,
      meta: '',
      detail: msg.trim(),
      fault: 'us',
      action: 'rerun',
      faultNote: 'Our fault, and nothing is needed from you.',
      headline: 'The build stopped at "' + stepId + '"',
      why:
        'The build stops at the first step that fails rather than carrying on and failing later somewhere ' +
        'that names neither. The FAIL line above is the reason; starting again resumes from this step.',
    };
  }

  return {
    killed: false,
    stepId,
    meta: '',
    detail: msg.trim(),
    fault: 'unknown',
    action: 'wait',
    faultNote: 'We are looking — nothing is needed from you.',
    headline: 'The build stopped and the row did not name a reason',
    why:
      'We have the build log and we are reading it. If this is yours, we will come back to you rather than ' +
      'ask you to retry something we cannot explain.',
  };
}

/**
 * THE FIRST THIRD OF A BUILD, which the screen did not model.
 *
 * A build is two halves: the PROVISIONER (project, billing, APIs, terraform, DNS, the repo — seven stages, about
 * fifteen minutes) and then the BOOTSTRAP (the 21 steps). The screen counted only the second half, so for the
 * first third of every build it said "0 of 21" while a great deal was happening — measured on sp-customer14,
 * where the row was on `stage 5b/7: RBAC` and the screen showed zero of twenty-one.
 *
 * TWO MEASURES, NEVER BLENDED. Before the first step, the only true statement is "stage 2 of 7 of preparing the
 * foundations". After it, the only true statement is "6 of 21 steps". A screen that adds them up is inventing a
 * denominator, which is what the old one did with three at once.
 */
export interface Stage {
  /** The stage number, as the provisioner prints it ("2"). */
  id: string;
  /** What it is out of ("7"). Empty when the producer did not say, which the screen renders honestly. */
  of: string;
  /** The human half — "project, billing, APIs, state bucket". */
  label: string;
}

/**
 * stageOfMessage reads a stage out of the row's line, when the row carries one.
 *
 * TWO SHAPES, both produced by cluster-api's `feedback.StageBegan`:
 *
 *   the build is at stage 2/7: project, billing, APIs, state bucket     (before any step has begun)
 *   step argo: stage 5b/7: RBAC — who the person who just logged in IS   (inside a step)
 *
 * The `of` and the `label` come from the EVENT, so there is no list here to go stale — the console never has to
 * know how many stages a build has, which is the property the step list cannot have (it is a grouping, and it
 * must be checked against the pipeline; see `npm run check:phases`).
 */
export function stageOfMessage(message: string | undefined): Stage | null {
  if (!message) {
    return null;
  }
  const m = /\bstage\s+([0-9]+[a-z]?)\s*\/\s*([0-9]+)\s*:?\s*([^\n]*)$/i.exec(message);
  if (!m) {
    return null;
  }
  return { id: m[1], of: m[2], label: (m[3] || '').trim() };
}

/**
 * A step name the console does not RECOGNISE is still worth showing verbatim: a silent reset to "0 of 21" is how
 * a working build looked stalled. This returns the producer's own sentence when it names a step the grouping does
 * not know, and null when the message is one the screen can place.
 */
export function unknownStepLine(message: string | undefined): string | null {
  if (!message) {
    return null;
  }
  const m = /\bstep\s+([a-z0-9][a-z0-9-]*)\b/i.exec(message);
  if (!m) {
    return null;
  }
  return PHASE_STEPS.indexOf(m[1].toLowerCase()) >= 0 ? null : message.trim();
}
