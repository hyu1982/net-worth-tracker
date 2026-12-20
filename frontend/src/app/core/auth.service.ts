import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { AuthResponse } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(localStorage.getItem('token'));
  readonly email = signal<string | null>(localStorage.getItem('email'));

  /**
   * True only when a session token exists AND has not expired. Deliberately
   * NOT a computed(): expiry passes with time without any signal changing,
   * so this must be evaluated fresh on every call (guards rely on it).
   */
  isLoggedIn(): boolean {
    const t = this.token();
    return t !== null && !AuthService.isTokenExpired(t);
  }

  /** Decode the JWT payload's `exp` claim (epoch seconds). Malformed tokens
   *  are treated as NOT expired — the server stays the authority and the
   *  interceptor catches any 401 that slips through. */
  static isTokenExpired(token: string): boolean {
    try {
      const part = token.split('.')[1];
      if (!part) return false;
      const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
      const exp = JSON.parse(json).exp;
      return typeof exp === 'number' && exp * 1000 <= Date.now();
    } catch {
      return false;
    }
  }

  /** Drop the local session (expired, or rejected by the server). */
  clearSession(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('email');
    this.token.set(null);
    this.email.set(null);
  }

  register(email: string, password: string,
           antiSpam?: { website?: string; loadedAt?: number }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/auth/register', { email, password, ...antiSpam })
      .pipe(tap((res) => this.completeSession(res)));
  }

  private static readonly TRUST_KEY = 'nwt_trust_token';

  /**
   * Password step only. When 2FA is enabled the response carries
   * twoFactorRequired + pendingToken (no session set) — the caller must
   * follow up with verifyTwoFactorLogin(). A stored device-trust token is
   * replayed so trusted browsers skip the code step for 30 days.
   */
  login(email: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>('/api/auth/login', {
      email,
      password,
      trustToken: localStorage.getItem(AuthService.TRUST_KEY),
    });
  }

  /** Forgotten-password email step — challenge issued only when 2FA is on. */
  requestPasswordReset(email: string): Observable<{ challengeIssued: boolean; resetToken: string | null }> {
    return this.http.post<{ challengeIssued: boolean; resetToken: string | null }>(
      '/api/auth/reset-password/request', { email });
  }

  /** Redeem the reset: TOTP code + new password → fresh session (auto sign-in). */
  confirmPasswordReset(token: string, code: string, newPassword: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/auth/reset-password/confirm', { token, code, newPassword })
      .pipe(tap((res) => this.completeSession(res)));
  }

  /**
   * Second step of a 2FA login: pending token + authenticator code.
   * trustDevice=true stores a 30-day browser-trust token in the response.
   */
  verifyTwoFactorLogin(pendingToken: string, code: string, trustDevice: boolean): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/auth/2fa/login', { token: pendingToken, code, trustDevice })
      .pipe(tap((res) => {
        if (res.trustToken) {
          localStorage.setItem(AuthService.TRUST_KEY, res.trustToken);
        } else {
          localStorage.removeItem(AuthService.TRUST_KEY);
        }
        this.completeSession(res);
      }));
  }

  logout() {
    this.clearSession();
    this.router.navigate(['/login']);
  }

  /** Store a session and go to the dashboard (used by register/2FA verify). */
  completeSession(res: AuthResponse) {
    if (!res.token) return;
    localStorage.setItem('token', res.token);
    localStorage.setItem('email', res.email);
    this.token.set(res.token);
    this.email.set(res.email);
    this.router.navigate(['/dashboard']);
  }

  /** Swap the stored session after an email/password change (stays on page). */
  replaceSession(res: AuthResponse) {
    if (!res.token) return;
    localStorage.setItem('token', res.token);
    localStorage.setItem('email', res.email);
    this.token.set(res.token);
    this.email.set(res.email);
  }
}