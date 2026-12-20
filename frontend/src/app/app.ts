import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { CommandPaletteComponent } from './core/command-palette.component';
import { LoadingService } from './core/loading.service';
import { NotificationHostComponent } from './core/notification-host.component';
import { PageTitleService } from './core/page-title.service';

@Component({
  imports: [RouterOutlet, NotificationHostComponent, CommandPaletteComponent],
  selector: 'app-root',
  templateUrl: './app.html',
  styles: `
    /* Global indeterminate loading bar (driven by LoadingService) */
    .loading-bar {
      position: fixed; top: 0; left: 0; right: 0; height: 3px;
      z-index: 5000; overflow: hidden; pointer-events: none;
    }
    .loading-bar::before {
      content: ''; position: absolute; top: 0; left: 0; height: 100%; width: 35%;
      background: var(--accent); border-radius: 2px;
      animation: nwt-loading 1s ease-in-out infinite;
    }
    @keyframes nwt-loading {
      0% { left: -35%; }
      100% { left: 100%; }
    }
  `,
})
export class App {
  protected readonly loading = inject(LoadingService);

  constructor() {
    // Instantiated for its router-events side effect: per-page tab titles.
    inject(PageTitleService);
  }
}