// data-slider: a row of cards that drags with momentum and eases to rest (Swiper)
import Swiper from "swiper";
import { A11y, EffectFade, FreeMode, Keyboard, Navigation } from "swiper/modules";
import { gsap, still, designPx } from "./motion.js";

const SPEED = 1000;
const ROLL = { duration: 0.8, ease: "glide" };
const pad = (n) => String(n).padStart(2, "0");
const figure = (text) => Object.assign(document.createElement("span"), { textContent: text });

// the count's figure rolls in its one-line mask as the home slider's does: the old one out as the new one comes in, together
function roll(el, text, dir) {
  if (el.textContent === text) return;
  if (still.matches || !dir || !el.children.length) return void el.replaceChildren(figure(text));
  const leaving = [...el.children];
  const coming = figure(text);
  el.append(coming);
  gsap.killTweensOf(leaving);
  gsap.timeline({ defaults: { ...ROLL, force3D: true }, onComplete: () => leaving.forEach((n) => n.remove()) })
    .to(leaving, { yPercent: -100 * dir }, 0)
    .fromTo(coming, { yPercent: 100 * dir }, { yPercent: 0 }, 0);
}

// a row is built once it comes near the screen: Swiper re-measures on every photo that loads inside it, and at page load that stalled the entrance
export function initSliders() {
  const near = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
    if (!isIntersecting) return;
    near.unobserve(target);
    build(target);
  }), { rootMargin: "150% 0px" });
  document.querySelectorAll("[data-slider]").forEach((el) => near.observe(el));
}

function build(el) {
  const scope = el.closest("[data-slider-scope]") || el.parentElement;
  const gap = parseFloat(el.dataset.sliderGap || "0");
  // data-slider-mode="snap" rests on a card; the default glides freely and stops where the momentum ends
  const snap = el.dataset.sliderMode === "snap";
  // optional: [data-slider-current] / [data-slider-total] show "01 / 03"; each [data-slider-tab] goes to its card
  const current = scope.querySelector("[data-slider-current]");
  const total = scope.querySelector("[data-slider-total]");
  const tabs = [...scope.querySelectorAll("[data-slider-tab]")];
  // [data-slider-caption] shows the active card's data-caption
  const caption = scope.querySelector("[data-slider-caption]");
  const loop = el.hasAttribute("data-slider-loop");
  // [data-slider-group] on the cards: each tab goes to its group's first card and the count runs within the group
  const groups = [...el.querySelectorAll("[data-slider-group]")].map((card) => card.dataset.sliderGroup);
  const names = [...new Set(groups)];
  const firstOf = (tab) => (groups.length ? groups.indexOf(names[tab]) : tab);
  const place = (index) => {
    if (!groups.length) return { tab: index, at: index, of: 0 };
    const start = groups.indexOf(groups[index]);
    return { tab: names.indexOf(groups[index]), at: index - start, of: groups.lastIndexOf(groups[index]) - start + 1 };
  };
  const mark = (swiper) => {
    const index = loop ? swiper.realIndex : swiper.activeIndex;
    const { tab, at, of } = place(index);
    const was = loop ? swiper.previousRealIndex : swiper.previousIndex;
    if (current) roll(current, pad(at + 1), Math.sign(index - was));
    if (total && of) total.textContent = pad(of);
    if (caption) caption.textContent = swiper.slides[swiper.activeIndex]?.dataset.caption || "";
    tabs.forEach((button, i) => button.setAttribute("aria-current", String(i === tab)));
  };
  const swiper = new Swiper(el, {
    modules: [A11y, EffectFade, FreeMode, Keyboard, Navigation],
    // data-slider-effect="fade": the cards stack and cross-fade instead of sliding
    ...(el.dataset.sliderEffect === "fade" && { effect: "fade", fadeEffect: { crossFade: true } }),
    slidesPerView: "auto",
    spaceBetween: designPx(gap),
    speed: still.matches ? 0 : parseFloat(el.dataset.sliderSpeed || SPEED),
    grabCursor: true,
    threshold: 6,
    resistanceRatio: 0.5,
    freeMode: snap ? false : { enabled: true, momentumRatio: 0.9, momentumVelocityRatio: 0.9, momentumBounce: false },
    // data-slider-rewind: the arrows wrap round, so neither is ever switched off
    rewind: !loop && el.hasAttribute("data-slider-rewind"),
    // data-slider-loop with data-slider-centred: the card in view sits centred, its neighbours showing either side, round and round
    loop,
    centeredSlides: el.hasAttribute("data-slider-centred"),
    keyboard: { enabled: true, onlyInViewport: true },
    navigation: {
      prevEl: scope.querySelector("[data-slider-prev]"),
      nextEl: scope.querySelector("[data-slider-next]"),
    },
    on: {
      beforeResize(swiper) {
        swiper.params.spaceBetween = designPx(gap);
      },
      // a card let go after a drag eases out from the hand's pace; .is-dragged lets a row set another curve for the arrows and tabs
      touchStart() {
        el.classList.remove("is-dragged");
      },
      sliderMove() {
        el.classList.add("is-dragged");
      },
      transitionEnd() {
        el.classList.remove("is-dragged");
      },
      slideChange(swiper) {
        mark(swiper);
        el.dispatchEvent(new CustomEvent("slider:change", { detail: { index: swiper.activeIndex } }));
      },
    },
  });
  autoplay(el, scope, swiper);
  if (current) {
    current.replaceChildren(figure(current.textContent.trim()));
    // the mask is as wide as the widest figure, so the slash after it never moves as the figures change width
    const most = Math.max(...(groups.length ? names.map((name) => groups.filter((g) => g === name).length) : [swiper.slides.length]));
    const widest = Math.max(...Array.from({ length: most }, (_, i) => {
      const probe = current.appendChild(figure(pad(i + 1)));
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    }));
    current.style.minWidth = `${(widest / parseFloat(getComputedStyle(current).fontSize)).toFixed(3)}em`;
  }
  if (total) total.textContent = pad(place(0).of || swiper.slides.length);
  tabs.forEach((tab, i) => tab.addEventListener("click", () => (loop ? swiper.slideToLoop(i) : swiper.slideTo(firstOf(i)))));
  // Safari loads a lazy photo only once it is on screen, so a card arrived blank and its photo popped in
  new IntersectionObserver((entries, watch) => {
    if (!entries[0].isIntersecting) return;
    watch.disconnect();
    el.querySelectorAll('img[loading="lazy"]').forEach((img) => {
      img.loading = "eager";
      img.decode().catch(() => {});
    });
  }, { rootMargin: "100% 0px" }).observe(el);
}

// not Swiper's autoplay: it picks up again at the end of any slide, even while held under the mouse
function autoplay(el, scope, swiper) {
  const every = parseInt(el.dataset.sliderAutoplay || "0", 10);
  if (!every || still.matches) return;
  const held = { over: false, focus: false, drag: false, away: true };
  let timer = 0;
  const arm = () => {
    clearTimeout(timer);
    if (!document.hidden && !Object.values(held).some(Boolean)) timer = setTimeout(() => swiper.slideNext(), every);
  };
  const hold = (key, on) => {
    held[key] = on;
    arm();
  };
  swiper.on("slideChangeTransitionEnd", arm);
  swiper.on("touchStart", () => hold("drag", true));
  swiper.on("touchEnd", () => hold("drag", false));
  scope.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && hold("over", true));
  scope.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && hold("over", false));
  scope.addEventListener("focusin", (event) => event.target.matches(":focus-visible") && hold("focus", true));
  scope.addEventListener("focusout", (event) => scope.contains(event.relatedTarget) || hold("focus", false));
  document.addEventListener("visibilitychange", arm);
  new IntersectionObserver(([entry]) => hold("away", !entry.isIntersecting)).observe(el);
}
