"""Extract only reviewed columns from regular regional reports."""
import hashlib
import math
import re
from lxml import html


def amount(value):
    try:
        v = float(str(value).strip().replace(',', '').removesuffix('万'))
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def ref(o):
    return hashlib.sha256(o['Key'].encode() + b'\n' + o['ETag'].strip('"').encode()).hexdigest()[:40]


def channel_report(o, raw):
    tree = html.document_fromstring(raw.decode('utf-8-sig'), parser=html.HTMLParser(no_network=True))
    plain = re.sub(r'\s+', '', ''.join(tree.xpath('//body//text()[not(ancestor::script) and not(ancestor::style)]')))
    dates = set(re.findall(r'(?:截至|截止|数据更新至|数据日期|统计日期|数据统计至)[：:至]*(20\d\d-\d\d-\d\d)', plain))
    if len(dates) != 1:
        return
    tables = []
    for ti, table in enumerate(tree.xpath('//table'), 1):
        trs = table.xpath('.//tr')
        if not trs:
            continue
        titles = [re.sub(r'\s+', '', x.text_content()).replace('（','(').replace('）',')').lower() for x in trs[0].xpath('./th|./td')]
        if not any(t in titles for t in ('客户名称','产品线','客户一级行业','一级行业')):
            continue
        rows = []
        for n, tr in enumerate(trs[1:], 2):
            cells = tr.xpath('./th|./td')
            if len(cells) != len(titles):
                continue
            vals = []
            for title, cell in zip(titles, cells):
                if '一级行业' in title:
                    for badge in cell.xpath('.//span'):
                        if badge.text_content().strip() == '1+2':
                            badge.drop_tree()
                vals.append(cell.text_content().strip()[:160])
            rows.append((vals, f'表{ti} · {n}行'))
        tables.append((titles, rows))
    expected = [('客户一级行业','2026交货(万)'),('客户名称','2026交货(万)'),
                ('产品线','占比'),('产品线','占比'),('客户一级行业','拜访总次数'),('客户名称','纪要次数')]
    if len(tables)!=6 or not all(set(want)<=set(tab[0]) for tab,want in zip(tables,expected)):
        return
    result = dict(doc='doc_'+ref(o), date=dates.pop(), sales=[], visits=[], products=[], ranking=[], minutes=[])
    for (headers,rows),(name,value),group in zip(tables,expected,['sales','ranking','products','products','visits','minutes']):
        if group=='products':
            value=next((s for s in headers if s in ('2026至今','2026同期')),None)
            if not value:
                return
        for cells,loc in rows:
            label=cells[headers.index(name)]
            if not label or label in ('合计','总计','小计','未知','其他','其它','-','—','无','暂无','未分类') or re.search('暂无|无记录|无数据|无拜访|未填写|未发生|暂未',label):
                continue
            number=amount(cells[headers.index(value)])
            if number is not None:
                result[group].append(dict(name=label,value=number,ref=loc))
    return result


def structured(j, area, topic, source, projects, regional):
    if not isinstance(j,dict):
        return
    if topic=='销售团队分析' and isinstance(j.get('项目清单'),list):
        for i,r in enumerate(j['项目清单']):
            if not isinstance(r,dict) or not all(r.get(k) for k in ('项目','客户','阶段')):
                continue
            projects.append(dict(area=area,ref=f'{source} · 项目清单[{i}]',
                **{k:str(r.get(v) or '')[:140] for k,v in [('name','项目'),('customer','客户'),('stage','阶段'),
                     ('model','机型'),('industry','行业'),('created','创建'),('level','等级')]}))
    if topic!='区域市场分析' or not isinstance(j.get('rows'),list) or len(j['rows'])!=j.get('totalRows'):
        return
    rows=j['rows']
    if not rows or not all(isinstance(r,dict) and {'客户名称','系列','子系列','年度总发货','Q1','Q2','Q3','Q4'}<=r.keys() for r in rows):
        return
    customer=series=''
    for i,r in enumerate(rows):
        if r['客户名称'] is not None:
            customer=str(r['客户名称']).strip()
            series=''
        if r['系列'] is not None:
            series=str(r['系列']).strip()
        if not customer or not series or not r['子系列'] or re.search('合计|总计|小计',customer+series+str(r['子系列'])):
            continue
        regional.append(dict(area=area,customer=customer[:120],series=series[:80],model=str(r['子系列'])[:80],
            amounts=[str(r[k] or '—')[:28] for k in ('年度总发货','Q1','Q2','Q3','Q4')],
            ref=f'{source} · rows[{i}]',asof=str((j.get('_meta') or {}).get('fetched') or '')[:10]))
