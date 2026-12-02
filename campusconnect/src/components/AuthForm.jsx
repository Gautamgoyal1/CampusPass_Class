import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useSubmission } from '../hooks/useSubmission';
import Button from './Button';
import { Notice, PendingNote } from './Feedback';

export default function AuthForm({ register = false }) {
    const auth = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [form, setForm] = useState({ name: '', email: '', password: '' });
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    const { pending, run } = useSubmission();

    function change(event) { setForm({ ...form, [event.target.name]: event.target.value }); setError(''); }
    function submit(event) {
        event.preventDefault();
        run(async () => {
            setError('');
            try {
                if (register) await auth.register(form.name.trim(), form.email.trim(), form.password);
                else await auth.login(form.email.trim(), form.password);
                const from = location.state?.from;
                navigate(typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/', { replace: true });
            } catch (error) {
                setError(error.message);
                // A registration could have reached the server even after a timeout.
                setUncertain(register && error.uncertain);
            }
        });
    }

    return <main id="main-content" className="container auth-layout">
        <section className="auth-intro">
            <p className="eyebrow">CampusPass / Student access</p>
            <h1>{register ? 'Your campus, connected.' : 'Welcome back.'}</h1>
            <p>One place to explore campus events, manage your registrations, and prepare for what comes next.</p>
            <dl className="intro-list">
                <div><dt>Discover</dt><dd>Find activities from clubs across campus.</dd></div>
                <div><dt>Participate</dt><dd>Reserve a place and manage your RSVPs.</dd></div>
                <div><dt>Prepare</dt><dd>Explore the placement prediction demo.</dd></div>
            </dl>
            <Link to="/">Browse events without signing in</Link>
        </section>
        <section className="panel auth-panel" aria-labelledby="auth-title">
            <p className="eyebrow">{register ? 'Get started' : 'Student & staff portal'}</p>
            <h2 id="auth-title">{register ? 'Create your account' : 'Sign in to CampusPass'}</h2>
            <p className="muted">{register ? 'Use your details to register for campus activities.' : 'Enter your account details to continue.'}</p>
            <form className="form" onSubmit={submit} aria-busy={pending}>
                {register && <label>Full name<input name="name" autoComplete="name" value={form.name} onChange={change} required disabled={pending} /></label>}
                <label>Email address<input name="email" type="email" autoComplete="email" value={form.email} onChange={change} required disabled={pending} /></label>
                <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined} value={form.password} onChange={change} required disabled={pending} />
                    {register && <span className="field-hint">Use at least 8 characters.</span>}
                </label>
                {error && <Notice>{error}{uncertain && <p>Your account may already exist. <Link to="/login">Try signing in</Link> before registering again.</p>}</Notice>}
                <Button type="submit" pending={pending} pendingLabel={register ? 'Creating account…' : 'Signing in…'} disabled={uncertain}>
                    {register ? 'Create account' : 'Sign in'}
                </Button>
                {pending && <PendingNote>{register ? 'Creating your account securely.' : 'Checking your account details.'}</PendingNote>}
            </form>
            <p className="auth-switch">{register ? 'Already have an account?' : 'New to CampusPass?'}{' '}
                <Link to={register ? '/login' : '/register'} state={location.state}>{register ? 'Sign in' : 'Create an account'}</Link>
            </p>
        </section>
    </main>;
}
