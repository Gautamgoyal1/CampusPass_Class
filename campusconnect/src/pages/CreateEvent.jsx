import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createEvent } from '../api';
import { useEvents } from '../hooks/useEvents';
import { useSubmission } from '../hooks/useSubmission';
import Button from '../components/Button';
import { Notice, PendingNote } from '../components/Feedback';

const emptyForm = { title: '', club: '', category: 'Tech', date: '', seats: '' };

export default function CreateEvent() {
    const [form, setForm] = useState(emptyForm);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    const { pending, run } = useSubmission();
    const { upsertEvent } = useEvents();
    const navigate = useNavigate();

    function change(event) { setForm({ ...form, [event.target.name]: event.target.value }); setError(''); }
    function submit(event) {
        event.preventDefault();
        if (!form.title.trim() || !form.club.trim() || !form.date || !Number.isInteger(Number(form.seats)) || Number(form.seats) < 1) {
            setError('Complete all fields and use a whole number greater than zero for capacity.');
            return;
        }
        run(async () => {
            setError('');
            try {
                const created = await createEvent({ ...form, title: form.title.trim(), club: form.club.trim(), seats: Number(form.seats) });
                upsertEvent(created);
                navigate(`/events/${created.id}`);
            } catch (error) { setError(error.message); setUncertain(error.uncertain); }
        });
    }

    return <main id="main-content" className="container">
        <Link className="back-link" to="/">Back to events</Link>
        <section className="page-heading"><div><p className="eyebrow">Administration / Events</p><h1>Create a campus event</h1><p>Publish an activity for students to discover and join.</p></div></section>
        <div className="form-layout"><section className="panel"><h2>Event details</h2><p className="muted">All fields are required.</p>
            <form className="form" onSubmit={submit} aria-busy={pending}>
                <label>Event title<input name="title" placeholder="e.g. Introduction to robotics" value={form.title} onChange={change} required disabled={pending} /></label>
                <label>Organising club<input name="club" value={form.club} onChange={change} required disabled={pending} /></label>
                <div className="form-grid"><label>Category<select name="category" value={form.category} onChange={change} disabled={pending}><option>Tech</option><option>Cultural</option><option>Sports</option></select></label><label>Event date<input type="date" name="date" value={form.date} onChange={change} required disabled={pending} /></label></div>
                <label>Total capacity<input type="number" name="seats" min="1" step="1" value={form.seats} onChange={change} required disabled={pending} /><span className="field-hint">The maximum number of students who can reserve a place.</span></label>
                {error && <Notice>{error}{uncertain && <p><Link to="/">Check the events directory</Link> before submitting again.</p>}</Notice>}
                <div className="button-row"><Button type="submit" pending={pending} pendingLabel="Publishing…" disabled={uncertain}>Publish event</Button><Link className="button button-secondary" to="/">Cancel</Link></div>
                {pending && <PendingNote>Publishing your event.</PendingNote>}
            </form>
        </section><aside className="form-aside"><p className="eyebrow">Before you publish</p><h2>Make the essentials clear.</h2><p>Use a descriptive title, choose the right category, and confirm the date and capacity with your club.</p><p>Once published, the event will appear in the campus directory and students can reserve a place.</p></aside></div>
    </main>;
}
