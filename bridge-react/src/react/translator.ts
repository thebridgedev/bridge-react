/**
 * The translator for a component: the shared catalogue, the plugin's own keys, the app's `messages` and the
 * component's own, last wins. It changes when the app's settings do (a new language).
 */
import { useMemo } from 'react';
import { bridgeConfig } from '../core/client.js';
import type { BridgeMessages } from '../core/config.js';
import { translator, type BridgeTranslator } from '../core/i18n.js';
import { useStore } from './hooks.js';

export function useTranslator(messages?: BridgeMessages, locale?: string | null): BridgeTranslator {
	const config = useStore(bridgeConfig);
	return useMemo(() => translator(messages, locale), [config, messages, locale]);
}
