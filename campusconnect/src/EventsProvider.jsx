import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getEvents, getMyRsvps, rsvpEvent, cancelRsvp, invalidateReads } from './api';
import { EventsContext } from './contexts';
import { useAuth } from './hooks/useAuth';
import { mergeEventSnapshot, optimisticRsvp } from './lib/events';

export function EventsProvider({ children }) {
    const { pathname } = useLocation();
    const needsEvents = pathname === '/' || pathname.startsWith('/events/') || pathname === '/create';
    const { user, loading: authLoading } = useAuth();
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [membership, setMembership] = useState({ owner: null, ids: [], loading: false, error: '' });
    const [pendingIds, setPendingIds] = useState([]);
    const [notice, setNotice] = useState(null);
    const locks = useRef(new Set());
    const refreshLock = useRef(false);
    const membershipLock = useRef(false);
    const eventRevision = useRef(0);
    const eventChanges = useRef(new Map());
    const owner = user?.id ?? null;
    const ownerRef = useRef(owner);
    useEffect(() => { ownerRef.current = owner; }, [owner]);

    const applySnapshot = useCallback((list, revision) => {
        const changed = new Set([...eventChanges.current].filter(([, version]) => version > revision).map(([id]) => id));
        setEvents((current) => mergeEventSnapshot(current, list, changed));
    }, []);
    const markChanged = useCallback((id) => {
        eventChanges.current.set(Number(id), ++eventRevision.current);
    }, []);

    async function refresh() {
        if (refreshLock.current || locks.current.size) return;
        refreshLock.current = true;
        const revision = eventRevision.current;
        setLoading(true);
        setError('');
        invalidateReads();
        try {
            const list = await getEvents();
            applySnapshot(list, revision);
        } catch (error) {
            setError(error.message);
        } finally {
            refreshLock.current = false;
            setLoading(false);
        }
    }

    useEffect(() => {
        if (!needsEvents) return;
        let active = true;
        const revision = eventRevision.current;
        getEvents().then((list) => {
            if (active) applySnapshot(list, revision);
        }).catch((error) => { if (active) setError(error.message); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [needsEvents, applySnapshot]);

    useEffect(() => {
        if (authLoading || !needsEvents) return;
        let active = true;
        setNotice(null);
        if (!owner) { setMembership({ owner: null, ids: [], loading: false, error: '' }); return; }
        setMembership({ owner, ids: [], loading: true, error: '' });
        getMyRsvps().then((mine) => {
            if (active) setMembership({ owner, ids: mine.map((event) => event.id), loading: false, error: '' });
        }).catch((error) => {
            if (active) setMembership({ owner, ids: [], loading: false, error: error.message });
        });
        return () => { active = false; };
    }, [owner, authLoading, needsEvents]);

    const myIds = membership.owner === owner ? membership.ids : [];
    const membershipLoading = authLoading || membership.owner !== owner || membership.loading;
    const membershipError = membership.owner === owner ? membership.error : '';

    async function toggleRsvp(id) {
        if (!owner || membershipLoading || membershipError || locks.current.has(id)) return;
        const previous = events.find((event) => event.id === id);
        if (!previous) return;
        const wasRegistered = myIds.includes(id);
        if (!wasRegistered && previous.registered >= previous.seats) return;
        locks.current.add(id);
        setPendingIds([...locks.current]);
        setNotice(null);
        markChanged(id);
        setEvents((list) => list.map((event) => event.id === id ? optimisticRsvp(event, wasRegistered) : event));
        setMembership((state) => ({ ...state, ids: wasRegistered ? state.ids.filter((value) => value !== id) : [...state.ids, id] }));
        const requestOwner = owner;
        try {
            const updated = await (wasRegistered ? cancelRsvp(id) : rsvpEvent(id));
            markChanged(id);
            setEvents((list) => list.map((event) => event.id === id ? updated : event));
            if (ownerRef.current === requestOwner) setNotice({ kind: 'success', message: wasRegistered ? 'Your RSVP has been cancelled.' : 'Your place is confirmed.' });
        } catch (error) {
            markChanged(id);
            setEvents((list) => list.map((event) => event.id === id ? previous : event));
            if (ownerRef.current === requestOwner) {
                setMembership((state) => ({ ...state, ids: wasRegistered ? [...new Set([...state.ids, id])] : state.ids.filter((value) => value !== id) }));
                setNotice({ kind: 'error', message: error.message });
                // Failed or uncertain writes need reconciliation, never automatic resubmission.
                invalidateReads();
                const [list, mine] = await Promise.allSettled([getEvents(), getMyRsvps()]);
                if (ownerRef.current === requestOwner) {
                    markChanged(id);
                    if (list.status === 'fulfilled') setEvents((current) => current.map((event) => event.id === id ? (list.value.find((fresh) => fresh.id === id) || event) : event));
                    if (mine.status === 'fulfilled') setMembership((state) => ({ ...state, ids: mine.value.some((event) => event.id === id) ? [...new Set([...state.ids, id])] : state.ids.filter((value) => value !== id) }));
                    else setMembership((state) => ({ ...state, error: 'Refresh your registrations before making another change.' }));
                }
            }
        } finally {
            locks.current.delete(id);
            setPendingIds([...locks.current]);
        }
    }

    const removeEvent = useCallback((id) => { markChanged(id); setEvents((list) => list.filter((event) => event.id !== Number(id))); }, [markChanged]);
    const upsertEvent = useCallback((event) => {
        markChanged(event.id);
        setEvents((list) => list.some((item) => item.id === event.id) ? list.map((item) => item.id === event.id ? event : item) : [...list, event]);
    }, [markChanged]);

    async function refreshMembership() {
        if (membershipLock.current || !owner) return;
        membershipLock.current = true;
        const requestOwner = owner;
        setMembership((state) => ({ ...state, loading: true, error: '' }));
        try {
            const mine = await getMyRsvps();
            if (ownerRef.current === requestOwner) setMembership({ owner, ids: mine.map((event) => event.id), loading: false, error: '' });
        } catch (error) {
            if (ownerRef.current === requestOwner) setMembership((state) => ({ ...state, loading: false, error: error.message }));
        } finally {
            membershipLock.current = false;
        }
    }

    return <EventsContext.Provider value={{ events, myIds, loading, error, refresh, refreshMembership,
        membershipLoading, membershipError, pendingIds, notice, toggleRsvp, removeEvent, upsertEvent }}>
        {children}
    </EventsContext.Provider>;
}
