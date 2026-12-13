/**
 * Scrunch & Create - Amazon-Grade PDP Controller
 * Why: Synchronizes color/variant swatches on pointer hover (0ms instant switch without click),
 * updates pricing, discount savings, stock availability, buy-box price mirror, sticky ATC,
 * cart variant IDs, and gallery active image seamlessly.
 */
(function () {
  /**
   * Formats integer paise amount as clean INR text (e.g. `4000` -> `₹40`).
   * @param {number} paise - Shopify money integer in smallest currency unit
   * @returns {string} Formatted Rupee string
   */
  function formatInr(paise) {
    const amount = Math.round((Number(paise) || 0) / 100);
    return '₹' + amount.toLocaleString('en-IN');
  }

  /**
   * Initializes hover variant preview and buy-box synchronization on `.sc-amz-pdp`.
   * @returns {void}
   */
  function initAmazonPdp() {
    const productInfos = document.querySelectorAll('product-info.sc-amz-pdp');
    if (!productInfos.length) return;

    const hoverMql = window.matchMedia('(hover: hover) and (pointer: fine)');

    productInfos.forEach((productInfo) => {
      if (productInfo.dataset.scAmzInit === 'true') return;
      productInfo.dataset.scAmzInit = 'true';

      const sectionId = productInfo.dataset.section;
      const productUrl = productInfo.dataset.url;
      const variantSelects = productInfo.querySelector('variant-selects');
      const variantsJsonEl = variantSelects?.querySelector('[data-sc-variants-json]');
      const mediaGallery = productInfo.querySelector('media-gallery');

      let variantsList = [];
      try {
        variantsList = variantsJsonEl ? JSON.parse(variantsJsonEl.textContent) : [];
      } catch {
        variantsList = [];
      }

      /**
       * Finds currently selected variant matching all active radio/select options.
       * @returns {Object|null} Matching variant metadata object
       */
      const resolveSelectedVariant = () => {
        if (!variantsList.length || !variantSelects) return null;
        const selectedByPos = [];
        variantSelects.querySelectorAll('fieldset, .product-form__input--dropdown').forEach((group, idx) => {
          const checkedRadio = group.querySelector('input[type="radio"]:checked');
          const select = group.querySelector('select');
          if (checkedRadio) {
            selectedByPos[idx] = checkedRadio.value;
          } else if (select) {
            selectedByPos[idx] = select.value;
          }
        });
        return (
          variantsList.find((v) =>
            selectedByPos.every((val, idx) => !val || v.options[idx] === val)
          ) || variantsList[0]
        );
      };

      /**
       * Applies variant pricing, savings, stock availability, form inputs, and media immediately.
       * @param {Object|null} variant - Resolved Shopify variant object
       * @param {string|null} [fallbackMediaId] - Media ID attribute directly on hovered swatch label
       * @returns {void}
       */
      const applyVariantState = (variant, fallbackMediaId = null) => {
        if (!variant) return;

        // 1. Update hidden variant JSON & cart submission inputs
        const selectedScript = variantSelects?.querySelector('[data-selected-variant]');
        if (selectedScript) {
          selectedScript.textContent = JSON.stringify(variant);
        }

        productInfo.querySelectorAll('input[name="id"]').forEach((input) => {
          input.value = String(variant.id);
          input.disabled = !variant.available;
        });

        const wishlistBtn = productInfo.querySelector('.sc-pdp-wishlist-btn');
        if (wishlistBtn) {
          wishlistBtn.setAttribute('data-variant-id', String(variant.id));
          wishlistBtn.setAttribute('data-product-price', formatInr(variant.price));
          if (variant.thumbSrc) {
            wishlistBtn.setAttribute('data-product-image', variant.thumbSrc);
          }
        }

        // 2. Sync Main Price block + Right Buy Box live prices & savings
        const formattedNow = formatInr(variant.price);
        const hasSale = variant.compare_at_price && variant.compare_at_price > variant.price;
        const formattedCompare = hasSale ? formatInr(variant.compare_at_price) : '';
        const discountPct = hasSale
          ? Math.round(((variant.compare_at_price - variant.price) * 100) / variant.compare_at_price)
          : 0;
        const savingsAmount = hasSale ? formatInr(variant.compare_at_price - variant.price) : '';

        productInfo.querySelectorAll('[data-amz-price-now]').forEach((el) => {
          el.textContent = formattedNow;
        });
        productInfo.querySelectorAll('[data-amz-price-mrp-wrap]').forEach((wrap) => {
          wrap.hidden = !hasSale;
          const mrpVal = wrap.querySelector('[data-amz-price-mrp]');
          if (mrpVal) mrpVal.textContent = formattedCompare;
        });
        productInfo.querySelectorAll('[data-amz-discount]').forEach((badge) => {
          badge.hidden = !hasSale || discountPct <= 0;
          if (hasSale && discountPct > 0) {
            badge.textContent = `-${discountPct}%`;
          }
        });
        productInfo.querySelectorAll('[data-amz-savings-line]').forEach((el) => {
          el.hidden = !hasSale;
          const valEl = el.querySelector('[data-amz-savings-amount]');
          if (valEl && hasSale) valEl.textContent = `${savingsAmount} (${discountPct}%)`;
        });
        productInfo.querySelectorAll('[data-amz-deal-badge]').forEach((el) => {
          el.hidden = !hasSale;
        });

        // Also update Dawn #price-* block spans smoothly if present
        const dawnPrice = productInfo.querySelector(`#price-${sectionId}`);
        if (dawnPrice) {
          const priceContainer = dawnPrice.querySelector('.price');
          if (priceContainer) {
            priceContainer.classList.toggle('price--on-sale', !!hasSale);
            priceContainer.classList.toggle('price--sold-out', !variant.available);
          }
          dawnPrice.querySelectorAll('.price__regular .sc-clean-price').forEach((s) => (s.textContent = formattedNow));
          dawnPrice.querySelectorAll('.price__sale .price-item--sale .sc-clean-price').forEach((s) => (s.textContent = formattedNow));
          dawnPrice.querySelectorAll('.price__sale .price-item--regular .sc-clean-price').forEach((s) => (s.textContent = formattedCompare));
        }

        // 3. Update Availability Status inside Buy Box
        const stockEl = productInfo.querySelector('[data-amz-stock-status]');
        if (stockEl) {
          stockEl.classList.remove('is-in-stock', 'is-low-stock', 'is-out-of-stock');
          if (!variant.available) {
            stockEl.classList.add('is-out-of-stock');
            stockEl.textContent = 'Currently unavailable';
          } else if (
            variant.inventory_management === 'shopify' &&
            variant.inventory_quantity > 0 &&
            variant.inventory_quantity <= 5 &&
            variant.inventory_policy !== 'continue'
          ) {
            stockEl.classList.add('is-low-stock');
            stockEl.textContent = `Only ${variant.inventory_quantity} left in stock — order soon`;
          } else {
            stockEl.classList.add('is-in-stock');
            stockEl.textContent = 'In Stock';
          }
        }

        // 4. Enable/Disable Add to Cart & Buy Now CTAs cleanly
        const submitBtn = productInfo.querySelector('.product-form__submit');
        if (submitBtn) {
          submitBtn.disabled = !variant.available;
          const labelSpan = submitBtn.querySelector('span');
          if (labelSpan) {
            labelSpan.textContent = variant.available
              ? (window.variantStrings?.addToCart || 'Add to Cart')
              : (window.variantStrings?.soldOut || 'Sold Out');
          }
        }
        const paymentWrap = productInfo.querySelector('.shopify-payment-button');
        if (paymentWrap) {
          paymentWrap.classList.toggle('sc-buy-now-disabled', !variant.available);
          const dynBtn = paymentWrap.querySelector('button');
          if (dynBtn) dynBtn.disabled = !variant.available;
        }

        // 5. Switch active product photo & left rail thumbnail cleanly
        const targetMediaId = variant.mediaId || fallbackMediaId;
        if (mediaGallery && targetMediaId && typeof mediaGallery.setActiveMedia === 'function') {
          mediaGallery.setActiveMedia(targetMediaId, false, { scrollRail: true });
        }

        // 6. Keep Sticky ATC & URL synchronized cleanly
        if (productInfo.dataset.updateUrl !== 'false' && productUrl) {
          try {
            window.history.replaceState({}, '', `${productUrl}?variant=${variant.id}`);
          } catch {
            // Ignore history restrictions
          }
        }
        const stickyPrice = document.getElementById('sc-sticky-atc-price');
        const stickyCompare = document.getElementById('sc-sticky-atc-compare-price');
        const stickyVarName = document.getElementById('sc-sticky-atc-variant-name');
        const stickyImg = document.getElementById('sc-sticky-atc-img');
        const stickyBtn = document.getElementById('sc-sticky-atc-btn');
        const stickyBtnText = stickyBtn?.querySelector('.sc-sticky-atc__btn-text');
        if (stickyPrice) stickyPrice.textContent = formattedNow;
        if (stickyCompare) {
          if (hasSale) {
            stickyCompare.textContent = formattedCompare;
            stickyCompare.style.display = 'inline';
          } else {
            stickyCompare.style.display = 'none';
          }
        }
        if (stickyVarName && variant.title && variant.title !== 'Default Title') {
          stickyVarName.textContent = variant.title;
        }
        if (stickyImg && variant.thumbSrc) stickyImg.src = variant.thumbSrc;
        if (stickyBtn) {
          stickyBtn.disabled = !variant.available;
        }
        if (stickyBtnText) {
          stickyBtnText.textContent = variant.available
            ? (window.variantStrings?.addToCart || 'Add to Cart')
            : (window.variantStrings?.soldOut || 'Sold Out');
        }

        // Sync PickupAvailability element if present
        const pickup = productInfo.querySelector('pickup-availability');
        if (pickup && typeof pickup.update === 'function') {
          pickup.update(variant);
        }
      };

      // Attach 0ms hover-to-switch & instant click synchronization on swatch/variant labels
      if (variantSelects && variantsList.length) {
        variantSelects.addEventListener('mouseenter', (evt) => {
          if (!hoverMql.matches) return;
          const label = evt.target.closest('label[data-option-value]');
          if (!label) return;
          const inputId = label.getAttribute('for');
          const radio = inputId ? document.getElementById(inputId) : null;
          if (!radio || radio.disabled || radio.checked) return;

          // Only handle synchronous swap for variants within the same product URL
          if (radio.dataset.productUrl && productUrl && radio.dataset.productUrl !== productUrl) return;

          radio.checked = true;
          const legendVal = label.closest('.product-form__input')?.querySelector('[data-selected-value]');
          if (legendVal) {
            legendVal.textContent = label.dataset.optionValue || radio.value;
          }

          const matched = resolveSelectedVariant();
          applyVariantState(matched, label.dataset.swatchMediaId || null);
        }, true);

        // Also sync on keyboard arrow change or click without flicker when staying on same product
        variantSelects.addEventListener('change', (evt) => {
          const target = evt.target;
          if (target?.dataset?.productUrl && productUrl && target.dataset.productUrl !== productUrl) return;
          const label = target.id ? variantSelects.querySelector(`label[for="${target.id}"]`) : null;
          const matched = resolveSelectedVariant();
          applyVariantState(matched, label?.dataset?.swatchMediaId || null);
        });
      }

      // Sync initial rendered Buy Box state once on boot
      const initialVariant = resolveSelectedVariant();
      if (initialVariant) {
        applyVariantState(initialVariant, null);
      }

      // Smooth anchor scroll to Reviews section when clicking rating summary link
      productInfo.querySelectorAll('[data-scroll-reviews]').forEach((link) => {
        link.addEventListener('click', (evt) => {
          const target = document.getElementById('sc-pdp-reviews');
          if (!target) return;
          evt.preventDefault();
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAmazonPdp);
  } else {
    initAmazonPdp();
  }

  document.addEventListener('shopify:section:load', initAmazonPdp);
})();
