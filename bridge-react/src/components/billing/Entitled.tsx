/**
 * `<Entitled to="analytics">`: the children render when the plan has the feature, `fallback` when it does not.
 *
 * ```tsx
 * <Entitled to="analytics" fallback={<a href="/subscription">Upgrade for analytics</a>}>
 *   <AnalyticsPanel />
 * </Entitled>
 * ```
 *
 * Until Bridge has answered (`entitlements.ready`) it renders neither, only the optional `loading`, so a cold start
 * never flashes the upgrade prompt at a paying workspace, nor the paid feature at a free one.
 *
 * It reads the flag `bridge:billing.entitlement.<to>`, as `entitlements.can('analytics')` does. To show something for
 * a flag in general, with its reason, use `<FeatureFlag flagKey>`.
 */
import type { ReactNode } from 'react';
import { entitlements } from '../../core/entitlements.js';
import { useStore } from '../../react/hooks.js';

export interface EntitledProps {
	/** The plan feature's key, such as `analytics`. */
	to: string;
	/** Rendered when the plan has `to`. */
	children: ReactNode;
	/** Rendered when Bridge has answered and the plan does not have `to`. */
	fallback?: ReactNode;
	/** Rendered until Bridge has answered. Nothing by default. */
	loading?: ReactNode;
}

export function Entitled({ to, children, fallback, loading }: EntitledProps) {
	const state = useStore(entitlements);
	if (!state.ready) return <>{loading ?? null}</>;
	if (state.can(to)) return <>{children}</>;
	return <>{fallback ?? null}</>;
}
