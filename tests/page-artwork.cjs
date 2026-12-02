const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.PREVIEW_URL || 'http://127.0.0.1:8023';
const ready = async page => {
    await page.locator('#page-cover').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-site-content-pending'));
};
const color = (locator, property) => locator.evaluate((el, property) => getComputedStyle(el)[property], property);
const transparent = 'rgba(0, 0, 0, 0)';
const scenes = [
    ['/gallery/', 'gallery', 'gallery-wall.webp'],
    ['/posts/', 'posts', 'notice-board.webp'],
    ['/friends/', 'friends', 'letter-shelf.webp'],
];

(async () => {
    const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
    let cases = 0;
    try {
        const posts = await (await fetch(base + '/api/public/posts')).json();
        assert(posts.length > 0);
        const routes = [...scenes, ['/post/?slug=' + encodeURIComponent(posts[0].slug), 'article', 'reading-desk.webp']];
        for (const width of [1440, 768, 390, 360, 320]) for (const theme of ['light', 'dark']) {
            const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' });
            const page = await context.newPage(), errors = [];
            page.on('pageerror', error => errors.push(error.message));
            for (const [route, name, illustration] of routes) {
                await page.goto(base + route, { referer: base + '/', waitUntil: 'domcontentloaded' });
                await ready(page);
                const main = page.locator('.pixel-interior');
                assert.equal(await main.locator('.interior-scene, [data-site-artwork$=".side_left"], [data-site-artwork$=".side_right"]').count(), 0);
                assert.equal(await color(main, 'backgroundImage'), 'none');
                const titleCard = main.locator(name === 'article' ? '.dynamic-post-page__header' : ':scope > header');
                assert.equal(await color(titleCard, 'borderTopWidth'), '2px');
                assert.notEqual(await color(titleCard, 'backgroundColor'), transparent);
                assert.equal(await color(titleCard, 'backgroundImage'), 'none');
                const art = titleCard.locator('.interior-title-card__art');
                await art.waitFor({ state: 'visible' });
                assert((await color(art, 'backgroundImage')).includes(illustration));
                const [copyBox, artBox] = await titleCard.evaluate(element => [
                    element.querySelector('.interior-title-card__copy').getBoundingClientRect().toJSON(),
                    element.querySelector('.interior-title-card__art').getBoundingClientRect().toJSON(),
                ]);
                assert(artBox.width > 0 && artBox.height > 0);
                if (width >= 740) assert(copyBox.right <= artBox.left + 1);
                else assert(copyBox.bottom <= artBox.top + 1);
                assert((await page.request.get(base + '/images/pixel-tavern/' + illustration)).ok());
                if (route === '/gallery/') {
                    const counter = page.locator('.gallery-page__filters > .gallery-page__count');
                    assert.equal(await color(counter, 'backgroundColor'), transparent);
                    const [categoryBox, characterBox, countBox] = await counter.evaluate(element => [
                        element.parentElement.querySelector('.gallery-filter-list').getBoundingClientRect().toJSON(),
                        element.parentElement.querySelector('#gallery-character-filters').getBoundingClientRect().toJSON(),
                        element.getBoundingClientRect().toJSON(),
                    ]);
                    assert(characterBox.height > 0);
                    if (width < 900) {
                        assert(categoryBox.bottom <= characterBox.top + 1, 'Category filters precede the character filters');
                        assert(characterBox.bottom <= countBox.top + 1, 'The mobile count appears after both filter groups');
                    } else {
                        assert(countBox.y < characterBox.y);
                        assert(countBox.x > categoryBox.x);
                    }
                    const galleryCount = async () => Number(await page.locator('#gallery-count').textContent());
                    const photos = page.locator('[data-gallery-item]');
                    assert.equal(await color(page.locator('#gallery-grid'), 'columnCount'), width >= 1280 ? '4' : width >= 980 ? '3' : '2');
                    const total = await galleryCount();
                    assert(total > 0);
                    const category = page.locator('.gallery-filter-list [data-filter]').nth(1);
                    await category.click();
                    assert(await galleryCount() < total);
                    assert.equal(await galleryCount(), await photos.count());
                    await page.locator('.gallery-filter-list [data-filter]').first().click();
                    assert.equal(await galleryCount(), total);
                    await page.keyboard.press('Tab');
                    const photo = page.locator('.gallery-card__button').first();
                    await photo.focus();
                    const prompt = photo.locator('.gallery-card__open');
                    await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await prompt.elementHandle());
                    assert.equal(await color(prompt, 'backgroundColor'), theme === 'light' ? 'rgb(255, 253, 248)' : 'rgb(18, 24, 32)');
                    assert.equal(await color(prompt, 'color'), theme === 'light' ? 'rgb(11, 13, 16)' : 'rgb(241, 240, 235)');
                    await photo.blur();
                    if (width >= 768) {
                        await photo.hover();
                        await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await prompt.elementHandle());
                        if (process.env.PIXEL_SCREENSHOTS && width === 1440 && theme === 'light') {
                            await photo.screenshot({ path: path.join(process.env.PIXEL_SCREENSHOTS, 'v7-gallery-photo-hover-light.png') });
                        }
                        await page.mouse.move(0, 0);
                    }
                    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
                } else if (route === '/posts/') {
                    const card = page.locator('.post-card').first();
                    const [cover, body] = await Promise.all([card.locator('.post-card__cover').boundingBox(), card.locator('.post-card__body').boundingBox()]);
                    assert(cover.y + cover.height <= body.y);
                    assert.equal((await color(page.locator('.post-list'), 'gridTemplateColumns')).split(' ').length, width >= 980 ? 3 : 2);
                    const full = card.locator('.post-card__summary-full');
                    const mobile = card.locator('.post-card__summary-mobile');
                    assert.equal(await full.isVisible(), width > 680);
                    assert.equal(await mobile.isVisible(), width <= 680);
                    const summary = await full.textContent();
                    const units = Array.from(new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(summary), item => item.segment);
                    assert.equal(await mobile.textContent(), units.length > 30 ? units.slice(0, 30).join('').trimEnd() + '…' : summary);
                } else if (route === '/friends/') {
                    const card = page.locator('.friend-card').first();
                    const [top, details] = await Promise.all([card.locator('.friend-card__head').boundingBox(), card.locator('.friend-card__details').boundingBox()]);
                    assert(top.y + top.height <= details.y);
                    assert.equal((await color(page.locator('.friends-grid'), 'gridTemplateColumns')).split(' ').length, width > 980 ? 3 : 2);
                } else {
                    const article = page.locator('#dynamic-post');
                    await article.waitFor({ state: 'visible' });
                    const reading = article.locator('.dynamic-post-page__reading');
                    assert.notEqual(await color(reading, 'backgroundColor'), transparent);
                    const [titleBox, readingBox] = await Promise.all([titleCard.boundingBox(), reading.boundingBox()]);
                    assert(titleBox.y + titleBox.height < readingBox.y);
                }
                assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
                if (process.env.PIXEL_SCREENSHOTS && [1440, 390].includes(width)) {
                    const filename = path.join(process.env.PIXEL_SCREENSHOTS, `v10-${width}-${theme}-${name}.png`);
                    await page.screenshot({ path: filename });
                    if (width === 390 && name !== 'article' && theme === 'light') {
                        const gridSelector = name === 'gallery' ? '.gallery-grid' : name === 'posts' ? '.post-list' : '.friends-grid';
                        await page.locator(gridSelector).evaluate(element => window.scrollTo({ top: scrollY + element.getBoundingClientRect().top - 145, behavior: 'instant' }));
                        await page.locator(gridSelector + '.is-visible').waitFor();
                        await page.screenshot({ path: filename.replace('.png', '-grid.png') });
                    }
                }
                cases++;
            }
            await page.goto(base + '/', { referer: base + '/posts/', waitUntil: 'domcontentloaded' });
            await ready(page);
            if (theme === 'light') {
                for (const selector of ['.home-feed-section__footer .button', '.story-book__actions .button', '.home-gallery-section .button', '.final-section__friends']) {
                    const button = page.locator(selector);
                    await button.scrollIntoViewIfNeeded();
                    assert.equal(await color(button, 'backgroundColor'), 'rgb(255, 253, 249)');
                    assert.equal(await color(button, 'opacity'), '1');
                }
                if (process.env.PIXEL_SCREENSHOTS && width === 390) {
                    await page.locator('.home-feed-section__footer').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
                    await page.screenshot({ path: path.join(process.env.PIXEL_SCREENSHOTS, 'v7-home-notes-light.png') });
                }
            }
            const trigger = page.locator('#entry-trigger');
            const hint = page.locator('#footer-hud-feedback');
            await trigger.scrollIntoViewIfNeeded();
            assert.equal(await color(trigger, 'backgroundColor'), transparent);
            assert.equal(await color(trigger, 'boxShadow'), 'none');
            assert.equal(await color(hint, 'opacity'), '0');
            await trigger.click();
            await hint.evaluate(el => { if (!el.classList.contains('is-visible')) throw new Error('Knock hint did not appear'); });
            assert.equal(await color(hint, 'backgroundColor'), theme === 'light' ? 'rgb(255, 253, 249)' : 'rgb(27, 35, 46)');
            const [hintBox, triggerBox] = await Promise.all([hint.boundingBox(), trigger.boundingBox()]);
            assert(hintBox.y + hintBox.height < triggerBox.y);
            if (process.env.PIXEL_SCREENSHOTS && width === 390 && theme === 'light') {
                await page.screenshot({ path: path.join(process.env.PIXEL_SCREENSHOTS, 'v7-home-door-light.png') });
            }
            await trigger.click({ clickCount: 2 });
            assert.equal(await page.locator('#easter-egg-section').getAttribute('aria-hidden'), 'false');
            assert.deepEqual(errors, []);
            await context.close();
            cases++;
        }
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
        let titleReplacement = '/images/pixel-tavern/letter-shelf.webp';
        await page.route('**/api/public/site-content', async route => {
            const response = await route.fetch();
            const entries = await response.json();
            const title = entries.find(item => item.key === 'gallery.scene_art');
            assert(title, 'The title artwork should be editable in the local API');
            title.value = titleReplacement;
            await route.fulfill({ response, json: entries });
        });
        await page.goto(base + '/gallery/');
        await ready(page);
        assert((await color(page.locator('.interior-title-card__art'), 'backgroundImage')).includes(titleReplacement));
        titleReplacement = '';
        await page.reload();
        await ready(page);
        assert((await color(page.locator('.interior-title-card__art'), 'backgroundImage')).includes('gallery-wall.webp'));
        await page.goto(base + '/admin/');
        const login = page.locator('.login-shell');
        await login.waitFor({ state: 'visible' });
        assert.equal(await login.evaluate(element => getComputedStyle(element, '::before').backgroundImage), 'none');
        const missing = await page.goto(base + '/layout-check-missing/');
        assert.equal(missing.status(), 404);
        await page.locator('.lost-page').waitFor({ state: 'visible' });
        assert.equal(await page.locator('.interior-scene').count(), 0);
        await page.close();
        assert(!fs.existsSync(path.resolve(__dirname, '../public/vendor/game-icons/manifest.json')));
        console.log(`PASS ${cases} desktop and mobile cases across both themes: title illustrations, card grids, clear side margins, gallery filters, keyboard and hover labels, and restoring default artwork.`);
    } finally { await browser.close(); }
})().catch(error => { console.error(error);process.exitCode = 1; });
