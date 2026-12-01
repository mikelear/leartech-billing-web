import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { EnvironmentService } from '@mikelear/leartech-common';

import { BillingApiService } from './billing-api.service';

describe('BillingApiService', () => {
  let service: BillingApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        BillingApiService,
        { provide: EnvironmentService, useValue: { api: 'https://billing-api.example' } },
      ],
    });
    service = TestBed.inject(BillingApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('GET /api/v1/orders', () => {
    service.listOrders().subscribe();
    const req = http.expectOne('https://billing-api.example/api/v1/orders');
    expect(req.request.method).toBe('GET');
    req.flush({ items: [] });
  });

  it('POST /api/v1/orders with the body', () => {
    service.createOrder({ planCode: 'payg', clusterName: 'c', promoCode: 'P' }).subscribe();
    const req = http.expectOne('https://billing-api.example/api/v1/orders');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ planCode: 'payg', clusterName: 'c', promoCode: 'P' });
    req.flush({ id: 'o1' });
  });

  it('POST /api/v1/orders/:id/pay', () => {
    service.payOrder('o1').subscribe();
    const req = http.expectOne('https://billing-api.example/api/v1/orders/o1/pay');
    expect(req.request.method).toBe('POST');
    req.flush({ id: 'o1', status: 'paid' });
  });

  it('propagates a 500 on listOrders', () => {
    let errored = false;
    service.listOrders().subscribe({ error: () => (errored = true) });
    http.expectOne('https://billing-api.example/api/v1/orders').flush({}, { status: 500, statusText: 'err' });
    expect(errored).toBeTrue();
  });

  it('propagates a 409 on createOrder', () => {
    let status = 0;
    service.createOrder({ planCode: 'payg', clusterName: 'c' }).subscribe({ error: (e) => (status = e.status) });
    http.expectOne('https://billing-api.example/api/v1/orders').flush({ error: 'exists' }, { status: 409, statusText: 'conflict' });
    expect(status).toBe(409);
  });
});
