/**
 * The invisible bot check (Cloudflare Turnstile) on a sign-up form of one's own, shown only when the app's sign-in
 * options ask for it (sign-up protection on Block). People pass without doing anything; Cloudflare shows a box only when
 * it must ask. Its answer goes with the sign-up, and Bridge checks it on its servers. Social and company sign-in never
 * get it.
 */
import { useEffect, useRef } from 'react';
import { loadTurnstile, type BotAnswer, type TurnstileApi } from '../../core/login-security.js';

export interface BotCheckProps {
	siteKey: string;
	/** Where the answer goes; the form takes it when it sends the sign-up. */
	answer: BotAnswer;
	/** Changed after each sign-up that was sent: an answer works once, so a new one is made. */
	round?: number;
	/** The widget's language, such as `sv`. @default the browser's */
	language?: string;
}

export function BotCheck({ siteKey, answer, round = 0, language = undefined }: BotCheckProps) {
	const container = useRef<HTMLDivElement>(null);
	const api = useRef<TurnstileApi | null>(null);
	const widget = useRef<string | undefined>(undefined);
	const seen = useRef(round);

	useEffect(() => {
		let gone = false;
		loadTurnstile()
			.then((found) => {
				if (gone || container.current === null) return;
				api.current = found;
				widget.current = found.render(container.current, {
					sitekey: siteKey,
					appearance: 'interaction-only',
					...(language === undefined ? {} : { language }),
					callback: (token: string) => answer.set(token),
					'expired-callback': () => {
						answer.clear();
						found.reset(widget.current);
					},
					'error-callback': () => answer.clear(),
				});
			})
			.catch(() => undefined);
		return () => {
			gone = true;
			if (api.current !== null && widget.current !== undefined) api.current.remove(widget.current);
			api.current = null;
			widget.current = undefined;
		};
		// Rendered once per mount, as bridge-svelte's onMount.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => {
		if (round === seen.current) return;
		seen.current = round;
		answer.clear();
		if (api.current !== null && widget.current !== undefined) api.current.reset(widget.current);
	}, [round, answer]);

	return <div ref={container} data-bridge-bot-check=""></div>;
}
