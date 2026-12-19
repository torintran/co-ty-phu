// UI mixin: opens the fullscreen invest and stock market screens. Every trade goes through `this.act`
// (a shared player action), so the screens work the same offline and online.
export class MarketPanelsMixin {
  openInvest(game, me, opts = {}) {
    if (this.modalOpen) return;
    this._investUi?.close?.();
    import('../investMarket.js').then(({ openInvestMarket }) => {
      this._investUi = openInvestMarket(game, me, null, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
        confirmAction: (msg, y, n) => this.confirmAction(msg, y, n),
      }, {
        invest: (founderId, n, fromFloat) => this.act({ op: 'invest', founderId, n, fromFloat: !!fromFloat }),
      }, { tradeable: opts.tradeable !== false && opts.readOnly !== true });
    });
  }

  // ---------- Stock Market (Fullscreen K-line) ----------
  openStock(game, player, opts = {}) {
    const tradeable = opts.tradeable !== false && opts.readOnly !== true;
    this._stockUi?.close?.();
    import('../stockMarket.js').then(({ openStockMarket }) => {
      this._stockUi = openStockMarket(game, player, null, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
      }, {
        buy: (ind, n) => this.act({ op: 'buyStock', ind, n }),
        sell: (ind, n) => this.act({ op: 'sellStock', ind, n }),
        openShort: (ind, n) => this.act({ op: 'openShort', ind, n }),
        coverShort: (ind, n) => this.act({ op: 'coverShort', ind, n }),
      }, { tradeable, readOnly: !tradeable });
    });
  }
}
