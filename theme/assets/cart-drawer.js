/**
 * Scrunch & Create - Slide-Out Cart Drawer Controller
 * Why: Coordinates live Ajax Drawer rendering, overlay/keyboard focus trapping,
 * recommendation category filtering (Scrunchies, Hair Clips, Hair Bows), variant
 * switching, 1-tap Ajax add-to-cart, promo code copy, and configurable gift milestone sync.
 */
class CartDrawer extends HTMLElement {
  constructor() {
    super();

    this.activeRecCategory = 'all';
    this.giftSyncInFlight = false;
    this.giftDismissStorageKey = 'sc_cart_gift_dismissed_variant';

    this.addEventListener('keyup', (evt) => evt.code === 'Escape' && this.close());
    this.bindDelegatedEvents();
    this.setHeaderCartIconAccessibility();

    // Also run gift-threshold check cleanly whenever storefront PDP/cards update cart externally
    if (typeof subscribe === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
      subscribe(PUB_SUB_EVENTS.cartUpdate, (event) => {
        if (!event || event.source === 'cart-items' || event.source === 'cart-drawer-gift') return;
        this.afterDrawerRender();
      });
    }
  }

  /**
   * Attaches persistent delegated click and change handlers at the <cart-drawer> root
   * so Section Rendering API DOM replacements never break interactive controls.
   * @returns {void}
   */
  bindDelegatedEvents() {
    this.addEventListener('click', (evt) => {
      if (evt.target.closest('#CartDrawer-Overlay')) {
        this.close();
        return;
      }

      const tabBtn = evt.target.closest('[data-rec-tab]');
      if (tabBtn) {
        evt.preventDefault();
        this.setRecommendationTab(tabBtn.dataset.recTab || 'all');
        return;
      }

      const addBtn = evt.target.closest('[data-sc-rec-add], [data-sc-claim-gift]');
      if (addBtn) {
        evt.preventDefault();
        const isGiftClaim = addBtn.hasAttribute('data-sc-claim-gift');
        if (isGiftClaim) {
          try {
            window.sessionStorage.removeItem(this.giftDismissStorageKey);
          } catch {
            // Ignore restricted storage
          }
        }
        this.handleQuickAdd(addBtn, isGiftClaim);
        return;
      }

      const copyBtn = evt.target.closest('[data-sc-copy-code]');
      if (copyBtn) {
        evt.preventDefault();
        this.handleCopyCode(copyBtn);
        return;
      }

      const giftRemoveBtn = evt.target.closest('cart-remove-button[data-sc-gift-remove="true"]');
      if (giftRemoveBtn) {
        const btnEl = giftRemoveBtn.querySelector('button[data-variant-id]');
        if (btnEl?.dataset?.variantId) {
          try {
            window.sessionStorage.setItem(this.giftDismissStorageKey, btnEl.dataset.variantId);
          } catch {
            // Ignore restricted storage
          }
        }
      }
    });

    this.addEventListener('change', (evt) => {
      const variantSelect = evt.target.closest('[data-rec-variant-select]');
      if (variantSelect) {
        this.handleRecVariantChange(variantSelect);
      }
    });
  }

  /**
   * Binds accessible drawer open triggers on the header cart icon bubble.
   * @returns {void}
   */
  setHeaderCartIconAccessibility() {
    const cartLink = document.querySelector('#cart-icon-bubble');
    if (!cartLink) return;

    cartLink.setAttribute('role', 'button');
    cartLink.setAttribute('aria-haspopup', 'dialog');
    cartLink.addEventListener('click', (event) => {
      event.preventDefault();
      this.open(cartLink);
    });
    cartLink.addEventListener('keydown', (event) => {
      if (event.code.toUpperCase() === 'SPACE' || event.code.toUpperCase() === 'ENTER') {
        event.preventDefault();
        this.open(cartLink);
      }
    });
  }

  /**
   * Opens the cart drawer, closes any competing overlay drawers, and restores active UI state.
   * @param {HTMLElement|null} [triggeredBy] - Triggering element for focus restoration on close
   * @returns {void}
   */
  open(triggeredBy) {
    // Ensure Wishlist drawer closes cleanly if open so mobile screens never stack drawers
    const wishlistDrawer = document.getElementById('sc-wishlist-drawer');
    if (wishlistDrawer && wishlistDrawer.classList.contains('is-open')) {
      wishlistDrawer.classList.remove('is-open');
      wishlistDrawer.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('sc-wishlist-open');
    }

    if (this.classList.contains('active')) {
      this.afterDrawerRender();
      return;
    }

    if (triggeredBy) this.setActiveElement(triggeredBy);
    const cartDrawerNote = this.querySelector('[id^="Details-"] summary');
    if (cartDrawerNote && !cartDrawerNote.hasAttribute('role')) {
      this.setSummaryAccessibility(cartDrawerNote);
    }

    setTimeout(() => {
      this.classList.add('animate', 'active');
    });

    this.addEventListener(
      'transitionend',
      () => {
        const containerToTrapFocusOn = this.querySelector('#CartDrawer');
        const focusElement = this.querySelector('.sc-cart-close') || this.querySelector('.drawer__inner');
        if (containerToTrapFocusOn && focusElement) {
          trapFocus(containerToTrapFocusOn, focusElement);
        }
      },
      { once: true }
    );

    document.body.classList.add('overflow-hidden');
    this.afterDrawerRender();
    this.querySelector('cart-drawer-items')?.dispatchViewEvent();
  }

  /**
   * Closes the cart drawer and restores focus cleanly.
   * @returns {void}
   */
  close() {
    this.classList.remove('active');
    removeTrapFocus(this.activeElement);
    document.body.classList.remove('overflow-hidden');
  }

  /**
   * Enhances cart note disclosure summary accessibility attributes.
   * @param {HTMLElement} cartDrawerNote - Summary element inside cart drawer note details
   * @returns {void}
   */
  setSummaryAccessibility(cartDrawerNote) {
    cartDrawerNote.setAttribute('role', 'button');
    cartDrawerNote.setAttribute('aria-expanded', 'false');

    if (cartDrawerNote.nextElementSibling?.getAttribute('id')) {
      cartDrawerNote.setAttribute('aria-controls', cartDrawerNote.nextElementSibling.id);
    }

    cartDrawerNote.addEventListener('click', (event) => {
      event.currentTarget.setAttribute('aria-expanded', !event.currentTarget.closest('details').hasAttribute('open'));
    });

    cartDrawerNote.parentElement?.addEventListener('keyup', onKeyUpEscape);
  }

  /**
   * Applies fresh section HTML from Ajax add/change responses, preserves scroll and filter tabs, and opens drawer.
   * @param {Object} parsedState - JSON response from Shopify Ajax Cart endpoints containing `.sections`
   * @param {Object} [options] - Render behavior options
   * @param {boolean} [options.preserveScroll=false] - Preserve internal scroll positions
   * @param {boolean} [options.skipOpen=false] - Update contents silently without forcing drawer open
   * @param {boolean} [options.skipGiftSync=false] - Skip automatic gift check on explicit gift removal
   * @returns {void}
   */
  renderContents(parsedState, options = {}) {
    if (!parsedState || !parsedState.sections) return;

    const scrollContainer = this.querySelector('[data-sc-cart-scroll]');
    const recsTrack = this.querySelector('[data-sc-recs-track]');
    const prevScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
    const prevRecsScrollLeft = recsTrack ? recsTrack.scrollLeft : 0;

    if (parsedState.id) this.productId = parsedState.id;

    // Sync top-level <cart-drawer> is-empty state strictly from server-rendered section markup
    if (parsedState.sections['cart-drawer']) {
      const parsedDoc = new DOMParser().parseFromString(parsedState.sections['cart-drawer'], 'text/html');
      const incomingDrawer = parsedDoc.querySelector('cart-drawer');
      if (incomingDrawer) {
        this.classList.toggle('is-empty', incomingDrawer.classList.contains('is-empty'));
      } else {
        this.classList.remove('is-empty');
      }
    }

    this.getSectionsToRender().forEach((section) => {
      const html = parsedState.sections[section.id];
      if (!html) return;
      const sectionElement = section.selector
        ? document.querySelector(section.selector)
        : document.getElementById(section.id);

      if (!sectionElement) return;
      const inner = this.getSectionInnerHTML(html, section.selector);
      if (inner !== null) {
        sectionElement.innerHTML = inner;
      }
    });

    if (options.preserveScroll) {
      const nextScroll = this.querySelector('[data-sc-cart-scroll]');
      const nextTrack = this.querySelector('[data-sc-recs-track]');
      if (nextScroll && prevScrollTop > 0) nextScroll.scrollTop = prevScrollTop;
      if (nextTrack && prevRecsScrollLeft > 0) nextTrack.scrollLeft = prevRecsScrollLeft;
    }

    this.afterDrawerRender({ skipGiftSync: !!options.skipGiftSync });

    if (!options.skipOpen) {
      setTimeout(() => {
        this.open();
      });
    }
  }

  /**
   * Re-applies active recommendation category filter tab and synchronizes gift milestone state after DOM updates.
   * @param {Object} [options] - Render options
   * @param {boolean} [options.skipGiftSync=false] - Skip automatic gift sync when explicitly removing the gift
   * @returns {void}
   */
  afterDrawerRender(options = {}) {
    if (this.activeRecCategory) {
      this.setRecommendationTab(this.activeRecCategory, false);
    }

    const cartDrawerNote = this.querySelector('[id^="Details-"] summary');
    if (cartDrawerNote && !cartDrawerNote.hasAttribute('role')) {
      this.setSummaryAccessibility(cartDrawerNote);
    }

    if (!options.skipGiftSync) {
      this.syncGiftMilestone();
    }
  }

  /**
   * Switches recommendation cards between All, Scrunchies, Hair Clips, and Hair Bows without reload.
   * @param {string} category - Category slug ('all', 'scrunchies', 'hair-clips', 'hair-bows')
   * @param {boolean} [resetScroll=true] - Reset carousel horizontal scroll back to start on manual tab click
   * @returns {void}
   */
  setRecommendationTab(category, resetScroll = true) {
    const targetCat = category || 'all';
    const tabs = this.querySelectorAll('[data-rec-tab]');
    const cards = this.querySelectorAll('[data-rec-card]');
    if (!tabs.length || !cards.length) return;

    const matchingTab = Array.from(tabs).find((t) => t.dataset.recTab === targetCat);
    const activeCat = matchingTab ? targetCat : 'all';
    this.activeRecCategory = activeCat;

    tabs.forEach((tab) => {
      const selected = tab.dataset.recTab === activeCat;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    });

    cards.forEach((card) => {
      const cardCat = card.dataset.recCategory;
      const shouldShow = activeCat === 'all' || cardCat === activeCat;
      card.hidden = !shouldShow;
    });

    if (resetScroll) {
      const track = this.querySelector('[data-sc-recs-track]');
      if (track) track.scrollLeft = 0;
    }
  }

  /**
   * Updates recommendation card thumbnail, live price, compare price, and Add variant ID on selector change.
   * @param {HTMLSelectElement} select - Variant selector dropdown inside `.sc-rec-card`
   * @returns {void}
   */
  handleRecVariantChange(select) {
    const card = select.closest('[data-rec-card]');
    const option = select.selectedOptions?.[0];
    if (!card || !option) return;

    const addBtn = card.querySelector('[data-sc-rec-add]');
    if (addBtn) addBtn.dataset.variantId = option.value;

    const img = card.querySelector('[data-rec-img]');
    const nextImg = option.dataset.variantImg;
    if (img && nextImg) {
      img.src = nextImg;
      img.removeAttribute('srcset');
    }

    const priceEl = card.querySelector('[data-rec-price]');
    if (priceEl && option.dataset.variantPrice) {
      priceEl.textContent = option.dataset.variantPrice;
    }

    const compareEl = card.querySelector('[data-rec-compare]');
    if (compareEl) {
      const cmp = option.dataset.variantCompare;
      if (cmp) {
        compareEl.textContent = cmp;
        compareEl.hidden = false;
      } else {
        compareEl.textContent = '';
        compareEl.hidden = true;
      }
    }
  }

  /**
   * Executes 1-tap Ajax Cart API add-to-cart for recommendation cards or gift milestone claim buttons.
   * @param {HTMLElement} btn - Clicked Add button
   * @param {boolean} [isGiftClaim=false] - Whether this item represents the configured milestone gift
   * @returns {Promise<void>}
   */
  async handleQuickAdd(btn, isGiftClaim = false) {
    const variantId = btn.dataset.variantId;
    if (!variantId || btn.disabled || btn.classList.contains('is-loading')) return;

    const errorEl = document.getElementById('CartDrawer-CartErrors');
    if (errorEl) errorEl.textContent = '';

    btn.disabled = true;
    btn.classList.add('is-loading');

    try {
      const root = window.Shopify?.routes?.root || '/';
      const lineItem = { id: Number(variantId), quantity: 1 };
      if (isGiftClaim) {
        lineItem.properties = { _sc_gift_milestone: 'true' };
      }

      const response = await fetch(`${root}cart/add.js`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          items: [lineItem],
          sections: this.getSectionsToRender().map((s) => s.id),
          sections_url: window.location.pathname,
        }),
      });

      const data = await response.json();
      if (!response.ok || data.status) {
        throw new Error(data.description || data.message || window.cartStrings?.error || 'Could not add item');
      }

      btn.classList.remove('is-loading');
      btn.classList.add('is-added');

      this.renderContents(data, { preserveScroll: true, skipOpen: true });

      if (typeof publish === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
        publish(PUB_SUB_EVENTS.cartUpdate, {
          source: 'cart-drawer-upsell',
          productVariantId: variantId,
          cartData: data,
        });
      }
    } catch (err) {
      btn.disabled = false;
      btn.classList.remove('is-loading', 'is-added');
      if (errorEl) {
        errorEl.textContent = err.message || 'Unable to add item right now.';
        errorEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }

  /**
   * Synchronizes optional ₹0 auto-add gift milestone via Ajax Cart API without infinite loops or paid charges.
   * @returns {Promise<void>}
   */
  async syncGiftMilestone() {
    if (this.giftSyncInFlight) return;
    const tracker = this.querySelector('[data-sc-milestones]');
    if (!tracker) return;

    const giftEnabled = tracker.dataset.giftEnabled === 'true';
    if (!giftEnabled) return;

    const variantId = tracker.dataset.giftVariantId;
    const giftAvailable = tracker.dataset.giftAvailable === 'true';
    const giftPrice = Number(tracker.dataset.giftPrice);
    const autoAdd = tracker.dataset.giftAutoAdd === 'true';
    const giftUnlocked = tracker.dataset.giftUnlocked === 'true';
    const giftInCart = tracker.dataset.giftInCart === 'true';
    const giftLineKey = tracker.dataset.giftLineKey;
    const giftLineIndex = Number(tracker.dataset.giftLineIndex || '0');
    const nonGiftCount = Number(tracker.dataset.nonGiftCount || '0');

    // Reset manual dismissal if bag falls below qualifying threshold so re-earning unlocks smoothly
    if (!giftUnlocked || nonGiftCount === 0) {
      try {
        window.sessionStorage.removeItem(this.giftDismissStorageKey);
      } catch {
        // Ignore restricted storage
      }
    }

    const root = window.Shopify?.routes?.root || '/';
    const sectionIds = this.getSectionsToRender().map((s) => s.id);

    // Case 1: Remove free gift if bag fell below threshold or no non-gift items remain
    if (giftInCart && (!giftUnlocked || nonGiftCount === 0) && (giftLineKey || giftLineIndex > 0)) {
      this.giftSyncInFlight = true;
      try {
        const res = await fetch(`${root}cart/change.js`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            id: giftLineKey || undefined,
            line: giftLineKey ? undefined : giftLineIndex,
            quantity: 0,
            sections: sectionIds,
            sections_url: window.location.pathname,
          }),
        });
        const data = await res.json();
        if (res.ok && data?.sections) {
          this.renderContents(data, { preserveScroll: true, skipOpen: true, skipGiftSync: true });
          if (typeof publish === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
            publish(PUB_SUB_EVENTS.cartUpdate, { source: 'cart-drawer-gift', cartData: data });
          }
        }
      } catch {
        // Keep drawer interactive if sync call fails
      } finally {
        this.giftSyncInFlight = false;
      }
      return;
    }

    // Case 2: Auto-add free ₹0 gift when unlocked and not manually dismissed
    if (giftUnlocked && autoAdd && giftAvailable && giftPrice === 0 && !giftInCart && nonGiftCount > 0 && variantId) {
      let dismissedVariant = '';
      try {
        dismissedVariant = window.sessionStorage.getItem(this.giftDismissStorageKey) || '';
      } catch {
        dismissedVariant = '';
      }
      if (dismissedVariant === variantId) return;

      this.giftSyncInFlight = true;
      try {
        const res = await fetch(`${root}cart/add.js`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            items: [{ id: Number(variantId), quantity: 1, properties: { _sc_gift_milestone: 'true' } }],
            sections: sectionIds,
            sections_url: window.location.pathname,
          }),
        });
        const data = await res.json();
        if (res.ok && data?.sections) {
          this.renderContents(data, { preserveScroll: true, skipOpen: true, skipGiftSync: true });
          if (typeof publish === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
            publish(PUB_SUB_EVENTS.cartUpdate, { source: 'cart-drawer-gift', cartData: data });
          }
        }
      } catch {
        // Keep drawer interactive if sync call fails
      } finally {
        this.giftSyncInFlight = false;
      }
    }
  }

  /**
   * Copies configured promotional discount code cleanly to the shopper's clipboard.
   * @param {HTMLElement} btn - Clicked Copy button holding `data-sc-copy-code`
   * @returns {Promise<void>}
   */
  async handleCopyCode(btn) {
    const code = btn.dataset.scCopyCode;
    if (!code) return;
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = 'Copied ✓';
      setTimeout(() => {
        btn.textContent = original;
      }, 2000);
    } catch {
      btn.textContent = code;
    }
  }

  /**
   * Extracts target container innerHTML from a Shopify Section Rendering HTML payload.
   * @param {string} html - Raw section HTML string
   * @param {string} [selector='.shopify-section'] - CSS selector inside parsed document
   * @returns {string|null} Inner HTML or null when selector absent
   */
  getSectionInnerHTML(html, selector = '.shopify-section') {
    if (!html) return null;
    const match = new DOMParser().parseFromString(html, 'text/html').querySelector(selector);
    return match ? match.innerHTML : null;
  }

  /**
   * Returns Shopify sections required on Ajax cart updates.
   * @returns {Array<{id: string, selector?: string}>}
   */
  getSectionsToRender() {
    return [
      {
        id: 'cart-drawer',
        selector: '#CartDrawer',
      },
      {
        id: 'cart-icon-bubble',
      },
    ];
  }

  /**
   * Returns parsed DOM element from section HTML response.
   * @param {string} html - Raw section HTML string
   * @param {string} [selector='.shopify-section'] - CSS selector
   * @returns {Element|null}
   */
  getSectionDOM(html, selector = '.shopify-section') {
    return new DOMParser().parseFromString(html, 'text/html').querySelector(selector);
  }

  /**
   * Stores trigger element to restore focus when drawer closes.
   * @param {HTMLElement} element - Trigger DOM node
   * @returns {void}
   */
  setActiveElement(element) {
    this.activeElement = element;
  }
}

customElements.define('cart-drawer', CartDrawer);

class CartDrawerItems extends CartItems {
  getSectionsToRender() {
    return [
      {
        id: 'CartDrawer',
        section: 'cart-drawer',
        selector: '.drawer__inner',
      },
      {
        id: 'cart-icon-bubble',
        section: 'cart-icon-bubble',
        selector: '.shopify-section',
      },
    ];
  }
}

customElements.define('cart-drawer-items', CartDrawerItems);
