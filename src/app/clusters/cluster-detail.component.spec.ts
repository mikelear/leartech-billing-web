import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';

import { ClusterDetailComponent } from './cluster-detail.component';
import { ClusterApiService, ClusterDetail, ClusterUrl, SubscriptionApiService, SubscriptionRow } from './cluster-api.service';
import { Cluster, phasesFor, stepsFor } from './phases';

/**
 * THE TEMPLATE, not just the rules. phases.spec.ts proves the maths; this proves the maths reaches the DOM —
 * a broken binding or a stray tag compiles and silently renders nothing, which is exactly the class of bug a
 * unit test on a pure function cannot see. (The list component had a stray `</span>` that only a render catches.)
 */
function detail(over: Partial<Cluster> = {}): ClusterDetail {
  const now = Date.now();
  const c: Cluster = {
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
    status: 'provisioning',
    message: 'step derive-secrets deriving connection strings',
    createdAt: new Date(now - 14 * 60_000).toISOString(),
    updatedAt: new Date(now - 5_000).toISOString(),
    ...over,
  };
  return {
    cluster: c,
    repos: {
      cluster: c.clusterName,
      platformRepo: 'sp-customer-acme',
      platformUrl: 'git@github.com:Ship-Proven/sp-customer-acme.git',
      deployKeyRef: 'sp-customer-acme-argo-deploy-key',
    },
  };
}

/** The URL list the API returns for the handover view: one per group, plus the webhook. */
function urls(over: Partial<ClusterUrl>[] = []): ClusterUrl[] {
  const base: ClusterUrl[] = [
    { name: 'sp-web', url: 'https://sp-web.acme.shipproven.com', group: 'console' },
    { name: 'hook-jx', url: 'https://hook-jx.acme.shipproven.com/hook', group: 'forge' },
    { name: 'grafana', url: 'https://grafana.acme.shipproven.com', group: 'observability' },
    // The estate's own plumbing: the API returns these, the screen must not show them.
    { name: 'auth-ui-sp-infra', url: 'https://auth-ui-sp-infra.acme.shipproven.com', group: 'identity' },
    { name: 'mailpit-sp-infra', url: 'https://mailpit-sp-infra.acme.shipproven.com', group: 'identity' },
    { name: 'gateway', url: 'https://gateway.acme.shipproven.com', group: 'platform' },
  ];
  return over.length ? over.map((u, i) => ({ ...base[i], ...u })) : base;
}

describe('ClusterDetailComponent', () => {
  let fixture: ComponentFixture<ClusterDetailComponent>;
  let el: HTMLElement;
  let api: {
    get: () => unknown;
    list: () => unknown;
    listUrls: jasmine.Spy;
    resetAdminPassword: jasmine.Spy;
  };
  let subs: { listSubscriptions: () => unknown };

  function setup(
    res: ClusterDetail | Error,
    opts: { urls?: ClusterUrl[]; urlsError?: string; subs?: SubscriptionRow[]; reset?: string | { email: string; sent: boolean } } = {},
  ): void {
    api = {
      get: () => (res instanceof Error ? throwError(() => ({ status: 404 })) : of(res)),
      list: () => of({ items: [] }),
      listUrls: jasmine
        .createSpy('listUrls')
        .and.returnValue(
          opts.urlsError ? throwError(() => ({ error: { error: opts.urlsError } })) : of({ items: opts.urls ?? urls() }),
        ),
      resetAdminPassword: jasmine
        .createSpy('resetAdminPassword')
        .and.returnValue(
          typeof opts.reset === 'string'
            ? throwError(() => ({ error: { error: opts.reset } }))
            : of(opts.reset ?? { email: 'platform-admin@acme.shipproven.com', sent: true }),
        ),
    };
    subs = { listSubscriptions: () => of({ items: opts.subs ?? [] }) };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClusterDetailComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
        { provide: SubscriptionApiService, useValue: subs },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ clusterName: 'sp-acme-gke' }) } },
        },
      ],
    });
    fixture = TestBed.createComponent(ClusterDetailComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('renders the cluster, the ticker\'s own sentence, and the phase it is in', () => {
    setup(detail());

    expect(el.querySelector('h1')?.textContent).toContain('sp-acme-gke');
    // The producer's sentence, verbatim — not a status word standing in for it.
    expect(el.querySelector('.ticker .what')?.textContent).toContain('step derive-secrets deriving connection strings');
    // The phase the named step belongs to is the one expanded, and it is marked `now`.
    const now = el.querySelector('.phase.now');
    expect(now?.textContent).toContain('Creating your databases');
    expect(el.querySelectorAll('.phase.done').length).toBe(2);
  });

  it('shows the progress count from the row, not from a timer', () => {
    setup(detail());
    // DERIVED, not hardcoded: the count is the step's index in THIS cluster's steps — a cluster carrying no
    // add-on does not count the feature-gated step, so the finished build still reaches its total.
    const steps = stepsFor();
    const expected = steps.indexOf('derive-secrets');
    expect(el.querySelector('.barline .num')?.textContent).toContain(expected + ' of ' + steps.length);
    expect(el.textContent).not.toContain('blockchain-pool');
  });

  it('shows the add-on step, and counts it, for a cluster that carries the add-on', () => {
    setup(detail({ features: ['blockchain'], message: 'step blockchain-pool waiting for a Ready node' }));
    expect(el.querySelector('.barline .num')?.textContent).toContain(
      stepsFor(['blockchain']).indexOf('blockchain-pool') + ' of ' + stepsFor(['blockchain']).length,
    );
    // The step is in the phase that is open now, and it is the one named as running.
    expect(el.querySelector('.step.now')?.textContent).toContain('blockchain-pool');
    expect(phasesFor(['blockchain']).reduce<string[]>((all, p) => all.concat(p.steps), [])).toContain('blockchain-pool');
  });

  it('does not claim progress for a cluster that has not started', () => {
    setup(detail({ status: 'requested', message: '' }));
    expect(el.querySelector('.barline')).toBeNull();
    expect(el.querySelector('.ticker .what')?.textContent).toContain('Queued');
  });

  it('leads with the reason, and says whose problem it is', () => {
    setup(detail({ status: 'failed', message: 'step verify-oidc verify-oidc-clients exited non-zero' }));
    // `.fail`, not `.failed`: the chip carries `class="chip failed"`, so a bare `.failed` selector matched the
    // chip — which is exactly how the two got confused in the stylesheet as well.
    const failed = el.querySelector('.fail');
    // The producer's own line is kept when the screen cannot classify it: better than swallowing it.
    expect(failed?.textContent).toContain('verify-oidc');
    expect(failed?.textContent).toContain('nothing is needed from you');
    // The chip names the step, not a status word: "Needs attention" told a customer nothing.
    expect(el.querySelector('.chip')?.textContent).toContain('Stopped at verify-oidc');
    // A stopped build leads with the reason, so the running ticker is gone.
    expect(el.querySelector('.ticker')).toBeNull();
  });

  it('shows a killed build as killed, with the limit it exceeded', () => {
    setup(
      detail({
        status: 'failed',
        message: 'step confidence — the build was killed for memory: it exceeded its 2Gi limit (OOMKilled, exit 137)',
      }),
    );
    const failed = el.querySelector('.fail');
    expect(failed?.textContent).toContain('killed for memory');
    expect(failed?.textContent).toContain('built and running');
    expect(failed?.textContent).toContain('OOMKilled · exit 137 · 2Gi limit');
    expect(failed?.textContent).toContain('step confidence of 21');
    expect(el.querySelector('.barline .num')?.textContent).toContain('20 of 21');
    expect(el.querySelector('.barline .num')?.textContent).toContain('stopped');
  });

  it('shows the provisioner stage instead of "0 of 21" while the build is in its first half', () => {
    setup(detail({ status: 'provisioning', message: 'the build is at stage 2/7: project, billing, APIs, state bucket' }));
    const num = el.querySelector('.barline .num')?.textContent || '';
    // THE FIRST THIRD OF A BUILD. Measured on sp-customer14: the row was on stage 5b/7 and the screen said
    // "0 of 21", which reads as a stalled build.
    expect(num).toContain('stage 2 of 7');
    expect(num).toContain('project, billing, APIs, state bucket');
    expect(num).toContain('preparing');
    expect(num).not.toContain('0 of 21');
  });

  it('counts the stage into the bar, so fifteen minutes of work is not 0%', () => {
    setup(detail({ status: 'provisioning', message: 'the build is at stage 4/7: terraform apply' }));
    const fill = el.querySelector('.barline .fill') as HTMLElement;
    expect(parseInt(fill.style.width || '0', 10)).toBeGreaterThan(40);
  });

  it('shows a step name it does not know verbatim rather than resetting to zero', () => {
    setup(detail({ status: 'provisioning', message: 'step parameters: stage 5b/7: RBAC' }));
    const unknown = el.querySelector('.unknown')?.textContent || '';
    expect(unknown).toContain('does not know');
    expect(unknown).toContain('step parameters');
  });

  it('shows no unknown-name panel for a step the console groups', () => {
    setup(detail({ status: 'provisioning', message: 'step argo: stage 5b/7: RBAC' }));
    expect(el.querySelector('.unknown')).toBeNull();
  });

  it('hands a settled cluster over to the live view, with no stale warning however old the row', () => {
    setup(detail({ status: 'ready', message: '', updatedAt: new Date(Date.now() - 86_400_000).toISOString() }));
    expect(el.querySelector('.chip')?.textContent).toContain('Ready');
    expect(el.querySelector('.stalenote')).toBeNull();
    // The build is over, so the provisioning progress bar is not the screen any more.
    expect(el.querySelector('.barline')).toBeNull();
    expect(el.querySelector('.live')?.textContent).toContain('Your cluster is live');
  });

  it('lists the cluster\'s services, grouped by what they are for, with the webhook path kept whole', () => {
    setup(detail({ status: 'ready', message: '' }));
    expect(api.listUrls).toHaveBeenCalledWith('sp-acme-gke');
    const groups = Array.from(el.querySelectorAll('.urlgroup .g')).map((g) => g.textContent?.trim());
    expect(groups).toEqual(['Your console', 'Your forge & pipelines', 'Observability']);
    const links = Array.from(el.querySelectorAll('.urlrow a')).map((a) => a.getAttribute('href'));
    expect(links).toContain('https://sp-web.acme.shipproven.com');
    // The webhook route is pathPrefix /hook: the URL is the copyable one, path included.
    expect(links).toContain('https://hook-jx.acme.shipproven.com/hook');
  });

  it('leaves the estate\'s own plumbing off the screen: identity and platform hosts are not listed', () => {
    setup(detail({ status: 'ready', message: '' }));
    const links = Array.from(el.querySelectorAll('.urlrow a')).map((a) => a.getAttribute('href') || '');
    expect(links).toContain('https://grafana.acme.shipproven.com');
    expect(links.some((h) => h.includes('auth-ui-sp-infra'))).toBeFalse();
    expect(links.some((h) => h.includes('mailpit'))).toBeFalse();
    expect(links.some((h) => h.includes('gateway'))).toBeFalse();
    const groups = Array.from(el.querySelectorAll('.urlgroup .g')).map((g) => g.textContent?.trim());
    expect(groups).not.toContain('Identity (SSO for all of the above)');
    expect(groups).not.toContain('Platform');
  });

  it('keeps a way back to the clusters list on the handover screen', () => {
    // The footer used to sit inside the provisioning body, so a READY cluster — which renders the
    // handover view instead — had no link out at all.
    setup(detail({ status: 'ready', message: '' }));
    const links = Array.from(el.querySelectorAll('a')).filter((a) => a.getAttribute('href') === '/clusters');
    expect(links.length).toBeGreaterThan(0);
    expect(el.querySelector('.foot')?.textContent).toContain('Back to clusters');
    expect(el.querySelector('.backlink')?.textContent).toContain('All clusters');
  });

  it('confirms the webhook URL it copied, naming where it goes', () => {
    setup(detail({ status: 'ready', message: '' }));
    const btn = el.querySelector('.urlrow button.copy') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    // The clipboard is not there in a headless run: the confirmation is what the screen owes the customer.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
    btn.click();
    fixture.detectChanges();
    expect(el.querySelector('.copied')?.textContent).toContain('https://hook-jx.acme.shipproven.com/hook copied');
    expect(el.querySelector('.copied')?.textContent).toContain("GitHub's webhook settings");
  });

  it('names the one admin identity the cluster seeds, and the plan the subscription joined to it', () => {
    setup(detail({ status: 'ready', message: '' }), {
      subs: [{ id: 's1', clusterName: 'sp-acme-gke', planCode: 'enterprise', status: 'active', promoCode: 'SP-AAAA-BBBB' }],
    });
    expect(el.querySelector('.who .em')?.textContent).toContain('platform-admin@acme.shipproven.com');
    const facts = el.querySelector('.livefacts')?.textContent || '';
    expect(facts).toContain('enterprise');
    expect(facts).toContain('Promo');
  });

  it('names the owner as the admin when the cluster was seeded with their address', () => {
    // The cluster's first PlatformAdmin IS the owner when the cluster was created
    // with their address; the generated platform-admin@<domain> is the fallback.
    setup(detail({ status: 'ready', message: '', adminEmail: 'mike.lear@verrian.example' }));
    expect(el.querySelector('.who .em')?.textContent).toContain('mike.lear@verrian.example');
  });

  it('emails a reset link and names the address it went to — no password is ever shown', () => {
    setup(detail({ status: 'ready', message: '' }));
    expect(el.querySelector('.pw')).toBeNull();
    (el.querySelector('.pwrow .btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.resetAdminPassword).toHaveBeenCalledWith('sp-acme-gke');
    const note = el.querySelector('.pwnote')?.textContent || '';
    expect(note).toContain('platform-admin@acme.shipproven.com');
    expect(note).toContain('set a new password');
  });

  it('says the reset link could not be sent rather than claiming it was', () => {
    setup(detail({ status: 'ready', message: '' }), { reset: 'could not ask the cluster to send a reset link: dial tcp refused' });
    (el.querySelector('.pwrow .btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.pwnote')?.textContent).toContain('could not ask the cluster to send a reset link');
  });

  it('shows the URL error rather than an empty services panel when the list cannot be read', () => {
    setup(detail({ status: 'ready', message: '' }), { urlsError: 'no platform repo for this cluster' });
    expect(el.querySelector('.urlnote')?.textContent).toContain('no platform repo for this cluster');
  });

  it('says the build has gone quiet rather than looking frozen', () => {
    setup(detail({ updatedAt: new Date(Date.now() - 200_000).toISOString() }));
    const note = el.querySelector('.stalenote');
    expect(note?.textContent).toContain('still running');
    expect(el.querySelector('.ticker')?.classList).toContain('quiet');
  });

  it('keeps the clock moving with no server response, so the page is never a still image', fakeAsync(() => {
    setup(detail());
    const first = el.querySelector('.ticker .el')?.textContent;
    // Five seconds pass with NO fetch: the local clock must still advance.
    tick(5000);
    fixture.detectChanges();
    const second = el.querySelector('.ticker .el')?.textContent;
    expect(first).not.toEqual(second);
  }));

  it('reports a missing or foreign cluster as not found, without inventing a state', () => {
    setup(new Error('404'));
    expect(el.querySelector('.err')?.textContent).toContain('No cluster called sp-acme-gke');
    expect(el.querySelector('.phases')).toBeNull();
  });
});
