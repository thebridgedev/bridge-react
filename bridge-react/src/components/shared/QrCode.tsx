/**
 * A QR code, drawn in the page from `value` (such as an authenticator app's `otpauth://` address): nothing is sent
 * anywhere to be drawn. `label` is what a screen reader hears instead; show the typed key beside it too.
 */
import { useMemo } from 'react';
import { encodeQr, qrPath } from '../../core/qr.js';

export interface QrCodeProps {
	value: string;
	label: string;
	/** The width and height in CSS pixels. @default 192 */
	size?: number;
}

export function QrCode({ value, label, size = 192 }: QrCodeProps) {
	const drawn = useMemo(() => qrPath(encodeQr(value, 'M')), [value]);
	return (
		<svg className="bridge-qr" viewBox={drawn.viewBox} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges" data-bridge-qr="">
			<rect width="100%" height="100%" fill="#ffffff" />
			<path d={drawn.path} fill="#000000" />
		</svg>
	);
}
