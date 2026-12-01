import { TestBed, ComponentFixture } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { of, throwError, Subject } from 'rxjs';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { UserContextService } from '@mikelear/leartech-common';

import { AppComponent } from './app.component';

const FAKE_USER = { email: 'pay@acme.co', userID: 'u-1' } as unknown;

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let component: AppComponent;
  const isAuth$ = new Subject<{ isAuthenticated: boolean }>();
  const oidc = {
    checkAuth: jasmine.createSpy('checkAuth'),
    isAuthenticated$: isAuth$.asObservable(),
    logoff: jasmine.createSpy('logoff'),
  };
  const userCtx = { getCurrentUser: () => FAKE_USER };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [AppComponent],
      imports: [RouterModule.forRoot([])],
      providers: [
        { provide: OidcSecurityService, useValue: oidc },
        { provide: UserContextService, useValue: userCtx },
      ],
    }).compileComponents();
    oidc.checkAuth.calls.reset();
    oidc.logoff.calls.reset();
    oidc.checkAuth.and.returnValue(of({ isAuthenticated: true }));
    oidc.logoff.and.returnValue(of(null));
    fixture = TestBed.createComponent(AppComponent);
    component = fixture.componentInstance;
  });

  it('shows authenticated on a successful checkAuth', () => {
    component.ngOnInit();
    expect(component.isAuthenticated).toBeTrue();
  });

  it('treats a checkAuth error as unauthenticated (no blank shell)', () => {
    oidc.checkAuth.and.returnValue(throwError(() => new Error('state mismatch')));
    component.ngOnInit();
    expect(component.isAuthenticated).toBeFalse();
  });

  it('isAuthenticated$ error does not throw and drops auth', () => {
    component.ngOnInit();
    isAuth$.error(new Error('oidc stream failed'));
    expect(component.isAuthenticated).toBeFalse();
  });

  it('logout tolerates a logoff error', () => {
    oidc.logoff.and.returnValue(throwError(() => new Error('logoff failed')));
    component.ngOnInit();
    component.logout();
    expect(component.isAuthenticated).toBeFalse();
  });
});
