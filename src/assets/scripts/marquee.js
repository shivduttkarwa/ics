// data-marquee="left|right": the track's one list is cloned to fill the lane and runs as a compositor animation,
// so it never stutters while the page is busy. Optional in the [data-marquee-scope]: [data-marquee-prev] / [data-marquee-next]
// step one item; data-marquee-pause slows it to a stop under the pointer (="instant": stops it on the spot); data-marquee-drag lets it be dragged and flicked.
import { gsap, still, fine } from "./motion.js";

const SPEED = 40; // design px per second; data-marquee-speed overrides
const DRAG = 6; // px a press must travel before it is a drag and not a click
// a flick: the least speed that counts (px per ms), the ms of travel it carries on for, and the most it may carry (share of the lane)
const FLICK = { least: 0.25, carry: 320, most: 0.6 };

export function initMarquees() {
  const tracks = Array.from(document.querySelectorAll("[data-marquee]"));
  if (!tracks.length) return;

  const builds = tracks.map((track) => {
    const list = track.firstElementChild;
    const lane = track.parentElement;
    const scope = track.closest("[data-marquee-scope]") || lane;
    const reverse = track.dataset.marquee === "right";
    const way = reverse ? -1 : 1;
    const speed = parseFloat(track.dataset.marqueeSpeed || SPEED);
    const pauses = track.hasAttribute("data-marquee-pause");
    // "instant" stops on the spot, as St Luke's logos do: easing the rate every frame made thin vector logos flicker
    const halts = track.dataset.marqueePause === "instant";
    let run = null;
    let span = 0; // from one list's start to the next one's
    let visible = false;
    let hovered = false;
    let focused = false;
    let dragging = false;
    let stepping = null;
    const state = { time: 0 };
    const pace = { speed: 1, tween: null };

    const length = () => run.effect.getComputedTiming().duration;
    const wrap = (time) => ((time % length()) + length()) % length();
    const settle = () => {
      pace.tween?.kill();
      pace.tween = null;
    };
    // the main thread moves the row while its pace changes: a compositor animation's playbackRate set every frame jumps back and forth
    const rate = (value, duration = 0.6) => {
      if (!run) return;
      settle();
      if (pace.speed === value) return sync();
      run.pause();
      let time = run.currentTime;
      let last = document.timeline.currentTime;
      pace.tween = gsap.to(pace, {
        speed: value,
        duration,
        ease: "power1.out",
        onUpdate: () => {
          const now = document.timeline.currentTime;
          time += pace.speed * (now - last);
          run.currentTime = wrap(time);
          last = now;
        },
        onComplete: () => {
          pace.tween = null;
          // a start time hands it back to the compositor this frame; play() alone holds it still for one
          if (pace.speed === 1 && visible) run.startTime = document.timeline.currentTime - run.currentTime;
          sync();
        },
      });
    };
    const held = () => pauses && (hovered || focused);
    const sync = () => {
      if (!run || stepping || dragging || pace.tween) return;
      if (visible && pace.speed === 1 && !(halts && held())) run.play();
      else run.pause();
    };
    const hold = () => {
      if (stepping || dragging) return;
      if (!halts) return rate(0);
      settle();
      sync();
    };
    const release = () => {
      if (held() || stepping || dragging) return;
      if (!halts) return rate(1, 1);
      settle();
      pace.speed = 1;
      sync();
    };
    // picks the pace back up from a standstill, unless the pointer is resting on a row that pauses
    const resume = () => {
      if (!run) return;
      settle();
      pace.speed = 0;
      sync();
      if (!held()) rate(1, 1.2);
    };

    const build = () => {
      // a rebuild (fonts in, a resize) carries on from the same point of the loop
      const progress = run && run.currentTime !== null ? wrap(run.currentTime) / length() : 0;
      stepping?.kill();
      stepping = null;
      dragging = false;
      settle();
      run?.cancel();
      run = null;
      track.querySelectorAll("[data-marquee-copy]").forEach((copy) => copy.remove());
      lane.classList.toggle("is-still", still.matches);
      lane.classList.remove("is-dragging");
      if (!list || still.matches) return;
      const first = list.cloneNode(true);
      first.setAttribute("aria-hidden", "true");
      first.setAttribute("data-marquee-copy", "");
      first.querySelectorAll("a, button").forEach((el) => el.setAttribute("tabindex", "-1"));
      // a copy stands as its original rests: anim.js plays the entrance on the original only
      [first, ...first.querySelectorAll("[data-anim], [data-anim-group]")].forEach((el) => {
        if (!el.matches("[data-anim], [data-anim-group]")) return;
        [...el.attributes].forEach(({ name }) => name.startsWith("data-anim") && el.removeAttribute(name));
        el.removeAttribute("style");
      });
      track.append(first);
      span = first.getBoundingClientRect().left - list.getBoundingClientRect().left;
      if (!span) return;
      for (let i = Math.ceil(lane.clientWidth / span); i > 0; i--) track.append(first.cloneNode(true));
      // a track set in from the lane's edge has a copy ahead of it too, or that edge would empty each time the loop comes round
      const lead = parseFloat(getComputedStyle(track).marginLeft) > 0 ? span : 0;
      if (lead) {
        const ahead = first.cloneNode(true);
        ahead.setAttribute("data-marquee-lead", "");
        // the row opens on its first item at the edge: the copy ahead shows only once it has passed out of sight to the left
        ahead.style.visibility = "hidden";
        new IntersectionObserver(([entry], watch) => {
          if (entry.isIntersecting) return;
          watch.disconnect();
          ahead.style.removeProperty("visibility");
        }, { rootMargin: "100000px 0px" }).observe(ahead);
        track.prepend(ahead);
      }
      const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      run = track.animate(
        [{ transform: `translate3d(${-lead}px, 0, 0)` }, { transform: `translate3d(${-lead - span}px, 0, 0)` }],
        { duration: (span / (speed * scale)) * 1000, iterations: Infinity, direction: reverse ? "reverse" : "normal" }
      );
      run.currentTime = progress * length();
      pace.speed = held() && !halts ? 0 : 1;
      sync();
    };

    // moves the row by `px` to the left (negative: to the right), from wherever it is
    const shift = (px, duration = 0.9) => {
      if (!run) return lane.scrollBy({ left: px, behavior: "auto" });
      // a second click mid-step carries on from the first one's target
      const base = stepping ? stepping.vars.time : (state.time = run.currentTime);
      const target = base + (px / span) * length() * way;
      settle();
      run.pause();
      stepping = gsap.to(state, {
        time: target,
        duration,
        overwrite: true,
        onUpdate: () => { run.currentTime = wrap(state.time); },
        onComplete: () => {
          stepping = null;
          resume();
        },
      });
    };
    const item = () => {
      const items = list.children;
      return items.length > 1 ? items[1].getBoundingClientRect().left - items[0].getBoundingClientRect().left : lane.clientWidth / 2;
    };
    scope.querySelector("[data-marquee-prev]")?.addEventListener("click", () => shift(-item()));
    scope.querySelector("[data-marquee-next]")?.addEventListener("click", () => shift(item()));

    if (pauses) {
      lane.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "touch" || !fine.matches) return;
        hovered = true;
        hold();
      });
      lane.addEventListener("pointerleave", () => {
        if (!hovered) return;
        hovered = false;
        release();
      });
      // keyboard focus only: a clicked logo keeps focus while its site opens in a new tab, which would hold the row still
      lane.addEventListener("focusin", (event) => {
        if (!event.target.matches(":focus-visible")) return;
        focused = true;
        hold();
      });
      lane.addEventListener("focusout", (event) => {
        if (!focused || lane.contains(event.relatedTarget)) return;
        focused = false;
        release();
      });
    }

    if (track.hasAttribute("data-marquee-drag")) {
      let from = null;
      let moved = 0;
      let trail = [];
      lane.addEventListener("pointerdown", (event) => {
        if (!run || (event.pointerType === "mouse" && event.button)) return;
        stepping?.kill();
        stepping = null;
        settle();
        run.pause();
        dragging = true;
        from = { x: event.clientX, time: run.currentTime };
        moved = 0;
        trail = [{ x: event.clientX, at: event.timeStamp }];
      });
      window.addEventListener("pointermove", (event) => {
        if (!from) return;
        const dx = event.clientX - from.x;
        moved = Math.max(moved, Math.abs(dx));
        if (moved < DRAG) return;
        lane.classList.add("is-dragging");
        trail.push({ x: event.clientX, at: event.timeStamp });
        if (trail.length > 5) trail.shift();
        run.currentTime = wrap(from.time - (dx / span) * length() * way);
      });
      const release = (event) => {
        if (!from) return;
        from = null;
        dragging = false;
        lane.classList.remove("is-dragging");
        // click fires before this timer, so the drag's own click is still stopped and a later key press is not
        setTimeout(() => { moved = 0; }, 0);
        const first = trail[0];
        const last = trail[trail.length - 1];
        const idle = event.timeStamp - last.at > 80;
        const velocity = idle || last.at === first.at ? 0 : (last.x - first.x) / (last.at - first.at);
        const reach = lane.clientWidth * FLICK.most;
        if (Math.abs(velocity) > FLICK.least) shift(gsap.utils.clamp(-reach, reach, -velocity * FLICK.carry), 1.1);
        else resume();
      };
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
      // a drag must not follow the link it started on
      lane.addEventListener("click", (event) => {
        if (moved < DRAG) return;
        event.preventDefault();
        event.stopPropagation();
      }, true);
      lane.addEventListener("dragstart", (event) => event.preventDefault());
    }

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }, { rootMargin: "20% 0px" }).observe(lane);

    // the copies are lazy too, and one sliding in from the edge must not arrive blank
    new IntersectionObserver((entries, watch) => {
      if (!entries[0].isIntersecting) return;
      watch.disconnect();
      track.querySelectorAll('img[loading="lazy"]').forEach((img) => {
        img.loading = "eager";
        img.decode().catch(() => {});
      });
    }, { rootMargin: "100% 0px" }).observe(lane);

    return build;
  });

  // a lane is built once it comes near the screen, so none of this work lands in the page entrance
  const live = new Set();
  const rebuild = () => live.forEach((build) => build());
  const near = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
    if (!isIntersecting) return;
    near.unobserve(target);
    const build = builds[tracks.indexOf(target)];
    live.add(build);
    build();
  }), { rootMargin: "100% 0px" });
  tracks.forEach((track) => near.observe(track));
  document.fonts?.ready.then(rebuild);
  window.addEventListener("load", rebuild);
  // a phone's toolbar changes only the height, which leaves both of these alone
  const size = () => `${window.innerWidth} ${getComputedStyle(document.documentElement).fontSize}`;
  let built = size();
  let timer = 0;
  window.addEventListener("resize", () => {
    if (size() === built) return;
    built = size();
    clearTimeout(timer);
    timer = setTimeout(rebuild, 200);
  });
  still.addEventListener("change", rebuild);
}
