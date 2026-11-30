import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ManageComponent } from './manage.component';
import { BillingApiService, Order } from './billing-api.service';

const ORDERS: Order[] = [
  { id: 'o1', tenantId: 't', planCode: 'payg', clusterName: 'acme-eu', region: 'europe-west2', status: 'paid', amountMicros: 0, currency: 'GBP', createdAt: '', updatedAt: '' },
  { id: 'o2', tenantId: 't', planCode: 'enterprise', clusterName: 'acme-us', region: 'us-east1', status: 'awaiting_payment', amountMicros: 0, currency: 'GBP', createdAt: '', updatedAt: '' },
];

describe('ManageComponent', () => {
  let fixture: ComponentFixture<ManageComponent>;
  let component: ManageComponent;
  const router = { navigate: jasmine.createSpy('navigate') };
  const api = { listOrders: jasmine.createSpy('listOrders') };

  function build(): void {
    fixture = TestBed.createComponent(ManageComponent);
    component = fixture.componentInstance;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ManageComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: BillingApiService, useValue: api },
      ],
    }).compileComponents();
    router.navigate.calls.reset();
    api.listOrders.calls.reset();
  });

  it('lists the tenant orders', () => {
    api.listOrders.and.returnValue(of({ items: ORDERS }));
    build();
    component.ngOnInit();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="order-acme-eu"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="order-acme-us"]')).toBeTruthy();
    expect(el.textContent).toContain('Pay as you go');
  });

  it('shows an empty state and still lets you add a cluster', () => {
    api.listOrders.and.returnValue(of({ items: [] }));
    build();
    component.ngOnInit();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="no-orders"]')).toBeTruthy();
    component.addCluster();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('tolerates a list error (shows empty, does not throw)', () => {
    api.listOrders.and.returnValue(throwError(() => new Error('boom')));
    build();
    component.ngOnInit();
    expect(component.orders).toEqual([]);
  });
});
