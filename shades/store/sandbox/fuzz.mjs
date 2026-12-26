// For the tests only: makes random sandbox programs, and runs them as real JavaScript, to compare with our own way.
export function maker(seed) {
  let s = seed;
  const rnd = n => { s = (Math.imul(s, 1103515245) + 12345) & 0x7FFFFFFF; return (s >> 8) % n; };
  const of = list => list[rnd(list.length)];
  let deep = 0, count = 0, vars, fns, loop;
  const names = kind => vars.filter(v => v.kind === kind);
  const name = (kind, set) => { const l = names(kind).filter(v => !set || !v.fixed); return l.length ? of(l).name : null; };
  const nest = (easy, hard) => { if (deep > 3) return easy(); deep++; const r = hard(); deep--; return r; };
  const lit = () => String(of([0, 1, 2, 3, 5, 7, 10, 12, 20, -1, -4]));
  const num = () => nest(() => name('num') ?? lit(), () => of([
    () => lit(), () => name('num') ?? lit(), () => name('num') ?? lit(),
    () => `(${num()} ${of(['+', '-'])} ${num()})`, () => `(${num()} * ${num()}) % 1000`, () => `(${num()} % ${of([2, 3, 7, 10])})`, () => `(${cond()} ? ${num()} : ${num()})`,
    () => `Math.${of(['min', 'max'])}(${num()}, ${num()}${rnd(3) ? '' : ', ' + num()})`, () => `Math.abs(${num()})`, () => `Math.floor(${num()} / ${of([2, 3, 4])})`, () => `Math.round(${num()} / 2)`, () => `Math.trunc(${num()} / 3)`, () => `Math.ceil(${num()} / 4)`,
    () => `${nums()}.length`, () => `${words()}.length`, () => { const l = name('nums'); return l ? `(${l}.length ? ${l}[Math.abs(${num()}) % ${l}.length] : ${lit()})` : lit(); },
    () => { const r = name('thing'); return r ? `${r}.${of(['x', 'y'])}` : lit(); }, () => `${nums()}.indexOf(${num()})`, () => `${words()}.indexOf(${of(['"A"', '"1"', '"B C"'])})`, () => `${nums()}.findIndex(q => ${cond('q')})`,
    () => fns.length ? call() : lit(), () => { const v = name('num', true); return v ? of([`${v}++`, `++${v}`, `${v}--`, `(${v} = ${num()})`, `(${v} += ${num()})`]) : lit(); }, () => `(-${num()})`, () => `(${num()} ${of(['&&', '||'])} ${num()})`,
    () => `${nums()}.reduce((sum, q) => (sum + q) % 1000, ${lit()})`, () => { const l = name('nums'); return l ? `(${l}.length ? ${l}.${of(['pop', 'shift'])}() : 0)` : lit(); }, () => { const l = name('things'); return l ? `${l}.length` : lit(); }, () => `((${num()} & 15) ${of(['|', '^', '<<'])} 3)`,
    () => { const l = name('nums'); return l ? `(${l}.length ? Math.${of(['max', 'min'])}(...${l}) : ${lit()})` : lit(); }, () => { const l = name('nums'); return l ? `(${l}.length > 1 ? ${l}.at(${of([-1, -2, 0, 1])}) : ${lit()})` : lit(); }, () => { const l = name('things'); return l ? `${l}.map(({x, y}) => ${of(['x + y', 'x - y', 'y'])}).reduce((a, b) => (a + b) % 1000, 0)` : lit(); },
  ])());
  const cond = q => nest(() => `${q ?? name('num') ?? lit()} ${of(['<', '>', '<=', '>=', '===', '!=='])} ${lit()}`, () => of([
    () => `${q ?? num()} ${of(['<', '>', '<=', '>=', '===', '!=='])} ${num()}`, () => `${q ?? num()} ${of(['<', '>', '==', '!='])} ${lit()}`, () => `!(${cond(q)})`, () => `(${cond(q)} ${of(['&&', '||'])} ${cond(q)})`,
    () => `${words()} ${of(['===', '!=='])} ${words()}`, () => `${nums()}.includes(${num()})`, () => `${nums()}.${of(['some', 'every'])}(z => ${cond('z')})`, () => `${words()}.startsWith(${of(['"A"', '"H"', '""', '"-1"'])})`, () => { const l = name('things'); return l ? `${l}.find(t => ${'t.x'} > ${lit()}) ${of(['===', '!=='])} null_` : `${num()} > 3`; },
  ])());
  const words = () => nest(() => name('words') ?? '"A"', () => of([
    () => of(['"A"', '"HELLO"', '"b c"', '""', '"1"']), () => name('words') ?? '"X"', () => `(${words()} + ${words()})`, () => `(${words()} + ${num()})`, () => `(${num()} + ${words()})`, () => `(${cond()} ? ${words()} : ${words()})`,
    () => `${words()}.slice(${rnd(3)}, ${rnd(6)})`, () => `${words()}.slice(${-rnd(4)})`, () => `${words()}.charAt(${rnd(4)})`, () => `${words()}.${of(['toUpperCase', 'toLowerCase'])}()`, () => `String(${num()}).padStart(${rnd(5)}, "0")`,
    () => '`<${' + num() + '}|${' + words() + '}>`', () => `${nums()}.join(${of(['"-"', '" "', ''])})`, () => `(${num()} / 4).toFixed(${rnd(3)})`, () => `${nums()}.map(q => q > 2 ? "+" : "-").join("")`, () => `${name('words') ?? '"AB"'}.slice(0, 20).slice(0, 9)`, () => { const w = name('words'); return w ? `(${w}.length < 20 ? ${w}.repeat(${rnd(4)}) : "")` : '"-".repeat(3)'; },
  ])());
  const nums = () => nest(() => name('nums') ?? '[1, 2]', () => of([
    () => name('nums') ?? '[3]', () => `[${[...Array(rnd(4))].map(num)}]`, () => `${nums()}.map((q, i) => ${of(['q + i', 'q * 2 % 50', '(q > 3 ? 1 : i)', '{ if (q > 2) return i; return q; }'])})`, () => `${nums()}.filter(q => ${cond('q')})`, () => `${nums()}.slice(${rnd(3)})`, () => `Array(${rnd(4)}).fill(${num()})`,
    () => `Array.from({length: ${rnd(5)}}, (_, i) => i * ${rnd(4)})`, () => `${nums()}.slice().sort((a, b) => ${of(['a - b', 'b - a'])})`, () => `(${cond()} ? ${nums()} : ${nums()})`,
    () => `[...${nums()}, ${num()}].slice(0, 15)`, () => `[${num()}, ...${nums()}.slice(0, 6), ...${nums()}.slice(0, 6)]`, () => `${nums()}.slice(0, 9).concat(${nums()}.slice(0, 5))`,
  ])());
  const thing = () => `{x: ${num()}, y: ${num()}}`;
  const call = () => { const f = of(fns), given = f.kinds.length - (f.free && !rnd(2) ? 1 : 0); return `${f.name}(${f.kinds.slice(0, given).map(k => k === 'num' ? num() : words())})`; };
  const block = (n, more = []) => { const was = vars, had = fns; vars = [...vars, ...more]; const r = `{ ${[...Array(n)].map(line).join(' ')} }`; vars = was; fns = had; return r; };
  const line = () => nest(() => { const v = name('num', true); return v ? `${v} = ${num()} % 100;` : ';'; }, () => of([
    () => { const v = {name: 'v' + ++count, kind: 'num'}, t = `let ${v.name} = ${num()};`; vars = [...vars, v]; return t; }, () => { const v = {name: 'w' + ++count, kind: 'words'}, t = `let ${v.name} = ${words()}.slice(0, 30);`; vars = [...vars, v]; return t; },
    () => { const v = {name: 'l' + ++count, kind: 'nums'}, t = `let ${v.name} = ${nums()}.slice(0, 12);`; vars = [...vars, v]; return t; }, () => { const v = {name: 'r' + ++count, kind: 'thing'}, t = `const ${v.name} = ${thing()};`; vars = [...vars, v]; return t; },
    () => { const v = name('num', true); return v ? `${v} ${of(['+=', '-=', '='])} ${num()} % 100;` : ';'; }, () => { const v = name('num', true); return v ? `${v} = (${v} * ${num()}) % 500;` : ';'; }, () => { const v = name('words', true); return v ? `${v} = (${words()} + ${num()}).slice(0, 25);` : ';'; }, () => { const v = name('words', true); return v ? `${v} += ${words()}; ${v} = ${v}.slice(0, 20);` : ';'; },
    () => { const l = name('nums'); return l ? `if (${l}.length < 20) ${l}.${of(['push', 'unshift'])}(${num()}${rnd(3) ? '' : ', ' + num()});` : ';'; }, () => { const l = name('nums'); return l ? `${l}.splice(${rnd(4)}, ${rnd(3)});` : ';'; }, () => { const l = name('nums'); return l ? `if (${l}.length > 2) ${l}[${rnd(3)}] ${of(['=', '+=', '-='])} ${num()} % 100;` : ';'; },
    () => { const l = name('nums'); return l ? `if (${l}.length > 1) ${l}[1]${of(['++', '--'])};` : ';'; }, () => { const l = name('nums'); return l ? `${l}.${of(['reverse()', 'sort((a, b) => a - b)', 'sort((a, b) => b - a)'])};` : ';'; },
    () => { const r = name('thing'); return r ? `${r}.${of(['x', 'y'])} ${of(['=', '+=', '-='])} ${num()} % 100;` : ';'; }, () => { const r = name('thing'); return r ? `${r}.${of(['x', 'y'])}${of(['++', '--'])};` : ';'; }, () => { const l = name('things'); return l ? `if (${l}.length < 9) ${l}.push(${rnd(2) ? thing() : name('thing') ?? thing()});` : ';'; },
    () => { const l = name('things'); return l ? `${l}.forEach((t, i) => { t.x += i; ${rnd(2) ? 'if (t.x > 50) return;' : ''} t.y -= ${rnd(4)}; });` : ';'; }, () => { const l = name('things'); return l ? `${l} = ${l}.filter(t => t.x ${of(['<', '>'])} ${lit()});` : ';'; }, () => { const l = name('things'); return l ? `${l}.sort((a, b) => a.x - b.x);` : ';'; },
    () => { const l = name('things'); return l ? `for (const t of ${l}) ${block(1 + rnd(2), [{name: 't', kind: 'thing'}])}` : ';'; }, () => `if (${cond()}) ${block(1 + rnd(2))}${rnd(2) ? ` else ${block(1 + rnd(2))}` : ''}`,
    () => { const i = 'i' + ++count, was = loop; loop = true; const r = `for (let ${i} = 0; ${i} < ${1 + rnd(5)}; ${i}++) ${block(1 + rnd(2), [{name: i, kind: 'num', fixed: true}])}`; loop = was; return r; }, () => { const q = 'q' + ++count, was = loop; loop = true; const r = `for (const ${q} of ${nums()}.slice(0, 5)) ${block(1 + rnd(2), [{name: q, kind: 'num', fixed: true}])}`; loop = was; return r; },
    () => { const i = 'c' + ++count, was = loop; loop = true; const r = `let ${i} = 0; while (${i} < ${1 + rnd(4)} && ${cond()}) { ${i}++; ${block(1)} }`; loop = was; return r; }, () => loop ? `if (${cond()}) ${of(['break', 'continue'])};` : ';', () => { const i = 'd' + ++count, was = loop; loop = false; const r = `let ${i} = 0; do { ${i}++; ${block(1)} } while (${i} < ${1 + rnd(3)});`; loop = was; return r; },
    () => { const was = loop; loop = false; const r = `switch (Math.abs(${num()}) % 4) { case 0: ${block(1)} break; case ${rnd(2) ? 1 : 2}: ${block(1)} ${rnd(2) ? 'break;' : ''} case 3: ${block(1)} break; default: ${block(1)} }`; loop = was; return r; },
    () => fns.length ? `${call()};` : ';', () => `if (n1 > 5000 || n1 < -5000) n1 = 0;`, () => `log_(${rnd(2) ? num() : words()});`,
    () => { const a = 'e' + ++count, b = 'e' + ++count, t = `${of(['let', 'const'])} [${a}, ${b}] = [${num()}, ${num()}];`; vars = [...vars, {name: a, kind: 'num', fixed: true}, {name: b, kind: 'num', fixed: true}]; return t; },
    () => { const r = name('thing'), a = 'g' + ++count; if (!r) return ';'; vars = [...vars, {name: a, kind: 'num', fixed: true}]; return `const {${of(['x', 'y'])}: ${a}} = ${r};`; },
    () => { const a = name('num', true), b = name('num', true); return a && b && a !== b ? `[${a}, ${b}] = [${b}, ${rnd(2) ? a : num()}];` : ';'; }, () => { const l = name('nums'); return l ? `if (${l}.length > 2) [${l}[0], ${l}[${1 + rnd(2)}]] = [${l}[${rnd(3)}], ${l}[0]];` : ';'; },
    () => { const l = name('nums'); return l ? `if (${l}.length > 3) ${l}.length = ${rnd(4)};` : ';'; }, () => { const l = name('nums'); return l ? `if (${l}.length < 15) ${l}.push(...${nums()}.slice(0, 4)${rnd(2) ? '' : ', ' + num()});` : ';'; },
    () => { const l = name('things'); return l ? `for (const {x, y} of ${l}) ${block(1, [{name: 'x', kind: 'num', fixed: true}, {name: 'y', kind: 'num', fixed: true}])}` : ';'; }, () => { const l = name('nums'), i = 'j' + ++count, x = 'k' + ++count, was = loop; if (!l) return ';'; loop = true; const r = `for (const [${i}, ${x}] of ${l}.slice(0, 6).entries()) ${block(1 + rnd(2), [{name: i, kind: 'num', fixed: true}, {name: x, kind: 'num', fixed: true}])}`; loop = was; return r; },
    () => { const l = name('things'); return l ? `${l}.forEach(({x}, i) => { n1 = (n1 + x * i) % 500; });` : ';'; },
    () => {                                      // a function of its own inside, which sees everything around it
      const f = {name: 'h' + ++count, kinds: [...Array(rnd(3))].map(() => rnd(3) ? 'num' : 'words')}, was = vars, had = fns, looped = loop, arrow = rnd(2);
      vars = [...vars, ...f.kinds.map((kind, k) => ({name: 'u' + k, kind}))];
      loop = false;
      const body = arrow && rnd(2) ? `(${num()}) % 100` : `{ ${line()} ${line()} return ${num()} % 100; }`, params = f.kinds.map((_, k) => 'u' + k).join(', ');
      vars = was; loop = looped; fns = [...had, f];
      return arrow || body[0] !== '{' ? `const ${f.name} = (${params}) => ${body};` : `function ${f.name}(${params}) ${body}`;
    },
  ])());
  return () => {
    count = 0; deep = 0; loop = false; fns = [];
    vars = [{name: 'n1', kind: 'num'}, {name: 'n2', kind: 'num'}, {name: 's1', kind: 'words'}, {name: 'a1', kind: 'nums'}, {name: 'a2', kind: 'nums'}, {name: 't1', kind: 'thing'}, {name: 'm1', kind: 'things'}];
    const all = vars, head = `let n1 = ${lit()}, n2 = ${lit()}, s1 = "S", a1 = [3, 1, 2], a2 = [];\nlet t1 = {x: 1, y: 2}, m1 = [{x: 5, y: 6}, t1, {x: -3, y: 9}];\n`;
    let body = '';
    for (let i = 0; i < 3; i++) {
      const kinds = [...Array(rnd(3))].map(() => rnd(3) ? 'num' : 'words'), f = {name: 'f' + i, kinds, free: kinds.at(-1) === 'num' && !rnd(2)}, had = fns;
      vars = [...all, ...kinds.map((kind, k) => ({name: 'p' + k, kind}))];
      const text = [...Array(1 + rnd(4))].map(line).join('\n  ');
      body += `function f${i}(${kinds.map((_, k) => 'p' + k + (f.free && k === kinds.length - 1 ? ' = ' + lit() : ''))}) {\n  ${text}\n  ${rnd(3) ? `if (${cond()}) return ${num()} % 100;` : ''}\n  return ${num()} % 100;\n}\n`;
      fns = [...had, f];
    }
    vars = all;
    const main = [...Array(5 + rnd(6))].map(line).join('\n  ');
    return `${head}${body}function up() {\n  ${main}\n  log_(n1); log_(n2); log_(s1); log_(a1.join()); log_(a2.join()); log_(t1.x + "," + t1.y); log_(m1.map(t => t.x + ":" + t.y).join());\n}\nfunction draw() { clear(); }\n`;
  };
}
// the same program as the watch would get it, and as real JavaScript
export const ours = text => text.replace(/\bnull_\b/g, 'null').replace(/\blog_\(/g, 'console.log(');
export function reallyRun(text, times) {
  const out = [], log = x => { if (out.length > 5000) throw new Error('too long'); out.push(typeof x === 'number' ? (Number.isInteger(x) ? String(x + 0) : x.toFixed(2).replace(/\.?0+$/, '')) : String(x)); };
  const up = new Function('log_', 'null_', 'clear', text + '\nreturn up;')(log, undefined, () => {});
  for (let i = 0; i < times; i++) up();
  return out;
}
