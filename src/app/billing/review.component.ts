import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { BillingApiService, Order } from './billing-api.service';

/**
 * ReviewComponent — step 2. Review the order + cluster, apply the promotion, and
 * confirm. Confirm creates the order then pays it (the mock PSP accepts; a
 * promotion zeroes the amount). Mirrors design/billing/03-review-pay.html.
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
        <div class="panel">
          <h2>Your order</h2>
          <div class="row"><span class="k">Plan</span><span class="v">{{ planName() }}</span></div>
          <div class="row"><span class="k">Cluster name</span><span class="v" data-testid="r-cluster">{{ cluster }}</span></div>
          <div class="row"><span class="k">Region</span><span class="v">{{ region }}</span></div>
          <div class="row" *ngIf="promo"><span class="k">Promotion</span><span class="v"><span class="promo-tag">{{ promo }}</span></span></div>
        </div>

        <div class="panel summary">
          <h2>Summary</h2>
          <div class="line"><span class="k">{{ planName() }}</span><span>{{ listPrice() }}</span></div>
          <div class="promo-chip" *ngIf="promo">🎁 Promotion <b>{{ promo }}</b> applied</div>
          <div class="line disc" *ngIf="promo"><span class="k">Promotion credit</span><span>−{{ listPrice() }}</span></div>
          <div class="tot"><span>Due today</span><span data-testid="due">£0.00</span></div>
          <button class="btn" (click)="confirm()" [disabled]="busy" data-testid="confirm">
            {{ busy ? 'Processing…' : 'Confirm' }}
          </button>
          <div class="reassure"><span class="lock">🔒</span> {{ promo ? 'Covered by your promotion — no payment needed.' : 'No card required during preview.' }}</div>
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
  cluster = '';
  region = '';
  promo = '';
  busy = false;
  error = '';

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.plan = q.get('plan') || 'payg';
    this.cluster = q.get('cluster') || '';
    this.region = q.get('region') || '';
    this.promo = q.get('promo') || '';
  }

  planName(): string {
    return this.plan === 'enterprise' ? 'Enterprise' : 'Pay as you go';
  }

  listPrice(): string {
    return this.plan === 'payg' ? '£150.00' : '£0.00';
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
      .createOrder({ planCode: this.plan, clusterName: this.cluster, region: this.region, promoCode: this.promo || undefined })
      .subscribe({
        next: (order: Order) => this.pay(order.id),
        error: (e) => this.fail(e),
      });
  }

  private pay(orderId: string): void {
    this.api.payOrder(orderId).subscribe({
      next: (order: Order) =>
        this.router.navigate(['/success'], {
          queryParams: { order: order.id, plan: this.plan, cluster: this.cluster, region: this.region, promo: this.promo || undefined },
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
