import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';

declare global {
  interface Window {
    Plaid?: {
      create(options: {
        token: string;
        onSuccess: (publicToken: string, metadata: unknown) => void;
        onExit?: (err: unknown) => void;
      }): { open: () => void };
    };
  }
}

@Injectable({ providedIn: 'root' })
export class PlaidLinkService {
  private readonly api = inject(ApiService);
  private readonly scriptUrl = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
  private scriptLoaded: Promise<void> | null = null;

  /** Opens the Plaid Link popup; resolves after accounts were exchanged + synced. */
  async openLink(): Promise<void> {
    await this.loadScript();
    const { linkToken } = await firstValueFrom(this.api.linkToken());

    await new Promise<void>((resolve, reject) => {
      const handler = window.Plaid!.create({
        token: linkToken,
        onSuccess: async (publicToken: string) => {
          try {
            await firstValueFrom(this.api.exchangePublicToken(publicToken));
            resolve();
          } catch (err) {
            reject(err);
          }
        },
        onExit: (err: unknown) => {
          if (err) reject(err);
          else resolve();
        },
      });
      handler.open();
    });
  }

  private loadScript(): Promise<void> {
    if (window.Plaid) return Promise.resolve();
    if (this.scriptLoaded) return this.scriptLoaded;

    this.scriptLoaded = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = this.scriptUrl;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load Plaid Link script'));
      document.head.appendChild(script);
    });
    return this.scriptLoaded;
  }
}