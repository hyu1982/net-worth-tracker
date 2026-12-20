import { Injectable, computed, signal } from '@angular/core';

/**
 * Tracks in-flight HTTP requests for the global loading bar. The auth
 * interceptor increments on request start and decrements on completion
 * (success, error, or cancel) via RxJS finalize.
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly count = signal(0);

  /** True while at least one HTTP request is in flight. */
  readonly active = computed(() => this.count() > 0);

  start(): void {
    this.count.update((c) => c + 1);
  }

  end(): void {
    this.count.update((c) => Math.max(0, c - 1));
  }
}