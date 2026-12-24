import {useId} from "react";

import {
  FEASTA_LOGO_GRADIENT_STOPS,
  FEASTA_LOGO_VECTOR_ENTRIES,
  FEASTA_LOGO_VIEWBOX_HEIGHT,
  FEASTA_LOGO_VIEWBOX_WIDTH,
} from "@/lib/print/feasta-print-logo";

export function FeastaPrintLogo({
  className = "h-7 w-auto",
}: {
  className?: string;
}) {
  const rawId = useId();
  const idPrefix = `feasta-logo-${rawId.replace(/[^a-zA-Z0-9_-]/gu, "")}`;

  return (
    <svg
      data-feasta-logo="true"
      viewBox={`0 0 ${FEASTA_LOGO_VIEWBOX_WIDTH} ${FEASTA_LOGO_VIEWBOX_HEIGHT}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="FEASTA"
      className={className}
    >
      <title>FEASTA</title>
      {FEASTA_LOGO_VECTOR_ENTRIES.map((entry) => (
        <path
          key={entry.id}
          d={entry.d}
          fillRule={entry.fillRule}
          clipRule={entry.fillRule}
          fill={`url(#${idPrefix}-${entry.id})`}
        />
      ))}
      <defs>
        {FEASTA_LOGO_VECTOR_ENTRIES.map((entry) => (
          <linearGradient
            key={entry.id}
            id={`${idPrefix}-${entry.id}`}
            x1={entry.gradient.x1}
            y1={entry.gradient.y1}
            x2={entry.gradient.x2}
            y2={entry.gradient.y2}
            gradientUnits="userSpaceOnUse"
          >
            {FEASTA_LOGO_GRADIENT_STOPS.map((stop) => (
              <stop
                key={stop.offset}
                offset={stop.offset}
                stopColor={stop.color}
              />
            ))}
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}
