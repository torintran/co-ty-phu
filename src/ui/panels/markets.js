// UI mixin: opens the fullscreen invest, trade and stock market screens.
export class MarketPanelsMixin {
    openInvest(game, me, onChange, opts = {}) {
    if (this.modalOpen) return;
    this._investUi?.close?.();
    import('../investMarket.js').then(({ openInvestMarket }) => {
      this._investUi = openInvestMarket(game, me, onChange, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
        confirmAction: (msg, y, n) => this.confirmAction(msg, y, n),
      }, {}, { tradeable: opts.tradeable !== false && opts.readOnly !== true });
    });
  }

  /** @deprecated */
  openTrade(game, me, onPropose) {
    this.openInvest(game, me, () => onPropose?.({ invested: true }));
  }

  // ---------- Stock Market (Fullscreen K-line) ----------
  openStock(game, player, onChange, opts = {}) {
    const tradeable = opts.tradeable !== false && opts.readOnly !== true;
    this._stockUi?.close?.();
    import('../stockMarket.js').then(({ openStockMarket }) => {
      this._stockUi = openStockMarket(game, player, onChange, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
      }, {}, { tradeable, readOnly: !tradeable });
    });
  }
}
