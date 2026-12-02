import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useEvents } from '../hooks/useEvents';
import { filterEvents } from '../lib/events';
import EventCard from '../components/EventCard';
import Button from '../components/Button';
import { EmptyState, LoadingState, Notice, PendingNote } from '../components/Feedback';

const categories = ['All', 'Tech', 'Cultural', 'Sports'];

export default function Home() {
    const { user, loading: authLoading } = useAuth();
    const { events, myIds, loading, error, refresh, membershipLoading, membershipError,
        refreshMembership, pendingIds, notice, toggleRsvp } = useEvents();
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('All');
    const [view, setView] = useState('all');
    const onlyMine = Boolean(user) && view === 'mine';
    const filtered = filterEvents(events, search, category, onlyMine, myIds);

    function clearFilters() { setSearch(''); setCategory('All'); }
    return <main id="main-content" className="container">
        <section className="page-heading">
            <div><p className="eyebrow">Campus life / {user ? 'Your dashboard' : 'Events directory'}</p><h1>Make the most of campus.</h1><p>Discover events, meet your community, and find your next opportunity.</p></div>
            {user?.role === 'admin' ? <Link className="button button-primary" to="/create">Create event</Link> : <Link className="text-link" to="/predict">Explore the placement demo</Link>}
        </section>
        <section className="stats" aria-label="Event overview">
            <div className="stat"><span>Campus events</span><strong>{loading && !events.length ? '—' : events.length}</strong><p>Across all student clubs</p></div>
            <div className="stat"><span>Available places</span><strong>{loading && !events.length ? '—' : events.reduce((total, event) => total + Math.max(0, event.seats - event.registered), 0)}</strong><p>Find something that interests you</p></div>
            <div className="stat"><span>My registrations</span><strong>{user ? (membershipLoading || membershipError ? '—' : myIds.length) : '—'}</strong><p>{user ? 'Your campus commitments, in one place' : <Link to="/login">Sign in to manage your RSVPs</Link>}</p></div>
        </section>
        <section className="events-section" aria-labelledby="events-title">
            <div className="section-heading"><div><p className="eyebrow">Discover & participate</p><h2 id="events-title">{onlyMine ? 'My registrations' : 'Campus events'}</h2></div>
                <div className="view-switch" aria-label="Event view"><button aria-pressed={!onlyMine} onClick={() => setView('all')}>All events</button>{user && <button aria-pressed={onlyMine} onClick={() => setView('mine')}>My registrations</button>}</div>
            </div>
            <div className="filter-bar">
                <label className="search-field">Search events<input type="search" placeholder="Search by event or club" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <div className="category-control"><span className="field-label">Category</span><div className="category-filters" role="group" aria-label="Filter by category">{categories.map((item) => <button key={item} className="filter-button" aria-pressed={item === category} onClick={() => setCategory(item)}>{item}</button>)}</div></div>
                <Button variant="secondary" pending={loading} pendingLabel="Refreshing…" disabled={Boolean(pendingIds.length)} onClick={refresh}>Refresh events</Button>
            </div>
            <div className="results-summary" aria-live="polite"><span>{filtered.length} {filtered.length === 1 ? 'event' : 'events'}{onlyMine ? ' registered' : ' found'}</span>{(search || category !== 'All') && <button className="link-button" onClick={clearFilters}>Clear filters</button>}</div>
            {notice && <Notice kind={notice.kind}>{notice.message}</Notice>}
            {pendingIds.length > 0 && <PendingNote>Updating your registration.</PendingNote>}
            {membershipError && <Notice action={<Button variant="secondary" pending={membershipLoading} onClick={refreshMembership}>Retry registrations</Button>}>{membershipError}</Notice>}
            {error && <Notice action={<Button variant="secondary" pending={loading} onClick={refresh}>Try again</Button>}>{error}</Notice>}
            {loading && !events.length ? <LoadingState /> : onlyMine && membershipLoading ? <LoadingState title="Loading your registrations" /> : !filtered.length ? <EmptyState title={onlyMine ? 'No registrations to show' : 'No matching events'} action={(search || category !== 'All') && <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}>
                {onlyMine ? 'Browse all events and reserve a place when something catches your interest.' : 'Try a different search or category. New activities will appear here as clubs publish them.'}
            </EmptyState> : <section className="event-grid" aria-label={onlyMine ? 'Registered events' : 'Available events'}>{filtered.map((event) => <EventCard key={event.id} event={event} isRegistered={myIds.includes(event.id)} pending={pendingIds.includes(event.id)} membershipLoading={membershipLoading} disabled={Boolean(membershipError) || authLoading} onToggle={user ? toggleRsvp : null} />)}</section>}
        </section>
        <aside className="help-strip"><div><h2>A little preparation goes a long way.</h2><p>Try our placement prediction demo to explore how a model responds to different student profiles.</p></div><Link className="button button-secondary" to="/predict">Open predictor</Link></aside>
    </main>;
}
