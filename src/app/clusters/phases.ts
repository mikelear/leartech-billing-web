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
}

/**
 * THE NINETEEN STEPS, GROUPED INTO FIVE. The grouping is a UI concern (a JSON stream of nineteen rows is a wall),
 * so it lives here rather than in the producer — but the STEP IDS come straight from `pipeline.yaml` in
 * leartech-cluster-api, and `PHASE_STEPS` is asserted to be exactly that list, so a step added there fails a test
 * here instead of vanishing from the screen.
 */
export const PHASES: Phase[] = [
  { key: 'foundations', name: 'Preparing the foundations', steps: ['00', '10'] },
  { key: 'platform', name: 'Bringing up the platform', steps: ['20', '22', '70', '60', '65'] },
  { key: 'databases', name: 'Creating your databases', steps: ['25', '78', '31', '24'] },
  { key: 'services', name: 'Starting your services', steps: ['26', '75', '80', '85', '87'] },
  { key: 'prove', name: 'Proving it all works', steps: ['88', '89', '90'] },
];

/** Every step id, in build order. The pipeline's order, not alphabetical: a customer reads it downwards. */
export const PHASE_STEPS: string[] = PHASES.reduce<string[]>((all, p) => all.concat(p.steps), []);

/** Which phase a step belongs to, or -1 when the id is unknown (a step added upstream and not grouped yet). */
export function phaseOfStep(stepId: string): number {
  return PHASES.findIndex((p) => p.steps.indexOf(stepId) >= 0);
}

/**
 * stepIdFromMessage pulls a pipeline step id out of the free-text `message` the provisioner writes, when there is
 * one. Deliberately conservative: an unrecognised message yields null and the screen falls back to the phase,
 * rather than guessing a step and appearing to know something it does not.
 */
export function stepIdFromMessage(message: string | undefined): string | null {
  if (!message) {
    return null;
  }
  const m = /(?:^|\bstep\s+)(\d\d)\b/i.exec(message);
  const id = m ? m[1] : null;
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

export function progressFor(c: Pick<Cluster, 'status' | 'message'>): Progress {
  const stepsTotal = PHASE_STEPS.length;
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
      const done = id ? PHASE_STEPS.indexOf(id) : 0;
      return { settledPhases: phase, currentPhase: -1, stepsDone: done, stepsTotal };
    }
    case 'provisioning':
    default: {
      // While running, the furthest thing known is the step the message named. Absent one, the first unsettled
      // phase is "now" — which is right for a build that has just started and is honest for one whose message we
      // cannot read.
      const id = stepIdFromMessage(c.message);
      if (id) {
        const idx = PHASE_STEPS.indexOf(id);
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
