/**
 * Messages for screen readers. LiveRegion.svelte renders them in a live region;
 * callers pass text already in the interface language.
 */
class Announcer {
  message = $state('');
  /** Bumped on every message, so saying the same thing twice is read twice. */
  count = $state(0);

  say(text: string) {
    this.message = text;
    this.count++;
  }
}

export const announcer = new Announcer();

export const announce = (text: string) => announcer.say(text);
