import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { UserContextService } from '@mikelear/leartech-common';

import { ClusterApiService, SubscriptionApiService } from './cluster-api.service';
import { PHASES, TOTAL_MINUTES, clusterNameFor, domainFor } from './phases';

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
  private router = inject(Router);
  private userContext = inject(UserContextService);
  private destroyRef = inject(DestroyRef);

  customer = '';
  busy = false;
  error = '';
  /** The order whose subscription this build consumes (the credit's orderId). */
  orderId = '';

  ngOnInit(): void {
    this.subs
      .listUnbound()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const credit = (r.items || [])[0];
          this.orderId = credit?.orderId || '';
        },
        error: () => {
          this.orderId = '';
        },
      });
  }

  readonly phases = PHASES;
  readonly totalMinutes = TOTAL_MINUTES;

  /** The facts the customer is SHOWN, derived from the one thing they typed. */
  get address(): string {
    return domainFor(this.customer.trim());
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
    this.api
      .create({
        customer: name,
        domain: domainFor(name),
        orderId: this.orderId,
        // The cluster's first PlatformAdmin is seeded with the owner's address:
        // the one they signed in with, so the handover reset link has an inbox.
        adminEmail: this.userContext.getCurrentUser()?.email || '',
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
  private fail(e: { error?: { error?: string; problems?: string[] }; message?: string }): void {
    this.busy = false;
    const body = e?.error;
    if (body?.problems?.length) {
      this.error = body.problems.join('; ');
      return;
    }
    this.error = body?.error || e?.message || 'Could not start the build.';
  }
}
