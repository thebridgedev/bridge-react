/** The signed-in person's name, or their email while it has none. */
import type { HTMLAttributes } from 'react';
import { useMe, useUser } from '../../react/hooks.js';

export type ProfileNameProps = HTMLAttributes<HTMLSpanElement>;

export function ProfileName(props: ProfileNameProps) {
	const me = useMe();
	const user = useUser();
	const profile = me.value;
	const full = [profile?.firstName, profile?.lastName].filter((part) => part && part.trim() !== '').join(' ');
	const name = full !== '' ? full : (profile?.email ?? user?.email ?? '');
	if (!name) return null;
	return (
		<span data-bridge-profile-name="" {...props}>
			{name}
		</span>
	);
}
