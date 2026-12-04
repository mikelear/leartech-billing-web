import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';

import { ClusterSetupComponent } from './cluster-setup.component';
import { ClusterApiService } from './cluster-api.service';
import { Cluster } from './phases';

/**
 * THE SETUP FORM ASKS FOR TWO THINGS, AND THE ORDER OF THE TWO CALLS IS THE POINT.
 *
 * A customer cannot know a GCP project number, so the form must not ask; and `POST /clusters`
 * refuses a customer the registry does not know, so `POST /customers` must happen FIRST. Both are
 * asserted here rather than in a browser, because that failure — a cluster request answering
 * 404 "no customer <slug> for this tenant" — reads like a typo in the form.
 */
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
      providers: [{ provide: ClusterApiService, useValue: api }],
    });
    fixture = TestBed.createComponent(ClusterSetupComponent);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));
    fixture.detectChanges();
  });

  function fill(customer: string, domain: string): void {
    const c = fixture.componentInstance;
    c.customer = customer;
    c.domain = domain;
    fixture.detectChanges();
  }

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

    fill('customer8', 'customer8.shipproven.com');
    fixture.componentInstance.submit();

    expect(calls).toEqual(['customer', 'cluster']);
  });

  it('navigates to the new cluster so the customer watches it build', () => {
    api.registerCustomer.and.returnValue(of({ customer: { slug: 'customer8' }, existed: false }));
    api.create.and.returnValue(of(clusterNamed('sp-customer8-gke')));

    fill('customer8', 'customer8.shipproven.com');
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

    fill('customer8', 'customer8.shipproven.com');
    fixture.componentInstance.submit();

    const c = fixture.componentInstance;
    expect(c.busy).toBeFalse();
    expect(c.error).toContain('domain');
    expect(c.error).toContain('DNS label');
  });

  it('does not queue a build when registering the customer fails', () => {
    api.registerCustomer.and.returnValue(throwError(() => ({ error: { error: 'customer8 is already registered' } })));

    fill('customer8', 'customer8.shipproven.com');
    fixture.componentInstance.submit();

    expect(api.create).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error).toContain('already registered');
  });
});
