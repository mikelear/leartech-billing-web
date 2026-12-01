import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';

import { PlansComponent } from './plans.component';

describe('PlansComponent', () => {
  let fixture: ComponentFixture<PlansComponent>;
  let component: PlansComponent;
  const router = { navigate: jasmine.createSpy('navigate') };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [PlansComponent],
      providers: [{ provide: Router, useValue: router }],
    }).compileComponents();
    fixture = TestBed.createComponent(PlansComponent);
    component = fixture.componentInstance;
    router.navigate.calls.reset();
  });

  it('cannot continue on Enterprise (contact sales); can on payg', () => {
    component.selected = 'enterprise';
    expect(component.canContinue()).toBeFalse();

    component.selected = 'payg';
    expect(component.canContinue()).toBeTrue();
  });

  it('continues to review carrying only the plan (no cluster/promo here)', () => {
    component.selected = 'payg';
    component.continue();
    expect(router.navigate).toHaveBeenCalledWith(['/review'], { queryParams: { plan: 'payg' } });
  });

  it('renders both plan cards and no cluster/promo inputs', () => {
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="plan-payg"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="plan-enterprise"]')?.textContent).toContain('Contact sales');
    // The promotion code + cluster fields moved to the review page.
    expect(el.querySelector('[data-testid="promo-input"]')).toBeNull();
    expect(el.querySelector('[data-testid="cluster-input"]')).toBeNull();
  });
});
