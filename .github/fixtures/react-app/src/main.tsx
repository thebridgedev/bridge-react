import '@nebulr-group/bridge-react/styles';
import { BridgeAuthRoutes, BridgeBootstrap, FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-react';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router';

// The fake Bridge the smoke test starts (fake-bridge.mjs). A real app reads import.meta.env.VITE_BRIDGE_ISSUER instead.
const ISSUER = `http://localhost:${import.meta.env.VITE_FAKE_BRIDGE_PORT ?? '4799'}/identity-access/apps/app-test`;

// The page says when it is ready, as in Bridge's own demo: the smoke test waits for html[data-ready], never for a time.
function ReadyMark() {
	const location = useLocation();
	useEffect(() => {
		document.documentElement.setAttribute('data-ready', location.pathname);
		return () => document.documentElement.removeAttribute('data-ready');
	}, [location.pathname]);
	return null;
}

function Home() {
	return (
		<>
			<h1 data-testid="home">Home</h1>
			<Link to="/account">Account</Link>
		</>
	);
}

function Account() {
	return (
		<>
			<h1 data-testid="account">
				Signed in as <ProfileName />
			</h1>
			<FeatureFlag flagKey="beta-reports">
				<p>Beta reports</p>
			</FeatureFlag>
			<SignOutButton />
		</>
	);
}

function App() {
	const location = useLocation();
	const navigate = useNavigate();
	return (
		<BridgeBootstrap issuer={ISSUER} rules={[{ match: '/', public: true }]} location={location} navigate={navigate}>
			<ReadyMark />
			<main>
				<Routes>
					<Route path="/" element={<Home />} />
					<Route path="/account" element={<Account />} />
					<Route path="/auth/*" element={<BridgeAuthRoutes />} />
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
