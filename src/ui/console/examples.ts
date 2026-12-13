/** Ready-made scripts for the console's Examples menu. Each runs on any open comic. */
export interface ConsoleExample {
  id: string;
  label: string;
  code: string;
}

export const CONSOLE_EXAMPLES: readonly ConsoleExample[] = [
  { id: 'methods', label: 'List every method', code: 'api.help()' },
  {
    id: 'outline',
    label: 'Outline of the comic',
    code: 'await api.getProject()',
  },
  {
    id: 'page',
    label: 'Add a page with art direction and dialogue',
    code: `const { pages } = await api.addPages({ count: 1, template: 'grid-2x2' })
const panels = pages[0].panelIds
await api.updatePanels({ panelIds: [panels[0]], notes: 'Rain over the harbour. Wide shot.' })
await api.addBalloon({ panelId: panels[0], kind: 'caption', text: 'Midnight.' })
await api.addBalloon({ panelId: panels[1], speaker: 'ANA', text: 'You came back.' })
await api.addBalloon({ panelId: panels[1], speaker: 'LEO', kind: 'whisper', text: 'I had to.' })
await api.describeLayout({ pageId: pages[0].pageId })`,
  },
  {
    id: 'split',
    label: 'Cut the current page at an angle',
    code: `const { pageId } = await api.getSelection()
const layout = await api.describeLayout({ pageId })
await api.splitPanel({ panelId: layout.panels[0].id, angle: -12, ratio: 0.45 })`,
  },
  {
    id: 'words',
    label: 'Find balloons with many words',
    code: `const { elements } = await api.findElements({ type: 'balloon', limit: 500 })
elements.filter((e) => e.words > 25).map((e) => ({ page: e.page, words: e.words, text: e.text }))`,
  },
  {
    id: 'batch',
    label: 'Many changes in one undo step',
    code: `await api.batch(
  [
    { method: 'addChapter', input: { title: 'Interlude', pages: 2, template: 'rows-3' }, as: 'c' },
    { method: 'setPageNotes', input: { pageId: '$c.pages.0.pageId', notes: 'Silent page.' } },
    { method: 'addSfx', input: { panelId: '$c.pages.1.panelIds.0', text: 'KRAK!' } },
  ],
  'Add interlude',
)`,
  },
  {
    id: 'preview',
    label: 'Draw the current page',
    code: `const { pageId } = await api.getSelection()
await api.renderPagePreview({ pageId, dpi: 72 })`,
  },
];
