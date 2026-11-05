# Stanford Biomni component

`model/retriever.py` is copied unchanged from Stanford Biomni commit
`400c1f366b96a35ca253e13c9b06c5076af41d65`:
https://github.com/snap-stanford/Biomni/blob/400c1f366b96a35ca253e13c9b06c5076af41d65/biomni/model/retriever.py

The upstream Apache-2.0 license is retained in `LICENSE`. Only the standalone
`ToolRetriever` is included. KnowHow supplies its own fixed literature-tool
descriptions and its request-owned model client. No A1 REPL, shell execution,
external tool packages, data lake, provider defaults or credentials are used.

The adapter captures the upstream prompt and replays one actual model response
through the upstream parser. Planning and resource selection share one model
request. Selected objects are checked against the original allowlist; selection
only prioritizes already registered PaperQA tools and grants no permissions.
