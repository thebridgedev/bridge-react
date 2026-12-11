/**
 * A six-digit code field: one input, drawn as six boxes. It takes digits only (`inputmode="numeric"`), offers the code
 * from a text message or email in the keyboard's suggestions (`autocomplete="one-time-code"`), and keeps the digits of a
 * pasted code ("123 456", "Your code: 123456"). Screen readers hear one field with its label. `onComplete` runs once all
 * six digits are in. The first box has the cursor as soon as the field shows (TBP-1142); a new `error` (a wrong or
 * expired code, which the form says right under the boxes) empties them and puts the cursor back in the first, so the
 * next code is typed or pasted straight away.
 */
import { useEffect, useRef, type CSSProperties, type InputHTMLAttributes } from 'react';
import { codeDigits } from '../../core/code-input.js';

export interface CodeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'type' | 'onChange'> {
	value: string;
	/** Called with the digits as they change (Svelte's `bind:value`). */
	onValueChange?: (value: string) => void;
	/** The field's label, read by screen readers and shown above the boxes. */
	label: string;
	id?: string;
	length?: number;
	disabled?: boolean;
	/** Marks the field as refused (a wrong code): `aria-invalid`. */
	invalid?: boolean;
	/** The id of the message that explains the field, such as the error. */
	describedBy?: string;
	/** The refusal of the code typed, which the form says under the boxes: each new one empties them and focuses the first. */
	error?: string | null;
	/** Put the cursor in the first box when the field shows. @default true */
	focusOnShow?: boolean;
	onComplete?: (code: string) => void;
}

export function CodeInput({ value = '', onValueChange, label, id = 'bridge-code', length = 6, disabled = false, invalid = false, describedBy = undefined, error = null, focusOnShow = true, onComplete, className, ...rest }: CodeInputProps) {
	const input = useRef<HTMLInputElement>(null);
	/** The refusal the boxes were last emptied for: the same one, still shown, empties nothing again. */
	const answered = useRef<string | null>(null);
	/** Whether the field has had the cursor since it showed: given once, the first time it may take it. */
	const shown = useRef(false);

	// The form is often busy while the boxes appear (its answer is still coming), and a disabled field cannot take the
	// cursor: it is given the first time the field is enabled.
	useEffect(() => {
		if (!focusOnShow || shown.current || disabled || input.current === null) return;
		shown.current = true;
		queueMicrotask(() => input.current?.focus());
	}, [focusOnShow, disabled]);

	useEffect(() => {
		const refused = error ?? null;
		if (refused === null) {
			answered.current = null;
			return;
		}
		// While the form is busy the field is disabled and cannot take the cursor: this runs again when it is not.
		if (disabled || refused === answered.current) return;
		answered.current = refused;
		onValueChange?.('');
		queueMicrotask(() => input.current?.focus());
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [error, disabled]);

	function take(next: string) {
		const digits = codeDigits(next, length);
		const was = value;
		onValueChange?.(digits);
		if (digits.length === length && digits !== was) onComplete?.(digits);
	}

	return (
		<div className={`bridge-form-group bridge-code-field ${className ?? ''}`} data-bridge-code-input="">
			<label htmlFor={id}>{label}</label>
			<div className="bridge-code-boxes" style={{ '--bridge-code-length': length } as CSSProperties}>
				<input
					ref={input}
					id={id}
					type="text"
					inputMode="numeric"
					pattern="[0-9]*"
					autoComplete="one-time-code"
					maxLength={length}
					spellCheck={false}
					aria-invalid={invalid ? 'true' : undefined}
					aria-describedby={describedBy}
					disabled={disabled}
					value={value}
					onChange={(event) => take(event.currentTarget.value)}
					onPaste={(event) => {
						const pasted = event.clipboardData?.getData('text') ?? '';
						if (pasted === '') return;
						event.preventDefault();
						take(pasted);
					}}
					{...rest}
				/>
				<div className="bridge-code-slots" aria-hidden="true">
					{Array.from({ length }, (_, index) => index).map((index) => (
						<span key={index} className="bridge-code-slot" data-filled={index < value.length ? 'true' : undefined} data-active={index === Math.min(value.length, length - 1) ? 'true' : undefined}>
							{value[index] ?? ''}
						</span>
					))}
				</div>
			</div>
		</div>
	);
}
