import { LogOut, PowerOff, RotateCcw, X } from 'lucide-react';

interface SettingsModalProps {
  open: boolean;
  inCockpit: boolean;
  onClose: () => void;
  onLeaveSession: () => void;
  onResetVehicle: () => void;
}

export function SettingsModal({
  open,
  inCockpit,
  onClose,
  onLeaveSession,
  onResetVehicle,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl bg-zinc-950 border border-zinc-800 shadow-2xl p-6 text-zinc-100">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-800">
          <h2
            id="settings-dialog-title"
            className="font-display text-xl font-bold text-white"
          >
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white hover:border-zinc-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {inCockpit ? (
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => {
                onResetVehicle();
                onClose();
              }}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm font-medium flex items-center justify-center gap-2 hover:bg-zinc-800 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Controls</span>
            </button>

            <button
              type="button"
              onClick={onLeaveSession}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-rose-500 cursor-pointer"
            >
              <PowerOff className="w-4 h-4" />
              <span>Leave / Terminate Game</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] px-5 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-sm font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
