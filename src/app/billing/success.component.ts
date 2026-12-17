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
      <p class="sub">All set. Your cluster is ready to build whenever you are.</p>

      <div class="panel">
        <div class="row"><span class="k">Plan</span><span class="v">{{ planName() }}</span></div>
        <div class="row"><span class="k">Cluster</span><span class="v">{{ cluster || 'Named during setup' }}</span></div>
        <div class="row" *ngIf="promo"><span class="k">Promotion</span><span class="v"><span class="promo-tag">{{ promo }}</span></span></div>
        <div class="row"><span class="k">Status</span><span class="v">Active</span></div>
        <div class="prov"><span>⟳</span> Build your cluster when you're ready — we'll email you when it's up.</div>
      </div>

      <div class="btns">
        <button class="btn btn-ghost" (click)="manage()">Manage subscriptions</button>
        <a
          class="btn btn-primary"
          [routerLink]="['/clusters/new']"
          [queryParams]="features ? { features: features } : {}"
          data-testid="build-cluster"
          >Build your cluster</a
        >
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
  promo = '';
  /** The add-on codes bought with this subscription, carried through to the setup screen. */
  features = '';

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.plan = q.get('plan') || 'payg';
    this.cluster = q.get('cluster') || '';
    this.promo = q.get('promo') || '';
    this.features = q.get('features') || '';
  }

  planName(): string {
    return this.plan === 'enterprise' ? 'Enterprise' : 'Pay as you go';
  }

  manage(): void {
    this.router.navigate(['/manage']);
  }

}
