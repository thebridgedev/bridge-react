/**
 * The workspace's activity (TBP-73): what happened in it and who did it, newest first, from Bridge's audit log. Bridge
 * decides what each person sees: the whole workspace for those whose role reads its audit log (by default Owner and
 * Admin), else only their own activity. The title says which, from Bridge's answer; nothing here reads a role or a
 * privilege. Read only. "Show more" pages back through the log. A person filter (also a click on a name), a date range
 * and Export CSV narrow and take out what is shown (TBP-1098).
 */
import type { ActivityEvent, ActivityScope, Member, Role } from '@nebulr-group/bridge-auth-core';
import { useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage } from '../../core/i18n.js';
import { resource } from '../../core/stores.js';
import { useMe, useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { activityCsv, activitySearch, activityWhen, dayEnd, dayStart } from './activity.js';
import { whatOf, whoOf, type WordsLookup } from './activity-words.js';

export interface ActivityListProps extends HTMLAttributes<HTMLDivElement> {
	onError?: (error: unknown) => void;
}

const PAGE = 50;

const nameOf = (member: Member) => [member.user.firstName, member.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || member.user.email;

interface Filters {
	search: string;
	person: string;
	fromDay: string;
	toDay: string;
}

export function ActivityList({ onError, ...rest }: ActivityListProps) {
	const t = useTranslator();

	// Names for the people and roles the log names. Someone who may not list the team sees names from the events alone.
	const peopleStore = useMemo(() => resource<readonly Member[]>((client) => client.team.members.list({ limit: 500 }).catch(() => []), ['accounts.']), []);
	const rolesStore = useMemo(() => resource<readonly Role[]>((client) => client.team.roles.list().catch(() => []), ['accounts.']), []);
	const people = useStore(peopleStore);
	const roles = useStore(rolesStore);
	const self = useMe();

	const [filters, setFilters] = useState<Filters>({ search: '', person: '', fromDay: '', toDay: '' });
	const [exporting, setExporting] = useState(false);
	const [rows, setRows] = useState<ActivityEvent[]>([]);
	const [next, setNext] = useState<string | null>(null);
	const [scope, setScope] = useState<ActivityScope | null>(null);
	const [loading, setLoading] = useState(true);
	const [more, setMore] = useState(false);
	const [failure, setFailure] = useState<unknown>(null);
	const [asked, setAsked] = useState('');
	const run = useRef(0);
	// What the next load reads: the newest filters, the rows and cursor so far, the people for the search.
	const latest = useRef({ filters, rows, next, people: people.value });
	latest.current = { ...latest.current, rows, next, people: people.value };

	const lookup: WordsLookup = {
		person: (id) => {
			const member = (people.value ?? []).find((each) => each.user.id === id);
			if (member) return nameOf(member);
			const mine = self.value;
			if (mine && mine.id === id) return [mine.firstName, mine.lastName].filter((part) => part && part.trim() !== '').join(' ') || mine.email;
			return null;
		},
		role: (key) => (roles.value ?? []).find((each) => each.key === key)?.name ?? null,
	};

	/** The filters as Bridge takes them: the search, one person, and whole days in the reader's own time. */
	function asking(): { search: string | undefined; person?: string; from?: string; to?: string } {
		const { search, person, fromDay, toDay } = latest.current.filters;
		const from = dayStart(fromDay);
		const to = dayEnd(toDay);
		return {
			search: activitySearch(search, latest.current.people ?? []),
			...(person === '' ? {} : { person }),
			...(from === undefined ? {} : { from }),
			...(to === undefined ? {} : { to }),
		};
	}

	const choices = [...(people.value ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

	function change(patch: Partial<Filters>) {
		const nextFilters = { ...latest.current.filters, ...patch };
		latest.current.filters = nextFilters;
		setFilters(nextFilters);
	}

	/** A click on a person's name keeps only their activity. */
	function onlyPerson(id: string) {
		change({ person: id });
		void load(false);
	}

	async function load(append: boolean) {
		const mine = ++run.current;
		const query = asking();
		if (append) setMore(true);
		else setLoading(true);
		try {
			const page = await getBridge().activity.list({ limit: PAGE, ...query, cursor: append ? (latest.current.next ?? undefined) : undefined });
			if (mine !== run.current) return;
			setRows(append ? [...latest.current.rows, ...page.events] : [...page.events]);
			setNext(page.next);
			setScope(page.scope);
			setAsked([query.search, query.person, query.from, query.to].filter(Boolean).join(' '));
			setFailure(null);
		} catch (error) {
			if (mine !== run.current) return;
			setFailure(error);
			onError?.(error);
		} finally {
			if (mine === run.current) {
				setLoading(false);
				setMore(false);
			}
		}
	}

	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	function onSearch(value: string) {
		change({ search: value });
		clearTimeout(timer.current);
		timer.current = setTimeout(() => void load(false), 250);
	}

	/** Everything the filters keep, as a CSV file the browser saves: every page, up to 5,000 rows. */
	async function exportCsv() {
		setExporting(true);
		try {
			const query = asking();
			const all: ActivityEvent[] = [];
			let cursor: string | undefined;
			do {
				const page = await getBridge().activity.list({ limit: 100, ...query, cursor });
				all.push(...page.events);
				cursor = page.next ?? undefined;
			} while (cursor !== undefined && all.length < 5000);
			const csv = activityCsv(all, (event) => whoOf(event, lookup), (event) => whatOf(event, lookup));
			const link = document.createElement('a');
			link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
			link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		} catch (error) {
			setFailure(error);
			onError?.(error);
		} finally {
			setExporting(false);
		}
	}

	useEffect(() => {
		void load(false);
		return () => clearTimeout(timer.current);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const { search, person, fromDay, toDay } = filters;
	return (
		<div data-bridge-team-activity="" data-scope={scope ?? undefined} {...rest}>
			<div className="bridge-team-users-header">
				<h3 className="bridge-team-users-title">{scope === null ? t('team.activity.heading') : scope === 'own' ? t('team.activity.own') : t('team.activity.workspace')}</h3>
				<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-activity-export="" disabled={exporting || rows.length === 0} onClick={() => void exportCsv()}>
					{exporting ? t('team.activity.exporting') : t('team.activity.export')}
				</button>
			</div>

			<div className="bridge-team-activity-filters">
				<div className="bridge-team-form-group bridge-team-activity-search">
					<label htmlFor="bridge-activity-search">{t('team.activity.search')}</label>
					<input id="bridge-activity-search" type="search" className="bridge-input" data-bridge-activity-search="" placeholder={t('team.activity.searchPlaceholder')} value={search} onChange={(e) => onSearch(e.currentTarget.value)} />
				</div>
				<div className="bridge-team-form-group">
					<label htmlFor="bridge-activity-person">{t('team.activity.person')}</label>
					<select
						id="bridge-activity-person"
						className="bridge-input"
						data-bridge-activity-person=""
						value={person}
						onChange={(e) => {
							change({ person: e.currentTarget.value });
							void load(false);
						}}
					>
						<option value="">{t('team.activity.everyone')}</option>
						{choices.map((member) => (
							<option key={member.user.id} value={member.user.id}>
								{nameOf(member)}
							</option>
						))}
					</select>
				</div>
				<div className="bridge-team-form-group">
					<label htmlFor="bridge-activity-from">{t('team.activity.from')}</label>
					<input
						id="bridge-activity-from"
						type="date"
						className="bridge-input"
						data-bridge-activity-from=""
						value={fromDay}
						max={toDay || undefined}
						onChange={(e) => {
							change({ fromDay: e.currentTarget.value });
							void load(false);
						}}
					/>
				</div>
				<div className="bridge-team-form-group">
					<label htmlFor="bridge-activity-to">{t('team.activity.to')}</label>
					<input
						id="bridge-activity-to"
						type="date"
						className="bridge-input"
						data-bridge-activity-to=""
						value={toDay}
						min={fromDay || undefined}
						onChange={(e) => {
							change({ toDay: e.currentTarget.value });
							void load(false);
						}}
					/>
				</div>
			</div>

			{failure ? (
				<div className="bridge-team-alert">
					<Alert variant="error">{errorMessage(failure, t)}</Alert>
				</div>
			) : null}

			{loading && rows.length === 0 ? (
				<div className="bridge-team-loading">
					<Spinner size={32} />
					<span>{t('team.activity.loading')}</span>
				</div>
			) : !failure && rows.length === 0 ? (
				<div className="bridge-team-empty">
					<p>{asked ? t('team.activity.noMatch') : t('team.activity.empty')}</p>
				</div>
			) : rows.length > 0 ? (
				<>
					<div className="bridge-team-table-wrapper">
						<table className="bridge-team-table">
							<thead>
								<tr>
									<th>{t('team.activity.when')}</th>
									<th>{t('team.activity.who')}</th>
									<th>{t('team.activity.what')}</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((event) => (
									<tr key={event.id} data-activity-type={event.type}>
										<td>
											<span className="bridge-team-user-email">{activityWhen(event.time)}</span>
										</td>
										<td>
											{event.actor?.kind === 'person' && event.actor.id && event.actor.id !== person ? (
												<button type="button" className="bridge-team-user-name bridge-team-activity-person" data-bridge-activity-who="" title={t('team.activity.onlyPerson')} onClick={() => onlyPerson(event.actor!.id!)}>
													{whoOf(event, lookup)}
												</button>
											) : (
												<div className="bridge-team-user-name">{whoOf(event, lookup)}</div>
											)}
										</td>
										<td>{whatOf(event, lookup)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					{next !== null ? (
						<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-team-more="" disabled={more} onClick={() => void load(true)}>
							{more ? t('team.activity.loadingMore') : t('team.showMore')}
						</button>
					) : null}
				</>
			) : null}
		</div>
	);
}
