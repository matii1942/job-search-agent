// Portales con API publica: Greenhouse, Lever, Ashby, Get on Board, We Work Remotely (RSS) y RemoteOK.
import { getJson, getTexto, limpiarHtml, oferta, HEADERS } from '../util.js';

export async function deGreenhouse(token) {
  const d = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`, { content: 'true' });
  return (d.jobs || []).map((j) => oferta('greenhouse', token, j.id, j.title, j.location?.name, j.absolute_url, j.content));
}

export async function deLever(token) {
  const d = await getJson(`https://api.lever.co/v0/postings/${token}`, { mode: 'json' });
  return (Array.isArray(d) ? d : []).map((j) => {
    const cat = j.categories || {};
    const desc = `${j.descriptionPlain || ''} ${(j.lists || []).map((l) => limpiarHtml(l.content || '')).join(' ')}`;
    return oferta('lever', token, j.id, j.text, cat.location, j.hostedUrl, desc, {
      remoto: j.workplaceType === 'remote' ? true : null,
      extra: { commitment: cat.commitment ?? null, workplace: j.workplaceType ?? null },
    });
  });
}

export async function deAshby(token) {
  const d = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${token}`, { includeCompensation: 'true' });
  return (d.jobs || []).map((j) => oferta('ashby', token, j.id || j.jobUrl, j.title, j.location, j.jobUrl,
    j.descriptionPlain || j.descriptionHtml, {
      remoto: j.isRemote ?? null,
      extra: { workplace: j.workplaceType ?? null, salario: j.compensation?.compensationTierSummary ?? null },
    }));
}

export async function deGetonbrd(query) {
  const d = await getJson('https://www.getonbrd.com/api/v0/search/jobs', { query, per_page: 50, expand: '["company"]' });
  return (d.data || []).map((j) => {
    const a = j.attributes || {};
    const comp = a.company?.data?.attributes?.name || '';
    const desc = ['description', 'projects', 'functions', 'desirable', 'benefits'].map((k) => a[k] || '').join(' ');
    const salario = a.min_salary || a.max_salary ? `USD ${a.min_salary || '?'} - ${a.max_salary || '?'}` : null;
    const url = j.links?.public_url || `https://www.getonbrd.com/jobs/${j.id}`;
    return oferta('getonbrd', comp || 'getonbrd', j.id, a.title, a.remote_zone || (a.countries || []).join(', '), url, desc, {
      remoto: a.remote ?? null, extra: { modalidad: a.remote_modality ?? null, salario },
    });
  });
}

function tagXml(item, tag) {
  const m = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!m) return '';
  return m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim();
}

export function parsearWwr(xml) {
  const salida = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const g = (t) => tagXml(item, t);
    const titulo = limpiarHtml(g('title'));
    const i = titulo.indexOf(': ');
    const [empresa, puesto] = i >= 0 ? [titulo.slice(0, i), titulo.slice(i + 2)] : ['wwr', titulo];
    salida.push(oferta('wwr', empresa, g('guid') || g('link'), puesto, g('region') || 'Remote', g('link'),
      g('description'), { remoto: true, extra: { tipo: g('type') } }));
  }
  return salida;
}

export async function deWwr(categoria) {
  return parsearWwr(await getTexto(`https://weworkremotely.com/categories/${categoria}.rss`, { headers: HEADERS }));
}

export async function deRemoteok(tag) {
  const d = await getJson('https://remoteok.com/api', { tag });
  return (Array.isArray(d) ? d.slice(1) : [])
    .filter((j) => j && typeof j === 'object' && j.position)
    .map((j) => {
      const sal = j.salary_min || j.salary_max ? `USD ${j.salary_min || '?'} - ${j.salary_max || '?'} /año` : null;
      return oferta('remoteok', j.company || 'remoteok', j.id, j.position, j.location || 'Remote', j.url,
        `${j.description || ''} ${(j.tags || []).join(' ')}`, { remoto: true, extra: { salario: sal } });
    });
}
