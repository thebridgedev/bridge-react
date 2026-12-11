import { useCallback, useRef, useState, type MutableRefObject } from 'react';

/**
 * State whose newest value async code can read (Svelte's `$state`, which a running function always reads fresh): the
 * value for rendering, a setter, and a ref that holds what was last set. For the sign-in forms, whose steps await Bridge
 * and then read what the person or another step changed meanwhile.
 */
export function useLive<T>(initial: T | (() => T)): [T, (next: T) => void, MutableRefObject<T>] {
	const [value, setValue] = useState<T>(initial);
	const ref = useRef<T>(value);
	const set = useCallback((next: T) => {
		ref.current = next;
		setValue(() => next);
	}, []);
	return [value, set, ref];
}
