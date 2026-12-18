import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';

import { EnvironmentService, UserContextService } from '@mikelear/leartech-common';

import { ClusterSetupComponent } from './cluster-setup.component';
import { ClusterApiService, SubscriptionApiService } from './cluster-api.service';
import { Cluster, FEATURE_MINUTES, PHASES, TOTAL_MINUTES, domainFor } from './phases';

/**
 * THE SETUP SCREEN ASKS FOR ONE THING, AND THE ORDER OF THE TWO CALLS IS THE POINT.
 *
 * A customer cannot know a GCP project number, and cannot be trusted to spell their own address — it is
 * derived from the name, so there is no domain field to get wrong (the previous screen had one, and it was
 * once filled in with a double dot). What the screen owes the customer instead is the SHAPE of the wait.
 *
 * `POST /customers` must happen BEFORE `POST /clusters`: the registry refuses a cluster whose customer it
 * does not know, and that 404 reads like a typo in the form.
 */
/** The signed-in owner: their address is what the cluster's first admin is seeded with. */
const userCtx = { getCurrentUser: () => ({ email: 'mike.lear@verrian.example' }) };

describe('ClusterSetupComponent', () => {
  let fixture: ComponentFixture<ClusterSetupComponent>;
  let api: jasmine.SpyObj<ClusterApiService>;
  let router: Router;

  /** A cluster as the API returns it, with only the field this component reads. */
  function clusterNamed(name: string): { cluster: Cluster } {
    return { cluster: { clusterName: name } as unknown as Cluster };
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('ClusterApiService', ['registerCustomer', 'create']);
    TestBed.configureTestingModule({
      declarations: [ClusterSetupComponent],
      imports: [FormsModule, RouterTestingModule],
      providers: [
        { provide: ClusterApiService, useValue: api },
        // The estate's base domain comes from the runtime config the chart renders
        // (api.conf.json `baseDomain`) — not from a literal in the component.
        { provide: EnvironmentService, useValue: { getEnvironment: () => ({ baseDomain: 'shipproven.com' }) } },
        { provide: UserContextService, useValue: userCtx },
        {
          provide: SubscriptionApiService,
          useValue: {
            listUnbound: () => of({ items: [{ id: 's1', orderId: 'order-9' }] }),
            listSubscriptionFeatures: () => of({ items: [] }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(ClusterSetupComponent);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));
    fixture.detectChanges();
  });

  function fill(customer: string): void {
    fixture.componentInstance.customer = customer;
    fixture.detectChanges();
  }

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent || '';
  }

  it('asks for the name and nothing else', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('input').length).toBe(1);
    expect(el.querySelector('#domain')).toBeNull();
    expect(text()).toContain('Cluster name');
  });

  it('shows the address and the cluster name the build will create', () => {
    fill('customer8');
    // The address is derived, not typed: this is the sentence that replaces the domain field.
    expect(text()).toContain('customer8.shipproven.com');
    expect(domainFor('customer8', 'shipproven.com')).toBe('customer8.shipproven.com');
    expect(fixture.componentInstance.repoName).toBe('sp-customer-customer8');
    // The name the console will use everywhere afterwards, shown before it is committed to.
    expect(fixture.componentInstance.clusterName).toBe('sp-customer8-gke');
    expect(text()).toContain('sp-customer8-gke');
  });

  it('says what the wait is for: every phase, in order, with a duration and a total', () => {
    const shown = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.ph .t')).map(
      (n) => (n.textContent || '').trim(),
    );
    // The SAME five names the progress screen uses, from the same constant.
    expect(shown).toEqual(PHASES.map((p) => p.name));
    expect(text()).toContain('about ' + TOTAL_MINUTES + ' minutes');
    expect(text()).toContain('~' + PHASES[0].minutes + ' min');
    // And the promise that makes closing the tab safe.
    expect(text()).toContain('You do not need to watch');
  });

  it('registers the customer BEFORE queueing the build', () => {
    const calls: string[] = [];
    api.registerCustomer.and.callFake(() => {
      calls.push('customer');
      return of({ customer: { slug: 'customer8' }, existed: false });
    });
    api.create.and.callFake(() => {
      calls.push('cluster');
      return of(clusterNamed('sp-customer8-gke'));
    });

    fill('customer8');
    fixture.componentInstance.submit();

    expect(calls).toEqual(['customer', 'cluster']);
    // The domain is the derived one, not anything the customer typed.
    expect(api.create).toHaveBeenCalledWith({
      customer: 'customer8',
      domain: 'customer8.shipproven.com',
      orderId: 'order-9',
      adminEmail: 'mike.lear@verrian.example',
    });
  });

  it('navigates to the new cluster so the customer watches it build', () => {
    api.registerCustomer.and.returnValue(of({ customer: { slug: 'customer8' }, existed: false }));
    api.create.and.returnValue(of(clusterNamed('sp-customer8-gke')));

    fill('customer8');
    fixture.componentInstance.submit();

    expect(router.navigate).toHaveBeenCalledWith(['/clusters', 'sp-customer8-gke']);
  });

  it('shows EVERY problem the API named, not just the first', () => {
    api.registerCustomer.and.returnValue(of({ customer: { slug: 'x' }, existed: false }));
    api.create.and.returnValue(
      throwError(() => ({
        error: {
          error: 'the cluster description is not valid',
          problems: ['domain "" is not a hostname', 'customer "x" is not a DNS label'],
        },
      })),
    );

    fill('customer8');
    fixture.componentInstance.submit();

    const c = fixture.componentInstance;
    expect(c.busy).toBeFalse();
    expect(c.error).toContain('domain');
    expect(c.error).toContain('DNS label');
  });

  it('does not queue a build when registering the customer fails', () => {
    api.registerCustomer.and.returnValue(throwError(() => ({ error: { error: 'customer8 is already registered' } })));

    fill('customer8');
    fixture.componentInstance.submit();

    expect(api.create).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error).toContain('already registered');
  });

  it('will not submit an empty name', () => {
    fill('   ');
    fixture.componentInstance.submit();

    expect(api.registerCustomer).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error).toContain('name');
  });
});

// The build consumes the credit: the create carries the unbound subscription's
// orderId so the bind names this cluster on that order's subscription.
describe('ClusterSetupComponent binds the credit', () => {
  it('passes the unbound order id on create', () => {
    const api = {
      registerCustomer: () => of({ customer: { slug: 'acme' }, existed: false }),
      create: jasmine.createSpy('create').and.returnValue(of({ cluster: { clusterName: 'sp-acme-gke' } })),
    };
    TestBed.configureTestingModule({
      imports: [FormsModule, RouterTestingModule],
      declarations: [ClusterSetupComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        // The base domain comes from the runtime config (api.conf.json `baseDomain`); the
        // component derives the address from it, so a test without it renders no address.
        { provide: EnvironmentService, useValue: { getEnvironment: () => ({ baseDomain: 'shipproven.com' }) } },
        { provide: UserContextService, useValue: userCtx },
        {
          provide: SubscriptionApiService,
          useValue: {
            listUnbound: () => of({ items: [{ id: 's1', orderId: 'order-9' }] }),
            listSubscriptionFeatures: () => of({ items: [] }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ClusterSetupComponent);
    fixture.detectChanges(); // ngOnInit loads the credit
    const comp = fixture.componentInstance;
    comp.customer = 'acme';
    comp.submit();
    expect(api.create).toHaveBeenCalledWith({
      customer: 'acme',
      domain: 'acme.shipproven.com',
      orderId: 'order-9',
      adminEmail: 'mike.lear@verrian.example',
    });
  });
});

// THE ADD-ONS BOUGHT ON THE SUBSCRIBE SCREEN REACH THE BUILD: the phases shown are the ones this cluster will
// run, and the create call carries the codes so cluster-api can ask the provisioner for them.
describe('ClusterSetupComponent follows the add-ons bought', () => {
  function setupWith(query: Record<string, string>, bought: string[] = []) {
    const api = {
      registerCustomer: () => of({ customer: { slug: 'acme' }, existed: false }),
      create: jasmine.createSpy('create').and.returnValue(of({ cluster: { clusterName: 'sp-acme-gke' } })),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [FormsModule, RouterTestingModule],
      declarations: [ClusterSetupComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        { provide: EnvironmentService, useValue: { getEnvironment: () => ({ baseDomain: 'shipproven.com' }) } },
        { provide: UserContextService, useValue: userCtx },
        {
          provide: SubscriptionApiService,
          useValue: {
            listUnbound: () => of({ items: [{ id: 's1', orderId: 'order-9' }] }),
            listSubscriptionFeatures: () =>
              of({ items: bought.map((featureCode) => ({ subscriptionId: 's1', featureCode })) }),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: (k: string) => query[k] ?? null } } },
        },
      ],
    });
    const fixture = TestBed.createComponent(ClusterSetupComponent);
    fixture.detectChanges();
    return { api, fixture };
  }

  it('promises the wait of a cluster WITH the add-on, and sends the code on create', () => {
    const { api, fixture } = setupWith({ features: 'blockchain' });
    const comp = fixture.componentInstance;
    expect(comp.features).toEqual(['blockchain']);
    expect(comp.totalMinutes).toBe(TOTAL_MINUTES + FEATURE_MINUTES['blockchain']);
    expect(comp.phases.reduce<string[]>((all, p) => all.concat(p.steps), [])).toContain('blockchain-pool');

    comp.customer = 'acme';
    comp.submit();
    expect(api.create).toHaveBeenCalledWith(jasmine.objectContaining({ features: ['blockchain'] }));
  });

  /**
   * THE SUBSCRIPTION IS THE RECORD, NOT THE URL. A customer who closes the tab and comes back to /clusters/new
   * has no `?features=` at all — and the build then ran without the add-on the order had paid for (measured:
   * the order carried `blockchain`, the cluster row came out `[]`).
   */
  it('reads the add-ons bought from the subscription when the URL carries none', () => {
    const { api, fixture } = setupWith({}, ['blockchain']);
    const comp = fixture.componentInstance;
    expect(comp.features).toEqual(['blockchain']);
    expect(comp.totalMinutes).toBe(TOTAL_MINUTES + FEATURE_MINUTES['blockchain']);

    comp.customer = 'acme';
    comp.submit();
    expect(api.create).toHaveBeenCalledWith(jasmine.objectContaining({ features: ['blockchain'] }));
  });

  it('leaves a cluster with no add-on exactly as it was', () => {
    const { api, fixture } = setupWith({});
    const comp = fixture.componentInstance;
    expect(comp.features).toEqual([]);
    expect(comp.totalMinutes).toBe(TOTAL_MINUTES);
    expect(comp.phases.reduce<string[]>((all, p) => all.concat(p.steps), [])).not.toContain('blockchain-pool');

    comp.customer = 'acme';
    comp.submit();
    // The key is ABSENT, not empty: cluster-api's createRequest treats an absent list as today's behaviour.
    const sent = api.create.calls.mostRecent().args[0];
    expect(sent['features']).toBeUndefined();
  });
});
