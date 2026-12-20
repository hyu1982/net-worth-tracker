import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    // Public landing page — describes the app, links to sign in
    path: '',
    loadComponent: () => import('./pages/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'transactions',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/transactions/transactions.component').then((m) => m.TransactionsComponent),
  },
  {
    path: 'investments',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/holdings/holdings.component').then((m) => m.HoldingsComponent),
  },
  {
    path: 'investments/live-snapshot',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/live-snapshot/live-snapshot.component').then((m) => m.LiveSnapshotComponent),
  },
  {
    path: 'investments/allocation',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/allocation/allocation.component').then((m) => m.InvestmentAllocationComponent),
  },
  {
    path: 'investments/growth',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/growth/growth.component').then((m) => m.GrowthComponent),
  },
  {
    path: 'investments/breakdown',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/breakdown/breakdown.component').then((m) => m.BreakdownComponent),
  },
  { path: 'breakdown', redirectTo: 'investments/breakdown' },
  // Metals & crypto reuse the same growth/breakdown components (asset inferred from URL)
  {
    path: 'metals/growth',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/growth/growth.component').then((m) => m.GrowthComponent),
  },
  {
    path: 'metals/breakdown',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/breakdown/breakdown.component').then((m) => m.BreakdownComponent),
  },
  {
    path: 'crypto/growth',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/growth/growth.component').then((m) => m.GrowthComponent),
  },
  {
    path: 'crypto/breakdown',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/breakdown/breakdown.component').then((m) => m.BreakdownComponent),
  },
  {
    path: 'investments/daily-check',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/daily-check/daily-check.component').then((m) => m.DailyCheckComponent),
  },
  {
    path: 'investments/dividends',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/dividends/dividends.component').then((m) => m.DividendsComponent),
  },
  {
    path: 'investments/unrealized',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/unrealized/unrealized.component').then((m) => m.UnrealizedComponent),
  },
  {
    path: 'investments/realized',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/realized/realized.component').then((m) => m.RealizedComponent),
  },
  {
    path: 'investments/options',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/options/options.component').then((m) => m.OptionsComponent),
  },
  {
    path: 'investments/symbol-history',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/symbol-history/symbol-history.component').then((m) => m.SymbolHistoryComponent),
  },
  // Old /holdings URLs keep working (bookmarks/history) via redirects
  { path: 'holdings', redirectTo: 'investments' },
  { path: 'holdings/daily-check', redirectTo: 'investments/daily-check' },
  { path: 'holdings/dividends', redirectTo: 'investments/dividends' },
  { path: 'holdings/unrealized', redirectTo: 'investments/unrealized' },
  { path: 'holdings/realized', redirectTo: 'investments/realized' },
  { path: 'holdings/options', redirectTo: 'investments/options' },
  {
    path: 'crypto',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/crypto/crypto.component').then((m) => m.CryptoComponent),
  },
  {
    path: 'real-estate',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/real-estate/real-estate.component').then((m) => m.RealEstateComponent),
  },
  {
    path: 'other-assets',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/other-assets/other-assets.component').then((m) => m.OtherAssetsComponent),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/profile/profile.component').then((m) => m.ProfileComponent),
  },
  {
    path: 'faq',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/faq/faq.component').then((m) => m.FaqComponent),
  },
  {
    // Public on purpose — the landing page footer links here so visitors can
    // read what the project is before signing in. The page is fully static.
    path: 'about',
    loadComponent: () => import('./pages/about/about.component').then((m) => m.AboutComponent),
  },
  {
    path: 'ledger',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/ledger/ledger.component').then((m) => m.LedgerComponent),
  },
  {
    path: 'sales-history',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/sales-history/sales-history.component').then((m) => m.SalesHistoryComponent),
  },
  {
    path: 'metals',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/metals/metals.component').then((m) => m.MetalsComponent),
  },
  {
    path: 'tracking',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/tracking/tracking.component').then((m) => m.TrackingComponent),
  },
  {
    path: 'plaid',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/plaid/plaid.component').then((m) => m.PlaidComponent),
  },
  {
    path: 'stock-ledger',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/stock-ledger/stock-ledger.component').then((m) => m.StockLedgerComponent),
  },
  {
    path: 'sync-logs',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/sync-logs/sync-logs.component').then((m) => m.SyncLogsComponent),
  },
  {
    path: 'import',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/import/import.component').then((m) => m.ImportComponent),
  },
  {
    path: 'portfolios',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/portfolios/portfolios.component').then((m) => m.PortfoliosComponent),
  },
  {
    // Friendly error page (403 / 404 / 500 / 503); unknown codes render as 404
    path: 'error/:code',
    loadComponent: () => import('./pages/error/error.component').then((m) => m.ErrorComponent),
  },
  // Anything unmatched is a 404
  { path: '**', redirectTo: 'error/404' },
];