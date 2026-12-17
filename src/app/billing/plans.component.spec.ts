import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';

import { PlansComponent, money } from './plans.component';
import { SubscriptionApiService } from '../clusters/cluster-api.service';

const PLANS = [
  { code: 'payg', name: 'Pay as you go', description: 'Usage-billed', billingModel: 'pay_as_you_go',
    priceMicros: 150_000_000, currency: 'GBP', baseBudgetMicros: 150_000_000, active: true },
  { code: 'enterprise', name: 'Enterprise', description: 'Flat monthly', billingModel: 'flat',
    priceMicros: 0, currency: 'GBP', baseBudgetMicros: 100_000_000, active: true },
];
const FEATURES = [
  { code: 'blockchain', name: 'EVM blockchain network', description: 'A private EVM chain', priceMicros: 400_000_000, requires: [] },
];

describe('PlansComponent', () => {
  let fixture: ComponentFixture<PlansComponent>;
  let component: PlansComponent;
  const router = { navigate: jasmine.createSpy('navigate') };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [PlansComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: SubscriptionApiService, useValue: {
          listPlans: () => of({ items: PLANS }),
          listFeatures: () => of({ items: FEATURES }),
        } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(PlansComponent);
    component = fixture.componentInstance;
    router.navigate.calls.reset();
  });

  it('renders the plans the API serves, not screen literals', () => {
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="plan-payg"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="plan-enterprise"]')?.textContent).toContain('Contact sales');
    expect(el.querySelector('[data-testid="plan-payg"]')?.textContent).toContain('£150');
  });

  it('cannot continue on Enterprise (contact sales); can on payg', () => {
    fixture.detectChanges();
    component.selected = 'enterprise';
    expect(component.canContinue()).toBeFalse();

    component.selected = 'payg';
    expect(component.canContinue()).toBeTrue();
  });

  it('continues to review carrying the plan and nothing else when no add-on is chosen', () => {
    fixture.detectChanges();
    component.selected = 'payg';
    component.continue();
    expect(router.navigate).toHaveBeenCalledWith(['/review'], { queryParams: { plan: 'payg' } });
  });

  it('carries a chosen add-on to the review as a query param', () => {
    fixture.detectChanges();
    component.selected = 'payg';
    component.toggleAddon('blockchain');
    component.continue();
    expect(router.navigate).toHaveBeenCalledWith(['/review'],
      { queryParams: { plan: 'payg', features: 'blockchain' } });
  });

  it('shows the add-on list from the catalogue', () => {
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="addon-blockchain"]')?.textContent).toContain('EVM blockchain network');
    expect(el.querySelector('[data-testid="addon-blockchain"]')?.textContent).toContain('£400');
  });

  it('money formats micros as whole pounds', () => {
    expect(money(150_000_000)).toBe('£150');
    expect(money(400_000_000)).toBe('£400');
  });
});
