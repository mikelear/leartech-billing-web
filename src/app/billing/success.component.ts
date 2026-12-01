import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

/**
 * SuccessComponent — step 3. "Your subscription is active." Ends the journey; the
 * create-cluster handoff is a separate service. Mirrors
 * design/billing/05-success.html.
 */
@Component({
  standalone: false,
  selector: 'app-success',
  template: `
    <div class="wrap narrow" data-testid="success-page">
      <div class="check">✓</div>
      <h1>Your subscription is active</h1>
      <p class="sub">All set. We're setting up your cluster now.</p>

      <div class="panel">
        <div class="row"><span class="k">Plan</span><span class="v">{{ planName() }}</span></div>
        <div class="row"><span class="k">Cluster</span><span class="v">{{ cluster }} · {{ region }}</span></div>
        <div class="row" *ngIf="promo"><span class="k">Promotion</span><span class="v"><span class="promo-tag">{{ promo }}</span></span></div>
        <div class="row"><span class="k">Status</span><span class="v">Active · provisioning</span></div>
        <div class="prov"><span>⟳</span> Your cluster is being provisioned — we'll email you when it's ready.</div>
      </div>

      <div class="btns">
        <button class="btn btn-ghost" (click)="manage()">Manage subscriptions</button>
        <button class="btn btn-primary" (click)="addAnother()">Add another cluster</button>
      </div>
    </div>
  `,
  styleUrls: ['./billing.scss'],
})
export class SuccessComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  plan = 'payg';
  cluster = '';
  region = '';
  promo = '';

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

  manage(): void {
    this.router.navigate(['/manage']);
  }

  addAnother(): void {
    this.router.navigate(['/']);
  }
}
