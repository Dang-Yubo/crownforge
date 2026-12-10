// CrownForge Standalone (Engine-Free) Web Entry
// Mounts the exact same CrownForge UI, Battle Engine, AI, Codex, and 2P PvP Client
// into a Shadow DOM host without @forgeax/engine or WebGPU.
import type { UiInstance } from '@forgeax/engine/ui';
import { installCrownMenu } from '../assets/ui/main-menu.ts';

function bootStandalone(): void {
  const host = document.createElement('div');
  host.id = 'crownforge-standalone-host';
  host.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;overflow:hidden;';
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const ver = (globalThis as { __CF_BUILD_VER__?: string }).__CF_BUILD_VER__ ?? '';
  const suffix = ver ? `?v=${ver}` : '';

  const styleLink = document.createElement('link');
  styleLink.rel = 'stylesheet';
  styleLink.href = `./guide.ui.css${suffix}`;
  shadow.appendChild(styleLink);

  const tpl = document.getElementById('cf-ui-template') as HTMLTemplateElement | null;
  if (!tpl) {
    throw new Error('Missing #cf-ui-template in standalone index.html');
  }
  shadow.appendChild(tpl.content.cloneNode(true));

  const ac = new AbortController();
  const ui: UiInstance = {
    host,
    signal: ac.signal,
    resourceUrl: (rel: string) => ({ ok: true as const, value: `./${rel.replace(/^\.?\//, '')}${suffix}` }),
    dispose: () => {
      ac.abort();
      host.remove();
    },
  };

  installCrownMenu(shadow, ui);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootStandalone, { once: true });
} else {
  bootStandalone();
}
