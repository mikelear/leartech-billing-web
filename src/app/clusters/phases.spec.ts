import {
  ClusterStatus,
  FEATURE_MINUTES,
  FEATURE_STEPS,
  PHASES,
  PHASE_STEPS,
  STALE_AFTER_MS,
  TOTAL_MINUTES,
  failureFor,
  phasesFor,
  stepsFor,
  totalMinutesFor,
  humanise,
  stageOfMessage,
  unknownStepLine,
  isSettled,
  phaseOfStep,
  progressFor,
  stepIdFromMessage,
  tickerFor,
} from './phases';

/** A cluster row with only the fields these rules read, so a test says what it is about. */
function row(over: Partial<{ status: ClusterStatus; message: string; updatedAt: string; createdAt: string }> = {}) {
  const now = new Date('2026-12-01T14:10:00Z').getTime();
  return {
    status: 'provisioning' as ClusterStatus,
    message: '',
    createdAt: new Date(now - 14 * 60_000).toISOString(),
    updatedAt: new Date(now - 5_000).toISOString(),
    ...over,
  };
}

const NOW = new Date('2026-12-01T14:10:00Z').getTime();

describe('phases', () => {
  /**
   * THE STEP LIST IS THE PIPELINE'S. `pipeline.yaml` in leartech-cluster-api has 25 steps; this is that list in
   * build order. A step added upstream and not grouped here disappears from the screen silently — which is the
   * failure this literal exists to catch, so it is stated twice (the list, and the count).
   */
  it('groups exactly the pipeline\'s twenty-five steps, once each, in build order', () => {
    // THE IDS ARE NAMES (leartech-cluster-api#41). They were '00'…'90' ten apart, which read as sections and
    // never carried the order — 60 and 65 run after 70 — so the number was a label that looked like an order.
    // Build order, which is what the screen renders, not the order they happen to be declared in.
    expect(PHASE_STEPS).toEqual([
      'crds', 'namespaces',
      'argo', 'eso-webhook', 'seed-secrets', 'identities', 'verify-identities', 'blockchain-pool',
      'worlds', 'databases', 'derive-secrets', 'cnpg-roles',
      'chain-bootstrap', 'hook-jobs', 'first-user', 'plan-first-user', 'test-data', 'gateway-clean', 'restart-workloads',
      'customer-forge-gitops', 'register-forge', 'forge-templates',
      'verify-oidc', 'verify-login', 'confidence',
    ]);
    expect(PHASE_STEPS.length).toBe(25);
    expect(new Set(PHASE_STEPS).size).toBe(25);
    expect(PHASES.length).toBe(5);
    // Every phase has work in it: an empty phase is a row on the screen that can never light up.
    PHASES.forEach((p) => expect(p.steps.length).toBeGreaterThan(0));
  });

  /**
   * A GATED STEP IS STILL A STEP. `blockchain-pool` is in `PHASE_STEPS` — it is in pipeline.yaml, so it has to be
   * grouped — and whether ONE cluster runs it is a separate question that `FEATURE_STEPS` answers.
   */
  it('groups the feature-gated steps, and names the add-on that gates them', () => {
    expect(FEATURE_STEPS['blockchain-pool']).toBe('blockchain');
    expect(FEATURE_STEPS['chain-bootstrap']).toBe('blockchain');
    expect(PHASE_STEPS).toContain('chain-bootstrap');
    expect(phaseOfStep('chain-bootstrap')).toBeGreaterThanOrEqual(0);
    expect(PHASE_STEPS).toContain('blockchain-pool');
    expect(phaseOfStep('blockchain-pool')).toBeGreaterThanOrEqual(0);
    // And the screen still reads its name out of a producer message like any other step.
    expect(stepIdFromMessage('step blockchain-pool waiting for a Ready node')).toBe('blockchain-pool');
  });

  /**
   * THE SCREEN COUNTS THE BUILD THIS CLUSTER IS GETTING. A cluster that was not sold the add-on never runs the
   * gated step, so counting them leaves a finished build short of its total for ever.
   */
  describe('phasesFor / stepsFor', () => {
    it('leaves the gated step out of a cluster that does not carry the add-on', () => {
      expect(stepsFor()).toEqual(PHASE_STEPS.filter((s) => s !== 'blockchain-pool' && s !== 'chain-bootstrap'));
      expect(stepsFor([])).not.toContain('blockchain-pool');
      expect(stepsFor([])).not.toContain('chain-bootstrap');
      // TWO gated steps for the one add-on: both leave the list, and the add-on's minutes are charged
      // ONCE (asserted below) — a promise per step would drift with every step an add-on grows.
      expect(phasesFor().reduce((all, p) => all + p.steps.length, 0)).toBe(PHASE_STEPS.length - 2);
      // THE BASE WAIT IS UNCHANGED by the add-on existing: `TOTAL_MINUTES` is the no-add-ons promise (43).
      expect(totalMinutesFor()).toBe(TOTAL_MINUTES);
    });

    it('puts the gated step in the phases, and in the minutes, of a cluster that does', () => {
      const withChain = phasesFor(['blockchain']);
      expect(stepsFor(['blockchain'])).toEqual(PHASE_STEPS);
      expect(withChain.reduce((all, p) => all + p.steps.length, 0)).toBe(PHASE_STEPS.length);
      // Five groups either way: only the steps move, so no phase index the rest of the file reads shifts.
      expect(withChain.length).toBe(PHASES.length);
      expect(withChain.map((p) => p.key)).toEqual(PHASES.map((p) => p.key));
      expect(totalMinutesFor(['blockchain'])).toBe(TOTAL_MINUTES + FEATURE_MINUTES['blockchain']);
    });

    it('prices the add-on only against the phase its step is in', () => {
      const platform = PHASES.findIndex((p) => p.steps.indexOf('blockchain-pool') >= 0);
      const withChain = phasesFor(['blockchain']);
      expect(withChain[platform].minutes).toBe(PHASES[platform].minutes + FEATURE_MINUTES['blockchain']);
      withChain.forEach((p, i) => {
        if (i !== platform) {
          expect(p.minutes).toBe(PHASES[i].minutes);
        }
      });
    });

    it('ignores an empty or unknown code rather than inventing a feature', () => {
      expect(stepsFor(['', '  ', 'no-such-addon'])).toEqual(stepsFor([]));
      expect(totalMinutesFor(['no-such-addon'])).toBe(TOTAL_MINUTES);
    });
  });

  it('finds a step\'s phase, and -1 for an id it does not know', () => {
    expect(phaseOfStep('crds')).toBe(0);
    expect(phaseOfStep('argo')).toBe(1);
    expect(phaseOfStep('derive-secrets')).toBe(2);
    expect(phaseOfStep('hook-jobs')).toBe(3);
    expect(phaseOfStep('confidence')).toBe(4);
    // An ungrouped id is NOT silently given a phase: the caller falls back to the phase it is already on.
    expect(phaseOfStep('no-such-step')).toBe(-1);
  });

  it('reads a step id out of the producer\'s message, and refuses to guess', () => {
    expect(stepIdFromMessage('step hook-jobs: running provisioning jobs')).toBe('hook-jobs');
    expect(stepIdFromMessage('step restart-workloads: restarting')).toBe('restart-workloads');
    // Case-insensitive, and the name must be one the pipeline declares.
    expect(stepIdFromMessage('Step Confidence: the estate suites')).toBe('confidence');
    // No id, an unknown id, or no message at all: null, so the screen falls back rather than inventing a step.
    expect(stepIdFromMessage('creating the repo, deploy key and config/')).toBeNull();
    expect(stepIdFromMessage('step no-such-step not a real step')).toBeNull();
    expect(stepIdFromMessage('')).toBeNull();
    expect(stepIdFromMessage(undefined)).toBeNull();
  });

  describe('progressFor', () => {
    it('claims nothing for a cluster that has not started', () => {
      const p = progressFor({ status: 'requested' });
      expect(p.settledPhases).toBe(0);
      expect(p.currentPhase).toBe(-1);
      expect(p.stepsDone).toBe(0);
    });

    it('counts every step when ready', () => {
      const p = progressFor({ status: 'ready' });
      expect(p.settledPhases).toBe(PHASES.length);
      expect(p.currentPhase).toBe(-1);
      // 23: the pipeline's 25 less the TWO gated steps (blockchain-pool, chain-bootstrap) a cluster
      // without the add-on never runs.
      expect(p.stepsDone).toBe(23);
      expect(p.stepsTotal).toBe(23);
    });

    it('counts the gated steps for a cluster that carries the add-on', () => {
      const p = progressFor({ status: 'ready', features: ['blockchain'] });
      expect(p.stepsDone).toBe(25);
      expect(p.stepsTotal).toBe(25);
    });

    it('counts the steps of the cluster at hand, not of the pipeline', () => {
      const plain = progressFor({ status: 'provisioning', message: 'step worlds waiting for postgres' });
      const chained = progressFor({ status: 'provisioning', message: 'step worlds waiting for postgres', features: ['blockchain'] });
      // `worlds` runs after the gated step, so it is one step further along in the cluster that has it — and the
      // finished count still reaches the total in both.
      expect(chained.stepsDone).toBe(plain.stepsDone + 1);
      expect(plain.stepsTotal).toBe(23);
      expect(chained.stepsTotal).toBe(25);
    });

    it('points at the named step while provisioning', () => {
      const p = progressFor({ status: 'provisioning', message: 'step derive-secrets deriving connection strings' });
      expect(phaseOfStep('derive-secrets')).toBe(2);
      expect(p.currentPhase).toBe(2);
      expect(p.settledPhases).toBe(2);
      // The index in THIS cluster's steps — a cluster with no add-on does not count the gated step.
      expect(p.stepsDone).toBe(stepsFor().indexOf('derive-secrets'));
    });

    it('starts at the first phase when the message names no step', () => {
      const p = progressFor({ status: 'provisioning', message: 'creating the repo and deploy key' });
      expect(p.currentPhase).toBe(0);
      expect(p.settledPhases).toBe(0);
    });

    it('stops where the failure says, not at the end', () => {
      const p = progressFor({ status: 'failed', message: 'step verify-oidc verify-oidc-clients exited non-zero' });
      expect(p.currentPhase).toBe(-1);
      expect(p.settledPhases).toBe(4);
      expect(p.stepsDone).toBe(stepsFor().indexOf('verify-oidc'));
    });

    it('does not claim a phase for a failure with no named step', () => {
      const p = progressFor({ status: 'failed', message: 'the build stopped' });
      expect(p.settledPhases).toBe(0);
      expect(p.stepsDone).toBe(0);
    });
  });

  describe('the ticker', () => {
    /**
     * THE PAGE MUST NOT LOOK FROZEN, AND MUST NOT LIE. A local clock always moves; the server timestamp says
     * whether the BUILD is moving. Both, or the screen is either dead-looking or dishonest.
     */
    it('shows the producer\'s own sentence, and falls back to the status when there is none', () => {
      expect(tickerFor(row({ message: 'step derive-secrets deriving connection strings' }), NOW).label).toBe(
        'step derive-secrets deriving connection strings',
      );
      expect(tickerFor(row({ message: '' }), NOW).label).toBe('Building.');
      expect(tickerFor(row({ status: 'requested', message: '' }), NOW).label).toContain('Queued');
      expect(tickerFor(row({ status: 'ready', message: '' }), NOW).label).toContain('ready');
    });

    it('counts from the SERVER timestamp, so a stuck build is visible', () => {
      const t = tickerFor(row({ updatedAt: new Date(NOW - 90_000).toISOString() }), NOW);
      expect(t.sinceMs).toBe(90_000);
      expect(t.stale).toBe(false);
    });

    it('says so, in words, when the build has gone quiet for longer than a long step', () => {
      const t = tickerFor(row({ updatedAt: new Date(NOW - STALE_AFTER_MS - 1000).toISOString() }), NOW);
      expect(t.stale).toBe(true);
      expect(t.staleNote).toContain('still running');
      // It names the slow step rather than just apologising: 4 minutes on Argo is normal and saying so pre-empts
      // the support ticket.
      expect(t.staleNote).toContain('Argo');
    });

    it('never calls a settled cluster stale, however old the row is', () => {
      const day = 24 * 60 * 60 * 1000;
      for (const status of ['ready', 'failed'] as const) {
        const t = tickerFor(row({ status, updatedAt: new Date(NOW - day).toISOString() }), NOW);
        expect(t.stale).toBe(false);
        expect(t.staleNote).toBe('');
      }
    });

    it('survives a timestamp it cannot parse instead of showing NaN', () => {
      const t = tickerFor(row({ updatedAt: 'not a date' }), NOW);
      // An unparseable timestamp is "we do not know", which must read as a quiet ticker rather than as NaN or as
      // an enormous number of seconds.
      expect(Number.isNaN(t.sinceMs)).toBe(false);
      expect(t.sinceMs).toBe(0);
      expect(t.stale).toBe(false);
    });
  });

  describe('humanise', () => {
    it('reads as a duration a person does not have to convert', () => {
      expect(humanise(0)).toBe('0s');
      expect(humanise(14_000)).toBe('14s');
      expect(humanise(59_400)).toBe('59s');
      expect(humanise(60_000)).toBe('1m');
      expect(humanise(200_000)).toBe('3m 20s');
      expect(humanise(2 * 60 * 60 * 1000)).toBe('2h 0m');
      expect(humanise(-5000)).toBe('0s');
    });
  });

  /**
   * THE FAILED SCREEN'S CONTENT, for every shape this console has actually produced. The row is one line of free
   * text from the producer, and the page has to turn it into a headline, an owner and a next step — so the shapes
   * are assertions here rather than screenshots.
   */
  describe('failureFor', () => {
    // customer8's step 90, exactly as cluster-api now writes it.
    const KILLED =
      'step confidence — the build was killed for memory: it exceeded its 2Gi limit (OOMKilled, exit 137)';

    it('leads with the kill, names the limits, and does not blame the customer', () => {
      const f = failureFor(row({ status: 'failed', message: KILLED }));
      expect(f).not.toBeNull();
      expect(f!.killed).toBe(true);
      expect(f!.fault).toBe('us');
      expect(f!.action).toBe('rerun');
      expect(f!.headline).toContain('killed for memory');
      expect(f!.headline).toContain('built and running');
      expect(f!.meta).toBe('OOMKilled · exit 137 · 2Gi limit');
      expect(f!.stepId).toBe('confidence');
      expect(f!.faultNote).toContain('nothing is needed from you');
    });

    it('says 22 of 23 for that row, because the message names the step', () => {
      const p = progressFor(row({ status: 'failed', message: KILLED }));
      // 22 of 23: `confidence` is the LAST step, so a failure there is the twenty-second settled.
      expect(p.stepsDone).toBe(22);
      expect(p.stepsTotal).toBe(23);
      expect(p.settledPhases).toBe(4);
    });

    // customer16's row, exactly as cluster-api wrote it, with the failing step named and NO recognised cause.
    const STOPPED =
      'step hook-jobs — FAIL a cluster step failed — run-all.sh says which and how to resume (exit 1, at stage 7/7)';

    it('names the step it stopped at instead of saying it has no reason', () => {
      const f = failureFor(row({ status: 'failed', message: STOPPED }));
      expect(f!.stepId).toBe('hook-jobs');
      expect(f!.headline).toContain('hook-jobs');
      expect(f!.headline).not.toContain('did not name a reason');
      expect(f!.fault).toBe('us');
      expect(f!.action).toBe('rerun');
    });

    it('still says it has no reason when the row names no step at all', () => {
      const f = failureFor(row({ status: 'failed', message: 'FAIL a cluster step failed (exit 1)' }));
      expect(f!.fault).toBe('unknown');
      expect(f!.headline).toContain('did not name a reason');
      expect(f!.action).toBe('wait');
    });

    it('does not read a suite tally as a reason', () => {
      const f = failureFor(row({ status: 'failed', message: 'gateway PASS 2 FAIL 0 SKIP 5 (success=True)' }));
      expect(f!.fault).toBe('unknown');
      expect(f!.stepId).toBeNull();
      expect(f!.action).toBe('wait');
    });

    it('calls a build that never started ours', () => {
      const f = failureFor(row({ status: 'failed', message: 'could not start the build (job sp-acme-gke-1): 409' }));
      expect(f!.fault).toBe('us');
      expect(f!.headline).toContain('could not be started');
    });

    it('calls a refused token ours, and says so in those words', () => {
      const f = failureFor(row({ status: 'failed', message: 'a bearer token is required' }));
      expect(f!.fault).toBe('us');
      expect(f!.faultNote).toContain('nothing you did');
    });

    it('calls a leftover project or name the customer’s to clear', () => {
      const f = failureFor(row({ status: 'failed', message: 'customer8.shipproven.com already exists in your DNS' }));
      expect(f!.fault).toBe('you');
      expect(f!.action).toBe('fix');
    });

    it('never invents a failure for a cluster that has not failed', () => {
      expect(failureFor(row({ status: 'ready' }))).toBeNull();
      expect(failureFor(row({ status: 'provisioning' }))).toBeNull();
      expect(failureFor(row({ status: 'requested' }))).toBeNull();
    });

    it('is never empty, whatever the row carried', () => {
      for (const message of ['', 'done', '\u001b[1mFAIL\u001b[0m gh is not on PATH']) {
        const f = failureFor(row({ status: 'failed', message }));
        expect(f!.headline.length).toBeGreaterThan(10);
        expect(f!.why.length).toBeGreaterThan(20);
        expect(f!.faultNote.length).toBeGreaterThan(5);
      }
    });
  });

  /**
   * THE FIRST HALF OF A BUILD, as a model rather than a phrase. These are the shapes a real row carried on
   * sp-customer14, where the screen said "0 of 21" while the build was on stage 5b/7.
   */
  describe('stageOfMessage', () => {
    it('reads the stage before any step has begun', () => {
      const s = stageOfMessage('the build is at stage 2/7: project, billing, APIs, state bucket');
      expect(s).toEqual({ id: '2', of: '7', label: 'project, billing, APIs, state bucket' });
    });

    it('reads a stage INSIDE a step, with the sub-stage suffix', () => {
      const s = stageOfMessage('step argo: stage 5b/7: RBAC — who the person who just logged in IS');
      expect(s).toEqual({ id: '5b', of: '7', label: 'RBAC — who the person who just logged in IS' });
    });

    it('has nothing to say about a message with no stage', () => {
      expect(stageOfMessage('the build has started: creating the project')).toBeNull();
      expect(stageOfMessage('')).toBeNull();
      expect(stageOfMessage(undefined)).toBeNull();
    });

    it('carries its own total, so the console needs no list of stages', () => {
      // This is the property the STEP list cannot have (it is a grouping, checked against the pipeline). A stage's
      // denominator comes from the producer, so there is nothing here to go stale.
      expect(stageOfMessage('the build is at stage 3/9: something new')!.of).toBe('9');
    });
  });

  /**
   * A STEP NAME THE CONSOLE DOES NOT KNOW is shown verbatim rather than swallowed. A silent reset to "0 of 21" is
   * exactly how a working build looked stalled on sp-customer14.
   */
  describe('unknownStepLine', () => {
    it('returns the producer sentence when the step is not in the grouping', () => {
      expect(unknownStepLine('step parameters: stage 5b/7: RBAC')).toContain('step parameters');
    });

    it('says nothing when the step IS one the console groups', () => {
      expect(unknownStepLine('step argo: stage 5b/7: RBAC')).toBeNull();
      expect(unknownStepLine('step confidence: the estate suites')).toBeNull();
    });

    it('says nothing when the message names no step at all', () => {
      expect(unknownStepLine('the build has started')).toBeNull();
      expect(unknownStepLine('')).toBeNull();
    });
  });

  it('stops polling a settled cluster', () => {
    expect(isSettled('ready')).toBe(true);
    expect(isSettled('failed')).toBe(true);
    expect(isSettled('provisioning')).toBe(false);
    expect(isSettled('requested')).toBe(false);
  });
});
