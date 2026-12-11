/** For core/billing-ui.test.tsx: `<QuotaGate>` with the default limit line, or the app's own (bridge-svelte's QuotaGateFixture.test.svelte). */
import { QuotaGate } from '../components/billing/QuotaGate.js';

export function QuotaGateFixture({ metric, custom = false }: { metric: string; custom?: boolean }) {
	if (custom) {
		return (
			<QuotaGate
				metric={metric}
				atLimit={(quota) => (
					<em id="mine">
						{quota.used} of {quota.limit} used
					</em>
				)}
			>
				<button id="go">Go</button>
			</QuotaGate>
		);
	}
	return (
		<QuotaGate metric={metric}>
			<button id="go">Go</button>
		</QuotaGate>
	);
}
