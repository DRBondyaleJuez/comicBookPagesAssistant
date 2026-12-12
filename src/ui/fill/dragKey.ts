let drags = 0;

/** A merge key for one pointer drag: everything it changes is one undo step, however long it takes. */
export const dragKey = (what: string) => `drag:${what}-${++drags}`;
