import { APP_INITIALIZER, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideLeartechAuth, EnvironmentService } from '@mikelear/leartech-common';
import { AuthGuard } from './auth.guard';

import { AppComponent } from './app.component';
import { PlansComponent } from './billing/plans.component';
import { ReviewComponent } from './billing/review.component';
import { SuccessComponent } from './billing/success.component';
import { ManageComponent } from './billing/manage.component';

const routes: Routes = [
  { path: '', component: PlansComponent, canActivate: [AuthGuard] },
  { path: 'review', component: ReviewComponent, canActivate: [AuthGuard] },
  { path: 'success', component: SuccessComponent, canActivate: [AuthGuard] },
  { path: 'manage', component: ManageComponent, canActivate: [AuthGuard] },
  { path: '**', redirectTo: '' },
];

@NgModule({
  declarations: [AppComponent, PlansComponent, ReviewComponent, SuccessComponent, ManageComponent],
  imports: [
    BrowserModule,
    FormsModule,
    RouterModule.forRoot(routes),
  ],
  providers: [
    provideHttpClient(withInterceptorsFromDi()),
    { provide: APP_INITIALIZER, useFactory: (env: EnvironmentService) => () => env.load(), deps: [EnvironmentService], multi: true },
    ...provideLeartechAuth(),
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
