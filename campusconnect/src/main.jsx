import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.jsx';
import { AuthProvider } from './AuthContext';
import { EventsProvider } from './EventsProvider';

createRoot(document.getElementById('root')).render(
    <StrictMode>
        <BrowserRouter>
            <AuthProvider>
                <EventsProvider><App /></EventsProvider>
            </AuthProvider>
        </BrowserRouter>
    </StrictMode>
);
