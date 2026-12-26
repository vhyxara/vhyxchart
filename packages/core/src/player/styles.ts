/** The player's stylesheet. */


/* The player's colours: black and white, and navy with sky blue for a neon diagram. */
const LIGHT =
  '--vc-text:#121212;--vc-muted:#5c5c5c;--vc-surface:#fff;--vc-surface-2:#f5f5f5;--vc-border:#ddd;--vc-track:#d5d5d5;--vc-accent:#121212;--vc-accent-soft:#e4e4e4;--vc-on-accent:#fff';

const DARK =
  '--vc-text:#ededed;--vc-muted:#969696;--vc-surface:#0a0a0a;--vc-surface-2:#000;--vc-border:#222;--vc-track:#2a2a2a;--vc-accent:#ededed;--vc-accent-soft:#1f1f1f;--vc-on-accent:#000';

const NEON =
  '--vc-text:#e6e9f2;--vc-muted:#8a93a8;--vc-surface:#0d111b;--vc-surface-2:#0a0d15;--vc-border:rgba(148,163,184,.16);--vc-track:rgba(148,163,184,.18);--vc-accent:#38bdf8;--vc-accent-soft:rgba(56,189,248,.14);--vc-on-accent:#04121c';

/** A player of a diagram that is not neon. What is inside `:where` adds no strength to a rule. */
const PLAIN = '.vc-player:where(:not([data-vc-neon]))';

/** The same with no strength at all, so that a host page's own rule for the part wins. */
const WEAK = ':where(.vc-player:not([data-vc-neon]))';

const PLAYER_CSS = `
.vc-player{
  --vc-font:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Inter,sans-serif;
  --vc-mono:ui-monospace,SFMono-Regular,Menlo,monospace;
  --vc-radius:14px;
  ${LIGHT};
  --vc-ring:0 0 0 2px var(--vc-surface),0 0 0 4px var(--vc-accent);
  --vc-ease:cubic-bezier(.22,1,.36,1);
  position:relative;display:flex;flex-direction:column;max-width:100%;min-width:0;container-type:inline-size;container-name:vc-player;
  font-family:var(--vc-font);color:var(--vc-text);outline:none;
}
.vc-player[data-vc-theme=dark]{${DARK}}
.vc-player[data-vc-neon]{${NEON}}
@media (prefers-color-scheme:dark){.vc-player[data-vc-theme=auto]{${DARK}}}
:root[data-theme=dark] .vc-player[data-vc-theme=auto],.dark .vc-player[data-vc-theme=auto]{${DARK}}
:root[data-theme=light] .vc-player[data-vc-theme=auto],.light .vc-player[data-vc-theme=auto]{${LIGHT}}
.vc-player[data-layout=card]{background:var(--vc-surface);border:1px solid var(--vc-border);border-radius:var(--vc-radius);overflow:hidden}
.vc-player:focus-visible{box-shadow:var(--vc-ring);border-radius:var(--vc-radius)}
.vc-player[data-controls-position=top] .vc-controls{order:1}
.vc-player[data-controls-position=top] .vc-stage{order:2}
.vc-player[data-controls-position=top] .vc-caption{order:3}
.vc-player[data-controls-position=top] .vc-errors{order:4}

.vc-player .vc-header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid var(--vc-border)}
.vc-player[data-layout=plain] .vc-header{padding:0 0 10px}
.vc-player .vc-heading{display:flex;align-items:center;gap:10px;min-width:0}
.vc-player .vc-title{font-size:14px;font-weight:600;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vc-player .vc-step{font:500 11px/1 var(--vc-mono);color:var(--vc-muted);padding:4px 7px;border-radius:999px;background:var(--vc-surface-2);border:1px solid var(--vc-border);white-space:nowrap;font-variant-numeric:tabular-nums}
.vc-player .vc-header-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px 10px;margin-left:auto;min-width:0;max-width:100%}

.vc-player .vc-scenarios{display:inline-flex;gap:2px;padding:2px;border-radius:9px;background:var(--vc-surface-2);border:1px solid var(--vc-border);max-width:100%;overflow-x:auto;scrollbar-width:none}
.vc-player .vc-chip{all:unset;box-sizing:border-box;cursor:pointer;padding:4px 10px;border-radius:7px;font-size:12px;color:var(--vc-muted);white-space:nowrap;transition:color .2s var(--vc-ease),background-color .2s var(--vc-ease)}
.vc-player .vc-chip:hover{color:var(--vc-text)}
.vc-player .vc-chip[aria-selected=true]{background:var(--vc-surface);color:var(--vc-text);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.vc-player .vc-chip:focus-visible{box-shadow:var(--vc-ring)}

.vc-player .vc-toggle{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;font-size:12px;color:var(--vc-muted);border-radius:999px;padding:2px 2px 2px 6px}
.vc-player .vc-toggle:hover{color:var(--vc-text)}
.vc-player .vc-toggle:focus-visible{box-shadow:var(--vc-ring)}
.vc-player .vc-toggle-track{position:relative;width:30px;height:18px;border-radius:999px;background:var(--vc-track);transition:background-color .2s var(--vc-ease)}
.vc-player .vc-toggle-thumb{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .28s var(--vc-ease)}
.vc-player .vc-toggle[aria-checked=true] .vc-toggle-track{background:var(--vc-accent)}
.vc-player .vc-toggle[aria-checked=true] .vc-toggle-thumb{transform:translateX(12px)}
${WEAK} .vc-toggle-track,${WEAK} .vc-progress-track{outline:1px solid var(--vc-muted)}
${PLAIN} .vc-toggle .vc-toggle-thumb{background:var(--vc-muted)}
${PLAIN} .vc-toggle[aria-checked=true] .vc-toggle-thumb{background:var(--vc-on-accent)}
${PLAIN} .vc-chip:where([aria-selected=true],[aria-checked=true]){outline:1px solid var(--vc-text);outline-offset:-1px}

.vc-player .vc-stage{overflow:auto;max-width:100%;padding:14px}
.vc-player[data-layout=plain] .vc-stage{padding:0}
.vc-player .vc-stage>svg{display:block;max-width:100%;height:auto;margin:0 auto}
/* On phones a wide diagram shrinks only to --vc-min-scale (default 70%) of its natural size, then the stage scrolls sideways, so labels stay readable on phones */
@media (max-width:640px){.vc-player .vc-stage>svg[style*="--vc-natural-width"]{max-width:none;width:min(var(--vc-natural-width),max(100%,calc(var(--vc-natural-width) * var(--vc-min-scale,.7))))}}
.vc-player .vc-caption{min-height:20px;padding:0 16px 12px;font-size:13px;line-height:1.5;color:var(--vc-muted);text-align:center}
.vc-player[data-layout=plain] .vc-caption{padding:8px 0 0}

.vc-player .vc-controls{display:grid;grid-template-rows:1fr;transition:grid-template-rows .3s var(--vc-ease),opacity .2s var(--vc-ease)}
.vc-player .vc-controls[data-open=false]{grid-template-rows:0fr;opacity:0}
.vc-player .vc-controls-inner{min-height:0;overflow:hidden}
.vc-player .vc-bar{display:flex;align-items:center;gap:12px;padding:10px 14px;border-top:1px solid var(--vc-border);background:var(--vc-surface-2)}
.vc-player[data-controls-position=top] .vc-bar{border-top:0;border-bottom:1px solid var(--vc-border)}
.vc-player[data-layout=plain] .vc-bar{margin-top:10px;border:1px solid var(--vc-border);border-radius:12px}
.vc-player .vc-transport{display:flex;align-items:center;gap:2px}
.vc-player .vc-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;cursor:pointer;color:var(--vc-muted);transition:color .15s var(--vc-ease),background-color .15s var(--vc-ease),transform .1s var(--vc-ease)}
.vc-player .vc-btn:hover{color:var(--vc-text);background:var(--vc-accent-soft)}
.vc-player .vc-btn:active{transform:scale(.92)}
.vc-player .vc-btn:focus-visible{box-shadow:var(--vc-ring)}
.vc-player .vc-btn[data-primary]{width:36px;height:36px;margin:0 4px;border-radius:999px;background:var(--vc-accent);color:var(--vc-on-accent);box-shadow:0 2px 8px var(--vc-accent-soft)}
.vc-player .vc-btn[data-primary]:hover{filter:brightness(1.08);background:var(--vc-accent);color:var(--vc-on-accent)}
.vc-player .vc-timeline{flex:1 1 160px;display:flex;align-items:center;gap:10px;min-width:0}
.vc-player .vc-progress{position:relative;flex:1;height:22px;display:flex;align-items:center;border-radius:999px}
.vc-player .vc-progress-track{position:relative;width:100%;height:4px;border-radius:999px;background:var(--vc-track);overflow:visible}
.vc-player .vc-progress-fill{position:absolute;inset:0 auto 0 0;width:var(--vc-progress,0%);border-radius:inherit;background:var(--vc-accent)}
.vc-player .vc-progress-tick{position:absolute;top:50%;width:2px;height:8px;margin:-4px 0 0 -1px;border-radius:2px;background:var(--vc-track)}
.vc-player .vc-progress-tick[data-done]{background:var(--vc-surface);opacity:.55}
.vc-player .vc-progress-thumb{position:absolute;top:50%;left:var(--vc-progress,0%);width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:999px;background:var(--vc-surface);border:2px solid var(--vc-accent);box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .15s var(--vc-ease)}
.vc-player .vc-progress:hover .vc-progress-thumb{transform:scale(1.15)}
.vc-player .vc-progress:focus-within .vc-progress-thumb{box-shadow:var(--vc-ring)}
.vc-player .vc-range{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.vc-player .vc-time{font:500 12px/1 var(--vc-mono);color:var(--vc-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.vc-player .vc-speed{display:inline-flex;gap:1px;padding:2px;border-radius:8px;background:var(--vc-surface);border:1px solid var(--vc-border)}
.vc-player .vc-speed .vc-chip{padding:3px 7px;border-radius:6px;font:500 11px/1.2 var(--vc-mono)}
.vc-player .vc-speed .vc-chip[aria-checked=true]{background:var(--vc-accent-soft);color:var(--vc-accent);box-shadow:none}
${PLAIN} .vc-btn[data-primary]:focus-visible,${PLAIN} .vc-speed .vc-chip[aria-checked=true]:focus-visible{box-shadow:var(--vc-ring)}
${PLAIN} .vc-progress-tick:not([data-done]){background:var(--vc-muted)}
.vc-player .vc-errors{margin:0 14px 14px;font:12px var(--vc-mono);color:#ef4444;background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.35);border-radius:8px;padding:8px 10px;white-space:pre-wrap}
@container vc-player (max-width:560px){.vc-bar{flex-wrap:wrap;justify-content:space-between;gap:8px 10px}.vc-timeline{order:3;flex-basis:100%}}
@container vc-player (max-width:460px){.vc-header-actions{margin-left:0;width:100%;justify-content:space-between}}
@media (prefers-reduced-motion:reduce){.vc-player *,.vc-player .vc-controls{transition:none!important}}
`;

export function injectCss(doc: Document): void {
  if (doc.getElementById('vc-player-css')) return;
  const style = doc.createElement('style');
  style.id = 'vc-player-css';
  style.textContent = PLAYER_CSS;
  doc.head.appendChild(style);
}
