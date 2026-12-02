import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { getEvent, deleteEvent } from '../api';
import { useAuth } from '../hooks/useAuth';
import { useEvents } from '../hooks/useEvents';
import { useSubmission } from '../hooks/useSubmission';
import { formatDate } from '../lib/events';
import Button from '../components/Button';
import { LoadingState, Notice, PendingNote } from '../components/Feedback';

export default function EventDetails() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { events, myIds, membershipLoading, membershipError, pendingIds, notice,
        toggleRsvp, upsertEvent, removeEvent } = useEvents();
    const [failure, setFailure] = useState(null);
    const [retry, setRetry] = useState(0);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const { pending: deleting, run } = useSubmission();
    const event = events.find((item) => item.id === Number(id));
    const hasEvent = Boolean(event);
    const error = failure?.id === id ? failure.message : '';

    useEffect(() => {
        if (hasEvent) return;
        let active = true;
        getEvent(id).then((data) => { if (active) upsertEvent(data); })
            .catch((error) => { if (active) setFailure({ id, message: error.message }); });
        return () => { active = false; };
    }, [id, retry, hasEvent, upsertEvent]);

    function handleDelete() {
        run(async () => {
            setFailure(null);
            try { await deleteEvent(id); removeEvent(id); navigate('/'); }
            catch (error) { setFailure({ id, message: error.message }); setConfirmDelete(false); }
        });
    }

    if (!event) return <main id="main-content" className="container">
        <Link className="back-link" to="/">Back to events</Link>
        {error ? <Notice action={<Button variant="secondary" onClick={() => { setFailure(null); setRetry(retry + 1); }}>Try again</Button>}>{error}</Notice> : <LoadingState title="Loading event details" />}
    </main>;

    const registered = myIds.includes(event.id);
    const pending = pendingIds.includes(event.id);
    const places = Math.max(0, event.seats - event.registered);
    return <main id="main-content" className="container">
        <Link className="back-link" to="/">Back to events</Link>
        <div className="detail-layout">
            <article className="panel event-detail">
                <p className="eyebrow">Campus events / {event.category}</p><h1>{event.title}</h1>
                <p className="lead">Organised by {event.club}</p>
                <dl className="detail-facts"><div><dt>Event date</dt><dd><time dateTime={event.date}>{formatDate(event.date)}</time></dd></div><div><dt>Organising club</dt><dd>{event.club}</dd></div><div><dt>Category</dt><dd>{event.category}</dd></div><div><dt>Capacity</dt><dd>{event.seats} places</dd></div></dl>
                <section className="detail-note"><h2>Join your campus community</h2><p>Reserve a place to add this event to your registrations. If your plans change, cancel your RSVP so another student can attend.</p></section>
            </article>
            <aside className="panel registration-panel"><p className="eyebrow">Registration</p><h2>{registered ? 'Your place is reserved' : places ? 'Be part of it.' : 'This event is full'}</h2><p className="muted">{event.registered} of {event.seats} places reserved</p>
                <div className="capacity-track" role="progressbar" aria-label="Places reserved" aria-valuemin={0} aria-valuemax={event.seats} aria-valuenow={event.registered}><span style={{ width: `${Math.min(100, event.registered / event.seats * 100)}%` }} /></div>
                {user ? <Button variant={registered ? 'secondary' : 'primary'} pending={pending} pendingLabel={registered ? 'Reserving…' : 'Cancelling…'} disabled={deleting || membershipLoading || Boolean(membershipError) || (!places && !registered)} onClick={() => toggleRsvp(event.id)}>{membershipLoading ? 'Checking RSVP…' : registered ? 'Cancel RSVP' : 'Reserve a place'}</Button> : <Link className="button button-primary" to="/login" state={{ from: `/events/${id}` }}>Sign in to RSVP</Link>}
                {pending && <PendingNote>Updating your registration.</PendingNote>}
                {membershipError && <Notice>{membershipError}</Notice>}
                {notice && <Notice kind={notice.kind}>{notice.message}</Notice>}
                {error && <Notice>{error}</Notice>}
                {user?.role === 'admin' && <section className="admin-actions"><h3>Event administration</h3><p className="muted">Deleting an event also removes its registrations.</p>
                    {confirmDelete ? <><p>Delete this event permanently?</p><div className="button-row"><Button variant="danger" pending={deleting} pendingLabel="Deleting…" onClick={handleDelete}>Confirm deletion</Button><Button variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>Keep event</Button></div></> : <Button variant="danger" disabled={pending} onClick={() => setConfirmDelete(true)}>Delete event</Button>}
                    {deleting && <PendingNote>Deleting the event.</PendingNote>}
                </section>}
            </aside>
        </div>
    </main>;
}
