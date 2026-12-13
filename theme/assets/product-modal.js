/**
 * Scrunch & Create - Upgraded Product Lightbox Modal
 * Why: Supports crisp single-image presentation with Next/Prev controls, counter sync,
 * and keyboard Left/Right navigation inside the full-resolution product zoom dialog.
 */
if (!customElements.get('product-modal')) {
  customElements.define(
    'product-modal',
    class ProductModal extends ModalDialog {
      constructor() {
        super();
        this.bindControls();
      }

      /**
       * Attaches lightbox prev/next button listeners and Left/Right arrow keyboard handlers.
       * @returns {void}
       */
      bindControls() {
        const prevBtn = this.querySelector('[data-modal-prev]');
        const nextBtn = this.querySelector('[data-modal-next]');
        if (prevBtn) prevBtn.addEventListener('click', () => this.stepModal(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => this.stepModal(1));

        // Prevent ModalDialog's mouse pointerup close handler from firing on nav controls, image, or counter
        this.addEventListener(
          'pointerup',
          (evt) => {
            if (evt.target.closest('[data-modal-prev], [data-modal-next], [data-modal-counter], .product-media-modal__content > [data-media-id]')) {
              evt.stopPropagation();
            }
          },
          true
        );

        this.addEventListener('keydown', (evt) => {
          if (!this.hasAttribute('open')) return;
          if (evt.key === 'ArrowLeft') {
            evt.preventDefault();
            this.stepModal(-1);
          } else if (evt.key === 'ArrowRight') {
            evt.preventDefault();
            this.stepModal(1);
          }
        });
      }

      hide() {
        super.hide();
      }

      show(opener) {
        super.show(opener);
        this.showActiveMedia();
      }

      /**
       * Returns ordered list of media items inside lightbox content container.
       * @returns {HTMLElement[]}
       */
      getModalItems() {
        return Array.from(this.querySelectorAll('.product-media-modal__content > [data-media-id]'));
      }

      /**
       * Switches active lightbox media relative to the currently displayed item.
       * @param {number} delta - Direction (+1 next, -1 prev)
       * @returns {void}
       */
      stepModal(delta) {
        const items = this.getModalItems();
        if (items.length <= 1) return;
        const currentIdx = Math.max(
          0,
          items.findIndex((el) => el.classList.contains('active'))
        );
        const nextIdx = (currentIdx + delta + items.length) % items.length;
        this.activateItem(items[nextIdx], items);
      }

      /**
       * Activates target modal item, triggers eager image decode if lazy, and updates counter badge.
       * @param {HTMLElement|null} activeMedia - Element to show
       * @param {HTMLElement[]} items - All modal items
       * @returns {void}
       */
      activateItem(activeMedia, items) {
        if (!activeMedia) return;
        items.forEach((element) => element.classList.remove('active'));
        activeMedia.classList.add('active');

        if (activeMedia.tagName === 'IMG' && activeMedia.loading === 'lazy') {
          activeMedia.loading = 'eager';
        }

        const idx = items.indexOf(activeMedia);
        const counter = this.querySelector('[data-modal-counter]');
        if (counter && idx >= 0) {
          counter.textContent = `${idx + 1} / ${items.length}`;
        }

        const activeMediaTemplate = activeMedia.querySelector('template');
        const activeMediaContent = activeMediaTemplate ? activeMediaTemplate.content : null;
        if (
          activeMedia.nodeName === 'DEFERRED-MEDIA' &&
          activeMediaContent &&
          activeMediaContent.querySelector('.js-youtube') &&
          typeof activeMedia.loadContent === 'function'
        ) {
          activeMedia.loadContent();
        }
      }

      showActiveMedia() {
        const items = this.getModalItems();
        if (!items.length) return;
        const targetId = this.openedBy?.getAttribute('data-media-id');
        const activeMedia = (targetId && this.querySelector(`.product-media-modal__content > [data-media-id="${targetId}"]`)) || items[0];
        this.activateItem(activeMedia, items);
      }
    }
  );
}
