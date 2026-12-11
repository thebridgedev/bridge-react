/**
 * Stores: a value that can be read now and watched for changes. The contract is the one auth-core's own stores
 * have, and Svelte's: `subscribe(listener)` calls the listener at once with the current value, then on every change,
 * and returns the way to stop. The package's state (`session`, `me`, `flags`, …) is made of these, so code outside
 * React reads it with `get(store)` or `store.subscribe(…)`, and components read it with the `use…` hooks
 * (`useSyncExternalStore` underneath).
 *
 * The same names and shapes as bridge-svelte's stores, so the framework-free logic is shared word for word.
 */

export type Subscriber<T> = (value: T) => void;
export type Unsubscriber = () => void;
type Updater<T> = (value: T) => T;
type Invalidator = () => void;

/** A value that can be watched. */
export interface Readable<T> {
	/** Calls `run` now and on every change. Returns the way to stop. */
	subscribe(run: Subscriber<T>, invalidate?: Invalidator): Unsubscriber;
}

/** A value that can be watched and set. */
export interface Writable<T> extends Readable<T> {
	set(value: T): void;
	update(updater: Updater<T>): void;
}

type StartStopNotifier<T> = (set: (value: T) => void, update: (fn: Updater<T>) => void) => void | (() => void);

function safeNotEqual(a: unknown, b: unknown): boolean {
	// eslint-disable-next-line no-self-compare
	return a != a ? b == b : a !== b || (a !== null && typeof a === 'object') || typeof a === 'function';
}

const queue: Array<Subscriber<unknown> | unknown> = [];

/** A store that can be set; `start` runs when the first subscriber comes and its result when the last goes. */
export function writable<T>(value: T, start: StartStopNotifier<T> = () => undefined): Writable<T> {
	let stop: (() => void) | null = null;
	const subscribers = new Set<[Subscriber<T>, Invalidator]>();

	function set(next: T): void {
		if (!safeNotEqual(value, next)) return;
		value = next;
		if (stop === null) return;
		const runQueue = queue.length === 0;
		for (const subscriber of subscribers) {
			subscriber[1]();
			queue.push(subscriber, value);
		}
		if (runQueue) {
			for (let i = 0; i < queue.length; i += 2) (queue[i] as [Subscriber<unknown>, Invalidator])[0](queue[i + 1]);
			queue.length = 0;
		}
	}

	function update(fn: Updater<T>): void {
		set(fn(value));
	}

	function subscribe(run: Subscriber<T>, invalidate: Invalidator = () => undefined): Unsubscriber {
		const subscriber: [Subscriber<T>, Invalidator] = [run, invalidate];
		subscribers.add(subscriber);
		if (subscribers.size === 1) stop = start(set, update) || (() => undefined);
		run(value);
		return () => {
			subscribers.delete(subscriber);
			if (subscribers.size === 0 && stop !== null) {
				stop();
				stop = null;
			}
		};
	}

	return { set, update, subscribe };
}

/** A store that can only be read. */
export function readable<T>(value: T, start?: StartStopNotifier<T>): Readable<T> {
	return { subscribe: writable(value, start).subscribe };
}

type Stores = Readable<unknown> | [Readable<unknown>, ...Array<Readable<unknown>>] | Array<Readable<unknown>>;
type StoresValues<S> = S extends Readable<infer U> ? U : { [K in keyof S]: S[K] extends Readable<infer U> ? U : never };

/**
 * A store made from others. `fn(values)` returns the value; `fn(values, set, update)` sets it (and may return a
 * clean-up), for values that arrive later.
 */
export function derived<S extends Stores, T>(
	stores: S,
	fn: (values: StoresValues<S>, set: (value: T) => void, update: (fn: Updater<T>) => void) => Unsubscriber | void,
	initial?: T,
): Readable<T>;
export function derived<S extends Stores, T>(stores: S, fn: (values: StoresValues<S>) => T, initial?: T): Readable<T>;
export function derived<T>(stores: Stores, fn: (...args: never[]) => unknown, initial?: T): Readable<T> {
	const single = !Array.isArray(stores);
	const list: Array<Readable<unknown>> = single ? [stores as Readable<unknown>] : (stores as Array<Readable<unknown>>);
	const auto = fn.length < 2;
	return readable(initial as T, (set, update) => {
		let started = false;
		const values: unknown[] = [];
		let pending = 0;
		let cleanup: (() => void) | void = undefined;

		const sync = () => {
			if (pending) return;
			if (typeof cleanup === 'function') cleanup();
			const call = fn as (values: unknown, set: (value: T) => void, update: (fn: Updater<T>) => void) => unknown;
			const result = call(single ? values[0] : values, set, update);
			if (auto) set(result as T);
			else cleanup = typeof result === 'function' ? (result as () => void) : undefined;
		};

		const unsubscribers = list.map((store, i) =>
			store.subscribe(
				(value) => {
					values[i] = value;
					pending &= ~(1 << i);
					if (started) sync();
				},
				() => {
					pending |= 1 << i;
				},
			),
		);

		started = true;
		sync();
		return function stop() {
			for (const unsubscribe of unsubscribers) unsubscribe();
			if (typeof cleanup === 'function') cleanup();
			started = false;
		};
	});
}

/** The store's value now. */
export function get<T>(store: Readable<T>): T {
	let value: T | undefined;
	store.subscribe((v) => (value = v))();
	return value as T;
}
