// Explicit, reviewed coverage boundaries. These are test-selection hints, not a
// proof of dependency isolation. Unknown runtime files fail closed to the suite.
const apiConsumers = ['test-ai-request-template.mjs', 'test-ai-template.mjs', 'test-auth.mjs', 'test-providers.mjs', 'test-provider-diagnostics.mjs', 'test-search-api.mjs', 'test-literature-evidence.mjs', 'test-v2.mjs'];
const ui = ['test-ui.mjs', 'test-discovery-ui.mjs', 'test-linking-ui.mjs', 'test-topic-links.mjs', 'test-login-ui.mjs', 'test-attachment-preview.mjs', 'test-appearance.mjs'];
export const impactRules = [
  {name:'shared foundation / security / storage / dependencies', full:true, matches:p=> /^(?:db\/|drizzle\/|vendor\/|build\/|app\/|components\/|hooks\/)/.test(p) || /^(?:package(?:-lock)?\.json|[^/]*lock[^/]*|(?:next|vite|drizzle|eslint|postcss)\.config\.[^/]+|tsconfig\.json|cloudflare-env\.d\.ts|\.npmrc|\.gitignore|\.env[^/]*|lib\/(?:api\.ts|pkm\.mjs|auth[^/]*|providers\.mjs|attachment-inspect\.mjs|crossref-gate\.mjs|connector[^/]*|utils\.ts))$/.test(p)},
  {name:'UI rendering, linking, preview, login and published-asset contracts', tests:ui, matches:p=> /^(?:ui\/(?:app\.js|index\.html|style\.css)|lib\/ui\.ts|scripts\/sync-ui\.mjs|public\/(?:app(?:\.[^/]+)?\.js|style(?:\.[^/]+)?\.css))$/.test(p)},
  {name:'appearance isolation and UI integration', tests:['test-appearance.mjs', 'test-ui.mjs', 'test-login-ui.mjs'], matches:p=> /^(?:ui|public)\/appearance(?:\.[^/]+)?\.(?:js|css)$/.test(p)},
  {name:'login rendering and workspace login links', tests:['test-login-ui.mjs', 'test-ui.mjs', 'test-appearance.mjs'], matches:p=> /^(?:(?:ui|public)\/login(?:\.[^/]+)?\.(?:js|css|html)|lib\/login-ui\.ts)$/.test(p)},
  {name:'attachment inspection / AI preparation / API consumers', tests:['test-attachment-preview.mjs', 'test-ai-attachments.mjs', ...apiConsumers], matches:p=> ['lib/ai-attachments.mjs','ui/attachment-preview.mjs','public/attachment-preview.mjs'].includes(p)},
  {name:'API request compiler and provider boundaries', tests:['test-ai-request-template.mjs','test-provider-attachments.mjs','test-ai-template.mjs',...apiConsumers], matches:p=>p==='lib/ai-request-template.mjs'},
  {name:'AI template settings and resolved prompts', tests:['test-ai-template.mjs','test-structured-review.mjs',...apiConsumers], matches:p=>p==='lib/ai-template.mjs'},
  // ai-result is also imported by pkm and ai-attachments; it is NOT prompt-only.
  {name:'AI review, metadata normalization, model validation and API consumers', tests:['test-structured-review.mjs','test-metadata-ai.mjs','test-ai-attachments.mjs','test-topic-links.mjs','test-discovery.mjs', ...apiConsumers], matches:p=>p==='lib/ai-result.mjs'},
  {name:'discovery candidates, explicit library admission and integration consumers', tests:['test-discovery.mjs','test-metadata-ai.mjs', ...apiConsumers, ...ui], matches:p=>['lib/discovery.mjs','lib/library-admission.mjs'].includes(p)},
  {name:'Bibliographic index evidence, manual type admission and API/UI consumers', tests:['test-literature-evidence.mjs','test-discovery.mjs','test-discovery-ui.mjs','test-crossref-gate.mjs',...apiConsumers], matches:p=>p==='lib/literature-evidence.mjs'},
  // ISSN normalization is also used by pkm validation and discovery, not only the network engine.
  {name:'Crossref pagination, ISSN validation and discovery/API integration', tests:['test-crossref.mjs','test-discovery.mjs','test-metadata-ai.mjs','test-discovery-ui.mjs', ...apiConsumers], matches:p=>p==='lib/crossref.mjs'},
  {name:'documentation only', tests:[], matches:p=>/\.md$/i.test(p)},
];
