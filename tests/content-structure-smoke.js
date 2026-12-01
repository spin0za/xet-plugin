const assert = require("node:assert/strict");
const fs = require("node:fs");

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const registration = manifest.content_scripts[0];
assert.equal(manifest.minimum_chrome_version, "119", "matchOriginAsFallback requires Chrome 119+");
const expectedScripts = [
  "src/site-access.js",
  "src/content/player-dom.js",
  "src/content/volume.js",
  "src/content/download-stream.js",
  "src/content/download.js",
  "src/content/screenshot.js",
  "src/content/analysis-layout.js",
  "src/content/analysis-scroll.js",
  "src/content/errbook-scroll.js",
  "src/content/analysis-icons.js",
  "src/content/analysis-feedback.js",
  "src/content/analysis-actions.js",
  "src/content/practice-marks.js",
  "src/content/practice-scroll.js",
  "src/content/practice-history-data.js",
  "src/content/duplicate-favorites.js",
  "src/content/practice-record-titles.js",
  "src/content/practice-history.js",
  "src/content/practice-undo.js",
  "src/content/course-catalog-tab.js",
  "src/content/course-progress.js",
  "src/content/live-countdown.js",
  "src/content/live-entry.js",
  "src/content/live-line.js",
  "src/content/live-chat.js",
  "src/content/video-navigation.js",
  "src/content/page-title.js",
  "src/content/text-selection.js",
  "src/content/question-typography.js",
  "src/content/wrong-attempt-counts.js",
  "src/content/question-order.js",
  "src/content/player-interactions.js",
  "src/content/fullscreen.js",
  "src/content/frame-coordinator.js",
  "src/content/media-shortcuts.js",
  "src/content/quality-preference.js",
  "src/content/quality.js",
  "src/content/toast.js",
  "src/content/site-appearance.js",
  "src/content.js",
];

assert.deepEqual(registration.js, expectedScripts);
assert.deepEqual(registration.css, ["src/content/fullscreen.css", "src/content/download.css", "src/content/analysis-actions.css", "src/content/analysis-scroll.css", "src/content/answer-card.css", "src/content/practice-undo.css", "src/content/practice-history.css", "src/content/live-chat.css", "src/content/site-appearance.css"]);

const themeStartup = manifest.content_scripts[1];
assert.equal(registration.run_at, "document_idle");
assert.equal(themeStartup.run_at, "document_start");
assert.notEqual(themeStartup.all_frames, true);
assert.deepEqual(themeStartup.matches, registration.matches);
assert.deepEqual(themeStartup.js, ["src/site-access.js", "src/content/site-appearance.js", "src/content/site-appearance-start.js"]);
const videoThemeStartup = manifest.content_scripts[2];
assert.equal(videoThemeStartup.run_at, "document_start");
assert.equal(videoThemeStartup.all_frames, true);
assert.deepEqual(videoThemeStartup.matches, ["https://iframe.xiaoeknow.com/page/*", "https://iframe.xiaoeknow.com/page?*"]);
assert.deepEqual(videoThemeStartup.js, themeStartup.js);

for (const path of [...registration.js, ...registration.css, ...themeStartup.js]) {
  assert.ok(fs.existsSync(path), `${path} should exist`);
}

const entry = fs.readFileSync("src/content.js", "utf8");
assert.ok(entry.split("\n").length < 200, "content.js should remain a small entry");
assert.match(entry, /createFullscreenController/);
assert.match(entry, /createShortcutController/);
assert.match(entry, /createQualityController/);
assert.match(entry, /createVolumeController/);
assert.match(entry, /createDownloadController/);
assert.match(entry, /createScreenshotController/);
assert.match(entry, /createTextSelectionController/);
assert.match(entry, /createQuestionTypographyController/);
assert.match(entry, /createQuestionOrderController/);
assert.match(entry, /createPageTitleController/);
assert.match(entry, /createCourseCatalogTabController/);
assert.match(entry, /createAnalysisScrollController/);
assert.match(entry, /createErrbookScrollController/);
assert.match(entry, /createSiteAppearanceController/);
assert.match(entry, /stopFeatures/);
assert.match(entry, /disabledSites/);

const popup = fs.readFileSync("popup/popup.js", "utf8");
assert.match(popup, /siteAccess\.enableSite/);
assert.match(popup, /siteAccess\.disableSite/);
assert.match(popup, /runtime\.openOptionsPage/);

assert.equal(manifest.options_ui.page, "options/options.html");
assert.ok(fs.existsSync(manifest.options_ui.page));
assert.ok(fs.existsSync("options/options.js"));
assert.ok(fs.existsSync("options/options.css"));

const fullscreenStyle = fs.readFileSync("src/content/fullscreen.css", "utf8");
// Preview contrast belongs to existing bars, never an extra picture overlay.
assert.doesNotMatch(fullscreenStyle, /::before|::after/);
assert.match(fullscreenStyle, /\.xg-top-bar \{[^}]*display: flex !important;[^}]*background-image: linear-gradient\(0deg, transparent, rgba\(0, 0, 0, \.48\)\) !important;\s*\}/);
assert.match(fullscreenStyle, /\[data-xet-controls-hidden="true"\][^{]*\.xg-top-bar \{\s*opacity: 0 !important;\s*visibility: hidden !important;\s*pointer-events: none !important;/);
assert.match(fullscreenStyle, /\.xgplayer-controls \{\s*background: linear-gradient\(transparent, rgba\(0, 0, 0, \.9\)\) !important;\s*\}/);
assert.match(fullscreenStyle, /\.pc-live-player\[data-xet-web-fullscreen="true"\] \.normal_video_wrap_1001 > \.mask \{\s*inset: 0 !important;\s*\}/,
  'Keep the live SDK picture-click layer inside the resized web-fullscreen wrapper');

console.log("content module structure smoke test passed");
