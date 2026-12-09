/** HTML fixtures for the reader tests. Nothing here is fetched from the network. */

const FILLER = Array.from(
  { length: 6 },
  (_, i) =>
    `<p>Paragraph ${i + 1} explains how caching headers control freshness. A response can be stored and reused until it goes stale, and validators let a client check whether a stored copy is still good without downloading it again.</p>`,
).join('\n')

export const ARTICLE_HTML = `<!doctype html>
<html lang="en"><head>
<title>Caching Headers Explained | Example Docs</title>
<link rel="canonical" href="/docs/caching">
<meta name="author" content="Ada Example">
<meta property="article:published_time" content="2026-03-04T10:00:00Z">
</head><body>
<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/pricing">Pricing</a></nav>
<div class="sidebar ad-banner"><p>Buy our product now! Limited offer!</p></div>
<article>
<h1>Caching Headers Explained</h1>
<p class="byline">By Ada Example</p>
<p>Caching headers tell browsers and proxies how long a response may be reused. See the <a href="/docs/etag">ETag guide</a> for validators.</p>
${FILLER}
<h2>Cache-Control</h2>
<p>The Cache-Control header carries directives such as max-age, no-store and must-revalidate. Use max-age for static assets that change rarely.</p>
<pre><code class="language-http">Cache-Control: max-age=3600, must-revalidate</code></pre>
<h2>Comparison</h2>
<table><tr><th>Directive</th><th>Meaning</th></tr><tr><td>no-store</td><td>Never keep a copy</td></tr><tr><td>no-cache</td><td>Revalidate before reuse</td></tr></table>
<h2>Vary</h2>
<p>The Vary header lists request headers that change the response, so a cache keeps separate copies for each language or encoding.</p>
</article>
<footer>Copyright Example Docs. All rights reserved.</footer>
<script>window.analytics = {}</script>
</body></html>`

export const JS_SHELL_HTML = `<!doctype html>
<html><head><title>App</title>
<script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script>
</head><body><div id="root"></div>
<noscript>You need to enable JavaScript to run this app.</noscript>
</body></html>`

export const PAYWALL_HTML = `<!doctype html>
<html><head><title>Markets rally on rate hopes</title></head><body>
<article><h1>Markets rally on rate hopes</h1>
<p>Stocks rose sharply on Tuesday as investors bet on lower rates, according to traders.</p>
<div class="gate"><p>Subscribe to continue reading. Subscribers only content follows.</p></div>
</article></body></html>`

export const CLOUDFLARE_HTML = `<!doctype html>
<html><head><title>Just a moment...</title></head><body>
<div id="challenge-running"><h1>Checking your browser before accessing the site.</h1>
<p>Please verify you are human to continue.</p></div>
<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>
</body></html>`

export const FORBIDDEN_HTML = '<html><body><h1>403 Forbidden</h1></body></html>'

export const PLAIN_TEXT = 'Plain text document. '.repeat(10)

export const ROBOTS_TXT = `# example
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /private/
Allow: /private/open
Disallow: /*.json$
`

export const SEARXNG_JSON = {
  query: 'caching',
  results: [
    {
      title: 'HTTP caching - MDN',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching?utm_source=x#top',
      content: 'The HTTP cache stores a response associated with a request.',
      engine: 'duckduckgo',
      publishedDate: null,
    },
    {
      title: 'HTTP caching - MDN (dupe)',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching',
      content: 'duplicate',
      engine: 'bing',
    },
    { title: '', url: 'https://example.com/b', content: 'No title here', engine: 'brave' },
  ],
}

export const DDGS_STDOUT = `${JSON.stringify([
  { title: 'Real result', href: 'https://example.com/a', body: 'First snippet' },
  { title: 'Relative redirect', href: '/go/v1/abc', body: 'should be dropped' },
  { title: '', href: 'https://example.com/b', body: '' },
])}\n`
