import { useEffect, useState } from 'react';

export function Notice({ kind = 'error', children, action }) {
    return <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
        <div>{children}</div>{action}
    </div>;
}

export function PendingNote({ children = 'Please wait while we connect to the service.' }) {
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setSlow(true), 8000);
        return () => clearTimeout(timer);
    }, []);
    return <p className="pending-note" role="status">
        {slow ? 'This is taking longer than usual. The service may be starting; keep this page open.' : children}
    </p>;
}

export function LoadingState({ title = 'Loading events', children }) {
    return <section className="empty-state" aria-busy="true">
        <h2>{title}</h2><PendingNote>{children}</PendingNote>
    </section>;
}

export function EmptyState({ title, children, action }) {
    return <section className="empty-state"><h2>{title}</h2><p>{children}</p>{action}</section>;
}
