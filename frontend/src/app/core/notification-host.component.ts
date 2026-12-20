import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AppNotification,
  NotificationService,
  NotificationStatus,
} from './notification.service';

/**
 * Fixed-position stack rendering NotificationService messages:
 * status icon + color, text, close button, and Yes/No buttons on
 * confirmation notifications.
 */
@Component({
  selector: 'app-notification-host',
  imports: [CommonModule],
  template: `
    <div class="notif-stack" aria-live="polite">
      @for (n of notify.notifications(); track n.id) {
        <div class="notif" [attr.data-status]="n.status">
          @if (n.status === 'loading') {
            <span class="spinner" aria-hidden="true"></span>
          } @else {
            <span class="icon" aria-hidden="true">{{ icon(n.status) }}</span>
          }
          <span class="text">{{ n.text }}</span>
          @if (n.actions; as actions) {
            <span class="actions">
              <button type="button" class="btn confirm" (click)="actions.resolve(true)">
                {{ actions.confirmLabel }}
              </button>
              <button type="button" class="btn cancel" (click)="actions.resolve(false)">
                {{ actions.cancelLabel }}
              </button>
            </span>
          }
          <button type="button" class="close" title="Dismiss" (click)="notify.dismiss(n.id)">✕</button>
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .notif-stack {
      position: fixed; bottom: 1.25rem; right: 1.25rem; z-index: 1000;
      display: flex; flex-direction: column; gap: 0.5rem;
      max-width: 380px; width: calc(100vw - 2.5rem);
    }
    .notif {
      display: flex; align-items: center; gap: 0.6rem;
      background: var(--surface); border-radius: 12px;
      border: 1px solid var(--border); border-left-width: 4px;
      padding: 0.65rem 0.8rem; font-size: 0.88rem;
      box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
      animation: slide-in 0.18s ease-out;
    }
    @keyframes slide-in {
      from { transform: translateY(8px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    .notif[data-status="info"] { border-left-color: #2563eb; }
    .notif[data-status="success"] { border-left-color: #16a34a; }
    .notif[data-status="warning"] { border-left-color: #f59e0b; }
    .notif[data-status="error"] { border-left-color: #dc2626; }
    .notif[data-status="loading"] { border-left-color: #6b7280; }
    .icon { font-size: 1rem; line-height: 1; }
    .notif[data-status="info"] .icon { color: #2563eb; }
    .notif[data-status="success"] .icon { color: #16a34a; }
    .notif[data-status="warning"] .icon { color: #f59e0b; }
    .notif[data-status="error"] .icon { color: #dc2626; }
    .text { flex: 1; min-width: 0; }
    .actions { display: flex; gap: 0.4rem; flex-shrink: 0; }
    .btn {
      padding: 0.3rem 0.75rem; border-radius: 8px; font-size: 0.8rem;
      font-weight: 600; cursor: pointer; border: 1px solid transparent;
    }
    .btn.confirm { background: var(--accent); color: var(--on-accent); }
    .btn.confirm:hover { filter: brightness(1.08); }
    .btn.cancel { background: none; color: var(--muted); border-color: var(--border); }
    .btn.cancel:hover { color: var(--text, inherit); border-color: var(--muted); }
    .close {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.8rem; padding: 0.1rem 0.25rem; flex-shrink: 0;
    }
    .close:hover { color: inherit; }
    .spinner {
      width: 14px; height: 14px; flex-shrink: 0; border-radius: 50%;
      border: 2px solid var(--border); border-top-color: var(--accent);
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `,
})
export class NotificationHostComponent {
  protected readonly notify = inject(NotificationService);

  icon(status: NotificationStatus): string {
    switch (status) {
      case 'success': return '✓';
      case 'warning': return '⚠';
      case 'error': return '✕';
      default: return 'ℹ';
    }
  }
}