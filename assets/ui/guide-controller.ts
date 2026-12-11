import type { GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { installCrownMenu } from './main-menu.ts';

export interface GuideUiOptions {
  readonly crosshair?: boolean;
}

/** Mounts the CrownForge start screen and Card Codex into the presentation root. */
export async function createGuideUi(
  asset: UiAsset,
  host: Pick<GameHost, 'uiRoot' | 'controlMode' | 'port' | 'presentationPort'>,
  _options: GuideUiOptions = {},
): Promise<UiInstance> {
  const root = host.uiRoot;
  if (!root) throw new Error('CrownForge UI requires GameHost.uiRoot in the presentation realm');
  const mounted = mountUi(asset, { root, layer: 50 });
  if (!mounted.ok) throw mounted.error;
  const ui = mounted.value;
  const releases: (() => void)[] = [() => ui.dispose()];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    const failures: unknown[] = [];
    for (const release of releases.reverse()) {
      try { release(); } catch (cause) { failures.push(cause); }
    }
    if (failures.length) throw new AggregateError(failures, 'Guide UI disposal failed');
  };
  try {
    const shadow = ui.host.shadowRoot;
    if (!shadow) throw new Error('CrownForge UI did not open a shadow root');
    const port = host.presentationPort ?? host.port;
    installCrownMenu(shadow, ui, port);
    return { host: ui.host, signal: ui.signal, resourceUrl: ui.resourceUrl, dispose };
  } catch (cause) {
    try { dispose(); } catch (cleanupCause) { throw new AggregateError([cause, cleanupCause], 'Guide UI initialization failed'); }
    throw cause;
  }
}
