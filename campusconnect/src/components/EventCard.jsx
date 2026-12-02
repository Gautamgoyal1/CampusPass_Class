import { Link } from 'react-router-dom';
import { formatDate } from '../lib/events';
import Button from './Button';

export default function EventCard({ event, isRegistered, onToggle, pending, membershipLoading, disabled }) {
    const seatsLeft = Math.max(0, event.seats - event.registered);
    return <article className="event-card">
        <div className="event-card-top"><span className="event-category">{event.category}</span><time dateTime={event.date}>{formatDate(event.date)}</time></div>
        <h3><Link to={`/events/${event.id}`}>{event.title}</Link></h3>
        <p className="event-club">{event.club}</p>
        <div className="event-card-space"><p className={isRegistered ? 'registration-confirmed' : 'muted'}>{isRegistered ? 'You are registered' : seatsLeft ? 'Open for registration' : 'Registration full'}</p></div>
        <div className="event-card-footer"><span><strong>{seatsLeft}</strong> {seatsLeft === 1 ? 'place' : 'places'} left</span>
            {onToggle ? <Button variant={isRegistered ? 'secondary' : 'primary'} pending={pending} pendingLabel={isRegistered ? 'Reserving…' : 'Cancelling…'} disabled={disabled || membershipLoading || (!seatsLeft && !isRegistered)} onClick={() => onToggle(event.id)}>
                {membershipLoading ? 'Checking RSVP…' : isRegistered ? 'Cancel RSVP' : 'Reserve a place'}
            </Button> : <Link className="button button-secondary" to="/login">Sign in to RSVP</Link>}
        </div>
    </article>;
}
