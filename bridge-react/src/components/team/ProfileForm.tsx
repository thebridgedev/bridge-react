/** The signed-in person's own profile: name and phone number. */
import type { Me } from '@nebulr-group/bridge-auth-core';
import { useEffect, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage } from '../../core/i18n.js';
import { signalNewName } from '../../core/name-signal.js';
import { me } from '../../core/stores.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMe } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { PhoneInput } from '../shared/PhoneInput.js';
import { Spinner } from '../shared/Spinner.js';

type Profile = Pick<Me, 'email' | 'firstName' | 'lastName' | 'phoneNumber'>;

export interface ProfileFormProps extends HTMLAttributes<HTMLDivElement> {
	onError?: (error: unknown) => void;
}

export function ProfileForm({ onError, ...rest }: ProfileFormProps) {
	const t = useTranslator();
	const mine = useMe();

	const [base, setBase] = useState<Profile | null>(null);
	const [firstName, setFirstName] = useState('');
	const [lastName, setLastName] = useState('');
	const [phoneNumber, setPhoneNumber] = useState('');
	const [phoneInvalid, setPhoneInvalid] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);

	const changed: { firstName?: string; lastName?: string; phoneNumber?: string } = {};
	if (base !== null) {
		if (firstName.trim() !== (base.firstName ?? '')) changed.firstName = firstName.trim();
		if (lastName.trim() !== (base.lastName ?? '')) changed.lastName = lastName.trim();
		if (phoneNumber.trim() !== (base.phoneNumber ?? '')) changed.phoneNumber = phoneNumber.trim();
	}
	const dirty = Object.keys(changed).length > 0;

	function adopt(value: Profile) {
		setBase(value);
		setFirstName(value.firstName ?? '');
		setLastName(value.lastName ?? '');
		setPhoneNumber(value.phoneNumber ?? '');
	}

	// Fresh values from Bridge fill the form, unless the person is mid-edit.
	useEffect(() => {
		const value = mine.value;
		if (value !== null && !dirty) adopt(value);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [mine.value]);

	// TBP-1085: a phone number that cannot exist is said under its field; Enter shows the same pressed and busy state as a click.
	const checks = useFieldChecks();
	const phoneProblem = checks.of('phone', phoneNumber);

	async function save(form: HTMLFormElement | null = null) {
		if (!dirty || saving) return;
		// A number that cannot exist for the chosen country is caught here, before anything is saved.
		if (!checks.check(form, { phone: phoneInvalid ? t('phone.invalid') : undefined }, { phone: phoneNumber })) return;
		setSaving(true);
		setError(null);
		setSuccess(null);
		try {
			const nameChanged = changed.firstName !== undefined || changed.lastName !== undefined;
			const saved = await getBridge().me.update(changed);
			adopt(saved);
			setSuccess(t('team.profile.saved'));
			// Their passkeys show the new name in the password manager too.
			void signalNewName(getBridge(), saved, nameChanged);
			await me.refresh();
		} catch (err) {
			setError(errorMessage(err, t));
			onError?.(err);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div data-bridge-team-profile="" {...rest}>
			<h3 className="bridge-team-section-title">{t('team.profile.heading')}</h3>

			{base === null ? (
				mine.error ? (
					<div className="bridge-team-alert">
						<Alert variant="error">{errorMessage(mine.error, t)}</Alert>
					</div>
				) : (
					<div className="bridge-team-loading">
						<Spinner size={32} />
						<span>{t('team.profile.loading')}</span>
					</div>
				)
			) : (
				<>
					{error ? (
						<div className="bridge-team-alert">
							<Alert variant="error">{error}</Alert>
						</div>
					) : null}
					{success ? (
						<div className="bridge-team-alert">
							<Alert variant="success">{success}</Alert>
						</div>
					) : null}

					<form
						className="bridge-team-form"
						noValidate
						onSubmit={(e) => {
							e.preventDefault();
							void save(e.currentTarget);
						}}
					>
						<div className="bridge-team-form-group">
							<label htmlFor="bridge-profile-email">{t('team.email')}</label>
							<input id="bridge-profile-email" type="email" value={base.email} disabled readOnly />
						</div>

						<div className="bridge-team-form-row">
							<div className="bridge-team-form-group">
								<label htmlFor="bridge-profile-first-name">{t('team.profile.firstName')}</label>
								<input id="bridge-profile-first-name" type="text" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.currentTarget.value)} disabled={saving} />
							</div>

							<div className="bridge-team-form-group">
								<label htmlFor="bridge-profile-last-name">{t('team.profile.lastName')}</label>
								<input id="bridge-profile-last-name" type="text" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.currentTarget.value)} disabled={saving} />
							</div>
						</div>

						<div className="bridge-team-form-group">
							<label htmlFor="bridge-profile-phone">{t('team.profile.phone')}</label>
							<PhoneInput
								id="bridge-profile-phone"
								name="phone"
								value={phoneNumber}
								invalid={phoneInvalid}
								onValueChange={(value, invalid) => {
									setPhoneNumber(value);
									setPhoneInvalid(invalid);
								}}
								disabled={saving}
								problem={phoneProblem}
							/>
						</div>

						<div className="bridge-team-form-actions">
							<button type="submit" className="bridge-btn bridge-btn-primary" disabled={saving || !dirty}>
								{saving ? (
									<>
										<Spinner size={16} /> {t('team.profile.saving')}
									</>
								) : (
									t('team.saveChanges')
								)}
							</button>
						</div>
					</form>
				</>
			)}
		</div>
	);
}
