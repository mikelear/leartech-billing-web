import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { UserContextService } from '@mikelear/leartech-common';

/**
 * AppComponent is the billing console shell: a top bar with the SP brand + the
 * signed-in Payment Admin, and the router outlet for the journey.
 */
@Component({
  standalone: false,
  selector: 'app-root',
  template: `
    <nav class="topbar" *ngIf="isAuthenticated">
      <span class="brand">Ship<span>Proven</span></span>
      <span class="nav">
        <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">Subscription</a>
        <a routerLink="/clusters" routerLinkActive="on">Clusters</a>
        <a routerLink="/manage" routerLinkActive="on">Billing</a>
      </span>
      <span class="who" *ngIf="user">Signed in as <b>{{ user.email }}</b></span>
      <button class="btn-link" (click)="logout()">Sign out</button>
    </nav>
    <router-outlet></router-outlet>
  `,
  styles: [`
    .topbar { background:#fff; border-bottom:1px solid #e0e0e0; padding:14px 28px; display:flex; align-items:center; gap:20px; }
    .brand { font-size:18px; font-weight:700; color:#1a1a1a; }
    .brand span { color:#4a90d9; }
    .nav { display:flex; gap:22px; font-size:13.5px; margin-left:14px; }
    .nav a { color:#666; text-decoration:none; font-weight:500; }
    .nav a.on { color:#4a90d9; font-weight:600; }
    .who { font-size:13px; color:#666; margin-left:auto; }
    .who b { color:#333; }
    .btn-link { background:none; border:none; color:#4a90d9; cursor:pointer; font-size:13px; }
  `],
})
export class AppComponent implements OnInit {
  private oidcService = inject(OidcSecurityService);
  private userContext = inject(UserContextService);
  private destroyRef = inject(DestroyRef);

  isAuthenticated = false;
  user = this.userContext.getCurrentUser();

  ngOnInit(): void {
    this.oidcService.checkAuth().subscribe({
        next: ({ isAuthenticated }) => {
          this.isAuthenticated = isAuthenticated;
        },
        // A state-mismatch (cleared storage with OAuth params in the URL) throws
        // here; treat it as unauthenticated rather than letting it blank the shell.
        error: () => {
          this.isAuthenticated = false;
        },
      });
    this.oidcService.isAuthenticated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ isAuthenticated }) => {
          this.isAuthenticated = isAuthenticated;
          if (isAuthenticated) {
            this.user = this.userContext.getCurrentUser();
          }
        },
        error: () => {
          this.isAuthenticated = false;
        },
      });
  }

  logout(): void {
    this.oidcService.logoff().subscribe({
        error: () => {
          // A failed logoff should not strand the user; drop local auth state.
          this.isAuthenticated = false;
        },
      });
  }
}
