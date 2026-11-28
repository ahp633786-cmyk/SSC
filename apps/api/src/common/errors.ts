import { HttpStatus } from "@nestjs/common";

/** Domain error with a stable machine code; the filter renders it as RFC 9457 problem+json. */
export class AppError extends Error {
  constructor(public readonly code: string, public readonly status: number = HttpStatus.BAD_REQUEST, message?: string) {
    super(message ?? code);
  }
}
export const Errors = {
  invalidCredentials: () => new AppError("INVALID_CREDENTIALS", HttpStatus.UNAUTHORIZED),
  emailTaken: () => new AppError("EMAIL_TAKEN", HttpStatus.CONFLICT),
  emailNotVerified: () => new AppError("EMAIL_NOT_VERIFIED", HttpStatus.FORBIDDEN),
  rateLimited: () => new AppError("RATE_LIMITED", HttpStatus.TOO_MANY_REQUESTS),
  unauthorized: () => new AppError("UNAUTHORIZED", HttpStatus.UNAUTHORIZED),
  forbidden: () => new AppError("FORBIDDEN", HttpStatus.FORBIDDEN),
  notFound: (what = "RESOURCE") => new AppError(`${what}_NOT_FOUND`, HttpStatus.NOT_FOUND),
  deadlinePassed: () => new AppError("ATTEMPT_DEADLINE_PASSED", HttpStatus.CONFLICT),
  notEntitled: () => new AppError("NOT_ENTITLED", HttpStatus.PAYMENT_REQUIRED),
  maxAttempts: () => new AppError("MAX_ATTEMPTS_REACHED", HttpStatus.CONFLICT),
  otherDevice: () => new AppError("ATTEMPT_OPEN_ON_OTHER_DEVICE", HttpStatus.CONFLICT),
  coachNotApproved: () => new AppError("COACH_NOT_APPROVED", HttpStatus.FORBIDDEN),
};
