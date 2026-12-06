// Emula o essencial do supabase-js (select/insert/update/rpc) executando SQL no Postgres local,
// com role "authenticated" e claims JWT do usuário atual (RLS real).
const { spawnSync } = require('child_process');
let user = null, db = process.env.TESTDB || 't0';
const lit = v => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v)
  : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''") + "'";
const qi = c => '"' + c.replace(/"/g, '""') + '"';
function psql(sql) {
  const pre = user ? `begin;\nset local role authenticated;\n\\o /dev/null\nselect set_config('request.jwt.claims','${JSON.stringify({ sub: user, role: 'authenticated' })}',true);\n\\o\n` : 'begin;\n';
  const p = spawnSync('psql', ['-h', '/tmp/pgtest', '-p', '54329', '-U', 'postgres', '-d', db, '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: pre + sql + '\n;\ncommit;', encoding: 'utf8' });
  if (p.status !== 0) { const m = (p.stderr.match(/ERROR:\s+([\s\S]*?)(\nDETAIL|\nCONTEXT|\nHINT|\nLINE|$)/) || [])[1] || p.stderr; return { error: { message: m.trim(), code: (p.stderr.match(/SQLSTATE (\w+)/)||[])[1] } }; }
  return { out: p.stdout.trim() };
}
class Q {
  constructor(t) { this.t = t; this.f = []; this.cols = '*'; this.ord = []; this.lim = null; this.mode = 'select'; this.single_ = null; this.payload = null; }
  select(c) { if (this.mode === 'select') this.cols = c || '*'; else this.ret = true; return this; }
  insert(o) { this.mode = 'insert'; this.payload = o; return this; }
  update(o) { this.mode = 'update'; this.payload = o; return this; }
  eq(c, v) { this.f.push(`${qi(c)} = ${lit(v)}`); return this; }
  gte(c, v) { this.f.push(`${qi(c)} >= ${lit(v)}`); return this; }
  lt(c, v) { this.f.push(`${qi(c)} < ${lit(v)}`); return this; }
  neq(c, v) { this.f.push(`${qi(c)} is distinct from ${lit(v)}`); return this; }
  is(c, v) { this.f.push(`${qi(c)} is ${lit(v)}`); return this; }
  in(c, a) { this.f.push(`${qi(c)} in (${a.map(lit).join(',')})`); return this; }
  or(s) { const parts = s.split(',').map(p => { const [c, op, ...r] = p.split('.'); const v = r.join('.').replace(/\*/g, '%'); if (op !== 'ilike') throw new Error('op ' + op); return `${qi(c)} ilike ${lit(v)}`; }); this.f.push('(' + parts.join(' or ') + ')'); return this; }
  order(c, o = {}) { this.ord.push(`${qi(c)} ${o.ascending === false ? 'desc' : 'asc'}`); return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.single_ = 'maybe'; return this; }
  single() { this.single_ = 'single'; return this; }
  then(res, rej) { return Promise.resolve(this.run()).then(res, rej); }
  run() {
    const w = this.f.length ? ' where ' + this.f.join(' and ') : '';
    let inner;
    if (this.mode === 'select') {
      const cols = this.cols === '*' ? '*' : this.cols.split(',').map(c => qi(c.trim())).join(',');
      inner = `select ${cols} from public.${qi(this.t)}${w}${this.ord.length ? ' order by ' + this.ord.join(',') : ''}${this.lim ? ' limit ' + this.lim : ''}`;
    } else if (this.mode === 'insert') {
      const o = this.payload, ks = Object.keys(o);
      inner = `insert into public.${qi(this.t)} (${ks.map(qi).join(',')}) values (${ks.map(k => lit(o[k])).join(',')}) returning *`;
    } else {
      const o = this.payload, ks = Object.keys(o);
      inner = `update public.${qi(this.t)} set ${ks.map(k => qi(k) + ' = ' + lit(o[k])).join(',')}${w} returning *`;
    }
    const sql = this.mode === 'select' ? `select replace(coalesce(json_agg(t),'[]'::json)::text, E'\\n', ' ') from (${inner}) t`
      : `with t as (${inner}) select replace(coalesce(json_agg(t),'[]'::json)::text, E'\\n', ' ') from t`;
    const r = psql(sql); if (r.error) return { data: null, error: r.error };
    let rows = JSON.parse(r.out.split('\n').pop());
    if (this.single_) {
      if (rows.length > 1 || (rows.length === 0 && this.single_ === 'single')) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }
}
const supabase = {
  from: t => new Q(t),
  rpc: async (name, args) => {
    const a = Object.entries(args).map(([k, v]) => `${k} := ${lit(v)}`).join(', ');
    // funções que retornam conjunto (RETURNS TABLE/SETOF) voltam como ARRAY, como no PostgREST
    const setof = psql(`select bool_or(proretset)::text from pg_proc where proname='${name}' and pronamespace='public'::regnamespace`).out === 'true';
    const r = setof
      ? psql(`select replace(coalesce(json_agg(t),'[]'::json)::text, E'\\n', ' ') from public.${name}(${a}) t`)
      : psql(`select replace(to_json(public.${name}(${a}))::text, E'\\n', ' ')`);
    if (r.error) return { data: null, error: r.error };
    return { data: JSON.parse(r.out.split('\n').pop()), error: null };
  },
};
module.exports = { supabase, setUser: u => { user = u; }, psql };
