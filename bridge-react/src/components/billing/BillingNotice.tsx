/**
 * The one billing notice worth showing now, most urgent first: access locked, a payment due, no plan, a trial ending,
 * the subscription ending, or a plan change waiting. Renders nothing when all is well. A person with the
 * `billingManage` flag gets a link to the billing pages; anyone else is told to ask the workspace owner. Not
 * dismissible: it goes when the facts change.
 *
 * A workspace locked for payment shows to every person, from the lock Bridge keeps (`billingGate`), and at once when
 * your API refuses a write with the lock's 402 through `bridgeFetch`. With `mode="hard"` the lock covers the page as a
 * blocking screen; every other notice stays a banner.
 */
import { billingNotice, type BillingNotice as Notice } from '@nebulr-group/bridge-auth-core';
import { useMemo, type HTMLAttributes, type MouseEvent } from 'react';
import { billingGate } from '../../core/billing-gate.js';
import { bridgeClient, peekConfig } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import type { BridgeTranslator } from '../../core/i18n.js';
import { billing, plans } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { formatDate } from './plan-format.js';

type Chassis = 'bar' | 'rail' | 'card';
type Severity = 'info' | 'warn' | 'critical' | 'locked';

export interface BillingNoticeProps extends HTMLAttributes<HTMLDivElement> {
	/** The notice's shape: a full-width bar, a rail with a left edge, or a card. @default 'rail' */
	chassis?: Chassis;
	/** `hard` covers the page with a blocking screen while the workspace is locked for payment; other notices stay banners. @default 'soft' */
	mode?: 'soft' | 'hard';
	/** Where the action link goes. @default the plan page for no plan, else the subscription page */
	actionHref?: string;
	/** Replaces the action link's navigation. */
	onActionClick?: (notice: Notice) => void;
}

const SEVERITY: Record<Notice['kind'], Severity> = {
	blocked: 'locked',
	'payment-due': 'critical',
	'needs-plan': 'critical',
	'trial-ending': 'warn',
	ending: 'warn',
	waiting: 'info',
};

const BLOCKED: Notice = { kind: 'blocked' };

export function BillingNotice({ chassis = 'rail', mode = 'soft', actionHref, onActionClick, className, style, ...rest }: BillingNoticeProps) {
	const t = useTranslator();
	const config = peekConfig();
	const base = config?.billingBase ?? '/subscription';
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const gate = useStore(billingGate);
	const facts = useStore(billing).value;
	const planList = useStore(plans).value;

	// The lock is shown from the gate as well as the billing facts: the gate is read by every person, and a refusal shows it at once.
	const notice: Notice | null = gate.locked ? BLOCKED : facts ? billingNotice(facts) : null;
	const lockscreen = mode === 'hard' && notice?.kind === 'blocked';
	const severity = notice ? SEVERITY[notice.kind] : 'info';
	const urgent = severity === 'critical' || severity === 'locked';
	const href = actionHref ?? (notice?.kind === 'needs-plan' ? `${base}/plan` : base || '/');

	function planName(key: string): string {
		return planList?.find((p) => p.key === key)?.name ?? key;
	}

	function daysLeft(days: number): string {
		if (days <= 0) return t('billing.notice.trialEndsToday');
		return days === 1 ? t('billing.notice.oneDayLeft') : t('billing.notice.daysLeft', { days });
	}

	function copyFor(n: Notice, admin: boolean, tr: BridgeTranslator): { title: string; body: string; cta?: string } {
		const current = facts?.plan?.name ?? tr('billing.notice.yourPlan');
		const owner = tr('billing.notice.contactOwner');
		switch (n.kind) {
			case 'blocked':
				return admin ? { title: tr('billing.notice.lockedTitle'), body: tr('billing.notice.lockedBody'), cta: tr('billing.updateCard') } : { title: tr('billing.notice.lockedTitle'), body: owner };
			case 'payment-due':
				return admin
					? { title: tr('billing.notice.paymentFailedTitle'), body: tr('billing.notice.paymentFailedBody', { plan: current }), cta: tr('billing.updateCard') }
					: { title: tr('billing.notice.workspacePaymentFailedTitle'), body: tr('billing.notice.workspacePaymentFailedBody') };
			case 'needs-plan':
				return admin ? { title: tr('billing.notice.noPlanTitle'), body: tr('billing.notice.noPlanBody'), cta: tr('billing.notice.choosePlan') } : { title: tr('billing.notice.noPlanTitle'), body: owner };
			case 'trial-ending':
				return admin
					? { title: tr('billing.notice.trialEndingTitle'), body: `${daysLeft(n.daysLeft)} ${tr('billing.notice.addCardToKeep')}`, cta: tr('billing.notice.addCard') }
					: { title: tr('billing.notice.trialEndingTitle'), body: daysLeft(n.daysLeft) };
			case 'ending': {
				const ends = formatDate(n.periodEnd);
				return admin
					? { title: tr('billing.notice.endingTitle'), body: ends ? tr('billing.notice.endsOn', { date: ends }) : tr('billing.notice.endingSoon'), cta: tr('billing.manage') }
					: { title: tr('billing.notice.endingTitle'), body: ends ? tr('billing.notice.workspaceEndsOn', { date: ends }) : tr('billing.notice.workspaceEnding') };
			}
			case 'waiting':
				return n.waitsFor === 'payment'
					? { title: tr('billing.notice.waitingTitle'), body: tr('billing.notice.waitingBody', { plan: planName(n.plan) }) }
					: { title: tr('billing.notice.scheduledTitle'), body: tr('billing.notice.scheduledBody', { plan: planName(n.plan) }) };
		}
	}

	const copy = notice ? copyFor(notice, canManage, t) : null;

	function handleAction(event: MouseEvent<HTMLAnchorElement>) {
		if (!onActionClick || !notice) return;
		event.preventDefault();
		onActionClick(notice);
	}

	if (!notice || !copy) return null;
	if (lockscreen) {
		return (
			<div className={cx('bridge-billing-lockscreen', className)} style={style} data-bridge-billing-lockscreen="" role="alertdialog" aria-modal="true" aria-live="assertive" aria-labelledby="bridge-lock-title">
				<div className="bbl-panel">
					<strong id="bridge-lock-title" className="bbl-title">{copy.title}</strong>
					<span className="bbl-body">{copy.body}</span>
					{copy.cta && canManage ? (
						<a className="bbl-cta" href={href} data-bridge-billing-notice-cta="" onClick={handleAction}>
							{copy.cta}
						</a>
					) : null}
				</div>
			</div>
		);
	}
	return (
		<div
			className={cx('bridge-billing-notice', className)}
			style={style}
			data-bridge-billing-notice=""
			data-kind={notice.kind}
			data-severity={severity}
			data-chassis={chassis}
			role={urgent ? 'alert' : 'status'}
			aria-live={urgent ? 'assertive' : 'polite'}
			{...rest}
		>
			<div className="bbn-content">
				<strong className="bbn-title">{copy.title}</strong>
				<span className="bbn-body">{copy.body}</span>
			</div>
			{copy.cta && canManage ? (
				<a className="bbn-cta" href={href} data-bridge-billing-notice-cta="" onClick={handleAction}>
					{copy.cta}
				</a>
			) : null}
		</div>
	);
}
