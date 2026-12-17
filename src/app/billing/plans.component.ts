import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';

import { FeatureRow, PlanRow, SubscriptionApiService } from '../clusters/cluster-api.service';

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

/** priceMicros -> "£150" (whole pounds; the plans are priced in round pounds). */
export function money(micros: number): string {
  const whole = Math.round(micros / 1_000_000);
  return '£' + whole.toLocaleString('en-GB');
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

      <div class="addons" *ngIf="addons.length">
        <h2>Add-ons</h2>
        <p class="sub">Optional capabilities for this cluster. You can add more later.</p>
        <div class="card addon" *ngFor="let a of addons" [class.sel]="addonSelected(a.code)"
             (click)="toggleAddon(a.code)" [attr.data-testid]="'addon-' + a.code">
          <div class="pname">{{ a.name }}</div>
          <div class="pdesc">{{ a.description }}</div>
          <div class="price">{{ money(a.priceMicros) }}<small> /mo</small></div>
        </div>
      </div>

      <p class="err" *ngIf="error" data-testid="error">{{ error }}</p>

      <div class="foot">
        <span class="note">Enterprise is quoted by our team. Pay as you go starts as soon as you confirm.</span>
        <button class="btn btn-primary" (click)="continue()" [disabled]="!canContinue()" data-testid="continue">Continue →</button>
      </div>
    </div>
  `,
  styleUrls: ['./billing.scss'],
})
export class PlansComponent implements OnInit {
  private router = inject(Router);
  private subs = inject(SubscriptionApiService);

  plans: Plan[] = [];
  addons: FeatureRow[] = [];
  selected = '';
  selectedAddons: string[] = [];
  loading = true;
  error = '';

  ngOnInit(): void {
    this.subs.listPlans().subscribe({
      next: (r) => {
        this.plans = (r.items || []).map((p) => this.toPlan(p));
        if (!this.selected && this.plans.length) {
          const first = this.plans.find((p) => !p.contactSales) || this.plans[0];
          this.selected = first.code;
        }
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.error = 'Could not load the plans. Please try again.';
      },
    });
    this.subs.listFeatures().subscribe({
      next: (r) => (this.addons = r.items || []),
      error: () => (this.addons = []),
    });
  }

  private toPlan(p: PlanRow): Plan {
    const contactSales = p.priceMicros <= 0 && p.billingModel !== 'pay_as_you_go';
    return {
      code: p.code,
      name: p.name,
      desc: p.description,
      price: contactSales ? 'Contact sales' : money(p.priceMicros),
      priceSub: contactSales ? undefined : '/mo',
      contactSales,
      features: p.baseBudgetMicros > 0 ? [money(p.baseBudgetMicros) + ' included budget / month'] : [],
    };
  }

  money(micros: number): string {
    return money(micros);
  }

  toggleAddon(code: string): void {
    const i = this.selectedAddons.indexOf(code);
    if (i >= 0) {
      this.selectedAddons.splice(i, 1);
    } else {
      this.selectedAddons.push(code);
    }
  }

  addonSelected(code: string): boolean {
    return this.selectedAddons.indexOf(code) >= 0;
  }

  canContinue(): boolean {
    const p = this.plans.find((x) => x.code === this.selected);
    return !!p && !p.contactSales;
  }

  continue(): void {
    if (!this.canContinue()) {
      return;
    }
    const q: Record<string, string> = { plan: this.selected };
    if (this.selectedAddons.length) {
      q['features'] = this.selectedAddons.slice().sort().join(',');
    }
    this.router.navigate(['/review'], { queryParams: q });
  }
}
