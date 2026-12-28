import { BadRequestException } from '@nestjs/common';
import { text } from 'body-parser';
import type { NextFunction, Request, Response } from 'express';

/**
 * `navigator.sendBeacon` cannot post `application/json` across origins: that
 * type needs a CORS preflight, and a beacon never makes one. So the browser
 * sends the JSON as `text/plain`, which Nest's global body parsers leave
 * unread. These two run for `POST /rum` only, so no other route starts
 * accepting a text body, and they hand the global `ValidationPipe` an object
 * to validate like any DTO.
 */
export const RUM_BODY_LIMIT = '4kb';

// A gzip body that inflates past the limit gets through nginx's size cap, so
// anyone can make this fail. `FallbackExceptionFilter` answers that with a 413.
export const readBeaconText = text({ type: 'text/plain', limit: RUM_BODY_LIMIT });

export function parseBeaconJson(req: Request, _res: Response, next: NextFunction): void {
  if (typeof req.body === 'string') {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      throw new BadRequestException('Beacon body is not JSON');
    }
  }
  next();
}
