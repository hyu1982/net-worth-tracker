import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { LoadingService } from './loading.service';

/** Endpoints where a 401 is a normal part of the flow (wrong credentials etc.). */
const AUTH_FLOW_PREFIXES = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/2fa',
  '/api/auth/reset-password',
];

/** API failures that land the user on the friendly error page. */
const ERROR_PAGE_REDIRECTS: Record<number, string> = {
  403: '/error/403',
  500: '/error/500',
  503: '/error/503',
};

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const loading = inject(LoadingService);

  const token = localStorage.getItem('token');
  if (token) {
    req = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }

  // Drive the global loading bar for every in-flight request.
  loading.start();

  return next(req).pipe(
    finalize(() => loading.end()),
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        const isAuthFlow = AUTH_FLOW_PREFIXES.some((p) => req.url.startsWith(p));
        if (err.status === 401 && !isAuthFlow) {
          // Session expired or was revoked server-side (token epoch rotation,
          // 2FA reset, …) — drop it and send the user to sign in again.
          auth.clearSession();
          router.navigate(['/login']);
        } else if (ERROR_PAGE_REDIRECTS[err.status]) {
          // 403 / 500 / 503 — friendly error page instead of a broken screen.
          router.navigate([ERROR_PAGE_REDIRECTS[err.status]]);
        }
      }
      return throwError(() => err);
    }),
  );
};