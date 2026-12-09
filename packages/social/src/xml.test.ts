import { describe, expect, it } from 'vitest'
import { fixture } from './__fixtures__/fixtures.js'
import { parseRedditFeed } from './reddit-feed.js'
import { parseTranscript } from './transcript.js'
import { blocks, decodeEntities, htmlToText, tagAttr, tagText } from './xml.js'
import { parseWatchPage, sliceJsonObject, videoIdOf } from './youtube-page.js'

describe('xml helpers', () => {
  it('decodes named, decimal and hex entities and leaves unknown ones', () => {
    expect(decodeEntities('a &amp; b &#39;c&#x27; &bogus; &#0; &#xFFFFFFF;')).toBe(
      "a & b 'c' &bogus;  ",
    )
  })

  it('turns html into text', () => {
    expect(htmlToText('<div class="md"><p>Hi&nbsp;<b>there</b></p><p>again</p></div>')).toBe(
      'Hi there again',
    )
  })

  it('reads tag text, CDATA, attributes and blocks', () => {
    const xml =
      '<a><t lang="x">one &amp; two</t><t><![CDATA[<raw>]]></t><l href="u?a=1&amp;b=2"/></a>'
    expect(tagText(xml, 't')).toBe('one & two')
    expect(tagText(xml, 'missing')).toBeUndefined()
    expect(blocks(xml, 't')).toHaveLength(2)
    expect(tagText('<t><![CDATA[<raw>]]></t>', 't')).toBe('<raw>')
    expect(tagAttr(xml, 'l', 'href')).toBe('u?a=1&b=2')
    expect(tagAttr(xml, 'l', 'nope')).toBeUndefined()
    expect(tagAttr(xml, 'zzz', 'href')).toBeUndefined()
  })
})

describe('parseRedditFeed', () => {
  it('reads entries and skips the broken one', () => {
    const items = parseRedditFeed(fixture('reddit-search.rss'))
    expect(items.map((i) => i.id)).toEqual(['ghi789', 'jkl012'])
    expect(items[0]).toMatchObject({
      source: 'reddit',
      via: 'rss',
      author: 'feedfan',
      title: 'Tool calling with Ollama: tips & tricks',
      createdAt: '2026-11-28T10:00:00.000Z',
    })
    expect(items[0]?.text).toContain('low temperature')
  })

  it('returns nothing for a non-feed', () => {
    expect(parseRedditFeed('<html>blocked</html>')).toEqual([])
  })

  it('takes the id from the link when the entry id is not a post id', () => {
    const xml =
      '<entry><id>x</id><link href="https://www.reddit.com/r/a/comments/q1w2e3/t/"/><title>T</title></entry>'
    expect(parseRedditFeed(xml)[0]?.id).toBe('q1w2e3')
  })
})

describe('parseTranscript', () => {
  it('reads the classic format with double-encoded entities', () => {
    expect(parseTranscript(fixture('youtube-transcript.xml'))).toBe(
      "Today we look at local LLM tool calling and why it's hard & fun. Small models need constrained output.",
    )
  })

  it('reads the format-3 word-level format', () => {
    expect(parseTranscript(fixture('youtube-transcript-v3.xml'))).toBe(
      'Hello and welcome to tool calling',
    )
  })

  it('is empty for junk', () => {
    expect(parseTranscript('<html></html>')).toBe('')
  })
})

describe('watch page', () => {
  it('pulls details and prefers the human English caption track', () => {
    const page = parseWatchPage(fixture('youtube-watch.txt'))
    expect(page).toMatchObject({
      title: 'Local LLM tool calling explained',
      author: 'Dev Channel',
      views: 48213,
      publishedAt: '2026-11-20',
      captionUrl: 'https://www.youtube.com/api/timedtext?v=vid00000001&lang=en',
    })
  })

  it('has no caption url when there are no tracks', () => {
    const page = parseWatchPage(fixture('youtube-watch-nocaptions.txt'))
    expect(page?.title).toBe('Silent demo of tool calling')
    expect(page?.captionUrl).toBeUndefined()
  })

  it('falls back to another track when none is English', () => {
    const html =
      'ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/t?lang=fr","languageCode":"fr"}]}}};'
    expect(parseWatchPage(html)?.captionUrl).toBe('https://www.youtube.com/t?lang=fr')
  })

  it.each([
    ['no marker', '<html></html>'],
    ['unbalanced json', 'ytInitialPlayerResponse = {"a":{'],
    ['invalid json', 'ytInitialPlayerResponse = {a:1};'],
    ['wrong shape', 'ytInitialPlayerResponse = {"videoDetails":5};'],
  ])('returns undefined for %s', (_name, html) => {
    expect(parseWatchPage(html)).toBeUndefined()
  })

  it('matches braces outside strings only', () => {
    const text = '{"a":"}{\\"}","b":{"c":1}} tail'
    expect(sliceJsonObject(text, 0)).toBe('{"a":"}{\\"}","b":{"c":1}}')
  })

  it.each([
    ['https://www.youtube.com/watch?v=abc123', 'abc123'],
    ['https://youtu.be/xyz789', 'xyz789'],
    ['https://m.youtube.com/shorts/short1234', 'short1234'],
    ['https://www.youtube.com/@channel', undefined],
    ['https://vimeo.com/watch?v=1', undefined],
    ['not a url', undefined],
  ])('finds the video id in %s', (url, id) => {
    expect(videoIdOf(url)).toBe(id)
  })
})
