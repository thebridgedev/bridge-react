/**
 * The signed-in person's passkeys: each one's name, when it was added and last used, whether it syncs to their other
 * devices, and who keeps it (the provider's name and icon, such as iCloud Keychain); adding one from this device,
 * renaming one and removing one. The browser and the person's password manager are told which passkeys are still theirs
 * (the Signal API, where the browser has it), so a removed one is no longer offered. Adding or removing needs a recent
 * sign-in: the "confirm it is you" dialog asks for it, then the change goes on. The last way to sign in cannot be
 * removed.
 */
import { isBridgeError, type PasskeyInfo } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { withRecheck } from '../../core/recheck.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';
import { PasswordRemoval } from './PasswordRemoval.js';

export interface PasskeyManagerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onChange' | 'onError'> {
	/** Heading above the list. @default "Passkeys"; `null` for none */
	heading?: string | null;
	/** Called after a passkey was added or removed. */
	onChange?: (passkeys: readonly PasskeyInfo[]) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	/** The language to show in. @default the app's */
	locale?: string | null;
	/**
	 * The person's password row below the passkeys: whether they have one, and removing it where they may. @default true;
	 * false where the page has its own Password section (My profile, TBP-1141).
	 */
	showPassword?: boolean;
	[data: `data-${string}`]: unknown;
}

const date = (value: string | null) => (value === null ? '' : new Date(value).toLocaleDateString());

export function PasskeyManager({ heading = undefined, onChange, onError, messages, locale = undefined, showPassword = true, className, ...rest }: PasskeyManagerProps) {
	const t = useTranslator(messages, locale);
	const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null);
	const [supported, setSupported] = useState(false);
	const [name, setName] = useState('');
	const [busy, setBusyState] = useState(false);
	const busyRef = useRef(false);
	const setBusy = (next: boolean) => {
		busyRef.current = next;
		setBusyState(next);
	};
	const [failure, setFailure] = useState<string | null>(null);
	/** Why adding did not work, shown under the Add button with what to do (TBP-1075). */
	const [addFailure, setAddFailure] = useState<string | null>(null);
	/** This device has a passkey for the person already (Bridge refused another, `passkey_exists`): the button asks for another device. */
	const [deviceHasOne, setDeviceHasOne] = useState(false);
	/** The passkey being renamed, and the name typed. */
	const [renaming, setRenaming] = useState<string | null>(null);
	/** The person's password (TBP-862): whether they have one and may remove it, and the removal asked to be confirmed. */
	const [password, setPassword] = useState<{ set: boolean; removable: boolean; why?: string } | null>(null);
	const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
	const [newName, setNewName] = useState('');

	/** The message for a refusal, or null when there is none to show. */
	function failed(error: unknown): string {
		if (isBridgeError(error, 'cancelled')) return t('passkey.cancelled');
		if (isBridgeError(error, 'reauthenticate')) return t('passkey.reauthenticate');
		if (isBridgeError(error, 'conflict') && error.code === 'last_sign_in_method') return t('passkey.lastMethod');
		if (isBridgeError(error, 'conflict') && error.code === 'passkey_exists') return t('passkey.exists');
		return errorMessage(error, t);
	}

	function fail(error: unknown) {
		setFailure(failed(error));
		onError?.(error);
	}

	async function load(): Promise<PasskeyInfo[]> {
		const listed = await getBridge().passkeys.list();
		setPasskeys(listed);
		// An older server has no answer about the password: no row then.
		setPassword(
			await getBridge()
				.passkeys.passwordState()
				.catch(() => null),
		);
		return listed;
	}

	async function passwordRemoved() {
		setPasswordNotice(t('password.removed'));
		await load().catch(fail);
	}

	useMountOnce(async () => {
		setSupported(await getBridge().passkeys.supported());
		await load().catch(fail);
	});

	async function add() {
		if (busyRef.current) return;
		setBusy(true);
		setFailure(null);
		setAddFailure(null);
		try {
			const named = name.trim() || undefined;
			await withRecheck(() => getBridge().passkeys.add(named));
			setName('');
			onChange?.(await load());
		} catch (error) {
			// TBP-1075: the refusal is right (one passkey per device), and says what to do instead, next to the button.
			if (isBridgeError(error, 'conflict') && error.code === 'passkey_exists') {
				setDeviceHasOne(true);
				setAddFailure(t('passkey.addAnotherHint'));
				onError?.(error);
			} else {
				setAddFailure(failed(error));
				onError?.(error);
			}
		} finally {
			setBusy(false);
		}
	}

	// TBP-1085: an empty name is said under the field (never a greyed-out button).
	const renameChecks = useFieldChecks();
	const renameProblem = renameChecks.of('name', newName);

	async function rename(id: string, form: HTMLFormElement | null = null) {
		if (busyRef.current) return;
		if (!renameChecks.check(form, { name: newName.trim() === '' ? t('form.passkeyNameMissing') : undefined }, { name: newName })) return;
		setBusy(true);
		setFailure(null);
		try {
			await getBridge().passkeys.rename(id, newName.trim());
			setRenaming(null);
			onChange?.(await load());
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	async function remove(id: string) {
		if (busyRef.current) return;
		setBusy(true);
		setFailure(null);
		try {
			await withRecheck(() => getBridge().passkeys.remove(id));
			onChange?.(await load());
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className={`bridge-passkeys ${className ?? ''}`} data-bridge-passkeys="" {...rest}>
			{heading !== null ? <h3>{heading ?? t('passkey.manageHeading')}</h3> : null}
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{passkeys !== null && passkeys.some((each) => !each.usable) ? (
				<Alert variant="info">
					<span data-bridge-passkeys-unusable="">{t('passkey.unusableNotice')}</span>
				</Alert>
			) : null}
			{passkeys === null ? (
				<Spinner size={16} />
			) : passkeys.length === 0 ? (
				<p data-bridge-passkeys-empty="">{t('passkey.empty')}</p>
			) : (
				<ul className="bridge-passkey-list">
					{passkeys.map((passkey) => (
						<li key={passkey.id} data-bridge-passkey={passkey.id} data-unusable={passkey.usable ? undefined : 'true'}>
							{passkey.authenticator?.icon ? <img className="bridge-passkey-icon" src={passkey.authenticator.icon} alt="" width="24" height="24" data-bridge-passkey-icon="" /> : null}
							<div>
								{renaming === passkey.id ? (
									<>
										<form
											noValidate
											onSubmit={(event) => {
												event.preventDefault();
												void rename(passkey.id, event.currentTarget);
											}}
											data-bridge-passkey-rename-form=""
										>
											<input type="text" name="name" maxLength={64} aria-label={t('passkey.rename')} value={newName} onChange={(event) => setNewName(event.currentTarget.value)} disabled={busy} aria-invalid={renameProblem ? 'true' : undefined} aria-describedby={renameProblem ? 'bridge-passkey-rename-problem' : undefined} />
											<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-passkey-rename-save="" disabled={busy}>
												{busy ? <Spinner size={16} /> : null} {t('passkey.save')}
											</button>
										</form>
										<FieldError id="bridge-passkey-rename-problem" field="name" message={renameProblem} />
									</>
								) : (
									<strong>{passkey.name}</strong>
								)}
								{passkey.authenticator && passkey.authenticator.name !== passkey.name ? (
									<div className="bridge-passkey-meta" data-bridge-passkey-authenticator="">{passkey.authenticator.name}</div>
								) : null}
								{!passkey.usable ? (
									<div className="bridge-passkey-meta" data-bridge-passkey-unusable="">{t('passkey.unusable')}</div>
								) : null}
								<div className="bridge-passkey-meta">
									{t('passkey.added', { date: date(passkey.createdAt) })}
									{passkey.lastUsedAt ? ` · ${t('passkey.lastUsed', { date: date(passkey.lastUsedAt) })}` : null}
									{passkey.deviceType === 'multiDevice' ? ` · ${t('passkey.synced')}` : null}
								</div>
							</div>
							{renaming !== passkey.id ? (
								<button
									type="button"
									className="bridge-btn bridge-btn-secondary"
									data-bridge-passkey-rename=""
									onClick={() => {
										setRenaming(passkey.id);
										setNewName(passkey.name);
									}}
									disabled={busy}
								>
									{t('passkey.rename')}
								</button>
							) : null}
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-passkey-remove="" onClick={() => void remove(passkey.id)} disabled={busy}>
								{t('passkey.remove')}
							</button>
						</li>
					))}
				</ul>
			)}
			{supported ? (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						void add();
					}}
					className="bridge-passkey-add"
					data-bridge-passkey-add-form=""
				>
					<label htmlFor="bridge-passkey-name">{t('passkey.nameLabel')}</label>
					<input id="bridge-passkey-name" type="text" maxLength={64} placeholder={t('passkey.namePlaceholder')} value={name} onChange={(event) => setName(event.currentTarget.value)} disabled={busy} data-bridge-passkey-name="" />
					<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-passkey-add="" data-another={deviceHasOne ? 'true' : undefined} disabled={busy}>
						{busy ? <Spinner size={16} /> : null} {deviceHasOne ? t('passkey.addAnother') : t('passkey.add')}
					</button>
					{addFailure ? (
						<Alert variant={deviceHasOne ? 'info' : 'error'} data-bridge-passkey-add-error="">
							{addFailure}
						</Alert>
					) : null}
				</form>
			) : (
				<p>{t('passkey.unsupported')}</p>
			)}
			{showPassword && password !== null ? (
				<div className="bridge-password-row" data-bridge-password-row={password.set ? 'set' : 'none'}>
					<h4>{t('password.rowHeading')}</h4>
					{passwordNotice ? <Alert variant="success">{passwordNotice}</Alert> : null}
					{!password.set ? (
						!passwordNotice ? <p>{t('password.none')}</p> : null
					) : (
						<PasswordRemoval password={password} messages={messages} locale={locale} onError={onError} onRemoved={() => void passwordRemoved()} />
					)}
				</div>
			) : null}
		</div>
	);
}
