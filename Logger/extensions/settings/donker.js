(function() {
  if (window.__ghk_donkerOn) return;

  // Dark mode for the hotel's own windows. donker-css.js holds the generated rules (see
  // tools/donker/maak.py); this file adds what a stylesheet conversion can't reach: scrollbars
  // (pictures) and texts that carry their own colour (shop pages). Switched by Settings >
  // Appearance > Dark Mode in content.js, through the class on <html>.
  const EXTRA = `
    /* The hotel's scrollbar parts are light pictures: a thin bar without arrows instead */
    html.ghk-dark .nitro-card ::-webkit-scrollbar, html.ghk-dark .popover ::-webkit-scrollbar { width:10px; height:10px; background:transparent; }
    html.ghk-dark .nitro-card ::-webkit-scrollbar-track, html.ghk-dark .popover ::-webkit-scrollbar-track { background:transparent!important; border:0!important; }
    html.ghk-dark .nitro-card ::-webkit-scrollbar-thumb, html.ghk-dark .popover ::-webkit-scrollbar-thumb { background:#50525f content-box!important; border:2px solid transparent!important; border-radius:6px; min-height:32px; }
    html.ghk-dark .nitro-card ::-webkit-scrollbar-thumb:hover, html.ghk-dark .popover ::-webkit-scrollbar-thumb:hover, html.ghk-dark .nitro-card ::-webkit-scrollbar-thumb:active, html.ghk-dark .popover ::-webkit-scrollbar-thumb:active { background:#5f6276 content-box!important; }
    html.ghk-dark .nitro-card ::-webkit-scrollbar-button:vertical:start:decrement, html.ghk-dark .popover ::-webkit-scrollbar-button:vertical:start:decrement,
    html.ghk-dark .nitro-card ::-webkit-scrollbar-button:vertical:end:increment, html.ghk-dark .popover ::-webkit-scrollbar-button:vertical:end:increment,
    html.ghk-dark .nitro-card ::-webkit-scrollbar-button:horizontal:start:decrement, html.ghk-dark .popover ::-webkit-scrollbar-button:horizontal:start:decrement,
    html.ghk-dark .nitro-card ::-webkit-scrollbar-button:horizontal:end:increment, html.ghk-dark .popover ::-webkit-scrollbar-button:horizontal:end:increment { display:none!important; width:0!important; height:0!important; }
    /* With a main colour of your own the bar takes that colour */
    html.ghk-kleur.ghk-dark :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb { background:#5a60b5 content-box!important; }
    html.ghk-kleur.ghk-dark :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb:hover, html.ghk-kleur.ghk-dark :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb:active { background:#7378c6 content-box!important; }
    html.ghk-dark .nitro-card ::-webkit-scrollbar-corner { background:transparent; }
    /* The minimize button in a title bar is a white picture; in the messenger it is the close button */
    html.ghk-dark .nitro-card .nitro-card-header .nitro-card-header-minimize, html.ghk-dark .nitro-friends-messenger .nitro-card-header .nitro-card-header-close { box-sizing:border-box; border:1px solid #17181c; border-radius:4px; background:linear-gradient(#d9dae2,#d9dae2) center 11px/9px 3px no-repeat, linear-gradient(#5b5d6b 50%,#484a56 50%); box-shadow:inset 0 0 0 1px #6d6f7e; }
    html.ghk-dark .nitro-card .nitro-card-header .nitro-card-header-minimize:hover, html.ghk-dark .nitro-friends-messenger .nitro-card-header .nitro-card-header-close:hover { background:linear-gradient(#fff,#fff) center 11px/9px 3px no-repeat, linear-gradient(#6d6f7e 50%,#5b5d6b 50%); box-shadow:inset 0 0 0 1px #868898; }
    /* Fields the hotel gives no colour of its own: the browser would make them white */
    :where(html.ghk-dark .nitro-card) :where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select) { background-color:#22232a; color:#ece9e9; }
    html.ghk-dark :is(.nitro-furni-chooser-widget, .nitro-user-chooser-widget, .nitro-group-forum) .content { border-color:#3e4049; }
    html.ghk-dark .nitro-card .form-check-input:not(:checked) { background-color:#3c3e48; border-color:#7c7f8d; }
    /* Personaliseren: the box with all frames, banners, ... stayed light */
    html.ghk-dark .user-customize .item-grid-container { background:#292a30!important; border-color:#3c3e47!important; box-shadow:none!important; outline-color:#3c3e47!important; }
    /* Navigator: the converted colours are too bright for a list you read */
    html.ghk-dark .nitro-navigator .navigator-grid:not(.two-columns) .navigator-item:nth-child(odd),
    html.ghk-dark .nitro-navigator .navigator-grid.two-columns .navigator-item:nth-child(4n-2),
    html.ghk-dark .nitro-navigator .navigator-grid.two-columns .navigator-item:nth-child(4n-3) { background:#292a30; }
    html.ghk-dark .nitro-navigator .navigator-item:hover { background:#3a3c45!important; }
    html.ghk-dark .nitro-navigator .navigator-tab { color:#b4bac6!important; }
    /* How busy a room is: clear green, yellow and red (owner: no dusty tints); empty is grey */
    html.ghk-dark .nitro-navigator .badge { border-radius:6px; background-color:#3b3d48!important; }
    html.ghk-dark .nitro-navigator .badge .count { color:#fff; text-shadow:0 1px 1px rgba(0,0,0,.35); } /* white on every colour (owner: no mix of black and white) */
    html.ghk-dark .nitro-navigator .badge.green { background-color:#2c9c68!important; }
    html.ghk-dark .nitro-navigator .badge.orange { background-color:#cf8a14!important; }
    html.ghk-dark .nitro-navigator .badge.red { background-color:#dd4b5b!important; }
    html.ghk-dark .nitro-navigator .badge .icon { filter:brightness(0) invert(1); }
    html.ghk-dark .nitro-navigator .icon-navigator-info { background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' fill='none' stroke='%239a9dab' stroke-width='1.5' stroke-linecap='round'%3E%3Ccircle cx='9' cy='9' r='6.5'/%3E%3Cpath d='M9 8.5v3.5M9 5.8v.1'/%3E%3C/svg%3E") no-repeat center; }
    html.ghk-dark .nitro-navigator .icon-navigator-info:hover { filter:brightness(1.5); }
    html.ghk-dark .nitro-navigator .extra { display:none!important; } /* Maak kamer / Ergens nieuw: owner never uses them */
    html.ghk-dark .nitro-navigator svg.text-secondary { color:#a6b0ff!important; }
    /* Buttons: flat, one shape, Gheloo's purple for the main action */
    html.ghk-dark .nitro-card .btn-primary, html.ghk-dark .nitro-card .btn-success, html.ghk-dark .nitro-card .btn-danger, html.ghk-dark .nitro-card .btn-warning { border:0!important; border-radius:7px; box-shadow:none!important; outline:0; transition:background-color .12s; }
    html.ghk-dark .nitro-card .btn-primary { background:#5a60b5!important; color:#fff!important; }
    html.ghk-dark .nitro-card .btn-primary:hover { background:#6a71cc!important; }
    html.ghk-dark .nitro-card .btn-primary.btn-secondary { background:#3d3f4a!important; color:#e4e5ec!important; }
    html.ghk-dark .nitro-card .btn-primary.btn-secondary:hover { background:#4b4e5b!important; }
    html.ghk-dark .nitro-card .btn-secondary:not(.btn-primary):not(.menu > .btn) { border:0!important; border-radius:7px; box-shadow:none!important; background:#5a60b5!important; color:#fff!important; }
    html.ghk-dark .nitro-card .btn-secondary:not(.btn-primary):not(.menu > .btn):hover { background:#6a71cc!important; }
    html.ghk-dark .nitro-catalog-layout-marketplace-grid .btn-secondary + .btn-secondary { background:#3a3d58!important; color:#d3d7ff!important; }
    html.ghk-dark .nitro-catalog-layout-marketplace-grid .btn-secondary + .btn-secondary:hover { background:#484c70!important; }
    html.ghk-dark .nitro-card .btn-success { background:#2f7a48!important; color:#fff!important; }
    html.ghk-dark .nitro-card .btn-success:hover { background:#399257!important; }
    html.ghk-dark .nitro-card .btn-danger { background:#a13c44!important; }
    html.ghk-dark .nitro-card .btn-danger:hover { background:#bb4952!important; }
    html.ghk-dark .nitro-card .btn-warning { background:#9a6a24!important; color:#fff!important; }
    html.ghk-dark .nitro-card .btn.disabled, html.ghk-dark .nitro-card .btn:disabled { opacity:.5; }
    html.ghk-dark .nitro-card .btn-primary, html.ghk-dark .nitro-card .btn-success { min-height:26px; }
    /* The hotel's font has no bold: the browser smears the normal letters instead, which glows on dark */
    html.ghk-dark .nitro-card { font-synthesis-weight:none; }
    html.ghk-dark .nitro-card :is(.fw-bold, b, strong) { color:#fff; }
    /* Present window: no hotel card picture, arrows on both sides of the name, round colours */
    html.ghk-dark .nitro-catalog-gift .content-area { gap:12px!important; padding:12px!important; }
    html.ghk-dark .nitro-catalog-gift .form-group { gap:5px; }
    html.ghk-dark .nitro-catalog-gift .form-control { min-height:30px; padding:4px 10px; border:0!important; border-radius:8px!important; background:#26272e!important; color:#e4e5ec!important; }
    html.ghk-dark .nitro-catalog-gift .nitro-gift-card { width:auto!important; height:auto!important; min-height:132px; border:0!important; border-image:none!important; border-radius:10px; background:#3a3c46!important; }
    html.ghk-dark .nitro-catalog-gift .nitro-gift-card::before, html.ghk-dark .nitro-catalog-gift .nitro-gift-card::after { display:none!important; }
    html.ghk-dark .nitro-catalog-gift .nitro-gift-card > div:last-child { padding:10px 10px 8px 0!important; }
    html.ghk-dark .nitro-catalog-gift .gift-message { min-height:84px; padding:8px 10px; border-radius:8px; background:#26272e!important; color:#e4e5ec!important; resize:none; }
    html.ghk-dark .nitro-catalog-gift .fst-italic { color:#c3c5d2!important; font-size:12px; }
    html.ghk-dark .nitro-catalog-gift .gift-preview { flex:none; display:flex; align-items:center; justify-content:center; width:92px; height:92px; border-radius:10px; background:#3a3c46; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div { flex:1; min-width:0; gap:8px!important; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div > div { align-items:center; gap:6px!important; min-height:42px; padding:0 6px; border-radius:10px; background:#3a3c46; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn-group { display:contents; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn-group + div { order:1; flex:1; min-width:0; text-align:center; align-items:center; gap:0!important; font-size:13px; line-height:17px; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn { flex:none; width:26px; height:26px; min-height:0; margin:0!important; padding:0; border-radius:50%!important; background:#4b4e5b!important; color:#e4e5ec!important; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn:hover { background:#6a71cc!important; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn + .btn { order:2; }
    html.ghk-dark .nitro-catalog-gift .gift-preview + div .btn svg { width:7px; height:12px; }
    html.ghk-dark .nitro-catalog-gift .w-100.btn-group { display:flex; justify-content:space-between; margin-top:4px; padding:2px; }
    html.ghk-dark .nitro-catalog-gift .w-100.btn-group .btn { flex:none; width:24px; height:24px; min-height:0; margin:0!important; padding:0; border:0!important; border-radius:50%!important; box-shadow:none!important; transition:transform .12s; }
    html.ghk-dark .nitro-catalog-gift .w-100.btn-group .btn:hover { transform:scale(1.12); }
    html.ghk-dark .nitro-catalog-gift .w-100.btn-group .btn.active { box-shadow:0 0 0 2px #303138,0 0 0 4px #a6b0ff!important; }
    html.ghk-dark .nitro-catalog-gift .btn-link { min-height:26px; border-radius:7px; background:#3d3f4a!important; color:#e4e5ec!important; text-decoration:none!important; }
    html.ghk-dark .nitro-catalog-gift .btn-link:hover { background:#4b4e5b!important; }
    html.ghk-dark .nitro-catalog-gift .content-area > div:last-child { gap:8px; }
    html.ghk-dark .nitro-catalog-gift .content-area > div:last-child > .btn { flex:1; }
    html.ghk-dark .nitro-catalog-gift .content-area > div:last-child > .btn-success { flex:2; }
    /* Wired Tool. The four kinds have their icon behind a light gradient: only the gradient goes */
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-header { height:38px; background:#3a3c46!important; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-header .wiredcreatortool-title { margin-top:7px; font-size:15px; text-shadow:none; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .variable-types { padding:0; background:none; justify-content:flex-start; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .variable-types .variable-type-button { border:0; border-radius:8px; background-blend-mode:normal; background-color:#4b4e5b; background-size:0 0,auto; transition:background-color .12s; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .variable-types .variable-type-button:not(.selected):hover { background-color:#5d6070; background-size:0 0,auto; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .variable-types .variable-type-button.selected { background-color:#6a71cc; background-size:0 0,auto; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table { border:0; border-radius:8px; background:#26272e; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table tr { background:none!important; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table tr:nth-child(2n) { background:#2c2d35!important; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table :is(td, th) { color:#e4e5ec; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table tr[style*="background-color"] { background:#5a60b5!important; } /* the chosen one */
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .wired-table tr:not(:first-child) { cursor:pointer; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .text-button { display:inline-flex; align-items:center; justify-content:center; border:0; border-radius:7px; background:#5a60b5!important; color:#fff; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .text-button:not(.disabled):hover { background:#6a71cc!important; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .text-button.disabled { background:#3d3f4a!important; color:#c3c5d2; opacity:.7; }
    html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-tab-content .inspection-preview, html.ghk-dark .nitro-wired-creator-tool .wiredcreatortool-settings-content .gray-area { border-radius:8px; background:#3a3c46; }
    /* YouTube */
    html.ghk-dark .youtube-tv-widget .avatars-line { display:flex; align-items:center; gap:10px; background:none; }
    html.ghk-dark .youtube-tv-widget .avatars-line::before, html.ghk-dark .youtube-tv-widget .avatars-line::after { content:""; flex:1; height:1px; background:#4b4e5b; }
    html.ghk-dark .youtube-tv-widget .avatars-header-text { padding:0; background:none; color:#c3c5d2!important; font-size:12px; text-shadow:none; }
    /* Sliders and ticks */
    html.ghk-dark .nitro-card input[type="range"] { accent-color:#6c7cff; }
    html.ghk-dark .nitro-card .form-check-input:checked { background-color:#5a60b5!important; border-color:#5a60b5!important; }
    /* Lists to choose from: the hotel's pixel letters are hard to read on dark */
    html.ghk-dark .nitro-card :is(.form-select, .form-control-select) { min-height:28px; padding-left:9px; border:0!important; border-radius:7px!important; font-family:"Ubuntu Custom",Ubuntu,system-ui,sans-serif!important; font-size:13px!important; color:#eceefb!important; }
    html.ghk-dark .nitro-card :is(.form-select, .form-control-select) option { font-family:Ubuntu,system-ui,sans-serif; font-size:13px; }
    /* The list that folds out is the browser's own (blue, another font) unless you ask for one you can style */
    @supports (appearance:base-select) {
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select):not([multiple], [size]), html.ghk-dark .nitro-card select:is(.form-select, .form-control-select):not([multiple], [size])::picker(select) { appearance:base-select; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select):not([multiple], [size]) { display:flex; flex-wrap:nowrap; align-items:center; gap:6px; padding-right:9px; white-space:nowrap; background-image:none!important; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select)::picker-icon { content:""; flex:none; width:7px; height:7px; margin:-4px 3px 0 auto; border:solid #c3c5d2; border-width:0 2px 2px 0; transform:rotate(45deg); }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select)::picker(select) { margin:3px 0; padding:4px; border:0; border-radius:8px; background:#26272e; color:#e4e5ec; box-shadow:0 6px 20px rgba(0,0,0,.5); max-height:280px; overflow-y:auto; scrollbar-width:thin; scrollbar-color:#5a60b5 transparent; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select) option { min-height:26px; padding:4px 9px; border-radius:5px; font-family:"Ubuntu Custom",Ubuntu,system-ui,sans-serif; font-weight:400; color:#e4e5ec; background:none; cursor:pointer; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select) option:is(:hover, :focus) { background:#3d3f4a; outline:0; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select) option:checked { background:#5a60b5; color:#fff; }
      html.ghk-dark .nitro-card select:is(.form-select, .form-control-select) option::checkmark { display:none; }
    }
    /* Profile */
    html.ghk-dark .user-profile .content-area .profile-tabs .tab { color:#b4bac6; transition:color .12s; }
    html.ghk-dark .user-profile .content-area .profile-tabs .tab:hover { color:#fff; border-bottom-color:#4b4e5b; }
    html.ghk-dark .user-profile .content-area .profile-tabs .tab.selected { color:#fff; border-bottom-color:#6c7cff; }
    html.ghk-dark .user-profile .group-details :is(.group-date, .group-members, .group-owner, .group-description) { background:#3a3c46!important; color:#dcdde6; border-radius:7px; }
    html.ghk-dark .user-profile .group-details .group-date .date-container, html.ghk-dark .user-profile .group-details .group-date .date-container * { color:#dcdde6; }
    html.ghk-dark .user-profile .group-details .btn-favorite, html.ghk-dark .user-profile .group-details [class*="btn-group-"] { background:#3a3d58!important; border:0!important; border-radius:7px; box-shadow:none!important; transition:background-color .12s; }
    html.ghk-dark .user-profile .group-details .btn-favorite:hover, html.ghk-dark .user-profile .group-details [class*="btn-group-"]:hover { background:#484c70!important; }
    html.ghk-dark .user-profile .group-details .btn-favorite .btn-text { font-size:12px; }
    html.ghk-dark .user-profile .group-details .btn-group-join { background:#2f7a48!important; }
    html.ghk-dark .user-profile .group-details .btn-group-join:hover { background:#399257!important; }
    html.ghk-dark .user-profile .group-details .btn-group-leave { background:#6e3249!important; }
    html.ghk-dark .user-profile .group-details .btn-group-leave:hover { background:#8a3f5b!important; }
    /* Group members */
    html.ghk-dark .nitro-group-members .member-list-item { background:#343640!important; border:0!important; border-radius:9px!important; padding:4px 8px!important; transition:background-color .12s; }
    html.ghk-dark .nitro-group-members .member-list-item:hover { background:#3f424e!important; }
    html.ghk-dark .nitro-group-members .member-list-item .fw-bold { color:#fff!important; font-size:13px; line-height:1.15; }
    html.ghk-dark .nitro-group-members .member-list-item .fw-bold:hover { color:#b4bcff!important; }
    html.ghk-dark .nitro-group-members .member-list-item .fst-italic { font-style:normal!important; font-size:10.5px; line-height:1.2; white-space:nowrap; color:#9a9dab!important; }
    html.ghk-dark .nitro-group-members .member-list-item > .flex-grow-1 { gap:2px!important; min-width:0; }
    html.ghk-dark .nitro-group-members .member-list-item > .flex-column:last-child { gap:5px!important; align-items:center; }
    html.ghk-dark .nitro-group-members .member-list-item .icon-deny { width:16px; height:16px; border-radius:5px; background:#4a4d5a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' stroke='%23d5d7e2' stroke-width='1.6' stroke-linecap='round'%3E%3Cpath d='M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6'/%3E%3C/svg%3E") no-repeat center!important; }
    html.ghk-dark .nitro-group-members .member-list-item .icon-deny:hover { background-color:#a13c44!important; }
    html.ghk-dark .nitro-group-members :is(.form-control, .form-select) { border:1px solid #454853!important; border-radius:7px!important; box-shadow:none!important; }
    html.ghk-dark .nitro-group-members :is(.form-control, .form-select):focus { border-color:#6c7cff!important; }
    html.ghk-dark .nitro-group-members .content-area > .justify-content-between .text-black { color:#b9bbc8!important; }
    /* Small fields the hotel gave no look at all (page number): the browser draws a white 3D edge */
    html.ghk-dark .nitro-card input:is([type=number], [type=text]):not([class]) { height:24px; padding:0 6px; border:1px solid #454853; border-radius:6px; background:#1f2026; color:#eceefb; outline:0; text-align:center; appearance:textfield; }
    html.ghk-dark .nitro-card input:is([type=number], [type=text]):not([class]):focus { border-color:#6c7cff; }
    html.ghk-dark .nitro-card input[type=number]:not([class])::-webkit-inner-spin-button { display:none; }
    /* Picture of the furni (shop, inventory): no white 3D edge */
    html.ghk-dark .nitro-card .room-preview-container .room-preview-image { border-radius:10px; overflow:hidden; }
    html.ghk-dark .nitro-card .room-preview-container .room-preview-image:after { border:0!important; border-radius:10px; box-shadow:inset 0 0 0 1px rgba(255,255,255,.09)!important; }
    /* Shop */
    html.ghk-dark .nitro-card .item-rotate-button { display:flex; gap:4px; width:auto; height:26px; top:10px; right:10px; }
    html.ghk-dark .nitro-card .item-rotate-button > div { width:26px; height:26px; border-radius:8px; background:rgba(24,25,32,.72) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.5 3L4.5 7l4 4'/%3E%3C/svg%3E") no-repeat center!important; transition:background-color .12s; }
    html.ghk-dark .nitro-card .item-rotate-button > .right-rotation { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5.5 3l4 4-4 4'/%3E%3C/svg%3E")!important; }
    html.ghk-dark .nitro-card .item-rotate-button > div:hover { background-color:#5a60b5!important; }
    html.ghk-dark .nitro-card .item-rotate-button > div:active { background-color:#6a71cc!important; }
    html.ghk-dark .nitro-card.nitro-catalog .nitro-catalog-navigation-grid-container .layout-grid-item.active:not(.clear-bg) { background-color:#40456e!important; }
    html.ghk-dark .nitro-catalog font[color="#0E668C"] { color:#b4bcff!important; }
    /* Opening a present: the hotel's white card picture away, the message light on dark */
    html.ghk-dark .nitro-gift-opening .content-area { padding:10px!important; }
    html.ghk-dark .nitro-gift-opening .content-area .justify-content-center:has(> .nitro-gift-card) { align-items:stretch!important; }
    html.ghk-dark .nitro-gift-opening .nitro-gift-card { width:100%; height:auto; min-height:112px; align-items:stretch; border:0; border-radius:10px; background:#2f313a; }
    html.ghk-dark .nitro-gift-opening .gift-face { width:70px; }
    html.ghk-dark .nitro-gift-opening .gift-face + div { padding:10px 10px 10px 0!important; }
    html.ghk-dark .nitro-gift-opening .gift-face + div > div { gap:8px!important; max-height:210px; padding:10px 12px; border-radius:8px; background:#1f2026; scrollbar-width:thin; scrollbar-color:#5a60b5 transparent; }
    html.ghk-dark .nitro-gift-opening .gift-message { color:#eceefb!important; font-size:14px; line-height:20px; white-space:pre-line; }
    html.ghk-dark .nitro-gift-opening .fst-italic { color:#a6b0ff!important; font-size:12px; }
    html.ghk-dark .nitro-gift-opening .btn { min-height:30px; }
    /* Friends list: one calm surface, colour only in what you point at or picked */
    .nitro-friends > .footer { display:none!important; } /* only a link to the site's settings (owner: away) */
    html.ghk-dark .nitro-friends .nitro-card-accordion-set.active, html.ghk-dark .nitro-friends .wrapper, html.ghk-dark .nitro-friends .content-area { background:#21222a!important; }
    html.ghk-dark .nitro-friends .nitro-card-accordion-set .nitro-card-accordion-set-header { background:#2a2b34; border:0; border-top:1px solid #1a1b21; color:#dcdde6; transition:background-color .12s; }
    html.ghk-dark .nitro-friends .nitro-card-accordion-set .nitro-card-accordion-set-header:hover { background:#33353f; }
    html.ghk-dark .nitro-friends .nitro-card-accordion-set .nitro-card-accordion-set-header * { color:inherit!important; }
    html.ghk-dark .nitro-friends .wrapper .friend-row:nth-child(n) { background:none; }
    html.ghk-dark .nitro-friends .wrapper .friend-row:not(.second_tab):hover { background:#2e303a; }
    html.ghk-dark .nitro-friends .wrapper .friend-row.bg-primary:nth-child(n) { background:#40456e!important; }
    html.ghk-dark .nitro-friends .wrapper .friend-row .icon-none { filter:grayscale(1); opacity:.55; transition:opacity .12s; }
    html.ghk-dark .nitro-friends .wrapper .friend-row .icon-none:hover { opacity:1; }
    html.ghk-dark .nitro-friends .wrapper :is(.actions-container, .action-requests-container, .search-container) { background:none; border:0; border-top:1px solid #2e303a; }
    html.ghk-dark .nitro-friends .wrapper .search-input { border:1px solid #373944!important; border-radius:6px; background:#1b1c23!important; color:#eceefb; }
    html.ghk-dark .nitro-friends .wrapper .search-input:focus { border-color:#6c7cff!important; }
    html.ghk-dark .nitro-friends .wrapper :is(.btn-actions, .btn-request, .btn-search) { border:0!important; outline:0!important; border-radius:6px; background:#33353f!important; color:#dcdde6; box-shadow:none!important; transition:background-color .12s; }
    html.ghk-dark .nitro-friends .wrapper .btn-actions .icon { filter:grayscale(1) invert(.85); }
    html.ghk-dark .nitro-friends .wrapper :is(.btn-actions, .btn-request, .btn-search):hover:not(.disabled, [disabled]) { background:#444755!important; box-shadow:none!important; }
    /* Conversations with friends */
    html.ghk-dark .nitro-friends-messenger .chat-messages .message-bubble::before, html.ghk-dark .nitro-friends-messenger .chat-messages .message-bubble::after, html.ghk-dark .nitro-friends-messenger .chat-messages .messages-group-left::before, html.ghk-dark .nitro-friends-messenger .chat-messages .messages-group-left::after, html.ghk-dark .nitro-friends-messenger .chat-messages .messages-group-right::before, html.ghk-dark .nitro-friends-messenger .chat-messages .messages-group-right::after { display:none!important; }
    html.ghk-dark .nitro-friends-messenger button { font-family:inherit; font-weight:600!important; text-shadow:none; }
    html.ghk-dark .nitro-friends-messenger { font-family:"Ubuntu Custom",system-ui,sans-serif!important; font-size:12px!important; }
    html.ghk-dark .nitro-friends-messenger .nitro-messenger-header-text { background:none; color:#eceefb; text-shadow:none; font-size:13px; }
    html.ghk-dark .nitro-friends-messenger .messenger-line { background-image:none; border-bottom:1px solid #41434e; padding-bottom:5px; }
    html.ghk-dark .nitro-friends-messenger .layout-grid-item-messenger { border:0!important; border-image:none!important; border-radius:9px; background:#3a3c46; }
    html.ghk-dark .nitro-friends-messenger .layout-grid-item-messenger.active { background:#484d78; box-shadow:0 0 0 2px #6c7cff inset; }
    html.ghk-dark .nitro-friends-messenger .messenger-button { border:0!important; border-image:none!important; border-radius:7px; background:#3d3f4a; color:#e4e5ec; height:26px; }
    html.ghk-dark .nitro-friends-messenger .messenger-button:hover { background:#4b4e5b; }
    html.ghk-dark .nitro-friends-messenger .chat-submit { background:#5a60b5; color:#fff; height:28px; bottom:15px; }
    html.ghk-dark .nitro-friends-messenger .chat-submit:hover { background:#6a71cc; }
    html.ghk-dark .nitro-friends-messenger :is(.follow, .profile, .clear) { width:26px; height:26px; border:0!important; border-radius:7px; background:#3d3f4a center no-repeat; transition:background-color .12s; }
    html.ghk-dark .nitro-friends-messenger :is(.follow, .profile, .clear):hover { background-color:#4b4e5b; }
    html.ghk-dark .nitro-friends-messenger .follow { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23e4e5ec' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 8h10M9 4l4 4-4 4'/%3E%3C/svg%3E"); }
    html.ghk-dark .nitro-friends-messenger .profile { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23e4e5ec' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='8' cy='5.2' r='2.7'/%3E%3Cpath d='M2.8 13.6c.6-2.7 2.6-4 5.2-4s4.6 1.3 5.2 4'/%3E%3C/svg%3E"); }
    html.ghk-dark .nitro-friends-messenger .clear { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23e4e5ec' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v3.5M9 7v3.5'/%3E%3C/svg%3E"); }
    html.ghk-dark .nitro-friends-messenger .chat-input-form { border:1px solid #454853!important; border-image:none!important; border-radius:8px; background:#1f2026!important; color:#eceefb; padding:5px 9px; height:28px; min-height:28px; }
    html.ghk-dark .nitro-friends-messenger .chat-input-form:focus { border-color:#6c7cff!important; }
    html.ghk-dark .nitro-friends-messenger .chat-input-form::placeholder { color:#8f91a0; }
    /* The list always ends above the input box: the hotel keeps it 200px high, so in a small window the last message went under it */
    html.ghk-dark .nitro-friends-messenger .content-area > .col-8 { flex:1 1 0; min-height:0; height:auto!important; }
    html.ghk-dark .nitro-friends-messenger .chat-messages { min-height:0!important; }
    html.ghk-dark .nitro-friends-messenger .chat-messages + .d-flex { flex:0 0 30px; height:30px!important; }
    html.ghk-dark .nitro-friends-messenger .thread-message { border:0; border-radius:9px!important; background:#383a44!important; color:#b9bbc8; font-size:11px; line-height:1.35; }
    html.ghk-dark .nitro-friends-messenger .chat-messages .message-bubble { border:0!important; border-image:none!important; border-radius:10px; background:#434653; color:#f1f2f8!important; padding:5px 10px!important; line-height:1.35; }
    html.ghk-dark .nitro-friends-messenger .chat-messages .messages-group-left .message-bubble { background:#5a60b5; }
    html.ghk-dark .nitro-friends-messenger .chat-messages .username { float:none; display:block; margin:0 0 1px; color:#a6b0ff; text-shadow:none; font-size:11px; }
    html.ghk-dark .nitro-friends-messenger .chat-messages .message-bubble-time { color:#8f91a0; font-size:10px; }
    /* Chat bubble menu (the chat bar itself stays light, owner's choice) */
    html.ghk-dark .nitro-chat-style-selector-container { background-color:#17181c; border-color:#000; }
    html.ghk-dark .nitro-chat-style-selector-container > .popover-arrow::before { border-top-color:#000; }
    html.ghk-dark .nitro-chat-style-selector-container > .popover-arrow::after { border-top-color:#17181c; }
    /* Fully black: the tiles get an edge */
    html.ghk-dark.ghk-zwart .nitro-card:not(.nitro-avatar-editor) .layout-grid-item:not(.active):not(.clear-bg) { box-shadow:0 0 0 1px #474955 inset; }
    html.ghk-dark.ghk-zwart .nitro-card.nitro-inventory .layout-grid-item:not(.active):not(.unseen):not(.clear-bg) { background-color:#33353e!important; }
    html.ghk-dark.ghk-zwart .nitro-card:not(.nitro-avatar-editor) .layout-grid-item.active:not(.clear-bg) { box-shadow:0 0 0 2px #6c7cff inset; }
    /* Text on something that stays light */
    html.ghk-dark .group-date .date-container, html.ghk-dark .group-date .date-container * { color:#3d2614; }
    html.ghk-dark .nitro-room-creator .goldfish { font-family:"Ubuntu Custom",Ubuntu,system-ui,sans-serif!important; font-size:13px!important; letter-spacing:normal; }
    html.ghk-dark .nitro-room-creator :is(input, textarea).goldfish { border:1px solid #454853!important; border-radius:7px; padding:6px 9px; background:#26272e!important; color:#eceefb!important; }
    html.ghk-dark .nitro-room-creator :is(input, textarea).goldfish:focus { border-color:#6a71cc!important; }
    html.ghk-dark .nitro-room-creator :is(input, textarea).goldfish::placeholder { color:#a9acba; }
    html.ghk-dark .nitro-room-creator .room-creator-grid-item { border:0!important; border-radius:8px!important; background:#3d3f4a!important; box-shadow:none!important; transition:background .12s; }
    html.ghk-dark .nitro-room-creator .room-creator-grid-item:hover { background:#4b4e5b!important; }
    html.ghk-dark .nitro-room-creator .room-creator-grid-item.active { background:#5a60b5!important; }
    html.ghk-dark .nitro-room-creator .room-creator-grid-item .goldfish { color:#e4e5ec!important; font-size:12px!important; }
    html.ghk-dark .nitro-room-creator .room-creator-grid-item .icon.creator-tile { filter:invert(1); }
    html.ghk-dark .nitro-card [data-ghk-licht] { color:var(--ghk-licht)!important; }
  `;
  const style = document.createElement('style');
  style.id = '__ghk_donker_style';
  style.textContent = (window.__ghk_donkerCss || '') + EXTRA;
  window.__ghk_donkerCss = null;
  if (window.__ghk_thema) window.__ghk_thema(style);
  // Last child of <html>: after every stylesheet of the hotel, also ones that load later
  function place() { if (document.documentElement) document.documentElement.appendChild(style); }
  if (document.body) place(); else document.addEventListener('DOMContentLoaded', place);

  // Dark text colours set on the element itself become a lighter tint of the same colour
  function lighten(rgb) {
    const m = rgb.match(/[\d.]+/g);
    if (!m || (m[3] !== undefined && +m[3] < 0.05)) return null;
    const r = m[0] / 255, g = m[1] / 255, b = m[2] / 255, max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2, d = max - min;
    if (0.299 * r + 0.587 * g + 0.114 * b > 0.5) return null;
    if (d < 0.13) return '#e4e4ea';
    const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
    const s = d / (1 - Math.abs(2 * l - 1)), mine = h >= 166 && h <= 282 && window.__ghk_hoofdkleur; // blue: your own colour
    if (mine) return 'hsl(' + Math.round(mine[0]) + ',' + Math.round(Math.min(mine[1] * 1.6, 0.8) * 100) + '%,80%)';
    return 'hsl(' + Math.round(h) + ',' + Math.round(Math.min(s, 0.8) * 100) + '%,70%)';
  }
  function fixTexts() {
    if (!document.documentElement.classList.contains('ghk-dark')) return;
    document.querySelectorAll('.nitro-card font[color], .nitro-card [style*="color"]').forEach(function(el) {
      const own = el.getAttribute('color') || el.style.color;
      if (el.__ghkOwn === own) return;
      el.__ghkOwn = own;
      el.removeAttribute('data-ghk-licht');
      if (!own || el.style.backgroundColor || el.closest('.nitro-infostand')) return; // text on its own background stays
      const light = lighten(getComputedStyle(el).color);
      if (light) { el.style.setProperty('--ghk-licht', light); el.setAttribute('data-ghk-licht', ''); }
    });
  }
  setInterval(fixTexts, 400);
  window.__ghk_teksten = function() { // another colour chosen
    document.querySelectorAll('.nitro-card font[color], .nitro-card [style*="color"]').forEach(function(el) { el.__ghkOwn = null; });
    fixTexts();
  };
  // New text in a window: give it its colour before it is on screen, else you see it change
  window.__ghk_ready(function() {
    new MutationObserver(function(list) {
      const fresh = list.some(function(m) { return m.addedNodes.length && m.target.closest && m.target.closest('.nitro-card') && Array.from(m.addedNodes).some(function(n) { return n.nodeType === 1; }); });
      if (fresh) fixTexts();
    }).observe(document.body, { childList: true, subtree: true });
  });

  window.__ghk_donkerOn = function(on) {
    document.documentElement.classList.toggle('ghk-dark', !!on);
    fixTexts();
  };
})();
