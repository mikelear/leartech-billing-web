import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { EnvironmentService } from '@mikelear/leartech-common';

/** An order as returned by leartech-billing-api. */
export interface Order {
  id: string;
  tenantId: string;
  planCode: string;
  clusterName: string;
  status: string;
  amountMicros: number;
  currency: string;
  promoCode?: string;
  createdAt: string;
  updatedAt: string;
}

/** A subscription + its budget, read from subscription-api via the user's token. */
export interface Subscription {
  id: string;
  clusterName: string;
  planCode?: string;
  status: string;
}

export interface CreateOrderRequest {
  planCode: string;
  // Optional: a new purchase is clusterless (named later at setup); set only when
  // changing an existing cluster's plan.
  clusterName?: string;
  promoCode?: string;
}

/**
 * BillingApiService is the thin HTTP seam to leartech-billing-api. The OIDC
 * interceptor from provideLeartechAuth attaches the user's access token, which
 * billing-api accepts (aud=leartech-billing-service) and tenant-fences.
 */
@Injectable({ providedIn: 'root' })
export class BillingApiService {
  private http = inject(HttpClient);
  private env = inject(EnvironmentService);

  private base(): string {
    return `${this.env.api}/api/v1`;
  }

  listOrders(): Observable<{ items: Order[] }> {
    return this.http.get<{ items: Order[] }>(`${this.base()}/orders`);
  }

  getOrder(id: string): Observable<Order> {
    return this.http.get<Order>(`${this.base()}/orders/${encodeURIComponent(id)}`);
  }

  createOrder(req: CreateOrderRequest): Observable<Order> {
    return this.http.post<Order>(`${this.base()}/orders`, req);
  }

  payOrder(id: string): Observable<Order> {
    return this.http.post<Order>(`${this.base()}/orders/${encodeURIComponent(id)}/pay`, {});
  }
}
