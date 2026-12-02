import { useRef, useState } from 'react';

// The ref closes the gap before React paints disabled=true on a rapid second click.
export function useSubmission() {
    const running = useRef(false);
    const [pending, setPending] = useState(false);
    async function run(action) {
        if (running.current) return;
        running.current = true;
        setPending(true);
        try { return await action(); }
        finally { running.current = false; setPending(false); }
    }
    return { pending, run };
}
