import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { EnvironmentService } from '@mikelear/leartech-common';

import { Cluster } from './phases';

/** The two git repositories a cluster has, as leartech-cluster-api records them. */
export interface ClusterRepos {
  cluster: string;
  platformRepo: string;
  platformUrl: string;
  deployKeyRef: string;
  forgeRepo?: string;
  forgeUrl?: string;
  tokenRef?: string;
}

export interface ClusterDetail {
  cluster: Cluster;
  repos: ClusterRepos;
}

/**
 * The subscription row as subscription-api returns it (the fields the join uses).
 */
export interface SubscriptionRow {
  id: string;
  clusterName: string;
  planCode?: string;
  status: string;
  boundAt?: string;
  orderId?: string;
  promoCode?: string;
}

/**
 * SubscriptionApiService is the HTTP seam to leartech-subscription-api — the
 * SPA-side join (CLUSTER-SUBSCRIPTION-REVIEW Q3): the clusters list calls BOTH
 * services and joins on clusterName; "Add a cluster" checks for an unbound
 * subscription before routing to the purchase.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionApiService {
  private http = inject(HttpClient);
  private env = inject(EnvironmentService);

  private base(): string {
    const cfg = this.env.getEnvironment() as { subscriptionApi?: string };
    return `${cfg.subscriptionApi || ''}/api/v1`;
  }

  listSubscriptions(): Observable<{ items: SubscriptionRow[] }> {
    return this.http.get<{ items: SubscriptionRow[] }>(`${this.base()}/subscriptions`);
  }

  listUnbound(): Observable<{ items: SubscriptionRow[] }> {
    return this.http.get<{ items: SubscriptionRow[] }>(`${this.base()}/subscriptions/unbound`);
  }

  /** The commercial plans subscription-api serves — the subscribe screen renders these. */
  listPlans(): Observable<{ items: PlanRow[] }> {
    return this.http.get<{ items: PlanRow[] }>(`${this.base()}/plans`);
  }

  /** The catalogue of optional capabilities (add-ons) a cluster can carry. */
  listFeatures(): Observable<{ items: FeatureRow[] }> {
    return this.http.get<{ items: FeatureRow[] }>(`${this.base()}/features`);
  }

  /** Which capabilities THIS subscription holds — what the customer has bought. */
  listSubscriptionFeatures(id: string): Observable<{ items: SubscriptionFeatureRow[] }> {
    return this.http.get<{ items: SubscriptionFeatureRow[] }>(
      `${this.base()}/subscriptions/${encodeURIComponent(id)}/features`,
    );
  }
}

/** One capability granted to a subscription, as subscription-api records it. */
export interface SubscriptionFeatureRow {
  subscriptionId: string;
  featureCode: string;
  grantedBy?: string;
}

/** A plan as subscription-api serves it (the row, not a screen literal). */
export interface PlanRow {
  code: string;
  name: string;
  description: string;
  billingModel: string;
  priceMicros: number;
  currency: string;
  baseBudgetMicros: number;
  active: boolean;
}

/** A feature as the catalogue serves it — an add-on the customer can buy. */
export interface FeatureRow {
  code: string;
  name: string;
  description: string;
  priceMicros: number;
  requires: string[];
}

/**
 * ClusterApiService is the HTTP seam to leartech-cluster-api.
 *
 * A SECOND BASE URL, not a second path on `api`. billing-api and cluster-api are separate services with separate
 * audiences (`leartech-billing-service`, `leartech-cluster-service`), and pretending they are one host would work
 * only until one of them moved — so `clusterApi` is its own key in api.conf.json, set per cluster by the chart.
 *
 * The OIDC interceptor attaches the user's token and cluster-api tenant-fences on it, so a request for another
 * tenant's cluster is a 404 rather than something this layer has to guard against.
 */
@Injectable({ providedIn: 'root' })
export class ClusterApiService {
  private http = inject(HttpClient);
  private env = inject(EnvironmentService);

  private base(): string {
    // A SECOND BASE URL, NOT A SECOND PATH ON `api`. cluster-api is its own service with its own audience, so it
    // gets its own config key; sharing billing's host would work only until one of them moved.
    //
    // EMPTY `clusterApi` MEANS SAME-ORIGIN, which is how billing-api is wired today (the chart mounts api.conf.json
    // beside the SPA and nginx proxies the path). So an empty key is a real, working configuration — not a
    // fallback that quietly points at the wrong service.
    const cfg = this.env.getEnvironment() as { clusterApi?: string };
    return `${cfg.clusterApi || ''}/api/v1`;
  }

  /** Every cluster belonging to the caller's tenant. Tenant-fenced server-side. */
  list(): Observable<{ items: Cluster[] }> {
    return this.http.get<{ items: Cluster[] }>(`${this.base()}/clusters`);
  }

  /** One cluster, with the two repos it has. A cluster of another tenant answers 404. */
  get(name: string): Observable<ClusterDetail> {
    return this.http.get<ClusterDetail>(`${this.base()}/clusters/${encodeURIComponent(name)}`);
  }

  /**
   * registerCustomer is what makes a cluster's customer exist.
   *
   * The registry refuses a cluster whose customer it does not know ("no customer <slug> for this
   * tenant"), and until this call existed nothing created one — so the setup step could not have
   * worked. Idempotent: a second registration of the same slug answers 200 with the existing row.
   */
  registerCustomer(req: { slug: string; displayName?: string }): Observable<{ customer: { slug: string }; existed: boolean }> {
    return this.http.post<{ customer: { slug: string }; existed: boolean }>(`${this.base()}/customers`, req);
  }

  /**
   * create queues a build. Only the two facts a customer knows: the project id, its number and the
   * address are the build's OUTPUT, so they are absent here by design.
   *
   * 202, not 201: what succeeded is the REQUEST — a row and a job — and a 201 would claim a cluster
   * that has no project, no repo and no Argo yet.
   */
  create(req: {
    customer: string;
    domain?: string;
    orderId?: string;
    adminEmail?: string;
    /** The add-on codes the customer bought — cluster-api refuses one the subscription does not hold. */
    features?: string[];
  }): Observable<{ cluster: Cluster }> {
    return this.http.post<{ cluster: Cluster }>(`${this.base()}/clusters`, req);
  }

  /** Retry a FAILED build (the server refuses any other status). */
  retry(name: string): Observable<Cluster> {
    return this.http.post<Cluster>(`${this.base()}/clusters/${encodeURIComponent(name)}/retry`, {});
  }

  /** One service URL the cluster serves, derived from its platform repo. */
  listUrls(name: string): Observable<{ items: ClusterUrl[] }> {
    return this.http.get<{ items: ClusterUrl[] }>(`${this.base()}/clusters/${encodeURIComponent(name)}/urls`);
  }

  /** Ask the cluster to email a one-time reset link to its platform-admin. */
  resetAdminPassword(name: string): Observable<{ email: string; sent: boolean }> {
    return this.http.post<{ email: string; sent: boolean }>(
      `${this.base()}/clusters/${encodeURIComponent(name)}/admin-password/reset`,
      {},
    );
  }

  /**
   * The cluster's SYSTEMS admin credential (sp-plan-infra's Hydra — the identity a Plan-built app
   * signs in as). Shown, not emailed: that world's mail sink is the in-cluster mailpit, so a reset
   * link has nowhere to go. Read from the cluster's own project GSM, per cluster.
   */
  planAdmin(name: string): Observable<{ email: string; password: string; role?: string }> {
    return this.http.get<{ email: string; password: string; role?: string }>(
      `${this.base()}/clusters/${encodeURIComponent(name)}/plan-admin`,
    );
  }
}

/** One service URL a cluster serves, grouped console/forge/observability/identity. */
export interface ClusterUrl {
  name: string;
  url: string;
  group: string;
}
