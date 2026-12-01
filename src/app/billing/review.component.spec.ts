import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ReviewComponent } from './review.component';
import { BillingApiService, Order } from './billing-api.service';

const ORDER: Order = {
  id: 'o1', tenantId: 't', planCode: 'payg', clusterName: 'acme-eu', region: 'europe-west2',
  status: 'awaiting_payment', amountMicros: 0, currency: 'GBP', createdAt: '', updatedAt: '',
};

describe('ReviewComponent', () => {
  let fixture: ComponentFixture<ReviewComponent>;
  let component: ReviewComponent;
  const router = { navigate: jasmine.createSpy('navigate') };
  const api = {
    createOrder: jasmine.createSpy('createOrder'),
    payOrder: jasmine.createSpy('payOrder'),
  };
  const route = {
    snapshot: { queryParamMap: new Map(Object.entries({ plan: 'payg', cluster: 'acme-eu', region: 'europe-west2', promo: 'LAUNCH-2026' })) },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ReviewComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: BillingApiService, useValue: api },
        // ActivatedRoute.snapshot.queryParamMap.get(key)
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => (route.snapshot.queryParamMap as Map<string, string>).get(k) ?? null } } } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReviewComponent);
    component = fixture.componentInstance;
    router.navigate.calls.reset();
    api.createOrder.calls.reset();
    api.payOrder.calls.reset();
  });

  it('confirm creates then pays the order and goes to success', () => {
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ ...ORDER, status: 'paid' }));
    component.ngOnInit();
    component.confirm();

    expect(api.createOrder).toHaveBeenCalledWith({ planCode: 'payg', clusterName: 'acme-eu', region: 'europe-west2', promoCode: 'LAUNCH-2026' });
    expect(api.payOrder).toHaveBeenCalledWith('o1');
    expect(router.navigate).toHaveBeenCalledWith(['/success'], jasmine.any(Object));
  });

  it('surfaces a create error without navigating', () => {
    api.createOrder.and.returnValue(throwError(() => ({ error: { error: 'conflict' } })));
    component.ngOnInit();
    component.confirm();

    expect(component.busy).toBeFalse();
    expect(component.error).toBe('conflict');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
