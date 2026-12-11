// What the G2 display shows (576 x 288, green monochrome). Plain ASCII only:
// the glasses font skips glyphs it doesn't have.
import {
  type EvenAppBridge, CreateStartUpPageContainer, RebuildPageContainer, TextContainerProperty,
  ListContainerProperty, ListItemContainerProperty, TextContainerUpgrade, StartUpPageCreateResult,
} from '@evenrealities/even_hub_sdk'

const W = 576, H = 288
const enc = new TextEncoder()
export const bytes = (s: string) => enc.encode(s).length

// keep within the list item limit (63 bytes) and ASCII-safe
export function fit(s: string, maxBytes = 60): string {
  s = s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[^\x20-\x7E\n]/g, '')
  if (bytes(s) <= maxBytes) return s
  return s.slice(0, maxBytes - 3).replace(/\s+\S*$/, '') + '...'
}

export type Screen =
  | { kind: 'text'; body: string }
  | { kind: 'list'; head: string; items: string[] }

let created = false
let last: Screen | null = null

function textPage(body: string): { textObject: TextContainerProperty[]; containerTotalNum: number } {
  return {
    containerTotalNum: 1,
    textObject: [new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: W, height: H, borderWidth: 0, borderColor: 0, paddingLength: 8,
      containerID: 1, containerName: 'main', content: fit(body, 990), isEventCapture: 1,
    })],
  }
}

function listPage(head: string, items: string[]) {
  const headH = head.includes('\n') ? 76 : 44
  return {
    containerTotalNum: 2,
    textObject: [new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: W, height: headH, borderWidth: 0, borderColor: 0, paddingLength: 6,
      containerID: 1, containerName: 'head', content: fit(head, 300), isEventCapture: 0,
    })],
    listObject: [new ListContainerProperty({
      xPosition: 0, yPosition: headH, width: W, height: H - headH, borderWidth: 0, borderColor: 0, paddingLength: 4,
      containerID: 2, containerName: 'list', isEventCapture: 1,
      itemContainer: new ListItemContainerProperty({
        itemCount: Math.min(items.length, 20), itemWidth: W - 12, isItemSelectBorderEn: 1,
        itemName: items.slice(0, 20).map(s => fit(s)),
      }),
    })],
  }
}

export async function show(bridge: EvenAppBridge | null, sc: Screen): Promise<void> {
  last = sc
  if (!bridge) return
  const page = sc.kind === 'text' ? textPage(sc.body) : listPage(sc.head, sc.items)
  if (!created) {
    const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page))
    created = r === StartUpPageCreateResult.success
    if (created) return
  }
  await bridge.rebuildPageContainer(new RebuildPageContainer(page))
}

// update text in place (live transcript, amount changes) without rebuilding the page
export async function setText(bridge: EvenAppBridge | null, name: 'main' | 'head', content: string): Promise<void> {
  if (last) {
    if (last.kind === 'text' && name === 'main') last = { ...last, body: content }
    if (last.kind === 'list' && name === 'head') last = { ...last, head: content }
  }
  if (!bridge || !created) return
  await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 1, containerName: name, content: fit(content, name === 'main' ? 990 : 300) }))
}

export const current = () => last
