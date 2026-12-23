"""Isolated Playwright acceptance check. All employee identities and reports are synthetic."""
from pathlib import Path
from urllib.parse import urlparse
import sys,json,mimetypes,subprocess
fixture = json.loads(subprocess.check_output(
    ["node", "-e", "process.stdout.write(JSON.stringify(require('./portal/sample.cjs')(require('./portal/demo.cjs'))))"],
    cwd=Path(__file__).resolve().parent,
))
from playwright.sync_api import sync_playwright

base=Path(sys.argv[1])
web="https://octop.example.test"
api=web+"/xl-memory"
def synthetic_deck():
    pages=[]
    charts=[]
    kinds=['bar','bar','pie','doughnut','radar','bar','bar','bar','bar','bar','bar','doughnut','bar','bar']
    for n in range(1,23):
        chart=''
        if 5<=n<=18:
            typ=kinds[n-5]
            chart=f'<canvas width="850" height="400" id="plot{n}"></canvas>'
            line=",{label:'对照',type:'line',data:[10,5,2]}" if n==6 else ""
            charts.append("new Chart(document.getElementById('plot%d'), {type:'%s',data:{labels:[['甲','A'],'乙','丙'],datasets:[{label:'合成数据',data:[12,34,56],backgroundColor:BLUE}%s]},options:{plugins:{formatter:function(v){return v}}}});"%(n,typ,line))
        pages.append(f'<section class="slide" data-title="测试页 {n}"><h1>合成报告 · 第 {n} 页</h1>{chart}</section>')
    return ('<!doctype html><html><head><style>html,body{background:#e9edf2;overflow:hidden}.slide{display:none;flex-direction:column;width:1280px;height:720px;background:white;padding:50px;box-sizing:border-box}.slide.active{display:flex}#stage{position:fixed;inset:0;display:grid;place-items:center}</style>'
            '<script src="https://cdn.example.test/chart.js"></script></head><body><div id="stage">'+''.join(pages)+'</div>'
            '<script>document.body.innerHTML="脚本被执行";'+''.join(charts)+'</script></body></html>')

deck_mode=False
def route(rt):
    u=urlparse(rt.request.url)
    path=u.path
    if rt.request.url.startswith(api+"/v1/"):
        headers={"Access-Control-Allow-Origin":web}
        if not allowed:return rt.fulfill(status=403,json={},headers=headers)
        if path.endswith('/business'):
            return rt.fulfill(content_type='application/json',body=json.dumps(fixture),headers=headers)
        if path.endswith(('/business/report/demo001','/business/report/doc_demo')):
            return rt.fulfill(content_type="application/json",body=json.dumps({"date":"2026-11-30","limited":True,"html":synthetic_deck() if deck_mode else "<h1>测试画像</h1><script>document.body.innerHTML='脚本被执行'</script>"}),headers=headers)
        return rt.abort()
    if not rt.request.url.startswith(web+'/'):return rt.abort()
    if path.startswith("/api/"):
        return rt.fulfill(content_type="application/json",body=json.dumps({"/api/auth/me":{"role":"admin" if allowed else "user","id":7,"username":"demo","display_name":"演示用户","locale":"zh-CN","permissions":["knowledge_settings"],"sso_identities":[{"kind":"wecom"}] if allowed else []},"/api/setup/status":{"setup_required":False},"/api/knowledge-bases/capability":{"available":False,"enabled":False}}.get(path,[])))
    f=base/'theme'/'dist'/path.strip('/')
    if not f.is_file():f=base/'theme'/'dist'/'index.html'
    return rt.fulfill(path=f,content_type={'.js':'application/javascript','.css':'text/css'}.get(f.suffix,mimetypes.guess_type(f.name)[0] or 'application/octet-stream'))

with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome" if "--chrome" in sys.argv else None,args=["--no-proxy-server"])
    for allowed in [True,False]:
        p=b.new_page(viewport={'width':1440,'height':920},locale='zh-CN')
        p.set_default_timeout(12000)
        p.on("pageerror",lambda e:print("PAGE",str(e)[:130]))
        p.route_web_socket("**/*",lambda ws:None)
        p.add_init_script("if(window===window.top && 'serviceWorker' in navigator) navigator.serviceWorker.register=()=>Promise.reject(new Error('Offline fixture'))")
        p.route("**/*",route)
        p.add_init_script("if(window===window.top)sessionStorage.setItem('auth_token','demo-local-only')")
        p.goto(web+"/knowledge-bases?tab=business")
        root=p.locator('.xl-live')
        if not allowed:
            p.get_by_text("知识图谱",exact=True).first.wait_for()
            p.wait_for_timeout(1200)
            assert not p.get_by_text("企业知识图谱",exact=True).count()
            assert not root.count()
            assert not p.get_by_text('脱敏预览',exact=True).count()
            p.close()
            continue
        try:root.wait_for(timeout=15000)
        except Exception:
            if p.get_by_text('技术详情',exact=True).count(): p.get_by_text('技术详情',exact=True).first.click()
            print(p.url,p.locator('body').inner_text()[:560])
            raise
        assert p.get_by_text('企业知识图谱',exact=True).count()
        assert not p.get_by_text('脱敏预览',exact=True).count()
        if allowed:
            def tab(v):root.locator('.xm-nav').get_by_text(v,exact=True).click()
            root.locator('.xm-map').wait_for()
            tour=p.get_by_text("稍后再说",exact=True)
            if tour.is_visible():
                tour.click()
            focus=root.locator(".xf-cards strong")
            assert focus.all_inner_texts()==["1","1","0","1"],focus.all_inner_texts()
            root.locator(".xf-cards button").last.click()
            assert root.locator("button.xm-row").count()==1
            root.get_by_text("缺画像",exact=False).first.wait_for()
            tab("经营全景")
            root.locator(".xf-cards button").first.click()
            assert "67,890.12" in root.locator(".xf-amount").inner_text()
            root.get_by_text("全部渠道关系",exact=True).first.click()
            p.get_by_text("未匹配到明细",exact=True).last.click()
            assert root.locator(".xr-node").first.get_attribute("aria-pressed")=="true"
            assert "示例设备" in root.locator("button.xm-row").inner_text()
            tab("公海分配")
            root.get_by_text("展开关系图",exact=False).first.click()
            graph=p.locator(".xf-map")
            graph.locator(".xf-edge").filter(has_text="交货渠道").click()
            assert "67,890.12" in graph.locator(".xf-origin").inner_text()
            graph.screenshot(path=base/"relations.png",scale="css")
            graph.locator(".xf-leaf").filter(has_text="演示协作渠道").first.click()
            graph.locator(".xf-leaf").filter(has_text="小型PLC").first.click()
            assert "小型PLC" in graph.locator(".xf-root").inner_text()
            p.keyboard.press("Escape")
            graph.wait_for(state="hidden")
            cards=root.locator(".xm-status")
            check=root.locator(".xm-check")
            allocation_rows=root.locator("button.xm-row")
            assert cards.locator('[aria-pressed=true]').inner_text().startswith('转为已报备')
            assert allocation_rows.count()==4
            assert check.get_by_text('未匹配到明细 · 1',exact=True).count()==1
            assert check.get_by_text('匹配到多条明细 · 0',exact=True).count()==1
            check.get_by_text('未匹配到明细 · 1',exact=True).click()
            assert allocation_rows.count()==1 and '示例设备' in allocation_rows.inner_text()
            cards.get_by_text('全部分配',exact=False).click()
            assert allocation_rows.count()==7
            check.get_by_text('匹配到多条明细 · 1',exact=True).click()
            assert allocation_rows.count()==1 and '匹配到多条明细（2 条）' in allocation_rows.inner_text()
            root.get_by_text('恢复默认',exact=True).click()
            assert allocation_rows.count()==4
            root.screenshot(path=base/'allocation-default.png',scale='css')
            tab("线索核查")
            path=root.locator('.xr-node strong')
            assert path.all_inner_texts()==['4','2','2','1'],path.all_inner_texts()
            root.get_by_label('切换对比日').click()
            assert path.all_inner_texts()==['3','1','1','1']
            root.get_by_label('切换对比日').click()
            root.locator('.xr-node').last.click()
            root.screenshot(path=base/'evidence.png',scale='css')
            root.locator('.xr-branches button').last.click()
            root.get_by_role('heading',name='演示协作渠道').wait_for()
            root.get_by_text("返回线索核查",exact=False).click()
            root.get_by_text("刷新",exact=True).click()
            root.locator('.xr-node[aria-pressed=true]').get_by_text('窗口交货 ≥ 6 万',exact=True).wait_for()
            root.get_by_text('查看分配名单与四期来源行号',exact=False).click()
            root.locator('.xe-evidence summary').first.click()
            root.get_by_text("11/10 Sheet",exact=False).wait_for()
            root.get_by_text("返回线索核查",exact=False).click()
            if '--restore' in sys.argv:
                assert root.locator('.xr-node').last.get_attribute('aria-pressed')=='true'
            root.get_by_text('按产品找线索',exact=True).click()
            assert path.all_inner_texts()==['2','1','1','0']
            root.locator('.xr-node').nth(2).click()
            root.screenshot(path=base/'leads.png',scale='css')
            tab('产品反查')
            root.get_by_text('产品关联渠道',exact=False).wait_for()
            tab('销售团队')
            root.get_by_text('演示装配线',exact=True).wait_for()
            tab('区域市场')
            root.get_by_text('年度总发货',exact=False).wait_for()
            tab('经营全景')
            root.screenshot(path=base/'business.png',scale='css')
            assert root.locator('.xm-map button').count()==7
            root.locator('.xm-map button').filter(has_text='渠道分析').click()
            root.get_by_text('查看渠道分析要点',exact=True).click()
            root.get_by_text('团队投入',exact=True).wait_for()
            root.screenshot(path=base/'market-channel.png',scale='css')
            root.get_by_text('分配客户',exact=False).first.click()
            root.locator('.xm-row span').first.wait_for()
            root.screenshot(path=base/'market-pool.png',scale='css')
            assert root.locator('.xe-timeline b').all_inner_texts()==['未报备']*3+['已报备']
            root.get_by_text('查看同战区同名客户候选',exact=False).click()
            root.get_by_text('核对同战区同名分配记录',exact=False).click()
            root.locator('.xm-row span').first.wait_for()
            tab('客户关系')
            root.locator('.xe-ranking').get_by_text('演示客户',exact=True).wait_for()
            root.locator('[data-dim=owner]').click()
            root.locator('.xe-ranking button').filter(has_text='演示负责人').first.click()
            root.locator('.xe-ranking button').filter(has_text='演示客户').first.click()
            root.get_by_text('查看原始画像报告',exact=True).click()
            p.frame_locator('iframe[title=客户画像原文]').get_by_text('测试画像').wait_for()
            assert p.locator('iframe[title=客户画像原文]').get_attribute('sandbox')==''
            p.locator('button.octop-modal-close').click()
            p.locator('iframe[title=客户画像原文]').wait_for(state='hidden')
            for label in ['渠道分析','公海分配','报备与成交','区域市场','销售团队','渠道运营']:
                tab(label)
                root.locator('button.xm-doc').first.click()
                frame=p.locator('iframe[title=业务报告原文]')
                frame.wait_for()
                assert frame.get_attribute('sandbox')==''
                p.frame_locator('iframe[title=业务报告原文]').get_by_text('测试画像').wait_for()
                p.locator('button.octop-modal-close').click()
                frame.wait_for(state='hidden')
            deck_mode=True
            tab('渠道分析')
            root.locator('button.xm-doc').first.click()
            deck=p.locator('.xl-deck')
            frame=p.frame_locator('iframe[title=业务报告原文]')
            frame.get_by_text('合成报告 · 第 1 页',exact=True).wait_for()
            assert p.locator('iframe[title=业务报告原文]').get_attribute('sandbox')==''
            assert frame.locator("script").count()==0
            for n in range(2,23):
                deck.get_by_label('下一页',exact=True).click()
                frame.get_by_text(f'合成报告 · 第 {n} 页',exact=True).wait_for()
                if 5<=n<=18:
                    frame.locator("img").wait_for()
                    assert frame.locator("img").evaluate("el=>el.complete && el.naturalWidth>100")
                if n==6:
                    deck.screenshot(path=base/'deck.png',scale='css')
                    deck.get_by_text("图表数据",exact=True).click()
                    assert deck.locator("tbody tr").count()==3 and '56' in deck.locator('tbody').inner_text()
                    deck.get_by_text("返回报告",exact=True).click()
            assert deck.get_by_label('下一页',exact=True).is_disabled()
            deck.get_by_label("上一页",exact=True).click()
            frame.get_by_text('合成报告 · 第 21 页',exact=True).wait_for()
            deck.get_by_text("原始尺寸",exact=True).click()
            deck.get_by_text("适应窗口",exact=True).click()
            p.locator('button.octop-modal-close').click()
            deck.wait_for(state='hidden')
            print('PASS: 22-slide preview, 14 static charts, data table, navigation, sandbox')
            p.set_viewport_size({"width":390,"height":844})
            for label in ['经营全景','渠道分析','公海分配','销售团队','产品反查','线索核查']:
                tab(label)
                assert root.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1'),label
        p.close()
    b.close()
print('PASS: roles, customer, owner, channel, script isolation, original report, non-admin')
