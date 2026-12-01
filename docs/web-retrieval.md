# Web retrieval in KnowHow dialogue
Ordinary dialogue can route a public fact check or release lookup to
`search_web` instead of `search_publications`. No additional confirmation
or toolbar control is inserted. Clearly offline and literature-only requests
remain scoped. Only short public search terms go to the search services.
Stored web citations show source type and actual returned text, separately
from bibliographic records. A missing result cannot establish a claim.
By default, lookups cover public news, project/reference indexes and selected
primary websites. Set an authorized **BRAVE_SEARCH_API_KEY** Site secret
for wider web-index coverage. Do not commit the secret. The Riemann smoke
test independently retrieves the live Clay and Lean pages; their current
contents determine the displayed evidence, not a stored status.
