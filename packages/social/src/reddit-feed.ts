import { blocks, htmlToText, tagAttr, tagText } from './xml.js'
import { isoFromMillis, mapValid } from './dates.js'
import { httpUrl } from './urls.js'
import { buildItem, type SocialItem } from './types.js'

function idFromEntry(entry: string, link: string): string | undefined {
  const fromId = /t3_([a-z0-9]+)/i.exec(tagText(entry, 'id') ?? '')?.[1]
  return fromId ?? /\/comments\/([a-z0-9]+)/i.exec(link)?.[1]
}

function parseEntry(entry: string): SocialItem | undefined {
  const link = tagAttr(entry, 'link', 'href')
  const title = tagText(entry, 'title')
  if (link === undefined || title === undefined || httpUrl(link) === undefined) return undefined
  const id = idFromEntry(entry, link)
  if (id === undefined) return undefined
  const author = tagText(tagText(entry, 'author') ?? '', 'name') ?? tagText(entry, 'name')
  const updated = tagText(entry, 'updated') ?? tagText(entry, 'published')
  const time = updated === undefined ? Number.NaN : Date.parse(updated)
  return buildItem({
    source: 'reddit',
    id,
    url: link,
    title: htmlToText(title),
    text: htmlToText(tagText(entry, 'content') ?? '').slice(0, 500),
    author: author?.replace(/^\/?u\//, ''),
    createdAt: Number.isNaN(time) ? undefined : isoFromMillis(time),
    threadUrl: link,
    via: 'rss',
  })
}

/** Reddit's Atom search feed: titles and summaries only, no scores. Entries it can't read are skipped. */
export function parseRedditFeed(xml: string): readonly SocialItem[] {
  return mapValid(blocks(xml, 'entry'), parseEntry)
}
