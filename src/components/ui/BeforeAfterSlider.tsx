import React, { useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface BeforeAfterSliderProps {
  beforeImage: string;
  afterImage: string;
  beforeLabel?: string;
  afterLabel?: string;
  caption?: string;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforeImage,
  afterImage,
  beforeLabel = 'Before · Conceptual',
  afterLabel = 'After · Conceptual',
  caption,
}) => {
  const [position, setPosition] = useState(52);

  return (
    <div className="space-y-3">
      <div className="relative aspect-[16/10] w-full overflow-hidden border border-champagne/25 bg-obsidian-soft select-none">
        <img
          src={afterImage}
          alt={afterLabel}
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={beforeImage}
            alt={beforeLabel}
            loading="lazy"
            className="h-full w-full object-cover filter saturate-[0.55] contrast-[0.95]"
          />
        </div>
        <div
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-champagne"
          style={{ left: `${position}%` }}
        >
          <div className="absolute top-1/2 left-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-champagne bg-obsidian/90 text-champagne">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>
        <span className="absolute top-4 left-4 bg-obsidian/80 px-3 py-1 text-[11px] tracking-widest uppercase text-ivory">
          {beforeLabel}
        </span>
        <span className="absolute top-4 right-4 bg-obsidian/80 px-3 py-1 text-[11px] tracking-widest uppercase text-champagne">
          {afterLabel}
        </span>
        <input
          type="range"
          min={5}
          max={95}
          value={position}
          aria-label="Compare before and after transformation"
          onChange={(e) => setPosition(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      {caption && <p className="text-xs text-taupe">{caption}</p>}
    </div>
  );
};
