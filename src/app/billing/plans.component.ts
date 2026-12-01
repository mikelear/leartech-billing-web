import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

interface Plan {
  code: string;
  name: string;
  desc: string;
  price: string;
  priceSub?: string;
  contactSales?: boolean;
  features: string[];
  recommended?: boolean;
}

/**
 * PlansComponent — step 1 of the Payment Admin journey. Choose a plan; that is all
 * this page does. The promotion code and (optional) cluster name live on the review
 * page, and region/provider are chosen later during cluster setup. Mirrors
 * design/billing/02-plans.html.
 */
@Component({
  standalone: false,
  selector: 'app-plans',
  template: `
    <div class="wrap">
      <div class="steps">
        <span class="on">1 · Plan</span><span class="sep">›</span>
        <span>2 · Review</span><span class="sep">›</span><span>3 · Provision</span>
      </div>
      <h1>Choose a plan</h1>
      <p class="sub">One plan per cluster. You can add more clusters later — each is its own subscription.</p>

      <div class="cards">
        <div class="card" *ngFor="let p of plans" [class.sel]="selected === p.code"
             (click)="selected = p.code" [attr.data-testid]="'plan-' + p.code">
          <div class="tag" *ngIf="p.recommended">Recommended</div>
          <div class="pname">{{ p.name }}</div>
          <div class="pdesc">{{ p.desc }}</div>
          <div class="price" [class.sales]="p.contactSales">
            {{ p.price }}<small *ngIf="p.priceSub"> {{ p.priceSub }}</small>
          </div>
          <ul class="feat">
            <li *ngFor="let f of p.features">{{ f }}</li>
          </ul>
        </div>
      </div>

      <div class="foot">
        <span class="note">Enterprise is quoted by our team. Pay as you go starts as soon as you confirm.</span>
        <button class="btn btn-primary" (click)="continue()" [disabled]="!canContinue()" data-testid="continue">Continue →</button>
      </div>
    </div>
  `,
  styleUrls: ['./billing.scss'],
})
export class PlansComponent {
  private router = inject(Router);

  plans: Plan[] = [
    {
      code: 'payg', name: 'Pay as you go',
      desc: 'Usage-billed. Start now; raise the budget with top-ups whenever you need more.',
      price: '£150', priceSub: '/mo',
      features: ['£150 included budget / month', 'One cluster, fully managed', 'Top up on demand', 'All platform capabilities'],
    },
    {
      code: 'enterprise', name: 'Enterprise',
      desc: 'Flat monthly with a large included budget, priority support and an SLA. For production workloads.',
      price: 'Contact sales', contactSales: true,
      features: ['Custom included budget', 'Multiple clusters & regions', 'Priority support & SLA', 'Volume & committed-use pricing'],
    },
  ];
  selected = 'payg';

  canContinue(): boolean {
    const p = this.plans.find((x) => x.code === this.selected);
    return !!p && !p.contactSales;
  }

  continue(): void {
    if (!this.canContinue()) {
      return;
    }
    this.router.navigate(['/review'], { queryParams: { plan: this.selected } });
  }
}
