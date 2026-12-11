import { ProfileName, useSession } from '@nebulr-group/bridge-react';
import { Link } from 'react-router';

export function Home() {
	const session = useSession();
	return (
		<>
			<h1>Bridge Demo</h1>
			{session.status === 'signed-in' ? (
				<p data-testid="home-signed-in">
					Signed in as <ProfileName />.
				</p>
			) : (
				<p>
					<Link to="/auth/sign-in">Sign in</Link> or <Link to="/auth/sign-up">sign up</Link>.
				</p>
			)}
		</>
	);
}
