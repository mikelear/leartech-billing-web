import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { loadStripe, Stripe, StripeElements } from '@stripe/stripe-js';

// Seam so tests can stub the Stripe loader without a real network/SDK load.
export type StripeLoader = (key: string) => Promise<Stripe | null>;
import { EnvironmentService } from '@mikelear/leartech-common';
import { BillingApiService, Order, PayResponse } from './billing-api.service';
import { FeatureRow, SubscriptionApiService } from '../clusters/cluster-api.service';
import { money } from './plans.component';

/**
 * ReviewComponent — step 2. Review the plan, apply a promotion code (the one place a
 * code is entered), and confirm. Confirm creates the order then pays it.
 *
 * Payment paths:
 *   - a promotion-covered £0 order (or the mock PSP) settles synchronously → straight
 *     to /success.
 *   - a real Stripe charge returns a clientSecret; the review page mounts the Stripe
 *     Payment Element, the user enters a card, and confirmPayment settles it. The
 *     webhook marks the order paid; the browser is redirected to /success.
 *
 * Cluster name is OPTIONAL: for a NEW cluster it's assigned during setup (left blank);
 * for CHANGING an existing cluster's plan the caller passes ?cluster=<name> (read-only).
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

          <div class="panel" *ngIf="!cardStage">
            <h2>Promotion code</h2>
            <p class="muted small">Have a code from sales? Enter it to continue without billing.</p>
            <div class="promo-entry">
              <input [(ngModel)]="promo" placeholder="ENTER CODE" data-testid="promo-input"
                     (ngModelChange)="promoError = ''" />
            </div>
            <div class="err" *ngIf="promoError" data-testid="promo-error">{{ promoError }}</div>
          </div>

          <div class="panel" *ngIf="cardStage">
            <h2>Card details</h2>
            <p class="muted small">Enter your card to complete payment. Test mode — use 4242 4242 4242 4242.</p>
            <div id="payment-element" data-testid="payment-element"></div>
          </div>
        </div>

        <div class="panel summary">
          <h2>Summary</h2>
          <div class="line"><span class="k">{{ planName() }}</span><span>{{ listPrice() }}</span></div>
          <div class="line" *ngFor="let a of addons">
            <span class="k">{{ a.name }}</span><span>{{ money(a.priceMicros) }}/mo</span>
          </div>
          <div class="promo-chip" *ngIf="promo.trim()">🎁 Promotion <b>{{ promo.trim() }}</b> applied<span class="chip-note"> · single-use</span></div>
          <div class="line disc" *ngIf="promo.trim()"><span class="k">Promotion credit</span><span>−{{ listPrice() }}</span></div>
          <div class="tot"><span>Due today</span><span data-testid="due">{{ dueToday() }}</span></div>

          <button *ngIf="!cardStage" class="btn btn-primary" (click)="confirm()" [disabled]="busy" data-testid="confirm">
            {{ busy ? 'Processing…' : (promo.trim() ? 'Confirm' : 'Continue to payment') }}
          </button>
          <button *ngIf="cardStage" class="btn btn-primary" (click)="payWithCard()" [disabled]="busy" data-testid="pay-card">
            {{ busy ? 'Processing…' : 'Pay ' + listPrice() }}
          </button>

          <div class="reassure"><span class="lock">🔒</span>
            {{ promo.trim() ? 'Covered by your promotion — no payment needed.' : 'Payments are processed securely by Stripe.' }}
          </div>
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
  private env = inject(EnvironmentService);
  private subs = inject(SubscriptionApiService);

  plan = 'payg';
  // Set only when changing an existing cluster's plan (?cluster=<name>); blank for a
  // new cluster, whose name is assigned during setup after payment.
  cluster = '';
  existingCluster = false;
  promo = '';
  promoError = '';
  busy = false;
  error = '';

  // Stripe card stage: shown after an async charge returns a clientSecret.
  cardStage = false;
  // Overridable in tests; defaults to the real @stripe/stripe-js loader.
  protected stripeLoader: StripeLoader = (k) => loadStripe(k);
  private stripe: Stripe | null = null;
  private elements: StripeElements | null = null;
  private orderId = '';

  /** Add-on codes carried in ?features=blockchain,blocklist. */
  featureCodes: string[] = [];
  /** The catalogue rows for those codes (name + price for the summary). */
  addons: FeatureRow[] = [];

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.plan = q.get('plan') || 'payg';
    this.cluster = q.get('cluster') || '';
    this.existingCluster = this.cluster.trim().length > 0;
    this.promo = q.get('promo') || '';
    this.featureCodes = (q.get('features') || '').split(',').map((c) => c.trim()).filter((c) => c.length > 0);
    if (this.featureCodes.length) {
      this.subs.listFeatures().subscribe({
        next: (r) => {
          const byCode = new Map((r.items || []).map((f) => [f.code, f]));
          this.addons = this.featureCodes.map((c) => byCode.get(c)).filter((f): f is FeatureRow => !!f);
        },
        error: () => (this.addons = []),
      });
    }
  }

  money(micros: number): string {
    return money(micros);
  }

  addonsTotalMicros(): number {
    return this.addons.reduce((all, a) => all + a.priceMicros, 0);
  }

  addonsLine(): string {
    return money(this.addonsTotalMicros());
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
    if (this.promo.trim()) {
      return '£0.00';
    }
    const base = this.plan === 'payg' ? 150_000_000 : 0;
    const total = base + this.addonsTotalMicros();
    return '£' + Math.round(total / 1_000_000).toFixed(2);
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
        clusterName: this.existingCluster ? this.cluster.trim() : undefined,
        promoCode: this.promo.trim() || undefined,
        // The add-ons chosen on the subscribe screen travel ON THE ORDER: billing-api prices them, and a paid
        // order grants each to the subscription — without them the selection is only a line on this page.
        ...(this.featureCodes.length ? { features: this.featureCodes } : {}),
      })
      .subscribe({
        next: (order: Order) => this.pay(order.id),
        error: (e) => this.fail(e),
      });
  }

  private pay(orderId: string): void {
    this.orderId = orderId;
    this.api.payOrder(orderId).subscribe({
      next: (res: PayResponse) => {
        if (res.clientSecret) {
          // Async Stripe charge — collect the card on this page before settling.
          void this.mountCard(res.clientSecret);
        } else {
          // Synchronous settle (promotion-covered / mock) — done. res.order is the
          // settled order; fall back to the id we hold if absent.
          this.toSuccess(res.order);
        }
      },
      error: (e) => this.fail(e),
    });
  }

  // mountCard shows the Stripe Payment Element for the returned PaymentIntent.
  private async mountCard(clientSecret: string): Promise<void> {
    const envCfg = this.env.getEnvironment() as Record<string, unknown>;
    const pk = typeof envCfg['stripePublishableKey'] === 'string' ? (envCfg['stripePublishableKey'] as string) : '';
    if (!pk) {
      this.fail({ message: 'Card payment is not configured (no publishable key).' });
      return;
    }
    this.stripe = await this.stripeLoader(pk);
    if (!this.stripe) {
      this.fail({ message: 'Could not load the payment form. Please retry.' });
      return;
    }
    this.elements = this.stripe.elements({ clientSecret });
    this.cardStage = true;
    this.busy = false;
    // The #payment-element div exists after cardStage flips; mount next tick.
    setTimeout(() => {
      const el = this.elements?.create('payment');
      el?.mount('#payment-element');
    });
  }

  // payWithCard confirms the PaymentIntent. On success the webhook settles the order
  // and Stripe redirects to /success; confirmPayment handles the redirect.
  async payWithCard(): Promise<void> {
    if (this.busy || !this.stripe || !this.elements) {
      return;
    }
    this.busy = true;
    this.error = '';
    const returnUrl =
      `${window.location.origin}/success?order=${encodeURIComponent(this.orderId)}&plan=${encodeURIComponent(this.plan)}` +
      (this.featureCodes.length ? `&features=${encodeURIComponent(this.featureCodes.join(','))}` : '');
    const { error } = await this.stripe.confirmPayment({
      elements: this.elements,
      confirmParams: { return_url: returnUrl },
    });
    // confirmPayment only returns here on an immediate error; success redirects away.
    if (error) {
      this.fail({ message: error.message || 'Payment failed. Please check your card and retry.' });
    }
  }

  private toSuccess(order?: Order): void {
    this.router.navigate(['/success'], {
      queryParams: {
        order: order?.id || this.orderId,
        plan: this.plan,
        cluster: order?.clusterName || undefined,
        promo: this.promo.trim() || undefined,
        features: this.featureCodes.join(',') || undefined,
      },
    });
  }

  private fail(e: unknown): void {
    this.busy = false;
    const err = e as { error?: { error?: string; reason?: string }; message?: string; status?: number };
    // A rejected promotion code answers 409 {error: promo_invalid, reason} — the
    // machine reason maps to copy beside the input, where the fix is.
    if (err?.error?.error === 'promo_invalid') {
      this.promoError = promoReasonCopy(err.error.reason);
      this.error = '';
      return;
    }
    this.error = err?.error?.error || err?.message || 'Something went wrong. Please try again.';
  }
}

// promoReasonCopy maps subscription-api's machine reasons to customer copy. The
// input keeps focus so the code can be fixed in place.
export function promoReasonCopy(reason: string | undefined): string {
  switch (reason) {
    case 'expired':
      return 'This promotion code has expired.';
    case 'not_yet_valid':
      return 'This promotion code is not active yet.';
    case 'already_redeemed':
      return 'This promotion code has already been used.';
    case 'not_assigned':
      return 'This promotion code was issued to a different account.';
    case 'exhausted':
      return 'This promotion code has reached its limit.';
    case 'inactive':
      return 'This promotion code is no longer available.';
    case 'unknown':
      return "We don't recognise that promotion code.";
    default:
      return 'That promotion code could not be applied.';
  }
}
