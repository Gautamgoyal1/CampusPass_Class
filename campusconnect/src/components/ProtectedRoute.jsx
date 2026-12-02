import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { LoadingState } from './Feedback';

export default function ProtectedRoute({ children, role }) {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) {
        return (
            <main id="main-content" className="container">
                <LoadingState title="Checking your session" />
            </main>
        );
    }

    if (!user) {
        return <Navigate to="/login" state={{ from: location.pathname }} replace />;
    }

    if (role && user.role !== role) {
        return (
            <main id="main-content" className="container">
                <p role="alert" className="error">
                    You do not have permission to view this page.
                </p>
            </main>
        );
    }

    return children;
}
