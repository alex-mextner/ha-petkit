// Header and grouped-card styling adapted from Petkit Device Cards (MIT).
import { css } from "lit";
export const styles = css`
  :host {
    display: block; max-width:880px; margin-inline:auto;
    --petkit-accent: var(--primary-color, #087f8c);
    --petkit-soft: color-mix(in srgb, var(--petkit-accent) 9%, var(--ha-card-background, var(--card-background-color, #fff)));
    --petkit-line: var(--divider-color, rgba(127,127,127,.2));
    color: var(--primary-text-color, #202a32);
    font-family: var(--paper-font-body1_-_font-family, inherit);
    font-size: 14px;
  }
  * { box-sizing: border-box; }
  ha-card {
    display: block; position: relative; overflow: hidden;
    padding: 22px; border-radius: var(--ha-card-border-radius, 22px);
    background: var(--ha-card-background, var(--card-background-color, #fff));
    box-shadow: var(--ha-card-box-shadow, none);
    border: 1px solid var(--ha-card-border-color, var(--petkit-line));
  }
  .card-header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; margin-bottom:20px; }
  .title { display:flex; flex-direction:column; gap:5px; min-width:0; }
  h2 { margin:0; font-size:1.4rem; font-weight:650; line-height:1.2; overflow-wrap:anywhere; letter-spacing:-.025em; }
  .model { color:var(--secondary-text-color); font-size:.78rem; letter-spacing:.04em; }
  .badge { display:inline-flex; align-items:center; gap:6px; color:var(--petkit-accent); background:var(--petkit-soft); border-radius:99px; padding:8px 10px; font-size:.73rem; white-space:nowrap; }
  .badge ha-icon { --mdc-icon-size:16px; }
  .hero { display:flex; gap:18px; align-items:center; padding:18px; border-radius:16px; background:var(--petkit-soft); margin-bottom:14px; }
  .fountain { flex:0 0 64px; width:64px; height:72px; color:var(--petkit-accent); }
  .hero-copy { min-width:0; }
  .hero h3 { margin:0 0 8px; font-size:1.12rem; font-weight:600; line-height:1.3; }
  .water { display:flex; align-items:flex-start; gap:6px; font-size:.83rem; color:var(--secondary-text-color); }
  .water ha-icon { --mdc-icon-size:17px; flex-shrink:0; }
  .critical { color:var(--error-color, #c33131); }
  .warning { color:var(--warning-color, #a56b00); }
  .metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-bottom:20px; }
  .stale { opacity:.65; }
  .metric { border:1px solid var(--petkit-line); border-radius:14px; padding:14px; min-width:0; background:none; color:inherit; text-align:left; cursor:pointer; font:inherit; }
  .metric-title { display:flex; align-items:center; gap:6px; color:var(--secondary-text-color); font-size:.78rem; }
  .metric-title ha-icon { --mdc-icon-size:18px; }
  .metric-value { display:block; font-size:1.9rem; font-weight:650; letter-spacing:-.045em; line-height:1.2; margin:10px 0; }
  .metric-value small { font-size:.8rem; font-weight:400; margin-left:4px; letter-spacing:0; }
  .metric-caption { display:block; margin-top:8px; font-size:.73rem; color:var(--secondary-text-color); line-height:1.35; }
  progress { display:block; height:5px; width:100%; border:0; border-radius:5px; overflow:hidden; color:var(--petkit-accent); background:var(--petkit-line); accent-color:var(--petkit-accent); }
  progress::-webkit-progress-bar { background:var(--petkit-line); border-radius:5px; }
  progress::-webkit-progress-value { background:var(--petkit-accent); border-radius:5px; }
  progress::-moz-progress-bar { background:var(--petkit-accent); border-radius:5px; }
  .metric.warning progress { accent-color:var(--warning-color, #a56b00); }
  .metric.warning progress::-webkit-progress-value { background:var(--warning-color, #a56b00); }
  .metric.warning progress::-moz-progress-bar { background:var(--warning-color, #a56b00); }
  .section { border-top:1px solid var(--petkit-line); padding-top:12px; margin-top:12px; }
  .section-heading, summary { font-size:.86rem; font-weight:600; letter-spacing:.01em; }
  .section-heading { margin:4px 0 10px; }
  details { border-top:1px solid var(--petkit-line); margin-top:12px; }
  summary { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:48px; cursor:pointer; list-style:none; }
  summary::-webkit-details-marker { display:none; }
  summary::after { content:"⌄"; font-size:1.1rem; color:var(--secondary-text-color); }
  details[open] summary::after { transform:rotate(180deg); }
  .section-description, .note { font-size:.76rem; color:var(--secondary-text-color); line-height:1.5; margin:5px 0 10px; }
  .control-row { display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:52px; padding:5px 0; }
  .control-label { display:flex; flex-direction:column; gap:3px; line-height:1.4; min-width:0; }
  .control-label small { color:var(--secondary-text-color); font-size:.73rem; }
  input, select, button { font:inherit; }
  input:not([type=checkbox]), select { background:var(--input-fill-color, var(--secondary-background-color, #f3f5f7)); border:1px solid var(--petkit-line); color:var(--primary-text-color); border-radius:10px; min-height:44px; padding:8px 10px; }
  input[type=number] { width:95px; text-align:right; }
  input[type=time] { width:120px; }
  select { max-width:150px; }
  .number-control { display:flex; align-items:center; gap:7px; flex-shrink:0; }
  .unit { font-size:.73rem; color:var(--secondary-text-color); min-width:16px; }
  .toggle { min-width:52px; min-height:44px; display:flex; align-items:center; justify-content:center; cursor:pointer; }
  .toggle input { appearance:none; width:44px; height:26px; border:0; border-radius:20px; margin:0; background:var(--disabled-color, #92979c); cursor:pointer; position:relative; }
  .toggle input::after { content:""; position:absolute; top:3px; left:3px; width:20px; height:20px; border-radius:50%; background:var(--switch-unchecked-button-color, #fff); transition:transform .15s; }
  .toggle input:checked { background:var(--petkit-accent); }
  .toggle input:checked::after { transform:translateX(18px); }
  :focus-visible { outline:3px solid var(--petkit-accent); outline-offset:3px; }
  button { min-height:44px; border:1px solid var(--petkit-line); border-radius:10px; background:none; color:inherit; padding:10px 12px; cursor:pointer; }
  button:hover:not(:disabled) { background:var(--petkit-soft); }
  button.primary { background:var(--petkit-accent); color:var(--text-primary-color, #fff); border-color:var(--petkit-accent); }
  button.primary:hover:not(:disabled) { filter:brightness(.95); }
  button.icon { padding:10px; border:0; }
  button.icon ha-icon { --mdc-icon-size:18px; }
  :disabled { opacity:.5; cursor:not-allowed !important; }
  .maintenance-actions { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px; }
  .maintenance-actions button { font-size:.82rem; }
  .alert, .status { display:flex; align-items:center; gap:8px; border-radius:10px; padding:10px 12px; margin:12px 0; font-size:.82rem; line-height:1.45; }
  .alert { background:color-mix(in srgb,var(--error-color,#c33131) 9%,transparent); color:var(--error-color,#c33131); }
  .status { background:var(--petkit-soft); color:var(--secondary-text-color); }
  .status.critical { color:var(--error-color,#c33131); background:color-mix(in srgb,var(--error-color,#c33131) 9%,transparent); }
  .status.warning { color:var(--warning-color,#a56b00); background:color-mix(in srgb,var(--warning-color,#a56b00) 9%,transparent); }
  .alert span { flex:1; overflow-wrap:anywhere; }
  .reading { display:flex; align-items:baseline; justify-content:space-between; gap:16px; min-height:44px; padding:8px 0; border-bottom:1px solid var(--petkit-line); width:100%; border-radius:0; border-top:0; border-left:0; border-right:0; text-align:left; }
  .reading:last-child { border-bottom:0; }
  .reading-name { min-width:0; }
  .reading-name small { display:block; color:var(--secondary-text-color); font-size:.7rem; }
  .reading-value { text-align:right; color:var(--secondary-text-color); max-width:55%; overflow-wrap:anywhere; }
  footer { margin-top:16px; color:var(--secondary-text-color); font-size:.7rem; line-height:1.5; }
  dialog { color:var(--primary-text-color,#202a32); background:var(--ha-card-background,var(--card-background-color,#fff)); border:1px solid var(--petkit-line); border-radius:18px; max-width:min(400px,calc(100vw - 32px)); padding:24px; }
  dialog::backdrop { background:rgba(0,0,0,.45); }
  dialog h3 { margin:0 0 12px; }
  dialog p { line-height:1.5; }
  .dialog-actions { display:flex; justify-content:flex-end; gap:10px; margin-top:24px; }
  @media (max-width:400px) {
    ha-card { padding:16px; }
    .card-header { gap:10px; }
    h2 { font-size:1.2rem; }
    .badge { font-size:.68rem; padding:7px; }
    .badge .badge-text { display:none; }
    .hero { padding:14px; gap:12px; }
    .fountain { flex-basis:48px; width:48px; }
    .metric { padding:12px; }
    .control-row { gap:8px; }
    .control-label { font-size:.85rem; }
    input[type=number] { width:82px; }
    .maintenance-actions { grid-template-columns:1fr; }
  }
  @media (prefers-reduced-motion:reduce) { * { transition:none !important; } }
`;
