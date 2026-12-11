import { createContext } from 'react';
import type { ResolvedConfig } from '../core/config.js';
import type { BridgeLocation } from '../core/router.js';

/**
 * The page's address in a server render: the app router's location as `<BridgeBootstrap>` was given it. The package's
 * own address store is shared between requests on a server, so it never holds the page there. Null in the browser,
 * where the store follows the router. Internal.
 */
export const ServerPageLocation = createContext<BridgeLocation | null>(null);

/**
 * The resolved settings in a server render, as `<BridgeBootstrap>` resolved them: the package's settings store is shared
 * between requests on a server, so it is never set there. Null in the browser, where the store holds them. Internal.
 */
export const ServerConfig = createContext<ResolvedConfig | null>(null);
