/**
 * 提示词复制按钮（接入 / 订阅）。站点唯一的内联脚本依赖：
 * 每个 [data-copy-prompt] 通过 data-copy-target 指向隐藏 <template> 的 id；
 * 未指定时回退 install-prompt-text，再回退所在折叠块里的 .prompt-block code。
 * 复制源与页面展示的提示词全文始终一致。
 * CSP 只放行 'self'，无任何第三方请求。
 */
(function () {
  "use strict";

  var buttons = document.querySelectorAll("[data-copy-prompt]");
  if (!buttons.length) return;

  // template.textContent 在部分实现下为空，依次回退：content 片段 → 所在面板的 pre code
  function promptFor(button) {
    var targetId = button.getAttribute("data-copy-target") || "install-prompt-text";
    var source = document.getElementById(targetId);
    if (source) {
      var text = (source.content || source).textContent.trim();
      if (text) return text;
    }
    var panel = button.closest("details") || document;
    var preCode = panel.querySelector(".prompt-block code");
    return preCode ? preCode.textContent.trim() : "";
  }

  function flash(button, text) {
    var original = button.textContent;
    button.textContent = text;
    button.disabled = true;
    window.setTimeout(function () {
      button.textContent = original;
      button.disabled = false;
    }, 1600);
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  Array.prototype.forEach.call(buttons, function (button) {
    var promptText = promptFor(button);
    if (!promptText) return;

    button.addEventListener("click", function () {
      function copied() {
        flash(button, "已复制 ✓");
      }
      function fallback() {
        flash(button, fallbackCopy(promptText) ? "已复制 ✓" : "复制失败，请手动选择");
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(promptText).then(copied, fallback);
      } else {
        fallback();
      }
    });
  });
})();

/**
 * 滚动渐显：区块标题与卡片进入视口时轻微上浮淡入。
 * 只对首屏以下的元素启用，避免加载时可见性跳变；prefers-reduced-motion 时完全跳过。
 * 无 JS 时不添加 .reveal，内容保持可见。
 */
(function () {
  "use strict";

  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!("IntersectionObserver" in window)) return;

  var SELECTOR = [
    ".section-head",
    ".grid-3 > *",
    ".grid-2 > *",
    ".pricing-grid > *",
    ".steps > li",
    ".quickstart-grid > *",
    ".onboard-details",
    ".pricing-note",
    ".status-grid > *",
  ].join(",");

  var targets = Array.prototype.filter.call(
    document.querySelectorAll(SELECTOR),
    function (el) {
      return el.getBoundingClientRect().top > window.innerHeight * 0.9;
    },
  );
  if (!targets.length) return;

  targets.forEach(function (el) {
    var index = el.parentNode ? Array.prototype.indexOf.call(el.parentNode.children, el) : 0;
    el.style.setProperty("--reveal-delay", Math.min(index, 3) * 70 + "ms");
    el.classList.add("reveal");
  });

  var observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
  );

  targets.forEach(function (el) {
    observer.observe(el);
  });
})();

/**
 * 主导航高亮：滚动时把当前区块对应的导航链接标为 .is-active。
 * 仅处理页面内的 `#锚点` 链接（首页）；博客页由服务端直接标记当前页。
 * 无 JS 时导航仍可用，只是没有滚动高亮。
 */
(function () {
  "use strict";

  var nav = document.querySelector(".site-nav");
  if (!nav) return;

  var links = Array.prototype.slice
    .call(nav.querySelectorAll('a[href^="#"]'))
    .map(function (link) {
      var id = link.getAttribute("href").slice(1);
      var section = id ? document.getElementById(id) : null;
      return section ? { link: link, section: section } : null;
    })
    .filter(Boolean);
  if (!links.length) return;

  var ticking = false;

  function update() {
    ticking = false;
    var header = document.querySelector(".site-header");
    var offset = (header ? header.offsetHeight : 68) + 24;
    var marker = window.scrollY + offset;
    var active = links[0];

    links.forEach(function (item) {
      if (item.section.offsetTop <= marker) active = item;
    });

    // 到达页面底部时高亮最后一个区块（短区块可能永远到不了顶部）。
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      active = links[links.length - 1];
    }

    links.forEach(function (item) {
      var on = item === active;
      item.link.classList.toggle("is-active", on);
      if (on) item.link.setAttribute("aria-current", "location");
      else item.link.removeAttribute("aria-current");
    });
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(update);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  update();
})();
