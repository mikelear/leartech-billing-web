import { Component, DestroyRef, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ClusterApiService, ClusterUrl, SubscriptionApiService, SubscriptionRow } from './cluster-api.service';
import {
  Cluster,
  PHASES,
  PHASE_STEPS,
  Phase,
  Progress,
  phasesFor,
  stepsFor,
  STALE_AFTER_MS,
  Ticker,
  humanise,
  isSettled,
  phaseOfStep,
  progressFor,
  Failure,
  failureFor,
  Stage,
  stageOfMessage,
  stepIdFromMessage,
  tickerFor,
  unknownStepLine,
} from './phases';

/**
 * ClusterDetailComponent — the provisioning screen, and the only screen in this console where a customer is
 * LOOKING AT NOTHING HAPPENING FOR AN HOUR. Mirrors design 08-provisioning-merged.html.
 *
 * THREE RULES, each earned:
 *
 *  1. THE PAGE CLOCK ALWAYS TICKS. The "last update Ns ago" is computed locally every second, so the page is
 *     never a still image — a frozen tab is indistinguishable from a dead build.
 *  2. THE SERVER TIMESTAMP IS STILL SHOWN, and when it goes quiet for longer than a long step, the ticker SAYS SO
 *     rather than pretending. A page that only animates is a lie the moment the build dies; a page that only shows
 *     a server time looks dead between steps, and steps are minutes apart.
 *  3. NOTHING IS ROUNDED UP TO A TICK. `ready` is a fact from the row; a warning in the message stays visible.
 *
 * ON THE ABSENT LOG: the step-by-step stream (`cluster.step.settled`, and `plan run --json` behind it) is not
 * exposed over HTTP by cluster-api yet. The screen therefore shows the phases, which are derivable from the row
 * today, and the log pane renders ONLY when a step stream arrives — an empty log with nineteen fake rows would be
 * the exact fiction this console is built to avoid.
 */
@Component({
  standalone: false,
  selector: 'app-cluster-detail',
  template: `
    <div class="wrap">
      <p class="loading" *ngIf="loading">Loading…</p>
      <p class="err" *ngIf="error">{{ error }}</p>

      <ng-container *ngIf="cluster as c">
        <div class="head">
          <div>
            <a class="backlink" routerLink="/clusters">← All clusters</a>
            <h1>{{ c.clusterName }}</h1>
            <p class="sub">{{ c.domain }} · {{ c.project }} · started {{ startedAgo }}</p>
          </div>
          <span class="chip" [ngClass]="c.status">
            <span class="dot" *ngIf="running"></span>{{ chipLabel(c) }}
          </span>
        </div>

        <!-- THE HANDOVER VIEW (design: cluster-handover Option A). A READY cluster is
             live: what it serves, what that gives you, how you sign in. Reachable any
             time — this is the standing truth about the cluster, not a one-time moment. -->
        <div class="live" *ngIf="c.status === 'ready'">
          <div class="livebanner">
            <h2>Your cluster is live</h2>
            <p>Everything below was created for you — what it serves, what that gives you, and how you sign in.</p>
            <div class="livefacts">
              <div class="lf"><span class="k">Domain</span><span class="v">{{ c.domain }}</span></div>
              <div class="lf"><span class="k">Region</span><span class="v">{{ c.region }}</span></div>
              <div class="lf"><span class="k">Plan</span><span class="v">{{ subFor(c)?.planCode || 'Pay as you go' }}{{ subFor(c)?.promoCode ? ' · Promo' : '' }}</span></div>
              <div class="lf"><span class="k">Certificate</span><span class="v">auto-renewing</span></div>
            </div>
          </div>

          <div class="livegrid">
            <div>
              <div class="livepanel">
                <h3>Your services</h3>
                <p class="urlnote" *ngIf="urlsError">{{ urlsError }}</p>
                <div class="urlgroup" *ngFor="let g of urlGroups">
                  <div class="g">{{ g.title }}</div>
                  <div class="urlrow" *ngFor="let u of g.items">
                    <a [href]="u.url" target="_blank" rel="noopener">{{ u.url }}</a>
                    <button class="copy" *ngIf="u.url.endsWith('/hook')" (click)="copy(u.url)" title="Copy the webhook URL">⧉ copy</button>
                  </div>
                </div>
                <p class="copied" *ngIf="copiedUrl">{{ copiedUrl }} copied — paste it into GitHub's webhook settings</p>
              </div>

              <div class="livepanel">
                <h3>What this gives you</h3>
                <div class="gives">
                  <div class="give"><b>One sign-in</b><span>every dashboard, "Login via Ship Proven"</span></div>
                  <div class="give"><b>GitOps deploys</b><span>Argo applies what merges</span></div>
                  <div class="give"><b>Own forge + CI</b><span>git, PRs, pipelines wired in</span></div>
                  <div class="give"><b>Auto TLS</b><span>wildcard cert, DNS-01, self-renewing</span></div>
                </div>
              </div>
            </div>

            <div>
              <div class="livepanel">
                <h3>Your admin access</h3>
                <div class="who">
                  <span class="av">PA</span>
                  <div>
                    <div class="em">{{ adminEmail(c) }}</div>
                    <div class="note">the one identity that signs in everywhere</div>
                  </div>
                </div>
                <div class="pwrow">
                  <button class="btn sm" (click)="sendResetLink(c)" [disabled]="resetBusy">{{ resetBusy ? 'Sending…' : 'Email me a reset link' }}</button>
                </div>
                <p class="pwnote" *ngIf="resetNote">{{ resetNote }}</p>
                <p class="pwhint">No password is ever shown here. The link goes to that mailbox, works once, and lets you set a new one.</p>
                <div class="who systems">
                  <span class="av">SA</span>
                  <div>
                    <div class="em">{{ systemsAdminEmail(c) }}</div>
                    <div class="note">for the apps your Plans build</div>
                  </div>
                </div>
                <div class="pwrow">
                  <button class="btn sm" (click)="revealPlanAdmin(c)" [disabled]="planBusy">
                    {{ planBusy ? 'Reading…' : (planFor(c) ? 'Hide' : 'Show password') }}
                  </button>
                  <button class="btn sm" *ngIf="planFor(c)" (click)="copy(planFor(c)!.password)">⧉ copy</button>
                </div>
                <p class="pwnote" *ngIf="planNote">{{ planNote }}</p>
                <code class="pwpw" *ngIf="planFor(c) as p">{{ p.password }}</code>
                <p class="pwhint">The systems plane has no mailbox (its mail sink is in-cluster), so this one is shown rather than emailed. It is the password the build seeded — it does not change.</p>
              </div>
            </div>
          </div>
        </div>

        <ng-container *ngIf="c.status !== 'ready'">

        <!-- THE TICKER runs while the build claims to be running; a stopped build leads with its reason. -->
        <div class="ticker" [class.quiet]="ticker.stale" *ngIf="!failure">
          <span class="beat"></span>
          <span class="what">{{ ticker.label }}</span>
          <span class="el" *ngIf="running">{{ clock }}</span>
        </div>
        <p class="stalenote" *ngIf="ticker.stale">{{ ticker.staleNote }}</p>

        <!-- THE REASON LEADS: what happened, whose it is, and which step it stopped at. -->
        <!-- A NAME THE CONSOLE DOES NOT KNOW, SHOWN VERBATIM. The producer named a step the grouping has
             not got; saying so is honest, and resetting the page to zero is not. -->
        <div class="unknown" *ngIf="unknownLine as u">
          <b>This build is on a step this console does not know yet.</b>
          <div class="mono">{{ u }}</div>
        </div>

        <div class="fail" *ngIf="failure as f" [ngClass]="f.fault">
          <div class="fh">{{ f.headline }}</div>
          <p class="fwhy">{{ f.why }}</p>
          <p class="fmeta raw mono" *ngIf="f.detail">{{ f.detail }}</p>
          <p class="fmeta" *ngIf="f.meta">
            <span class="mono">{{ f.meta }}</span>
            <span *ngIf="f.stepId"> · step {{ f.stepId }} of {{ progress.stepsTotal }}</span>
          </p>
          <p class="fault"><b>{{ f.faultNote }}</b></p>
        </div>

        <!-- TWO MEASURES, NEVER BLENDED. Before the first step the only true statement is the provisioner's
             stage; after it, the steps. The old screen showed "0 of 21" for the whole first third of a build,
             which is how a working build looked stalled (sp-customer14). -->
        <div class="barline" *ngIf="c.status !== 'requested'">
          <div class="track"><div class="fill" [style.width.%]="pct"></div></div>
          <div class="num">
            <ng-container *ngIf="stage as st; else stepsLine">
              <b>{{ stageLine(st) }}</b> · {{ pctLabel }}
            </ng-container>
            <ng-template #stepsLine>
              <b>{{ progress.stepsDone }} of {{ progress.stepsTotal }}</b> steps · {{ pctLabel }}
            </ng-template>
          </div>
        </div>

        <div class="phases">
          <div class="phase" *ngFor="let ph of phases; let i = index" [ngClass]="phaseClass(i)">
            <div class="row">
              <div class="ico">{{ phaseIcon(i) }}</div>
              <div class="pname">{{ ph.name }}</div>
              <div class="pmeta">{{ phaseMeta(i) }}</div>
            </div>
            <div class="steps" *ngIf="i === progress.currentPhase || (c.status === 'failed' && i === progress.settledPhases)">
              <div class="step" *ngFor="let s of ph.steps" [ngClass]="stepClass(i, s)">
                <span class="s-ico">{{ stepIcon(i, s) }}</span>
                <span class="sn">Step {{ s }}</span>
                <span class="ms">{{ stepNote(i, s) }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="proof">
          <span>🔒</span>
          <span>
            <b>Nothing is marked ready until it is checked.</b> The last phase signs in to every dashboard and runs
            the platform's own suites against <em>this</em> cluster. A warning stays visible here rather than being
            rounded up to a tick.
          </span>
        </div>


        </ng-container>

        <!-- THE WAY OUT, ON BOTH SCREENS. It used to live inside the provisioning body, so a
             READY cluster (which renders the handover view instead) had no link back — the
             page was a dead end. -->
        <div class="foot">
          <span *ngIf="running">Last update {{ updatedAgo }} · refreshing every 5 seconds</span>
          <span *ngIf="!running">Last update {{ updatedAgo }}</span>
          <a routerLink="/clusters">Back to clusters</a>
        </div>
      </ng-container>
    </div>
  `,
  styleUrls: ['./clusters.scss'],
})
export class ClusterDetailComponent implements OnInit, OnDestroy {
  private api = inject(ClusterApiService);
  private subs = inject(SubscriptionApiService);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);

  cluster?: Cluster;
  loading = true;
  error = '';
  progress: Progress = progressFor({ status: 'requested' });
  ticker: Ticker = { label: 'Loading…', sinceMs: 0, stale: false, staleNote: '' };
  startedAgo = '';

  /** THE PHASES AND STEPS THIS CLUSTER HAS, which is `PHASES` minus the add-on steps it was not sold. */
  phases: Phase[] = PHASES;
  private steps: string[] = PHASE_STEPS;

  private timer?: ReturnType<typeof setInterval>;
  private poll?: ReturnType<typeof setInterval>;

  /** The local clock, in words. Ticks every second so the page is never a still image. */
  clock = '0s';

  /** "N ago" for the row, recomputed on the same tick rather than inside the template. */
  updatedAgo = '';

  /** THE HANDOVER STATE (ready clusters only): the URL list, its error, the
   *  subscription join, and the reset-link flow. */
  urlGroups: { title: string; items: ClusterUrl[] }[] = [];
  urlsError = '';
  subsByCluster = new Map<string, SubscriptionRow>();
  resetNote = '';
  resetBusy = false;

  ngOnInit(): void {
    const name = this.route.snapshot.paramMap.get('clusterName') || '';
    this.fetch(name);

    // THE TWO CLOCKS ARE SEPARATE ON PURPOSE. This one only redraws words; it never asserts that work happened.
    this.timer = setInterval(() => this.tick(), 1000);

    // Polling stops once the cluster has settled: a `ready` cluster does not become un-ready, and a page left
    // open overnight should not keep a console tab busy.
    this.poll = setInterval(() => {
      if (!this.cluster || !isSettled(this.cluster.status)) {
        this.fetch(name);
      }
    }, 5000);
  }

  ngOnDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    if (this.poll) {
      clearInterval(this.poll);
    }
  }

  private fetch(name: string): void {
    this.api
      .get(name)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          const wasReady = this.cluster?.status === 'ready';
          this.cluster = d.cluster;
          this.phases = phasesFor(d.cluster.features || []);
          this.steps = stepsFor(d.cluster.features || []);
          this.progress = progressFor(d.cluster);
          this.loading = false;
          this.error = '';
          this.tick();
          if (d.cluster.status === 'ready' && !wasReady) {
            this.loadUrls(d.cluster.clusterName);
            this.loadSubs();
          }
        },
        error: (e) => {
          this.loading = false;
          // 404 is the honest answer for another tenant's cluster as well as a missing one — cluster-api does not
          // distinguish them, and neither should this message.
          this.error = e && e.status === 404 ? 'No cluster called ' + name + '.' : 'Could not load this cluster.';
        },
      });
  }

  private tick(): void {
    if (!this.cluster) {
      return;
    }
    const now = Date.now();
    this.ticker = tickerFor(this.cluster, now);
    this.clock = humanise(this.ticker.sinceMs) + ' since the last update';
    const started = now - Date.parse(this.cluster.createdAt);
    this.startedAgo = Number.isFinite(started) ? humanise(started) + ' ago' : '';
    this.updatedAgo = this.ago(this.cluster.updatedAt);
  }

  /** The failure, as a person needs it: the reason first, then whose it is. */
  get failure(): Failure | null {
    return this.cluster ? failureFor(this.cluster) : null;
  }

  /** The chip names the step a build stopped at, so the list and the page agree with each other. */
  chipLabel(c: Cluster): string {
    const f = failureFor(c);
    if (!f) {
      return this.statusLabel(c.status);
    }
    return f.stepId ? 'Stopped at ' + f.stepId : 'Stopped';
  }

  get running(): boolean {
    return !!this.cluster && !isSettled(this.cluster.status);
  }

  /** The provisioner's stage, while the build is still in its first half and the row names one. */
  get stage(): Stage | null {
    if (!this.cluster || this.progress.stepsDone > 0 || this.cluster.status !== 'provisioning') {
      return null;
    }
    return stageOfMessage(this.cluster.message);
  }

  /** The producer's sentence, when it names a step the console cannot place. */
  get unknownLine(): string | null {
    if (!this.cluster || !this.running) {
      return null;
    }
    return unknownStepLine(this.cluster.message);
  }

  /** "stage 2 of 7 — project, billing, APIs, state bucket", or just the label when no total was named. */
  stageLine(s: Stage): string {
    const of = s.of ? 'stage ' + s.id + ' of ' + s.of : 'stage ' + s.id;
    return s.label ? of + ' — ' + s.label : of;
  }

  get pct(): number {
    // THE STAGE IS THE PROGRESS BEFORE THE FIRST STEP. A bar that reads 0% for fifteen minutes of real work is
    // the thing this screen exists to prevent.
    if (this.stage?.of) {
      const of = Number(this.stage.of);
      const at = Number(this.stage.id.replace(/[^0-9]/g, ''));
      return of > 0 && Number.isFinite(at) ? Math.round((at / of) * 100) : 0;
    }
    return this.progress.stepsTotal ? Math.round((this.progress.stepsDone / this.progress.stepsTotal) * 100) : 0;
  }

  get pctLabel(): string {
    if (this.cluster?.status === 'ready') {
      return 'done';
    }
    if (this.cluster?.status === 'failed') {
      return 'stopped';
    }
    // The first phase is the provisioner's own work; "in progress" would sit next to a stage rather than a step.
    return this.stage ? 'preparing' : 'in progress';
  }

  statusLabel(s: string): string {
    switch (s) {
      case 'ready':
        return 'Ready';
      case 'provisioning':
        return 'Building';
      case 'requested':
        return 'Queued';
      case 'failed':
        return 'Needs attention';
      default:
        return s;
    }
  }

  phaseClass(i: number): string {
    if (!this.cluster) {
      return 'todo';
    }
    if (i < this.progress.settledPhases) {
      return 'done';
    }
    return i === this.progress.currentPhase ? 'now' : 'todo';
  }

  phaseIcon(i: number): string {
    const cls = this.phaseClass(i);
    if (cls === 'done') {
      return '✓';
    }
    return String(i + 1);
  }

  phaseMeta(i: number): string {
    const cls = this.phaseClass(i);
    if (cls === 'done') {
      return 'done';
    }
    return cls === 'now' ? 'in progress' : 'waiting';
  }

  stepClass(phase: number, step: string): string {
    if (!this.cluster) {
      return 'todo';
    }
    const idx = this.steps.indexOf(step);
    if (idx < this.progress.stepsDone) {
      return 'ok';
    }
    const named = stepIdFromMessage(this.cluster.message);
    if (named === step) {
      return 'now';
    }
    if (phase === this.progress.currentPhase && this.progress.stepsDone === 0) {
      // No step named yet: the first step of the current phase is the honest guess, and it is labelled as such by
      // showing it as current rather than done.
      return step === this.phases[phase].steps[0] ? 'now' : 'todo';
    }
    return 'todo';
  }

  stepIcon(phase: number, step: string): string {
    const cls = this.stepClass(phase, step);
    return cls === 'ok' ? '✓' : cls === 'now' ? '●' : '○';
  }

  stepNote(phase: number, step: string): string {
    const cls = this.stepClass(phase, step);
    if (cls === 'ok') {
      return 'settled';
    }
    return cls === 'now' ? 'running' : 'waiting';
  }

  ago(iso: string): string {
    const ms = Date.now() - Date.parse(iso);
    return Number.isFinite(ms) ? humanise(ms) + ' ago' : '';
  }

  /** Exposed for the template's staleness note and for the tests. */
  readonly staleAfterMs = STALE_AFTER_MS;

  /** The phase a failing step belongs to — used by the class helper above, kept here so it is obvious. */
  phaseOfStep = phaseOfStep;

  // ── the handover view (ready clusters) ─────────────────────────────────

  /** The URL list, grouped by intent. Loaded once the cluster is ready. */
  private loadUrls(name: string): void {
    this.api
      .listUrls(name)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const items = r.items || [];
          // WHAT A CUSTOMER WANTS TO OPEN, not every route the cluster serves. The API returns the
          // exhaustive list (console, forge, observability, identity, platform, other) because the
          // derivation from the platform repo is the truth about the cluster; which of those are worth
          // PUTTING ON THIS SCREEN is a presentation decision, so it is made here.
          //
          // identity (auth-service, auth-ui, hydra, mailpit, across both worlds) and platform (gateway,
          // ba-service, the MCP host) are the estate's own plumbing: the customer never types those
          // hostnames - SSO carries them there - and mailpit is a mock inbox. Measured on customer17: 20
          // hosts, of which 11 were these, which buried the nine that matter.
          const order: { key: string; title: string }[] = [
            { key: 'console', title: 'Your console' },
            { key: 'forge', title: 'Your forge & pipelines' },
            { key: 'observability', title: 'Observability' },
            { key: 'other', title: 'Other services' },
          ];
          this.urlGroups = order
            .map((o) => ({ title: o.title, items: items.filter((u) => u.group === o.key) }))
            .filter((g) => g.items.length > 0);
          this.urlsError = '';
        },
        error: (e) => {
          this.urlsError = e?.error?.error || "Could not load this cluster's services.";
        },
      });
  }

  /** The subscription join, for the Plan fact on the banner. */
  private loadSubs(): void {
    this.subs
      .listSubscriptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.subsByCluster = new Map(
            (r.items || []).filter((s) => s.clusterName).map((s) => [s.clusterName, s]),
          );
        },
        error: () => {
          // the banner falls back to 'Pay as you go'
        },
      });
  }

  /** The subscription joined to this cluster, by name. */
  subFor(c: Cluster): SubscriptionRow | undefined {
    return this.subsByCluster.get(c.clusterName);
  }

  /** The platform-admin identity the cluster's first-user step seeded: the
   *  owner's address when the cluster was created with one, the generated
   *  platform-admin@<domain> otherwise. */
  adminEmail(c: Cluster): string {
    return c.adminEmail || 'platform-admin@' + c.domain;
  }

  /** Email a one-time reset link to the platform-admin identity. The screen never
   *  sees a password: the link goes to the mailbox and the person sets a new one. */
  sendResetLink(c: Cluster): void {
    if (this.resetBusy) {
      return;
    }
    this.resetBusy = true;
    this.api
      .resetAdminPassword(c.clusterName)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.resetBusy = false;
          this.resetNote = 'A reset link is on its way to ' + r.email + '. Open it to set a new password.';
        },
        error: (e) => {
          this.resetBusy = false;
          this.resetNote = e?.error?.error || 'Could not send a reset link for this cluster.';
        },
      });
  }

  /** The SYSTEMS admin credential, while the customer has asked to see it (per cluster). */
  planByCluster = new Map<string, { email: string; password: string; role?: string }>();
  planBusy = false;
  planNote = '';

  /** The systems admin's address: the name the build seeds (systems-admin@<domain>). */
  systemsAdminEmail(c: Cluster): string {
    return 'systems-admin@' + c.domain;
  }

  /** What the console already fetched for this cluster's systems admin, or undefined. */
  planFor(c: Cluster): { email: string; password: string; role?: string } | undefined {
    return this.planByCluster.get(c.clusterName);
  }

  /** Show (or hide) the systems admin credential: one read of that cluster's own GSM secret. */
  revealPlanAdmin(c: Cluster): void {
    if (this.planByCluster.has(c.clusterName)) {
      this.planByCluster.delete(c.clusterName);
      this.planNote = '';
      return;
    }
    if (this.planBusy) {
      return;
    }
    this.planBusy = true;
    this.planNote = '';
    this.api
      .planAdmin(c.clusterName)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.planBusy = false;
          this.planByCluster.set(c.clusterName, r);
        },
        error: (e) => {
          this.planBusy = false;
          this.planNote =
            e?.error?.error ||
            'Could not read this cluster\'s systems admin credential — the build may not have seeded it yet.';
        },
      });
  }

  /** The webhook URL last copied, so the screen confirms what went to the clipboard. */
  copiedUrl = '';

  /** Copy the webhook URL (the one URL a customer pastes elsewhere, not visits). */
  copy(url: string): void {
    void navigator.clipboard?.writeText(url);
    this.copiedUrl = url;
  }
}
