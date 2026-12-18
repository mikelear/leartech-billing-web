import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { EnvironmentService, UserContextService } from '@mikelear/leartech-common';

import { ClusterApiService, SubscriptionApiService } from './cluster-api.service';
import { PHASES, TOTAL_MINUTES, Phase, clusterNameFor, domainFor, phasesFor, totalMinutesFor } from './phases';

/**
 * ClusterSetupComponent — the setup screen: ONE field, the address derived from it, and the five phases the
 * wait is made of. Mirrors design `setup-screen`, option B.
 *
 * WHY ONE FIELD AND NOT TWO. The previous screen asked for a customer name AND a domain, and the domain was
 * something the build derives (`customer8` -> `customer8.shipproven.com`) — so the field could only ever be
 * filled in wrongly, and was once filled in with a double dot. The project id, its number and the reserved
 * address are the build's OUTPUT; a customer cannot know a GCP project number.
 *
 * THE PHASES ARE THE SAME FIVE the progress screen shows, from `phases.ts`, with the durations alongside them.
 * That is the whole reason this screen exists: the first question on a build that has gone quiet is "is anything
 * happening", and a person who knows the wait has five named parts asks it much later.
 *
 * TWO CALLS, IN ORDER, and the order matters: `POST /customers` registers the customer the cluster belongs to
 * (the registry refuses a cluster whose customer it does not know), then `POST /clusters` queues the build. The
 * first is idempotent, so re-submitting after a timeout is safe.
 */
@Component({
  standalone: false,
  selector: 'app-cluster-setup',
  template: `
    <div class="wrap setup">
      <div class="head">
        <div>
          <h1>Name your cluster</h1>
          <p class="sub">This is the last thing you choose. Then you can close the tab.</p>
        </div>
      </div>

      <form class="card" (ngSubmit)="submit()" #f="ngForm" novalidate>
        <label for="customer">Cluster name</label>
        <div class="field" [class.bad]="!!error">
          <span class="pre">sp-</span>
          <input
            id="customer"
            name="customer"
            [(ngModel)]="customer"
            required
            pattern="[a-z][a-z0-9-]{1,20}[a-z0-9]"
            placeholder="customer8"
            autocomplete="off"
            spellcheck="false"
            data-testid="customer"
          />
          <span class="ok" *ngIf="f.valid">✓</span>
        </div>
        <p class="hint">
          Your cluster will be <b class="mono">{{ clusterName }}</b>, answering on
          <b class="mono">{{ address }}</b> · the GCP project is created for you
        </p>

        <div class="divider"></div>

        <p class="ptitle">What happens next — five phases, about {{ totalMinutes }} minutes</p>
        <div class="phases">
          <div class="ph" *ngFor="let p of phases; let i = index">
            <span class="n">{{ i + 1 }}</span>
            <div>
              <div class="t">{{ p.name }}</div>
              <div class="d">{{ detailFor(p.key) }}</div>
            </div>
            <span class="dur">~{{ p.minutes }} min</span>
          </div>
        </div>

        <div class="note">
          <b>You do not need to watch.</b> The build runs on its own; you get an email when it is ready, and a
          pull request + release loop is set up in <span class="mono">{{ repoName }}</span> so changes reach
          your cluster the same way.
        </div>

        <p class="err" *ngIf="error" data-testid="error">{{ error }}</p>

        <div class="act">
          <button class="btn p" type="submit" [disabled]="busy || !f.valid" data-testid="submit">
            {{ busy ? 'Starting…' : 'Build my cluster' }}
          </button>
          <a class="btn q" routerLink="/clusters">Cancel</a>
        </div>
      </form>

      <div class="foot">
        A different address, region or size? <a routerLink="/manage">Ask us</a> — self-service options come later.
      </div>
    </div>
  `,
  styleUrls: ['./clusters.scss'],
})
export class ClusterSetupComponent implements OnInit {
  private api = inject(ClusterApiService);
  private subs = inject(SubscriptionApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userContext = inject(UserContextService);
  private env = inject(EnvironmentService);
  private destroyRef = inject(DestroyRef);

  customer = '';
  busy = false;
  error = '';
  /** The order whose subscription this build consumes (the credit's orderId). */
  orderId = '';

  ngOnInit(): void {
    // THE ADD-ONS THE CUSTOMER BOUGHT, carried from the subscribe screen (`?features=blockchain`): the phases
    // shown here and the create call both follow them, so the wait promised is the build this cluster gets.
    this.setFeatures(
      (this.route.snapshot.queryParamMap.get('features') || '')
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter((c) => c.length > 0),
    );
    this.subs
      .listUnbound()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const credit = (r.items || [])[0];
          this.orderId = credit?.orderId || '';
          if (credit?.id) {
            this.loadBoughtAddons(credit.id);
          }
        },
        error: () => {
          this.orderId = '';
        },
      });
  }

  /**
   * THE ADD-ONS FOLLOW THE SUBSCRIPTION, NOT THE URL. `?features=` is only how the subscribe screen hands them
   * over; a customer who closes the tab and comes back to /clusters/new arrives with no query at all — and the
   * build then ran without the add-on they had paid for (measured: the order carried `blockchain`, the cluster
   * row came out with `[]`). The subscription is the record of what was bought, so it is what this screen reads.
   */
  private loadBoughtAddons(subscriptionId: string): void {
    this.subs
      .listSubscriptionFeatures(subscriptionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const bought = (r.items || []).map((f) => f.featureCode);
          const merged = this.features.concat(bought.filter((c) => this.features.indexOf(c) < 0));
          this.setFeatures(merged);
        },
        // A features lookup that fails leaves the URL's codes (or none) rather than blocking the build.
        error: () => undefined,
      });
  }

  /** setFeatures is the one place the codes, the phases and the promised minutes move together. */
  private setFeatures(codes: string[]): void {
    this.features = codes.map((c) => c.trim().toLowerCase()).filter((c) => c.length > 0);
    this.phases = phasesFor(this.features);
    this.totalMinutes = totalMinutesFor(this.features);
  }

  features: string[] = [];
  phases: Phase[] = PHASES;
  totalMinutes = TOTAL_MINUTES;

  /**
   * The estate's base domain, from the runtime config this chart renders (api.conf.json
   * `baseDomain`). EMPTY when the config does not carry it: the address hint then shows nothing
   * and the create call omits `domain`, which cluster-api derives from the same estate value —
   * better than this file inventing a second spelling of it.
   */
  get baseDomain(): string {
    const cfg = this.env.getEnvironment() as { baseDomain?: string };
    return cfg.baseDomain || '';
  }

  /** The facts the customer is SHOWN, derived from the one thing they typed. */
  get address(): string {
    return domainFor(this.customer.trim(), this.baseDomain) || 'an address we set for you';
  }

  get clusterName(): string {
    return clusterNameFor(this.customer.trim());
  }

  get repoName(): string {
    return this.customer.trim() ? 'sp-customer-' + this.customer.trim() : 'sp-customer-…';
  }

  /** What each phase buys, in the words a person uses for it. */
  detailFor(key: string): string {
    switch (key) {
      case 'foundations':
        return 'your project, its billing link and its storage';
      case 'platform':
        return 'the cluster itself, ingress, certificates';
      case 'databases':
        return 'Postgres, its credentials, the migrations';
      case 'services':
        return 'the console, the gateway, your own repo wired to Argo';
      case 'prove':
        return 'checks against the running cluster, and a first deploy';
      default:
        return '';
    }
  }

  submit(): void {
    if (this.busy) {
      return;
    }
    const name = this.customer.trim();
    if (!name) {
      this.error = 'Give the cluster a name first.';
      return;
    }
    this.busy = true;
    this.error = '';

    // Register the customer, then queue the build.
    this.api
      .registerCustomer({ slug: name, displayName: name })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.createCluster(name),
        error: (e) => this.fail(e),
      });
  }

  private createCluster(name: string): void {
    const domain = domainFor(name, this.baseDomain);
    this.api
      .create({
        customer: name,
        // Omitted when the runtime config carries no base domain: cluster-api then derives
        // <customer>.<base> from the estate's one declaration. Sending '' would be the same
        // thing in a way that reads like a value.
        ...(domain ? { domain } : {}),
        orderId: this.orderId,
        // The cluster's first PlatformAdmin is seeded with the owner's address:
        // the one they signed in with, so the handover reset link has an inbox.
        adminEmail: this.userContext.getCurrentUser()?.email || '',
        // The add-ons bought on the subscribe screen: cluster-api refuses one the subscription does not hold,
        // and passes the rest to the provisioner as --features.
        ...(this.features.length ? { features: this.features } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.router.navigate(['/clusters', res.cluster.clusterName]),
        error: (e) => this.fail(e),
      });
  }

  /**
   * fail shows what the API said. The problems array is the whole point of the API's 400 — it names
   * every field at once — so it is rendered rather than replaced with "something went wrong".
   */
  private fail(e: { status?: number; error?: { error?: string; problems?: string[] }; message?: string }): void {
    this.busy = false;
    const body = e?.error;
    if (body?.problems?.length) {
      this.error = body.problems.join('; ');
      return;
    }
    const said = body?.error || e?.message || '';
    // A CLUSTER OF THIS NAME ALREADY EXISTS — 409. It is a dead end on this form: the name is taken, so pressing
    // the button again can only answer the same way. The row it names is the cluster the customer came here to
    // build, so open it rather than leaving them on an error with nothing to do.
    if (e?.status === 409 && /already exists/i.test(said)) {
      const name = this.clusterName;
      this.router.navigate(['/clusters', name]);
      return;
    }
    this.error = said || 'Could not start the build.';
  }
}
