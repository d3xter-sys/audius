const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Single-hue sequential ramp for a dark surface: dim = few plays, bright = many.
const RAMP = ['#16304f', '#1b4a80', '#2169b4', '#338ced', '#6db1fa', '#b4d8fd'];

/** Plays by weekday and hour (UTC). Server-rendered; each cell carries its value in a title. */
export function Heatmap({ matrix }: { matrix: number[][] }) {
  const max = Math.max(1, ...matrix.flat());
  const color = (v: number): string | undefined => {
    if (v <= 0) return undefined;
    const idx = Math.min(RAMP.length - 1, Math.floor((v / max) * RAMP.length));
    return RAMP[idx];
  };
  return (
    <div className="overflow-x-auto" role="img" aria-label="Plays by weekday and hour of day, UTC">
      <div className="min-w-[560px]">
        <div className="ml-10 grid grid-cols-24 gap-[2px] text-[10px] text-muted" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center">
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
        </div>
        {matrix.map((row, d) => (
          <div key={DAYS[d]} className="mt-[2px] flex items-center">
            <span className="w-10 text-xs text-muted">{DAYS[d]}</span>
            <div className="grid flex-1 gap-[2px]" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
              {row.map((v, h) => (
                <span
                  key={h}
                  title={`${DAYS[d]} ${String(h).padStart(2, '0')}:00 UTC · ${v} ${v === 1 ? 'play' : 'plays'}`}
                  className="h-6 rounded-[4px] bg-raised"
                  style={{ background: color(v) }}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="mt-3 flex items-center justify-end gap-2 text-[11px] text-muted" aria-hidden>
          <span>Fewer</span>
          {RAMP.map((c) => (
            <span key={c} className="h-3 w-3 rounded-[3px]" style={{ background: c }} />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
