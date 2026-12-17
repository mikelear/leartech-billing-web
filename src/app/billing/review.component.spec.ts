import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { EnvironmentService } from '@mikelear/leartech-common';

import { ReviewComponent } from './review.component';
import { BillingApiService, Order } from './billing-api.service';
import { SubscriptionApiService } from '../clusters/cluster-api.service';

const ORDER: Order = {
  id: 'o1', tenantId: 't', planCode: 'payg', clusterName: '',
  status: 'awaiting_payment', amountMicros: 0, currency: 'GBP', createdAt: '', updatedAt: '',
};

function setup(params: Record<string, string>, env: Record<string, unknown> = {}) {
  const router = { navigate: jasmine.createSpy('navigate') };
  const api = {
    createOrder: jasmine.createSpy('createOrder'),
    payOrder: jasmine.createSpy('payOrder'),
  };
  const environment = {
    get api() { return 'http://localhost'; },
    getEnvironment: () => env,
  };
  TestBed.configureTestingModule({
    declarations: [ReviewComponent],
    providers: [
      { provide: Router, useValue: router },
      { provide: BillingApiService, useValue: api },
      { provide: EnvironmentService, useValue: environment },
      { provide: SubscriptionApiService, useValue: {
        listFeatures: () => of({ items: [
          { code: 'blockchain', name: 'EVM blockchain network', description: 'A private EVM chain', priceMicros: 400_000_000, requires: [] },
        ] }),
      } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => params[k] ?? null } } } },
    ],
  });
  const fixture = TestBed.createComponent(ReviewComponent);
  return { fixture, component: fixture.componentInstance, router, api };
}

describe('ReviewComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('a promotion-covered order settles synchronously → success (no card stage)', () => {
    const { component, router, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(of(ORDER));
    // Synchronous settle: no clientSecret.
    api.payOrder.and.returnValue(of({ order: { ...ORDER, status: 'paid' } }));
    component.ngOnInit();

    component.promo = 'LAUNCH-2026';
    component.confirm();

    expect(api.createOrder).toHaveBeenCalledWith({ planCode: 'payg', clusterName: undefined, promoCode: 'LAUNCH-2026' });
    expect(component.cardStage).toBeFalse();
    expect(router.navigate).toHaveBeenCalledWith(['/success'], jasmine.any(Object));
  });

  it('an async Stripe charge with no publishable key surfaces an error, not a card stage', () => {
    // clientSecret returned but env has no stripePublishableKey → fail gracefully.
    const { component, api } = setup({ plan: 'payg' }, {});
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ order: ORDER, clientSecret: 'pi_x_secret_y', provider: 'stripe' }));
    component.ngOnInit();
    component.confirm();

    // mountCard runs async; the no-key branch sets the error synchronously inside the
    // promise microtask — assert on the next tick.
    return Promise.resolve().then(() => {
      expect(component.cardStage).toBeFalse();
      expect(component.error).toContain('not configured');
    });
  });

  it('changing an EXISTING cluster passes its name', () => {
    const { component, api } = setup({ plan: 'enterprise', cluster: 'acme-prod-eu' });
    api.createOrder.and.returnValue(of({ ...ORDER, clusterName: 'acme-prod-eu' }));
    api.payOrder.and.returnValue(of({ order: { ...ORDER, clusterName: 'acme-prod-eu', status: 'paid' } }));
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

  it('carries an add-on from ?features= into the summary and the due total', () => {
    const { component } = setup({ plan: 'payg', features: 'blockchain' });
    component.ngOnInit();
    expect(component.addons.length).toBe(1);
    expect(component.addons[0].code).toBe('blockchain');
    expect(component.addonsTotalMicros()).toBe(400_000_000);
    // £150 plan + £400 add-on
    expect(component.dueToday()).toBe('£550.00');
    component.promo = 'LAUNCH-2026';
    expect(component.dueToday()).toBe('£0.00');
  });

  it('sends the add-ons ON THE ORDER, and carries them on to success', () => {
    const { component, router, api } = setup({ plan: 'payg', features: 'blockchain' });
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ order: { ...ORDER, status: 'paid' } }));
    component.ngOnInit();
    component.confirm();

    // The selection is not a line on this page: billing-api prices what the order carries and grants it on pay.
    expect(api.createOrder).toHaveBeenCalledWith(jasmine.objectContaining({ features: ['blockchain'] }));
    // And the setup screen has to know which build to promise, so the codes survive the redirect.
    expect(router.navigate).toHaveBeenCalledWith(
      ['/success'],
      jasmine.objectContaining({ queryParams: jasmine.objectContaining({ features: 'blockchain' }) }),
    );
  });

  it('sends no features field for an order with no add-ons', () => {
    const { component, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ order: { ...ORDER, status: 'paid' } }));
    component.ngOnInit();
    component.confirm();

    const sent = api.createOrder.calls.mostRecent().args[0];
    expect(sent['features']).toBeUndefined();
  });

  it('maps a rejected promotion code reason to inline copy by the input', () => {
    const { component, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(throwError(() => ({ error: { error: 'promo_invalid', reason: 'expired' } })));
    component.ngOnInit();
    component.promo = 'SP-OLD1-CODE';
    component.confirm();

    expect(component.busy).toBeFalse();
    expect(component.promoError).toBe('This promotion code has expired.');
    expect(component.error).toBe('');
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

  // A fake Stripe + Elements to drive the card stage without the real SDK.
  function fakeStripe(confirmResult: { error?: { message: string } }) {
    const element = { mount: jasmine.createSpy('mount') };
    const elements = { create: jasmine.createSpy('create').and.returnValue(element) };
    return {
      stripe: {
        elements: jasmine.createSpy('elements').and.returnValue(elements),
        confirmPayment: jasmine.createSpy('confirmPayment').and.returnValue(Promise.resolve(confirmResult)),
      },
      elements,
      element,
    };
  }

  it('async charge: loadStripe returning null surfaces an error', async () => {
    const { component, api } = setup({ plan: 'payg' }, { stripePublishableKey: 'pk_test_x' });
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ order: ORDER, clientSecret: 'cs', provider: 'stripe' }));
    (component as unknown as { stripeLoader: () => Promise<unknown> }).stripeLoader = () => Promise.resolve(null);
    component.ngOnInit();
    component.confirm();
    await new Promise((r) => setTimeout(r));
    expect(component.cardStage).toBeFalse();
    expect(component.error).toContain('Could not load');
  });

  it('async charge: mounts the Payment Element then confirms (error path surfaces a message)', async () => {
    const { component, api } = setup({ plan: 'payg' }, { stripePublishableKey: 'pk_test_x' });
    const fake = fakeStripe({ error: { message: 'card declined' } });
    api.createOrder.and.returnValue(of(ORDER));
    api.payOrder.and.returnValue(of({ order: ORDER, clientSecret: 'cs', provider: 'stripe' }));
    (component as unknown as { stripeLoader: () => Promise<unknown> }).stripeLoader = () => Promise.resolve(fake.stripe);
    component.ngOnInit();
    component.confirm();
    await new Promise((r) => setTimeout(r));
    expect(component.cardStage).toBeTrue();

    await component.payWithCard();
    expect(fake.stripe.confirmPayment).toHaveBeenCalled();
    expect(component.error).toBe('card declined');
  });


  it('sync pay without an order body still navigates using the created order id', () => {
    const { component, router, api } = setup({ plan: 'payg' });
    api.createOrder.and.returnValue(of({ ...ORDER, id: 'o-created' }));
    // Defensive: pay returns no order (older/edge server), only a 200.
    api.payOrder.and.returnValue(of({}));
    component.ngOnInit();
    component.promo = 'LAUNCH-2026';
    component.confirm();
    expect(router.navigate).toHaveBeenCalledWith(['/success'], jasmine.objectContaining({ queryParams: jasmine.objectContaining({ order: 'o-created' }) }));
  });

});
