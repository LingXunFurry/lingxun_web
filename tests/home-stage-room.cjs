const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.PREVIEW_URL||'http://127.0.0.1:8023';
(async()=>{
    const browser=await chromium.launch({headless:true,args:['--no-proxy-server'],...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
    try{
        const context=await browser.newContext({viewport:{width:1280,height:720},reducedMotion:'reduce'}),page=await context.newPage();
        await page.goto(base+'/',{waitUntil:'domcontentloaded',referer:base+'/friends/'});
        await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-site-content-pending')&&!document.querySelector('[data-public-pending]'));
        await page.evaluate(()=>document.fonts.ready);
        await page.mouse.move(50,350);await page.mouse.wheel(0,600);
        for(let index=0;index<5;index++)await page.mouse.wheel(0,600);
        await page.waitForTimeout(350);
        assert(await page.locator('#character-section').evaluate(item=>Math.abs(item.getBoundingClientRect().top-76)<3),'A wheel burst advances exactly one scene');
        await page.mouse.wheel(0,-600);await page.waitForTimeout(350);
        assert(await page.evaluate(()=>scrollY<3),'Up returns to the previous scene');

        const short=await browser.newPage({viewport:{width:1280,height:550},reducedMotion:'reduce'});
        await short.goto(base+'/',{waitUntil:'domcontentloaded',referer:base+'/friends/'});
        await short.locator('#page-cover').waitFor({state:'hidden'});
        const finalInner=short.locator('.final-section__inner');
        const point=await finalInner.evaluate(inner=>{
            const list=inner.querySelector('#schedule-list');
            for(let index=0;index<8;index++) list.append(list.firstElementChild.cloneNode(true));
            inner.closest('.final-section').scrollIntoView({block:'start',behavior:'instant'});
            const [schedule, contact]=[...inner.querySelectorAll('.final-section__column')].map(column=>column.getBoundingClientRect());
            return {middle:(schedule.right+contact.left)/2, card:(schedule.left+schedule.right)/2};
        });
        const start=await short.evaluate(()=>scrollY);
        await short.mouse.move(point.middle,275);
        await short.mouse.wheel(0,150);
        await short.waitForFunction(previous=>scrollY>previous+40,start);
        const afterMiddle=await short.evaluate(()=>scrollY);
        await short.mouse.move(point.card,275);
        await short.mouse.wheel(0,150);
        await short.waitForFunction(previous=>scrollY>previous+40,afterMiddle);
        const afterCard=await short.evaluate(()=>scrollY);
        await short.mouse.wheel(0,-120);
        await short.waitForFunction(previous=>scrollY<previous-40,afterCard);
        assert.equal(await finalInner.evaluate(inner=>inner.scrollTop),0,'Only the document scrolls');
        await short.close();

        const heights=()=>page.locator('.home-page > section:not(.egg-section)').evaluateAll(items=>items.map(item=>item.getBoundingClientRect().height));
        const before=await heights();
        await page.locator('#entry-trigger').click({clickCount:3});
        await page.waitForFunction(()=>document.getElementById('egg-dashboard').classList.contains('is-ready'));
        await page.waitForTimeout(200);assert.deepEqual(await heights(),before,'Opening the room never resizes earlier scenes');
        await page.evaluate(()=>document.getElementById('easter-egg-section').scrollIntoView({block:'start',behavior:'instant'}));
        const y=await page.evaluate(()=>scrollY);await page.mouse.move(50,350);await page.mouse.wheel(0,150);
        await page.waitForFunction(previous=>scrollY>previous,y);
        assert(await page.evaluate(previous=>scrollY-previous<300,y),'Room scrolling is native, not one-scene snapping');
        await page.locator('#close-egg-button').click();
        await page.waitForFunction(()=>document.getElementById('easter-egg-section').classList.contains('hidden'));
        assert.deepEqual(await heights(),before);assert.equal(await page.evaluate(()=>document.activeElement.id),'entry-trigger');
        await context.close();

        const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
        const phone=await mobile.newPage();
        await phone.goto(base+'/',{waitUntil:'domcontentloaded',referer:base+'/friends/'});
        await phone.locator('#page-cover').waitFor({state:'hidden'});
        await phone.locator('#schedule-title').evaluate(el=>window.scrollTo({top:scrollY+el.getBoundingClientRect().top-135,behavior:'instant'}));
        const beforeSwipe=await phone.evaluate(()=>scrollY);
        const touch=await mobile.newCDPSession(phone);
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:195,y:520}]});
        for (const y of [480,420,350,280]) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:195,y}]});
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await phone.waitForFunction(previous=>scrollY>previous+40,beforeSwipe);
        await mobile.close();
        console.log('PASS desktop stage controls and scrolling from the middle, touch scrolling, and free room scroll/return.');
    }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
