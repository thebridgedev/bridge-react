/**
 * Recovery codes, shown once: each finishes the second step once when the authenticator app or the phone is not at
 * hand. Copy, download or print them; "Continue" waits for "I've saved these". Bridge keeps only their hashes, so they
 * are never shown again.
 */
import { useState } from 'react';
import { recoveryCodesText } from '../../core/code-input.js';
import type { BridgeTranslator } from '../../core/i18n.js';

export interface RecoveryCodesProps {
	codes: readonly string[];
	t: BridgeTranslator;
	/** Called once the person ticked "I've saved these" and pressed Continue. */
	onDone: () => void;
	/** The Continue button's text. @default "Continue" */
	doneLabel?: string;
}

export function RecoveryCodes({ codes, t, onDone, doneLabel = undefined }: RecoveryCodesProps) {
	const [saved, setSaved] = useState(false);
	const [copied, setCopied] = useState(false);
	const text = recoveryCodesText(codes, t('recovery.fileHeading'));

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
		} catch {
			setCopied(false);
		}
	}

	function download() {
		const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'recovery-codes.txt';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function print() {
		const opened = window.open('', '_blank', 'width=480,height=640');
		if (opened === null) return;
		const pre = opened.document.createElement('pre');
		pre.textContent = text;
		pre.style.font = '16px/1.6 monospace';
		opened.document.body.appendChild(pre);
		opened.focus();
		opened.print();
	}

	return (
		<div className="bridge-recovery" data-bridge-recovery-codes="">
			<p className="bridge-step-desc">{t('recovery.intro')}</p>
			<ul className="bridge-recovery-list" aria-label={t('recovery.heading')}>
				{codes.map((code) => (
					<li key={code}>
						<code>{code}</code>
					</li>
				))}
			</ul>
			<div className="bridge-recovery-actions">
				<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-recovery-copy="" onClick={() => void copy()}>{copied ? t('recovery.copied') : t('recovery.copy')}</button>
				<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-recovery-download="" onClick={download}>{t('recovery.download')}</button>
				<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-recovery-print="" onClick={print}>{t('recovery.print')}</button>
			</div>
			<label className="bridge-check">
				<input type="checkbox" checked={saved} onChange={(event) => setSaved(event.currentTarget.checked)} data-bridge-recovery-saved="" /> {t('recovery.saved')}
			</label>
			<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-recovery-continue="" disabled={!saved} onClick={onDone}>{doneLabel ?? t('secondStep.continue')}</button>
		</div>
	);
}
