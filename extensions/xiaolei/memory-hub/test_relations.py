"""Local in-memory source fixtures, no live credentials or external traffic."""
from pathlib import Path
import sys
import json
import io
import unittest
from unittest.mock import patch
from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).parent/'portal'))
import market
from relations import channel_report, structured


def workbook(title, rows):
    w=Workbook()
    sheet=w.active
    sheet.title=title
    for row in rows:
        sheet.append(row)
    buf=io.BytesIO()
    w.save(buf)
    return buf.getvalue()


class Storage:
    def __init__(self):
        self.files={}
        for n in range(20):
            office=f'代表处{n}'
            channel=f'分配渠道{n}'
            other=f'窗口渠道{n}'
            root=f'区域/东/公海池与成交分析/{office}/'
            dest=f'区域/东/公海池客户分配/{office}/'
            for name in (channel,other):
                self.files[f'区域/东/单渠道分析/{name}/a.json']=b'{}'
            self.files[dest+'20261112.csv']=f'客户名称,分配渠道\n客户{n},{channel}\n'.encode()
            self.files[dest+'20261112.xlsx']=workbook('分配名单',[
                ['客户名称','分配渠道','一级行业','二级行业','电控总容量(万/年)','客户级别'],
                [f'客户{n}',channel,'机床','数控',600,'A']])
            for day in ('20260930','20261031','20261110','20261130'):
                self.files[root+day+'.xlsx']=workbook('Sheet' if day=='20261110' else '公海客户清单',
                    [['客户名称','报备客户状态'],[f'客户{n}','未报备' if day=='20261110' else '已报备']])
            self.files[root+'summary.json']=json.dumps(dict(window='2026-06-01~2026-11-30',
                criteria={'单位':'元','有效成交':'窗口内交货>=6万'},
                dealers={other:{'customers':[{'name':f'客户{n}','amt':60000}]}})).encode()

    def get_paginator(self, *args):
        return self

    def paginate(self, **kw):
        yield {'Contents':[{'Key':k,'ETag':'"v"','Size':len(v)} for k,v in self.files.items()]}

    def get_object(self,Key,**kw):
        return {'Body':io.BytesIO(self.files[Key])}


class Cases(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture=Storage()

    def read(self):
        with patch.object(market,'storage',return_value=self.fixture),patch.object(market.time,'sleep'):
            return market.extract()

    def test_four_periods(self):
        b=self.read()
        self.assertEqual(len(b['allocations']),20)
        first=b['allocations'][0]
        self.assertEqual(first['states'],'1101')
        self.assertEqual(first['capacity'],600)
        self.assertEqual(len(first['references']),5)
        self.assertTrue(first['threshold'])
        self.assertEqual(first['windowAmount'],60000)
        self.assertEqual(b['period']['assigned'],'20261112')
        self.assertIn('customers[0]',first['windowRef'])

    def test_match_count(self):
        with patch.dict(self.fixture.files):
            files=[k for k in self.fixture.files if k.endswith('summary.json')]
            source=json.loads(self.fixture.files[files[0]])
            customers=next(iter(source['dealers'].values()))['customers']
            customers.append(dict(customers[0],amt=100))
            self.fixture.files[files[0]]=json.dumps(source).encode()
            empty=json.loads(self.fixture.files[files[1]])
            next(iter(empty['dealers'].values()))['customers']=[]
            self.fixture.files[files[1]]=json.dumps(empty).encode()
            rows=self.read()['allocations']
            self.assertEqual([r['windowMatchCount'] for r in rows[:3]], [2,0,1])
            for r in rows[:2]:
                self.assertIsNone(r['seen'])
                self.assertIsNone(r['windowRef'])
                self.assertIsNone(r['windowAmount'])
                self.assertFalse(r['threshold'])
            self.assertTrue(rows[2]['seen'])

    def test_missing_sheet(self):
        with patch.dict(self.fixture.files):
            del self.fixture.files[next(k for k in self.fixture.files if '20261110' in k)]
            with self.assertRaises(ValueError): self.read()

    def test_duplicate_csv(self):
        with patch.dict(self.fixture.files):
            k=next(k for k in self.fixture.files if k.endswith('.csv'))
            self.fixture.files[k]+=self.fixture.files[k].splitlines(keepends=True)[1]
            with self.assertRaises(ValueError): self.read()

    def test_html(self):
        def tab(titles,values):
            return '<table><tr><th>'+'</th><th>'.join(titles)+'</th></tr><tr><td>'+'</td><td>'.join(values)+'</td></tr></table>'
        prod=tab(['产品线','2026至今','占比'],['小型PLC','3','5%'])
        raw=('<body>数据截至2026-12-14<script>throw Error()</script>'+
            tab(['客户一级行业','2026交货（万）'],['机床<span>1+2</span>','18'])+
            tab(['客户名称','2026交货(万)'],['测试客户','3'])+prod+prod+
            tab(['客户一级行业','拜访总次数'],['机床','2'])+
            tab(['客户名称','纪要次数'],['测试客户','3'])+'</body>').encode()
        b=channel_report({'Key':'a','ETag':'"abc"'},raw)
        self.assertEqual(b['sales'][0]['name'],'机床')
        self.assertEqual(b['minutes'][0]['ref'],'表6 · 2行')
        self.assertEqual(b['products'][0]['value'],3)
        self.assertEqual(b['date'],'2026-12-14')
        self.assertNotIn('script',json.dumps(b))

    def test_projects_and_regions(self):
        a,b=[],[]
        structured({'项目清单':[{'客户':'甲','项目':'样机','阶段':'测试'}]},'东','销售团队分析','a',a,b)
        self.assertEqual(a[0]['stage'],'测试')
        row={'客户名称':'甲','系列':'伺服','子系列':'甲型','年度总发货':'2万','Q1':'2万','Q2':'0','Q3':'0','Q4':'0'}
        rows=[row,dict(row,客户名称=None,系列=None,子系列='乙型'),dict(row,客户名称='合计')]
        structured(dict(rows=rows,totalRows=3),'东','区域市场分析','a',a,b)
        self.assertEqual([x['customer'] for x in b],['甲','甲'])
