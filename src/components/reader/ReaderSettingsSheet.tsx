import {
  Code2,
  Columns2,
  Crop,
  Eye,
  Lock,
  Maximize2,
  RotateCcw,
  ScrollText,
  Smartphone,
  Sun,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_READER_STATE,
  type EpaperColorMode,
  type ItemType,
  type ReaderFont,
  type ReaderState,
  type ReaderTheme,
} from '../../db/schema';
import { useBackHandler } from '../../hooks/useBackHandler';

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
  useBackHandler(isOpen, onClose, 220);

  if (!isOpen) return null;

  const isPagedCanvas =
    itemType === 'book-capture' || (itemType === 'pdf' && state.epaperMode === 'canvas');
  const isReflow =
    itemType === 'md' ||
    itemType === 'epub' ||
    (itemType === 'html' && !state.htmlAllowJs) ||
    (itemType === 'pdf' && state.epaperMode === 'reflow');

  const colorMode: EpaperColorMode = state.epaperColorMode || 'smart';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-start sm:justify-end bg-black/10 sm:bg-transparent p-0 sm:pt-14 sm:pr-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:w-96 bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[62dvh] sm:max-h-[calc(100dvh-5rem)] flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--inkly-border)] shrink-0">
          <div>
            <h2 className="font-serif text-base font-semibold">Reader Memory</h2>
            <p className="text-[11px] text-[var(--inkly-muted)]">Live preview · saved per book</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_READER_STATE })}
              title="Reset reader settings to defaults"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-xs">
          {/* Paper Theme */}
          <div className="space-y-2">
            <span className="font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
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
                  className={`py-2 px-2.5 rounded-lg border text-center font-medium transition-all ${
                    state.theme === val
                      ? 'ring-2 ring-[var(--inkly-accent)] border-[var(--inkly-accent)]'
                      : 'border-[var(--inkly-border)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* HTML Interactive vs Clean Reader Toggle */}
          {itemType === 'html' && (
            <div className="space-y-2 pt-2 border-t border-[var(--inkly-border)]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                HTML Execution Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ htmlAllowJs: true })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.htmlAllowJs
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  JS On (As Made)
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ htmlAllowJs: false })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    !state.htmlAllowJs
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  Clean Reader
                </button>
              </div>
              <p className="text-[11px] text-[var(--inkly-muted)]">
                {state.htmlAllowJs
                  ? 'Scripts and original author styles run inside an isolated sandbox.'
                  : 'Scripts stripped; formatted in Inkly e-paper typography with full highlights.'}
              </p>
            </div>
          )}

          {/* EPUB Layout & Style Controls */}
          {itemType === 'epub' && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--inkly-border)]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                EPUB Reading Flow
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ epubLayout: 'paginated' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.epubLayout !== 'scrolled'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  Paginated
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ epubLayout: 'scrolled' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.epubLayout === 'scrolled'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  Continuous Scroll
                </button>
              </div>
              <button
                type="button"
                onClick={() => onChange({ epubPublisherStyles: !state.epubPublisherStyles })}
                className={`w-full py-2 px-3 rounded-lg border font-medium text-left flex items-center justify-between ${
                  state.epubPublisherStyles
                    ? 'bg-[var(--inkly-surface)] border-[var(--inkly-accent)]'
                    : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                }`}
              >
                <span>Include Publisher CSS</span>
                <span className="font-mono text-[11px]">
                  {state.epubPublisherStyles ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          )}

          {/* PDF Dual-Mode Switcher */}
          {itemType === 'pdf' && (
            <div className="space-y-2 pt-2 border-t border-[var(--inkly-border)]">
              <span className="font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                PDF Engine Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ epaperMode: 'canvas' })}
                  className={`py-2 px-3 rounded-lg border font-medium ${
                    state.epaperMode === 'canvas'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  E-Paper Canvas
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ epaperMode: 'reflow' })}
                  className={`py-2 px-3 rounded-lg border font-medium ${
                    state.epaperMode === 'reflow'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  Smart Reflow
                </button>
              </div>
            </div>
          )}

          {/* E-Paper Scan Controls */}
          {isPagedCanvas && (
            <div className="space-y-3 pt-2 border-t border-[var(--inkly-border)]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                Page Size & E-Paper Restoration
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ fitMode: 'width' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.fitMode === 'width'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
                  max={3.0}
                  step={0.05}
                  value={state.canvasZoom || 1}
                  onChange={(e) => onChange({ canvasZoom: parseFloat(e.target.value) })}
                  className="w-full accent-[var(--inkly-ink)]"
                />
              </label>

              <div className="space-y-1.5">
                <span className="block">Color & Artwork Handling</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['smart', 'Smart'],
                      ['crisp', 'Crisp B&W'],
                      ['original', 'Original'],
                    ] as [EpaperColorMode, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onChange({
                          epaperColorMode: val,
                          epaperFilter: val !== 'original',
                        })
                      }
                      className={`py-1.5 px-2 rounded-lg border font-medium ${
                        colorMode === val
                          ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                          : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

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
                  className="w-full accent-[var(--inkly-ink)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ splitSpread: !state.splitSpread, spreadSide: 'left' })}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                    state.splitSpread
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
            <div className="space-y-3 pt-2 border-t border-[var(--inkly-border)]">
              <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                Typography
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['serif', 'Serif', 'font-serif'],
                    ['sans', 'Sans', 'font-sans'],
                    ['mono', 'Mono', 'font-mono'],
                  ] as [ReaderFont, string, string][]
                ).map(([font, label, cls]) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => onChange({ fontFamily: font })}
                    className={`py-2 rounded-lg border font-medium ${cls} ${
                      state.fontFamily === font
                        ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                        : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
                  className="w-full accent-[var(--inkly-ink)]"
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
                  className="w-full accent-[var(--inkly-ink)]"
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
                  className="w-full accent-[var(--inkly-ink)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Side Margins</span>
                  <span className="font-mono">{state.marginPx}px</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={64}
                  step={4}
                  value={state.marginPx}
                  onChange={(e) => onChange({ marginPx: parseInt(e.target.value, 10) })}
                  className="w-full accent-[var(--inkly-ink)]"
                />
              </label>
            </div>
          )}

          {/* Reader Locks */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--inkly-border)]">
            <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
              Focus & Device Locks
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChange({ lockTouch: !state.lockTouch })}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border font-medium ${
                  state.lockTouch
                    ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                    : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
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
                    ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                    : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                }`}
              >
                {state.keepAwake ? <Sun className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                Wake Lock {wakeActive ? '· On' : ''}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" />
                Orientation
              </span>
              <select
                value={state.lockOrientation}
                onChange={(e) =>
                  onChange({ lockOrientation: e.target.value as ReaderState['lockOrientation'] })
                }
                className="inkly-select h-8 pl-3"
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
