import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { toDataURL } from 'qrcode';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { Profile, TwoFactorSetup } from '../../core/models';

/**
 * Profile: first/last name, email, password, and TOTP two-factor
 * authentication (QR enrollment + code verification).
 */
@Component({
  selector: 'app-profile',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main class="profile-page">
      <h1>Profile</h1>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <section class="card">
        <h2>Account details</h2>
        <div class="form-grid">
          <label>First name
            <input type="text" [ngModel]="firstName()" (ngModelChange)="firstName.set($event)" placeholder="optional" />
          </label>
          <label>Last name
            <input type="text" [ngModel]="lastName()" (ngModelChange)="lastName.set($event)" placeholder="optional" />
          </label>
          <label class="wide">Email
            <input type="email" [ngModel]="email()" (ngModelChange)="email.set($event)" />
          </label>
        </div>
        @if (detailsMsg()) { <p class="msg" [class.err]="detailsErr()">{{ detailsMsg() }}</p> }
        <button (click)="saveDetails()" [disabled]="busy() || !email().trim()">Save details</button>
        <p class="muted small-note">Changing your email signs this session into the new address.</p>
      </section>

      <section class="card">
        <h2>Password</h2>
        <div class="form-grid">
          <label class="wide">Current password
            <input type="password" [ngModel]="currentPw()" (ngModelChange)="currentPw.set($event)" autocomplete="current-password" />
          </label>
          <label>New password
            <input type="password" [ngModel]="newPw()" (ngModelChange)="newPw.set($event)" autocomplete="new-password" placeholder="min 8 characters" />
          </label>
          <label>Confirm new password
            <input type="password" [ngModel]="newPw2()" (ngModelChange)="newPw2.set($event)" autocomplete="new-password" />
          </label>
        </div>
        @if (pwMsg()) { <p class="msg" [class.err]="pwErr()">{{ pwMsg() }}</p> }
        <button (click)="changePassword()" [disabled]="busy() || !currentPw() || !newPw()">Change password</button>
      </section>

      <section class="card">
        <h2>Two-factor authentication
          @if (profile()?.twoFactorEnabled) { <span class="badge on">enabled</span> }
        </h2>

        @if (profile()?.twoFactorEnabled) {
          <p class="muted">
            Your sign-in requires a 6-digit code from your authenticator app in addition to your password.
          </p>
          @if (disableStage()) {
            <div class="form-grid">
              <label class="wide">Confirm with your password
                <input type="password" [ngModel]="disablePw()" (ngModelChange)="disablePw.set($event)" />
              </label>
            </div>
            @if (tfaMsg()) { <p class="msg" [class.err]="tfaErr()">{{ tfaMsg() }}</p> }
            <div class="btn-row">
              <button class="danger" (click)="disable2fa()" [disabled]="busy() || !disablePw()">Turn off 2FA</button>
              <button class="ghost" (click)="disableStage.set(false)">Cancel</button>
            </div>
          } @else {
            <button class="danger" (click)="disableStage.set(true)">Turn off 2FA…</button>
          }
        } @else {
          <p class="muted">
            Add a second sign-in step: scan the QR code with any authenticator app (Google Authenticator,
            Authy, 1Password…), then confirm with the code it shows.
          </p>

          @if (setup(); as s) {
            <div class="enroll">
              @if (qrDataUrl()) {
                <img class="qr" [src]="qrDataUrl()!" alt="2FA QR code" />
              }
              <div class="enroll-side">
                <p class="small-note">Can't scan? Enter this key manually:</p>
                <code class="secret">{{ s.secret }}</code>
                <label class="code-label">Code from the app
                  <input type="text" [ngModel]="enrollCode()" (ngModelChange)="enrollCode.set($event)"
                         maxlength="6" inputmode="numeric" placeholder="000000" />
                </label>
                @if (tfaMsg()) { <p class="msg" [class.err]="tfaErr()">{{ tfaMsg() }}</p> }
                <div class="btn-row">
                  <button (click)="enable2fa()" [disabled]="busy() || enrollCode().length !== 6">Verify &amp; enable</button>
                  <button class="ghost" (click)="cancelEnroll()">Cancel</button>
                </div>
              </div>
            </div>
          } @else {
            <div class="form-grid">
              <label class="wide">Confirm with your password to start enrollment
                <input type="password" [ngModel]="setupPw()" (ngModelChange)="setupPw.set($event)" />
              </label>
            </div>
            @if (tfaMsg()) { <p class="msg" [class.err]="tfaErr()">{{ tfaMsg() }}</p> }
            <button (click)="startEnroll()" [disabled]="busy() || !setupPw()">Set up 2FA…</button>
          }
        }
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 1rem; }
    h2 { font-size: 1rem; margin: 0 0 0.6rem; display: flex; align-items: center; gap: 0.5rem; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem 1.5rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .form-grid { display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
    .form-grid label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8rem; color: var(--muted); }
    .form-grid input {
      padding: 0.5rem 0.7rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--bg); width: 12rem;
    }
    .form-grid label.wide { flex: 1; min-width: 16rem; }
    .form-grid label.wide input { width: 100%; }
    button {
      padding: 0.55rem 1.1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.9rem; cursor: pointer;
    }
    button:disabled { opacity: 0.5; cursor: default; }
    button.ghost { background: none; border: 1px solid var(--border); color: var(--muted); }
    button.danger { background: var(--danger); }
    .btn-row { display: flex; gap: 0.6rem; margin-top: 0.5rem; }
    .msg { font-size: 0.85rem; margin: 0 0 0.6rem; color: var(--accent); }
    .msg.err { color: var(--danger); }
    .error { color: var(--danger); }
    .muted { color: var(--muted); font-size: 0.88rem; }
    .small-note { font-size: 0.78rem; color: var(--muted); margin: 0.3rem 0; }
    .badge.on {
      font-size: 0.62rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: #166534; background: #dcfce7; border-radius: 999px; padding: 0.1rem 0.5rem;
    }
    .enroll { display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: start; margin: 0.75rem 0; }
    .qr { width: 180px; height: 180px; border: 1px solid var(--border); border-radius: 10px; background: #fff; }
    .enroll-side { flex: 1; min-width: 220px; }
    .secret {
      display: block; padding: 0.5rem 0.7rem; background: var(--bg); border: 1px solid var(--border);
      border-radius: 8px; font-size: 0.85rem; word-break: break-all; margin: 0.3rem 0 0.75rem;
    }
    .code-label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8rem; color: var(--muted); }
    .code-label input {
      padding: 0.5rem 0.7rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 1.1rem; letter-spacing: 0.3em; width: 9rem; background: var(--bg);
    }
  `,
})
export class ProfileComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationService);

  readonly profile = signal<Profile | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly busy = signal(false);

  readonly firstName = signal('');
  readonly lastName = signal('');
  readonly email = signal('');
  readonly detailsMsg = signal('');
  readonly detailsErr = signal(false);

  readonly currentPw = signal('');
  readonly newPw = signal('');
  readonly newPw2 = signal('');
  readonly pwMsg = signal('');
  readonly pwErr = signal(false);

  // 2FA state
  readonly setupPw = signal('');
  readonly setup = signal<TwoFactorSetup | null>(null);
  readonly qrDataUrl = signal<string | null>(null);
  readonly enrollCode = signal('');
  readonly disableStage = signal(false);
  readonly disablePw = signal('');
  readonly tfaMsg = signal('');
  readonly tfaErr = signal(false);

  constructor() {
    this.load();
  }

  load(): void {
    this.api.profile().subscribe({
      next: (p) => {
        this.profile.set(p);
        this.firstName.set(p.firstName ?? '');
        this.lastName.set(p.lastName ?? '');
        this.email.set(p.email);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load profile — is the backend running?'),
    });
  }

  saveDetails(): void {
    this.busy.set(true);
    this.detailsErr.set(false);
    this.api.updateProfile({
      firstName: this.firstName().trim() || null,
      lastName: this.lastName().trim() || null,
      email: this.email().trim(),
    }).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.auth.replaceSession(res); // email may have changed → fresh token
        this.detailsMsg.set('Saved.');
        this.load();
        this.notifications.success('Profile updated');
      },
      error: (err) => {
        this.busy.set(false);
        this.detailsErr.set(true);
        this.detailsMsg.set(err?.status === 409 ? 'That email is already registered.' : 'Could not save.');
      },
    });
  }

  changePassword(): void {
    if (this.newPw() !== this.newPw2()) {
      this.pwErr.set(true);
      this.pwMsg.set('New passwords do not match.');
      return;
    }
    this.busy.set(true);
    this.pwErr.set(false);
    this.api.changePassword({ currentPassword: this.currentPw(), newPassword: this.newPw() }).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.auth.replaceSession(res); // old token died with the password epoch
        this.currentPw.set('');
        this.newPw.set('');
        this.newPw2.set('');
        this.notifications.success('Password changed — other sessions signed out');
      },
      error: (err) => {
        this.busy.set(false);
        this.pwErr.set(true);
        this.pwMsg.set(err?.status === 400 ? 'Current password is incorrect.' : 'Could not change password.');
      },
    });
  }

  startEnroll(): void {
    this.busy.set(true);
    this.tfaErr.set(false);
    this.api.setup2fa(this.setupPw()).subscribe({
      next: async (s) => {
        this.busy.set(false);
        this.setup.set(s);
        try {
          this.qrDataUrl.set(await toDataURL(s.otpauthUri, { width: 360, margin: 1 }));
        } catch {
          this.qrDataUrl.set(null); // manual key fallback still works
        }
      },
      error: () => {
        this.busy.set(false);
        this.tfaErr.set(true);
        this.tfaMsg.set('Password is incorrect.');
      },
    });
  }

  cancelEnroll(): void {
    this.setup.set(null);
    this.qrDataUrl.set(null);
    this.enrollCode.set('');
    this.setupPw.set('');
    this.tfaMsg.set('');
  }

  enable2fa(): void {
    this.busy.set(true);
    this.tfaErr.set(false);
    this.api.enable2fa(this.enrollCode()).subscribe({
      next: (p) => {
        this.busy.set(false);
        this.cancelEnroll();
        this.profile.set(p);
        this.notifications.success('Two-factor authentication enabled');
      },
      error: (err) => {
        this.busy.set(false);
        this.tfaErr.set(true);
        this.tfaMsg.set(err?.status === 400 ? 'Invalid code — check your authenticator app.' : 'Could not enable 2FA.');
      },
    });
  }

  disable2fa(): void {
    this.busy.set(true);
    this.tfaErr.set(false);
    this.api.disable2fa(this.disablePw()).subscribe({
      next: () => {
        this.busy.set(false);
        this.disableStage.set(false);
        this.disablePw.set('');
        this.load();
        this.notifications.success('Two-factor authentication turned off');
      },
      error: () => {
        this.busy.set(false);
        this.tfaErr.set(true);
        this.tfaMsg.set('Password is incorrect.');
      },
    });
  }
}