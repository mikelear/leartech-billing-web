import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { ClusterApiService, SubscriptionApiService, SubscriptionRow } from './cluster-api.service';
import { Cluster, Failure, failureFor, humanise } from './phases';

/**
 * ClustersListComponent — the anchor screen of the cluster journey: every cluster, its state, and the way into
 * the one being built. Mirrors design 07-clusters-list.html.
 *
 * The SPA-side subscription join (CLUSTER-SUBSCRIPTION-REVIEW Q3): the list calls
 * subscription-api too and joins on clusterName, so each row shows its plan and
 * budget. "Add a cluster" checks for an UNBOUND subscription (a purchase awaiting
 * its cluster) before routing: with credit it goes straight to the setup form,
 * without it to the plans (the purchase).
 */
@Component({
  standalone: false,
  selector: 'app-clusters',
  template: `
    <div class="wrap">
      <div class="head">
        <div>
          <h1>Your clusters</h1>
          <p class="sub" *ngIf="clusters.length">{{ clusters.length }} cluster{{ clusters.length === 1 ? '' : 's' }}</p>
        </div>
        <a class="btn p" [routerLink]="hasCredit ? ['/clusters', 'new'] : ['/']" data-testid="add-cluster">Add a cluster</a>
      </div>

      <!-- A SUBSCRIPTION WAITING FOR A CLUSTER IS SHOWN, NOT HIDDEN BEHIND THE BUTTON.
           It is a paid-for entitlement with no cluster on it: the row names it and links to the place the
           cluster is built. Nothing else on this page says it exists, and "Add a cluster" routes silently
           to the setup form because of it — which reads as the button going to the wrong screen. -->
      <div class="credit" *ngIf="unbound.length" data-testid="unbound-subscriptions">
        <b>{{ unbound.length }} subscription{{ unbound.length === 1 ? '' : 's' }} waiting for a cluster</b>
        <span class="hint">Paid for, with no cluster built yet.</span>
        <ul>
          <li *ngFor="let u of unbound">
            <span class="mono">{{ u.planCode || 'plan' }}</span>
            <span class="sub2" *ngIf="u.promoCode"> · promo {{ u.promoCode }}</span>
            <span class="sub2" *ngIf="u.orderId"> · order {{ u.orderId.slice(0, 8) }}</span>
          </li>
        </ul>
        <a class="btn p s" [routerLink]="['/clusters', 'new']" data-testid="build-from-credit">Build its cluster</a>
      </div>

      <p class="loading" *ngIf="loading">Loading your clusters…</p>
      <p class="err" *ngIf="error">{{ error }}</p>

      <div class="empty" *ngIf="!loading && !error && !clusters.length">
        <ng-container *ngIf="!hasCredit">
          <p>No clusters yet.</p>
          <p class="hint">Buying a plan creates your first one.</p>
          <a class="btn p" routerLink="/">Choose a plan</a>
        </ng-container>
        <ng-container *ngIf="hasCredit">
          <p>Your subscription is ready.</p>
          <p class="hint">Build its cluster whenever you like.</p>
          <a class="btn p" [routerLink]="['/clusters', 'new']" data-testid="build-first">Build your cluster</a>
        </ng-container>
      </div>

      <div class="list-row" *ngFor="let c of clusters" [class.failed]="c.status === 'failed'">
        <div class="l1">
          <span class="name">{{ c.clusterName }}</span>
          <span class="dom">{{ c.domain }}</span>
          <span class="st" [ngClass]="c.status">{{ chipLabel(c) }}</span>
          <span class="spacer"></span>
          <a *ngIf="c.status === 'failed'" class="btn p s" (click)="retry(c.clusterName)" data-testid="retry-build">Retry build</a>
          <a class="btn g s" [routerLink]="['/clusters', c.clusterName]">
            {{ c.status === 'ready' ? 'Open' : c.status === 'failed' ? 'What happened' : 'Watch' }}
          </a>
        </div>

        <div class="who" *ngIf="c.status === 'provisioning' || c.status === 'requested'">
          <span class="dotp"></span><span class="msg">{{ c.message || 'Queued' }}</span>
          <span class="ago">updated {{ agoAt(c.updatedAt, nowMs) }}</span>
        </div>

        <div class="grid">
          <div class="cell"><div class="k">Project</div><div class="v mono">{{ c.project }}</div></div>
          <div class="cell"><div class="k">Region</div><div class="v">{{ c.region }}<small> · {{ c.zone }}</small></div></div>
          <div class="cell"><div class="k">Plan</div><div class="v">{{ subFor(c)?.planCode || c.tier || 'Pay as you go' }}<span class="promo-flag" *ngIf="subFor(c)?.promoCode"> · Promo</span></div></div>
          <div class="cell"><div class="k">Created</div><div class="v">{{ c.createdAt | date: 'd MMM y' }}</div></div>
        </div>

        <div class="why" *ngIf="c.status === 'failed' && failedReason(c) as f">
          <b>{{ f.headline }}</b> <span class="sub2">{{ f.faultNote }}</span>
          <div class="raw mono" *ngIf="f.detail">{{ f.detail }}</div>
        </div>
      </div>

      <div class="foot">
        <span>Every cluster belongs to your account and is invisible to any other.</span>
        <span><a routerLink="/manage">Billing history</a></span>
      </div>
    </div>
  `,
  styleUrls: ['./clusters.scss'],
})
export class ClustersListComponent implements OnInit {
  private api = inject(ClusterApiService);
  private subsApi = inject(SubscriptionApiService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  clusters: Cluster[] = [];
  subsByCluster = new Map<string, SubscriptionRow>();
  hasCredit = false;
  /** The subscriptions with no cluster yet — the credit, NAMED rather than merely counted. */
  unbound: SubscriptionRow[] = [];
  loading = true;
  error = '';

  /** The clock reading the rows are rendered against: one per load, so the text cannot change mid-check. */
  nowMs = Date.now();

  ngOnInit(): void {
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.clusters = r.items || [];
          this.nowMs = Date.now();
          this.loading = false;
        },
        error: (e) => {
          // A 404 here is not "no clusters": it is the service not being reachable or the token not being
          // accepted, and telling a customer "you have no clusters" when their clusters exist is worse than
          // saying nothing worked.
          this.error =
            e && e.status === 404
              ? 'The cluster service could not be reached. Your clusters are unaffected — try again shortly.'
              : 'Could not load your clusters. Try again shortly.';
          this.loading = false;
        },
      });
    // The credit check: an unbound subscription (a purchase awaiting its cluster)
    // routes "Add a cluster" straight to the setup form; no credit, the purchase.
    this.subsApi
      .listUnbound()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.unbound = r.items || [];
          this.hasCredit = this.unbound.length > 0;
        },
        error: () => {
          this.unbound = [];
          this.hasCredit = false;
        },
      });
    // The subscription join: plan + budget per row, matched on clusterName.
    this.subsApi
      .listSubscriptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          for (const sub of r.items || []) {
            if (sub.clusterName) {
              this.subsByCluster.set(sub.clusterName, sub);
            }
          }
        },
        error: () => {
          // Rows render join-less; the plan cell falls back to the tier.
        },
      });
  }

  /** The subscription joined to a row, by clusterName. */
  subFor(c: Cluster): SubscriptionRow | undefined {
    return this.subsByCluster.get(c.clusterName);
  }

  /** Retry a FAILED build: the row returns to provisioning and the list reloads. */
  retry(name: string): void {
    this.api.retry(name).subscribe({
      next: () => this.reload(),
      error: (e) => {
        this.error = e?.error?.error || 'Could not retry the build. Try again shortly.';
      },
    });
  }

  /** The page reload after a retry — a seam so tests need not reload the karma context. */
  protected reload(): void {
    window.location.reload();
  }

  /** The one line a failed row carries: the reason, in the words the detail screen uses. */
  failedReason(c: Cluster): Failure | null {
    return failureFor(c);
  }

  chipLabel(c: Cluster): string {
    const f = failureFor(c);
    if (!f) {
      return this.statusLabel(c.status);
    }
    return f.stepId ? 'Stopped at ' + f.stepId : 'Stopped';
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

  /** Pure: the instant is passed in, so the template holds no clock of its own. */
  agoAt(iso: string, nowMs: number): string {
    const ms = nowMs - Date.parse(iso);
    return Number.isFinite(ms) ? humanise(Math.max(0, ms)) + ' ago' : '';
  }

  ago(iso: string): string {
    const ms = Date.now() - Date.parse(iso);
    return Number.isFinite(ms) ? humanise(ms) + ' ago' : '';
  }
}
