const DONE_KEY = 'cbpm.tour.done';

export interface TourStep {
  /** CSS selector of the element to highlight; none for a centered card. */
  target?: string;
  title: string;
  body: string;
  /** Keymap ids whose shortcuts are shown under the text. */
  shortcuts?: string[];
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: 'Welcome to the sample comic',
    body: 'This short comic shows layouts, balloons, sound effects and shapes. Everything in it can be changed, so feel free to experiment. The tour takes under a minute.',
  },
  {
    target: '[data-tour="pages"]',
    title: 'Pages and chapters',
    body: 'Every page of the comic, grouped by chapter. Click a page to open it, drag pages to reorder them, and right-click for more.',
  },
  {
    target: '[data-tour="tools"]',
    title: 'Tools',
    body: 'Split panels, draw dividers and shapes, and letter with text, balloons and SFX. Each tool has a one-key shortcut.',
    shortcuts: ['tool.select', 'tool.split', 'tool.line', 'tool.text', 'tool.balloon', 'tool.sfx'],
  },
  {
    target: '[data-tour="canvas"]',
    title: 'The page',
    body: 'Click a panel to select it, drag a gutter to resize panels, and drop images straight onto panels. The bar at the bottom shows tips for the active tool.',
  },
  {
    target: '[data-tour="inspector"]',
    title: 'Inspector',
    body: 'Whatever you select is edited here: panel borders, balloon styles, fonts, colors and effects.',
  },
  {
    target: '[data-tour="export"]',
    title: 'Export',
    body: 'Export pages as PNG or JPEG, a print-ready PDF with bleed, a CBZ comic archive, or a .cbpm file to share the project.',
  },
  {
    title: 'Find anything',
    body: 'Open the command palette to reach every action, page, template and image in a few keystrokes. The shortcut sheet lists every key, and you can change them there.',
    shortcuts: ['palette.open', 'help.shortcuts'],
  },
];

/** The first-run tour: which step is showing, and whether the user has finished or skipped it. */
class TourState {
  step = $state<number | null>(null);
  /** Start the tour when the editor next opens (set before opening the sample comic). */
  pending = false;

  get active() {
    return this.step !== null;
  }

  get done(): boolean {
    try {
      return localStorage.getItem(DONE_KEY) === '1';
    } catch {
      return false;
    }
  }

  start() {
    this.pending = false;
    this.step = 0;
  }

  next() {
    if (this.step === null) return;
    if (this.step >= TOUR_STEPS.length - 1) this.finish();
    else this.step++;
  }

  back() {
    if (this.step) this.step--;
  }

  /** Ends the tour (finished or skipped) and remembers it. */
  finish() {
    this.step = null;
    try {
      localStorage.setItem(DONE_KEY, '1');
    } catch {
      // Private mode: the tour may be offered again.
    }
  }
}

export const tour = new TourState();
