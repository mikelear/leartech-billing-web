import { TestBed, ComponentFixture } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { PlansComponent } from './plans.component';

describe('PlansComponent', () => {
  let fixture: ComponentFixture<PlansComponent>;
  let component: PlansComponent;
  const router = { navigate: jasmine.createSpy('navigate') };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [PlansComponent],
      imports: [FormsModule],
      providers: [{ provide: Router, useValue: router }],
    }).compileComponents();
    fixture = TestBed.createComponent(PlansComponent);
    component = fixture.componentInstance;
    router.navigate.calls.reset();
  });

  it('cannot continue on Enterprise (contact sales) or without a cluster name', () => {
    component.selected = 'enterprise';
    component.clusterName = 'acme';
    expect(component.canContinue()).toBeFalse();

    component.selected = 'payg';
    component.clusterName = '';
    expect(component.canContinue()).toBeFalse();
  });

  it('continues on payg with a cluster name, carrying the promo code', () => {
    component.selected = 'payg';
    component.clusterName = 'acme-eu';
    component.region = 'europe-west2';
    component.promoCode = 'LAUNCH-2026';
    expect(component.canContinue()).toBeTrue();

    component.continue();
    expect(router.navigate).toHaveBeenCalledWith(['/review'], {
      queryParams: { plan: 'payg', cluster: 'acme-eu', region: 'europe-west2', promo: 'LAUNCH-2026' },
    });
  });
});
