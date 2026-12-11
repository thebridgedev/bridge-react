/**
 * What blocks a field, said under it in plain words (TBP-1085): our own message, never the browser's bubble. The field
 * points at it with `aria-describedby="{id}"` and `aria-invalid`. Nothing is drawn when there is no message.
 */
export interface FieldErrorProps {
	/** The id the field's aria-describedby names. */
	id: string;
	/** The field's name, for tests and styling (`data-bridge-field-error`). */
	field: string;
	message: string | null | undefined;
	/** Other `data-` attributes go on the message, e.g. a component's own hook for its error. */
	[data: `data-${string}`]: unknown;
}

export function FieldError({ id, field, message, ...rest }: FieldErrorProps) {
	if (!message) return null;
	return (
		<p className="bridge-field-error" id={id} role="alert" data-bridge-field-error={field} {...rest}>
			{message}
		</p>
	);
}
