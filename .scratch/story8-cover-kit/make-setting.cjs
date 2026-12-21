// Writes story8-setting.md from a saved GET /stories/8 response (argv[2]).
const fs = require('fs');
const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const o = raw.data ?? raw;
const files = fs.readdirSync(__dirname).filter((f) => /^\d\d-/.test(f));
const pic = (n) => files.find((f) => f.startsWith(n)) || '';
let m = '# ' + o.title + ' (Story 8): kit for the Cover\n\n';
m += '## Picture style (from the Story)\n\n' + o.style.imageStyle + '\n\n';
m += '## Setting\n\n' + o.setting + '\n\n';
m += '## Opening\n\n' + o.opening + '\n\n';
m += "## Lucifer (the player's Role), picture " + pic('00') + '\n\n';
for (const s of o.role.sections.filter((s) => /Appearance|wings|Outfit/i.test(s.heading))) m += '**' + s.heading + ':** ' + s.text + '\n\n';
o.characters.forEach((c, i) => {
    const n = String(i + 1).padStart(2, '0');
    m += '## ' + c.name + ', picture ' + pic(n) + '\n\n**Who:** ' + c.background + '\n\n**Appearance:** ' + c.appearance + '\n\n';
});
fs.writeFileSync(__dirname + '/story8-setting.md', m);
console.log(m.length);
