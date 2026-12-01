import { inject, Injectable } from '@angular/core';
import { CanActivate, UrlTree } from '@angular/router';
import { Observable, catchError, map, of } from 'rxjs';
import { OidcSecurityService } from 'angular-auth-oidc-client';

/**
 * AuthGuard protects the billing routes: a hard load of a guarded route waits for
 * the OIDC session to restore (checkAuth), and an unauthenticated visitor is sent to
 * Hydra to log in (which uses auth-ui), returning here after. A checkAuth error
 * (state mismatch / cleared storage) is treated as unauthenticated and sent to login.
 */
@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate {
  private oidcService = inject(OidcSecurityService);

  canActivate(): Observable<boolean | UrlTree> {
    return this.oidcService.checkAuth().pipe(
      map(({ isAuthenticated }) => {
        if (isAuthenticated) {
          return true;
        }
        return this.toLogin();
      }),
      catchError(() => of(this.toLogin())),
    );
  }

  private toLogin(): boolean {
    sessionStorage.setItem('returnUrl', window.location.pathname);
    this.oidcService.authorize();
    return false;
  }
}
