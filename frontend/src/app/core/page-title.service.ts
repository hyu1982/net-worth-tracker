import { Injectable } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * Sets the browser tab title per page: "<Page> · NetWorth 360".
 * The home page keeps the bare app name. Unknown routes fall back to the
 * app name; /error/:code shows the code.
 */
@Injectable({ providedIn: 'root' })
export class PageTitleService {
  private static readonly TITLES: Record<string, string> = {
    '/login': 'Sign in',
    '/dashboard': 'Dashboard',
    '/transactions': 'Transactions',
    '/investments': 'Investments',
    '/investments/live-snapshot': 'Live Snapshot',
    '/investments/allocation': 'Allocation',
    '/investments/growth': 'Growth',
    '/investments/breakdown': 'Daily breakdown',
    '/investments/daily-check': 'Daily check list',
    '/investments/dividends': 'Dividend income',
    '/investments/unrealized': 'Unrealized',
    '/investments/realized': 'Realized',
    '/investments/options': 'Options',
    '/investments/symbol-history': 'Symbol history',
    '/metals/growth': 'Metals — Growth',
    '/metals/breakdown': 'Metals — Breakdown',
    '/crypto/growth': 'Crypto — Growth',
    '/crypto/breakdown': 'Crypto — Breakdown',
    '/real-estate': 'Real Estate',
    '/other-assets': 'Other Assets',
    '/ledger': 'Ledger',
    '/sales-history': 'Sales',
    '/portfolios': 'Portfolios',
    '/tracking': 'Tracking',
    '/stock-ledger': 'Stock Ledger',
    '/plaid': 'Plaid Sync',
    '/sync-logs': 'Sync Logs',
    '/import': 'Import',
    '/faq': 'Help & FAQ',
    '/about': 'About',
    '/profile': 'Profile',
  };

  constructor(router: Router) {
    router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        document.title = PageTitleService.titleFor(e.urlAfterRedirects);
      });
  }

  private static titleFor(url: string): string {
    const path = (url.split('?')[0].split('#')[0].replace(/\/+$/, '')) || '/';
    if (path.startsWith('/error/')) {
      return `Error ${path.slice('/error/'.length)} · NetWorth 360`;
    }
    const t = PageTitleService.TITLES[path];
    return t ? `${t} · NetWorth 360` : 'NetWorth 360';
  }
}