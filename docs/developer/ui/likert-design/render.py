#!/usr/bin/env python3
"""Render and verify standalone design fixtures and actual existing respondent component.
Python Playwright + Chromium (CHROMIUM may override). No network or submission.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont
import json, os, argparse

base = Path(__file__).resolve().parent
fixture = json.loads((base/'fixture.json').read_text())
parser=argparse.ArgumentParser();parser.add_argument('--baseline', type=Path);args=parser.parse_args()
imgs=base/'images'; imgs.mkdir(exist_ok=True)
report={'prototype': [], 'text_resize': [], 'validation': [], 'restored': [], 'baseline': []}
geometry_js='''() => ({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,headingClip:[...document.querySelectorAll('.group-title,.group-description,.question-title,.question-description,.nav-hint')].some(e=>e.scrollWidth>e.clientWidth+1),layout:[...document.querySelectorAll('.choices')].map(group=>{const vertical=group.dataset.vertical==='true';const points=[...group.querySelectorAll('.indicator')].map(e=>{let r=e.getBoundingClientRect();return vertical?(r.y+r.height/2):(r.x+r.width/2)});const gaps=points.slice(1).map((p,i)=>p-points[i]);return {questionId:group.closest('.question').dataset.questionId,vertical,count:group.querySelectorAll('input[type=radio]').length,values:[...group.querySelectorAll('input[type=radio]')].map(x=>x.value),minTarget:Math.min(...[...group.querySelectorAll('.option')].map(e=>Math.min(e.getBoundingClientRect().width,e.getBoundingClientRect().height))),clip:[...group.querySelectorAll('.value,.anchor')].some(e=>e.scrollWidth>e.clientWidth+1),centers:points,centerGaps:gaps,spacingDeviation:gaps.length?Math.max(...gaps)-Math.min(...gaps):0,required:group.getAttribute('aria-required'),labelId:group.getAttribute('aria-labelledby'),descriptionIds:group.getAttribute('aria-describedby')}})})'''

def verify_layout(page,width,variant,label,mode):
    data=page.evaluate(geometry_js)
    assert data['scrollWidth'] <= width, (variant,label,mode,data)
    assert not data['headingClip'], (variant,label,mode,'heading overflow')
    for row in data['layout']:
        assert row['minTarget'] >= 43.5, (variant,label,mode,row)
        assert not row['clip'], (variant,label,mode,row)
        assert row['spacingDeviation'] <= 0.25, (variant,label,mode,'unequal center spacing',row)
        assert row['required']=='true' and row['labelId'], (variant,label,mode,'required/accessibility',row)
    repeats=[row for row in data['layout'] if row['questionId'] in ('q2','q7')]
    if len(repeats)==2 and repeats[0]['values']==repeats[1]['values']:
        assert repeats[0]['vertical']==repeats[1]['vertical'], ('repeated scale orientation',repeats)
    return data

def visit(page,variant,query=''):
    page.goto((base/'prototype.html').as_uri()+f'?variant={variant}'+query)
    page.wait_for_timeout(100)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1280,'height':900},device_scale_factor=1)
    remote=[];page.route('http://**/*',lambda route:(remote.append(route.request.url),route.abort()));page.route('https://**/*',lambda route:(remote.append(route.request.url),route.abort()))
    pageerrors=[];page.on('pageerror',lambda error:pageerrors.append(str(error)))
    for variant in 'abc':
        for width,height,label in [(1280,900,'desktop'),(768,1024,'tablet'),(390,844,'phone'),(320,720,'small-phone')]:
            page.set_viewport_size({'width':width,'height':height})
            for mode in ('','&stress=1'):
                visit(page,variant,mode)
                assert page.locator('.question').count() == (7 if mode else 3)
                data=verify_layout(page,width,variant,label,mode)
                assert page.locator('input:checked').count()==0
                assert page.get_by_role('button',name='Next').is_disabled()
                assert page.locator('#next-hint').inner_text()
                if not mode:
                    assert [row['values'] for row in data['layout']] == [q['scale'] for q in fixture['questions']]
                    assert page.get_by_role('radiogroup').count()==3
                    assert page.get_by_role('radiogroup',name=fixture['questions'][0]['question']).count()==1
                    assert page.get_by_role('radiogroup',name=fixture['questions'][2]['question']).get_attribute('aria-describedby')=='q3-desc'
                    assert page.get_by_role('button',name='Next').get_attribute('aria-describedby')=='next-hint'
                    if label in ('desktop','phone'):
                        page.screenshot(path=str(imgs/f'{variant}-{label}.png'),full_page=True)
                        if label=='phone':page.screenshot(path=str(imgs/f'{variant}-phone-viewport.png'),full_page=False)
                    # Native keyboard selects exactly the authored value; Tab advances to the next group.
                    first=page.locator('input[name=q1]').first; first.focus();page.keyboard.press('Space');assert first.is_checked()
                    page.keyboard.press('ArrowRight');q1second=page.locator('input[name=q1]').nth(1);assert q1second.is_checked();assert q1second.locator('..').evaluate("e=>getComputedStyle(e).outlineStyle")== 'solid'
                    page.keyboard.press('Tab');assert page.evaluate("document.activeElement.name")=='q2'
                    second=page.locator('input[name=q2]').nth(3);second.locator('..').click();assert second.is_checked()
                    last=page.locator('input[name=q3]').last;last.locator('..').click();assert last.is_checked()
                    assert page.get_by_role('button',name='Next').is_enabled()
                    q1second.focus();assert page.evaluate("document.activeElement.name")=='q1'
                    resized_width=320 if width!=320 else 1280
                    page.set_viewport_size({'width':resized_width,'height':height});page.wait_for_timeout(100)
                    assert last.is_checked() and second.is_checked() and q1second.is_checked()
                    assert page.evaluate("document.activeElement.name === 'q1' && document.activeElement.value === '2'")
                    assert page.locator('input[name=q1][value="2"]').evaluate("e=>e.matches(':focus')")
                    page.set_viewport_size({'width':width,'height':height})
                report['prototype'].append({'variant':variant,'viewport':label,'fixture':'stress' if mode else 'normal','results':data})
        # Separate restored-answer scenario, with known valid strings and one absence.
        for width,height,label in [(1280,900,'desktop'),(390,844,'phone')]:
            page.set_viewport_size({'width':width,'height':height});visit(page,variant,'&restore=1')
            assert page.locator('input:checked').count()==2
            assert page.locator('input[name=q1][value="4"]').is_checked()
            assert page.locator('input[name=q2][value="Somewhat satisfied"]').is_checked()
            assert page.locator('input[name=q3]:checked').count()==0
            assert page.get_by_role('button',name='Next').is_disabled()
            if variant=='a':page.screenshot(path=str(imgs/f'a-restored-{label}.png'),full_page=True)
            report['restored'].append({'variant':variant,'viewport':label,'restored':2,'unanswered':1,'nextEnabled':False})
        # 200% actual text-size stretch, including a long uninterrupted heading and wrapped CJK midpoint.
        page.set_viewport_size({'width':320,'height':720})
        for mode in ('&longHeading=1','&stress=1&longHeading=1'):
            visit(page,variant,mode)
            page.evaluate('''() => {let els=[...document.querySelectorAll('*')];let sizes=els.map(e=>parseFloat(getComputedStyle(e).fontSize));els.forEach((e,i)=>{if(Number.isFinite(sizes[i]))e.style.fontSize=(sizes[i]*2)+'px'});window.dispatchEvent(new Event('resize'))}''')
            page.wait_for_timeout(150)
            data=verify_layout(page,320,variant,'small-phone','200%'+mode)
            assert page.locator('input:checked').count()==0
            report['text_resize'].append({'variant':variant,'viewport':'320px','textScale':2,'fixture':'stress' if 'stress' in mode else 'normal','results':data})
        # Invalid separately authored choice states. Do not silently change the task or choose a value.
        for invalid_case,expected in [('empty',['','0','1']),('whitespace',[' ','0','1']),('duplicate',['0','1','1']),('emptyScale',[]),('stale',['0','1','2']),('zero',['0','1','2'])]:
            visit(page,variant,f'&restore=1&invalid={invalid_case}')
            first=page.locator('.question[data-question-id=q1]');actual=first.locator('input').evaluate_all('els=>els.map(e=>e.value)');assert actual==expected
            malformed=invalid_case in ('empty','whitespace','duplicate','emptyScale')
            if malformed:
                assert first.locator('.choices').get_attribute('aria-invalid')=='true'
                assert first.locator('input:checked').count()==0
                assert first.locator('.question-error').inner_text().startswith('The questionnaire owner must correct')
                assert first.locator('input:disabled').count()==len(expected)
                # All valid other answers can be completed, but unresolved invalid question still blocks Next.
                page.locator('input[name=q3]').last.locator('..').click()
                assert page.get_by_role('button',name='Next').is_disabled()
                assert 'needs correction' in page.locator('#next-hint').inner_text()
                outcome='blocked-and-reported'
            elif invalid_case=='stale':
                assert first.locator('input:checked').count()==0
                assert 'no longer available' in first.locator('.question-error').inner_text()
                page.locator('input[name=q3]').last.locator('..').click();assert page.get_by_role('button',name='Next').is_disabled()
                first.locator('input[value="0"]').locator('..').click();assert first.locator('input[value="0"]').is_checked()
                assert not first.locator('.question-error').inner_text()
                assert page.get_by_role('button',name='Next').is_enabled(); outcome='stale-cleared-zero-selected'
            else:
                assert first.locator('input[value="0"]').is_checked()
                assert not first.locator('.question-error').inner_text()
                page.locator('input[name=q3]').last.locator('..').click();assert page.get_by_role('button',name='Next').is_enabled();outcome='zero-restored-and-counted'
            report['validation'].append({'variant':variant,'case':invalid_case,'authoredValues':actual,'outcome':outcome})
    if args.baseline:
        for width,height,label in [(1280,900,'desktop'),(900,900,'narrow-desktop'),(390,844,'phone')]:
            page.set_viewport_size({'width':width,'height':height})
            page.goto(args.baseline.resolve().as_uri());page.wait_for_selector('.likert-question');page.wait_for_timeout(60)
            assert page.locator('.likert-question').count()==3
            assert page.locator('input[type=radio]').count()==17
            assert page.locator('input[type=radio]:checked').count()==0
            assert page.get_by_role('button',name='Next').is_disabled()
            data=page.evaluate('''() => ({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,radioHidden:[...document.querySelectorAll('.likert-scale')].every(e=>getComputedStyle(e).display==='none'),dropdownHidden:[...document.querySelectorAll('.likert-dropdown')].every(e=>getComputedStyle(e).display==='none'),clippedLabels:[...document.querySelectorAll('.likert-option__value')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>({label:e.innerText,available:e.clientWidth,full:e.scrollWidth})),groupRight:document.querySelector('.question-group').getBoundingClientRect().right,itemRight:document.querySelector('.question-item').getBoundingClientRect().right})''')
            if label in ('desktop','phone'):
                page.screenshot(path=str(imgs/f'baseline-{label}.png'),full_page=True)
                if label=='phone':page.screenshot(path=str(imgs/'baseline-phone-viewport.png'),full_page=False)
            if label=='narrow-desktop':assert data['clippedLabels'] and data['itemRight']>data['groupRight']
            for i,q in enumerate(fixture['questions']):
                group=page.locator('.likert-question').nth(i)
                if label=='phone':group.get_by_role('combobox').select_option(q['scale'][0])
                else:group.locator('.likert-option').first.click()
            assert page.get_by_role('button',name='Next').is_enabled()
            # Existing code also receives identical saved selections, separately from the primary images.
            page.goto(args.baseline.resolve().as_uri()+'?restore=1');page.wait_for_selector('.likert-question');page.wait_for_timeout(60)
            assert page.locator('input[type=radio]:checked').count()==2
            assert page.get_by_role('button',name='Next').is_disabled()
            report['baseline'].append({'viewport':label,'states':'unanswered then restored','results':data})
    browser.close()
assert not pageerrors,pageerrors
assert not remote,remote
report['checks']={'pageErrors':len(pageerrors),'httpRequests':len(remote),'prototypeCases':len(report['prototype']),'textResizeCases':len(report['text_resize']),'validationCases':len(report['validation']),'restoredCases':len(report['restored']),'baselineCases':len(report['baseline'])}
(base/'render-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
# Browser image contact sheets. Full pages are compared separately from 844px viewport crop.
fontpath='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';boldpath='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
labels={'baseline':'Current main','a':'A · Open scale','b':'B · Radio list','c':'C · Single surface'}
for mode,target_width in [('desktop',590),('phone',330),('phone-viewport',330)]:
    entries=[(k,Image.open(imgs/f'{k}-{mode}.png').convert('RGB')) for k in labels if (imgs/f'{k}-{mode}.png').exists()]
    if not entries:continue
    thumb=[]
    for k,im in entries:thumb.append((k,im.resize((target_width,round(im.height*target_width/im.width)),Image.Resampling.LANCZOS)))
    sep=24;top=83;total_width=len(thumb)*target_width+(len(thumb)+1)*sep;total_height=max(im.height for _,im in thumb)+top+sep
    board=Image.new('RGB',(total_width,total_height),'#e9edf2');draw=ImageDraw.Draw(board);font=ImageFont.truetype(boldpath,20);sub=ImageFont.truetype(fontpath,13)
    for i,(k,im) in enumerate(thumb):
        x=sep+i*(target_width+sep);draw.text((x,16),labels[k],font=font,fill='#1f2d4a');draw.text((x,43),'New survey · no responses selected',font=sub,fill='#526174');draw.text((x,61),f'{"Phone viewport crop" if mode=="phone-viewport" else mode.title()+" full page"} · scaled to fit',font=sub,fill='#526174');board.paste(im,(x,top));draw.rectangle((x-1,top-1,x+im.width,top+im.height),outline='#d0d7e0',width=1)
    board.save(imgs/f'comparison-{mode}.png',optimize=True)
print(json.dumps(report['checks']))
print('minimum label target:',min(row['minTarget'] for rec in report['prototype']+report['text_resize'] for row in rec['results']['layout']))
print('max center-gap deviation:',max(row['spacingDeviation'] for rec in report['prototype']+report['text_resize'] for row in rec['results']['layout']))
for row in report['baseline']:print(row)
