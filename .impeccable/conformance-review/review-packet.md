# Fresh full review after user rejection

> 2026-10-05 작업의 보존 자료입니다. 아래 내용은 당시 리뷰 요청과 검증 범위를 기록합니다. 현재 화면은 [DESIGN](../../DESIGN.md)과 [화면별 구현 기준](../implementation-brief.md)에서 확인합니다.

Project: /Users/craigchoi/silla/cd4. This is a full independent review, not a verdict pass over an earlier list. Do not edit product code, run browsers, detector, builds, or reread other agents' definitions.

## Original user intent and accepted decisions
Korean stock ranking service 천하제일 단타대회. Personal investors find complete metric rankings on the web/search engines and export the currently selected metric's entire ranking for Excel. Preserve playful retro red/gold brand and long full Korean name, with real Nanum Myeongjo ExtraBold text + original public/icon.svg star between words. Selected world A 황금 전광판, white light main/header on mobile AND desktop, very subtle neutral gray desktop right rail shared ranking/detail. Desktop uses width with rail panels; common/preferred share navigation data but compact rail list rows are an accepted expression. Main/Ranking global navigation with seven metrics on ranking. Rank movement neutral, desktop inline and mobile grouped/aligned. First theme follows system; manual selection persists; top-right theme control must not shift geometry.

## User evidence outranks old finish claims
Latest user rejected the prior implementation: “메인 … 앞뒤가 하나도 안 맞아. 랭킹은 … 의도한대로 … 폼이 맞는데 메인 같은 경우는 그냥 컨셉만 가져가고 대충 해서 … 네 마음대로 막 바꾼 거 같거든. … 계획대로 지금 구현이 다 된 게 맞는지 더블체크”. The red Codex task capacity warning they also reported has disappeared; it was a model-capacity message, not browser evidence about the app. We cannot inspect Codex app and do not infer its cause.

A source audit found main's dedicated structure brief was omitted before implementation, overview facts removed, full count hidden in desktop-only rail, long TOP10 pushing trends away, plus real share/toaster/ID/date/CSV issues. Corrective source now includes overview four facts at all widths, actual count, qualified top20 sample gain/loss, 1024px two modules (market trends and TOP5), mobile ordered stack, shared rail. It preserves single existing first-page query. The corrections are candidates, NOT already user-approved completion.

## Binding source / visual authority
- PRODUCT.md and DESIGN.md in project root (DESIGN token extraction refresh is pending; main structural change should be reflected after review).
- docs/ui-implementation-plan-2026-10-05.md, especially steps 0, 3, 4 and data contracts. Overall completion currently held.
- .impeccable/surfaces/app-market-page-tsx.md and .impeccable/surfaces/app-dashboard-page-tsx.md.
- docs/white-shell-refinement-2026-10-05.md.
- Approved existing white-shell prototype reference captures: .impeccable/logo-review/review/white-shell/{desktop-light,desktop-dark,mobile-light,mobile-dark,detail-light,detail-dark,comparison-light}.jpg. These set branding/shell/reading hierarchy, not fictional data or absolute raster positions. No approved dedicated main comp or formal QUALITY BAR card exists. Do not invent one. No current comp-spec/build-state or pixel diff artifact exists; this is semantic implementation from existing final prototypes + plan, with the new main brief resolving the omitted main structure.
- Craft floor: /Users/craigchoi/.agents/skills/impeccable/reference/craft-floor.md.
- Finish workflow: /Users/craigchoi/.agents/skills/impeccable/reference/new-work.md section 7.

## Required current evidence
Every PNG directly in .impeccable/conformance-review/ is required. capture-context.json lists URL, actual width/height, theme, heading and scrollY from rendered DOM. Main 1440x1000, 1024x900, 390x844 both themes; ranking 1440/390 both themes; company and preferred security 1440/390 both themes; full-page detail variants and full-page mobile main; separately scrolled mobile company dark pinned. All saved files were opened once to confirm named page/theme/dimensions and nonblank loaded content. Initial invalid wrongly named capture was overwritten by correct main. Some full-page mobile shots put fixed bottom nav at its real viewport position (y783); use first-viewport/pinned evidence for actual overlap behavior. Dev-toolbar N is development tooling, not shipping UI.

Browser DOM horizontal overflow was 0 at these captures. Current tab error/warn logs []. Pinned mobile share copy/group at y135–175, native bottomnav y783–844; group remains static within sticky header. No real multi-preferred browser fixture available: separate eight mounted chart selection tests exercise matching names/types with three distinct IDs. Do not overclaim screenshots validate that case.

Source changes to inspect include app/dashboard/page.tsx + loading, components/MarketTrends, global dashboard CSS, ShareButton + mounted actual Toaster, selected ID chart helper/renderers, key sidebar/section source-pair helper, RankingPageView and full CSV row comparisons. Existing technical baseline lint errors remain, not suppressed. Full tests/type/lint and both builds are ongoing; review does not mean those passed.

Hook active throughout edits: no duplicate manual detector. Current round new Toaster had no issues, no current product hook suppressions added. Old attribution-unknown prototype findings (cream/flat hierarchy) must not be called new regressions. All shipping raster pixels unchanged this corrective round; preexisting origin metadata already embedded, exact creator unknown, not generated from design comps.

Return the full five contract sections prescribed by the finish reviewer, including exact disposition recapture/rebuild/fix/ship. Be candid about missing evidence. Judge plan conformance and craft, not merely tests or surface color similarity. If fix, list material findings with file/visual evidence and precise exit conditions; do not issue a list of taste micro-edits. Write review to .impeccable/conformance-review/full-review.md and return the verdict to root.
