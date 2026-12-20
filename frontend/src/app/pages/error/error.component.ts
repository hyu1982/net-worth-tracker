import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';

/**
 * Friendly error page for /error/:code (403, 404, 500, 503) and the
 * catch-all route. Self-contained — usable while logged out. Unknown codes
 * fall back to the 404 presentation.
 */
@Component({
  selector: 'app-error',
  imports: [RouterLink],
  template: `
    <div class="error-page">
      <svg class="error-logo" viewBox="0 0 32 32" width="56" height="56" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#1e6b3a"/>
        <rect x="1.5" y="1.5" width="29" height="29" rx="5.5" fill="none" stroke="#c9a227" stroke-width="1" opacity="0.55"/>
        <polyline points="6.5,22 12.5,15.5 16.5,19 25,9.5" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M19.5 9.5 H25 V15" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>

      <h1 class="code">{{ code }}</h1>
      <h2>{{ title }}</h2>
      <p class="muted">{{ message }}</p>

      <div class="actions">
        <a class="btn" routerLink="/">← Back to home</a>
        @if (auth.isLoggedIn()) {
          <a class="btn primary" routerLink="/dashboard">Open dashboard →</a>
        } @else {
          <a class="btn primary" routerLink="/login">Sign in →</a>
        }
      </div>
    </div>
  `,
  styles: `
    .error-page {
      min-height: 100vh; display: flex; flex-direction: column;
      align-items: center; justify-content: center; text-align: center;
      padding: 2rem 1.5rem; background: var(--bg);
    }
    .error-logo { margin-bottom: 1rem; }
    .code {
      margin: 0; font-size: 4rem; font-weight: 800; line-height: 1;
      color: var(--accent); letter-spacing: 0.02em;
    }
    h2 { margin: 0.4rem 0 0.6rem; font-size: 1.3rem; }
    .muted { color: var(--muted); margin: 0 0 1.6rem; max-width: 32rem; line-height: 1.6; font-size: 0.95rem; }
    .actions { display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center; }
    .btn {
      display: inline-block; padding: 0.6rem 1.4rem; border-radius: 8px;
      font-weight: 700; text-decoration: none; font-size: 0.92rem;
      border: 1px solid var(--accent); color: var(--accent);
    }
    .btn.primary { background: var(--accent); color: var(--on-accent); }
    .btn.primary:hover, .btn:hover { filter: brightness(1.08); }
  `,
})
export class ErrorComponent {
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthService);

  private readonly known = new Set([403, 404, 500, 503]);
  protected readonly code: number = this.readCode();

  private readCode(): number {
    const raw = this.route.snapshot.paramMap.get('code') ?? '';
    const n = parseInt(raw, 10);
    return this.known.has(n) ? n : 404;
  }

  protected get title(): string {
    switch (this.code) {
      case 403: return 'Access denied';
      case 500: return 'Something went wrong';
      case 503: return 'Service unavailable';
      default:  return 'Page not found';
    }
  }

  protected get message(): string {
    switch (this.code) {
      case 403:
        return 'You do not have permission to view this. If you believe you should have access, check that you are signed in with the right account.';
      case 500:
        return 'An unexpected error occurred on the server. The details have been written to the backend log for review — try again, or go back home.';
      case 503:
        return 'The service is temporarily unavailable. The backend may be restarting or unreachable — give it a moment and try again.';
      default:
        return 'The page you are looking for does not exist, or it may have moved.';
    }
  }
}