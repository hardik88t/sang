/** The film's file can't be read (any more): its site said so, or didn't answer however often it was asked. */
export class NoFile extends Error {
  /** What the site answered. 0: nothing. */
  readonly status: number;
  constructor(status = 0) {
    super(status === 200 ? 'This site doesn’t give parts of a file' : `The site answered ${status || 'nothing'}`);
    this.status = status;
  }
}
