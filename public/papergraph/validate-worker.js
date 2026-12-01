'use strict';
importScripts('./pyodide/pyodide.js');

const base = new URL('./', self.location.href);
let runtime;
async function engine() {
  if (!runtime) runtime = (async () => {
    const py = await loadPyodide({indexURL:new URL('pyodide/',base).href});
    const response = await fetch(new URL('papergraph.zip',base));
    if (!response.ok) throw Error('PaperGraph 校验器未载入');
    py.FS.writeFile('/papergraph.zip', new Uint8Array(await response.arrayBuffer()));
    await py.runPythonAsync(`
import base64, io, json, sys, zipfile
sys.path.insert(0, '/papergraph.zip')
from papergraph.cli import _standalone_html
from papergraph.localization import graph_digest, validate_localization
from papergraph.source import Source
from papergraph.validator import validate

def prepare_graph(payload_text, operation):
    bundle = json.loads(payload_text)
    graph, coverage, source = (bundle[k] for k in ('graph','coverage','source'))
    report = validate(graph, coverage, Source.from_normalized_document(source))
    if not report.valid:
        return report.to_json()
    # Upstream quote validation checks literal occurrence, not the printed page number.
    source_pages = {s['span_id']: p['page'] for p in source.get('pages', []) for s in p.get('spans', [])}
    errors = [{'code':'source_page_mismatch','path': e['id'], 'message':'A citation must use the PDF page of all its source spans.'}
             for e in graph['evidence_spans']
             if any(source_pages.get(s) != e.get('page') for s in e['source_span_ids'])]
    if errors:
        return json.dumps({'valid':False,'errors':errors})
    localization = bundle.get('localization')
    locales = {}
    if localization is not None:
        localization['source_graph_sha256'] = graph_digest(graph)
        validate_localization(localization, graph)
        if localization.get('locale') != 'zh-CN':
            raise ValueError('Invalid PaperGraph localization language')
        locales['zh-CN'] = localization
    if operation == 'package':
        summary = [
            '# PaperGraph extraction report',
            '',
            'Paper: ' + graph['paper']['title'],
            'Format and source-quote validation: passed.',
            'Scope: mechanical validation; not a judgment of scientific truth.',
            '',
            '## Coverage',
            '',
            f"Headline obligations: {len(coverage['headline_obligations'])}",
            f"Result regions: {len(coverage['result_regions'])}",
            f"Evidence spans: {len(graph['evidence_spans'])}",
            f"Evidence gaps: {len(graph['gaps'])}",
            '',
            '## Source limitations',
            '',
        ]
        summary += ['- ' + str(l) for l in graph.get('extraction', {}).get('limitations', [])]
        summary += ['', '## Open evidence gaps', '']
        summary += ['- ' + g['id'] + ': ' + str(g.get('question', '')) for g in graph['gaps']]
        entries = {'graph.json':graph, 'coverage-plan.json':coverage, 'paper.json':source, 'graph.lint.json':report.to_dict()}
        entries.update({'locales/zh-CN.json':locales['zh-CN']} if locales else {})
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as out:
            for name, content in entries.items():
                out.writestr(name, json.dumps(content, ensure_ascii=False, indent=2))
            out.writestr('extraction-report.md', chr(10).join(summary) + chr(10))
        return base64.b64encode(buffer.getvalue()).decode('ascii')
    if operation == 'export':
        # Offline viewer needs the excerpts in the graph, not the whole private paper.
        return _standalone_html(graph, coverage, None, locales)
    return json.dumps({'valid':True, 'errors':[], 'locales':locales}, ensure_ascii=False)
`);
    return py;
  })();
  return runtime;
}
self.onmessage = async ({data}) => {
  try {
    const py = await engine(), prepare = py.globals.get('prepare_graph');
    try { self.postMessage({value:prepare(JSON.stringify(data.bundle),data.operation)}); }
    finally { prepare.destroy(); }
  } catch (error) {
    self.postMessage({error:String(error?.message||error).slice(-1800)});
  }
};
