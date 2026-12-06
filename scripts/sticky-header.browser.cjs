const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { readBrowserResult } = require('./chrome-result.cjs')
const { pathToFileURL } = require('node:url')
const test = require('node:test')

const chrome = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter(Boolean).find(existsSync)
assert.ok(chrome, 'Chrome or Chromium is required; set CHROME_BIN if needed')

const output = resolve('exampleSite/public')
const bundle = join(output, 'js/main.bundle.js')
assert.ok(existsSync(bundle), 'Build the example site with pnpm build first')

const table = (id, attributes = '', caption = '') => `<div class="table-responsive"><table id="${id}"
  class="table data-table" data-table-sortable="true" data-table-searchable="true" ${attributes}>
  ${caption && `<caption>${caption}</caption>`}
  <thead><tr><th>Database type</th><th>Description</th></tr></thead><tbody>${Array.from(
    { length: 30 }, (_, index) => `<tr><td>Type ${String(30 - index).padStart(2, '0')}</td><td>Type description</td></tr>`
  ).join('')}</tbody></table></div>`

test('sticky header follows the page and its horizontally scrolling columns', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'datatable-sticky-'))
  const fixture = join(dir, 'index.html')
  try {
    writeFileSync(fixture, `<!doctype html><html><head>
      <link rel="stylesheet" href="${pathToFileURL(join(output, 'css/main.css'))}">
      <style>
        :root { --navbar-offset: 40px; }
        html { overflow-anchor: none; }
        header { position: fixed; inset: 0 0 auto; height: 40px; z-index: 20; }
        main { margin: 60px auto 100vh; width: min(390px, 100%); }
        .wide { width: min(740px, 100%); margin: 0 auto 100vh; }
        nav { position: sticky; top: var(--navbar-offset); height: 2rem; z-index: 10; }
        section { --datatable-sticky-offset: calc(var(--navbar-offset) + 2rem); }
        table { min-width: 720px; }
        caption { caption-side: bottom; height: 80px; }
        #manual caption { caption-side: top; }
        th:first-child, td:first-child { width: 360px; }
      </style></head><body>
      <header>Navigation</header><main><nav>Reference</nav>
        <div id="preceding"></div>
        <section id="pane">${table('sticky', 'data-table-sticky-header="true"', 'Database type reference')}</section>
        ${table('default')}
        ${table('manual', 'data-table-sticky-header="true" data-table-init="manual"', 'Above the grid')}
      </main>
      <div class="wide">${table('fitting', 'data-table-sticky-header="true"')}</div>
      <div class="wide">${table('fitting-caption', 'data-table-sticky-header="true"', 'Below a fitting table')}</div>
      <script src="${pathToFileURL(bundle)}"></script>
      <script>
        addEventListener('load', async () => {
          const result = {};
          const rect = element => element.getBoundingClientRect();
          const bar = document.querySelector('nav');
          const table = document.querySelector('#sticky');
          const container = table.closest('.datatable-container');
          const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const scrollToTable = target => scrollTo({ top: scrollY + rect(target).top + 120, behavior: 'instant' });
          const visibleHeader = target => target.closest('.datatable-sticky-frame')?.querySelector('.datatable-sticky-mirror thead') || target.tHead;
          const firstHeading = target => visibleHeader(target).rows[0].cells[0];
          const heading = () => firstHeading(table);
          const lastRow = () => table.rows[table.rows.length - 1];
          try {
            scrollToTable(table);
            await frame();
            result.pinned = rect(heading()).top - rect(bar).bottom;
            result.heads = table.querySelectorAll('thead').length;
            const initialLeft = rect(heading()).left;
            container.scrollLeft = 120;
            await frame();
            const mirror = visibleHeader(table).closest('[aria-hidden="true"]');
            result.mirrorHidden = mirror !== null;
            result.mirrorTabIndex = mirror?.tabIndex;
            const cell = table.tBodies[0].rows[0].cells[0];
            result.leftShift = initialLeft - rect(heading()).left;
            result.alignment = rect(heading()).left - rect(cell).left;
            const head = rect(heading());
            result.headerOnTop = heading().contains(document.elementFromPoint(rect(container).left + 20, head.top + head.height / 2));

            container.addEventListener('scroll', () => { container.scrollLeft = 220; }, { once: true });
            container.scrollLeft = 100;
            await frame();
            await frame();
            result.newerScroll = [container.scrollLeft, mirror?.scrollLeft];
            container.scrollLeft = 120;
            await frame();

            heading().querySelector('.datatable-sorter').click();
            await frame();
            result.sorted = table.tBodies[0].rows[0].cells[0].textContent;
            result.afterSort = rect(heading()).top - rect(bar).bottom;

            const pane = document.querySelector('#pane');
            document.querySelector('#preceding').style.height = '70px';
            await frame();
            result.afterLayoutShift = rect(heading()).top - rect(bar).bottom;

            table.style.setProperty('--datatable-sticky-offset', 'calc(var(--navbar-offset) + 2rem + 12px)');
            await frame();
            result.afterOffsetChange = rect(heading()).top - rect(bar).bottom;
            table.style.removeProperty('--datatable-sticky-offset');

            pane.hidden = true;
            await frame();
            pane.hidden = false;
            await frame();
            result.afterShow = rect(heading()).top - rect(bar).bottom;

            table.tHead.hidden = true;
            await frame();
            result.hiddenHeaderClearsMirror = !table.closest('.datatable-sticky-frame');
            table.tHead.hidden = false;
            await frame();

            document.documentElement.style.fontSize = '20px';
            dispatchEvent(new Event('resize'));
            await frame();
            result.afterResize = rect(heading()).top - rect(bar).bottom;

            scrollTo({ top: scrollY + rect(lastRow()).bottom - rect(bar).bottom - rect(heading()).height / 2, behavior: 'instant' });
            await frame();
            result.atEnd = rect(heading()).bottom - rect(lastRow()).bottom;
            result.captionOverlap = rect(heading()).bottom - rect(table.caption).top;

            const search = table.closest('.datatable-wrapper').querySelector('input[type="search"]');
            search.value = '30';
            search.dispatchEvent(new Event('input', { bubbles: true }));
            await frame();
            result.filtered = table.tBodies[0].rows.length;
            result.afterFilter = rect(heading()).bottom - rect(lastRow()).bottom;

            const ordinary = document.querySelector('#default');
            scrollToTable(ordinary);
            await frame();
            result.ordinary = rect(firstHeading(ordinary)).top;

            const api = window.hinodeDatatables;
            const manual = document.querySelector('#manual');
            const dt = new window.simpleDatatables.DataTable(manual, api.options(manual));
            const startFrame = window.requestAnimationFrame;
            window.requestAnimationFrame = () => 0;
            api.attach(manual, dt);
            result.mirrorBeforeFrame = !!manual.closest('.datatable-sticky-frame');
            window.requestAnimationFrame = startFrame;
            dt.destroy();
            result.restored = document.querySelector('#manual').closest('.table-responsive') !== null;
            dt.init();
            api.attach(dt.dom, dt);
            api.attach(dt.dom, dt);
            scrollToTable(dt.dom);
            await frame();

            const fitting = document.querySelector('#fitting');
            const liveSorter = fitting.tHead.querySelector('.datatable-sorter');
            liveSorter.focus({ preventScroll: true });
            fitting.closest('.wide').style.width = '390px';
            await frame();
            result.narrowingKeepsFocus = document.activeElement === liveSorter && !!fitting.closest('.datatable-sticky-frame');
            fitting.closest('.wide').style.width = '';
            await frame();
            result.wideningKeepsFocus = document.activeElement === liveSorter && !fitting.closest('.datatable-sticky-frame');
            liveSorter.blur();
            result.reattached = rect(firstHeading(dt.dom)).top - 40;
            result.topCaption = rect(dt.dom.caption).bottom <= rect(firstHeading(dt.dom)).top;

            const captioned = document.querySelector('#fitting-caption');
            const captionedLast = captioned.rows[captioned.rows.length - 1];
            scrollTo({ top: scrollY + rect(captionedLast).bottom - 40 - rect(firstHeading(captioned)).height / 2, behavior: 'instant' });
            await frame();
            result.fittingCaptionOverlap = rect(firstHeading(captioned)).bottom - rect(captioned.caption).top;

            scrollToTable(dt.dom);
            await frame();

            if (CSS.supports('animation-timeline', 'scroll(root block)') && CSS.supports('animation-range', '0px 10px')) {
              // Let any queued work finish, then leave the browser in charge of scrolling
              // while the module cannot request another frame.
              const nextFrame = requestAnimationFrame.bind(window);
              const browserFrames = () => new Promise(resolve => nextFrame(() => nextFrame(resolve)));
              window.requestAnimationFrame = () => 0;
              await browserFrames();
              for (const cell of visibleHeader(dt.dom).rows[0].cells) {
                cell.getAnimations().forEach(animation => animation.cancel());
              }
              scrollBy({ top: 100, behavior: 'instant' });
              await browserFrames();
              result.withoutScriptFrame = rect(firstHeading(dt.dom)).top - 40;
              window.requestAnimationFrame = nextFrame;
            }

            const box = fitting.parentElement;
            result.fits = box.scrollWidth <= box.clientWidth;
            const browserFrame = requestAnimationFrame.bind(window);
            const browserFrames = () => new Promise(resolve => browserFrame(() => browserFrame(resolve)));
            window.requestAnimationFrame = () => 0;
            await browserFrames();
            for (const cell of fitting.tHead.rows[0].cells) {
              cell.getAnimations().forEach(animation => animation.cancel());
            }
            scrollToTable(fitting);
            await browserFrames();
            result.fittingAfterAnimationStops = rect(firstHeading(fitting)).top - 40;
            window.requestAnimationFrame = browserFrame;
          } catch (error) {
            result.error = String(error);
          }
          const report = document.createElement('output');
          report.id = 'result';
          report.textContent = JSON.stringify(result);
          document.body.append(report);
        });
      </script></body></html>`)

    const result = await readBrowserResult({
      chrome, profile: join(dir, 'chrome'), url: pathToFileURL(fixture).href, width: 760, height: 760
    })
    assert.equal(result.error, undefined)
    const near = (value, expected, label) => assert.ok(Math.abs(value - expected) <= 1, `${label}: ${value}`)
    near(result.pinned, 0, 'header top relative to the sticky navigation')
    assert.equal(result.heads, 1, 'there must be one semantic table header')
    near(result.leftShift, 120, 'horizontal header movement')
    near(result.alignment, 0, 'header and body column alignment')
    assert.equal(result.headerOnTop, true, 'the pinned header receives pointer input')
    assert.deepEqual(result.newerScroll, [220, 220], 'an older mirrored scroll event cannot undo newer movement')
    assert.equal(result.sorted, 'Type 01')
    near(result.afterSort, 0, 'pin after sorting')
    near(result.afterLayoutShift, 0, 'pin when content above the table shifts')
    near(result.afterOffsetChange, 12, 'pin at the updated offset without scroll or resize')
    near(result.afterShow, 0, 'pin after changing tabs')
    assert.equal(result.hiddenHeaderClearsMirror, true, 'hiding the semantic header also removes its mirror')
    near(result.afterResize, 0, 'pin after resizing')
    near(result.atEnd, 0, 'header follows the end of the table')
    assert.ok(result.captionOverlap <= 1, 'the header releases before the bottom caption')
    assert.equal(result.filtered, 1)
    assert.ok(result.afterFilter <= 1, 'the header stays within the shortened table')
    assert.ok(result.ordinary < 0, 'the default header scrolls out of view')
    assert.equal(result.restored, true)
    assert.equal(result.mirrorBeforeFrame, true, 'initialization does not wait for a browser animation frame')
    near(result.reattached, 0, 'pin at the default navbar offset after reattaching')
    assert.equal(result.topCaption, true, 'a top caption precedes the sticky header')
    if (result.withoutScriptFrame !== undefined) near(result.withoutScriptFrame, 0, 'pin during scroll without a JavaScript frame')
    assert.equal(result.mirrorHidden, true, 'the visual header is hidden from assistive technology')
    assert.equal(result.mirrorTabIndex, -1, 'the visual scroll area cannot become an extra tab stop')
    assert.equal(result.narrowingKeepsFocus, true, 'the real sorter stays focused when a mirror is added')
    assert.equal(result.wideningKeepsFocus, true, 'the real sorter stays focused when a mirror is removed')
    assert.equal(result.fits, true, 'the fitting case has no horizontal overflow')
    near(result.fittingAfterAnimationStops, 0, 'pin a fitting table when browser animation stops')
    assert.ok(result.fittingCaptionOverlap <= 1, 'a fitting table releases before the bottom caption')
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
