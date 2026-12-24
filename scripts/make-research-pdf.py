import textwrap, re
from pathlib import Path
root=Path(__file__).resolve().parent.parent
src=root/'RESEARCH_REPORT.md'; out=root/'submission-assets/claimmesh-challenge01-research.pdf'
lines=[]
for raw in src.read_text().splitlines():
    s=raw.strip().replace('₹','Rs ').replace('—','-').replace('–','-').replace('’',"'").replace('“','"').replace('”','"').replace('•','-')
    s=re.sub(r'\*\*(.*?)\*\*',r'\1',s); s=re.sub(r'`([^`]*)`',r'\1',s); s=re.sub(r'\[(.*?)\]\(.*?\)',r'\1',s)
    if s.startswith('|---'): continue
    if s.startswith('|'): s=' | '.join(c.strip() for c in s.strip('|').split('|'))
    if not s: lines.append(('sp','')); continue
    if s.startswith('# '): lines.append(('h1',s[2:]))
    elif s.startswith('## '): lines.append(('h2',s[3:]))
    elif s.startswith('### '): lines.append(('h3',s[4:]))
    elif s.startswith(('- ','* ')):
        for i,w in enumerate(textwrap.wrap(s[2:],92)): lines.append(('li',('- ' if i==0 else '  ')+w))
    else:
        for w in textwrap.wrap(s.strip('*'),96): lines.append(('p',w))
pages=[]; cur=[]; y=800
for kind,text in lines:
    h={'h1':28,'h2':22,'h3':18,'p':14,'li':14,'sp':8}[kind]
    if y-h<50: pages.append(cur); cur=[]; y=800
    cur.append((kind,text,y)); y-=h
if cur: pages.append(cur)
def esc(s): return s.replace('\\','\\\\').replace('(','\\(').replace(')','\\)').encode('latin-1','replace').decode('latin-1')
objs=[]
def add(b):
    if isinstance(b,str): b=b.encode('latin-1','replace')
    objs.append(b); return len(objs)
f1=add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"); f2=add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
pids=[]
for pi,page in enumerate(pages):
    st=["0.08 0.08 0.10 rg 0 812 595 30 re f 1 1 1 rg BT /F2 9 Tf 40 823 Td (ClaimMesh - IRYS Prove & Build - Challenge 01 Research) Tj ET"]
    for kind,text,yy in page:
        if kind=='sp': continue
        font='/F2' if kind.startswith('h') else '/F1'; size={'h1':18,'h2':13,'h3':11,'p':9.5,'li':9.5}[kind]; x=48 if kind=='li' else 40
        st.append(f"0.1 0.1 0.12 rg BT {font} {size} Tf {x} {yy} Td ({esc(text)}) Tj ET")
    st.append(f"0.45 0.45 0.48 rg BT /F1 8 Tf 40 28 Td (ClaimMesh by Shrinivas Hunnur - page {pi+1} of {len(pages)} - Live: claimmesh-six.vercel.app) Tj ET")
    data="\n".join(st).encode('latin-1','replace'); cid=add(b"<< /Length "+str(len(data)).encode()+b" >>\nstream\n"+data+b"\nendstream")
    pids.append(add(f"<< /Type /Page /Parent 0 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 {f1} 0 R /F2 {f2} 0 R >> >> /Contents {cid} 0 R >>"))
pages_id=add(f"<< /Type /Pages /Kids [{' '.join(str(i)+' 0 R' for i in pids)}] /Count {len(pids)} >>")
for pid in pids: objs[pid-1]=objs[pid-1].replace(b'/Parent 0 0 R',f'/Parent {pages_id} 0 R'.encode())
cat=add(f"<< /Type /Catalog /Pages {pages_id} 0 R >>")
outb=bytearray(b"%PDF-1.4\n"); off=[]
for i,obj in enumerate(objs,1): off.append(len(outb)); outb+=f"{i} 0 obj\n".encode()+obj+b"\nendobj\n"
xref=len(outb); outb+=f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode()
for o in off: outb+=f"{o:010d} 00000 n \n".encode()
outb+=f"trailer << /Size {len(objs)+1} /Root {cat} 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
out.write_bytes(outb); print(out,len(outb),'pages',len(pages))
