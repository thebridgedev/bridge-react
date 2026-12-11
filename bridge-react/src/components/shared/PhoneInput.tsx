/**
 * A phone number field with a country picker: the country's flag and calling code next to the number. Clicking the flag
 * opens every country with a search box (by name, English name, country code or calling code such as "+44").
 *
 * - The country to start on is guessed from the browser's language and region settings only. No location is ever asked
 *   for or looked up; with no region in the settings, no country is shown until the person picks one.
 * - The number is typed the way the person is used to, with or without a leading 0. `value` is the full international
 *   number (`+46701234567`); pasting a number that starts with "+" switches the flag by itself.
 * - A number that cannot exist for the chosen country is flagged (`invalid`) so the form can stop before any code is
 *   sent. An empty field is not invalid.
 * - Flags are images (SVG), so they show on every system, Windows included. They load only when the picker is used.
 *
 * Enter in the search box chooses the first match and never submits the form around it.
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { browserLanguages, countryRows, displayPhone, filterCountries, guessCountry, readPhone, typing, type Country, type CountryRow } from '../../core/phone.js';
import { useTranslator } from '../../react/translator.js';

export interface PhoneInputProps {
	id?: string;
	/** The full international number, or the text as typed while it is not one yet. */
	value?: string;
	/** True while the field holds a number that cannot exist for the chosen country. */
	invalid?: boolean;
	/** Called as the number changes, with whether it can exist (Svelte's `bind:value` and `bind:invalid`). */
	onValueChange?: (value: string, invalid: boolean) => void;
	disabled?: boolean;
	autocomplete?: InputHTMLAttributes<HTMLInputElement>['autoComplete'];
	/** The country to start on, instead of the browser's own settings. */
	defaultCountry?: Country | null;
	messages?: BridgeMessages;
	/** The field's name in its form, so the form can move the cursor to it (TBP-1085). */
	name?: string;
	/** The form's own message for this field (e.g. "Enter your phone number."), said under it in place of the field's own. */
	problem?: string | null;
}

let flagsLoaded: Readonly<Record<string, string>> | null = null;

export function PhoneInput({ id = 'bridge-phone', value = '', invalid: invalidGiven = false, onValueChange, disabled = false, autocomplete = 'tel-national', defaultCountry = undefined, messages, name = undefined, problem = null }: PhoneInputProps) {
	const t = useTranslator(messages);
	const locale = typeof navigator === 'undefined' ? 'en' : (browserLanguages()[0] ?? 'en');

	/** The country to start on: the app's choice, else the browser's language and region, else none. */
	const startCountry = (): Country | null => (defaultCountry === undefined ? guessCountry(browserLanguages()) : defaultCountry);
	const [initial] = useState(() => displayPhone(value, startCountry()));
	const [country, setCountry] = useState<Country | null>(initial.country);
	const [text, setText] = useState(initial.text);
	const [invalid, setInvalid] = useState(invalidGiven);
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(0);
	const [touched, setTouched] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const searchBox = useRef<HTMLInputElement>(null);
	const [flags, setFlags] = useState<Readonly<Record<string, string>> | null>(flagsLoaded);
	const emitted = useRef(value);

	const rows: CountryRow[] = useMemo(() => countryRows(locale), [locale]);
	const shown = filterCountries(rows, query);
	const dial = country === null ? '' : (rows.find((row) => row.code === country)?.dial ?? '');
	const currentName = country === null ? t('phone.country') : (rows.find((row) => row.code === country)?.name ?? country);

	/** The flag as an image the page can show: the SVG text as a data address. */
	function flagSrc(code: string | null): string | null {
		const svg = code === null ? undefined : flags?.[code];
		return svg === undefined ? null : `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
	}

	/** Loads the flags once, when something first needs to show one. */
	async function loadFlags() {
		if (flagsLoaded !== null) {
			setFlags(flagsLoaded);
			return;
		}
		try {
			flagsLoaded = (await import('country-flag-icons/string/3x2')) as unknown as Record<string, string>;
			setFlags(flagsLoaded);
		} catch {
			// Without flags the picker still works, by calling code and name.
		}
	}

	useEffect(() => void loadFlags(), []);

	function emit(nextText: string, nextCountry: Country | null) {
		const reading = readPhone(nextText, nextCountry);
		emitted.current = reading.value;
		const nowInvalid = !reading.empty && !reading.possible;
		setInvalid(nowInvalid);
		if (reading.country !== nextCountry) setCountry(reading.country);
		onValueChange?.(reading.value, nowInvalid);
	}

	// A value set from outside (a profile that finished loading) replaces what is shown, unless it is what was just typed.
	useEffect(() => {
		const incoming = value;
		if (incoming === emitted.current) return;
		emitted.current = incoming;
		const shownNow = displayPhone(incoming, country ?? startCountry());
		setCountry((was) => shownNow.country ?? was);
		setText(shownNow.text);
		setInvalid(false);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);

	function onInput(event: ChangeEvent<HTMLInputElement>) {
		setTouched(true);
		const raw = event.currentTarget.value;
		// A "+" number names its own country: the flag follows as it is typed or pasted.
		const next = raw.trim().startsWith('+') || country !== null ? typing(raw, raw.trim().startsWith('+') ? null : country) : raw;
		setText(next);
		emit(next, country);
	}

	function onBlur() {
		setTouched(true);
		const shownNow = displayPhone(value, country);
		if (value.startsWith('+') && !invalid && shownNow.text !== '') setText(shownNow.text);
	}

	function toggle() {
		if (disabled) return;
		const opening = !open;
		setOpen(opening);
		if (opening) {
			setQuery('');
			setActive(Math.max(0, filterCountries(rows, '').findIndex((row) => row.code === country)));
			void loadFlags();
			queueMicrotask(() => searchBox.current?.focus());
		}
	}

	function choose(row: CountryRow) {
		setCountry(row.code);
		setOpen(false);
		// The same digits, read for the new country.
		emit(text, row.code);
		root.current?.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
	}

	function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
		// Nothing in the list submits the form around the field.
		if (event.key === 'Enter') {
			event.preventDefault();
			const row = shown[active] ?? shown[0];
			if (row !== undefined) choose(row);
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			setActive(Math.min(shown.length - 1, active + 1));
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			setActive(Math.max(0, active - 1));
		} else if (event.key === 'Escape') {
			event.preventDefault();
			setOpen(false);
		}
	}

	useEffect(() => {
		if (!open) return;
		const outside = (event: MouseEvent) => {
			if (root.current !== null && !root.current.contains(event.target as Node)) setOpen(false);
		};
		window.addEventListener('click', outside);
		return () => window.removeEventListener('click', outside);
	}, [open]);

	useEffect(() => {
		// Keep the highlighted country in view.
		if (open && active >= 0) root.current?.querySelector(`[data-bridge-phone-option="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
	}, [open, active]);

	const marked = problem || (invalid && touched);
	const flag = flagSrc(country);
	return (
		<div className="bridge-phone" ref={root} data-bridge-phone="" data-invalid={marked ? 'true' : undefined}>
			<div className="bridge-phone-field">
				<button type="button" className="bridge-phone-country" data-bridge-phone-country={country ?? ''} aria-haspopup="listbox" aria-expanded={open} aria-label={`${t('phone.country')}: ${currentName}`} disabled={disabled} onClick={toggle}>
					{flag ? <img className="bridge-phone-flag" src={flag} alt="" width="20" height="14" /> : <span className="bridge-phone-flag bridge-phone-flag-none" aria-hidden="true"></span>}
					<span className="bridge-phone-dial">{dial === '' ? '' : `+${dial}`}</span>
				</button>
				<input
					id={id}
					name={name}
					type="tel"
					inputMode="tel"
					autoComplete={autocomplete}
					value={text}
					disabled={disabled}
					onChange={onInput}
					onBlur={onBlur}
					aria-invalid={marked ? 'true' : undefined}
					aria-describedby={problem ? `${id}-problem` : invalid && touched ? `${id}-invalid` : undefined}
				/>
			</div>
			{open ? (
				<div className="bridge-phone-picker" data-bridge-phone-picker="">
					<input
						ref={searchBox}
						type="search"
						className="bridge-phone-search"
						data-bridge-phone-search=""
						placeholder={t('phone.search')}
						aria-label={t('phone.search')}
						autoComplete="off"
						value={query}
						onChange={(event) => {
							setQuery(event.currentTarget.value);
							setActive(0);
						}}
						onKeyDown={onSearchKey}
					/>
					<ul className="bridge-phone-list" role="listbox" aria-label={t('phone.country')}>
						{shown.length === 0 ? (
							<li className="bridge-phone-empty">{t('phone.noResults')}</li>
						) : (
							shown.map((row, index) => {
								const rowFlag = flagSrc(row.code);
								return (
									<li key={row.code} role="option" aria-selected={row.code === country} data-active={index === active ? 'true' : undefined} data-bridge-phone-option={index}>
										<button type="button" tabIndex={-1} onClick={() => choose(row)}>
											{rowFlag ? <img className="bridge-phone-flag" src={rowFlag} alt="" width="20" height="14" loading="lazy" /> : <span className="bridge-phone-flag bridge-phone-flag-none" aria-hidden="true"></span>}
											<span className="bridge-phone-name">{row.name}</span>
											<span className="bridge-phone-dial">+{row.dial}</span>
										</button>
									</li>
								);
							})
						)}
					</ul>
				</div>
			) : null}
			{problem ? (
				<p className="bridge-field-error" id={`${id}-problem`} role="alert" data-bridge-field-error={name ?? 'phone'}>
					{problem}
				</p>
			) : invalid && touched ? (
				<p className="bridge-phone-error" id={`${id}-invalid`} role="alert" data-bridge-phone-error="">
					{t('phone.invalid')}
				</p>
			) : null}
		</div>
	);
}
