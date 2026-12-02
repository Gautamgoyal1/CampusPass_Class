import { useEffect, useRef, useState } from 'react';
import { AuthContext } from './contexts';
import {
    getToken,
    saveToken,
    clearToken,
    loginUser,
    registerUser,
    getMe
} from './api';

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(() => Boolean(getToken()));
    const [sessionError, setSessionError] = useState('');
    const generation = useRef(0);

    async function restore() {
        const current = ++generation.current;
        const token = getToken();
        setLoading(true);
        setSessionError('');
        if (!token) { setLoading(false); return; }
        try {
            const me = await getMe();
            if (current === generation.current && token === getToken()) setUser(me);
        } catch (error) {
            if (current !== generation.current) return;
            if (error.status === 401) clearToken();
            else setSessionError('We could not verify your session. Please retry or sign in again.');
        } finally {
            if (current === generation.current) setLoading(false);
        }
    }

    // When the app starts: if a token is saved, ask the server who it belongs to
    useEffect(() => {
        const token = getToken();
        if (!token) return;
        const current = ++generation.current;
        getMe().then((me) => {
            if (current === generation.current && token === getToken()) setUser(me);
        }).catch((error) => {
            if (current !== generation.current) return;
            if (error.status === 401) clearToken();
            else setSessionError('We could not verify your session. Please retry or sign in again.');
        }).finally(() => { if (current === generation.current) setLoading(false); });
        return () => { generation.current += 1; };
    }, []);

    async function login(email, password) {
        const current = ++generation.current;
        const data = await loginUser({ email, password });
        if (current !== generation.current) return;
        saveToken(data.token);
        setUser(data.user);
        setSessionError('');
        setLoading(false);
    }

    async function register(name, email, password) {
        const current = ++generation.current;
        const data = await registerUser({ name, email, password });
        if (current !== generation.current) return;
        saveToken(data.token);
        setUser(data.user);
        setSessionError('');
        setLoading(false);
    }

    function logout() {
        generation.current += 1;
        clearToken();
        setUser(null);
        setLoading(false);
        setSessionError('');
    }

    return (
        <AuthContext.Provider
            value={{ user, loading, sessionError, retrySession: restore, login, register, logout }}
        >
            {children}
        </AuthContext.Provider>
    );
}
