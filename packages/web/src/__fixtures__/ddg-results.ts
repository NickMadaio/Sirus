/** A trimmed results page in the shape DuckDuckGo's own site renders (test fixture, not a live copy). */
export const DDG_RESULTS_HTML = `<!doctype html><html><body><main>
<ol>
<li><article data-testid="result">
  <h2><a data-testid="result-title-a" href="https://docs.test/caching"><span>HTTP caching - Docs</span></a></h2>
  <div data-result="snippet"><span>Caching   stores copies
  of responses.</span></div>
</article></li>
<li><article data-testid="result">
  <h2><a data-testid="result-title-a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblog.test%2Fvary&amp;rut=abc"><span>All about Vary</span></a></h2>
  <div data-result="snippet"><span>The Vary header.</span></div>
</article></li>
<li><article data-testid="result">
  <h2><a data-testid="result-title-a" href="https://duckduckgo.com/y.js?ad=1"><span>Sponsored</span></a></h2>
</article></li>
<li><article data-testid="result">
  <h2><a data-testid="result-title-a" href="javascript:void(0)"><span>Broken</span></a></h2>
</article></li>
<li><article data-testid="result">
  <h2><a data-testid="result-title-a" href="https://third.test/"><span></span></a></h2>
</article></li>
</ol></main></body></html>`

export const CHALLENGE_HTML =
  '<html><head><title>Verify</title></head><body><h1>Please verify you are human</h1></body></html>'
