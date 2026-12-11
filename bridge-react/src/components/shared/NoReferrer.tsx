/** The page that opens an email link tells the browser not to pass its address on to other sites. */
import { useEffect } from 'react';

export function NoReferrer() {
	useEffect(() => {
		const meta = document.createElement('meta');
		meta.name = 'referrer';
		meta.content = 'no-referrer';
		meta.setAttribute('data-bridge-no-referrer', '');
		document.head.appendChild(meta);
		return () => meta.remove();
	}, []);
	return null;
}
