import { ApiError, createReadCache, fetchJson } from './lib/http';

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const ML_URL = (import.meta.env.VITE_ML_URL || '').replace(/\/+$/, '');
const TOKEN_KEY = 'campus_token';
const reads = createReadCache();

export function invalidateReads() { reads.clear(); }

export function getToken() {
    return localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token) {
    invalidateReads();
    localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
    invalidateReads();
    localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}, authenticate = true) {
    if (!API_URL) throw new ApiError('The API connection is not configured. Set VITE_API_URL.');
    const token = getToken();
    const headers = { ...(options.headers || {}) };

    if (authenticate && token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetchJson(`${API_URL}${path}`, {
        ...options,
        headers
    });

}

function sendJson(method, body) {
    return {
        method,
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
    };
}

// Events
export const getEvents = () => reads.read('events', () => request('/events', {}, false), 30000);

export const getEvent = (id) => reads.read(`event:${id}`, () => request(`/events/${id}`, {}, false));

async function mutate(path, options) {
    invalidateReads();
    try { return await request(path, options); }
    finally { invalidateReads(); }
}

export const createEvent = (event) =>
    mutate('/events', sendJson('POST', event));

export const deleteEvent = (id) =>
    mutate(`/events/${id}`, { method: 'DELETE' });

// RSVPs
export const rsvpEvent = (id) =>
    mutate(`/events/${id}/rsvp`, { method: 'POST' });

export const cancelRsvp = (id) =>
    mutate(`/events/${id}/rsvp`, { method: 'DELETE' });

export const getMyRsvps = () =>
    reads.read(`rsvps:${getToken()}`, () => request('/users/me/rsvps'));

// Auth
export const registerUser = (data) =>
    request('/auth/register', sendJson('POST', data), false);

export const loginUser = (data) =>
    request('/auth/login', sendJson('POST', data), false);

export const getMe = () => reads.read(`me:${getToken()}`, () => request('/auth/me'));

export function predictPlacement(features, signal) {
    if (!ML_URL) return Promise.reject(new ApiError('The prediction service is not configured. Set VITE_ML_URL.'));
    return fetchJson(`${ML_URL}/predict`, { ...sendJson('POST', features), signal });
}
