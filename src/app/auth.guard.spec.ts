import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { OidcSecurityService } from 'angular-auth-oidc-client';

import { AuthGuard } from './auth.guard';

describe('AuthGuard', () => {
  let guard: AuthGuard;
  const oidc = {
    checkAuth: jasmine.createSpy('checkAuth'),
    authorize: jasmine.createSpy('authorize'),
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AuthGuard, { provide: OidcSecurityService, useValue: oidc }],
    });
    guard = TestBed.inject(AuthGuard);
    oidc.checkAuth.calls.reset();
    oidc.authorize.calls.reset();
  });

  it('allows an authenticated caller through', (done) => {
    oidc.checkAuth.and.returnValue(of({ isAuthenticated: true }));
    guard.canActivate().subscribe((r) => {
      expect(r).toBeTrue();
      expect(oidc.authorize).not.toHaveBeenCalled();
      done();
    });
  });

  it('sends an unauthenticated caller to authorize', (done) => {
    oidc.checkAuth.and.returnValue(of({ isAuthenticated: false }));
    guard.canActivate().subscribe((r) => {
      expect(r).toBeFalse();
      expect(oidc.authorize).toHaveBeenCalled();
      done();
    });
  });

  it('treats a checkAuth error as unauthenticated and authorizes', (done) => {
    oidc.checkAuth.and.returnValue(throwError(() => new Error('state mismatch')));
    guard.canActivate().subscribe((r) => {
      expect(r).toBeFalse();
      expect(oidc.authorize).toHaveBeenCalled();
      done();
    });
  });
});
