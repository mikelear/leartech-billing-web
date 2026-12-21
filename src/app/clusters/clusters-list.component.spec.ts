import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';

import { ClustersListComponent } from './clusters-list.component';
import { ClusterApiService, SubscriptionApiService } from './cluster-api.service';
import { Cluster, ClusterStatus } from './phases';

function cluster(over: Partial<Cluster> = {}): Cluster {
  const now = Date.now();
  return {
    id: 'sp-acme-gke',
    tenantId: 't-acme',
    customer: 'acme',
    clusterName: 'sp-acme-gke',
    project: 'sp-acme-1a2b',
    number: '123456789012',
    region: 'us-east1',
    zone: 'us-east1-b',
    domain: 'acme.shipproven.com',
    staticIp: '34.74.46.253',
    status: 'ready' as ClusterStatus,
    message: '',
    createdAt: new Date(now - 86_400_000).toISOString(),
    updatedAt: new Date(now - 60_000).toISOString(),
    ...over,
  };
}

describe('ClustersListComponent', () => {
  let fixture: ComponentFixture<ClustersListComponent>;
  let el: HTMLElement;

  function setup(clusters: Cluster[] | 'error'): void {
    const api = {
      list: () => (clusters === 'error' ? throwError(() => ({ status: 404 })) : of({ items: clusters })),
      get: () => of({}),
    };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClustersListComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        { provide: SubscriptionApiService, useValue: { listUnbound: () => of({ items: [] }), listSubscriptions: () => of({ items: [] }) } },
      ],
    });
    fixture = TestBed.createComponent(ClustersListComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('renders every cluster with its state, and the way into it', () => {
    setup([cluster(), cluster({ clusterName: 'sp-acme-staging', domain: 'staging.acme.shipproven.com', status: 'provisioning' })]);
    const rows = el.querySelectorAll('.list-row');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Ready');
    expect(rows[1].textContent).toContain('Building');
    // The action word changes with the state: a finished cluster is opened, one being built is watched.
    expect(rows[0].querySelector('a.btn')?.textContent).toContain('Open');
    expect(rows[1].querySelector('a.btn')?.textContent).toContain('Watch');
  });

  it('shows the build line only for a cluster that is still going', () => {
    setup([cluster({ status: 'provisioning', message: 'step derive-secrets deriving connection strings' })]);
    expect(el.querySelector('.who .msg')?.textContent).toContain('derive-secrets');
    expect(el.querySelector('.who .ago')?.textContent).toContain('ago');
  });

  it('names the failure on the row rather than hiding it behind a click', () => {
    setup([cluster({ status: 'failed', message: 'step verify-oidc verify-oidc-clients exited non-zero' })]);
    expect(el.querySelector('.why')?.textContent).toContain('verify-oidc');
    expect(el.querySelector('.st')?.textContent).toContain('Stopped at verify-oidc');
    expect(el.querySelector('.list-row')?.classList).toContain('failed');
    // A failed cluster is NOT styled as a panel: `.failed` is the status, `.failnote` is the panel. This is the
    // bug this test found — the chip carried `chip failed`, and a bare `.failed` rule restyled it.
    expect(el.querySelector('.failnote')).toBeNull();
  });

  it('says on the row that a killed build was killed, and that it is ours', () => {
    setup([
      cluster({
        status: 'failed',
        message: 'step confidence — the build was killed for memory: it exceeded its 2Gi limit (OOMKilled, exit 137)',
      }),
    ]);
    const why = el.querySelector('.why')?.textContent || '';
    expect(why).toContain('killed for memory');
    expect(why).toContain('nothing is needed from you');
    expect(el.querySelector('.st')?.textContent).toContain('Stopped at confidence');
    expect(el.querySelector('.list-row a.btn.g')?.textContent).toContain('What happened');
  });

  it('distinguishes "you have no clusters" from "we could not load them"', () => {
    setup([]);
    expect(el.querySelector('.empty')?.textContent).toContain('No clusters yet');

    TestBed.resetTestingModule();
    setup('error');
    // Telling a customer they have no clusters when the service is down is worse than saying nothing worked.
    expect(el.querySelector('.err')?.textContent).toContain('could not be reached');
    expect(el.querySelector('.empty')).toBeNull();
  });
});

// With credit (an unbound subscription), "Add a cluster" routes to the setup
// form, and the empty state offers to build the first cluster.
describe('ClustersListComponent credit routing', () => {
  function setupWithCredit(clusters: Cluster[], unbound: unknown[]) {
    const api = { list: () => of({ items: clusters }) };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClustersListComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        {
          provide: SubscriptionApiService,
          useValue: { listUnbound: () => of({ items: unbound }), listSubscriptions: () => of({ items: [] }) },
        },
      ],
    });
    const fixture = TestBed.createComponent(ClustersListComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('routes Add a cluster to the setup form when credit exists', () => {
    const el = setupWithCredit([], [{ id: 's1', clusterName: '' }]);
    const add = el.querySelector('[data-testid="add-cluster"]') as HTMLAnchorElement;
    expect(add.getAttribute('href')).toContain('/clusters/new');
    const build = el.querySelector('[data-testid="build-first"]') as HTMLAnchorElement;
    expect(build).toBeTruthy();
  });

  it('routes Add a cluster to the plans when no credit exists', () => {
    const el = setupWithCredit([], []);
    const add = el.querySelector('[data-testid="add-cluster"]') as HTMLAnchorElement;
    expect(add.getAttribute('href')).toBe('/');
    expect(el.querySelector('[data-testid="build-first"]')).toBeNull();
  });

  /**
   * A PAID-FOR SUBSCRIPTION WITH NO CLUSTER IS SHOWN, NOT SILENTLY ROUTED AROUND.
   * "Add a cluster" goes straight to the setup form when a subscription is unbound, and with clusters
   * already on the page nothing said why — so the button looked like it went to the wrong screen.
   */
  it('names the unbound subscriptions on the page, with the plan and a build link', () => {
    const el = setupWithCredit(
      [cluster({ status: 'ready' })],
      [{ id: 's1', clusterName: '', planCode: 'payg', orderId: '8c4f48f4-e3ff-4a15-8ff8-0179b6a51d3e', promoCode: 'BLOCKCHAIN-TRIAL' }],
    );
    const banner = el.querySelector('[data-testid="unbound-subscriptions"]') as HTMLElement;
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain('1 subscription waiting for a cluster');
    expect(banner.textContent).toContain('payg');
    expect(banner.textContent).toContain('BLOCKCHAIN-TRIAL');
    expect(banner.textContent).toContain('8c4f48f4');
    const build = banner.querySelector('[data-testid="build-from-credit"]') as HTMLAnchorElement;
    expect(build.getAttribute('href')).toContain('/clusters/new');
  });

  it('shows no banner when nothing is unbound', () => {
    const el = setupWithCredit([cluster({ status: 'ready' })], []);
    expect(el.querySelector('[data-testid="unbound-subscriptions"]')).toBeNull();
  });
});

// A FAILED row offers Retry build; clicking it calls the retry endpoint.
describe('ClustersListComponent retry', () => {
  it('a failed row shows the Retry build button and calls retry on click', () => {
    const api = {
      list: () => of({ items: [cluster({ status: 'failed' })] }),
      retry: jasmine.createSpy('retry').and.returnValue(of({})),
    };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClustersListComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        { provide: SubscriptionApiService, useValue: { listUnbound: () => of({ items: [] }), listSubscriptions: () => of({ items: [] }) } },
      ],
    });
    const fixture = TestBed.createComponent(ClustersListComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const btn = el.querySelector('[data-testid="retry-build"]') as HTMLElement;
    expect(btn).withContext('the retry button renders on a failed row').toBeTruthy();
    const comp = fixture.componentInstance;
    let reloaded = false;
    (comp as unknown as { reload: () => void }).reload = () => (reloaded = true);
    btn.click();
    expect(api.retry).toHaveBeenCalledWith('sp-acme-gke');
    expect(reloaded).withContext('the list reloads after a successful retry').toBeTrue();
  });

  it('a ready row shows no retry button', () => {
    const api = {
      list: () => of({ items: [cluster()] }),
      retry: jasmine.createSpy('retry'),
    };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClustersListComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        { provide: SubscriptionApiService, useValue: { listUnbound: () => of({ items: [] }), listSubscriptions: () => of({ items: [] }) } },
      ],
    });
    const fixture = TestBed.createComponent(ClustersListComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="retry-build"]')).toBeNull();
  });
});
