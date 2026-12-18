import { createContext } from 'react';
import type { WarState } from '../simulation/war/types';

export const WarContext = createContext<WarState | null>(null);
