// Admin colours, read before the page draws so it never flashes: Light (default), Dark, or Auto (follows the device).
(function () { var t = 'light'; try { t = localStorage.getItem('pbt-admin-theme') || 'light'; } catch (e) { /* storage blocked: light */ } if (t !== 'dark' && t !== 'auto') t = 'light'; document.documentElement.setAttribute('data-theme', t); })();
// The PC menu can be closed to a slim icon bar; the choice is remembered on this computer.
(function () { try { if (localStorage.getItem('pbt-admin-nav') === 'folded') document.documentElement.setAttribute('data-nav', 'folded'); } catch (e) { /* storage blocked: menu open */ } })();
