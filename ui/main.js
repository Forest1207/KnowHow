// Browser-only workbench entry. Features own their DOM roots and load on demand.
import {mountInlineResearch} from './app.js';

import {routeStore,sessionStore} from './core/store.ts';
import {mountResearchShortcut} from './components/ResearchShortcut.jsx';
mountResearchShortcut(document,routeStore,sessionStore,mountInlineResearch);
