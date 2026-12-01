import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';

import { SuccessComponent } from './success.component';

describe('SuccessComponent', () => {
  let fixture: ComponentFixture<SuccessComponent>;
  let component: SuccessComponent;
  const router = { navigate: jasmine.createSpy('navigate') };
  const params: Record<string, string> = { plan: 'payg', cluster: 'acme-eu', region: 'europe-west2', promo: 'LAUNCH-2026' };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SuccessComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => params[k] ?? null } } } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SuccessComponent);
    component = fixture.componentInstance;
    router.navigate.calls.reset();
  });

  it('reads the order details from the query params', () => {
    component.ngOnInit();
    expect(component.cluster).toBe('acme-eu');
    expect(component.planName()).toBe('Pay as you go');
    expect(component.promo).toBe('LAUNCH-2026');
  });

  it('renders the active-subscription panel with the cluster', () => {
    component.ngOnInit();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="success-page"]')).toBeTruthy();
    expect(el.textContent).toContain('acme-eu');
    expect(el.textContent).toContain('Your subscription is active');
  });

  it('manage and add-another navigate', () => {
    component.manage();
    expect(router.navigate).toHaveBeenCalledWith(['/manage']);
    component.addAnother();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });
});
