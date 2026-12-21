/*
 * Starter: a plugin made the way every PocketGod plugin is made (docs/plugin-kit.md): its sources, its parts, its
 * actions, on PocketGod's plugin kit (kit/, put there by PocketGod). Copy this folder, rename it, and make it yours.
 */
(function () {
  'use strict';
  const kit = window.PGKit, pg = kit.pg, { esc } = kit.words;

  // what it reads through PocketGod: each source once, with what it is for
  kit.source('location', {
    name: 'Location', from: 'the phone: satellites, Wi-Fi and cell towers', item: 'location', every: 30000,
    why: 'where you are, shown here', read: () => pg.location(),
  });

  // its parts: each drawn from what was read, again whenever it changes. The headline's title names what is there
  // (a few words, never a sentence); the line under it is short (the rules for words: docs/plugin-kit.md)
  kit.part('#headline', () => {
    const p = kit.value('location');
    return `<span class="one">Where you are</span><span class="two">${p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}, within ${esc(kit.words.metres(p.accuracy))}` : 'Reading the phone\u2026'}</span>`;
  });
  kit.part('#c-where', () => {
    const p = kit.value('location');
    if (!p) return `<h2>Where${kit.when('location')}</h2>${kit.state('location')}`;
    return `<h2>Where${kit.when('location')}</h2><p class="sum">${esc(p.lat.toFixed(5))}, ${esc(p.lon.toFixed(5))}</p>`
      + `<dl><dt>Within</dt><dd>${esc(kit.words.metres(p.accuracy))}</dd><dt>Altitude</dt><dd>${esc(Math.round(p.altitude || 0))} m</dd></dl>`;
  });
  kit.part('#c-sources', () => `<h2>Sources</h2>${kit.ledger()}`);

  // its actions for agents (sources is the kit's own)
  kit.action('readings', 'Everything it has read, as data', () => ({ location: kit.value('location') }));

  // what its chat's agent is told is open (with how each source stands, the kit's own): short
  kit.context(() => {
    const p = kit.value('location');
    return { where: p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}, within ${kit.words.metres(p.accuracy)}` : 'not known yet' };
  });

  kit.start({ asks: ['location'] });
})();
