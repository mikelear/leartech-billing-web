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
import { ClustersListComponent } from './clusters/clusters-list.component';
import { ClusterDetailComponent } from './clusters/cluster-detail.component';
import { ClusterSetupComponent } from './clusters/cluster-setup.component';

const routes: Routes = [
  { path: '', component: PlansComponent, canActivate: [AuthGuard] },
  { path: 'review', component: ReviewComponent, canActivate: [AuthGuard] },
  { path: 'success', component: SuccessComponent, canActivate: [AuthGuard] },
  { path: 'manage', component: ManageComponent, canActivate: [AuthGuard] },
  // THE CLUSTER JOURNEY. `/clusters` is the anchor screen and where the billing success page hands off;
  // `:clusterName` is the provisioning view, the one screen a customer sits and watches.
  // `/clusters/new` is the SETUP form: the two facts a customer knows, before the build derives
  // the rest. Static, and declared BEFORE `:clusterName` so it is not read as a cluster name.
  { path: 'clusters/new', component: ClusterSetupComponent, canActivate: [AuthGuard] },
  { path: 'clusters', component: ClustersListComponent, canActivate: [AuthGuard] },
  { path: 'clusters/:clusterName', component: ClusterDetailComponent, canActivate: [AuthGuard] },
  { path: '**', redirectTo: '' },
];

@NgModule({
  declarations: [
    AppComponent,
    PlansComponent,
    ReviewComponent,
    SuccessComponent,
    ManageComponent,
    ClustersListComponent,
    ClusterDetailComponent,
    ClusterSetupComponent,
  ],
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
