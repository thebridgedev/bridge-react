/**
 * My profile: a ready-made page where a signed-in person sees and changes their own details and security.
 *
 * ```tsx
 * <MyProfile />
 * ```
 *
 * Details: their names (unless the app collects none: `names={false}`), the app's own fields that Bridge sends with the
 * profile (editable where the app lets the person change them, read-only otherwise; a value Bridge refuses shows
 * Bridge's reason under its own field), and their own language, one of the 12 screen languages. A saved change shows at
 * once: the page switches to the chosen language, and `<ProfileName>` and every `me` reader see the new values.
 *
 * Email: the address they sign in with and "Change email" (`<EmailSettings>`), or "Managed by Google" for an address a
 * provider manages.
 *
 * Security settings: two-step verification and changing the password (the ready-made `<SecuritySettings>`), the emailed
 * password link and passkeys; `securityExtra` adds more below them.
 *
 * Connected tools: the AI assistants and command-line tools signed in to their account, each with Disconnect (the
 * ready-made `<ConnectedTools>`).
 *
 * Remove my user (TBP-1148): the person removes their own user from the workspace they are signed in to, and only that
 * one; their other workspaces stay. The workspace's only Owner is refused.
 */
import { fieldProblems, type Me, type UserLanguage } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { decimalOnly, focusFirstProblem, looksLikeEmail, showPressed, wholeNumberOnly } from '../../core/form-check.js';
import { errorMessage, setUserLocale } from '../../core/i18n.js';
import { detailsChange, formOf, isProfileLanguage, PROFILE_LANGUAGES, saveDetails, shownFields, type DetailsForm } from '../../core/profile.js';
import { me } from '../../core/stores.js';
import { useMe, useWorkspace } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { ConnectedTools } from '../auth/ConnectedTools.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { EmailSettings } from './EmailSettings.js';
import { LeaveWorkspace } from './LeaveWorkspace.js';
import { ProfileSecuritySettings } from './SecuritySettings.js';

export interface MyProfileProps extends HTMLAttributes<HTMLDivElement> {
	/** The page's heading. @default "My profile"; `null` for none */
	heading?: string | null;
	/** Whether the app collects names: false shows no name fields. @default true */
	names?: boolean;
	/** Whether the profile shows the phone number. @default false */
	phone?: boolean;
	/** Whether to show the Security settings. @default true */
	showSecurity?: boolean;
	/** More security settings, below the password and passkeys. */
	securityExtra?: ReactNode;
	/** Called after the details were saved. */
	onSave?: (profile: Omit<Me, 'workspaces'>) => void;
	/** Called when the person chose another language and it was saved: switch the app's own language too, if it has one. */
	onLanguageChange?: (language: UserLanguage | null) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
}

/** The built-in phone number's key among the problems, apart from any own field's label. */
const PHONE_KEY = '\u0000phoneNumber';

/** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
const labelOf = (field: { label: string; userLabel?: string }): string => {
	const label = (field.userLabel || field.label).trim();
	return label.charAt(0).toLocaleUpperCase() + label.slice(1);
};

const EMPTY_FORM: DetailsForm = { firstName: '', lastName: '', phoneNumber: '', language: '', fields: {} };

export function MyProfile({ heading = undefined, names = true, phone = false, showSecurity = true, securityExtra, onSave, onLanguageChange, onError, messages, className, ...rest }: MyProfileProps) {
	const mine = useMe();
	const current = useWorkspace();

	// What is loaded already fills the form before the first paint.
	const [initial] = useState(() => (mine.value !== null ? { base: mine.value, form: formOf(mine.value), language: isProfileLanguage(mine.value.language) ? mine.value.language : null } : null));
	// The person's own language, once saved: this page shows in it at once.
	const [language, setLanguage] = useState<string | null>(initial?.language ?? null);
	const t = useTranslator(messages, language);

	const [base, setBase] = useState<Me | null>(initial?.base ?? null);
	const [form, setForm] = useState<DetailsForm>(initial?.form ?? EMPTY_FORM);
	const [saving, setSaving] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	// Why Bridge refused each of the app's fields, by label, from the last save; a field's goes when it is edited.
	const [problems, setProblems] = useState<Record<string, string>>({});
	const formElement = useRef<HTMLFormElement>(null);

	const fields = base === null ? [] : shownFields(base);
	/** The workspace the person is signed in to, named from their profile while the workspace list loads. */
	const here = current === null ? null : { id: current.id, name: current.name ?? base?.workspaces.find((each) => each.id === current.id)?.name ?? null };
	const change = base === null ? {} : detailsChange(base, form, { names, phone });
	const dirty = Object.keys(change).length > 0;

	function adopt(value: Me) {
		setBase(value);
		setForm(formOf(value));
		if (isProfileLanguage(value.language)) {
			setLanguage(value.language);
			setUserLocale(value.language);
		}
	}

	useEffect(() => {
		if (initial !== null && isProfileLanguage(initial.base.language)) setUserLocale(initial.base.language);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// Fresh values from Bridge fill the form, unless the person is mid-edit.
	useEffect(() => {
		const value = mine.value;
		if (value !== null && !dirty && !saving) adopt(value);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [mine.value]);

	function forget(label: string) {
		setProblems((was) => {
			if (!(label in was)) return was;
			const { [label]: _gone, ...left } = was;
			return left;
		});
	}

	function setField(label: string, value: string) {
		setForm((was) => ({ ...was, fields: { ...was.fields, [label]: value } }));
		forget(label);
	}

	/** Our own check of each editable field before it is sent (TBP-1085), keyed like Bridge's answers: by the field's label. Bridge checks again. */
	function ownProblems(): Record<string, string> {
		const found: Record<string, string> = {};
		for (const field of fields) {
			if (field.editable === false || field.type === 'boolean') continue;
			const value = String(form.fields[field.label] ?? '').trim();
			if (value === '') continue;
			const label = labelOf(field);
			if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) found[field.label] = t('form.wholeNumber', { label });
			else if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) found[field.label] = t('form.number', { label });
			else if (field.type === 'email' && !looksLikeEmail(value)) found[field.label] = t('form.emailField', { label });
			else if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) found[field.label] = t('form.phoneField', { label });
		}
		if (phone && form.phoneNumber.trim() !== '' && !/^\+?[0-9 ()-]{5,}$/.test(form.phoneNumber.trim())) found[PHONE_KEY] = t('form.phoneField', { label: t('field.phoneNumber') });
		return found;
	}

	async function save() {
		if (!dirty || saving) return;
		showPressed(formElement.current);
		const own = ownProblems();
		if (Object.keys(own).length > 0) {
			setProblems(own);
			setSaved(false);
			focusFirstProblem(formElement.current, Object.fromEntries(Object.entries(own).map(([key, message]) => [key === PHONE_KEY ? 'phoneNumber' : key, message])));
			return;
		}
		setSaving(true);
		setFailure(null);
		setProblems({});
		setSaved(false);
		const sent = change;
		try {
			const profile = await saveDetails(sent);
			if (base !== null) adopt({ ...base, ...profile, workspaces: base.workspaces });
			if ('language' in sent) {
				const chosen = isProfileLanguage(sent.language) ? sent.language : null;
				setLanguage(chosen);
				setUserLocale(chosen);
				onLanguageChange?.(chosen);
			}
			setSaved(true);
			onSave?.(profile);
			// `<ProfileName>` and every other reader of `me` see it at once.
			await me.refresh();
		} catch (error) {
			const found = { ...fieldProblems(error) };
			setProblems(found);
			// Each refused field says why under itself; anything else, above the form.
			if (Object.keys(found).length === 0) setFailure(errorMessage(error, t));
			onError?.(error);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div className={`bridge-my-profile ${className ?? ''}`} data-bridge-my-profile="" lang={language ?? undefined} {...rest}>
			{heading !== null ? <h3 className="bridge-team-section-title">{heading ?? t('profile.heading')}</h3> : null}

			{base === null ? (
				mine.error ? (
					<Alert variant="error">{errorMessage(mine.error, t)}</Alert>
				) : (
					<div className="bridge-team-loading" data-bridge-my-profile-loading="">
						<Spinner size={24} />
						<span>{t('profile.loading')}</span>
					</div>
				)
			) : (
				<>
					<section className="bridge-profile-section" data-bridge-profile-details="">
						<h4 className="bridge-profile-section-title">{t('profile.details')}</h4>
						{failure ? (
							<Alert variant="error" data-bridge-profile-details-error="">
								{failure}
							</Alert>
						) : null}
						{saved && !dirty ? (
							<Alert variant="success" data-bridge-profile-saved="">
								{t('profile.saved')}
							</Alert>
						) : null}
						<form
							className="bridge-team-form"
							noValidate
							ref={formElement}
							onSubmit={(event) => {
								event.preventDefault();
								void save();
							}}
						>
							{names ? (
								<div className="bridge-team-form-row">
									<div className="bridge-team-form-group">
										<label htmlFor="bridge-profile-first-name">{t('field.firstName')}</label>
										<input id="bridge-profile-first-name" type="text" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.currentTarget.value })} disabled={saving} />
									</div>
									<div className="bridge-team-form-group">
										<label htmlFor="bridge-profile-last-name">{t('field.lastName')}</label>
										<input id="bridge-profile-last-name" type="text" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.currentTarget.value })} disabled={saving} />
									</div>
								</div>
							) : null}
							{phone ? (
								<div className="bridge-team-form-group">
									<label htmlFor="bridge-profile-phone">{t('field.phoneNumber')}</label>
									<input
										id="bridge-profile-phone"
										name="phoneNumber"
										type="tel"
										autoComplete="tel"
										value={form.phoneNumber}
										disabled={saving}
										aria-invalid={problems[PHONE_KEY] === undefined ? undefined : 'true'}
										aria-describedby={problems[PHONE_KEY] === undefined ? undefined : 'bridge-profile-phone-problem'}
										onChange={(e) => {
											setForm({ ...form, phoneNumber: e.currentTarget.value });
											forget(PHONE_KEY);
										}}
									/>
									{problems[PHONE_KEY] !== undefined ? (
										<p className="bridge-field-error" id="bridge-profile-phone-problem" role="alert" data-bridge-field-error="phoneNumber">
											{problems[PHONE_KEY]}
										</p>
									) : null}
								</div>
							) : null}
							{fields.map((field) => {
								const id = `bridge-profile-field-${field.label.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
								const problem = problems[field.label];
								const value = form.fields[field.label] ?? '';
								return (
									<div key={field.label} className="bridge-team-form-group" data-bridge-profile-field={field.label} data-bridge-profile-field-editable={field.editable !== false}>
										<label htmlFor={id}>{labelOf(field)}</label>
										{field.editable === false ? (
											<input id={id} type="text" value={field.value ?? ''} readOnly aria-readonly="true" />
										) : field.type === 'boolean' ? (
											<select id={id} className="bridge-input" value={value} disabled={saving} aria-invalid={problem === undefined ? undefined : 'true'} aria-describedby={problem === undefined ? undefined : `${id}-problem`} onChange={(e) => setField(field.label, e.currentTarget.value)}>
												<option value=""></option>
												<option value="true">✓</option>
												<option value="false">✗</option>
											</select>
										) : field.type === 'number' || field.type === 'integer' ? (
											// Number fields take only numbers as typed, with the phone's number keypad, never type="number" (its spinner) (TBP-1085).
											<input
												id={id}
												name={field.label}
												type="text"
												inputMode={field.type === 'integer' ? 'numeric' : 'decimal'}
												data-bridge-numbers-only={field.type}
												value={value}
												disabled={saving}
												aria-invalid={problem === undefined ? undefined : 'true'}
												aria-describedby={problem === undefined ? undefined : `${id}-problem`}
												onChange={(e) => setField(field.label, field.type === 'number' ? decimalOnly(e.currentTarget.value, true) : wholeNumberOnly(e.currentTarget.value, true))}
											/>
										) : (
											<input
												id={id}
												name={field.label}
												type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
												pattern={field.type === 'regex' ? field.regex : undefined}
												value={value}
												disabled={saving}
												aria-invalid={problem === undefined ? undefined : 'true'}
												aria-describedby={problem === undefined ? undefined : `${id}-problem`}
												onChange={(e) => setField(field.label, e.currentTarget.value)}
											/>
										)}
										{problem !== undefined ? (
											<p className="bridge-field-error" id={`${id}-problem`} role="alert" data-bridge-profile-field-error={field.label}>
												{problem}
											</p>
										) : null}
									</div>
								);
							})}
							<div className="bridge-team-form-group">
								<label htmlFor="bridge-profile-language">{t('profile.language')}</label>
								<select id="bridge-profile-language" className="bridge-input" value={form.language} onChange={(e) => setForm({ ...form, language: e.currentTarget.value })} disabled={saving} data-bridge-profile-language="">
									<option value="">{t('profile.languageNone')}</option>
									{PROFILE_LANGUAGES.map((each) => (
										<option key={each.code} value={each.code} lang={each.code}>
											{each.name}
										</option>
									))}
								</select>
							</div>
							<div className="bridge-team-form-actions">
								<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-profile-save="" disabled={saving || !dirty}>
									{saving ? (
										<>
											<Spinner size={16} /> {t('profile.saving')}
										</>
									) : (
										t('profile.save')
									)}
								</button>
							</div>
						</form>
					</section>

					<EmailSettings email={base.email} locale={language} messages={messages} onError={onError} onChange={() => void me.refresh()} />

					{showSecurity ? <ProfileSecuritySettings email={base.email} locale={language} extra={securityExtra} messages={messages} onError={onError} /> : null}

					<section className="bridge-profile-section bridge-profile-tools" data-bridge-profile-tools="">
						<h4 className="bridge-profile-section-title">{t('tools.heading')}</h4>
						<ConnectedTools heading={null} messages={messages} onError={onError} />
					</section>

					{here !== null ? <LeaveWorkspace workspace={here} t={t} onError={onError} /> : null}
				</>
			)}
		</div>
	);
}
