/**
 * Offers a passkey at the right moment (TBP-536): right after a sign-in another way, before the person goes on into the
 * app. Bridge decides whether to (`passkeys.offer()`): never after a passkey or company sign-in, nor to someone who has
 * one, nor after "Don't ask again", nor within 30 days of "Not now". Where the browser can, and the sign-in was a
 * password, the browser makes one on its own first (automatic creation) and the page only says so. Nothing here ever
 * stops the sign-in: whatever fails, the person goes on.
 *
 * Used by the sign-in form and the sign-in link page; usable on its own after a sign-in: `<PasskeyOffer onDone={…} />`.
 */
import { useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { showNotice } from '../../core/notice.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';

export interface PasskeyOfferProps extends HTMLAttributes<HTMLDivElement> {
	/** Called once the person goes on: offered and answered, made, or nothing to offer. */
	onDone: () => void;
	messages?: BridgeMessages;
}

export function PasskeyOffer({ onDone, messages, ...rest }: PasskeyOfferProps) {
	const t = useTranslator(messages);
	const [view, setView] = useState<'checking' | 'offer' | 'working' | 'failed'>('checking');
	const finished = useRef(false);

	function done() {
		if (finished.current) return;
		finished.current = true;
		onDone();
	}

	useMountOnce(async () => {
		const passkeys = getBridge().passkeys;
		const offer = await passkeys.offer();
		if (offer.automatic && (await passkeys.addAutomatically()) !== null) {
			// Saved: said as a notice where the person goes on to, not a page of its own (TBP-1055).
			showNotice(t('passkey.automaticDone'));
			done();
			return;
		}
		if (offer.offer) setView('offer');
		else done();
	});

	async function create() {
		setView('working');
		try {
			await getBridge().passkeys.add();
			showNotice(t('passkey.offerDone'));
			done();
		} catch {
			// A closed dialog, a device that has one, anything: the person goes on, told that none was made.
			setView('failed');
		}
	}

	async function answer(action: 'later' | 'never') {
		setView('working');
		try {
			await getBridge().passkeys.answerOffer(action);
		} catch {
			// Not kept: asked again next time, which is no harm.
		}
		done();
	}

	if (view === 'checking' || view === 'working') {
		return (
			<AuthFormWrapper heading={null} data-bridge-passkey-offer={view} {...rest}>
				<div className="bridge-center">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	if (view === 'offer') {
		return (
			<AuthFormWrapper heading={t('passkey.offerHeading')} description={t('passkey.offerText')} data-bridge-passkey-offer="offer" {...rest}>
				<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-create="" onClick={() => void create()}>
					{t('passkey.create')}
				</button>
				{/* TBP-1129: two answers that read as two, a dot between them, each an easy tap. */}
				<div className="bridge-form-footer bridge-offer-answers">
					<button type="button" className="bridge-link" data-bridge-passkey-offer-later="" onClick={() => void answer('later')}>
						{t('passkey.offerLater')}
					</button>
					<span className="bridge-offer-sep" aria-hidden="true">·</span>
					<button type="button" className="bridge-link" data-bridge-passkey-offer-never="" onClick={() => void answer('never')}>
						{t('passkey.offerNever')}
					</button>
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={null} data-bridge-passkey-offer={view} {...rest}>
			<Alert variant="info">{t('passkey.offerFailed')}</Alert>
			<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-continue="" onClick={done}>
				{t('passkey.offerContinue')}
			</button>
		</AuthFormWrapper>
	);
}
