import { inject, Injectable } from '@angular/core';
import { CanActivate, UrlTree } from '@angular/router';
import { Observable, map } from 'rxjs';
import { OidcSecurityService } from 'angular-auth-oidc-client';

/**
 * AuthGuard protects the billing routes: a hard load of a guarded route waits for
 * the OIDC session to restore (checkAuth), and an unauthenticated visitor is sent to
 * Hydra to log in (which uses auth-ui), returning here after.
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
        sessionStorage.setItem('returnUrl', window.location.pathname);
        this.oidcService.authorize();
        return false;
      }),
    );
  }
}
