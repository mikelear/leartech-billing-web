import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';

import { ClusterDetailComponent } from './cluster-detail.component';
import { ClusterApiService, ClusterDetail } from './cluster-api.service';
import { Cluster, PHASE_STEPS } from './phases';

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

describe('ClusterDetailComponent', () => {
  let fixture: ComponentFixture<ClusterDetailComponent>;
  let el: HTMLElement;

  function setup(res: ClusterDetail | Error): void {
    const api = {
      get: () => (res instanceof Error ? throwError(() => ({ status: 404 })) : of(res)),
      list: () => of({ items: [] }),
    };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [ClusterDetailComponent],
      providers: [
        { provide: ClusterApiService, useValue: api },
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
    // DERIVED, not hardcoded: the count is the step's index in the pipeline order, and a grouping change should
    // move this number rather than break the test.
    const expected = PHASE_STEPS.indexOf('derive-secrets');
    expect(el.querySelector('.barline .num')?.textContent).toContain(expected + ' of ' + PHASE_STEPS.length);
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

  it('marks a settled cluster done, with no stale warning however old the row', () => {
    setup(detail({ status: 'ready', message: '', updatedAt: new Date(Date.now() - 86_400_000).toISOString() }));
    expect(el.querySelector('.chip')?.textContent).toContain('Ready');
    expect(el.querySelector('.stalenote')).toBeNull();
    expect(el.querySelector('.barline .num')?.textContent).toContain('done');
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
