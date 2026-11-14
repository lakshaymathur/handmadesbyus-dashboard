/**
 * An error whose message is written for the person using the app (e.g. "Mobile number
 * already exists"). authedAction shows these as they are; any other error becomes a
 * generic message. No dependencies, so src/db can throw these too.
 */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "UserFacingError";
  }
}
