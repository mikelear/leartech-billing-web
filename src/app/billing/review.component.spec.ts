import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ReviewComponent } from './review.component';
import { BillingApiService, Order } from './billing-api.service';

const ORDER: Order = {
  id: 'o1', tenantId: 't', planCode: 'payg', clusterName: '',
  status: 'awaiting_payment', amountMicros: 0, currency: 'GBP', createdAt: '', updatedAt: '',
};

function setup(params: Record<string, string>) {
  const router = { navigate: jasmine.createSpy('navigate') };
  const api = {
    createOrder: jasmine.createSpy('createOrder'),
    payOrder: jasmine.createSpy('payOrder'),
  };
  TestBed.configureTestingModule({
    declarations: [ReviewComponent],
    providers: [
      { provide: Router, useValue: router },
      { provide: BillingApiService, useValue: api },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => params[k] ?? null } } } },
    ],
  });
  const fixture = TestBed.createComponent(ReviewComponent);
  return { fixture, component: fixture.componentInstance, router, api };
}

describe('ReviewComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('a NEW purchase (no cluster) creates a clusterless order with the typed promo', () => {
    const { component, router, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ ...ORDER, status: 'paid' }));
    component.ngOnInit();
    expect(component.existingCluster).toBeFalse();

    component.promo = ' LAUNCH-2026 ';
    component.confirm();

    expect(api.createOrder).toHaveBeenCalledWith({ planCode: 'payg', clusterName: undefined, promoCode: 'LAUNCH-2026' });
    expect(api.payOrder).toHaveBeenCalledWith('o1');
    expect(router.navigate).toHaveBeenCalledWith(['/success'], jasmine.any(Object));
  });

  it('changing an EXISTING cluster passes its name', () => {
    const { component, api } = setup({ plan: 'enterprise', cluster: 'acme-prod-eu' });
    api.createOrder.and.returnValue(of({ ...ORDER, clusterName: 'acme-prod-eu' }));
    api.payOrder.and.returnValue(of({ ...ORDER, clusterName: 'acme-prod-eu', status: 'paid' }));
    component.ngOnInit();
    expect(component.existingCluster).toBeTrue();

    component.confirm();
    expect(api.createOrder).toHaveBeenCalledWith({ planCode: 'enterprise', clusterName: 'acme-prod-eu', promoCode: undefined });
  });

  it('due today is £0 with a promo, the list price without', () => {
    const { component } = setup({ plan: 'payg' });
    component.ngOnInit();
    expect(component.dueToday()).toBe('£150.00');
    component.promo = 'LAUNCH-2026';
    expect(component.dueToday()).toBe('£0.00');
  });

  it('surfaces a create error without navigating', () => {
    const { component, router, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(throwError(() => ({ error: { error: 'conflict' } })));
    component.ngOnInit();
    component.confirm();

    expect(component.busy).toBeFalse();
    expect(component.error).toBe('conflict');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
