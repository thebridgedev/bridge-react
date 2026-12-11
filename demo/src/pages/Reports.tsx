// Gated by the route rule `{ match: '/reports', featureFlag: 'reports' }`: whoever sees this page, the flag's rule said so.
export function Reports() {
	return <h1 data-testid="reports">Reports</h1>;
}
