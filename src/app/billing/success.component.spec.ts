import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { SuccessComponent } from './success.component';

describe('SuccessComponent', () => {
  let fixture: ComponentFixture<SuccessComponent>;
  let component: SuccessComponent;
  const router = {
    navigate: jasmine.createSpy('navigate'),
    // RouterLink builds its href through these two when the test imports RouterTestingModule.
    createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
    serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/clusters/new'),
    // RouterLink also watches the router's events to keep its href current.
    events: of(),
  };
  const params: Record<string, string> = { plan: 'payg', cluster: 'acme-eu', promo: 'LAUNCH-2026' };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SuccessComponent],
      imports: [RouterTestingModule],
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

  it('carries the add-ons bought on the subscribe screen on to the setup screen', () => {
    params['features'] = 'blockchain';
    component.ngOnInit();
    // THE BUILD LINK IS WHERE THE JOURNEY WOULD DROP THEM: the setup screen reads `?features=`.
    (router.createUrlTree as jasmine.Spy).calls.reset();
    fixture.detectChanges();
    expect(component.features).toBe('blockchain');
    const options = JSON.stringify((router.createUrlTree as jasmine.Spy).calls.mostRecent().args[1]);
    expect(options).toContain('blockchain');
    delete params['features'];
  });

  it('manage navigates and the primary CTA is the build link', () => {
    component.manage();
    expect(router.navigate).toHaveBeenCalledWith(['/manage']);
    const el: HTMLElement = fixture.nativeElement;
    const build = el.querySelector('[data-testid="build-cluster"]') as HTMLAnchorElement;
    expect(build).toBeTruthy();
    expect(build.textContent?.trim()).toBe('Build your cluster');
  });
});
