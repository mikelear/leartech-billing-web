import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { BillingApiService, Order } from './billing-api.service';

/**
 * ReviewComponent — step 2. Review the plan, apply a promotion code (the one place a
 * code is entered), and confirm. Confirm creates the order then pays it (the mock PSP
 * accepts; a promotion zeroes the amount).
 *
 * Cluster name is OPTIONAL here: for a NEW cluster it's assigned during cluster setup
 * (after payment), so it's left blank; for CHANGING an existing cluster's plan the
 * caller passes ?cluster=<name> and it's shown read-only. Region/provider are chosen
 * later during cluster setup, not on this page.
 */
@Component({
  standalone: false,
  selector: 'app-review',
  template: `
    <div class="wrap">
      <div class="steps">
        <span class="done">1 · Plan ✓</span><span class="sep">›</span>
        <span class="on">2 · Review</span><span class="sep">›</span><span>3 · Provision</span>
      </div>
      <h1>Review &amp; confirm</h1>

      <div class="grid">
        <div>
          <div class="panel" style="margin-bottom:20px;">
            <h2>Your order</h2>
            <div class="row"><span class="k">Plan</span><span class="v">{{ planName() }}</span></div>
            <div class="row" *ngIf="existingCluster"><span class="k">Cluster</span><span class="v" data-testid="r-cluster">{{ cluster }}</span></div>
            <div class="row" *ngIf="!existingCluster"><span class="k">Cluster</span><span class="v muted">Named during setup</span></div>
            <div class="row"><span class="k">Included budget</span><span class="v">{{ budgetLine() }}</span></div>
          </div>

          <div class="panel">
            <h2>Promotion code</h2>
            <p class="muted small">Have a code from sales? Enter it to continue without billing.</p>
            <div class="promo-entry">
              <input [(ngModel)]="promo" placeholder="ENTER CODE" data-testid="promo-input"
                     (ngModelChange)="promoError = ''" />
            </div>
            <div class="err" *ngIf="promoError" data-testid="promo-error">{{ promoError }}</div>
          </div>
        </div>

        <div class="panel summary">
          <h2>Summary</h2>
          <div class="line"><span class="k">{{ planName() }}</span><span>{{ listPrice() }}</span></div>
          <div class="promo-chip" *ngIf="promo.trim()">🎁 Promotion <b>{{ promo.trim() }}</b> applied</div>
          <div class="line disc" *ngIf="promo.trim()"><span class="k">Promotion credit</span><span>−{{ listPrice() }}</span></div>
          <div class="tot"><span>Due today</span><span data-testid="due">{{ dueToday() }}</span></div>
          <button class="btn" (click)="confirm()" [disabled]="busy" data-testid="confirm">
            {{ busy ? 'Processing…' : 'Confirm' }}
          </button>
          <div class="reassure"><span class="lock">🔒</span> {{ promo.trim() ? 'Covered by your promotion — no payment needed.' : 'No card required during preview.' }}</div>
          <div class="back"><a (click)="back()">← Back to plans</a></div>
          <div class="err" *ngIf="error" data-testid="error">{{ error }}</div>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./billing.scss'],
})
export class ReviewComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(BillingApiService);

  plan = 'payg';
  // Set only when changing an existing cluster's plan (?cluster=<name>); blank for a
  // new cluster, whose name is assigned during setup after payment.
  cluster = '';
  existingCluster = false;
  promo = '';
  promoError = '';
  busy = false;
  error = '';

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.plan = q.get('plan') || 'payg';
    this.cluster = q.get('cluster') || '';
    this.existingCluster = this.cluster.trim().length > 0;
    this.promo = q.get('promo') || '';
  }

  planName(): string {
    return this.plan === 'enterprise' ? 'Enterprise' : 'Pay as you go';
  }

  listPrice(): string {
    return this.plan === 'payg' ? '£150.00' : '£0.00';
  }

  budgetLine(): string {
    return this.plan === 'payg' ? '£150 / month' : 'Custom';
  }

  dueToday(): string {
    return this.promo.trim() ? '£0.00' : this.listPrice();
  }

  back(): void {
    this.router.navigate(['/']);
  }

  confirm(): void {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.error = '';
    this.api
      .createOrder({
        planCode: this.plan,
        // Omit cluster for a new purchase (named later); pass it when changing an
        // existing cluster's plan.
        clusterName: this.existingCluster ? this.cluster.trim() : undefined,
        promoCode: this.promo.trim() || undefined,
      })
      .subscribe({
        next: (order: Order) => this.pay(order.id),
        error: (e) => this.fail(e),
      });
  }

  private pay(orderId: string): void {
    this.api.payOrder(orderId).subscribe({
      next: (order: Order) =>
        this.router.navigate(['/success'], {
          queryParams: { order: order.id, plan: this.plan, cluster: order.clusterName || undefined, promo: this.promo.trim() || undefined },
        }),
      error: (e) => this.fail(e),
    });
  }

  private fail(e: unknown): void {
    this.busy = false;
    const err = e as { error?: { error?: string }; message?: string };
    this.error = err?.error?.error || err?.message || 'Something went wrong. Please try again.';
  }
}
