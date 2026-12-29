const assert = require("node:assert/strict");
const test = require("node:test");
const React = require("react");
const { JSDOM } = require("jsdom");
const { createBusinessPageLoader } = require("./helpers/business-page-loader.cjs");

const publication = {
  asOf: "2026-10-06", revision: "9007199254740993", scopeKey: "krx-all",
  calculationId: "calc-company-1", publishedAt: "2026-10-06T08:00:00Z",
};
const market = "코스피 · 코스닥 전체";
function companyFixture(overrides = {}) {
  return { companyId: "company-1", name: "예시기업", korName: "예시기업", marketcap: "9007199254740993",
    marketcapRank: 1, marketcapPriorRank: 2, marketcapDate: "2026-10-06", marketcapCompleteness: "complete",
    rankingState: "included", securities: [], ...overrides };
}
const withPrice = (rank, rate, volume, date = "2026-10-06") => companyFixture({ companyId: `company-${rank}`,
  korName: `기업${rank}`, marketcapRank: rank, marketcap: String(1e12 * rank), securities: [{
    securityId: `security-${rank}`, exchange: "KOSPI", ticker: String(rank).padStart(6, "0"), type: "보통주",
    prices: [{ close: "83000", rate, volume, date }],
  }] });
function snapshot(items = [], overrides = {}) {
  return { state: "published", publication, revisionChanged: false, items, totalCount: items.length,
    totalPages: 1, ...overrides };
}
async function renderDashboard(result, searchParams = {}, arena = null) {
  const calls = [];
  const arenaDates = [];
  const loader = createBusinessPageLoader({
    "@/lib/data/company": { getCompanyRankingPage: async (...args) => { calls.push(args); return result; } },
    "@/lib/data/dashboard-arena": { getDashboardArena: async date => { arenaDates.push(date); return arena; } },
    "@/lib/data/security": {},
  });
  return { ...await loader.renderRoute("app/dashboard/page.tsx", { searchParams }), calls, arenaDates };
}
const documentOf = html => new JSDOM(html).window.document;

test("the streamed dashboard loader announces progress without duplicating the page heading or search snippet", async () => {
  const loader = createBusinessPageLoader();
  const { html } = await loader.renderRoute("app/dashboard/loading.tsx");
  const fragment = JSDOM.fragment(html);
  assert.equal(fragment.querySelector("h1"), null);
  assert.match(fragment.querySelector('[role="status"][data-nosnippet]').textContent, /대회장/);
});

test("the dashboard shows its four arena scenes as the only visible content", async () => {
  const { arenaClosing } = createBusinessPageLoader().load("lib/dashboard-arena.ts");
  const { html, calls, arenaDates } = await renderDashboard(snapshot([withPrice(1, "2", "100")]), { revision: publication.revision }, {
    today: [], past: [{ metric: "pbr", date: "2025-10-02", currentDate: publication.asOf,
      rows: [{ id: "pbr-1", name: "대표 종목", value: "0.11", href: null, rank: 1, tiedCount: 2, type: "보통주", current: null }] }],
    score: { ready: true, count: 0, scores: [] },
    closing: arenaClosing([], publication.asOf),
  });
  const document = documentOf(html);
  const arena = document.querySelector('section[aria-label="대회장 전광판"]');
  const context = arena.querySelector("header dl");
  assert.equal(context.querySelector("dd").textContent, market);
  assert.equal(context.querySelector("time").dateTime, publication.asOf);
  assert.equal(document.querySelector("h1").textContent, "대회장");
  assert.equal(document.querySelector("h1").className, "sr-only");
  assert.equal(document.querySelector("h1").nextElementSibling, arena);
  assert.equal(document.querySelectorAll("h1").length, 1);
  const trail = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
  assert.equal(trail["@type"], "BreadcrumbList");
  assert.deepEqual(trail.itemListElement.map(item => new URL(item.item).pathname), ["/", "/dashboard/"]);
  assert.deepEqual([...document.querySelectorAll("[data-arena-scene]")].map(scene => [scene.dataset.arenaScene, scene.hidden]),
    [["today", false], ["past", true], ["overall", true], ["closing", true]]);
  const menus = document.querySelectorAll('nav[aria-label="대회장 장면"]');
  assert.equal(menus.length, 1);
  const trigger = menus[0].querySelector('[aria-expanded]');
  assert.equal(trigger.textContent, "오늘의 장");
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  const options = document.getElementById(trigger.getAttribute("aria-controls"));
  assert.equal(options.hidden, true);
  assert.deepEqual([...options.querySelectorAll('[aria-controls]')].map(button => document.getElementById(button.getAttribute('aria-controls')).dataset.arenaScene),
    ["past", "overall", "closing"]);
  assert.ok(menus[0].parentElement.querySelector('[aria-label="장면 자동 순환 일시 정지"]'));
  assert.ok(menus[0].parentElement.querySelector('[aria-label="현재 장면 재생"]'));
  assert.equal(document.querySelector("#arena-panel-closing ol"), null, "offscreen closing rows are mounted when selected");
  const pbr = document.querySelector('#arena-panel-past article:last-child');
  assert.match(pbr.querySelector('h3').textContent, /PBR.*2025-10-02.*공동 1위/);
  assert.deepEqual([...pbr.querySelectorAll('li strong')].map(node => node.textContent), ["대표 종목"]);
  assert.deepEqual([...arena.parentElement.children].map(element => element.tagName), ["H1", "SECTION"]);
  assert.equal(document.querySelector('details, a[download], a[href^="/ranking-data/"]'), null);
  assert.deepEqual(calls, [[1, publication.revision]]);
  assert.deepEqual(arenaDates, [publication.asOf]);
});

test("rank slots change on separate card clocks until the arena changes scene", async t => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const { window } = dom;
  const globals = {
    window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true,
    Node: window.Node, Element: window.Element, EventTarget: window.EventTarget, Event: window.Event,
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  for (const timer of ["setTimeout", "clearTimeout", "setInterval", "clearInterval"]) window[timer] = globalThis[timer];

  const cancelledAnimations = [];
  const wipeStarts = [];
  const pastRowStarts = [];
  const pastFaceStarts = [];
  const summaryStarts = [];
  const closingReveals = [];
  window.HTMLElement.prototype.animate = function (frames, options) {
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    if (this.hasAttribute("data-arena-wipe")) wipeStarts.push({ frames, options });
    if (this.hasAttribute("data-arena-past-row")) pastRowStarts.push({ node: this, frames, options, finish });
    if (this.parentElement?.hasAttribute("data-arena-past-row")) pastFaceStarts.push({ node: this, frames, options, finish });
    if (this.hasAttribute("data-arena-summary-value")) summaryStarts.push({ field: this.dataset.arenaSummaryValue, frames, options });
    if (this.hasAttribute("data-arena-market-reveal")) closingReveals.push({ node: this, frames, options, finish });
    return { finished, cancel: () => cancelledAnimations.push(this) };
  };
  // Radix detects the DOM at import time. Reload its server-rendered modules for this browser mount.
  for (const [filename, cached] of Object.entries(require.cache)) {
    if (!/[\\/]@radix-ui[\\/]/.test(filename)) continue;
    delete require.cache[filename];
    t.after(() => { require.cache[filename] = cached; });
  }
  const { createRoot } = require("react-dom/client");
  const loader = createBusinessPageLoader();
  const { DashboardArena } = loader.load("components/dashboard-arena.tsx");
  const { createRankingRows } = loader.load("lib/ranking-view.ts");
  const date = publication.asOf;
  const closingRates = [9, 8, 8, 7, 6, 5, 5, 4, 3, 2, 1, .5, .4, .3, -9, -8, -7, -7, -6, -5, -4, -3];
  const companyRows = createRankingRows(Array.from({ length: 30 }, (_, index) =>
    withPrice(index + 1, String(closingRates[index] ?? 0), String(100 - index))), "marketcap", "company");
  const pbrRows = [1, 2, 2, 4, 5].map((rank, index) => ({ id: `stock-${index}`, name: `종목${index + 1}`, rank,
    value: "0.10", type: "보통주", href: `/security/stock-${index}/pbr`,
    quote: { close: String(1000 * (index + 1)), priceDate: date } }));
  const { arenaClosing, arenaDivisions } = loader.load("lib/dashboard-arena.ts");
  const closing = arenaClosing(companyRows.slice(0, closingRates.length).map(({ id, name, securityHref, close, rate, priceDate, volume }) => ({
    id, name, href: securityHref, quote: { close, rate, priceDate, volume },
  })), date);
  const scoreQuotes = [
    { close: "1250000", rate: -1.07, priceDate: date },
    { close: "0", rate: 0, priceDate: date },
    { close: "79000", rate: 2.30, priceDate: "2026-10-02" },
  ];
  const scores = Array.from({ length: 16 }, (_, index) => {
    const place = index + 1;
    return {
      entry: { id: `score-${place}`, name: `종합 종목${place}`, quote: scoreQuotes[index] },
      divisions: arenaDivisions.map((division, offset) => ({
        ...division, rank: place === 2 && division.metric === "pbr" ? 2 : place + offset, value: "4", raw: "30",
      })),
      place, total: 3 * place + 3,
    };
  });
  const data = { today: [{ metric: "pbr", date, rows: pbrRows }, { metric: "eps", date, rows: pbrRows.slice(0, 1) }],
    past: [["pbr", [0, 2, 3, 4]], ["eps", [1, 0, 4, 3]]].map(([metric, order]) => ({
      metric, date: "2025-10-02", currentDate: date,
      rows: order.map((index, place) => ({
        ...pbrRows[index], rank: place + 1, tiedCount: 1, current: { ...pbrRows[index], rank: index + 6 },
      })),
    })),
    score: { ready: true, count: scores.length, scores }, closing };
  const root = createRoot(window.document.getElementById("root"));
  const activeScene = () => window.document.querySelector("[data-arena-scene]:not([hidden])").dataset.arenaScene;
  const todayPanel = () => window.document.querySelector("#arena-panel-today");
  const pastPanel = () => window.document.querySelector("#arena-panel-past");
  const cards = () => [...todayPanel().querySelectorAll("[data-arena-card]")];
  const entries = card => [...card.querySelectorAll("[data-arena-entry]")];
  const displayedRanks = card => entries(card).map(entry => {
    const rank = entry.querySelector("[data-rank]");
    assert.equal(rank.textContent, `${rank.dataset.rank}위`);
    return rank.textContent;
  });
  const control = () => window.document.querySelector('button[aria-label^="장면 자동 순환"]');
  const toggle = () => React.act(async () => control().click());
  const toggleCurrent = () => React.act(async () => window.document.querySelector('button[aria-label^="현재 장면"]').click());
  const tick = time => React.act(async () => t.mock.timers.tick(time));

  try {
    await React.act(async () => root.render(React.createElement(DashboardArena, { data, companyRows, market, date })));
    todayPanel().getBoundingClientRect = () => new window.DOMRect(0, 0, 819, 411);
    assert.equal(window.document.hidden, true);
    const [company, pbr, eps] = cards();
    const title = company.querySelector("h3");
    assert.ok(todayPanel().hasAttribute("data-arena-intro"));
    assert.deepEqual(displayedRanks(company), ["1위", "2위", "3위"]);
    assert.deepEqual(displayedRanks(pbr), ["1위", "2위", "2위"]);
    entries(company)[0].querySelector("a").focus();

    await tick(3200);
    assert.equal(company.querySelector("h3"), title);
    assert.deepEqual(displayedRanks(company), ["2위", "3위", "4위"]);
    assert.deepEqual(displayedRanks(pbr), ["1위", "2위", "2위"]);
    assert.equal(window.document.activeElement.getAttribute("aria-controls"), "arena-scene-options");
    const slots = [...company.querySelectorAll("[data-arena-slot]")];
    assert.deepEqual(slots.map(slot => slot.style.getPropertyValue("--rank-delay")), ["0ms", "320ms", "640ms"]);
    assert.deepEqual(slots.map(slot => slot.querySelector("[data-arena-outgoing] [data-rank]").dataset.rank), ["1", "2", "3"]);
    assert.ok(slots.every(slot => slot.querySelector("[data-arena-outgoing][inert][aria-hidden=true]")));
    await tick(78);
    assert.deepEqual(displayedRanks(pbr), ["2위", "2위", "4위"]);
    assert.deepEqual(displayedRanks(eps), ["1위"]);

    await tick(6400 - 3278);
    assert.deepEqual(displayedRanks(company), ["3위", "4위", "5위"]);
    assert.deepEqual(displayedRanks(pbr), ["2위", "2위", "4위"]);
    await tick(6556 - 6400);
    assert.deepEqual(displayedRanks(pbr), ["2위", "4위", "5위"]);
    await tick(9600 - 6556);
    assert.equal(activeScene(), "today");
    assert.equal(wipeStarts.length, 0);
    assert.ok(!todayPanel().querySelector("[data-arena-outgoing]"));
    assert.deepEqual(displayedRanks(company), ["3위", "4위", "5위"]);
    await tick(10499 - 9600);
    assert.equal(wipeStarts.length, 0);
    assert.ok(!todayPanel().querySelector("[data-arena-outgoing]"));
    assert.deepEqual(displayedRanks(company), ["3위", "4위", "5위"]);
    assert.deepEqual(displayedRanks(pbr), ["2위", "4위", "5위"]);
    await tick(1);
    assert.equal(wipeStarts.length, 1);
    assert.equal(wipeStarts[0].options.duration, 420);
    assert.equal(wipeStarts[0].frames.at(-1).transform, "translateX(0)");
    assert.equal(activeScene(), "today");
    assert.deepEqual(displayedRanks(company), ["3위", "4위", "5위"]);
    await tick(519);
    assert.equal(activeScene(), "today");
    assert.equal(pastRowStarts.length, 0);
    await tick(1);
    assert.equal(activeScene(), "past");
    assert.equal(window.document.querySelector("#arena-scene-title").textContent, "그때 1위, 지금은?");
    assert.equal(todayPanel().querySelector("[data-arena-card]"), null);
    assert.equal(pastPanel().style.minBlockSize, "411px");
    assert.equal(wipeStarts[1].frames[0].transform, "translateX(0)");
    assert.equal(wipeStarts[1].frames.at(-1).transform, "translateX(90%)");
    assert.equal(wipeStarts[1].options.delay, 80);
    assert.equal(wipeStarts[1].options.duration, 440);
    const pastCards = [...pastPanel().querySelectorAll("[data-arena-past-row]")];
    const displayedPast = node => node.querySelector(":scope > div:not([aria-hidden])");
    const pastRanks = () => pastCards.map(node => displayedPast(node).querySelector("h3 [data-rank]").dataset.rank);
    assert.deepEqual(pastRanks(), ["1", "1"]);
    assert.equal(pastRowStarts.length, 0);
    await tick(620);
    await tick(749);
    assert.equal(pastRowStarts.length, 0);
    assert.deepEqual(pastRanks(), ["1", "1"]);
    await tick(1);
    assert.equal(pastRowStarts.length, 1);
    assert.equal(pastRowStarts[0].options.duration, 1200);
    assert.deepEqual(pastRowStarts[0].frames.map(frame => frame.transform), ["none", "translateY(-9px)", "translateY(-9px)", "none", "none"]);
    assert.equal(pastRowStarts[0].frames[3].offset * pastRowStarts[0].options.duration, 1152);
    assert.equal(pastFaceStarts.length, 0);
    const finishSwap = () => React.act(async () => pastRowStarts.at(-1).finish());
    await tick(1199);
    assert.deepEqual(pastRanks(), ["1", "1"]);
    assert.equal(pastRowStarts.length, 1);
    await tick(1);
    await finishSwap();
    const nextObservation = displayedPast(pastCards[0]);
    assert.equal(nextObservation.querySelector("strong").textContent, "종목3");
    assert.equal(nextObservation.querySelector("h3 [data-rank]").dataset.rank, "2");
    assert.equal(nextObservation.querySelector("[data-arena-current-rank]").dataset.rank, "8");
    assert.ok(pastCards[0].querySelector('[aria-hidden="true"][inert]'));
    assert.equal(pastRowStarts[1].node, pastCards[1]);
    assert.equal(cancelledAnimations.filter(element => element.hasAttribute("data-arena-wipe")).length, 2);

    await toggle();
    await React.act(async () => {
      window.innerWidth = 390;
      window.dispatchEvent(new window.Event("resize"));
    });
    assert.equal(pastPanel().style.minBlockSize, "");
    await tick(9000);
    assert.equal(activeScene(), "past");
    assert.deepEqual(pastRanks(), ["2", "1"]);
    await toggle();
    assert.equal(pastRowStarts.at(-1).node, pastCards[1]);
    for (const [duration, pbrRank, epsRank] of [[1200, "2", "2"], [920, "3", "2"], [920, "3", "3"], [920, "4", "3"], [920, "4", "4"]]) {
      assert.equal(pastRowStarts.at(-1).options.duration, duration);
      await tick(duration);
      await finishSwap();
      assert.deepEqual(pastRanks(), [pbrRank, epsRank]);
      assert.equal(activeScene(), "past");
    }
    assert.equal(pastFaceStarts.length, 0);
    await tick(1999);
    assert.equal(activeScene(), "past");
    await tick(1);
    await tick(250);
    assert.equal(activeScene(), "overall");
    const overall = window.document.querySelector("#arena-panel-overall");
    const winner = overall.querySelector("[data-arena-winner]");
    const quoteFields = () => [...winner.querySelectorAll("dd[data-arena-summary-value='close'], dd[data-arena-summary-value='rate']")]
      .map(field => field.textContent);
    const list = overall.querySelector('[role="region"]');
    const selected = () => Number(list.querySelector('[aria-current="true"]').dataset.arenaPlace);
    let frame;
    window.requestAnimationFrame = callback => { frame = callback; return 1; };
    window.cancelAnimationFrame = () => { frame = undefined; };
    const body = list.querySelector("tbody");
    const autoAnimation = { currentTime: 0, cancelled: false, cancel() { this.cancelled = true; } };
    body.animate = (frames, options) => {
      assert.deepEqual(frames, [{ transform: "translateY(0)" }, { transform: "translateY(-836px)" }]);
      assert.equal(options.easing, "linear");
      assert.equal(options.duration, 34650);
      return autoAnimation;
    };
    const drawScroll = time => React.act(async () => {
      assert.equal(typeof frame, "function");
      autoAnimation.currentTime = time;
      frame(time);
    });
    let scrollTop = 0;
    Object.defineProperties(list, { clientHeight: { value: 450 }, scrollHeight: { value: 1286 } });
    body.getBoundingClientRect = () => new window.DOMRect(0, 0, 500, 1216);
    Object.defineProperty(list, "scrollTop", {
      get: () => scrollTop,
      set: top => {
        if (scrollTop === top) return;
        scrollTop = top;
        list.dispatchEvent(new window.Event("scroll"));
      },
    });
    await React.act(async () => {
      window.innerWidth = 819;
      window.dispatchEvent(new window.Event("resize"));
    });
    assert.equal(selected(), 1);
    assert.ok(list.classList.contains("hide-scrollbar"));
    assert.doesNotMatch(overall.textContent, /보통주 \d+개 비교/);
    assert.match(winner.textContent, /종합 1위종합 종목1종가1,250,000원전일 대비-1\.07%합계6이익1위자산2위배당3위/);
    await tick(580);
    await tick(769);
    assert.equal(frame, undefined);
    await tick(1);
    await drawScroll(0);
    assert.equal(summaryStarts.length, 0, "initial summary uses the scene's existing reveal");
    await drawScroll(1220);
    assert.equal(selected(), 2);
    assert.deepEqual(quoteFields(), ["0원", "0.00%"]);
    assert.deepEqual(summaryStarts.map(animation => animation.field), ["place", "name", "close", "rate", "total", "per", "div"]);
    assert.ok(summaryStarts.every(({ frames, options }) =>
      frames.length === 2 && frames[0].opacity < frames[1].opacity && frames[1].opacity === 1
      && frames.every(frame => !("transform" in frame)) && options.duration === 180));
    await drawScroll(1500);
    assert.equal(summaryStarts.length, 7, "summary animation only runs when the values change");
    assert.equal(list.scrollTop, 0, "the native scroll position stays put while the table body moves");
    assert.equal(selected(), 2, "the list keeps moving while the summary shows the same rank");
    await drawScroll(4700);
    assert.equal(selected(), 3);
    assert.deepEqual(quoteFields(), ["—", "—"], "a price from a different date is unavailable");
    await drawScroll(16180);
    assert.equal(selected(), 8);
    assert.match(winner.textContent, /종합 8위종합 종목8종가—전일 대비—합계27이익8위자산9위배당10위/);
    await drawScroll(20700);
    assert.equal(selected(), 10);
    await drawScroll(26450);
    assert.equal(selected(), 12);
    await drawScroll(27850);
    assert.equal(selected(), 13);
    await tick(29029);
    assert.equal(activeScene(), "overall");
    const closingPanel = window.document.querySelector("#arena-panel-closing");
    await tick(1);
    await drawScroll(28925);
    assert.equal(autoAnimation.cancelled, false, "the body keeps moving during the outgoing fade");
    await tick(250);
    assert.equal(activeScene(), "closing");
    const marketGroups = [...closingPanel.querySelectorAll("[data-arena-market-group]")];
    const marketRanks = group => [...group.querySelectorAll("li > span:first-child")].map(rank => rank.textContent);
    assert.deepEqual(marketRanks(marketGroups[0]).slice(0, 9), ["1위", "공동2위", "공동2위", "3위", "4위", "공동5위", "공동5위", "6위", "7위"]);
    assert.deepEqual(marketRanks(marketGroups[1]), ["1위", "2위", "공동3위", "공동3위", "4위", "5위", "6위", "7위"]);
    const arenaFooter = closingPanel.closest('section[aria-label="대회장 전광판"]').querySelector("footer");
    assert.match(arenaFooter.textContent, /보통주 22개를 기준일 시세로 비교합니다\.상승 14 · 하락 8 · 보합 0/);
    assert.equal(closingPanel.firstElementChild.querySelectorAll("[data-arena-market-group]").length, 3);
    assert.equal(frame, undefined);
    assert.ok(autoAnimation.cancelled);
    assert.ok(Math.abs(list.scrollTop - 28925 * 76 / 3150) < .01);
    const visiblePage = group => group.querySelector('ol:not([aria-hidden="true"])');
    const visibleState = () => marketGroups.map(group => group.dataset.arenaMarketPhase === "waiting" ? "-" : visiblePage(group).dataset.arenaMarketPage);
    const finishReveal = async target => {
      const reveal = closingReveals.at(-1);
      assert.equal(reveal.node, target);
      assert.deepEqual(reveal.frames, [{ maskPosition: "0% 100%" }, { maskPosition: "0% 0%" }]);
      assert.equal(reveal.options.duration, 1500);
      await tick(1500);
      await React.act(async () => reveal.finish());
    };
    for (const [index, snapshot] of [["0", "-", "-"], ["0", "0", "-"], ["0", "0", "0"]].entries()) {
      assert.deepEqual(visibleState(), snapshot);
      await finishReveal(marketGroups[index].querySelector("[data-arena-market-content]"));
    }
    const pages = [
      [0, ["1", "0", "0"]], [0, ["2", "0", "0"]], [1, ["2", "1", "0"]],
      [1, ["2", "2", "0"]], [2, ["2", "2", "1"]], [0, ["3", "2", "1"]], [2, ["3", "2", "2"]],
    ];
    for (const [column, snapshot] of pages) {
      assert.deepEqual(visibleState(), snapshot);
      const page = visiblePage(marketGroups[column]);
      await finishReveal(page);
      assert.equal(page.hasAttribute("inert"), false);
      await tick(650);
    }
    assert.deepEqual(marketRanks(visiblePage(marketGroups[0])), ["11위", "12위"]);
    assert.deepEqual(marketRanks(visiblePage(marketGroups[2])), ["7위", "8위", "9위"]);
    await tick(6949);
    assert.equal(activeScene(), "closing");
    await tick(1);
    await tick(250);
    assert.equal(activeScene(), "today");
    assert.ok(todayPanel().hasAttribute("data-arena-intro"));
    const [returnedCompany, returnedPbr] = cards();
    assert.deepEqual(displayedRanks(returnedCompany), ["1위", "2위", "3위"]);

    await tick(3278);
    await toggle();
    assert.equal(todayPanel().querySelector("[data-arena-outgoing]"), null);
    await tick(5000);
    assert.deepEqual(displayedRanks(returnedCompany), ["2위", "3위", "4위"]);

    await toggle();
    await tick(3200);
    assert.deepEqual(displayedRanks(returnedCompany), ["3위", "4위", "5위"]);
    await tick(78);
    assert.deepEqual(displayedRanks(returnedPbr), ["2위", "4위", "5위"]);
    assert.equal(entries(returnedPbr)[0].querySelector("a").getAttribute("href"), "/security/stock-2/pbr");
    assert.equal(entries(returnedPbr)[0].querySelector(".quote").textContent, "3,000원");
    await tick(9600 - 3278);
    assert.equal(activeScene(), "today");
    assert.ok(!todayPanel().querySelector("[data-arena-outgoing]"));
    assert.deepEqual(displayedRanks(returnedCompany), ["3위", "4위", "5위"]);

    await toggleCurrent();
    assert.equal(control().getAttribute("aria-label"), "장면 자동 순환 재개");
    for (let offset = 3; offset <= 27; offset++) await tick(3200);
    assert.equal(activeScene(), "today");
    assert.deepEqual(displayedRanks(returnedCompany), ["28위", "29위", "30위"]);
    await toggleCurrent();
    await tick(15000);
    assert.deepEqual(displayedRanks(returnedCompany), ["28위", "29위", "30위"]);
    await toggleCurrent();
    await tick(3200);
    assert.deepEqual(displayedRanks(returnedCompany), ["1위", "2위", "3위"]);
    assert.equal(activeScene(), "today");
  } finally {
    await React.act(async () => root.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
    window.close();
  }
});

test("the historical card picks one tied leader using the exact same-day capitalization", () => {
  const { historicalRepresentative } = createBusinessPageLoader().load("lib/dashboard-arena.ts");
  const entry = (ticker, observedMarketcap, name = ticker) => ({ id: ticker, ticker, name, observedMarketcap,
    href: null, rank: 1, value: "0.11", type: "보통주" });
  const smaller = entry("000010", "9007199254740992");
  const larger = entry("000020", "9007199254740993");
  assert.equal(historicalRepresentative([smaller, larger]).id, larger.id);
  assert.equal(historicalRepresentative([entry("000001", null), entry("000030", "0")]).id, "000030");
  assert.equal(historicalRepresentative([entry("000020", "100"), entry("000010", "100")]).id, "000010");
  assert.equal(historicalRepresentative([{ ...larger, ticker: undefined, name: "나", observedMarketcap: undefined },
    { ...smaller, ticker: undefined, name: "가", observedMarketcap: undefined }]).id, smaller.id);
  assert.equal(historicalRepresentative([]), null);
});

test("the shared historical window clamps the anniversary and includes the preceding fourteen days", () => {
  const { arenaHistoricalWindow } = createBusinessPageLoader().load("lib/dashboard-arena.ts");
  assert.deepEqual(arenaHistoricalWindow("2024-02-29"), ["2023-02-14", "2023-02-28"]);
  assert.deepEqual(arenaHistoricalWindow("2026-01-03"), ["2024-12-20", "2025-01-03"]);
});

test("frozen arena observations retain ranks through fourth place on the same day", () => {
  const { createFrozenArenaAccumulator } = createBusinessPageLoader().load("lib/static-build/frozen-arena.ts");
  const accumulator = createFrozenArenaAccumulator(publication.asOf, new Map());
  const date = "2025-10-02";
  ["9007199254740993", "9007199254740993", "9007199254740992", "1", "0"].forEach((marketcap, index) => {
    const securityId = `stock-${index}`;
    const member = { securityId, name: securityId, korName: null, type: "보통주" };
    accumulator.observe(member, [], [{ date, securityId, exchange: "KOSPI", ticker: String(index),
      name: securityId, korName: null, marketcap }]);
  });
  const ranked = accumulator.result().leaders.marketcap;
  assert.equal(ranked.date, date);
  assert.deepEqual(ranked.entries.map(({ rank, id }) => [rank, id]), [[1, "stock-0"], [1, "stock-1"], [3, "stock-2"], [4, "stock-3"]]);
});

test("arena scoring uses a common eligible set, sums three ranks, and retains ties and zero dividends", () => {
  const { scoreArena } = createBusinessPageLoader().load("lib/dashboard-arena.ts");
  const date = publication.asOf;
  const metricRows = values => Object.entries(values).map(([id, value]) => ({ id, value, name: id, href: null, rank: 1, type: "보통주" }));
  const ranks = Object.fromEntries(Object.entries({
    per: { a: "2", b: "3", c: "99", excluded: "0.1" }, pbr: { a: "2", b: "1", c: "9", excluded: "0.1" },
    div: { a: "5", b: "5", c: "0", excluded: "10" }, eps: { a: "100", b: "20", c: "10", excluded: "0" },
    bps: { a: "200", b: "30", c: "40", excluded: "10" }, dps: { a: "50", b: "30", c: "0", excluded: "10" },
  }).map(([metric, values]) => [metric, { date, rows: metricRows(values) }]));
  const score = scoreArena(ranks, date);
  assert.equal(score.count, 3);
  assert.deepEqual(score.scores.map(row => [row.entry.id, row.place, row.total, row.divisions.map(division => division.rank)]),
    [["a", 1, 4, [1, 2, 1]], ["b", 1, 4, [2, 1, 1]], ["c", 3, 9, [3, 3, 3]]]);
  assert.equal(score.scores[2].divisions[2].raw, "0");
  assert.equal(scoreArena({ ...ranks, eps: { ...ranks.eps, date: "2026-10-05" } }, date).ready, false);
});

test("arena scoring includes the trailing ranks and ties at the cutoff", () => {
  const { scoreArena } = createBusinessPageLoader().load("lib/dashboard-arena.ts");
  const date = publication.asOf;
  const ranks = Object.fromEntries(["per", "pbr", "eps", "bps", "div", "dps"].map(metric => [metric, {
    date, rows: [...Array.from({ length: 30 }, (_, index) => index + 1), 30, 32].map((value, index) => ({
      id: `score-${index + 1}`, type: "보통주", value: String(metric === "div" ? 33 - value : value),
    })),
  }]));
  const result = scoreArena(ranks, date);
  assert.equal(result.count, 32);
  assert.deepEqual(result.scores.map(score => score.place), [...Array.from({ length: 30 }, (_, index) => index + 1), 30]);
});

test("public empty and unpublished dashboards show their status and link to ranking", async () => {
  const cases = [
    [snapshot(), "공개된 순위 대상은 0개입니다"],
    [snapshot([], { state: "unpublished", publication: null }), "아직 공개된 회사 순위가 없습니다"],
  ];
  for (const [result, message] of cases) {
    const { html, arenaDates } = await renderDashboard(result);
    const document = documentOf(html);
    assert.equal(document.querySelector('[role="status"] h2').textContent, message);
    assert.ok(document.querySelector('[role="status"] a[href="/"]'));
    assert.equal(document.querySelector('section[aria-label="대회장 전광판"], details, a[download]'), null);
    assert.deepEqual(arenaDates, []);
  }
});

test("a replaced revision offers a dashboard refresh without loading the arena", async () => {
  const { html, calls, arenaDates } = await renderDashboard(snapshot([companyFixture()], { revisionChanged: true }), { revision: "1" });
  const document = documentOf(html);
  assert.deepEqual(calls, [[1, "1"]]);
  assert.deepEqual(arenaDates, []);
  assert.match(document.querySelector('[role="status"] h2').textContent, /자료가 갱신되었습니다/);
  assert.ok(document.querySelector('[role="status"] a[href="/dashboard"]'));
  assert.equal(document.querySelector('section[aria-label="대회장 전광판"], details, a[download]'), null);
});
