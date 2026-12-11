/** For core/billing-ui.test.tsx: `<Entitled>` with children, a fallback and a loading view (bridge-svelte's EntitledFixture.test.svelte). */
import { Entitled } from '../components/billing/Entitled.js';

export function EntitledFixture({ to }: { to: string }) {
	return (
		<Entitled to={to} fallback={<p id="no">no</p>} loading={<p id="wait">wait</p>}>
			<p id="yes">yes</p>
		</Entitled>
	);
}
