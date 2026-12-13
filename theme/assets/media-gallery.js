/**
 * Scrunch & Create - Amazon-Grade Product Media Gallery Controller
 * Why: Coordinates instant hover/click thumbnail switching, left vertical thumbnail rail
 * scrolling, Amazon-style lens + right-side high-res zoom flyout portal, and mobile swipe.
 */
if (!customElements.get('media-gallery')) {
  customElements.define(
    'media-gallery',
    class MediaGallery extends HTMLElement {
      constructor() {
        super();
        this.elements = {
          liveRegion: this.querySelector('[id^="GalleryStatus"]'),
          viewer: this.querySelector('[id^="GalleryViewer"]'),
          thumbnails: this.querySelector('[id^="GalleryThumbnails"]'),
          thumbList: this.querySelector('[id^="Slider-Thumbnails"]'),
          counter: this.querySelector('[data-sc-gallery-counter]'),
          stagePrev: this.querySelector('[data-sc-gallery-prev]'),
          stageNext: this.querySelector('[data-sc-gallery-next]'),
          railPrev: this.querySelector('[data-sc-thumb-prev]'),
          railNext: this.querySelector('[data-sc-thumb-next]'),
          zoomLens: this.querySelector('.sc-amz-zoom-lens'),
          zoomFlyout: this.querySelector('.sc-amz-zoom-flyout'),
          zoomFlyoutImg: this.querySelector('.sc-amz-zoom-flyout__img'),
        };
        this.mql = window.matchMedia('(min-width: 750px)');
        this.desktopZoomMql = window.matchMedia('(min-width: 1100px)');
        this.hoverMql = window.matchMedia('(hover: hover) and (pointer: fine)');

        this.setupStageControls();
        this.setupHoverZoom();

        if (!this.elements.thumbnails) return;

        this.elements.viewer?.addEventListener('slideChanged', debounce(this.onSlideChanged.bind(this), 150));

        // Thumbnail Click & Instant Hover preview switching
        this.elements.thumbnails.querySelectorAll('[data-target]').forEach((mediaToSwitch) => {
          const btn = mediaToSwitch.querySelector('button');
          if (!btn) return;
          btn.addEventListener('click', (evt) => {
            evt.preventDefault();
            this.setActiveMedia(mediaToSwitch.dataset.target, false, { scrollRail: true });
          });

          btn.addEventListener('mouseenter', () => {
            if (!this.hoverMql.matches) return;
            // Avoid auto-scrolling rail during hover so the cursor stays cleanly on the hovered thumbnail
            this.setActiveMedia(mediaToSwitch.dataset.target, false, { scrollRail: false });
          });

          btn.addEventListener('focus', () => {
            this.setActiveMedia(mediaToSwitch.dataset.target, false, { scrollRail: false });
          });
        });

        this.setupThumbnailRailScroll();
        this.syncThumbHeightToStage();
        this.updateCounterAndArrows();

        if (this.dataset.desktopLayout?.includes('thumbnail') && this.mql.matches) {
          this.removeListSemantic();
        }
      }

      /**
       * Initializes prev/next overlay buttons and keyboard navigation on the main media stage.
       * @returns {void}
       */
      setupStageControls() {
        if (this.elements.stagePrev) {
          this.elements.stagePrev.addEventListener('click', (evt) => {
            evt.preventDefault();
            evt.stopPropagation();
            this.stepMedia(-1);
          });
        }
        if (this.elements.stageNext) {
          this.elements.stageNext.addEventListener('click', (evt) => {
            evt.preventDefault();
            evt.stopPropagation();
            this.stepMedia(1);
          });
        }

        // Sync active slide & counter when user swipes horizontally on mobile
        const mainSlider = this.querySelector('[id^="Slider-Gallery"]');
        if (mainSlider) {
          mainSlider.addEventListener(
            'scroll',
            debounce(() => {
              if (this.mql.matches) return;
              const slides = this.getVisibleSlides();
              if (!slides.length || !mainSlider.clientWidth) return;
              const closest = slides.reduce(
                (best, slide) => {
                  const dist = Math.abs(slide.offsetLeft - mainSlider.scrollLeft);
                  return dist < best.dist ? { dist, slide } : best;
                },
                { dist: Infinity, slide: slides[0] }
              );
              if (closest.slide) {
                this.markActiveSlide(closest.slide);
                const thumb = this.elements.thumbnails?.querySelector(`[data-target="${closest.slide.dataset.mediaId}"]`);
                this.setActiveThumbnail(thumb, false);
              }
            }, 80)
          );
        }
      }

      /**
       * Configures vertical rail scroll arrows on desktop/tablet and horizontal on mobile.
       * @returns {void}
       */
      setupThumbnailRailScroll() {
        const list = this.elements.thumbList;
        if (!list) return;

        const scrollRailBy = (direction) => {
          if (this.mql.matches) {
            const stepY = Math.max(list.clientHeight * 0.65, 220);
            list.scrollBy({ top: direction * stepY, behavior: 'smooth' });
          } else {
            const stepX = Math.max(list.clientWidth * 0.65, 180);
            list.scrollBy({ left: direction * stepX, behavior: 'smooth' });
          }
        };

        if (this.elements.railPrev) {
          this.elements.railPrev.addEventListener(
            'click',
            (evt) => {
              if (!this.mql.matches) return;
              evt.preventDefault();
              evt.stopImmediatePropagation();
              scrollRailBy(-1);
            },
            true
          );
        }
        if (this.elements.railNext) {
          this.elements.railNext.addEventListener(
            'click',
            (evt) => {
              if (!this.mql.matches) return;
              evt.preventDefault();
              evt.stopImmediatePropagation();
              scrollRailBy(1);
            },
            true
          );
        }

        const updateRailButtonStates = () => {
          if (!this.mql.matches) return;
          if (this.elements.railPrev) {
            this.elements.railPrev.disabled = list.scrollTop <= 4;
          }
          if (this.elements.railNext) {
            this.elements.railNext.disabled = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
          }
        };

        list.addEventListener('scroll', updateRailButtonStates, { passive: true });
        this.mql.addEventListener('change', () => {
          this.syncThumbHeightToStage();
          updateRailButtonStates();
        });
        window.addEventListener('resize', debounce(() => this.syncThumbHeightToStage(), 120));
        setTimeout(updateRailButtonStates, 120);
      }

      /**
       * Aligns desktop vertical thumbnail rail height to match the main viewer square height.
       * @returns {void}
       */
      syncThumbHeightToStage() {
        const rail = this.elements.thumbnails;
        const viewer = this.elements.viewer;
        if (!rail || !viewer) return;

        if (!this.mql.matches) {
          rail.style.removeProperty('--sc-rail-max-h');
          return;
        }
        const viewerHeight = viewer.getBoundingClientRect().height;
        if (viewerHeight > 180) {
          rail.style.setProperty('--sc-rail-max-h', `${Math.round(viewerHeight)}px`);
        }
      }

      /**
       * Syncs the right-side flyout portal source URL cleanly to whichever slide is active.
       * @param {HTMLElement|null} activeSlide - Currently visible slide list item
       * @returns {void}
       */
      syncFlyoutImageSource(activeSlide) {
        const flyoutImg = this.elements.zoomFlyoutImg;
        if (!flyoutImg || !activeSlide) return;
        const isPortrait = !!activeSlide.querySelector('.sc-media--portrait');
        if (this.elements.zoomFlyout) {
          this.elements.zoomFlyout.classList.toggle('sc-amz-zoom-flyout--portrait', isPortrait);
        }
        const stageImg = activeSlide.querySelector('.sc-zoom-target, img');
        const instantSrc = stageImg?.currentSrc || stageImg?.src;
        const highResSrc = activeSlide.dataset.zoomSrc || instantSrc;

        // Keep decoded stage bitmap visible immediately if flyout hasn't decoded high-res yet
        const flyoutReadyForHighRes =
          flyoutImg.dataset.targetSrc === highResSrc &&
          flyoutImg.complete &&
          flyoutImg.naturalWidth > 0 &&
          flyoutImg.currentSrc === highResSrc;

        if (!flyoutReadyForHighRes && instantSrc) {
          flyoutImg.setAttribute('src', instantSrc);
        }
        flyoutImg.dataset.targetSrc = highResSrc || '';

        if (highResSrc && highResSrc !== flyoutImg.getAttribute('src')) {
          const preloader = new Image();
          preloader.onload = () => {
            if (flyoutImg.dataset.targetSrc === highResSrc) {
              flyoutImg.setAttribute('src', highResSrc);
            }
          };
          preloader.src = highResSrc;
        }
      }

      /**
       * Sizes and positions the desktop zoom flyout across the full right-side inspection zone
       * (covering details and Buy Box columns seamlessly while staying clear of the sticky navbar).
       * @returns {void}
       */
      positionFlyout() {
        const flyout = this.elements.zoomFlyout;
        const viewer = this.elements.viewer;
        if (!flyout || !viewer || !this.desktopZoomMql.matches || !this.hoverMql.matches) return;

        const galleryRect = this.getBoundingClientRect();
        const stageRect = viewer.getBoundingClientRect();
        if (!stageRect.width || !galleryRect.width) return;

        const gridEl = this.closest('.sc-amz-grid');
        const gridRect = gridEl ? gridEl.getBoundingClientRect() : null;
        const headerEl =
          document.querySelector('.section-header .header-wrapper') || document.querySelector('.section-header');
        const headerBottom = headerEl ? Math.max(0, headerEl.getBoundingClientRect().bottom) : 0;

        const flyoutLeftVp = Math.round(stageRect.right + 16);
        const viewportRightSafe = document.documentElement.clientWidth - 20;
        const maxRightVp = Math.min(viewportRightSafe, gridRect ? Math.round(gridRect.right) : viewportRightSafe);
        const availableRightW = Math.max(380, maxRightVp - flyoutLeftVp);
        const flyoutWidth = Math.round(Math.min(610, Math.max(400, availableRightW * 0.8)));

        const safeTopVp = Math.max(14, Math.round(headerBottom + 10));
        const flyoutTopVp = Math.max(safeTopVp, Math.round(stageRect.top - 36));
        const availHeight = Math.max(420, window.innerHeight - flyoutTopVp - 24);
        const flyoutHeight = Math.round(Math.min(availHeight, 570, Math.round(flyoutWidth * 0.94)));

        flyout.style.left = `${Math.round(flyoutLeftVp - galleryRect.left)}px`;
        flyout.style.top = `${Math.round(flyoutTopVp - galleryRect.top)}px`;
        flyout.style.width = `${flyoutWidth}px`;
        flyout.style.height = `${flyoutHeight}px`;
      }

      /**
       * Implements Amazon-style cursor zoom lens + right-side magnified flyout window on desktop,
       * with smooth fallback to in-frame hover zoom on compact hover screens and click-to-lightbox.
       * @returns {void}
       */
      setupHoverZoom() {
        const viewer = this.elements.viewer;
        if (!viewer) return;

        const hideZoom = () => {
          if (this.elements.zoomLens) this.elements.zoomLens.classList.remove('is-active');
          if (this.elements.zoomFlyout) this.elements.zoomFlyout.classList.remove('is-active');
          viewer.querySelectorAll('.product__modal-opener.is-hover-zooming').forEach((op) => {
            op.classList.remove('is-hover-zooming');
          });
        };

        const repositionActiveFlyout = () => {
          if (this.elements.zoomFlyout?.classList.contains('is-active')) {
            this.positionFlyout();
          }
        };
        window.addEventListener('resize', debounce(repositionActiveFlyout, 100));
        window.addEventListener('scroll', repositionActiveFlyout, { passive: true });

        viewer.addEventListener('mousemove', (evt) => {
          if (!this.hoverMql.matches) return;

          // Pause zoom lens when cursor rests over prev/next arrow buttons
          if (evt.target.closest('[data-sc-gallery-prev], [data-sc-gallery-next]')) {
            hideZoom();
            return;
          }

          const opener = evt.target.closest('.product__modal-opener--image');
          if (!opener) {
            hideZoom();
            return;
          }

          const activeSlide = opener.closest('li[data-media-id]');
          const stageRect = viewer.getBoundingClientRect();
          const img = opener.querySelector('.sc-zoom-target, .product__media img');
          if (!img || !stageRect.width || !stageRect.height) return;

          const rx = Math.min(1, Math.max(0, (evt.clientX - stageRect.left) / stageRect.width));
          const ry = Math.min(1, Math.max(0, (evt.clientY - stageRect.top) / stageRect.height));

          // Desktop (>= 1100px): show translucent reticle lens & large Amazon-style right flyout portal
          if (this.desktopZoomMql.matches && this.elements.zoomFlyout && this.elements.zoomFlyoutImg && this.elements.zoomLens) {
            if (!this.elements.zoomFlyout.classList.contains('is-active')) {
              this.positionFlyout();
            }
            this.syncFlyoutImageSource(activeSlide);
            const lensW = Math.max(96, Math.round(stageRect.width * 0.36));
            const lensH = Math.max(96, Math.round(stageRect.height * 0.36));
            const lensX = Math.min(stageRect.width - lensW, Math.max(0, evt.clientX - stageRect.left - lensW / 2));
            const lensY = Math.min(stageRect.height - lensH, Math.max(0, evt.clientY - stageRect.top - lensH / 2));

            this.elements.zoomLens.style.width = `${lensW}px`;
            this.elements.zoomLens.style.height = `${lensH}px`;
            this.elements.zoomLens.style.transform = `translate3d(${lensX.toFixed(1)}px, ${lensY.toFixed(1)}px, 0)`;
            this.elements.zoomLens.classList.add('is-active');

            // Pan flyout image smoothly via transform-origin matching lens position so framing never overshoots edges
            const maxX = Math.max(1, stageRect.width - lensW);
            const maxY = Math.max(1, stageRect.height - lensH);
            const normX = Math.min(1, Math.max(0, lensX / maxX));
            const normY = Math.min(1, Math.max(0, lensY / maxY));
            const zoomScale = 2.65;

            this.elements.zoomFlyoutImg.style.transformOrigin = `${(normX * 100).toFixed(2)}% ${(normY * 100).toFixed(2)}%`;
            this.elements.zoomFlyoutImg.style.transform = `scale(${zoomScale})`;
            this.elements.zoomFlyout.classList.add('is-active');
          } else {
            // Tablet compact hover fallback: crisp in-frame cursor zoom
            img.style.transformOrigin = `${(rx * 100).toFixed(1)}% ${(ry * 100).toFixed(1)}%`;
            opener.classList.add('is-hover-zooming');
          }
        });

        viewer.addEventListener('mouseleave', hideZoom);
      }

      /**
       * Returns ordered slide elements in the gallery viewer.
       * @returns {HTMLElement[]}
       */
      getVisibleSlides() {
        if (!this.elements.viewer) return [];
        return Array.from(this.elements.viewer.querySelectorAll('li[data-media-id]'));
      }

      /**
       * Steps forward or backward cleanly across gallery media slides.
       * @param {number} delta - Direction (+1 next, -1 previous)
       * @returns {void}
       */
      stepMedia(delta) {
        const slides = this.getVisibleSlides();
        if (slides.length <= 1) return;
        const activeIdx = Math.max(
          0,
          slides.findIndex((slide) => slide.classList.contains('is-active'))
        );
        const nextIdx = (activeIdx + delta + slides.length) % slides.length;
        const targetId = slides[nextIdx]?.dataset?.mediaId;
        if (targetId) {
          this.setActiveMedia(targetId, false, { scrollRail: true });
        }
      }

      onSlideChanged(event) {
        if (!event?.detail?.currentElement) return;
        const mediaId = event.detail.currentElement.dataset.mediaId;
        const thumbnail = this.elements.thumbnails?.querySelector(`[data-target="${mediaId}"]`);
        this.markActiveSlide(event.detail.currentElement);
        this.setActiveThumbnail(thumbnail, false);
      }

      /**
       * Marks slide active cleanly and keeps counter & flyout zoom image up to date.
       * @param {HTMLElement} slideEl - Target slide element
       * @returns {void}
       */
      markActiveSlide(slideEl) {
        if (!slideEl) return;
        this.getVisibleSlides().forEach((el) => el.classList.remove('is-active'));
        slideEl.classList.add('is-active');

        const deferredImg = slideEl.querySelector('img[loading="lazy"]');
        if (deferredImg) deferredImg.loading = 'eager';

        this.syncFlyoutImageSource(slideEl);
        this.updateCounterAndArrows();
      }

      /**
       * Switches active gallery image smoothly and highlights the corresponding thumbnail.
       * @param {string} mediaId - Section-prefixed media ID (`${sectionId}-${mediaId}`)
       * @param {boolean} prepend - Stacked-layout Dawn compatibility flag
       * @param {{ scrollRail?: boolean }} [options] - Control rail scroll behavior
       * @returns {void}
       */
      setActiveMedia(mediaId, prepend, options = { scrollRail: true }) {
        const activeMedia =
          this.elements.viewer?.querySelector(`[data-media-id="${mediaId}"]`) ||
          this.elements.viewer?.querySelector('[data-media-id]');
        if (!activeMedia) return;

        this.markActiveSlide(activeMedia);

        if (prepend && !this.dataset.desktopLayout?.includes('thumbnail')) {
          activeMedia.parentElement.firstChild !== activeMedia && activeMedia.parentElement.prepend(activeMedia);
          if (this.elements.thumbnails) {
            const activeThumbnail = this.elements.thumbnails.querySelector(`[data-target="${mediaId}"]`);
            if (activeThumbnail) {
              activeThumbnail.parentElement.firstChild !== activeThumbnail &&
                activeThumbnail.parentElement.prepend(activeThumbnail);
            }
          }
          if (this.elements.viewer?.slider) this.elements.viewer.resetPages();
        }

        this.preventStickyHeader();

        if (!this.mql.matches && activeMedia.parentElement) {
          activeMedia.parentElement.scrollTo({ left: activeMedia.offsetLeft, behavior: 'smooth' });
        }

        this.playActiveMedia(activeMedia);

        if (!this.elements.thumbnails) return;
        const activeThumbnail = this.elements.thumbnails.querySelector(`[data-target="${mediaId}"]`);
        this.setActiveThumbnail(activeThumbnail, options.scrollRail !== false);
        if (activeThumbnail && options.scrollRail !== false) {
          this.announceLiveRegion(activeMedia, activeThumbnail.dataset.mediaPosition || '1');
        }
      }

      /**
       * Sets `aria-current="true"` on the active thumbnail button and optionally centers it in rail.
       * @param {HTMLElement|null} thumbnail - Target thumbnail item
       * @param {boolean} [shouldScroll=true] - Skip auto-scroll during pointer hover
       * @returns {void}
       */
      setActiveThumbnail(thumbnail, shouldScroll = true) {
        if (!this.elements.thumbnails || !thumbnail) return;

        this.elements.thumbnails
          .querySelectorAll('button')
          .forEach((element) => element.removeAttribute('aria-current'));
        const btn = thumbnail.querySelector('button');
        if (btn) btn.setAttribute('aria-current', 'true');

        if (!shouldScroll) return;
        const list = this.elements.thumbList;
        if (!list) return;

        if (this.mql.matches) {
          const targetTop = thumbnail.offsetTop - list.clientHeight / 2 + thumbnail.offsetHeight / 2;
          list.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        } else {
          const targetLeft = thumbnail.offsetLeft - list.clientWidth / 2 + thumbnail.offsetWidth / 2;
          list.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
        }
      }

      /**
       * Updates overlaid `1 / N` badge text with current slide position.
       * @returns {void}
       */
      updateCounterAndArrows() {
        const slides = this.getVisibleSlides();
        const total = slides.length;
        if (!total) return;
        const activeIdx = Math.max(
          0,
          slides.findIndex((slide) => slide.classList.contains('is-active'))
        );
        if (this.elements.counter) {
          this.elements.counter.textContent = `${activeIdx + 1} / ${total}`;
        }
      }

      announceLiveRegion(activeItem, position) {
        if (!this.elements.liveRegion || !window.accessibilityStrings?.imageAvailable) return;
        this.elements.liveRegion.setAttribute('aria-hidden', 'false');
        this.elements.liveRegion.innerHTML = window.accessibilityStrings.imageAvailable.replace('[index]', position);
        setTimeout(() => {
          this.elements.liveRegion?.setAttribute('aria-hidden', 'true');
        }, 2000);
      }

      playActiveMedia(activeItem) {
        if (typeof window.pauseAllMedia === 'function') window.pauseAllMedia();
        const deferredMedia = activeItem.querySelector('.deferred-media');
        if (deferredMedia && typeof deferredMedia.loadContent === 'function') deferredMedia.loadContent(false);
      }

      preventStickyHeader() {
        this.stickyHeader = this.stickyHeader || document.querySelector('sticky-header');
        if (!this.stickyHeader) return;
        this.stickyHeader.dispatchEvent(new Event('preventHeaderReveal'));
      }

      removeListSemantic() {
        if (!this.elements.viewer?.slider) return;
        this.elements.viewer.slider.setAttribute('role', 'presentation');
        this.elements.viewer.sliderItems?.forEach((slide) => slide.setAttribute('role', 'presentation'));
      }
    }
  );
}
