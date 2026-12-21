// The README's src/main.tsx, over the starter's (which keeps its own index.css): React Router, <BridgeBootstrap> with
// the issuer from VITE_BRIDGE_ISSUER in .env, the router's location and navigate, one public page; everything else
// needs a sign-in. /auth/* is <BridgeAuthRoutes>. The smoke test's own pieces: /account and ReadyMark.
import '@nebulr-group/bridge-react/styles';
import { BridgeAuthRoutes, BridgeBootstrap, FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-react';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import './index.css';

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
	return (
		<BridgeBootstrap
			issuer={import.meta.env.VITE_BRIDGE_ISSUER}
			rules={[{ match: '/', public: true }]}
			location={useLocation()}
			navigate={useNavigate()}
		>
			<ReadyMark />
			<main>
				<Routes>
					<Route path="/" element={<Home />} />
					<Route path="/auth/*" element={<BridgeAuthRoutes />} />
					<Route path="/account" element={<Account />} />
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
