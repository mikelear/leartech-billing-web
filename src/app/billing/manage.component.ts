import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { BillingApiService, Order } from './billing-api.service';

/**
 * ManageComponent — the standing screen. The Payment Admin's orders (one per
 * cluster) with status, and an "Add cluster" that re-enters the journey.
 */
@Component({
  standalone: false,
  selector: 'app-manage',
  template: `
    <div class="wrap" data-testid="manage-page">
      <h1>Your clusters</h1>
      <p class="sub">Each cluster is its own subscription. Add another any time.</p>

      <div class="panel" *ngIf="orders.length; else empty">
        <div class="order-row" *ngFor="let o of orders" [attr.data-testid]="'order-' + o.clusterName">
          <div>
            <div class="oc">{{ o.clusterName || 'No cluster yet' }}</div>
            <div class="om">
              {{ planName(o.planCode) }}
              <span class="promo-flag" *ngIf="o.promoCode"> · Promo {{ o.promoCode }}</span>
            </div>
          </div>
          <span class="status" [class.paid]="o.status === 'paid' || o.status === 'active'">{{ o.status }}</span>
        </div>
      </div>
      <ng-template #empty>
        <div class="panel"><p class="muted" data-testid="no-orders">No clusters yet.</p></div>
      </ng-template>

      <div class="btns">
        <button class="btn btn-primary" (click)="addCluster()" data-testid="add-cluster">Add a cluster</button>
      </div>
    </div>
  `,
  styleUrls: ['./billing.scss'],
})
export class ManageComponent implements OnInit {
  private api = inject(BillingApiService);
  private router = inject(Router);

  orders: Order[] = [];

  ngOnInit(): void {
    this.api.listOrders().subscribe({
      next: (r) => (this.orders = r.items || []),
      error: () => (this.orders = []),
    });
  }

  planName(code: string): string {
    return code === 'enterprise' ? 'Enterprise' : 'Pay as you go';
  }

  addCluster(): void {
    this.router.navigate(['/']);
  }
}
