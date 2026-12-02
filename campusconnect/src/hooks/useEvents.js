import { useContext } from 'react';
import { EventsContext } from '../contexts';

export function useEvents() { return useContext(EventsContext); }
