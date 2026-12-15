(function () {
  'use strict';
  const base = new URL('../scan/ocr/', document.currentScript.src).href;
  let library, engine, generation = 0, queue = Promise.resolve();
  const waiting = new Set();
  function load() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!library) library = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = base + 'tesseract.min.js';
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => { library = null; s.remove(); reject(Error('Nie udało się uruchomić OCR.')); };
      document.head.appendChild(s);
    });
    return library;
  }
  function cancelled() { return new DOMException('OCR stopped', 'AbortError'); }
  function worker(id) {
    if (!engine) {
      const pending = load().then(t => {
        if (id !== generation) throw cancelled();
        return t.createWorker('pol+eng', 1, {
          workerPath: base + 'worker.min.js', corePath: base, langPath: base
        });
      }).then(async w => {
        if (id !== generation) { await w.terminate(); throw cancelled(); }
        return w;
      });
      engine = pending;
      pending.catch(() => { if (engine === pending) engine = null; });
    }
    return engine;
  }
  function prepare(src, field) {
    // Normalize resolution and contrast while keeping the original aspect ratio.
    const scale = Math.min(3, Math.max(1, (field === 'plates' ? 1600 : 1400) / src.width), 2400 / src.width, 1800 / src.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * scale));
    c.height = Math.max(1, Math.round(src.height * scale));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
    const hist = new Uint32Array(256);
    for (let i=0; i<d.length; i+=4) {
      const v = Math.round(d[i]*.299+d[i+1]*.587+d[i+2]*.114);
      d[i]=d[i+1]=d[i+2]=v; hist[v]++;
    }
    const count = d.length/4;
    let lo=0, hi=255, n=0;
    while (lo<255 && n+hist[lo] < count*.015) n+=hist[lo++];
    n=0; while (hi>lo && n+hist[hi] < count*.04) n+=hist[hi--];
    // A short company name may occupy less than 1.5% of a white frame.
    lo = Math.min(lo, hi-70);
    const range = hi-lo;
    for (let i=0;i<d.length;i+=4) {
      const v = Math.max(0, Math.min(255, (d[i]-lo)*255/range));
      d[i]=d[i+1]=d[i+2]=v;
    }
    g.putImageData(im,0,0);
    const pad = 18, out = document.createElement('canvas');
    out.width=c.width+pad*2; out.height=c.height+pad*2;
    const ctx=out.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,out.width,out.height); ctx.drawImage(c,pad,pad);
    return out;
  }
  function sharp(src) {
    if (!src || src.width < 8 || src.height < 8) return false;
    const c=document.createElement('canvas'), scale=Math.min(1, 320/src.width, 240/src.height);
    c.width=Math.max(3,Math.round(src.width*scale)); c.height=Math.max(3,Math.round(src.height*scale));
    const g=c.getContext('2d',{willReadFrequently:true}); g.drawImage(src,0,0,c.width,c.height);
    const d=g.getImageData(0,0,c.width,c.height).data, w=c.width, h=c.height;
    const gray=new Float32Array(w*h);
    for(let i=0;i<gray.length;i++) gray[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;
    let sum=0,sq=0,n=0;
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
      const i=y*w+x, v=4*gray[i]-gray[i-1]-gray[i+1]-gray[i-w]-gray[i+w];
      sum+=v; sq+=v*v; n++;
    }
    return sq/n-(sum/n)**2 > 32;
  }
  function read(src, field='auto', onStatus=()=>{}) {
    if (!['plates','client','motif','inks','auto'].includes(field)) return Promise.reject(Error('Unknown OCR field'));
    const id=generation;
    const run=async () => {
      if (id!==generation) throw cancelled();
      onStatus('Uruchamiam OCR…');
      const w=await worker(id);
      if (id!==generation) throw cancelled();
      const c=prepare(src,field);
      const single=field==='client' || (field==='plates' && src.width/src.height>9);
      await w.setParameters({tessedit_pageseg_mode: single?'7':'6'});
      onStatus('Czytam tekst…');
      const result=await w.recognize(c);
      if (id!==generation) throw cancelled();
      return result.data.text.trim();
    };
    const job=queue.then(run,run);
    queue=job.catch(()=>{});
    return new Promise((resolve,reject) => {
      const abort=()=>reject(cancelled());
      waiting.add(abort);
      job.then(resolve,reject).finally(()=>waiting.delete(abort));
    });
  }
  function stop() {
    generation++;
    for (const abort of waiting) abort();
    waiting.clear();
    const old=engine; engine=null; queue=Promise.resolve();
    if (old) old.then(w=>w.terminate()).catch(()=>{});
  }
  window.LiveOCR={read,stop,sharp};
})();
