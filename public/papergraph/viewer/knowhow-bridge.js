// KnowHow changes: private data is passed from the authenticated Reader, not fetched via the public viewer URL.
if (window.parent !== window) {
  window.__KNOWHOW_PAPERGRAPH_READY__ = new Promise((resolve, reject) => {
    const parentOrigin = new URL(window.location.href).origin;
    const timer = setTimeout(() => {window.removeEventListener('message', receive); reject(Error('No PaperGraph data'));}, 15000);
    function receive(event) {
      if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'knowhow:papergraph-data') return;
      window.removeEventListener('message', receive);
      clearTimeout(timer);
      resolve(event.data.payload);
    }
    window.addEventListener('message', receive);
    window.parent.postMessage({type:'knowhow:papergraph-ready'}, parentOrigin);
    document.addEventListener('click', event => {
      const pageLink = event.target.closest?.('[data-knowhow-evidence]');
      if (!pageLink) return;
      window.parent.postMessage({type:'knowhow:papergraph-evidence', evidenceId:pageLink.dataset.knowhowEvidence}, parentOrigin);
    });
  });
}
