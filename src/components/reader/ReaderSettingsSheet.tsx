import { Columns2, Crop, Eye, Lock, Maximize2, Smartphone, Sun, Unlock, X } from 'lucide-react';
import type { ItemType, ReaderFont, ReaderState, ReaderTheme } from '../../db/schema';

interface ReaderSettingsSheetProps {
  isOpen: boolean;
  itemType: ItemType;
  state: ReaderState;
  wakeActive: boolean;
  onChange: (patch: Partial<ReaderState>) => void;
  onClose: () => void;
}

export function ReaderSettingsSheet({
  isOpen,
  itemType,
  state,
  wakeActive,
  onChange,
  onClose,
}: ReaderSettingsSheetProps) {
  if (!isOpen) return null;

  const isPagedCanvas =
    itemType === 'book-capture' || (itemType === 'pdf' && state.epaperMode === 'canvas');
  const isReflow =
    itemType === 'md' ||
    itemType === 'html' ||
    (itemType === 'pdf' && state.epaperMode === 'reflow');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[1px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[#F4F1EA] text-[#222222] border border-[#DDD7CB] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DDD7CB]">
          <div>
            <h2 className="font-serif text-base font-semibold">Reader Memory</h2>
            <p className="text-[11px] text-[#6B6860]">Saved automatically per book</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B6860] hover:bg-[#ECE8DF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* Paper Theme */}
          <div className="space-y-2">
            <span className="font-mono uppercase tracking-wider text-[11px] text-[#6B6860]">
              Paper Surface
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['kindle', 'E-Paper', '#F4F1EA', '#222222'],
                  ['sepia', 'Sepia', '#EDE3D2', '#2B2318'],
                  ['oled', 'OLED Night', '#000000', '#E5E1D8'],
                ] as [ReaderTheme, string, string, string][]
              ).map(([val, label, bg, fg]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChange({ theme: val })}
                  style={{ backgroundColor: bg, color: fg }}
                  className={`py-2.5 px-3 rounded-lg border text-center font-medium transition-all ${
                    state.theme === val
                      ? 'ring-2 ring-[#222222] border-[#222222]'
                      : 'border-[#DDD7CB]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* PDF Dual-Mode Switcher */}
          {itemType === 'pdf' && (
            <div className="space-y-2">
              <span className="font-mono uppercase tracking-wider text-[11px] text-[#6B6860]">
                PDF Engine Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ epaperMode: 'canvas' })}
                  className={`py-2 px-3 rounded-lg border font-medium ${
                    state.epaperMode === 'canvas'
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  E-Paper Canvas
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ epaperMode: 'reflow' })}
                  className={`py-2 px-3 rounded-lg border font-medium ${
                    state.epaperMode === 'reflow'
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  Smart Reflow
                </button>
              </div>
            </div>
          )}

          {/* E-Paper Scan Controls */}
          {isPagedCanvas && (
            <div className="space-y-3 pt-1 border-t border-[#DDD7CB]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[#6B6860]">
                Page Size & E-Paper Restoration
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ fitMode: 'width' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.fitMode === 'width'
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Fit Width
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ fitMode: 'page' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.fitMode === 'page'
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  Fit Screen
                </button>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Page Zoom</span>
                  <span className="font-mono">{Math.round((state.canvasZoom || 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={2.0}
                  step={0.05}
                  value={state.canvasZoom || 1}
                  onChange={(e) => onChange({ canvasZoom: parseFloat(e.target.value) })}
                  className="w-full accent-[#222222]"
                />
              </label>

              <label className="flex items-center justify-between gap-3">
                <span>Adaptive Ink Filter</span>
                <input
                  type="checkbox"
                  checked={state.epaperFilter}
                  onChange={(e) => onChange({ epaperFilter: e.target.checked })}
                  className="accent-[#222222]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Ink Contrast</span>
                  <span className="font-mono">{state.contrast.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={2.2}
                  step={0.05}
                  value={state.contrast}
                  onChange={(e) => onChange({ contrast: parseFloat(e.target.value) })}
                  className="w-full accent-[#222222]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ splitSpread: !state.splitSpread, spreadSide: 'left' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.splitSpread
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  Split Spread
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ autoCrop: !state.autoCrop })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.autoCrop
                      ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                      : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  Auto-Crop
                </button>
              </div>
            </div>
          )}

          {/* Reflow Typography Controls */}
          {isReflow && (
            <div className="space-y-3 pt-1 border-t border-[#DDD7CB]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[#6B6860]">
                Typography
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['serif', 'Serif'],
                    ['sans', 'Sans'],
                    ['mono', 'Mono'],
                  ] as [ReaderFont, string][]
                ).map(([font, label]) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => onChange({ fontFamily: font })}
                    className={`py-2 rounded-lg border font-medium ${
                      state.fontFamily === font
                        ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                        : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Font Size</span>
                  <span className="font-mono">{state.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={34}
                  step={1}
                  value={state.fontSize}
                  onChange={(e) => onChange({ fontSize: parseInt(e.target.value, 10) })}
                  className="w-full accent-[#222222]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Line Height</span>
                  <span className="font-mono">{state.lineHeight.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={1.3}
                  max={2.1}
                  step={0.05}
                  value={state.lineHeight}
                  onChange={(e) => onChange({ lineHeight: parseFloat(e.target.value) })}
                  className="w-full accent-[#222222]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Measure (Width)</span>
                  <span className="font-mono">{state.columnWidthCh}ch</span>
                </div>
                <input
                  type="range"
                  min={48}
                  max={96}
                  step={2}
                  value={state.columnWidthCh}
                  onChange={(e) => onChange({ columnWidthCh: parseInt(e.target.value, 10) })}
                  className="w-full accent-[#222222]"
                />
              </label>
            </div>
          )}

          {/* Reader Locks */}
          <div className="space-y-2.5 pt-1 border-t border-[#DDD7CB]">
            <span className="block font-mono uppercase tracking-wider text-[11px] text-[#6B6860]">
              Focus & Device Locks
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChange({ lockTouch: !state.lockTouch })}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                  state.lockTouch
                    ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                    : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                }`}
              >
                {state.lockTouch ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                Touch Lock
              </button>
              <button
                type="button"
                onClick={() => onChange({ keepAwake: !state.keepAwake })}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                  state.keepAwake
                    ? 'bg-[#222222] text-[#F4F1EA] border-[#222222]'
                    : 'border-[#DDD7CB] hover:bg-[#ECE8DF]'
                }`}
              >
                {state.keepAwake ? <Sun className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                Wake Lock {wakeActive ? '· On' : ''}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[#222222]">
                <Smartphone className="w-3.5 h-3.5" />
                Orientation
              </span>
              <select
                value={state.lockOrientation}
                onChange={(e) =>
                  onChange({ lockOrientation: e.target.value as ReaderState['lockOrientation'] })
                }
                className="px-2.5 py-1.5 rounded-lg border border-[#DDD7CB] bg-[#ECE8DF] text-[#222222]"
              >
                <option value="none">Auto</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
