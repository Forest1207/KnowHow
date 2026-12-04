// Browser-only workbench entry. Features own their DOM roots and load on demand.
import './app.js';

import {routeStore} from './core/store.ts';
import {mountResearchShortcut} from './components/ResearchShortcut.jsx';
mountResearchShortcut(document,routeStore);
