/**
 * Scrunch & Create - Liquid Glass Storefront Interactions
 * Why: Powers interactive wishlist persistence (localStorage), instant 1-click AJAX add-to-cart
 * from product cards, horizontal section carousels, and lightweight scroll reveal animations
 * without breaking Shopify Dawn's native custom elements.
 */
(function () {
  const WISHLIST_STORAGE_KEY = 'scrunch_create_wishlist_v1';

  /**
   * Reads saved wishlist items safely from localStorage.
   * @returns {Array<Object>} Saved product items
   */
  function getWishlist() {
    try {
      const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  /**
   * Persists wishlist items to localStorage and syncs all UI indicators.
   * @param {Array<Object>} items - Array of wishlist product records
   * @returns {void}
   */
  function saveWishlist(items) {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(items));
    } catch (err) {
      // Ignore storage quota errors in restricted browsing modes
    }
    syncWishlistUI(items);
  }

  /**
   * Escapes text safely before injecting into HTML strings.
   * @param {string} value - Raw text string
   * @returns {string} HTML-escaped string
   */
  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Synchronizes card heart buttons, header count badges, and the Wishlist Drawer DOM.
   * @param {Array<Object>} [items] - Optional preloaded wishlist items
   * @returns {void}
   */
  function syncWishlistUI(items) {
    const list = items || getWishlist();
    const idSet = new Set(list.map((item) => String(item.id)));

    // Sync header and drawer count badges
    document.querySelectorAll('.sc-wishlist-count, #sc-wishlist-drawer-count').forEach((badge) => {
      badge.textContent = String(list.length);
      if (badge.classList.contains('sc-wishlist-count')) {
        badge.classList.toggle('is-hidden', list.length === 0);
      }
    });

    // Sync all product card heart buttons across homepage and collection grids
    document.querySelectorAll('.sc-wishlist-btn[data-product-id]').forEach((btn) => {
      const pid = String(btn.getAttribute('data-product-id'));
      const active = idSet.has(pid);
      btn.classList.toggle('is-wishlisted', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // Render wishlist drawer body
    const container = document.getElementById('sc-wishlist-items');
    if (!container) return;

    if (list.length === 0) {
      const allUrl = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root ? window.Shopify.routes.root : '/') + 'collections/all';
      container.innerHTML =
        '<div class="sc-wishlist-empty">' +
        '<div class="sc-wishlist-empty__icon" aria-hidden="true">♡</div>' +
        '<p class="sc-wishlist-empty__title">Your wishlist is empty</p>' +
        '<p class="sc-wishlist-empty__desc">Tap the heart on any handmade scrunchie, bow, or hamper to save your favourites here.</p>' +
        '<a href="' + escapeHtml(allUrl) + '" class="sc-pill-btn sc-pill-btn--primary" data-wishlist-close>Explore Collection &rarr;</a>' +
        '</div>';
      return;
    }

    container.innerHTML = list
      .map((item) => {
        const imgHtml = item.image
          ? '<img src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.title) + '" width="72" height="72" loading="lazy">'
          : '<div class="sc-wishlist-item__placeholder">🎀</div>';
        const priceHtml = item.price ? '<span class="sc-wishlist-item__price">' + escapeHtml(item.price) + '</span>' : '';
        const atcButton = item.variantId
          ? '<button type="button" class="sc-wishlist-item__atc" data-wishlist-atc data-variant-id="' + escapeHtml(item.variantId) + '">Add to Cart</button>'
          : '<a href="' + escapeHtml(item.url || '#') + '" class="sc-wishlist-item__atc">View</a>';

        return (
          '<div class="sc-wishlist-item" data-product-id="' + escapeHtml(item.id) + '">' +
          '<a href="' + escapeHtml(item.url || '#') + '" class="sc-wishlist-item__media">' + imgHtml + '</a>' +
          '<div class="sc-wishlist-item__info">' +
          '<a href="' + escapeHtml(item.url || '#') + '" class="sc-wishlist-item__title">' + escapeHtml(item.title) + '</a>' +
          priceHtml +
          '<div class="sc-wishlist-item__actions">' +
          atcButton +
          '<button type="button" class="sc-wishlist-item__remove" data-wishlist-remove="' + escapeHtml(item.id) + '" aria-label="Remove ' + escapeHtml(item.title) + '">Remove</button>' +
          '</div>' +
          '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  /**
   * Opens or closes the slide-over Wishlist Drawer.
   * @param {boolean} open - Whether the drawer should open
   * @returns {void}
   */
  function setWishlistDrawerOpen(open) {
    const drawer = document.getElementById('sc-wishlist-drawer');
    if (!drawer) return;
    drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    drawer.classList.toggle('is-open', open);
    document.body.classList.toggle('sc-wishlist-open', open);
  }

  /**
   * Adds a single variant to the Shopify cart via /cart/add.js and updates Cart Drawer + Cart Bubble.
   * Why: Enables 1-click Add-to-Cart directly from Trending cards and Wishlist Drawer without page reload.
   * @param {HTMLElement} btn - Trigger button element for loading/feedback state
   * @param {string} variantId - Shopify variant ID
   * @returns {Promise<void>}
   */
  async function addVariantToCart(btn, variantId) {
    if (!variantId || btn.dataset.loading === 'true') return;
    btn.dataset.loading = 'true';
    btn.classList.add('is-loading');

    try {
      const root = window.Shopify && window.Shopify.routes && window.Shopify.routes.root ? window.Shopify.routes.root : '/';
      const response = await fetch(root + 'cart/add.js', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          items: [{ id: parseInt(variantId, 10), quantity: 1 }],
          sections: 'cart-drawer,cart-icon-bubble',
        }),
      });

      if (!response.ok) {
        throw new Error('Cart request failed');
      }

      const data = await response.json();
      btn.classList.remove('is-loading');
      btn.classList.add('is-added');
      setTimeout(() => btn.classList.remove('is-added'), 1400);

      // Close wishlist drawer if adding from inside wishlist
      setWishlistDrawerOpen(false);

      const cartDrawer = document.querySelector('cart-drawer');
      if (cartDrawer && typeof cartDrawer.renderContents === 'function') {
        cartDrawer.classList.remove('is-empty');
        cartDrawer.renderContents(data);
      } else if (typeof publish !== 'undefined' && typeof PUB_SUB_EVENTS !== 'undefined') {
        publish(PUB_SUB_EVENTS.cartUpdate, { source: 'scrunch-quick-add', cartData: data });
      }
    } catch (err) {
      btn.classList.remove('is-loading');
      const fallbackUrl = btn.getAttribute('data-product-url');
      if (fallbackUrl) {
        window.location.href = fallbackUrl;
      }
    } finally {
      delete btn.dataset.loading;
    }
  }

  /**
   * Initializes horizontal card carousels with Prev/Next controls.
   * @returns {void}
   */
  function initSectionCarousels() {
    document.querySelectorAll('[data-sc-carousel]').forEach((section) => {
      const track = section.querySelector('[data-sc-carousel-track]');
      const prevBtn = section.querySelector('[data-sc-carousel-prev]');
      const nextBtn = section.querySelector('[data-sc-carousel-next]');
      if (!track) return;

      const getStep = () => {
        const firstCard = track.firstElementChild;
        if (!firstCard) return 300;
        const style = window.getComputedStyle(track);
        const gap = parseFloat(style.columnGap || style.gap || '16') || 16;
        return firstCard.getBoundingClientRect().width + gap;
      };

      const updateNavState = () => {
        const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth - 2);
        if (prevBtn) prevBtn.disabled = track.scrollLeft <= 2;
        if (nextBtn) nextBtn.disabled = track.scrollLeft >= maxScroll;
      };

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          track.scrollBy({ left: -getStep(), behavior: 'smooth' });
        });
      }

      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          track.scrollBy({ left: getStep(), behavior: 'smooth' });
        });
      }

      track.addEventListener('scroll', updateNavState, { passive: true });
      window.addEventListener('resize', updateNavState, { passive: true });
      updateNavState();
    });
  }

  /**
   * Observes section elements for smooth, GPU-friendly entrance transitions.
   * @returns {void}
   */
  function initScrollReveal() {
    const targets = document.querySelectorAll('.sc-reveal');
    if (!targets.length) return;

    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      targets.forEach((el) => el.classList.add('is-in-view'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in-view');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );

    targets.forEach((el) => observer.observe(el));
  }

  // Global delegated click handlers for Wishlist + Quick ATC
  document.addEventListener('click', function (event) {
    // 1. Open Wishlist Drawer from header icon
    const trigger = event.target.closest('[data-wishlist-open]');
    if (trigger) {
      event.preventDefault();
      syncWishlistUI();
      setWishlistDrawerOpen(true);
      return;
    }

    // 2. Close Wishlist Drawer
    if (event.target.closest('[data-wishlist-close]')) {
      setWishlistDrawerOpen(false);
      return;
    }

    // 3. Toggle Wishlist Heart on any product card
    const heartBtn = event.target.closest('.sc-wishlist-btn[data-product-id]');
    if (heartBtn) {
      event.preventDefault();
      event.stopPropagation();

      const id = String(heartBtn.getAttribute('data-product-id'));
      const list = getWishlist();
      const idx = list.findIndex((item) => String(item.id) === id);

      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.unshift({
          id,
          handle: heartBtn.getAttribute('data-product-handle') || '',
          title: heartBtn.getAttribute('data-product-title') || 'Scrunch & Create Accessory',
          price: heartBtn.getAttribute('data-product-price') || '',
          image: heartBtn.getAttribute('data-product-image') || '',
          url: heartBtn.getAttribute('data-product-url') || '',
          variantId: heartBtn.getAttribute('data-variant-id') || '',
        });
      }

      saveWishlist(list);
      heartBtn.classList.add('is-popping');
      setTimeout(() => heartBtn.classList.remove('is-popping'), 320);
      return;
    }

    // 4. Remove from Wishlist Drawer
    const removeBtn = event.target.closest('[data-wishlist-remove]');
    if (removeBtn) {
      event.preventDefault();
      const targetId = String(removeBtn.getAttribute('data-wishlist-remove'));
      const next = getWishlist().filter((item) => String(item.id) !== targetId);
      saveWishlist(next);
      return;
    }

    // 5. Add to Cart from Wishlist Drawer
    const wishlistAtc = event.target.closest('[data-wishlist-atc]');
    if (wishlistAtc) {
      event.preventDefault();
      addVariantToCart(wishlistAtc, wishlistAtc.getAttribute('data-variant-id'));
      return;
    }

    // 6. 1-Click Quick Add-to-Cart button on Trending / Product cards
    const quickAtc = event.target.closest('.sc-quick-atc-btn[data-variant-id]');
    if (quickAtc) {
      event.preventDefault();
      event.stopPropagation();
      addVariantToCart(quickAtc, quickAtc.getAttribute('data-variant-id'));
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      const drawer = document.getElementById('sc-wishlist-drawer');
      if (drawer && drawer.classList.contains('is-open')) {
        setWishlistDrawerOpen(false);
      }
    }
  });

  /**
   * Keeps PDP Wishlist button variant ID, price, and preview image synchronized on variant selection.
   * @returns {void}
   */
  function syncPdpWishlistOnVariantChange() {
    if (typeof subscribe === 'undefined' || typeof PUB_SUB_EVENTS === 'undefined') return;
    subscribe(PUB_SUB_EVENTS.variantChange, function (evt) {
      const variant = evt?.data?.variant;
      if (!variant) return;
      document.querySelectorAll('.sc-pdp-wishlist-btn').forEach((btn) => {
        btn.setAttribute('data-variant-id', String(variant.id));
        if (variant.price) {
          btn.setAttribute('data-product-price', '₹' + Math.round(variant.price / 100));
        }
        const imgUrl = variant.featured_image?.src || variant.featured_media?.preview_image?.src;
        if (imgUrl) {
          btn.setAttribute('data-product-image', imgUrl);
        }
      });
    });
  }

  function boot() {
    syncWishlistUI();
    initSectionCarousels();
    initScrollReveal();
    syncPdpWishlistOnVariantChange();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Re-initialize interactive hooks when Shopify Theme Editor reloads a section
  document.addEventListener('shopify:section:load', function () {
    syncWishlistUI();
    initSectionCarousels();
    initScrollReveal();
  });
})();
