import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { ClusterApiService } from './cluster-api.service';

/**
 * ClusterSetupComponent — the two facts a customer actually knows.
 *
 * The provisioning job derives everything else. A name is all a person can give before a cluster
 * exists: the project id, its number and the reserved address are the BUILD's output, so asking
 * for them here would be asking a customer to invent a GCP project number.
 *
 * TWO CALLS, IN ORDER, and the order matters: `POST /customers` registers the customer the cluster
 * belongs to (the registry refuses a cluster whose customer it does not know), then
 * `POST /clusters` queues the build. The first is idempotent, so re-submitting the form after a
 * timeout is safe.
 */
@Component({
  standalone: false,
  selector: 'app-cluster-setup',
  template: `
    <div class="wrap">
      <div class="head">
        <div>
          <h1>Name your cluster</h1>
          <p class="sub">Two things, and the build does the rest.</p>
        </div>
      </div>

      <form (ngSubmit)="submit()" #f="ngForm" novalidate>
        <label for="customer">Customer name</label>
        <input
          id="customer"
          name="customer"
          [(ngModel)]="customer"
          required
          pattern="[a-z][a-z0-9-]{1,20}[a-z0-9]"
          placeholder="customer8"
          autocomplete="off"
          data-testid="customer"
        />
        <p class="hint">Lower case, 2–22 characters, letters, digits and hyphens. This is also your cluster's name.</p>

        <label for="domain">Domain</label>
        <input
          id="domain"
          name="domain"
          [(ngModel)]="domain"
          required
          placeholder="customer8.shipproven.com"
          autocomplete="off"
          data-testid="domain"
        />
        <p class="hint">The address your cluster answers on.</p>

        <p class="err" *ngIf="error" data-testid="error">{{ error }}</p>
        <button class="btn p" type="submit" [disabled]="busy || !f.valid" data-testid="submit">
          {{ busy ? 'Starting…' : 'Build my cluster' }}
        </button>
      </form>
    </div>
  `,
})
export class ClusterSetupComponent {
  private api = inject(ClusterApiService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  customer = '';
  domain = '';
  busy = false;
  error = '';

  submit(): void {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.error = '';

    // Register the customer, then queue the build. `switchMap` rather than `mergeMap` because the
    // second call is meaningless unless the first succeeded.
    this.api
      .registerCustomer({ slug: this.customer.trim(), displayName: this.customer.trim() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.createCluster(),
        error: (e) => this.fail(e),
      });
  }

  private createCluster(): void {
    this.api
      .create({ customer: this.customer.trim(), domain: this.domain.trim() })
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
