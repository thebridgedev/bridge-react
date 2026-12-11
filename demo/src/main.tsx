import '@nebulr-group/bridge-react/styles';
import './app.css';
import { BillingNotice, BridgeAuthRoutes, BridgeBillingRoutes, BridgeBootstrap, FeatureFlag, ProfileMenu, TeamPanel } from '@nebulr-group/bridge-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Home } from './pages/Home';
import { Reports } from './pages/Reports';
import { Tickets } from './pages/Tickets';

function Nav() {
	// The top right is the ready-made profile menu (TBP-1242): Sign in and Sign up signed out; signed in, the person's menu
	// with Profile, Security, Team, Subscription and Sign out on the package's own pages.
	return (
		<nav className="nav" data-testid="nav">
			<Link to="/" className="nav-brand">Bridge Demo</Link>
			<Link to="/tickets" className="nav-link">Tickets</Link>
			<FeatureFlag flagKey="reports">
				<Link to="/reports" className="nav-link" data-testid="nav-reports">Reports</Link>
			</FeatureFlag>
			<Link to="/settings/team" className="nav-link">Team</Link>
			<span className="nav-spacer"></span>
			<ProfileMenu data-testid="profile-menu" />
		</nav>
	);
}

function App() {
	return (
		<BridgeBootstrap
			// The issuer comes from VITE_BRIDGE_ISSUER, so the same build runs against a local Bridge or stage.
			issuer={import.meta.env.VITE_BRIDGE_ISSUER}
			rules={[
				{ match: '/', public: true },
				// A page only some people see: the flag's rule says who.
				{ match: '/reports', featureFlag: 'reports', redirectTo: '/' },
			]}
			// Bridge's own sign-in page turns this on to sign people in for the CLI.
			handoff={{ loopback: true, program: 'the Bridge CLI' }}
			storage={import.meta.env.VITE_DEMO_STORAGE === 'memory' ? 'memory' : 'local'}
			{...(import.meta.env.VITE_DEMO_HOSTED === 'true' ? { hosted: {} } : {})}
			location={useLocation()}
			navigate={useNavigate()}
		>
			<Nav />
			<BillingNotice />
			<main>
				<Routes>
					<Route path="/" element={<Home />} />
					<Route path="/tickets" element={<Tickets />} />
					<Route path="/reports" element={<Reports />} />
					<Route path="/settings/team" element={<TeamPanel />} />
					<Route path="/auth/*" element={<BridgeAuthRoutes />} />
					<Route path="/subscription/*" element={<BridgeBillingRoutes />} />
				</Routes>
			</main>
		</BridgeBootstrap>
	);
}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<BrowserRouter>
			<App />
		</BrowserRouter>
	</StrictMode>,
);
