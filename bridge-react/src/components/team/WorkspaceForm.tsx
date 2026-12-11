/**
 * The workspace's name and logo. Editable for someone who may manage the team (the `teamManage` flag); read-only for
 * everyone else. Bridge decides the change; a refusal shows its message. The workspace's Owner also sees "Allow AI
 * assistants" and "Require sign-in by code" (TBP-998), each saved as soon as it is switched (Bridge refuses anyone else).
 */
import type { Workspace, WorkspaceUpdate } from '@nebulr-group/bridge-auth-core';
import { useEffect, useMemo, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { canManageTeam } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { resource, workspaces } from '../../core/stores.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useStore, useWorkspace } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';
import { assistantsSwitch, emailCodeSwitch } from './workspace-assistants.js';

export interface WorkspaceFormProps extends HTMLAttributes<HTMLDivElement> {
	onError?: (error: unknown) => void;
}

const webAddress = (value: string): boolean => {
	try {
		return ['https:', 'http:'].includes(new URL(value).protocol);
	} catch {
		return false;
	}
};

export function WorkspaceForm({ onError, ...rest }: WorkspaceFormProps) {
	const t = useTranslator();
	const canManageStore = useMemo(() => canManageTeam(), []);
	const canManage = useStore(canManageStore);
	const currentStore = useMemo(() => resource((client) => client.team.workspace.get(), ['accounts.workspace_updated']), []);
	const current = useStore(currentStore);
	const here = useWorkspace();

	const [base, setBase] = useState<Workspace | null>(null);
	const [name, setName] = useState('');
	const [logo, setLogo] = useState('');
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);

	const changed: { name?: string; logo?: string } = {};
	if (base !== null) {
		if (name.trim() !== (base.name ?? '')) changed.name = name.trim();
		if (logo.trim() !== (base.logo ?? '')) changed.logo = logo.trim();
	}
	const dirty = Object.keys(changed).length > 0;
	// "Allow AI assistants": its value for the Owner, null when not shown.
	const assistants = assistantsSwitch(base, here?.role);
	// "Require sign-in by code" (TBP-998): its value for the Owner, null when not shown.
	const emailCode = emailCodeSwitch(base, here?.role);

	function adopt(value: Workspace) {
		setBase(value);
		setName(value.name ?? '');
		setLogo(value.logo ?? '');
	}

	// Fresh values from Bridge fill the form, unless the person is mid-edit.
	useEffect(() => {
		const value = current.value;
		if (value !== null && !dirty) adopt(value);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [current.value]);

	async function switchEmailCode(on: boolean) {
		setSaving(true);
		setError(null);
		setSuccess(null);
		try {
			// The workspace field is newer than auth-core's type, which takes it as it is.
			setBase(await getBridge().team.workspace.update({ emailCode: on } as WorkspaceUpdate));
		} catch (err) {
			setError(errorMessage(err, t));
			onError?.(err);
		} finally {
			setSaving(false);
		}
	}

	async function switchAssistants(on: boolean) {
		setSaving(true);
		setError(null);
		setSuccess(null);
		try {
			// The workspace field is newer than auth-core's type, which takes it as it is.
			setBase(await getBridge().team.workspace.update({ assistants: on } as WorkspaceUpdate));
		} catch (err) {
			setError(errorMessage(err, t));
			onError?.(err);
		} finally {
			setSaving(false);
		}
	}

	// TBP-1085: what blocks a field is said under it (never the browser's bubble); Enter shows the same pressed and busy state.
	const checks = useFieldChecks();
	const nameProblem = checks.of('name', name);
	const logoProblem = checks.of('logo', logo);

	async function save(form: HTMLFormElement | null = null) {
		if (!dirty || saving) return;
		const found = {
			name: name.trim() === '' ? t('team.workspace.nameMissing') : undefined,
			logo: logo.trim() !== '' && !webAddress(logo.trim()) ? t('team.workspace.logoInvalid') : undefined,
		};
		if (!checks.check(form, found, { name, logo })) return;
		setSaving(true);
		setError(null);
		setSuccess(null);
		try {
			adopt(await getBridge().team.workspace.update(changed));
			setSuccess(t('team.workspace.saved'));
			void workspaces.refresh();
		} catch (err) {
			setError(errorMessage(err, t));
			onError?.(err);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div data-bridge-team-workspace="" data-readonly={!canManage} {...rest}>
			<h3 className="bridge-team-section-title">{t('team.workspace.heading')}</h3>

			{base === null ? (
				current.error ? (
					<div className="bridge-team-alert">
						<Alert variant="error">{errorMessage(current.error, t)}</Alert>
					</div>
				) : (
					<div className="bridge-team-loading">
						<Spinner size={32} />
						<span>{t('team.workspace.loading')}</span>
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

					{base.logo ? (
						<div className="bridge-team-logo">
							<img src={base.logo} alt={base.name ? t('team.workspace.logoAlt', { name: base.name }) : t('team.workspace.logoAltNoName')} />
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
							<label htmlFor="bridge-workspace-name">{t('team.workspace.name')}</label>
							<input
								id="bridge-workspace-name"
								name="name"
								type="text"
								value={name}
								onChange={(e) => setName(e.currentTarget.value)}
								disabled={saving || !canManage}
								aria-invalid={nameProblem ? 'true' : undefined}
								aria-describedby={nameProblem ? 'bridge-workspace-name-problem' : undefined}
							/>
							<FieldError id="bridge-workspace-name-problem" field="name" message={nameProblem} />
						</div>

						<div className="bridge-team-form-group">
							<label htmlFor="bridge-workspace-logo">{t('team.workspace.logo')}</label>
							<input
								id="bridge-workspace-logo"
								name="logo"
								type="url"
								className="bridge-input"
								placeholder="https://"
								value={logo}
								onChange={(e) => setLogo(e.currentTarget.value)}
								disabled={saving || !canManage}
								aria-invalid={logoProblem ? 'true' : undefined}
								aria-describedby={logoProblem ? 'bridge-workspace-logo-problem' : undefined}
							/>
							<FieldError id="bridge-workspace-logo-problem" field="logo" message={logoProblem} />
						</div>

						{assistants !== null ? (
							<div className="bridge-team-form-group" data-bridge-workspace-assistants="">
								<label>
									<input type="checkbox" role="switch" checked={assistants} aria-checked={assistants} disabled={saving} onChange={(event) => void switchAssistants(event.currentTarget.checked)} /> {t('workspace.assistants')}
								</label>
								<p className="bridge-passkey-meta">{t('workspace.assistantsHelp')}</p>
							</div>
						) : null}

						{emailCode !== null ? (
							<div className="bridge-team-form-group" data-bridge-workspace-email-code="">
								<label>
									<input type="checkbox" role="switch" checked={emailCode} aria-checked={emailCode} disabled={saving} onChange={(event) => void switchEmailCode(event.currentTarget.checked)} /> {t('workspace.emailCode')}
								</label>
								<p className="bridge-passkey-meta">{t('workspace.emailCodeHelp')}</p>
							</div>
						) : null}

						{canManage ? (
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
						) : null}
					</form>
				</>
			)}
		</div>
	);
}
