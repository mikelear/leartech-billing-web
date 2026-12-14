import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { EnvironmentService } from '@mikelear/leartech-common';

import { ClusterApiService } from './cluster-api.service';

describe('ClusterApiService', () => {
  let service: ClusterApiService;
  let http: HttpTestingController;

  function configure(env: Record<string, unknown>): void {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        ClusterApiService,
        { provide: EnvironmentService, useValue: { getEnvironment: () => env } },
      ],
    });
    service = TestBed.inject(ClusterApiService);
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  /**
   * A SECOND BASE, NOT A SECOND PATH. cluster-api is its own service with its own audience, so the host comes from
   * its own config key; sharing `api` with billing-api would work only until one of them moved.
   */
  it('uses clusterApi as the host when it is set', () => {
    configure({ api: 'https://billing.example', clusterApi: 'https://cluster.example' });
    service.list().subscribe();
    expect(http.expectOne('https://cluster.example/api/v1/clusters').request.method).toBe('GET');
  });

  it('treats an empty clusterApi as SAME-ORIGIN, which is how the chart wires billing-api today', () => {
    // `api` is billing's host. Falling back to it would send a cluster request to the wrong service, so an empty
    // clusterApi must mean "this origin" and nothing else.
    configure({ api: 'https://shared.example', clusterApi: '' });
    service.list().subscribe();
    http.expectOne('/api/v1/clusters').flush({ items: [] });
  });

  it('GETs one cluster, and encodes the name', () => {
    configure({ clusterApi: 'https://cluster.example' });
    service.get('sp-acme-gke').subscribe();
    expect(http.expectOne('https://cluster.example/api/v1/clusters/sp-acme-gke').request.method).toBe('GET');

    service.get('a/b').subscribe();
    // A cluster name is derived from a slug and cannot contain a slash, so this is about not building a path out
    // of user input rather than about a real case.
    http.expectOne('https://cluster.example/api/v1/clusters/a%2Fb').flush({});
  });

  it('GETs the cluster\'s URL list from its own path, name encoded', () => {
    configure({ clusterApi: 'https://cluster.example' });
    service.listUrls('sp-acme-gke').subscribe();
    expect(http.expectOne('https://cluster.example/api/v1/clusters/sp-acme-gke/urls').request.method).toBe('GET');
  });

  it('POSTs the admin-password reset and hands back the address the link went to', () => {
    configure({ clusterApi: 'https://cluster.example' });
    let got = '';
    service.resetAdminPassword('sp-acme-gke').subscribe((r) => (got = r.email));
    const req = http.expectOne('https://cluster.example/api/v1/clusters/sp-acme-gke/admin-password/reset');
    expect(req.request.method).toBe('POST');
    req.flush({ email: 'platform-admin@acme.shipproven.com', sent: true });
    expect(got).toBe('platform-admin@acme.shipproven.com');
  });
});
