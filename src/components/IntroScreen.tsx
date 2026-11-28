import { ArrowRight, Code2, Cpu, Gamepad2, Radio } from 'lucide-react';

interface IntroScreenProps {
  onEnterCockpit: () => void;
}

export function IntroScreen({ onEnterCockpit }: IntroScreenProps) {
  return (
    <main className="h-dvh w-screen bg-black text-zinc-100 flex flex-col items-center justify-center px-4 py-4 relative overflow-hidden">
      {/* Subtle radial depth without cluttering the pure black background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(254,240,138,0.07),transparent_58%)]"
      />

      <div className="relative z-10 w-full max-w-4xl flex flex-col items-center text-center">
        <img
          src="/assets/aistudio/image_8e367a84.png"
          alt="Quarky Logo"
          className="h-44 w-44 sm:h-56 sm:w-56 object-contain"
          draggable={false}
        />

        <p className="-mt-4 sm:-mt-5 font-tech uppercase text-xs sm:text-sm font-semibold tracking-[0.24em] text-zinc-300 mb-3">
          YOUR RELIABLE PARTNER
        </p>

        <h1 className="font-tech uppercase text-4xl sm:text-6xl font-bold tracking-[0.14em] text-white leading-none">
          Quarky Drive
        </h1>

        <div className="mt-6 flex items-center justify-center w-full sm:w-auto">
          <button
            type="button"
            onClick={onEnterCockpit}
            className="w-full sm:w-auto min-h-[54px] px-10 py-4 rounded-xl bg-amber-200 text-black font-display font-bold text-lg tracking-wide flex items-center justify-center gap-3 hover:bg-amber-100 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
          >
            <span>Enter Vehicle Control</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>

        {/* Compact 4-column architecture overview */}
        <div className="mt-8 w-full max-w-3xl pt-4 border-t border-zinc-800/70 grid grid-cols-2 lg:grid-cols-4 gap-3.5 text-left">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-zinc-300 font-medium text-xs">
              <Gamepad2 className="w-3.5 h-3.5 text-amber-200/80 shrink-0" />
              <span>Proportional Steering</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Drag the wheel with mouse or touch. Larger rotation angles map
              directly to wider differential turns.
            </p>
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-zinc-300 font-medium text-xs">
              <Cpu className="w-3.5 h-3.5 text-amber-200/80 shrink-0" />
              <span>D · N · P · R Shifter</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Pull the right-side lever through Drive, Short Stop, Park, and
              Reverse with instant motor lock protection.
            </p>
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-zinc-300 font-medium text-xs">
              <Radio className="w-3.5 h-3.5 text-amber-200/80 shrink-0" />
              <span>Hazard &amp; E-Stop</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Independent left/right turn blinkers, double-flash hazard lights,
              and instant E-Stop alarm lock.
            </p>
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-zinc-300 font-medium text-xs">
              <Code2 className="w-3.5 h-3.5 text-amber-200/80 shrink-0" />
              <span>Simultaneous Bridge</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Python and PictoBlox read live drive telemetry and send parallel
              hardware commands simultaneously.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
