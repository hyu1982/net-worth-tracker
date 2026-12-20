import { ErrorHandler, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';

/**
 * Global error boundary: any error that escapes a component (template
 * crash, effect failure, unhandled RxJS error) is logged to the console and
 * the user lands on the friendly /error/500 page instead of a dead screen.
 *
 * HTTP errors handled by component subscribe(error:) callbacks never reach
 * here — only genuinely unhandled ones.
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private readonly router = inject(Router);

  handleError(error: unknown): void {
    console.error('Unhandled client-side error:', error);
    // Avoid a redirect loop if the error page itself throws.
    if (!this.router.url.startsWith('/error')) {
      this.router.navigate(['/error/500']);
    }
  }
}