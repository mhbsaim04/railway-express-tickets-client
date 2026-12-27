"use client";

import { cn } from "@/lib/utils";
import {
  SEAT_CLASS_LABELS,
  type CoachLayout,
  type SeatClass,
} from "@/types/catalog";

const COLUMN_LETTERS = "ABCDEFGHIJKL";

/** Column letter for a 1-based column index (1 → A, 12 → L). */
export function columnLetter(column: number): string {
  return COLUMN_LETTERS[column - 1] ?? "?";
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

interface CoachLayoutPreviewProps {
  layout: CoachLayout;
  seatCount: number;
  seatClass: SeatClass;
  className?: string;
}

/**
 * Live preview of the seats a coach layout generates. Seat numbers follow the
 * server rule `row + column letter` in row-major order (1A, 1B, … 2A), and the
 * aisle is drawn after the chosen column.
 */
export function CoachLayoutPreview({
  layout,
  seatCount,
  seatClass,
  className,
}: CoachLayoutPreviewProps) {
  const columns = clamp(layout.columns, 1, 12);
  const rows = clamp(layout.rows, 1, 120);
  const seats = clamp(seatCount, 1, 120);
  const hasAisle = columns > 1;
  const aisleAfter = hasAisle
    ? clamp(layout.aisleAfter, 1, columns - 1)
    : 0;
  const capacity = rows * columns;
  const previewRows = Math.min(rows, Math.max(1, Math.ceil(seats / columns)));

  const template: string[] = ["1.25rem"];
  for (let column = 1; column <= columns; column += 1) {
    template.push("minmax(1.5rem, 1fr)");
    if (hasAisle && column === aisleAfter) template.push("0.7rem");
  }

  const label = hasAisle
    ? `Coach layout preview: ${seats} ${SEAT_CLASS_LABELS[seatClass]} seats in ${rows} rows and ${columns} columns, aisle after column ${columnLetter(aisleAfter)}.`
    : `Coach layout preview: ${seats} ${SEAT_CLASS_LABELS[seatClass]} seats in ${rows} rows and ${columns} column.`;

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-background/60 p-3",
        className,
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span
            aria-hidden
            className="size-2 rounded-full bg-primary"
          />
          {SEAT_CLASS_LABELS[seatClass]}
        </span>
        <span className="font-mono text-muted-foreground">
          {seats} of {capacity} positions
        </span>
      </div>

      <div
        role="img"
        aria-label={label}
        className="max-h-64 overflow-auto rounded-lg border border-border/70 bg-card/70 p-2"
      >
        <div
          aria-hidden
          className="grid min-w-max gap-1"
          style={{ gridTemplateColumns: template.join(" ") }}
        >
          <span />
          {Array.from({ length: columns }, (_, index) => {
            const column = index + 1;
            return (
              <span key={`col-${column}`} className="contents">
                <span className="grid h-5 place-items-center font-mono text-[0.65rem] font-semibold text-muted-foreground">
                  {columnLetter(column)}
                </span>
                {hasAisle && column === aisleAfter ? <span /> : null}
              </span>
            );
          })}

          {Array.from({ length: previewRows }, (_, rowIndex) => {
            const row = rowIndex + 1;
            return (
              <span key={`row-${row}`} className="contents">
                <span className="grid h-6 place-items-center font-mono text-[0.65rem] text-muted-foreground">
                  {row}
                </span>
                {Array.from({ length: columns }, (_, columnIndex) => {
                  const column = columnIndex + 1;
                  const seatIndex = (row - 1) * columns + column;
                  const hasSeat = seatIndex <= seats;
                  return (
                    <span key={`seat-${row}-${column}`} className="contents">
                      {hasSeat ? (
                        <span
                          title={`Seat ${row}${columnLetter(column)} — ${SEAT_CLASS_LABELS[seatClass]}`}
                          className="grid h-6 place-items-center overflow-hidden rounded-[0.3rem] bg-primary/10 font-mono text-[0.6rem] leading-none font-semibold text-primary ring-1 ring-primary/25 ring-inset"
                        >
                          {row}
                          {columnLetter(column)}
                        </span>
                      ) : (
                        <span className="h-6 rounded-[0.3rem] border border-dashed border-border/70" />
                      )}
                      {hasAisle && column === aisleAfter ? (
                        <span className="relative">
                          <span className="absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-border" />
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </span>
            );
          })}
        </div>
      </div>

      <p className="mt-2 text-[0.7rem] leading-relaxed text-muted-foreground">
        {rows} row{rows === 1 ? "" : "s"} × {columns} column
        {columns === 1 ? "" : "s"}
        {hasAisle
          ? ` · aisle after ${columnLetter(aisleAfter)}`
          : " · single column, no aisle"}
        . Seats are numbered row by row.
      </p>
    </div>
  );
}
