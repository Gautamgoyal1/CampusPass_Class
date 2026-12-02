import { Suspense, lazy } from 'react';
import { Routes, Route, Link, NavLink, useNavigate } from 'react-router-dom';
import Home from './pages/Home';
import ProtectedRoute from './components/ProtectedRoute';
import { EmptyState, LoadingState, Notice } from './components/Feedback';
import Button from './components/Button';
import { useAuth } from './hooks/useAuth';

const EventDetails = lazy(() => import('./pages/EventDetails'));
const CreateEvent = lazy(() => import('./pages/CreateEvent'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Predict = lazy(() => import('./pages/Predict'));

export default function App() {
    const { user, loading, logout, sessionError, retrySession } = useAuth();
    const navigate = useNavigate();
    return <>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <header className="site-header">
            <div className="nav-shell">
                <Link className="brand" to="/" aria-label="CampusPass home">Campus<span>Pass</span></Link>
                <nav className="primary-nav" aria-label="Main navigation">
                    <NavLink to="/" end>Events</NavLink>
                    <NavLink to="/predict">Placement Predictor</NavLink>
                    {user?.role === 'admin' && <NavLink to="/create">Create event</NavLink>}
                </nav>
                <div className="account-nav">
                    {loading ? <span className="muted" role="status">Checking session…</span> : user ? <>
                        <div className="account-name"><span>{user.name}</span><small>{user.role === 'admin' ? 'Administrator' : 'Student'}</small></div>
                        <Button variant="secondary" onClick={() => { logout(); navigate('/'); }}>Sign out</Button>
                    </> : <><NavLink to="/login">Sign in</NavLink><Link className="button button-primary" to="/register">Create account</Link></>}
                </div>
            </div>
        </header>
        {sessionError && <div className="container session-notice"><Notice action={<Button variant="secondary" onClick={retrySession}>Retry session</Button>}>{sessionError}</Notice></div>}
        <Suspense fallback={<main id="main-content" className="container"><LoadingState title="Loading page" /></main>}>
            <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/events/:id" element={<EventDetails />} />
                <Route path="/create" element={<ProtectedRoute role="admin"><CreateEvent /></ProtectedRoute>} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/predict" element={<Predict />} />
                <Route path="*" element={<main id="main-content" className="container"><EmptyState title="Page not found" action={<Link className="button button-secondary" to="/">Back to events</Link>}>This page may have moved. Return to campus events to continue.</EmptyState></main>} />
            </Routes>
        </Suspense>
        <footer className="site-footer"><div className="container footer-inner"><span>CampusPass</span><p>Events, participation, and student opportunities.</p><Link to="/predict">Placement demo</Link></div></footer>
    </>;
}
