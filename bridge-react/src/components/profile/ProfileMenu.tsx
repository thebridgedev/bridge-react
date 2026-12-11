/**
 * The menu at the top right of an app (TBP-1242).
 *
 * Signed out: Sign in and Sign up. Signed in: the person's initials and name; a click opens their name and email, the
 * workspace switch (only with two or more workspaces, the list opening in the menu), Profile, Security, Team,
 * Subscription, your own rows (`items`) and Sign out. Team shows only to people who may manage the team (the
 * `bridge-team-manage` flag, `teamFlag` to name another), Subscription only to people who may manage billing
 * (`bridge-billing-manage`, `subscriptionFlag`). Every gate is a flag; the menu never reads a role or the plan.
 *
 * Each row opens the package's own page (`<BridgeAuthRoutes>`: `/auth/profile`, `/auth/security`, `/auth/team`;
 * `<BridgeBillingRoutes>`: `/subscription`) unless you give its address: `profileHref`, `securityHref`, `teamHref`,
 * `subscriptionHref`, `signInHref`, `signUpHref`. `null` or `false` leaves that row out.
 *
 * Sign out is `<SignOutButton>`: `redirectTo`, `silent` and `onSignOut` are passed to it.
 *
 * On a phone-sized screen (below 480px) the trigger is the initials only and the menu a sheet from the bottom;
 * `sheet={true}` or `sheet={false}` decides it yourself. Keyboard: Enter, Space or the arrows open it, the arrows, Home
 * and End move, Escape closes and puts focus back on the trigger, Tab leaves.
 *
 * Your own rows: give them `role="menuitem"` and `data-bridge-profile-menu-item`, so they look and move like the others:
 *
 * ```tsx
 * <ProfileMenu items={<a href="/settings/notifications" role="menuitem" data-bridge-profile-menu-item="">Notifications</a>} />
 * ```
 */
import { useEffect, useId, useRef, useState, type FocusEvent, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { bridgeClient, peekConfig } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { displayName, initials, menuRows, moveFocus, openingFocus, signedOutLinks, type MenuHref } from '../../core/profile-menu.js';
import { flags, workspaces as myWorkspaces } from '../../core/stores.js';
import { useMe, useSession, useStore, useUser, useWorkspace } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { SignOutButton } from '../auth/SignOutButton.js';
import { WorkspaceChooser } from '../auth/WorkspaceChooser.js';

export interface ProfileMenuProps extends HTMLAttributes<HTMLDivElement> {
	/** Signed out: the sign-in link. @default the package's sign-in page; `null` or `false` leaves it out */
	signInHref?: MenuHref;
	/** Signed out: the sign-up button. @default the package's sign-up page; `null` or `false` leaves it out */
	signUpHref?: MenuHref;
	/** @default the package's profile page (`/auth/profile`); `null` or `false` leaves the row out */
	profileHref?: MenuHref;
	/** @default the package's security page (`/auth/security`); `null` or `false` leaves the row out */
	securityHref?: MenuHref;
	/** @default the package's team page (`/auth/team`); `null` or `false` leaves the row out */
	teamHref?: MenuHref;
	/** @default the package's subscription page (`/subscription`); `null` or `false` leaves the row out */
	subscriptionHref?: MenuHref;
	/** The flag that shows Team. @default the app's team flag (`bridge-team-manage`) */
	teamFlag?: string;
	/** The flag that shows Subscription. @default the app's billing flag (`bridge-billing-manage`) */
	subscriptionFlag?: string;
	/** The workspace switch, shown only with two or more workspaces. `false` leaves it out. */
	workspaces?: boolean;
	/** Passed to `<SignOutButton>`. */
	redirectTo?: string;
	/** Passed to `<SignOutButton>`. */
	silent?: boolean;
	/** Passed to `<SignOutButton>`. */
	onSignOut?: () => void;
	/** `'auto'`: a sheet from the bottom below 480px. */
	sheet?: 'auto' | boolean;
	/** Whether the menu is open; give it with `onOpenChange` to open or close it from your code (Svelte's `bind:open`). */
	open?: boolean;
	/** Called when the menu opens or closes. */
	onOpenChange?: (open: boolean) => void;
	/** Your own rows, between the built-in rows and Sign out. */
	items?: ReactNode;
	/** Replaces the name and email at the top of the menu. */
	header?: ReactNode;
	messages?: BridgeMessages;
}

export function ProfileMenu({
	signInHref = undefined,
	signUpHref = undefined,
	profileHref = undefined,
	securityHref = undefined,
	teamHref = undefined,
	subscriptionHref = undefined,
	teamFlag = undefined,
	subscriptionFlag = undefined,
	workspaces = true,
	redirectTo = undefined,
	silent = false,
	onSignOut = undefined,
	sheet = 'auto',
	open: openGiven = false,
	onOpenChange,
	items,
	header,
	messages,
	...rest
}: ProfileMenuProps) {
	const id = `bridge-profile-menu-${useId().replace(/:/g, '')}`;
	const t = useTranslator(messages);
	const config = peekConfig();
	const authBase = config?.authBase ?? '/auth';
	const billingBase = config?.billingBase ?? '/subscription';

	const session = useSession();
	const mine = useMe();
	const signedInUser = useUser();
	const here = useWorkspace();
	const client = useStore(bridgeClient);
	// Read with the flags store, so a flag that changes (Live updates) shows or hides its row at once.
	useStore(flags);
	const listed = useStore(myWorkspaces);

	const person = mine.value ?? signedInUser ?? null;
	const name = displayName(person);
	const letters = initials(person);
	const email = mine.value?.email ?? signedInUser?.email ?? '';

	const flagOn = (key: string): boolean => client !== null && client.flags.enabled(key);
	const mayManageTeam = flagOn(teamFlag ?? config?.flagKeys.teamManage ?? 'bridge-team-manage');
	const mayManageBilling = flagOn(subscriptionFlag ?? config?.flagKeys.billingManage ?? 'bridge-billing-manage');
	const rows = menuRows({ authBase, billingBase, profileHref, securityHref, teamHref, subscriptionHref, mayManageTeam, mayManageBilling });
	const links = signedOutLinks(authBase, signInHref, signUpHref);

	const myList = listed.value ?? [];
	const showWorkspaces = workspaces !== false && myList.length >= 2;
	const currentName = here?.name ?? '';

	const [open, setOpenState] = useState(openGiven);
	useEffect(() => setOpenState(openGiven), [openGiven]);
	const [switching, setSwitching] = useState(false);
	const [narrow, setNarrow] = useState(false);
	/** Where focus goes once the list has rendered. */
	const [focusAfter, setFocusAfter] = useState<{ to: 'first' | 'last' | 'list' | 'workspace' } | null>(null);

	function setOpen(next: boolean) {
		setOpenState(next);
		onOpenChange?.(next);
	}

	useEffect(() => {
		const query = window.matchMedia('(max-width: 480px)');
		setNarrow(query.matches);
		const changed = () => setNarrow(query.matches);
		query.addEventListener('change', changed);
		return () => query.removeEventListener('change', changed);
	}, []);
	const asSheet = sheet === true || (sheet === 'auto' && narrow);

	const root = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);

	const focusable = (): HTMLElement[] => (list.current ? Array.from(list.current.querySelectorAll<HTMLElement>('[role="menuitem"], [data-bridge-workspace-item]:not(:disabled)')) : []);

	useEffect(() => {
		if (focusAfter === null || !open) return;
		const all = focusable();
		if (focusAfter.to === 'first') all[0]?.focus();
		else if (focusAfter.to === 'last') all[all.length - 1]?.focus();
		else if (focusAfter.to === 'workspace') all.find((item) => item.matches('[data-bridge-workspace-item]'))?.focus();
		else list.current?.focus();
		setFocusAfter(null);
	});

	function show(focus: 'first' | 'last' | null) {
		setOpen(true);
		setFocusAfter({ to: focus ?? 'list' });
	}

	function close(returnFocus: boolean) {
		setOpen(false);
		setSwitching(false);
		if (returnFocus) trigger.current?.focus();
	}

	function onTriggerClick(event: MouseEvent<HTMLButtonElement>) {
		if (open) return close(false);
		// A click from Enter or Space (detail 0) puts focus on the first row, as a menu button does.
		show(event.detail === 0 ? 'first' : null);
	}

	function onTriggerKeydown(event: KeyboardEvent<HTMLButtonElement>) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		show(openingFocus(event.key));
	}

	function onListKeydown(event: KeyboardEvent<HTMLDivElement>) {
		if (event.key === 'Escape') {
			event.preventDefault();
			return close(true);
		}
		if (event.key === 'Tab') return close(false);
		const all = focusable();
		const next = moveFocus(event.key, all.indexOf(document.activeElement as HTMLElement), all.length);
		if (next === null) return;
		event.preventDefault();
		all[next]?.focus();
	}

	function onListClick(event: MouseEvent<HTMLDivElement>) {
		const link = (event.target as HTMLElement).closest('a[role="menuitem"]');
		if (link) close(false);
	}

	function onFocusIn(event: FocusEvent<HTMLDivElement>) {
		for (const item of focusable()) item.dataset.highlighted = String(item === event.target);
	}

	function openSwitch() {
		setSwitching(true);
		setFocusAfter({ to: 'workspace' });
	}

	// A click outside closes it.
	useEffect(() => {
		if (!open) return;
		const outside = (event: PointerEvent) => {
			if (root.current && !root.current.contains(event.target as Node)) close(false);
		};
		document.addEventListener('pointerdown', outside, true);
		return () => document.removeEventListener('pointerdown', outside, true);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	if (session.status === 'signed-in') {
		return (
			<div ref={root} data-bridge-profile-menu="" data-open={open} data-compact={narrow} data-sheet={asSheet && open} {...rest}>
				<button ref={trigger} type="button" data-bridge-profile-menu-trigger="" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={t('profileMenu.open', { name })} onClick={onTriggerClick} onKeyDown={onTriggerKeydown}>
					<span data-bridge-profile-avatar="" aria-hidden="true">
						{letters}
					</span>
					<span data-bridge-profile-name="">{name}</span>
					<svg data-bridge-profile-menu-chevron="" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
						<path d="M4 6l4 4 4-4" />
					</svg>
				</button>

				{open ? (
					<>
						{asSheet ? <div data-bridge-profile-menu-backdrop="" aria-hidden="true" onClick={() => close(true)}></div> : null}
						<div ref={list} id={id} role="menu" tabIndex={-1} aria-label={name} data-bridge-profile-menu-list="" onKeyDown={onListKeydown} onClick={onListClick} onFocus={onFocusIn}>
							<div data-bridge-profile-menu-grip="" aria-hidden="true"></div>
							{header !== undefined && header !== null ? (
								header
							) : (
								<div data-bridge-profile-menu-header="">
									<span data-bridge-profile-avatar="" aria-hidden="true">
										{letters}
									</span>
									<span data-bridge-profile-menu-who="">
										<strong>{name}</strong>
										{email && email !== name ? <span>{email}</span> : null}
									</span>
								</div>
							)}
							<hr data-bridge-profile-menu-separator="" />

							{showWorkspaces ? (
								<>
									{switching ? (
										<>
											<div data-bridge-profile-menu-label="">{t('profileMenu.switchWorkspace')}</div>
											<WorkspaceChooser messages={messages} onSwitch={() => close(true)} />
										</>
									) : (
										<button type="button" role="menuitem" tabIndex={-1} data-bridge-profile-menu-item="" data-bridge-profile-menu-workspace="" aria-haspopup="true" onClick={openSwitch}>
											<span data-bridge-workspace-avatar="" aria-hidden="true">
												{(currentName || '?').trim().charAt(0).toUpperCase()}
											</span>
											<span>{currentName}</span>
											<span data-bridge-profile-menu-hint="">{t('profileMenu.switch')} ›</span>
										</button>
									)}
									<hr data-bridge-profile-menu-separator="" />
								</>
							) : null}

							{rows.map((row) => (
								<a key={row.key} role="menuitem" tabIndex={-1} href={row.href} data-bridge-profile-menu-item="" data-bridge-profile-menu-row={row.key}>
									{t(`profileMenu.${row.key}` as 'profileMenu.profile')}
								</a>
							))}
							{items}

							<hr data-bridge-profile-menu-separator="" />
							<SignOutButton role="menuitem" tabIndex={-1} data-bridge-profile-menu-item="" redirectTo={redirectTo} silent={silent} onSignOut={onSignOut} messages={messages} />
						</div>
					</>
				) : null}
			</div>
		);
	}
	if (session.status === 'signed-out' && (links.signIn !== null || links.signUp !== null)) {
		return (
			<div data-bridge-profile-menu="" data-signed-out="true" {...rest}>
				{links.signIn !== null ? (
					<a href={links.signIn} data-bridge-profile-menu-sign-in="">
						{t('profileMenu.signIn')}
					</a>
				) : null}
				{links.signUp !== null ? (
					<a href={links.signUp} className="bridge-btn-primary" data-bridge-profile-menu-sign-up="">
						{t('profileMenu.signUp')}
					</a>
				) : null}
			</div>
		);
	}
	return null;
}
