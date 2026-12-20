import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="login-page">
      @if (resetMode() !== 'none') {
        <form class="card" (ngSubmit)="resetMode() === 'email' ? requestReset() : confirmReset()">
          <h1>Reset password</h1>
          @if (resetMode() === 'email') {
            <p class="subtitle">Enter your email — accounts with 2FA enabled get a challenge from your authenticator app</p>
            <label>
              Email
              <input type="email" name="remail" [(ngModel)]="email" required autocomplete="email" autofocus />
            </label>
          } @else {
            <p class="subtitle">Enter the code from your authenticator app and your new password</p>
            <label>
              Code
              <input type="text" name="rcode" [(ngModel)]="code" required maxlength="6"
                     inputmode="numeric" autocomplete="one-time-code" autofocus />
            </label>
            <label>
              New password
              <input type="password" name="rpw1" [(ngModel)]="resetNewPw" required minlength="8" autocomplete="new-password" />
            </label>
            <label>
              Confirm new password
              <input type="password" name="rpw2" [(ngModel)]="resetNewPw2" required autocomplete="new-password" />
            </label>
          }

          @if (error()) {
            <p class="error">{{ error() }}</p>
          }
          @if (info()) {
            <p class="info">{{ info() }}</p>
          }

          <button type="submit" [disabled]="busy() || (resetMode() === 'code' && code.length !== 6)">
            {{ busy() ? 'Working…' : (resetMode() === 'email' ? 'Continue' : 'Reset password & sign in') }}
          </button>

          <button type="button" class="link" (click)="cancelReset()">← Back to sign in</button>
        </form>
      } @else if (pendingToken(); as pending) {
        <form class="card" (ngSubmit)="verify(pending)">
          <h1>Two-factor authentication</h1>
          <p class="subtitle">Enter the 6-digit code from your authenticator app</p>

          <label>
            Code
            <input type="text" name="code" [(ngModel)]="code" required pattern="[0-9]{6}" maxlength="6"
                   inputmode="numeric" autocomplete="one-time-code" autofocus />
          </label>

          <label class="trust">
            <input type="checkbox" [checked]="trustDevice()" (change)="trustDevice.set($any($event.target).checked)" />
            Trust this browser for 30 days
          </label>

          @if (error()) {
            <p class="error">{{ error() }}</p>
          }

          <button type="submit" [disabled]="busy() || code.length !== 6">
            {{ busy() ? 'Verifying…' : 'Verify' }}
          </button>

          <button type="button" class="link" (click)="backToPassword()">← Back</button>
        </form>
      } @else {
        <form class="card" (ngSubmit)="submit()">
          <svg class="login-logo" viewBox="0 0 32 32" width="56" height="56" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#1e6b3a"/>
            <rect x="1.5" y="1.5" width="29" height="29" rx="5.5" fill="none" stroke="#c9a227" stroke-width="1" opacity="0.55"/>
            <polyline points="6.5,22 12.5,15.5 16.5,19 25,9.5" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M19.5 9.5 H25 V15" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <h1>NetWorth 360</h1>
          <p class="subtitle">The full picture of your money</p>
          <p class="subtitle">{{ isRegister ? 'Create an account' : 'Sign in' }}</p>

          <label>
            Email
            <input type="email" name="email" [(ngModel)]="email" required autocomplete="email" />
          </label>

          <label>
            Password
            <input
              type="password"
              name="password"
              [(ngModel)]="password"
              required
              minlength="8"
              autocomplete="current-password"
            />
          </label>

          @if (isRegister) {
            <!-- Honeypot: hidden from humans, auto-filled by bots → server rejects -->
            <input type="text" name="website" [(ngModel)]="website" tabindex="-1" autocomplete="off"
                   aria-hidden="true"
                   style="position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0" />
          }

          @if (error()) {
            <p class="error">{{ error() }}</p>
          }

          <button type="submit" [disabled]="busy()">
            {{ isRegister ? 'Register' : 'Sign in' }}
          </button>

          @if (isRegister) {
            <p class="info" style="text-align: center; margin-top: -0.5rem">
              🔒 Your data is private to your account — other users can't see anything in yours.
            </p>
          }

          @if (!isRegister) {
            <button type="button" class="link" (click)="startReset()">Forgot password?</button>
          }
          <button type="button" class="link" (click)="toggle()">
            {{ isRegister ? 'Already have an account? Sign in' : 'New here? Create an account' }}
          </button>
          <a class="link" routerLink="/">← Back to home</a>
        </form>
      }
    </div>
  `,
  styles: `
    .login-page {
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: var(--bg);
    }
    .card {
      width: min(380px, 92vw);
      background: var(--surface);
      border-radius: 12px;
      padding: 2rem;
      box-shadow: 0 4px 24px rgb(0 0 0 / 0.08);
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    h1 { margin: 0; font-size: 1.4rem; }
    .login-logo { display: block; margin: 0 auto 0.5rem; }
    .subtitle { margin: 0; color: var(--muted); }
    label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.9rem; }
    input {
      padding: 0.6rem;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 1rem;
    }
    button {
      padding: 0.7rem;
      border: none;
      border-radius: 8px;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 1rem;
      cursor: pointer;
    }
    button:disabled { opacity: 0.6; cursor: default; }
    button.link, a.link {
      background: none;
      border: none;
      color: var(--accent);
      font-size: 0.85rem;
      padding: 0.2rem;
      text-decoration: none;
      cursor: pointer;
    }
    a.link:hover { text-decoration: underline; }
    .error { color: var(--danger); margin: 0; font-size: 0.9rem; }
    .info { color: var(--muted); margin: 0; font-size: 0.85rem; }
    label.trust {
      flex-direction: row; align-items: center; gap: 0.5rem;
      font-size: 0.85rem; color: var(--muted); cursor: pointer;
    }
    label.trust input { width: 1rem; height: 1rem; accent-color: var(--accent); cursor: pointer; }
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);

  isRegister = false;
  email = '';
  password = '';
  busy = signal(false);
  error = signal<string | null>(null);

  // --- anti-spam (registration only) ---
  /** Honeypot value — must stay empty for real users. */
  website = '';
  /** When the register form was shown — server rejects submits faster than 3s. */
  private registerLoadedAt = 0;

  /** Set when the password step succeeds but 2FA is enabled. */
  readonly pendingToken = signal<string | null>(null);
  code = '';

  /** "Trust this browser for 30 days" — on by default. */
  readonly trustDevice = signal(true);

  // --- forgotten-password reset (TOTP challenge, no email provider needed) ---
  readonly resetMode = signal<'none' | 'email' | 'code'>('none');
  readonly resetToken = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  resetNewPw = '';
  resetNewPw2 = '';

  startReset() {
    this.resetMode.set('email');
    this.error.set(null);
    this.info.set(null);
  }

  cancelReset() {
    this.resetMode.set('none');
    this.resetToken.set(null);
    this.error.set(null);
    this.info.set(null);
    this.code = '';
    this.resetNewPw = '';
    this.resetNewPw2 = '';
  }

  requestReset() {
    this.busy.set(true);
    this.error.set(null);
    this.info.set(null);
    this.auth.requestPasswordReset(this.email).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.challengeIssued && r.resetToken) {
          this.resetToken.set(r.resetToken);
          this.resetMode.set('code');
        } else {
          this.info.set(
            'Self-service reset requires 2FA — your authenticator app is the identity proof. ' +
            'Sign in and enable it under Profile, or ask your administrator.',
          );
        }
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Could not start the reset — is the backend running?');
      },
    });
  }

  confirmReset() {
    if (this.resetNewPw !== this.resetNewPw2) {
      this.error.set('New passwords do not match.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.auth.confirmPasswordReset(this.resetToken()!, this.code, this.resetNewPw).subscribe({
      next: () => this.busy.set(false), // navigates away on success
      error: (err) => {
        this.busy.set(false);
        this.error.set(
          err?.status === 401
            ? 'Invalid code or expired attempt — start the reset again'
            : 'Reset failed — please try again',
        );
        if (err?.status === 401) this.cancelReset();
      },
    });
  }

  toggle() {
    this.isRegister = !this.isRegister;
    this.error.set(null);
    if (this.isRegister) this.registerLoadedAt = Date.now();
  }

  backToPassword() {
    this.pendingToken.set(null);
    this.code = '';
    this.error.set(null);
  }

  /** Second step: verify the authenticator code against the pending token. */
  verify(pending: string) {
    this.busy.set(true);
    this.error.set(null);
    this.auth.verifyTwoFactorLogin(pending, this.code, this.trustDevice()).subscribe({
      next: () => this.busy.set(false), // navigates away on success
      error: (err) => {
        this.busy.set(false);
        this.error.set(
          err?.status === 401
            ? 'Invalid authentication code — check your app and try again'
            : 'Verification failed — sign in again',
        );
        if (err?.status === 401) this.pendingToken.set(null); // pending token burned; restart
      },
    });
  }

  submit() {
    this.busy.set(true);
    this.error.set(null);
    const done = () => this.busy.set(false);
    if (this.isRegister) {
      this.auth.register(this.email, this.password, { website: this.website, loadedAt: this.registerLoadedAt })
        .subscribe({ next: done, error: (err) => { done(); this.showError(err); } });
      return;
    }
    this.auth.login(this.email, this.password).subscribe({
      next: (res) => {
        done();
        if (res.twoFactorRequired && res.pendingToken) {
          this.pendingToken.set(res.pendingToken);
        } else {
          this.auth.completeSession(res);
        }
      },
      error: (err) => { done(); this.showError(err); },
    });
  }

  private showError(err: any) {
    this.error.set(
      err?.status === 401
        ? 'Invalid email or password'
        : err?.status === 409
          ? 'Email already registered'
          : err?.status === 429
            ? 'Too many attempts — please wait a few minutes and try again'
            : err?.status === 400
              ? (err?.error?.message || 'Please check your details and try again')
              : 'Something went wrong. Is the backend running?',
    );
  }
}