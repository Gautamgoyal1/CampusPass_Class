export class ApiError extends Error {
    constructor(message, status = 0, uncertain = false) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.uncertain = uncertain;
    }
}

function errorMessage(body, fallback) {
    if (Array.isArray(body?.detail)) {
        return body.detail.map((detail) => `${detail.loc.at(-1)}: ${detail.msg}`).join('. ');
    }
    return body?.error || (typeof body?.detail === 'string' && body.detail) || fallback;
}

// One bounded request. Writes are never retried automatically: a timed-out write
// may already have succeeded on the server.
export async function fetchJson(url, options = {}, timeoutMs = 75000) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const mutation = options.method && options.method !== 'GET';
    try {
        const response = await fetch(url, { ...options, signal });
        const text = await response.text();
        let body;
        try {
            body = text ? JSON.parse(text) : null;
        } catch {
            throw new ApiError('The service returned an unexpected response. Please try again.', response.status, mutation);
        }
        if (!response.ok) {
            throw new ApiError(errorMessage(body, `Request failed (${response.status}). Please try again.`), response.status, Boolean(mutation && response.status >= 500));
        }
        return body;
    } catch (error) {
        if (timeout.aborted) {
            throw new ApiError(mutation
                ? 'The service did not respond in time. Your action may have completed; refresh before trying again.'
                : 'The service did not respond in time. Please try again.', 0, mutation);
        }
        if (error instanceof ApiError || options.signal?.aborted) throw error;
        throw new ApiError(mutation
            ? 'Connection lost. Your action may have completed; refresh to check its status.'
            : 'Could not reach the service. Check your connection and try again.', 0, mutation);
    }
}

// Share concurrent reads, not responses indefinitely. A generation prevents a
// request started before a mutation from repopulating the cache afterwards.
export function createReadCache() {
    const entries = new Map();
    return {
        read(key, load, ttl = 0) {
            const current = entries.get(key);
            if (current && (current.pending || current.expires > Date.now())) return current.promise;
            const entry = { pending: true, expires: 0 };
            entry.promise = Promise.resolve().then(load).then((value) => {
                entry.pending = false;
                entry.expires = Date.now() + ttl;
                if (!ttl && entries.get(key) === entry) entries.delete(key);
                return value;
            }, (error) => {
                if (entries.get(key) === entry) entries.delete(key);
                throw error;
            });
            entries.set(key, entry);
            return entry.promise;
        },
        clear() { entries.clear(); },
    };
}
