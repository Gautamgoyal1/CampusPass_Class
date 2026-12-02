export function optimisticRsvp(event, registered) {
    return { ...event, registered: Math.max(0, event.registered + (registered ? -1 : 1)) };
}

// A directory read can finish after a reservation, creation or deletion. Keep
// those newer local changes while still filling in the rest of the directory.
export function mergeEventSnapshot(current, incoming, changedIds) {
    const currentById = new Map(current.map((event) => [event.id, event]));
    const incomingIds = new Set(incoming.map((event) => event.id));
    return [
        ...incoming.flatMap((event) => changedIds.has(event.id) ? (currentById.has(event.id) ? [currentById.get(event.id)] : []) : [event]),
        ...current.filter((event) => changedIds.has(event.id) && !incomingIds.has(event.id)),
    ];
}

export function filterEvents(events, search, category, onlyMine, myIds) {
    const query = search.trim().toLowerCase();
    return events.filter((event) =>
        (!query || `${event.title} ${event.club}`.toLowerCase().includes(query)) &&
        (category === 'All' || event.category === category) &&
        (!onlyMine || myIds.includes(event.id))
    );
}

export function formatDate(date) {
    return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' })
        .format(new Date(`${date}T12:00:00`));
}
