/** Arrow heads. */


/** The arrow heads. `grey`: also those of a sequence story's earlier messages, their ids ending `-g`. */
export function markers(id: string, grey: boolean): string {
  const all = `<defs>
<marker id="${id}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="vc-marker" d="M0,0L10,5L0,10z"/></marker>
<marker id="${id}-circle" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><circle class="vc-marker" cx="5" cy="5" r="4"/></marker>
<marker id="${id}-cross" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="vc-marker-open" d="M1,1L9,9M9,1L1,9"/></marker>
<marker id="${id}-msg" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="vc-msg-marker" d="M0,0L10,5L0,10z"/></marker>
<marker id="${id}-msg-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="vc-msg-marker-open" d="M0,0L10,5L0,10"/></marker>
<marker id="${id}-msg-cross" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path class="vc-msg-marker-open" d="M1,1L9,9M9,1L1,9"/></marker>
<marker id="${id}-msg-async" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="vc-msg-marker-open" d="M0,0L10,5"/></marker>
</defs>`.replace(/\n/g, '');
  if (!grey) return all;
  const messages = all.slice(all.indexOf(`<marker id="${id}-msg"`), -7);
  return `${all.slice(0, -7)}${messages.replace(/ id="[^"]*/g, '$&-g').replace(/ class="[^"]*/g, '$& vc-past')}</defs>`;
}
