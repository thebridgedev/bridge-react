/**
 * The dialog a plan limit or a missing plan feature opens. `<BridgeBootstrap>` renders it whenever a request is open (a
 * 402 through `bridgeFetch`, or an upgrade prompt). A person who may manage billing (the `billingManage` flag) gets a
 * link to the plan page; anyone else is told to ask the owner.
 */
import { sanitizeReturnTo } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, type DialogHTMLAttributes } from 'react';
import { keep, textParts } from '../../core/text-parts.js';
import type { UpgradeDialogProps as DialogProps } from '../../core/upgrade.js';
import { cx } from '../../react/cx.js';
import { useTranslator } from '../../react/translator.js';

export interface UpgradeDialogProps extends DialogProps, Omit<DialogHTMLAttributes<HTMLDialogElement>, 'onClose'> {}

export function UpgradeDialog({ request, upgradeHref, canUpgrade, onclose, className, ...rest }: UpgradeDialogProps) {
	const t = useTranslator();
	const dialog = useRef<HTMLDialogElement>(null);

	useEffect(() => {
		if (dialog.current && !dialog.current.open) dialog.current.showModal();
	});

	const hasNumbers = typeof request.used === 'number' && typeof request.limit === 'number';
	// A link from the request is used only when it is a path on this site.
	const href = sanitizeReturnTo(request.upgradeHref) ?? upgradeHref;
	// The numbers and the metric are in bold wherever the language puts them.
	const usedParts = textParts(t('billing.upgrade.usedOf', keep(['used', 'limit', 'metric'])), ['used', 'limit', 'metric']);
	const reachedParts = textParts(t('billing.upgrade.reachedMetric', keep(['metric'])), ['metric']);
	const valueOf = (name: string): string =>
		name === 'used' ? (request.used?.toLocaleString() ?? '') : name === 'limit' ? (request.limit?.toLocaleString() ?? '') : (request.metric ?? '');

	return (
		<dialog
			ref={dialog}
			className={cx('bridge-team-dialog', 'bridge-upgrade-dialog', className)}
			data-bridge-upgrade-dialog=""
			data-variant={request.kind}
			data-metric={request.metric ?? undefined}
			data-feature={request.entitlement ?? request.flag ?? undefined}
			aria-labelledby="bridge-upgrade-dialog-title"
			onClose={() => onclose()}
			{...rest}
		>
			<div className="bridge-team-dialog-content">
				{request.kind === 'feature' ? (
					<>
						<h3 id="bridge-upgrade-dialog-title" className="bridge-team-dialog-title">{t('billing.upgrade.featureTitle')}</h3>
						<p className="bridge-team-dialog-message" data-bridge-upgrade-dialog-message="" data-variant={canUpgrade ? 'admin' : 'member'}>
							{canUpgrade ? t('billing.upgrade.featureAdmin') : t('billing.upgrade.featureMember')}
						</p>
					</>
				) : (
					<>
						<h3 id="bridge-upgrade-dialog-title" className="bridge-team-dialog-title">{t('billing.upgrade.limitTitle')}</h3>
						<p className="bridge-team-dialog-message" data-bridge-upgrade-dialog-message="" data-variant={canUpgrade ? 'admin' : 'member'}>
							{hasNumbers && request.metric
								? usedParts.map((part, i) =>
										'text' in part ? (
											part.text
										) : part.value === 'metric' ? (
											<strong key={i} data-bridge-upgrade-dialog-metric="">{valueOf(part.value)}</strong>
										) : (
											<strong key={i}>{valueOf(part.value)}</strong>
										),
									)
								: request.metric
									? reachedParts.map((part, i) => ('text' in part ? part.text : <strong key={i} data-bridge-upgrade-dialog-metric="">{valueOf(part.value)}</strong>))
									: t('billing.upgrade.reached')}{' '}
							{canUpgrade ? t('billing.upgrade.limitAdmin') : t('billing.upgrade.limitMember')}
						</p>
					</>
				)}
				<div className="bridge-team-dialog-actions">
					{canUpgrade ? (
						<>
							<button type="button" className="bridge-btn bridge-btn-secondary" onClick={() => onclose()}>{t('billing.upgrade.notNow')}</button>
							<a className="bridge-btn bridge-btn-primary" href={href} data-bridge-upgrade-dialog-cta="" onClick={() => onclose()}>{t('billing.upgrade.cta')}</a>
						</>
					) : (
						<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => onclose()}>{t('billing.upgrade.ok')}</button>
					)}
				</div>
			</div>
		</dialog>
	);
}
