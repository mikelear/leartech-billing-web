import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { ClusterApiService } from './cluster-api.service';
import { Cluster, Failure, failureFor, humanise } from './phases';

/**
 * ClustersListComponent — the anchor screen of the cluster journey: every cluster, its state, and the way into
 * the one being built. Mirrors design 07-clusters-list.html.
 *
 * WHAT IS DELIBERATELY NOT HERE. The comp also carried a monthly budget and a platform-version line. Neither has a
 * source yet: budget lives in subscription-api (not wired into this SPA), and the version comparison needs the
 * promote/hold fan-out. Rendering a placeholder for either would be a screen that looks finished and answers
 * nothing, so they are absent and named in the comment rather than filled with `—`.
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
        <a class="btn p" routerLink="/clusters/new">Add a cluster</a>
      </div>

      <p class="loading" *ngIf="loading">Loading your clusters…</p>
      <p class="err" *ngIf="error">{{ error }}</p>

      <div class="empty" *ngIf="!loading && !error && !clusters.length">
        <p>No clusters yet.</p>
        <p class="hint">Buying a plan creates your first one.</p>
        <a class="btn p" routerLink="/clusters/new">Choose a plan</a>
      </div>

      <div class="list-row" *ngFor="let c of clusters" [class.failed]="c.status === 'failed'">
        <div class="l1">
          <span class="name">{{ c.clusterName }}</span>
          <span class="dom">{{ c.domain }}</span>
          <span class="st" [ngClass]="c.status">{{ chipLabel(c) }}</span>
          <span class="spacer"></span>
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
          <div class="cell"><div class="k">Plan</div><div class="v">{{ c.tier || 'Pay as you go' }}</div></div>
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
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  clusters: Cluster[] = [];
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
