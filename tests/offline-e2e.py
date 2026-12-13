"""Developer E2E: generate real artifacts, open file://, forbid network, drive UI."""
import argparse
import asyncio
import json
import subprocess
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--skill-root', type=Path, default=Path(__file__).resolve().parents[1] / 'atlas')
ROOT = parser.parse_args().skill_root.resolve()

async def main():
    with tempfile.TemporaryDirectory(prefix='atlas-offline-') as tmp:
        output = Path(tmp) / 'atlas.html'
        graph = ROOT / 'examples/shopcore.graph.json'
        subprocess.run(['node', str(ROOT / 'scripts/build.cjs'), str(graph), '-o', str(output)], check=True)
        guarded = json.loads(graph.read_text())
        transition = next(r for r in guarded['relations'] if r['id'] == 'tr:created>paid:pay-ok')
        transition['attrs']['guard'] = 'false'
        guarded_graph = Path(tmp) / 'guarded.json'
        guarded_graph.write_text(json.dumps(guarded))
        guarded_html = Path(tmp) / 'guarded.html'
        subprocess.run(['node', str(ROOT / 'scripts/simulate.cjs'), str(guarded_graph), 'sm:order', '-o', str(guarded_html)], check=True)
        sim = Path(tmp) / 'order.html'
        subprocess.run(['node', str(ROOT / 'scripts/simulate.cjs'), str(graph), 'sm:order', '-o', str(sim)], check=True)
        screenshots = Path(tempfile.gettempdir()) / 'browser/atlas-open-source'
        screenshots.mkdir(parents=True, exist_ok=True)
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            context = await browser.new_context()
            requests, errors = [], []
            async def reject(route):
                requests.append(route.request.url)
                await route.abort()
            await context.route('http://**/*', reject)
            await context.route('https://**/*', reject)
            page = await context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto(output.as_uri(), wait_until='load')
            await page.locator('#map').wait_for()
            await page.screenshot(path=str(screenshots / 'desktop-home.png'))
            await page.locator('#search').fill('库存')
            await page.locator('#results a').first.click()
            await page.wait_for_function("location.hash.includes('/o/')")
            await page.wait_for_function("document.querySelector('h1').textContent.includes('inventory')")
            await page.screenshot(path=str(screenshots / 'dossier.png'))
            await page.locator('#tiers').click()
            assert await page.locator('#tiers-pop').is_visible()
            assert '测试' in await page.locator('#tiers-pop').inner_text()
            await page.locator('#tiers').click()
            await page.goto(output.as_uri() + '#/p/0/o/sm%3Aorder/behaviour', wait_until='load')
            await page.locator('[data-act]:not([disabled])').first.wait_for()
            # Counterexample and acceptance replay go through real navigation.
            await page.goto(output.as_uri() + '#/p/0/o/inv%3Aorder%3Acancel-frees-stock', wait_until='load')
            await page.locator('#sim-broken').wait_for()
            assert '库存' in await page.locator('#sim-broken').inner_text()
            await page.goto(output.as_uri() + '#/p/0/o/sm%3Aorder/behaviour', wait_until='load')
            await page.locator('details[data-tone="good"] > summary').click()
            await page.locator('[data-issue="sc:order:happy-path"] .issue-head').click()
            await page.locator('#sim-scenario').wait_for()
            assert '条件成立' in await page.locator('#sim-scenario').inner_text()
            await page.get_by_role('button', name='从头再来', exact=True).click()
            await page.locator('[data-act]:not([disabled])').first.wait_for()
            await page.locator('[data-act]:not([disabled])').first.click()
            assert await page.get_by_role('button', name='上一步', exact=True).is_enabled()
            await page.screenshot(path=str(screenshots / 'simulation.png'))
            await page.get_by_role('button', name='上一步', exact=True).click()
            await page.locator('[data-act]:not([disabled])').first.click()
            await page.get_by_role('button', name='从头再来', exact=True).click()
            assert await page.get_by_role('button', name='上一步', exact=True).is_disabled()
            # Exercise the real copy-denied fallback, not clipboard permissions on HTTPS.
            await page.locator('[data-act]:not([disabled])').first.click()
            await page.evaluate("navigator.clipboard.writeText = async () => {throw new Error('denied')}; document.execCommand = () => false")
            await page.get_by_role('button', name='存为验收场景', exact=True).click()
            await page.locator('#copy-fallback').wait_for(state='visible')
            data = json.loads(await page.get_by_role('textbox', name='待复制内容').input_value())
            assert data['machine'] == 'sm:order' and len(data['steps']) > 0
            await page.locator('#copy-fallback').get_by_role('button', name='关闭').click()
            await page.evaluate("window.atlasLoadGraph('{\"entities\":[null]}')")
            assert await page.locator('#os').is_visible()
            await page.evaluate('text => window.atlasLoadGraph(text)', graph.read_text())
            await page.wait_for_function("location.hash === '#/p/1'")
            await page.locator('#map').wait_for()
            # Fresh repository -> launcher -> read back through the offline UI.
            own = Path(tmp) / 'my project'; own.mkdir()
            (own / 'main.js').write_text('export const answer = 42;')
            (own / 'atlas.agent.json').write_text('{"meta":{"project":"my-e2e-repo"}}')
            own_out = Path(tmp) / 'own-output'
            subprocess.run(['node', str(ROOT / 'scripts/atlas.cjs'), str(own), '--out', str(own_out)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            await page.goto((own_out / 'atlas.html').as_uri(), wait_until='load')
            assert await page.locator('#project').input_value() == '0'
            assert await page.locator('#project option:checked').inner_text() == 'my-e2e-repo'
            await page.locator('#search').fill('main.js')
            await page.locator('#results a').first.click()
            await page.wait_for_function("location.hash.includes('/o/')")
            assert 'main.js' in await page.locator('#stage').inner_text()
            await page.goto(sim.as_uri(), wait_until='load')
            await page.locator('[data-act]:not([disabled])').first.click()
            assert await page.get_by_role('button', name='上一步', exact=True).is_enabled()
            await page.goto(guarded_html.as_uri(), wait_until='load')
            refused = page.locator('[data-act="tr:created>paid:pay-ok"]')
            assert await refused.is_disabled()
            assert '前提不满足' in await refused.inner_text()
            mobile = await browser.new_context(viewport={'width':390, 'height':844})
            await mobile.route('http://**/*', reject)
            await mobile.route('https://**/*', reject)
            phone = await mobile.new_page()
            phone.on('pageerror', lambda e: errors.append(str(e)))
            await phone.goto(output.as_uri(), wait_until='load')
            await phone.locator('[data-drawer="tree"]').click()
            assert await phone.locator('#os').get_attribute('data-drawer') == 'tree'
            await phone.wait_for_function("document.querySelector('nav.tree').getBoundingClientRect().left >= -1")
            await phone.screenshot(path=str(screenshots / 'mobile-tree.png'))
            await phone.keyboard.press('Escape')
            await phone.locator('#tiers').click()
            await phone.screenshot(path=str(screenshots / 'mobile-streams.png'))
            assert await phone.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert not errors, errors
            assert not requests, requests
            await browser.close()
            print('通过：离线首页、搜索档案、七条流、仿真前后退重置、场景复制回退、图谱导入、独立仿真、手机抽屉；0 外部请求 / 0 页面异常')
            print('截图：', screenshots)

asyncio.run(main())
