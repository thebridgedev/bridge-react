import { createContext } from 'react';
import type { BridgeLocation } from '../core/router.js';

/**
 * The page's address in a server render: the app router's location as `<BridgeBootstrap>` was given it. The package's
 * own address store is shared between requests on a server, so it never holds the page there. Null in the browser,
 * where the store follows the router. Internal.
 */
export const ServerPageLocation = createContext<BridgeLocation | null>(null);
