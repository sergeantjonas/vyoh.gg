/**
 * British short dates whose text does not depend on the engine.
 *
 * `Intl.DateTimeFormat` takes month names and joining words from the language
 * data of whatever runs it, and those differ for the same `en-GB` options:
 * Node writes "3 Sept 2026" and "11 Oct 2026, 19:56", WebKit "3 Sep 2026" and
 * "11 Oct 2026 at 19:56". In server-rendered markup that is a hydration
 * mismatch on every load in WebKit, so here `Intl` only answers which day and
 * minute it is in a zone, and the words and the order are ours.
 */
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  // Four letters, as Node, Chrome and Firefox write it.
  "Sept",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type FixedDatePattern =
  | "d MMM"
  | "d MMM y"
  | "d MMM y, HH:mm"
  | "dd MMM y"
  | "EEE d MMM"
  | "EEE, d MMM y"
  | "MMM y";

const TOKEN = /EEE|MMM|dd|d|y|HH|mm/g;

export interface FixedDateFormat {
  /** Throws a `RangeError` on an invalid date, as `Intl.DateTimeFormat` does. */
  format(date: Date): string;
}

export function fixedDateFormat(
  pattern: FixedDatePattern,
  zone: string
): FixedDateFormat {
  const numeric = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  });

  return {
    format(date) {
      // Read as numbers and padded here: whether "numeric" pads a day to "01"
      // is language data too.
      const at: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
      for (const { type, value } of numeric.formatToParts(date)) at[type] = Number(value);
      const { year = 0, month = 1, day = 1, hour = 0, minute = 0 } = at;

      return pattern.replace(TOKEN, (token) => {
        switch (token) {
          case "EEE":
            return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
          case "MMM":
            return MONTHS[month - 1] ?? "";
          case "dd":
            return String(day).padStart(2, "0");
          case "d":
            return String(day);
          case "y":
            return String(year);
          case "HH":
            return String(hour).padStart(2, "0");
          default:
            return String(minute).padStart(2, "0");
        }
      });
    },
  };
}
