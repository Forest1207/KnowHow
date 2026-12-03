import {mountComposer} from './Composer.jsx';
export function createResearchComposer(host,ports){
function renderComposer(){
 const dock=host.el('div','research-dock');
 mountComposer(dock,host,ports);
 if(!host.researchProviders&&!host.researchProviderLoading)void ports.loadResearchProviders();
 return dock;
}
return {renderComposer};
}
