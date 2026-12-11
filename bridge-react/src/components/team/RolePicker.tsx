/**
 * The role picker of the team dialogs. Every role is listed; one the signed-in person may not assign stays in the list,
 * greyed, with Bridge's one-line reason under it ("Admins can't grant: Manage billing", "Only an Owner can make someone
 * Owner"). Bridge decides who may assign what and says why; this only shows it. The role the member has now stays
 * selectable.
 */
import type { AssignableRole } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

type RoleRow = Pick<AssignableRole, 'key' | 'name' | 'assignable' | 'reason'>;

export interface RolePickerProps {
	id: string;
	/** The roles as Bridge answered them (`team.roles.forAssigning`), plus any entry the dialog adds. */
	roles: readonly RoleRow[];
	value?: string;
	/** Called with the role chosen (Svelte's `bind:value`). */
	onValueChange?: (value: string) => void;
	/** The member's role now: selectable whatever Bridge says, since keeping it changes nothing. */
	current?: string | null;
	disabled?: boolean;
	labelledby?: string;
}

export function RolePicker({ id, roles, value = '', onValueChange, current = null, disabled = false, labelledby }: RolePickerProps) {
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(-1);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);

	const selectable = (role: RoleRow) => role.assignable || role.key === current;
	const chosen = roles.find((role) => role.key === value);

	function toggle() {
		if (disabled) return;
		const opening = !open;
		setOpen(opening);
		if (opening) setActive(Math.max(0, roles.findIndex((role) => role.key === value)));
	}

	function choose(role: RoleRow) {
		if (!selectable(role)) return;
		onValueChange?.(role.key);
		setOpen(false);
		button.current?.focus();
	}

	function move(step: 1 | -1) {
		if (roles.length === 0) return;
		let at = active;
		for (let tries = 0; tries < roles.length; tries++) {
			at = (at + step + roles.length) % roles.length;
			if (selectable(roles[at] as RoleRow)) break;
		}
		setActive(at);
	}

	function onkeydown(event: KeyboardEvent<HTMLElement>) {
		if (disabled) return;
		if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			toggle();
			return;
		}
		if (!open) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			move(event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			const role = roles[active];
			if (role !== undefined) choose(role);
		} else if (event.key === 'Escape') {
			// Close the list only, never the dialog around it.
			event.preventDefault();
			event.stopPropagation();
			setOpen(false);
		} else if (event.key === 'Tab') {
			setOpen(false);
		}
	}

	function onfocusout(event: FocusEvent<HTMLDivElement>) {
		if (root.current !== null && !root.current.contains(event.relatedTarget as Node | null)) setOpen(false);
	}

	return (
		<div className="bridge-role-picker" data-bridge-role-picker="" ref={root} onBlur={onfocusout}>
			<button
				id={id}
				ref={button}
				type="button"
				className="bridge-role-picker-button"
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-controls={`${id}-list`}
				aria-labelledby={labelledby === undefined ? undefined : `${labelledby} ${id}`}
				disabled={disabled}
				onClick={toggle}
				onKeyDown={onkeydown}
			>
				<span>{chosen?.name ?? value}</span>
				<span aria-hidden="true">▾</span>
			</button>
			{open ? (
				<ul id={`${id}-list`} className="bridge-role-picker-list" role="listbox" aria-labelledby={labelledby} tabIndex={-1} aria-activedescendant={active >= 0 ? `${id}-option-${active}` : undefined} onKeyDown={onkeydown}>
					{roles.map((role, at) => {
						const can = selectable(role);
						return (
							<li
								key={role.key}
								id={`${id}-option-${at}`}
								role="option"
								className="bridge-role-picker-option"
								aria-selected={role.key === value}
								aria-disabled={can ? undefined : 'true'}
								data-role={role.key}
								data-active={at === active ? '' : undefined}
								onClick={() => choose(role)}
								onMouseMove={() => {
									if (can) setActive(at);
								}}
							>
								<span className="bridge-role-picker-name">{role.name}</span>
								{role.key === value ? (
									<span className="bridge-role-picker-check" aria-hidden="true">
										✓
									</span>
								) : null}
								{!can && role.reason ? (
									<span className="bridge-role-picker-reason" data-bridge-role-reason="">
										{role.reason}
									</span>
								) : null}
							</li>
						);
					})}
				</ul>
			) : null}
		</div>
	);
}
