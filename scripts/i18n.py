# Injects i18n.json into index.html (const I18N=/*I18N*/{...};) and lists strings with no translation.
import json,re,sys,os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=json.load(open(os.path.join(root,'i18n.json'),encoding='utf-8'))
p=os.path.join(root,'web','index.html');s=open(p,encoding='utf-8').read()
d={l:{k:v[i] for k,v in src.items() if v[i]} for i,l in enumerate(['en','ckb','tr'])}
js=json.dumps(d,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
s,n=re.subn(r'const I18N=/\*I18N\*/.*?;\n',lambda m:'const I18N=/*I18N*/'+js+';\n',s,count=1,flags=re.S)
assert n==1
open(p,'w',encoding='utf-8').write(s)
used=set(re.findall(r"_t\('((?:[^'\\]|\\.)*)'",s))|set(re.findall(r'data-t>([^<]+)<',s))
miss=[u for u in used if re.search(r'[؀-ۿ]',u) and u not in src]
print('missing:',miss)
