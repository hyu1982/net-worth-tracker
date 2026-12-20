import { Injectable, signal } from '@angular/core';

export type NotificationStatus = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface NotificationActions {
  confirmLabel: string;
  cancelLabel: string;
  resolve: (ok: boolean) => void;
}

export interface AppNotification {
  id: number;
  status: NotificationStatus;
  text: string;
  /** Present on confirmation notifications (in-app stand-ins for confirm()). */
  actions?: NotificationActions;
}

/**
 * In-app notification service: toast-style messages with info/success/warning/
 * error/loading statuses, plus promise-based confirmations that replace
 * browser confirm() popups.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly list = signal<AppNotification[]>([]);
  private nextId = 1;

  readonly notifications = this.list.asReadonly();

  info(text: string, ms = 4000): number { return this.auto('info', text, ms); }
  success(text: string, ms = 4000): number { return this.auto('success', text, ms); }
  warning(text: string, ms = 6000): number { return this.auto('warning', text, ms); }
  error(text: string, ms = 8000): number { return this.auto('error', text, ms); }

  /** Sticky notification for in-flight work; pair with update()/dismiss(). */
  loading(text: string): number {
    return this.push('loading', text);
  }

  /** Change an existing notification's status/text (e.g. loading -> success). */
  update(id: number, status: NotificationStatus, text?: string): void {
    this.list.update((all) =>
      all.map((n) => (n.id === id ? { ...n, status, text: text ?? n.text } : n)));
  }

  dismiss(id: number): void {
    const target = this.list().find((n) => n.id === id);
    this.remove(id);
    // Dismissing a confirmation counts as a cancel so its promise never hangs.
    // The settle-guard inside confirm() prevents any re-entrant loop.
    if (target?.actions) target.actions.resolve(false);
  }

  /**
   * In-app confirmation: sticky warning notification with confirm/cancel
   * buttons. Resolves true on confirm, false on cancel/dismiss.
   */
  confirm(
    text: string,
    opts?: { confirmLabel?: string; cancelLabel?: string; status?: NotificationStatus },
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let notifId = 0;
      notifId = this.push(opts?.status ?? 'warning', text, {
        confirmLabel: opts?.confirmLabel ?? 'Yes',
        cancelLabel: opts?.cancelLabel ?? 'Cancel',
        resolve: (ok) => {
          // Guard against re-entrancy: dismiss() may route back through here
          if (settled) return;
          settled = true;
          resolve(ok);
          this.remove(notifId); // silent removal — does NOT call actions.resolve
        },
      });
    });
  }

  clear(): void {
    this.list.set([]);
  }

  private auto(status: NotificationStatus, text: string, ms: number): number {
    const id = this.push(status, text);
    setTimeout(() => this.dismiss(id), ms);
    return id;
  }

  /** Remove a notification without touching its actions (no callback loop). */
  private remove(id: number): void {
    this.list.update((all) => all.filter((n) => n.id !== id));
  }

  private push(status: NotificationStatus, text: string, actions?: NotificationActions): number {
    const id = this.nextId++;
    this.list.update((all) => [...all, { id, status, text, actions }]);
    return id;
  }
}