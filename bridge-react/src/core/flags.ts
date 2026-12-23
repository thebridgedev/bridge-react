/**
 * Reading flags in your own code. Every gate is a flag, and its rule says
 * why (a privilege, a plan feature or a rollout). A flag Bridge gave no result
 * for gives the fallback you pass, so gates fail closed.
 */
import type { FlagReason } from '@nebulr-group/bridge-auth-core';
import { derived, get, type Readable } from './store.js';
import { goto } from './router.js';
import { bridgeClient, getBridge, getConfig } from './client.js';
import { flags } from './stores.js';

/** A flag's value as a store; in a component, `useFlag(key)`. */
export function flag<T = boolean>(key: string, fallback?: T): Readable<T> {
	const otherwise = (fallback ?? false) as T;
	return derived([bridgeClient, flags], ([client]) => (client === null ? otherwise : client.flags.get<T>(key, otherwise)));
}

/** Why a flag has its value, as a store. */
export function flagReason(key: string): Readable<FlagReason | null> {
	return derived([bridgeClient, flags], ([client]) => (client === null ? null : client.flags.reason(key)));
}

/**
 * Waits for flag results and answers whether the flag is on. When it is off and `redirectTo` is given, the person is
 * sent there. A route decision, like a rule's `featureFlag`: it reads `flags.forRoutes()` (the app's hints alone), so
 * a page's own `setHints` never changes it. To show or hide something by what the page knows, read `useFlag(key)`
 * (the page's results, `setHints` included).
 *
 * ```ts
 * if (!(await requireFlag('reports', { redirectTo: '/' }))) return;
 * ```
 */
export async function requireFlag(key: string, options: { redirectTo?: string } = {}): Promise<boolean> {
	const client = getBridge();
	await client.ready.catch(() => undefined);
	if (get(client.flags.status) !== 'ready') await client.flags.load().catch(() => undefined);
	// A route decision: the app's hints alone, never the page's own (`setHints`).
	if (client.flags.forRoutes().enabled(key)) return true;
	if (options.redirectTo !== undefined) await goto(options.redirectTo, { replaceState: true });
	return false;
}

/** Whether the person may manage billing: the `billingManage` flag. */
export function canManageBilling(): Readable<boolean> {
	return derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.billingManage));
}

/** Whether the person may read the workspace's activity (its audit log): the `auditRead` flag. */
export function canReadActivity(): Readable<boolean> {
	return derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.auditRead));
}

/** Whether the person may manage the team: the `teamManage` flag. */
export function canManageTeam(): Readable<boolean> {
	return derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.teamManage));
}
